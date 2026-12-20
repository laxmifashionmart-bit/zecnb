import { ensure, parse } from "./amount";
const U = 10n ** 18n,
  Z = 10n ** 8n;
export const stages = [
  "Supply USDT",
  "Deposit ZEC",
  "Borrow USDT",
  "Accrue interest",
  "Repay loan",
  "Return ZEC",
  "Withdraw stake",
] as const;
export type Terms = { supply: string; zec: string; loan: string; days: number };
export const example: Terms = {
  supply: "20",
  zec: "0.01",
  loan: "2",
  days: 30,
};
export function labTerms(t: Terms) {
  const supply = parse(t.supply),
    zec = parse(t.zec, 8),
    loan = parse(t.loan);
  ensure(
    supply >= U / 1000n && supply <= 100n * U,
    "Choose a stake between 0.001 and 100 USDT.",
  );
  ensure(
    zec >= 100000n && zec <= 5000000n,
    "Choose between 0.001 and 0.05 test ZEC.",
  );
  ensure(
    loan >= U / 1000n && loan <= supply,
    "Borrow at least 0.001 USDT and no more than the supplied cash.",
  );
  ensure(
    loan <= zec * 600n * Z * 40n,
    "Reduce the loan to 40% of the collateral value or less.",
  );
  ensure([1, 7, 30, 90].includes(t.days), "Choose a demo duration.");
  return { supply, zec, loan };
}

export function simulationReceipt(terms: Terms, history: readonly unknown[]) {
  return {
    mode: "loan-simulation",
    version: 1,
    scope:
      "SIMULATION ONLY · local EVM · simulated Zcash and vault votes · no public transactions",
    units: "ZEC collateral, test USDT balances",
    priceUsdtPerZec: 600,
    borrowApr: 0.08,
    terms,
    history,
  };
}
