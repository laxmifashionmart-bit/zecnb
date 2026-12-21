import {
  verifyQuoteSignature,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import { getAddress, type Address, type Hash } from "viem";
import { z } from "zod";
import { ensure, raw } from "../domain/amount";
import { USDT, CAKE } from "../domain/registry";
import { transparent } from "../domain/zcash";
import { hash } from "../domain/evidence";
import type { shieldedFunding } from "./funding-proof";
const root = "https://1click.chaindefuser.com/v0/";
const schema = z.object({
  blockchain: z.string(),
  symbol: z.string(),
  decimals: z.number(),
  assetId: z.string().min(1),
  contractAddress: z.string().nullish(),
});
export function resolveAssets(data: unknown) {
  const rows = z.array(schema).parse(data);
  const find = (
    chain: string,
    symbol: string,
    decimals: number,
    address?: Address,
  ) => {
    const all = rows.filter(
      (r) => r.blockchain === chain && r.symbol === symbol,
    );
    ensure(
      all.length === 1 &&
        all[0].decimals === decimals &&
        (address
          ? getAddress(all[0].contractAddress || "") === address
          : !all[0].contractAddress),
      "Token registry mismatch",
    );
    return all[0].assetId;
  };
  return {
    source: find("zec", "ZEC", 8),
    target: find("bsc", "USDT", 18, USDT),
    cake: rows.some(
      (t) =>
        t.blockchain === "bsc" &&
        t.contractAddress?.toLowerCase() === CAKE.toLowerCase() &&
        t.decimals === 18,
    ),
  };
}
export const backoff = (attempt: number, retryAfter = 0) =>
  Math.max(
    retryAfter,
    Math.min(30000, 1000 * 2 ** Math.min(5, attempt)) +
      Math.floor(Math.random() * 500),
  );
let next = 0;
export async function api(path: string, body?: unknown, session?: string) {
  ensure(Date.now() >= next, "Rate limited");
  const res = await fetch(root + path, {
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session } : {}),
      ...(process.env.ONECLICK_API_KEY
        ? { "X-API-Key": process.env.ONECLICK_API_KEY }
        : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(9000),
    redirect: "error",
    cache: "no-store",
  });
  if (res.status === 429) {
    const h = res.headers.get("retry-after") || "30";
    next =
      Date.now() +
      backoff(3, Number(h) * 1000 || Date.parse(h) - Date.now() || 30000);
  }
  ensure(res.ok, "Provider unavailable");
  return res.json();
}
export const catalog = async () => resolveAssets(await api("tokens"));
export interface RequestPlan {
  recipient: Address;
  refund: string;
  amount: string;
  exactInput?: boolean;
  cap: string;
  deadline: string;
  slip: number;
}
export function request(
  p: RequestPlan,
  assets: { source: string; target: string },
  dry: boolean,
) {
  ensure(
    transparent(p.refund) &&
      Date.parse(p.deadline) > Date.now() + 300000 &&
      Number.isInteger(p.slip) &&
      p.slip >= 0 &&
      p.slip <= 500,
  );
  raw(p.amount);
  raw(p.cap);
  return {
    dry,
    swapType: p.exactInput ? "EXACT_INPUT" : "EXACT_OUTPUT",
    slippageTolerance: p.slip,
    originAsset: assets.source,
    destinationAsset: assets.target,
    amount: p.amount,
    depositType: "ORIGIN_CHAIN",
    recipientType: "DESTINATION_CHAIN",
    refundType: "ORIGIN_CHAIN",
    quoteWaitingTimeMs: 0,
    insured: false,
    appFees: [],
    recipient: getAddress(p.recipient),
    refundTo: p.refund,
    deadline: p.deadline,
  };
}
type Req = ReturnType<typeof request>;
export function matchQuote(
  r: OneClickQuoteResponse,
  req: Req,
  cap: string,
  seen: Set<string>,
  now = Date.now(),
  validatedDepositEnd?: number,
) {
  const q = r.quote;
  for (const [k, v] of Object.entries(req))
    ensure(
      JSON.stringify(r.quoteRequest[k as keyof Req]) === JSON.stringify(v),
      "Substituted request",
    );
  ensure(
    Object.keys(r.quoteRequest).every((k) => Object.hasOwn(req, k)),
    "Unexpected quote option",
  );
  const stamp = Date.parse(r.timestamp),
    end = Date.parse(req.deadline);
  ensure(
    Number.isFinite(stamp) &&
      stamp <= now + 3000 &&
      stamp > now - 30000 &&
      end > now + 300000,
    "Expired quote",
  );
  ensure(
    !q.depositMemo &&
      !seen.has(r.signature) &&
      raw(q.amountIn) <= raw(cap) &&
      raw(q.amountOut) >= raw(q.minAmountOut) &&
      (req.swapType === "EXACT_INPUT"
        ? q.amountIn === req.amount
        : q.amountOut === req.amount && raw(q.minAmountOut) >= raw(req.amount)),
    "Quote refused",
  );
  if (!req.dry) {
    ensure(
      q.depositAddress &&
        transparent(q.depositAddress) &&
        !seen.has(q.depositAddress) &&
        Date.parse(q.deadline || "") === (validatedDepositEnd ?? end),
      "Unusable deposit",
    );
    seen.add(q.depositAddress);
  } else ensure(!q.depositAddress, "Dry response contained a deposit");
  seen.add(r.signature);
  return {
    amountIn: q.amountIn,
    net: q.minAmountOut,
    estimate: q.amountOut,
    time: q.timeEstimate ?? null,
    expires: stamp + 30000,
    deadline: end,
    refundFee: q.refundFee ?? null,
    withdrawFee: q.withdrawFee ?? null,
  };
}
export function signed(
  r: OneClickQuoteResponse,
  req: Req,
  cap: string,
  seen: Set<string>,
) {
  ensure(verifyQuoteSignature(r), "Invalid provider signature");
  return matchQuote(r, req, cap, seen);
}
export const previewEnabled = () =>
  !!process.env.ONECLICK_API_KEY && process.env.ZECNB_ALLOW_DRY === "true";
