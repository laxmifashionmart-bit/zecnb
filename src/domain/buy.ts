import { z } from "zod";
import { formatUnits, type Hash } from "viem";
import { ensure, raw, seconds, json } from "./amount";
import {
  bindMarket,
  contract,
  policy,
  pathsFor,
  checkPath,
  approve,
  swap,
  assertCall,
  type Intent,
} from "./market";
import { USDT } from "./registry";
import { decision } from "./order";
import { proof } from "./proof";
import type { PilotTerms, Ticket } from "./pilot";

const units = z.string().regex(/^[1-9][0-9]{0,77}$/);
const address = z.string().transform(contract);
const hash = z
  .string()
  .regex(/^0x[0-9a-f]{64}$/)
  .transform((v) => v as Hash);
export const buyPlan = z
  .object({
    target: address,
    decimals: z.number().int().min(0).max(36),
    symbol: z.string().min(1).max(48),
    code: hash,
    implementation: hash,
    floor: units,
    spend: units.optional(),
    slip: z.number().int().min(0).max(500),
    gasCap: units,
    expiry: units,
  })
  .strict()
  .refine(
    (p) =>
      p.target !== USDT &&
      pathsFor(p.target, "buy").length > 0 &&
      raw(p.expiry) < 10000000000n,
  );
export type BuyPlan = z.infer<typeof buyPlan>;
export type Selection = {
  gasTopUp?: true;
  plan?: BuyPlan;
  zec: string;
  minimum: string;
};
export function purchaseMessage(b: BuyPlan) {
  return [
    "BEP-20 purchase plan · separate confirmation required",
    "Target: " + b.target + " (" + b.decimals + " decimals)",
    "Code: " + b.code,
    "Implementation: " + b.implementation,
    "USDT spend: " +
      (b.spend
        ? formatUnits(BigInt(b.spend), 18)
        : "firm guaranteed USDT minimum"),
    "Minimum target units: " + formatUnits(BigInt(b.floor), b.decimals),
    "Slippage (bps): " + b.slip,
    "Gas budget (BNB): " + formatUnits(BigInt(b.gasCap), 18),
    "Purchase expiry: " + new Date(Number(b.expiry) * 1000).toISOString(),
    "Route policy: " + policy,
  ];
}
export function purchaseIntent(t: PilotTerms, minimum: string): Intent {
  const p = t.buy;
  ensure(
    p &&
      raw(minimum) >= raw(t.floor) &&
      (!p.spend || raw(p.spend) <= raw(t.floor)),
    "Funding shortfall",
  );
  const order: Intent = {
    version: 2,
    chain: 56,
    policy,
    side: "buy",
    source: t.shielded ? "1click-shielded" : "1click-transparent",
    account: t.recipient,
    settlement: USDT,
    target: p.target,
    decimals: p.decimals,
    code: p.code,
    implementation: p.implementation,
    floor: raw(p.floor),
    spend: raw(p.spend ?? minimum),
    slip: BigInt(p.slip),
    gasCap: raw(p.gasCap),
    expiry: raw(p.expiry),
    depositCap: raw(t.amount),
  };
  bindMarket(order);
  return order;
}
export const routeSchema = z
  .object({
    venue: z.enum(["V2", "V3"]),
    path: z.array(address).min(2).max(3),
    fees: z.array(z.number().int()).max(2),
  })
  .strict();
export const indicationSchema = z
  .object({
    route: routeSchema,
    quote: units,
    min: units,
    gas: units,
    impact: z.string().regex(/^\d{1,9}$/),
    block: units,
  })
  .strict();
export type Indication = z.infer<typeof indicationSchema>;
export function checkIndication(order: Intent, q: Indication, binding = 0n) {
  checkPath(q.route, order.target, "buy");
  const result = decision(raw(q.quote), order.floor, order.slip, binding);
  ensure(
    !result.reason && raw(q.min) === result.min && raw(q.gas) <= order.gasCap,
    "Price or gas limit failed.",
  );
}
export const offerSchema = z
  .object({
    action: z.enum(["reset", "approve", "swap", "revoke"]),
    order: hash,
    route: routeSchema,
    quote: units,
    min: units,
    deadline: units,
    block: units,
    gas: units,
    gasPrice: units,
    nonce: z.number().int().min(0).safe(),
    to: address,
    data: z.string().regex(/^0x[0-9a-f]{8,2048}$/),
  })
  .strict();
