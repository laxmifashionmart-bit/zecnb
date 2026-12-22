import {
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  type Hash,
} from "viem";
import { custodyAbi } from "../../src/domain/custody-shielded-code";
import type { TrialReader } from "../../src/adapters/trial-read";
import { describe, expect, it } from "vitest";
import {
  journalRows,
  lenderHistory,
  type Position,
  localPortfolio,
  loanAmounts,
  yieldFromFlows,
  type Flow,
} from "../../src/app/portfolio/positions";

describe("read-only portfolio", () => {
  it("reconciles a full lender cycle in wei, excluding unmatched or missing journal entries", () => {
    const unit = 10n ** 18n;
    const earned = 383561643835616n;
    const supply: Flow = {
      kind: "Supply",
      amount: 2n * unit,
      shares: 2n * unit,
    };
    const withdrawal: Flow = {
      kind: "Withdraw",
      amount: 2n * unit + earned,
      shares: 2n * unit,
    };
    expect(yieldFromFlows([supply, withdrawal], 0n, 0n)).toEqual({
      earned,
      supplied: supply.amount,
      withdrawn: withdrawal.amount,
    });
    expect(
      yieldFromFlows([supply], supply.shares, withdrawal.amount)?.earned,
    ).toEqual(earned);
    expect(yieldFromFlows([supply], 0n, 0n)).toBeNull();
    expect(yieldFromFlows([withdrawal], 0n, 0n)).toBeNull();
    expect(yieldFromFlows([], 0n, 0n)).toBeNull();
  });
  it("distinguishes principal, debt and collateral through repayment and return", () => {
    const v = { principal: 250000000000000000n, amount: 115101 };
    expect(loanAmounts({ ...v, stage: 3 })).toEqual({
      debt: 250575342465753424n,
      held: true,
      collateral: 115101,
    });
    for (const stage of [0, 1, 6, 7, 8])
      expect(loanAmounts({ ...v, stage })).toEqual({
        debt: 0n,
        held: false,
        collateral: 0,
      });
    for (const stage of [2, 4, 5])
      expect(loanAmounts({ ...v, stage })).toEqual({
        debt: 0n,
        held: true,
        collateral: 115101,
      });
  });
  it("restricts activity to public BSC hashes, excludes approval from cash flow", () => {
    const id = "0x" + "a".repeat(64);
    const rows = journalRows(
      JSON.stringify([
        { action: "deposit", status: "submitted", id, memo: "private" },
        { action: "supply", status: "success", id, data: "0x095ea7b3" },
        { action: "supply", status: "success", id },
        { action: "private", id },
        null,
      ]),
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ name: "ZEC deposit", status: "Submitted" });
    expect(rows[1].name).toBe("Approve USDT");
    expect(rows[1].flow).toBeUndefined();
    expect(rows[2].flow).toBe("Supply");
    expect(journalRows("[bad")).toEqual([]);
  });
  it("scopes local pool selection to the account and rejects malformed history", () => {
    const pool = "0x2222222222222222222222222222222222222222",
      owner = "0x1111111111111111111111111111111111111111";
    const data: Record<string, string> = {
      ["zecnb:custody:v2:pool:" + owner]: pool,
      ["zecnb:custody:pool:" + owner]: "bad",
      "zecnb:receipt:2:56:bad": "{}",
    };
    const storage = {
      ...data,
      getItem: (k: string) => data[k] ?? null,
    } as unknown as Storage;
    expect(localPortfolio(storage, owner)).toEqual({
      pools: [{ pool, shielded: true }],
      trades: [],
    });
    expect(localPortfolio(storage, pool)).toEqual({ pools: [], trades: [] });
  });
});

it("uses only canonical supply receipts and handles RPC address casing", async () => {
  const owner = getAddress("0x" + "a".repeat(40)),
    pool = getAddress("0x" + "b".repeat(40));
  const hash = ("0x" + "1".repeat(64)) as Hash,
    blockHash = "0x" + "2".repeat(64);
  const tx = {
    transactionHash: hash,
    from: owner.toLowerCase(),
    to: pool.toLowerCase(),
    blockNumber: 1n,
    blockHash,
    status: "success",
    logs: [
      {
        transactionHash: hash,
        blockHash,
        address: pool.toLowerCase(),
        removed: false,
        topics: encodeEventTopics({
          abi: custodyAbi,
          eventName: "Supply",
          args: { user: owner },
        }),
        data: encodeAbiParameters(
          [{ type: "uint256" }, { type: "uint256" }],
          [100n, 100n],
        ),
      },
    ],
  };
  const reader = {
    getTransactionReceipt: async () => tx,
    getBlock: async () => ({ hash: blockHash, transactions: [hash] }),
  } as unknown as TrialReader;
  const position = {
    owner,
    pool,
    block: 2n,
    claim: 101n,
    units: 100n,
  } as Position;
  const lookup = () =>
    lenderHistory(reader, position, [
      { flow: "Supply", hash, status: "Settled", name: "Supply USDT" },
    ]);
  expect(await lookup()).toEqual({ supplied: 100n, withdrawn: 0n, earned: 1n });
  tx.blockHash = "0x" + "f".repeat(64);
  await expect(lookup()).rejects.toThrow();
});
