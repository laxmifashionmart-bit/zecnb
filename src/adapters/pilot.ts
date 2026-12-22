import {
  preflight,
  buying,
  nextBuy,
  reconcileBuy,
  checkUnusedApproval,
} from "./buy";
import { purchaseIntent, routeSchema, offerSchema } from "../domain/buy";
import { hash } from "../domain/evidence";
import type { Hash } from "viem";
import {
  verifyQuoteSignature,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import { verifyMessage, type Address, type Hex } from "viem";
import { z } from "zod";
import {
  api,
  catalog,
  request,
  matchQuote,
  statusName,
  correlate,
} from "./funding";
import { read, fresh } from "./bsc";
import { codeAt } from "./asset";
import { delivery } from "./settlement";
import { gasCatalog } from "./loan-routes";
import { gasDelivery } from "./gas-delivery";
import { nativeBNB, nativeZEC } from "../domain/gas";
import { HistoryUnavailable } from "./archive";
import { custodyProof } from "./custody-proof";
import { shieldedFunding } from "./funding-proof";
import { USDT } from "../domain/registry";
import { ensure, raw } from "../domain/amount";
import {
  bscHistoryNotice,
  pilotMessage,
  authSchema,
  historyAuth,
  ticketSchema,
  sourceId,
  checkTicket,
  zecGraceMs,
  type PilotTerms,
  type Ticket,
  type Auth,
  type Result,
} from "../domain/pilot";

export function pilotEnabled() {
  const origin = process.env.APP_ORIGIN;
  if (!origin || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  return (
    process.env.ZECNB_ENABLE_PUBLIC_FUNDING === "true" &&
    !!process.env.ONECLICK_API_KEY?.trim() &&
    url.protocol === "https:" &&
    url.origin === origin
  );
}
export const payload = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), auth: authSchema }).strict(),
  z
    .object({
      action: z.literal("prepare"),
      auth: authSchema,
      dry: z.record(z.string(), z.unknown()),
    })
    .strict(),
  z
    .object({
      action: z.literal("recheck"),
      auth: authSchema,
      ticket: ticketSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("status"),
      auth: historyAuth,
      ticket: ticketSchema,
      source: sourceId.optional(),
      checkShielded: z.literal(true).optional(),
    })
    .strict(),
]);
export async function authorized(
  auth: Auth,
  recipient: Address,
  origin: string,
  tracking = false,
  now = Date.now(),
) {
  const t = auth.terms;
  if (
    recipient !== t.recipient ||
    t.issued > now + 3000 ||
    (!tracking && now - t.issued >= 600000)
  )
    return false;
  const verify = (legacy: boolean) =>
    verifyMessage({
      address: recipient,
      message: pilotMessage(t, origin, legacy),
      signature: auth.signature as Hex,
    }).catch(() => false);
  // Old signatures can recover an order, never request another deposit.
  return (await verify(false)) || (tracking && (await verify(true)));
}
type Assets = Awaited<ReturnType<typeof catalog>>;
function checkTarget(t: PilotTerms, assets: Assets) {
  ensure(
    t.gasTopUp
      ? !t.buy && assets.source === nativeZEC && assets.target === nativeBNB
      : assets.target !== nativeBNB,
    "Unexpected funding asset",
  );
}
export function pilotRequest(t: PilotTerms, assets: Assets, dry: boolean) {
  checkTarget(t, assets);
  const deadline = new Date(t.issued + 3600000).toISOString();
  const req = request(
    {
      recipient: t.recipient,
      refund: t.refund,
      amount: t.amount,
      cap: t.amount,
      exactInput: true,
      slip: 50,
      deadline,
    },
    assets,
    dry,
  );
  return {
    ...req,
    confidentiality: t.confidential ? "basic" : "public",
    depositMode: "SIMPLE",
    ...(t.shielded || t.confidential
      ? {}
      : { connectedWallets: [t.refund, t.recipient] }),
  };
}
function safeFields(
  r: OneClickQuoteResponse,
  t: PilotTerms,
  assets: Assets,
  dry: boolean,
  statusTicket?: Ticket,
) {
  checkTarget(t, assets);
  ensure(verifyQuoteSignature(r), "Invalid signature");
  const { quote: q, quoteRequest: req } = r;
  const expected = {
    dry,
    swapType: "EXACT_INPUT",
    slippageTolerance: 50,
    originAsset: assets.source,
    destinationAsset: assets.target,
    amount: t.amount,
    depositType: "ORIGIN_CHAIN",
    recipientType: "DESTINATION_CHAIN",
    refundType: "ORIGIN_CHAIN",
    quoteWaitingTimeMs: 0,
    insured: false,
    appFees: [],
    recipient: t.recipient,
    refundTo: t.refund,
    deadline: new Date(t.issued + 3600000).toISOString(),
    confidentiality: t.confidential ? "basic" : "public",
    depositMode: "SIMPLE",
    ...(t.shielded || t.confidential
      ? {}
      : { connectedWallets: [t.refund, t.recipient] }),
  };
  ensure(
    (statusTicket
      ? r.correlationId === undefined ||
        r.correlationId === statusTicket.reference
      : !!r.correlationId) &&
      r.timestamp &&
      q.amountIn === t.amount &&
      raw(q.minAmountOut) > 0n &&
      raw(q.amountOut) >= raw(q.minAmountOut),
  );
  ensure(
    raw(q.minAmountOut) >= raw(t.floor),
    t.gasTopUp
      ? "Provider minimum below your BNB floor."
      : "Provider minimum below your USDT floor.",
  );
  ensure(
    !q.depositMemo &&
      !q.customRecipientMsg &&
      !q.virtualChainRecipient &&
      !q.virtualChainRefundRecipient &&
      !q.chainDepositAddresses?.length,
  );
  ensure(
    !q.timeWhenInactive ||
      Date.parse(q.timeWhenInactive) > Date.parse(r.timestamp) + 300000,
  );
  // Status is a projection of the original signed quote. Only permit the
  // provider's omitted defaults and null metadata after matching its signature.
  const fields: Record<string, unknown> = { ...req };
  if (statusTicket) {
    ensure(!dry && r.signature === statusTicket.signature, "Different deposit");
    for (const k of [
      "quoteWaitingTimeMs",
      "insured",
      "connectedWallets",
    ] as const)
      if (Object.hasOwn(expected, k) && !Object.hasOwn(fields, k))
        fields[k] = expected[k];
    for (const k of [
      "virtualChainRecipient",
      "virtualChainRefundRecipient",
      "referral",
    ])
      if (fields[k] === null) delete fields[k];
  }
  ensure(
    Object.entries(expected).every(
      ([k, v]) => JSON.stringify(v) === JSON.stringify(fields[k]),
    ) && Object.keys(fields).every((k) => Object.hasOwn(expected, k)),
    "Unexpected provider terms",
  );
  if (dry) return;
  const requested = Date.parse(expected.deadline);
  const actual = Date.parse(q.deadline ?? "");
  if (actual === requested) return;
  ensure(
    actual === requested + zecGraceMs &&
      Date.parse(q.timeWhenInactive ?? "") === actual,
    "Unexpected Zcash deposit deadline.",
  );
  return actual;
}
export function verifyPilotQuote(
  r: OneClickQuoteResponse,
  t: PilotTerms,
  assets: Assets,
  dry: boolean,
) {
  const providerDeadline = safeFields(r, t, assets, dry);
  const result = matchQuote(
    r,
    pilotRequest(t, assets, dry),
    t.amount,
    new Set(),
    Date.now(),
    providerDeadline,
  );
  return {
    providerDeadline,
    estimate: result.estimate,
    minimum: result.net,
    expires: result.expires,
    deadline: result.deadline,
    seconds: result.time,
    withdrawFee: result.withdrawFee,
    refundFee: result.refundFee,
  };
}
export function bindStatus(
  data: Awaited<ReturnType<typeof api>>,
  t: PilotTerms,
  ticket: Ticket,
  assets: Assets,
) {
  const r: OneClickQuoteResponse = data.quoteResponse;
  const providerDeadline = safeFields(r, t, assets, false, ticket);
  ensure(
    r.quote.depositAddress === ticket.deposit &&
      r.quote.minAmountOut === ticket.minimum &&
      r.quote.amountOut === ticket.estimate &&
      providerDeadline === ticket.providerDeadline &&
      ticket.deadline === t.issued + 3600000 &&
      Date.parse(r.timestamp) + 30000 === ticket.expires,
    "Different deposit",
  );
  return statusName(data.status);
}
export async function pilotSnapshot() {
  return read(async (c) => {
    const block = await c.getBlock({ blockTag: "finalized" });
    ensure((await c.getChainId()) === 56 && fresh(block.timestamp));
    await codeAt(c, USDT, block.number);
    return String(block.number);
  });
}
export async function pilot(data: z.infer<typeof payload>, session?: string) {
  ensure(pilotEnabled());
  const t = data.auth.terms;
  if (t.confidential)
    ensure(
      session && /^[A-Za-z0-9._-]{20,4096}$/.test(session),
      "1Click session required.",
    );
  else session = undefined;
  if (
    !(await authorized(
      data.auth,
      t.recipient,
      process.env.APP_ORIGIN!,
      data.action === "status",
    ))
  )
    return { error: "Wallet verification failed or expired." };
  if (t.buy && data.action !== "status")
    ensure(buying(), "Mainnet purchases paused.");
  const assets = t.gasTopUp ? await gasCatalog() : await catalog();
  if (data.action === "preview" || data.action === "prepare") {
    const dry = data.action === "preview";
    if (!dry)
      verifyPilotQuote(
        data.dry as unknown as OneClickQuoteResponse,
        t,
        assets,
        true,
      );
    const block = await pilotSnapshot();
    const req = pilotRequest(t, assets, dry);
    const response: OneClickQuoteResponse = session
      ? await api("quote", req, session)
      : await api("quote", req);
    const pricing = verifyPilotQuote(response, t, assets, dry);
    const market = t.buy
      ? await preflight(purchaseIntent(t, pricing.minimum))
      : undefined;
    if (dry) return { pricing: { ...pricing, market }, dry: response };
    const ticket = ticketSchema.parse({
      binding: market?.min,
      deposit: response.quote.depositAddress,
      reference: response.correlationId,
      signature: response.signature,
      minimum: pricing.minimum,
      estimate: pricing.estimate,
      block,
      expires: pricing.expires,
      deadline: pricing.deadline,
      providerDeadline: pricing.providerDeadline,
    });
    checkTicket(t, ticket);
    return { ticket, pricing: { ...pricing, market } };
  }
  const { ticket } = data;
  const path = "status?depositAddress=" + encodeURIComponent(ticket.deposit);
  const current = session
    ? await api(path, undefined, session)
    : await api(path);
  if (data.action === "recheck") {
    const status = bindStatus(current, t, ticket, assets);
    const details = current.swapDetails;
    checkTicket(t, ticket);
    ensure(
      status === "PENDING_DEPOSIT" &&
        Array.isArray(details?.originChainTxHashes) &&
        details.originChainTxHashes.length === 0 &&
        (!details.depositedAmount || details.depositedAmount === "0"),
      "Deposit is not unused.",
    );
    await pilotSnapshot();
    if (t.buy) ensure(ticket.binding);
    const market = t.buy
      ? await preflight(purchaseIntent(t, ticket.minimum), raw(ticket.binding!))
      : undefined;
    return { unused: true, signature: ticket.signature, market };
  }
  return verifyDelivery(
    current,
    t,
    ticket,
    assets,
    data.source,
    data.checkShielded,
  );
}

