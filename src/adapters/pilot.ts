import { verifyInvite } from "../domain/invitation";
import {
  verifyQuoteSignature,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import {
  getAddress,
  isAddress,
  verifyMessage,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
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
import { USDT } from "../domain/registry";
import { ensure, raw } from "../domain/amount";
import {
  pilotMessage,
  authSchema,
  ticketSchema,
  sourceId,
  checkTicket,
  type PilotTerms,
  type Ticket,
  type Auth,
  type Result,
} from "../domain/pilot";

export function pilotEnabled() {
  const a = process.env.ZECNB_PILOT_RECIPIENT;
  return !!(
    process.env.ZECNB_ENABLE_ZEC_PILOT === "true" &&
    process.env.ONECLICK_API_KEY?.trim() &&
    (a
      ? isAddress(a) && a !== zeroAddress
      : !!process.env.ZECNB_PILOT_PUBLIC_KEY) &&
    process.env.APP_ORIGIN?.startsWith("https://")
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
      auth: authSchema,
      ticket: ticketSchema,
      source: sourceId.optional(),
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
  return verifyMessage({
    address: recipient,
    message: pilotMessage(t, origin),
    signature: auth.signature as Hex,
  });
}
type Assets = Awaited<ReturnType<typeof catalog>>;
export function pilotRequest(t: PilotTerms, assets: Assets, dry: boolean) {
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
    confidentiality: "public",
    depositMode: "SIMPLE",
    connectedWallets: [t.refund, t.recipient],
  };
}
function safeFields(
  r: OneClickQuoteResponse,
  t: PilotTerms,
  assets: Assets,
  dry: boolean,
) {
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
    confidentiality: "public",
    depositMode: "SIMPLE",
    connectedWallets: [t.refund, t.recipient],
  };
  ensure(
    r.correlationId &&
      r.timestamp &&
      q.amountIn === t.amount &&
      raw(q.minAmountOut) >= raw(t.floor) &&
      raw(q.amountOut) >= raw(q.minAmountOut),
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
  ensure(
    Object.entries(expected).every(
      ([k, v]) =>
        JSON.stringify(v) === JSON.stringify(req[k as keyof typeof req]),
    ) && Object.keys(req).every((k) => Object.hasOwn(expected, k)),
    "Unexpected provider terms",
  );
}
export function verifyPilotQuote(
  r: OneClickQuoteResponse,
  t: PilotTerms,
  assets: Assets,
  dry: boolean,
) {
  safeFields(r, t, assets, dry);
  const result = matchQuote(
    r,
    pilotRequest(t, assets, dry),
    t.amount,
    new Set(),
  );
  return {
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
  safeFields(r, t, assets, false);
  ensure(
    r.signature === ticket.signature &&
      r.correlationId === ticket.reference &&
      r.quote.depositAddress === ticket.deposit &&
      r.quote.minAmountOut === ticket.minimum &&
      r.quote.amountOut === ticket.estimate &&
      Date.parse(r.quote.deadline ?? "") === ticket.deadline &&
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
export async function pilot(data: z.infer<typeof payload>) {
  ensure(pilotEnabled());
  const t = data.auth.terms;
  const configured = process.env.ZECNB_PILOT_RECIPIENT;
  if (
    !configured &&
    !(await verifyInvite(
      process.env.ZECNB_PILOT_PUBLIC_KEY!,
      data.auth.invitation ?? "",
      pilotMessage(t, process.env.APP_ORIGIN!),
    ))
  )
    return { error: "Access denied." };
  if (
    !(await authorized(
      data.auth,
      configured ? getAddress(configured) : t.recipient,
      process.env.APP_ORIGIN!,
      data.action === "status",
    ))
  )
    return { error: "Access denied or expired." };
  const assets = await catalog();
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
    const response: OneClickQuoteResponse = await api(
      "quote",
      pilotRequest(t, assets, dry),
    );
    const pricing = verifyPilotQuote(response, t, assets, dry);
    if (dry) return { pricing, dry: response };
    const ticket = ticketSchema.parse({
      deposit: response.quote.depositAddress,
      reference: response.correlationId,
      signature: response.signature,
      minimum: pricing.minimum,
      estimate: pricing.estimate,
      block,
      expires: pricing.expires,
      deadline: pricing.deadline,
    });
    checkTicket(t, ticket);
    return { ticket, pricing };
  }
  const { ticket } = data;
  const current = await api(
    "status?depositAddress=" + encodeURIComponent(ticket.deposit),
  );
  const status = bindStatus(current, t, ticket, assets);
  const details = current.swapDetails;
  if (data.action === "recheck") {
    checkTicket(t, ticket);
    ensure(
      status === "PENDING_DEPOSIT" &&
        Array.isArray(details?.originChainTxHashes) &&
        details.originChainTxHashes.length === 0 &&
        (!details.depositedAmount || details.depositedAmount === "0"),
      "Deposit is not unused.",
    );
    await pilotSnapshot();
    return { unused: true, signature: ticket.signature };
  }
  const result: Result = { status, verified: false };
  if (!data.source || status !== "SUCCESS") return result;
  const origin = details?.originChainTxHashes;
  ensure(
    Array.isArray(origin) &&
      origin.length === 1 &&
      sourceId.parse(origin[0].hash) === data.source,
  );
  ensure(
    details.amountIn === t.amount &&
      (!details.depositedAmount || details.depositedAmount === t.amount) &&
      raw(details.amountOut) >= raw(ticket.minimum),
  );
  const proof = correlate(
    current,
    origin[0].hash,
    ticket.reference,
    t.recipient,
    details.amountOut,
  );
  const confirmed = await read(async (c) => {
    const verified = await delivery(
      c,
      {
        recipient: t.recipient,
        reference: ticket.reference,
        source: origin[0].hash,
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
  }).catch(() => null);
  if (!confirmed) return result;
  return {
    ...confirmed,
    status,
    verified: true,
    recipient: t.recipient,
    source: data.source,
    destination: proof.destination,
    minimum: ticket.minimum,
  };
}
