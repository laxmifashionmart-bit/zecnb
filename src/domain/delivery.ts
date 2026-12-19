import { getAddress, keccak256, toHex, type Address, type Hash } from "viem";
import { ensure, raw } from "./amount";
import { USDT } from "./registry";
import { bindMarket, type Intent } from "./market";
import { z } from "zod";

const id = z.string().regex(/^0x[a-f0-9]{64}$/);
const credit = z
  .object({
    account: z.string(),
    terms: id,
    received: z.string(),
    remaining: z.string(),
    reserved: z.string(),
    phase: z.enum([
      "funding prompt",
      "funding pending",
      "available",
      "approval prompt",
      "approval pending",
      "swap prompt",
      "swap pending",
      "held",
      "completed",
      "reverted",
    ]),
    hash: id.optional(),
    gas: z.string(),
    version: z.number().int().nonnegative(),
  })
  .strict();
export type Credit = z.infer<typeof credit>;
export type Update =
  | { op: "confirm funding" }
  | { op: "arrival"; delivered: bigint; balance: bigint }
  | { op: "hold" }
  | { op: "reserve"; balance: bigint }
  | { op: "approval" | "swap" }
  | { op: "submitted" | "replacement"; hash: Hash }
  | { op: "rejected" }
  | { op: "final"; success: boolean; gas: bigint };

export function creditKey(account: Address, reference: string) {
  ensure(reference.length > 0 && reference.length < 512);
  return keccak256(toHex("56:" + getAddress(account) + ":" + reference));
}
// Each provider correlation owns one credit. The caller must independently
// verify delivery, nonce replacements and mined receipts before advancing.
export function advance(
  prev: Credit | undefined,
  t: Intent,
  e: Update,
): Credit {
  const { id } = bindMarket(t);
  ensure(t.side === "buy");
  if (!prev) {
    ensure(
      e.op === "confirm funding" &&
        (t.source === "1click-transparent" || t.source === "1click-shielded"),
    );
    return {
      account: t.account,
      terms: id,
      received: "0",
      remaining: "0",
      reserved: "0",
      phase: "funding prompt",
      gas: "0",
      version: 1,
    };
  }
  const c = credit.parse(prev);
  ensure(
    c.account === t.account &&
      (c.terms === id || (e.op === "reserve" && c.phase === "held")),
    "Different order or wallet",
  );
  const { phase } = c;
  const available = raw(c.remaining, true),
    locked = raw(c.reserved, true);
  ensure(available <= raw(c.received, true) && locked <= available);
  c.version++;
  switch (e.op) {
    case "confirm funding":
      throw Error("Deposit already requested");
    case "arrival":
      ensure(phase === "funding pending" && e.delivered > 0n);
      c.remaining = c.received = String(e.delivered);
      c.phase =
        t.target === USDT || e.delivered < t.spend || e.balance < t.spend
          ? "held"
          : "available";
      break;
    case "reserve":
      ensure(
        (phase === "available" || phase === "held") &&
          !locked &&
          t.target !== USDT &&
          available >= t.spend &&
          e.balance >= t.spend,
        "Delivery unavailable",
      );
      c.reserved = String(t.spend);
      c.terms = id;
      c.phase = "available";
      break;
    case "hold":
      ensure(phase === "available" || phase === "reverted");
      c.reserved = "0";
      c.phase = "held";
      break;
    case "approval":
    case "swap":
      ensure(
        phase === "available" && locked === t.spend,
        "Already pending or unreserved",
      );
      c.phase = e.op === "swap" ? "swap prompt" : "approval prompt";
      delete c.hash;
      break;
    case "submitted":
      ensure(phase.endsWith(" prompt"));
      c.phase =
        phase === "funding prompt"
          ? "funding pending"
          : phase === "approval prompt"
            ? "approval pending"
            : "swap pending";
      c.hash = idHash(e.hash);
      break;
    case "replacement":
      ensure(phase === "swap pending" || phase === "approval pending");
      c.hash = idHash(e.hash);
      break;
    case "rejected":
      ensure(phase === "approval prompt" || phase === "swap prompt");
      c.phase = "available";
      break;
    case "final":
      ensure(
        (phase === "swap pending" || phase === "approval pending") &&
          e.gas > 0n,
      );
      c.gas = String(raw(c.gas, true) + e.gas);
      if (!e.success) {
        c.phase = "reverted";
        c.reserved = "0";
      } else if (phase === "approval pending") c.phase = "available";
      else {
        c.phase = "completed";
        c.remaining = String(available - locked);
        c.reserved = "0";
      }
  }
  return credit.parse(c);
}
function idHash(h: Hash) {
  return id.parse(h.toLowerCase());
}
export function budget(t: Intent, credit: Credit) {
  ensure(
    credit.terms === bindMarket(t).id &&
      credit.phase === "available" &&
      raw(credit.reserved) === t.spend &&
      raw(credit.remaining) >= t.spend,
  );
  const gas = t.gasCap - raw(credit.gas, true);
  ensure(gas > 0n);
  return gas;
}
