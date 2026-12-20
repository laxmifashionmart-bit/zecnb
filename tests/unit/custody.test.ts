import { expect, it } from "vitest";
import { toHex, getAddress } from "viem";
import { zAddress } from "../../src/domain/vault";
import {
  instance,
  terms,
  available,
  collateral,
  ceiling,
  cent,
  proofId,
  verifyNative,
} from "../../src/domain/custody";
const h = toHex(101, { size: 20 }),
  script = "76a914" + h.slice(2) + "88ac";
const id = proofId("a".repeat(64)),
  now = Math.floor(Date.now() / 1000);
const output = {
  address: zAddress(h, "return"),
  script,
  amount: 150001,
  spent: false,
};
const report = {
  txid: id.slice(2),
  time: now,
  height: 3700000,
  confirmations: 24,
  fee: 2000,
  outputs: [output],
};
it("validates the exact deposit output, height and time", () => {
  expect(verifyNative(report, id, h, 150001, BigInt(now))).toBe(24);
  for (const mismatch of [
    { txid: "b".repeat(64) },
    { height: 0 },
    { time: now - 180 },
    { confirmations: 23 },
    { outputs: [] },
    { outputs: [output, output] },
    ...[
      { spent: true },
      { spent: null },
      { address: "wrong" },
      { script: "wrong" },
      { amount: 150002 },
    ].map((x) => ({ outputs: [{ ...output, ...x }] })),
  ]) {
    expect(() =>
      verifyNative({ ...report, ...mismatch }, id, h, 150001, BigInt(now)),
    ).toThrow();
  }
});
it("matches payout against gross collateral minus the paid fee", () => {
  const paid = {
    ...report,
    outputs: [{ ...output, amount: 148001, spent: true }],
  };
  expect(verifyNative(paid, id, h, 150001, BigInt(now), true)).toBe(24);
  for (const fee of [-1, 10001, 0, 1999])
    expect(() =>
      verifyNative({ ...paid, fee }, id, h, 150001, BigInt(now), true),
    ).toThrow();
});
it("rejects invalid and zero native IDs", () => {
  for (const v of ["0".repeat(64), "a".repeat(63), "x".repeat(64), "../../"])
    expect(() => proofId(v)).toThrow();
});
it("derives separate pools for distinct operator and vault bindings", () => {
  const owner = getAddress(toHex(9, { size: 20 }));
  const first = instance(owner, h).pool;
  expect(instance(owner, h).pool).toBe(first);
  expect(instance(owner, toHex(102, { size: 20 })).pool).not.toBe(first);
  expect(instance(getAddress(toHex(8, { size: 20 })), h).pool).not.toBe(first);
});
it("splits exactly seven days of simple interest", () => {
  const { principal, due, interest, lenderYield } = terms(25n * cent);
  expect(interest).toBe(575342465753424n);
  expect(lenderYield).toBe(383561643835616n);
  expect(due).toBe(principal + interest);
  expect(interest - lenderYield).toBe(191780821917808n);
});

it("rejects malformed receipt requests before calling an explorer", async () => {
  const { custodyProof } = await import("../../src/adapters/custody-proof");
  for (const id of ["invalid", "0".repeat(64), "0x" + "0".repeat(64)]) {
    await expect(custodyProof({ id })).rejects.toMatchObject({
      name: "ZodError",
    });
  }
});

it("limits borrowing to funded unreserved cents and the demo ceiling", () => {
  expect(available(0n, 0n, 0n)).toBe(0n);
  expect(available(ceiling + cent, 0n, 0n)).toBe(ceiling);
  expect(available(100n * cent + 1n, 60n * cent, 100n * cent)).toBe(40n * cent);
  expect(available(50n * cent, 50n * cent, 150n * cent)).toBe(0n);
  expect(terms(ceiling).due).toBe(2004602739726027397n);
});
it("locks unique ZEC quotes, rechecks the price and refuses stale slots", () => {
  const price = 67000000000n;
  const zat = collateral(ceiling, price, 0n);
  expect(zat).toBe(852901);
  expect(collateral(ceiling, price + 1000n, 0n, zat)).toBe(zat);
  expect(() => collateral(ceiling, price / 2n, 0n, zat)).toThrow();
  expect(() => collateral(ceiling, price, 1n, zat)).toThrow();
  expect(() => collateral(ceiling + cent, price, 0n)).toThrow();
  expect(() => collateral(cent, price, 32n)).toThrow();
  expect(collateral(cent, price, 31n)).toBe(50032);
});