export async function preview(p: RequestPlan) {
  ensure(previewEnabled() && Date.parse(p.deadline) <= Date.now() + 7200000);
  const req = request(p, await catalog(), true);
  return signed(await api("quote", req), req, p.cap, new Set());
}
export const states = [
  "PENDING_DEPOSIT",
  "KNOWN_DEPOSIT_TX",
  "INCOMPLETE_DEPOSIT",
  "PROCESSING",
  "SUCCESS",
  "REFUNDED",
  "FAILED",
];
export function statusName(s: unknown) {
  return typeof s === "string" && states.includes(s) ? s : "UNKNOWN";
}
export function correlate(
  data: unknown,
  source: string,
  ref: string,
  recipient: Address,
  expected: string,
  boundSignature?: string,
  independentSource?: ReturnType<typeof shieldedFunding>,
) {
  // Only the authenticated status handler can supply a server-checked
  // Zcash receipt. Never substitute it for a conflicting provider hash.
  if (independentSource)
    ensure(boundSignature && independentSource.source === source);
  const detail = z
    .object({
      status: z.literal("SUCCESS"),
      quoteResponse: z.object({
        // The status request ID differs from the quote request ID. When
        // absent on the nested quote, require its exact verified signature.
        ...(boundSignature
          ? {
              correlationId: z.literal(ref).optional(),
              signature: z.literal(boundSignature),
            }
          : { correlationId: z.literal(ref) }),
        quoteRequest: z.object({ recipient: z.literal(recipient) }),
      }),
      swapDetails: z.object({
        amountOut: z.literal(expected),
        originChainTxHashes: independentSource
          ? z.tuple([])
          : z.array(z.object({ hash: z.literal(source) })).length(1),
        destinationChainTxHashes: z.array(z.object({ hash })).min(1).max(8),
      }),
    })
    .parse(data);
  return {
    source,
    reference: ref,
    recipient,
    destination: detail.swapDetails.destinationChainTxHashes.map(
      (x) => x.hash.toLowerCase() as Hash,
    ),
    amount: raw(expected),
  };
}
export const original = z
  .object({
    source: z.string().regex(/^(0x)?[a-fA-F0-9]{64}$/),
    reference: z.string().min(1).max(150),
    recipient: z.string().transform((s) => getAddress(s)),
    firstBlock: z.string(),
    spend: z.string(),
  })
  .strict();
export async function track(
  deposit: string,
  signature: string,
  order?: z.infer<typeof original>,
) {
  ensure(transparent(deposit) && process.env.ONECLICK_API_KEY);
  const data = await api(
    "status?depositAddress=" + encodeURIComponent(deposit),
  );
  ensure(
    verifyQuoteSignature(data.quoteResponse) &&
      !data.quoteResponse.quoteRequest.dry &&
      data.quoteResponse.signature === signature &&
      data.quoteResponse.quote.depositAddress === deposit,
  );
  if (order && data.status === "SUCCESS") {
    const assets = await catalog();
    const { quoteRequest: req, quote } = data.quoteResponse;
    ensure(
      req.originAsset === assets.source &&
        req.destinationAsset === assets.target &&
        req.depositType === "ORIGIN_CHAIN" &&
        req.recipientType === "DESTINATION_CHAIN" &&
        req.refundType === "ORIGIN_CHAIN" &&
        transparent(req.refundTo) &&
        !quote.depositMemo &&
        raw(quote.minAmountOut) >= raw(order.spend),
    );
    const proof = correlate(
      data,
      order.source,
      order.reference,
      order.recipient,
      data.swapDetails.amountOut,
    );
    const { read } = await import("./bsc");
    const { delivery } = await import("./settlement");
    const { delivered, wallet, covered } = await read((c) =>
      delivery(
        c,
        {
          ...order,
          firstBlock: raw(order.firstBlock),
          spend: raw(order.spend),
        },
        proof,
        new Set(),
        true,
      ),
    );
    return {
      providerReported: "SUCCESS",
      verified: true,
      delivered,
      available: wallet.usdt,
      covered,
    };
  }
  return { providerReported: statusName(data.status), verified: false };
}

export function confirmBudget(
  plan: { spend: bigint; depositCap: bigint; expiry: bigint },
  offer: { amountIn: string; net: string; expires: number; deadline: number },
  wallet: { available: bigint; fee: bigint; transparent: bigint },
  accepted: boolean,
  now = Date.now(),
) {
  const amount = raw(offer.amountIn),
    net = raw(offer.net);
  ensure(
    accepted &&
      now < offer.expires &&
      now < offer.deadline &&
      BigInt(offer.deadline) < plan.expiry * 1000n,
    "Review expired or not accepted",
  );
  ensure(
    plan.spend > 0n &&
      net >= plan.spend &&
      amount <= plan.depositCap &&
      wallet.fee > 0n &&
      wallet.available >= amount &&
      wallet.transparent >= amount + wallet.fee,
    "Short delivery, unverified fee or insufficient funds",
  );
  return { debit: amount + wallet.fee, surplus: net - plan.spend };
}