// Read-only settlement verification. The HTTP handler authenticates the
// wallet first. Only server-fetched provider and chain data are used here.
export async function verifyDelivery(
  current: Awaited<ReturnType<typeof api>>,
  t: PilotTerms,
  ticket: Ticket,
  assets: Assets,
  source?: string,
  checkShielded = false,
): Promise<Result> {
  const status = bindStatus(current, t, ticket, assets);
  const result = { status, verified: false };
  if (!source || status !== "SUCCESS") return result;
  const details = current.swapDetails;
  const origin = details?.originChainTxHashes;
  ensure(
    details?.amountIn === t.amount &&
      (!details.depositedAmount || details.depositedAmount === t.amount) &&
      raw(details.amountOut) >= raw(ticket.minimum),
    "Provider amounts do not match the funded order.",
  );
  let independentSource: ReturnType<typeof shieldedFunding> | undefined;
  if (t.shielded && Array.isArray(origin) && origin.length === 0) {
    // 1Click can settle a shielded deposit without indexing its txid.
    // Require exact, unrefunded funding plus an independent Zcash lookup.
    ensure(
      details.depositedAmount === t.amount && details.refundedAmount === "0",
      "Provider amounts do not match the funded order.",
    );
    if (!checkShielded) return { ...result, issue: "check-shielded" };
    try {
      independentSource = shieldedFunding(
        { auth: { terms: t }, ticket, source },
        await custodyProof({ id: source }),
      );
    } catch {
      return { ...result, issue: "shielded-unverified" };
    }
  } else {
    ensure(
      Array.isArray(origin) &&
        origin.length === 1 &&
        origin[0]?.hash === source,
      "Check the original Zcash ID. The provider record does not match.",
    );
  }
  // The status request has its own correlation ID. Keep the original
  // support reference, after bindStatus checked the exact signed quote.
  const proof = correlate(
    current,
    source,
    ticket.reference,
    t.recipient,
    details.amountOut,
    ticket.signature,
    independentSource,
  );
  const confirmed = await read(async (c) => {
    if (t.gasTopUp)
      return gasDelivery(
        c,
        proof,
        t.recipient,
        raw(ticket.block),
        raw(ticket.minimum),
      );
    const verified = await delivery(
      c,
      {
        recipient: t.recipient,
        reference: ticket.reference,
        source,
        firstBlock: raw(ticket.block),
        spend: raw(ticket.minimum),
      },
      proof,
      new Set(),
      true,
    );
    const blocks = await Promise.all(
      proof.destination.map(async (hash) =>
        String((await c.getTransactionReceipt({ hash })).blockNumber),
      ),
    );
    return {
      blocks,
      delivered: String(verified.delivered),
      available: String(verified.wallet.usdt),
    };
  }).catch((error: unknown) =>
    error instanceof HistoryUnavailable ? error : null,
  );
  if (confirmed instanceof HistoryUnavailable)
    return { ...result, issue: "bsc-history" };
  if (!confirmed) return result;
  return {
    ...confirmed,
    status,
    verified: true,
    recipient: t.recipient,
    source,
    ...(independentSource && { shieldedProof: independentSource }),
    destination: proof.destination,
    minimum: ticket.minimum,
  };
}

