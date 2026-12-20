import { describe, expect, it } from "vitest";
import { getAddress, toHex, decodeFunctionData, erc20Abi } from "viem";
import {
  config,
  lot,
  plan,
  repayment,
  steps,
  testHash,
  testZ,
  type BridgeState,
} from "../../src/domain/bridge";
import { zAddress } from "../../src/domain/vault";
const addr = (n: number) => getAddress(toHex(n, { size: 20 }));
const sample: BridgeState = {
  owner: addr(1),
  borrower: addr(1),
  lender: addr(2),
  loan: addr(3),
  bridge: addr(4),
  dollar: addr(5),
  phase: 0,
  state: 1,
  paused: false,
  receipt: 0n,
  stable: 0n,
  approved: 0n,
  locked: 0n,
  now: 2n,
  block: 1n,
  expiry: 99999n,
  pledged: 0n,
  lenderCash: 0n,
  borrowerCash: 750000000000000n,
  escrow: 500000000000000000n,
  vault: addr(6),
  reserves: [0n, 0n, 0n],
  destination: addr(0),
  depositId: toHex(0, { size: 32 }),
  outputIndex: 0,
  payoutId: toHex(0, { size: 32 }),
};
describe("test bridge", () => {
  it("rejects crossed address types and mainnet", () => {
    expect(testHash(testZ(addr(4)))).toBe(addr(4));
    expect(() => testHash(zAddress(addr(4), "return"))).toThrow();
    expect(() => testHash(testZ(addr(4), true))).toThrow();
    expect(() => testHash(zAddress(addr(4), "vault"), true)).toThrow();
  });
  it("requires three distinct pinned operators", () => {
    expect(() => config([1, 2, 3, 3, 4].map(addr).join(","))).toThrow();
    expect(() => config([1, 2, 3, 4, 0].map(addr).join(","))).toThrow();
  });
  it("suppresses deposits when the offer closes or the vault halts", () => {
    expect(steps(sample)).toEqual(["deposit"]);
    expect(steps({ ...sample, expiry: 3602n })).toEqual([]);
    expect(steps({ ...sample, paused: true })).toEqual([]);
    expect(steps({ ...sample, phase: 1 })).toEqual([]);
  });
  it("never requests unlimited allowances", () => {
    const p = plan({ ...sample, phase: 1, receipt: lot }, "draw");
    expect(decodeFunctionData({ abi: erc20Abi, data: p.data! }).args).toEqual([
      sample.loan,
      lot,
    ]);
    expect(() =>
      plan({ ...sample, phase: 1, receipt: lot, approved: lot + 1n }, "draw"),
    ).toThrow();
  });
  it("keeps repayment and redemption available while halted", () => {
    const p = plan(
      { ...sample, state: 2, paused: true, borrowerCash: repayment },
      "repay",
    );
    expect(decodeFunctionData({ abi: erc20Abi, data: p.data! }).args).toEqual([
      sample.loan,
      repayment,
    ]);
    expect(
      steps({ ...sample, state: 3, phase: 1, paused: true, receipt: lot }),
    ).toEqual(["redeem"]);
    expect(() =>
      plan(
        { ...sample, state: 3, phase: 1, receipt: lot },
        "redeem",
        zAddress(addr(1), "return"),
      ),
    ).toThrow();
  });
});