export type Offer = z.infer<typeof offerSchema>;
export const purchaseState = z
  .object({
    paid: z.string().regex(/^(0|[1-9][0-9]{0,77})$/),
    steps: z
      .array(
        z
          .object({ action: offerSchema.shape.action, hash, gas: units })
          .strict(),
      )
      .max(12),
    pending: z
      .object({
        offer: offerSchema,
        hash: hash.optional(),
        // Older records predate explicit handling of Noir's nonce rejection.
        startedAt: z.number().int().positive().safe().optional(),
      })
      .strict()
      .optional(),
    approved: routeSchema.optional(),
    receipt: proof.optional(),
    stopped: z.boolean().optional(),
  })
  .strict();
export type PurchaseState = z.infer<typeof purchaseState>;
export const initialPurchase = (): PurchaseState => ({ paid: "0", steps: [] });

export function validateOffer(
  order: Intent,
  ticket: Ticket,
  o: Offer,
  paid: bigint,
  now: bigint = seconds(Date.now()),
) {
  const binding = ticket.binding;
  ensure(
    binding && o.order === bindMarket(order).id && paid >= 0n,
    "Wrong order",
  );
  checkPath(o.route, order.target, "buy");
  ensure(
    raw(o.deadline) > now && raw(o.deadline) <= now + 94n,
    "Expired review",
  );
  ensure(
    raw(o.gas) * raw(o.gasPrice) + paid <= order.gasCap,
    "Gas budget exceeded",
  );
  if (o.action !== "revoke") {
    const check = decision(raw(o.quote), order.floor, order.slip, raw(binding));
    ensure(
      !check.reason &&
        raw(o.min) === check.min &&
        raw(o.deadline) <= order.expiry,
      "Below your minimum or expired",
    );
  }
  const call =
    o.action === "swap"
      ? swap(order.account, o.route, order.spend, raw(o.min), raw(o.deadline))
      : approve(
          order.account,
          o.route,
          o.action === "approve" ? order.spend : 0n,
        );
  assertCall({ ...call, to: o.to, data: o.data as Hash }, call);
  return call;
}
export function revalidate(
  order: Intent,
  ticket: Ticket,
  first: Offer,
  next: Offer,
  paid: bigint,
  now: bigint = seconds(Date.now()),
) {
  const tx = validateOffer(order, ticket, first, paid, now);
  validateOffer(order, ticket, next, paid, now);
  ensure(
    first.action === next.action,
    "Terms changed. The required wallet action changed. Review again.",
  );
  ensure(
    first.nonce === next.nonce,
    "Nonce changed. Check BSC activity before reviewing again.",
  );
  ensure(
    json(first.route) === json(next.route),
    "Route changed. Review the new path, fees and spender.",
  );
  ensure(
    raw(next.block) >= raw(first.block) &&
      raw(first.deadline) <= raw(next.deadline),
    "Terms changed. The refreshed block or deadline is older. Review again.",
  );
  ensure(
    raw(first.gas) >= raw(next.gas) && first.gasPrice === next.gasPrice,
    "Terms changed. Review updated network fees.",
  );

  // A pool's last few output digits often move between blocks. This is
  // a review threshold only, never additional slippage on the transaction.
  if (first.action !== "revoke") {
    const before = raw(first.quote),
      fresh = raw(next.quote);
    const drift = before > fresh ? before - fresh : fresh - before;
    const tolerance = order.slip < 5n ? order.slip : 5n;
    ensure(
      drift * 10_000n <= before * tolerance,
      "Terms changed. The estimated output moved. Review the refreshed price.",
    );
    ensure(
      fresh >= raw(first.min),
      "Terms changed. Price below the reviewed minimum. Keep USDT or review later.",
    );
    if (first.action === "swap") {
      // Submit only the original bytes. They must still enforce both the
      // reviewed minimum and every minimum computed from the fresh quote.
      ensure(
        !decision(
          fresh,
          order.floor,
          order.slip,
          raw(ticket.binding!),
          raw(first.min),
        ).reason,
        "Terms changed. A higher minimum is required. Review the updated swap.",
      );
    }
  }
  return tx;
}