// The server can prepare and check a transaction. Only the connected wallet can submit it.
const order = z
  .object({ auth: authSchema, ticket: ticketSchema, source: sourceId })
  .strict();
const tradePayload = z.discriminatedUnion("action", [
  order.extend({
    action: z.literal("review"),
    checkShielded: z.literal(true).optional(),
    paid: z.string().regex(/^(0|[1-9][0-9]{0,77})$/),
    revoke: routeSchema.optional(),
  }),
  order.extend({
    action: z.literal("check-approval"),
    offer: offerSchema,
    paid: z.string().regex(/^(0|[1-9][0-9]{0,77})$/),
  }),
  order.extend({
    action: z.literal("receipt"),
    offer: offerSchema,
    hash,
    approval: hash.optional(),
  }),
]);
export async function trade(rawData: unknown, session?: string) {
  const data = tradePayload.parse(rawData);
  const { auth, ticket, source } = data;
  ensure(
    pilotEnabled() &&
      auth.terms.buy &&
      ticket.binding &&
      (await authorized(
        auth,
        auth.terms.recipient,
        process.env.APP_ORIGIN!,
        true,
      )),
  );
  const t = purchaseIntent(auth.terms, ticket.minimum);
  if (data.action === "check-approval") {
    return read((c) =>
      checkUnusedApproval(c, t, ticket, data.offer, raw(data.paid, true)),
    );
  }
  if (data.action === "receipt") {
    return read((c) =>
      reconcileBuy(
        c,
        t,
        ticket,
        data.offer,
        data.hash.toLowerCase() as Hash,
        data.approval as Hash | undefined,
      ),
    );
  }
  ensure(buying() || data.revoke, "Mainnet purchases paused.");
  const result: Result = data.revoke
    ? { verified: false, status: "REVOKE" }
    : ((await pilot(
        {
          action: "status",
          auth,
          ticket,
          source,
          checkShielded: data.checkShielded,
        },
        session,
      )) as Result);
  ensure(result.issue !== "bsc-history", bscHistoryNotice);
  ensure(
    !result.issue,
    "Recheck shielded inputs and delivery on the original record.",
  );
  return read((c) =>
    nextBuy(c, t, ticket, result, raw(data.paid, true), data.revoke),
  );
}
