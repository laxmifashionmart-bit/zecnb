import { test, expect } from "vitest";
import { createLoanLab } from "../../src/domain/loan-lab";
import { example, labTerms } from "../../src/domain/lab-terms";
import { parse } from "../../src/domain/amount";
test.each([
  { loan: "2.41" },
  { loan: "0" },
  { supply: "1.99" },
  { supply: "101" },
  { zec: "-0.1" },
  { zec: "0.005000009" },
  { days: -7 },
])("rejects invalid pool terms %o", (values) => {
  expect(() => labTerms({ ...example, ...values })).toThrow();
});
test.each([example, { ...example, loan: "2.4", supply: "2.4", days: 90 }])(
  "contract conserves pool assets across deposit, draw, repayment and return %o",
  async (terms) => {
    const e = await createLoanLab(terms);
    await expect(e.advance(1)).rejects.toThrow();
    await e.advance(0);
    await expect(e.advance(0)).rejects.toThrow();
    const deposit = await e.advance(1);
    expect(deposit.collateral).toBe(terms.zec);
    const loan = await e.advance(2);
    expect(parse(loan.borrowerWallet) - parse(deposit.borrowerWallet)).toBe(
      parse(terms.loan),
    );
    expect(parse(loan.cash, 18, true) + parse(loan.debt)).toBe(
      parse(terms.supply),
    );
    const accrued = await e.advance(3);
    expect(parse(accrued.earnings)).toBeGreaterThan(0n);
    const paid = await e.advance(4);
    expect(paid.debt).toBe("0");
    expect(paid.collateral).toBe(terms.zec);
    expect((await e.advance(5)).collateral).toBe("0");
    const exit = await e.advance(6);
    expect(exit.cash).toBe("0");
    expect(parse(exit.lenderWallet) - parse("100")).toBe(parse(exit.earnings));
    expect(parse(exit.withdrawn)).toBe(
      parse(terms.supply) + parse(exit.earnings),
    );
    await expect(e.advance(7)).rejects.toThrow();
  },
);
