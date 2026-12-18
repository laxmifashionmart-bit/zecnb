import {
  maxUint256,
  getAddress,
  keccak256,
  toHex,
  zeroAddress,
  type Address,
} from "viem";
import {
  ensure,
  json,
  type Tokens,
  type Zatoshis,
  type Wei,
  type Bps,
  type Seconds,
} from "./amount";
import { CAKE, USDT, registry } from "./registry";
export type Terms = Readonly<{
  version: 1;
  mode: "simulation" | "live";
  chain: 56;
  source: "zcash:mainnet" | "fixture";
  funding: "shielded" | "transparent";
  provider: "replay" | "1click" | "rhea";
  recipient: Address;
  registry: string;
  input: Address;
  output: Address;
  depositCap: Zatoshis;
  delivery: Tokens;
  spend: Tokens;
  floor: Tokens;
  slip: Bps;
  gas: Wei;
  expiry: Seconds;
  fundBy: Seconds;
}>;
export function bind(t: Terms) {
  ensure(
    t.version === 1 &&
      t.chain === 56 &&
      t.registry === registry &&
      t.input === USDT &&
      t.output === CAKE &&
      getAddress(t.recipient) === t.recipient &&
      t.recipient !== zeroAddress,
  );
  ensure(
    t.mode === "live"
      ? t.source === "zcash:mainnet" && t.provider !== "replay"
      : t.source === "fixture" && t.provider === "replay",
  );
  ensure(
    t.delivery >= t.spend &&
      t.spend > 0n &&
      t.floor > 0n &&
      t.slip >= 0n &&
      t.slip <= 500n &&
      t.gas > 0n &&
      t.depositCap > 0n &&
      t.fundBy < t.expiry &&
      t.fundBy > 0n &&
      t.expiry < 10000000000n,
    "Invalid terms or slippage above 500 bps",
  );
  return {
    terms: Object.freeze({ ...t }),
    digest: keccak256(
      toHex(json(Object.entries(t).sort(([a], [b]) => a.localeCompare(b)))),
    ),
  };
}
export function decision(
  q: bigint,
  u: bigint,
  b: bigint,
  r = 0n,
  immutable?: bigint,
) {
  ensure(
    [q, u, r, immutable ?? 0n].every((x) => x <= maxUint256) &&
      q > 0n &&
      u > 0n &&
      r >= 0n &&
      b >= 0n &&
      b < 10000n,
    "Invalid quote",
  );
  const local = (q * (10000n - b) + 9999n) / 10000n;
  const min = [local, u, r].reduce((x, y) => (x > y ? x : y));
  const reason =
    q < min
      ? "below minimum"
      : immutable !== undefined && (immutable < min || immutable > q)
        ? "unsafe call"
        : null;
  return {
    min: immutable !== undefined && immutable > min ? immutable : min,
    reason,
  };
}
type Checks = {
  now: bigint;
  recipient: Address;
  fresh: boolean;
  bnb: bigint;
  gas: bigint;
  q: bigint;
  routeMin?: bigint;
  immutable?: bigint;
};
export function gate(t: Terms, x: Checks) {
  if (x.recipient !== t.recipient) return "account changed";
  if (t.expiry <= x.now) return "expired";
  if (!x.fresh) return "stale";
  if (x.gas <= 0n || x.gas > t.gas || x.bnb < x.gas) return "gas";
  return decision(x.q, t.floor, t.slip, x.routeMin, x.immutable).reason;
}
export function funding(
  t: Terms,
  x: Checks & { deposit: bigint; fee: bigint; available: bigint; net: bigint },
) {
  return (
    gate(t, x) ??
    (x.now >= t.fundBy
      ? "deadline"
      : x.net < t.delivery
        ? "short"
        : x.deposit <= 0n || x.deposit > t.depositCap
          ? "cap"
          : x.fee <= 0n || x.available < x.deposit + x.fee
            ? "source funds"
            : "review funding")
  );
}
export function purchase(
  t: Terms,
  x: Checks & {
    delivered: bigint;
    balance: bigint;
    allowance: bigint;
    simulated: boolean;
  },
) {
  if (x.delivered < t.delivery) return "short";
  if (x.balance < t.spend) return "balance";
  return (
    gate(t, x) ??
    (x.allowance < t.spend
      ? x.allowance
        ? "reset"
        : "approve"
      : !x.simulated
        ? "simulation failed"
        : "review purchase")
  );
}
const transitions = {
  draft: { quote: "preview" },
  preview: { review: "fundingReview", edit: "draft" },
  fundingReview: {
    reject: "rejected",
    cancel: "preview",
    confirm: "pending",
    timeout: "uncertain",
  },
  uncertain: { found: "pending", unknown: "uncertain" },
  pending: {
    match: "verifying",
    unknown: "pending",
    fail: "failed",
    refund: "refundPending",
  },
  failed: { refund: "refundPending", match: "verifying" },
  refundPending: { report: "refundReported" },
  refundReported: { prove: "refundVerified" },
  refundVerified: {},
  verifying: {
    partial: "short",
    final: "funded",
    conflict: "disputed",
    wait: "verifying",
    reorg: "pending",
  },
  short: { match: "verifying", refund: "refundPending" },
  funded: {
    skip: "skipped",
    expire: "expired",
    hold: "held",
    approve: "approving",
    review: "purchaseReview",
  },
  approving: {
    confirmed: "funded",
    reject: "funded",
    timeout: "approvalUnknown",
  },
  approvalUnknown: { found: "funded" },
  purchaseReview: {
    cancel: "funded",
    reject: "funded",
    confirm: "submitted",
    timeout: "swapUnknown",
    skip: "skipped",
    expire: "expired",
  },
  swapUnknown: { found: "submitted" },
  submitted: {
    final: "settled",
    fail: "reverted",
    conflict: "disputed",
    replace: "submitted",
    wait: "submitted",
  },
  skipped: { hold: "held", refresh: "funded" },
  reverted: { hold: "held" },
  expired: { hold: "held" },
  rejected: { edit: "draft" },
  held: { return: "returnReview" },
  settled: { return: "returnReview" },
  returnReview: { cancel: "returnCanceled" },
  returnCanceled: {},
  disputed: {},
} as const;
export type Phase = keyof typeof transitions;
export type Event = { [K in Phase]: keyof (typeof transitions)[K] }[Phase];
export function step(s: Phase, e: Event): Phase {
  const next = (transitions[s] as Partial<Record<Event, Phase>>)[e];
  ensure(next, "Invalid transition: " + s + " / " + e);
  return next;
}
