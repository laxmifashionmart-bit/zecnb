import { expect, it } from "vitest";
import { getAddress, toHex } from "viem";
import {
  checkAccount,
  nextAccount,
  lenderSteps,
  loanSteps,
} from "../../src/app/custody/journey";

const addr = (x: number) => getAddress(toHex(x, { size: 20 }));
const desk = addr(1),
  borrower = addr(2),
  pool = addr(3);
it("refuses the wallet's stale custodian selection before borrower acknowledgment", () => {
  const handoff = nextAccount({
    pool,
    owner: desk,
    who: borrower,
    desk,
    stage: 8,
  })!;
  expect(handoff).toEqual({
    pool,
    account: borrower,
    borrower,
    role: "borrower",
  });
  expect(() => checkAccount(handoff, desk)).toThrow(/Edit accounts/);
  expect(() => checkAccount(handoff, borrower)).not.toThrow();
});
it("routes only the next signer, keeping an ordinary wallet switch independent", () => {
  const v = { desk, pool, who: borrower, owner: borrower, stage: 2 } as const;
  expect(nextAccount(v)).toEqual({
    account: desk,
    pool,
    borrower,
    role: "custodian",
  });
  expect(nextAccount({ ...v, owner: desk })).toBeUndefined();
  expect(
    nextAccount({ ...v, owner: desk, who: desk, stage: 3 }),
  ).toBeUndefined();
  expect(nextAccount({ ...v, owner: desk, stage: 6 })).toBeUndefined();
  expect(nextAccount({ ...v, owner: desk, stage: 3 })).toMatchObject({
    account: borrower,
  });
});
it("never marks cancelled loans as paid and waits for a V2 receipt", () => {
  expect(loanSteps(7, true, 0n)).toBeUndefined();
  expect(loanSteps(4, true, 0n)?.steps).not.toContain("Repay");
  expect(loanSteps(5, true, 1n)?.steps).not.toContain("Repay");
  expect(loanSteps(3, true, 0n)?.active).toBe(3);
  const awaiting = loanSteps(8, true, 1n)!;
  expect(awaiting.steps[awaiting.active]).toBe("Confirm");
  expect(loanSteps(6, true, 1n)?.active).toBe(awaiting.steps.length);
  expect(loanSteps(6, false, 1n)?.steps).not.toContain("Confirm");
});
it("distinguishes an exact allowance from owned, withdrawable and redeemed units", () => {
  const empty = { units: 0n, allowance: 0n, withdraw: 0n };
  expect(lenderSteps(empty, false).active).toBe(0);
  expect(lenderSteps({ ...empty, allowance: 1n }, false).active).toBe(1);
  expect(lenderSteps({ ...empty, units: 1n }, false).active).toBe(2);
  expect(lenderSteps({ ...empty, units: 1n, withdraw: 1n }, false).active).toBe(
    3,
  );
  expect(lenderSteps(empty, true).active).toBe(4);
});
