import { z } from "zod";
import { ensure, raw } from "./amount";
export const marketId = "izec-ixlmusdc.v1.tmplr.near",
  collateralId = "nep141:zec.omft.near",
  debtId =
    "nep245:v2_1.omni.hot.tg:1100_111bzQBB65GxAPAVoxqmMcgYo5oS3txhqs1Uh1cgahKQUeTUq1TJu",
  usdtId = "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near";
export const accountId = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/);
export const units = z.string().regex(/^(0|[1-9][0-9]{0,37})$/);
export type Rates = {
  time: number;
  zec: number;
  usdc: number;
  apy: number;
  max: number;
  liquidation: number;
  liquidity: string;
  minimum: string;
  withdrawal: string;
  fee: string;
  relay: boolean;
  relayRead?: "missing" | "unavailable" | "verified";
};
export type Position = {
  collateral: string;
  debt: string;
  interest: string;
  fees: string;
  pending: string;
  inFlight: string;
};
export const draft = z
  .object({
    version: z.literal(1),
    zec: z.string().max(28),
    usdc: z.string().max(28),
    days: z.number().int().min(1).max(365),
  })
  .strict();
export const launchLimit = 3500;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
// Price precision is 1e-8 USD. Round the debt price up and collateral price down.
export function risk(r: Rates, c: bigint, d: bigint, shock = 0) {
  ensure(
    c > 0n && d >= 0n && Number.isInteger(shock) && shock >= 0 && shock <= 95,
  );
  const price =
      (BigInt(Math.floor(r.zec * 1e8)) * (100n - BigInt(shock))) / 100n,
    stable = BigInt(Math.ceil(r.usdc * 1e8));
  ensure(
    price > 0n &&
      stable > 0n &&
      r.max > 0 &&
      r.max < r.liquidation &&
      r.liquidation <= 10000,
  );
  const locked = c * price,
    owed = d * 10n * stable,
    limit = BigInt(Math.min(launchLimit, r.max));
  const max = (locked * limit) / (100000n * stable),
    pool = raw(r.liquidity, true);
  return {
    ltv: Number(ceil(owed * 10000n, locked)),
    liquidating: owed * 10000n >= locked * BigInt(r.liquidation),
    max: max < pool ? max : pool,
    threshold: Number(ceil(owed * 10000n, c * BigInt(r.liquidation))) / 1e8,
    health: d
      ? Number((locked * BigInt(r.liquidation)) / (owed * 10n)) / 1000
      : null,
  };
}
export function projectedInterest(
  principal: bigint,
  apy: number,
  days: number,
) {
  ensure(
    Number.isInteger(days) &&
      days > 0 &&
      days <= 365 &&
      Number.isFinite(apy) &&
      apy >= 0 &&
      apy <= 10,
  );
  const rate = Math.ceil(Math.expm1((Math.log1p(apy) * days) / 365) * 1e12);
  return ceil(principal * BigInt(rate), 1000000000000n);
}
export function minimumCollateral(r: Rates) {
  const enter = raw(r.minimum);
  const exit = raw(r.withdrawal) + raw(r.fee, true);
  return enter > exit ? enter : exit;
}
export function checkOpen(r: Rates, c: bigint, d: bigint) {
  ensure(c >= raw(r.minimum), "Below the ZEC bridge minimum.");
  ensure(
    c >= minimumCollateral(r),
    "Too little ZEC for a withdrawal after fees.",
  );
  ensure(d > 0n && d <= raw(r.liquidity, true), "Insufficient USDC liquidity.");
  ensure(
    d <= risk(r, c, d).max,
    "Reduce the loan or add ZEC to stay inside the starting limit.",
  );
}
export type Rehearsal = {
  borrowed: bigint;
  minimumUsdt?: bigint;
  locked: bigint;
  owed: bigint;
  paid: bigint;
  returned: bigint;
  stage: "posted" | "borrowed" | "delivered" | "repaid" | "released";
};
export type Step =
  | { kind: "post" | "add" | "repay"; amount: bigint }
  | { kind: "draw"; amount: bigint; days: number }
  | {
      kind: "deliver";
      quote: {
        asset: string;
        expires: number;
        input: string;
        output: string;
        minimum: string;
        decimals: number;
      };
    }
  | { kind: "release" };
export function nextLoan(
  r: Rates,
  s: Rehearsal | undefined,
  a: Step,
): Rehearsal {
  if ("amount" in a) ensure(a.amount > 0n);
  if (a.kind === "post") {
    ensure(!s && a.amount >= raw(r.minimum));
    return {
      borrowed: 0n,
      locked: a.amount,
      owed: 0n,
      paid: 0n,
      returned: 0n,
      stage: "posted",
    };
  }
  ensure(s && s.stage !== "released");
  switch (a.kind) {
    case "draw":
      ensure(s.stage === "posted");
      checkOpen(r, s.locked, a.amount);
      return {
        ...s,
        stage: "borrowed",
        borrowed: a.amount,
        owed: a.amount + projectedInterest(a.amount, r.apy, a.days),
      };
    case "add":
      ensure(a.amount >= raw(r.minimum), "Below the ZEC bridge minimum.");
      return { ...s, locked: s.locked + a.amount };
    case "deliver":
      ensure(s.stage === "borrowed");
      ensure(
        a.quote.asset === usdtId &&
          a.quote.decimals === 18 &&
          raw(a.quote.input) === s.borrowed &&
          a.quote.expires > Date.now() &&
          a.quote.expires <= Date.now() + 33000 &&
          raw(a.quote.minimum) <= raw(a.quote.output),
        "Refresh the 1Click quote before rehearsing delivery.",
      );
      return { ...s, minimumUsdt: raw(a.quote.minimum), stage: "delivered" };
    case "repay":
      ensure(a.amount <= s.owed, "Repayment exceeds the projected debt.");
      return {
        ...s,
        stage: s.owed === a.amount ? "repaid" : s.stage,
        owed: s.owed - a.amount,
        paid: s.paid + a.amount,
      };
    case "release": {
      ensure(s.owed === 0n, "Repay the entire debt before withdrawal.");
      const returned = s.locked - raw(r.fee, true);
      ensure(
        returned >= raw(r.withdrawal),
        "Add collateral to reach the withdrawal minimum.",
      );
      return { ...s, locked: 0n, returned, stage: "released" };
    }
  }
}
