import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { encodeEventTopics, erc20Abi, toHex, zeroHash } from "viem";
import { HistoryUnavailable } from "../../src/adapters/archive";
import type { RPC } from "../../src/adapters/bsc";
import { delivery, type DeliveryProof } from "../../src/adapters/settlement";
import { router, USDT } from "../../src/domain/registry";

const { client, codeAt, settlementBalance } = vi.hoisted(() => ({
  client: vi.fn(),
  codeAt: vi.fn(),
  settlementBalance: vi.fn(),
}));
vi.mock("../../src/adapters/bsc", () => ({ client, settlementBalance }));
vi.mock("../../src/adapters/asset", () => ({ codeAt }));

const hash = toHex(10, { size: 32 });
const block = {
  number: 42n,
  hash: toHex(42, { size: 32 }),
  parentHash: toHex(41, { size: 32 }),
  transactions: [hash],
};
const recipient = "0x0000000000000000000000000000000000000001";
const proof: DeliveryProof = {
  source: "test",
  reference: "deposit",
  recipient,
  destination: [hash],
  amount: 91n,
};
const wallet = { usdt: 95n, allowance: 0n, bnb: 5n };
const log = {
  address: USDT,
  logIndex: 1,
  transactionHash: hash,
  blockHash: block.hash,
  topics: encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from: router, to: recipient },
  }),
  data: toHex(proof.amount, { size: 32 }),
};

function archive() {
  return {
    getChainId: vi.fn().mockResolvedValue(56),
    getBlock: vi.fn().mockResolvedValue(block),
    readContract: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) =>
      blockNumber === block.number ? wallet.usdt : wallet.usdt - proof.amount,
    ),
  };
}
function fixture(pruned = true) {
  const primary = {
    ...archive(),
    getTransaction: async () => ({ hash, blockHash: block.hash }),
    getTransactionReceipt: async () => ({
      blockHash: block.hash,
      blockNumber: block.number,
      transactionHash: hash,
      gasUsed: 1n,
      effectiveGasPrice: 1n,
      status: "success",
      logs: [log],
    }),
  };
  if (pruned)
    primary.readContract.mockRejectedValue(Error("missing trie node"));
  const fallback = archive();
  client.mockReturnValueOnce(fallback).mockReturnValue(archive());
  const used = new Set<string>();
  const check = () =>
    delivery(
      primary as unknown as RPC,
      { ...proof, firstBlock: 41n, spend: proof.amount },
      proof,
      used,
      true,
    );
  return { primary, fallback, check, used };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BSC_ARCHIVE_RPC_URL", undefined);
  settlementBalance.mockResolvedValue(wallet);
  codeAt.mockResolvedValue(block.hash);
});

afterEach(() => vi.unstubAllEnvs());

it("uses the primary alone when its finalized state is available", async () => {
  const { check, primary } = fixture(false);
  await expect(check()).resolves.toEqual({
    delivered: proof.amount,
    covered: true,
    wallet,
  });
  expect(client).not.toHaveBeenCalled();
  expect(codeAt).toHaveBeenCalledWith(primary, USDT, block.number);
});

it("recovers pruned history on the same chain and block, keeping live balances on the primary", async () => {
  const { check, primary, fallback, used } = fixture();
  await expect(check()).resolves.toEqual({
    delivered: proof.amount,
    covered: true,
    wallet,
  });
  expect(client).toHaveBeenCalledTimes(1);
  expect(fallback.getChainId).toHaveBeenCalled();
  expect(fallback.getBlock).toHaveBeenCalledWith({ blockNumber: block.number });
  expect(codeAt).toHaveBeenCalledWith(fallback, USDT, block.number);
  for (const blockNumber of [41n, 42n]) {
    expect(fallback.readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: USDT,
        functionName: "balanceOf",
        args: [recipient],
        blockNumber,
      }),
    );
  }
  expect(settlementBalance).toHaveBeenCalledWith(primary, recipient);
  expect(used.has(hash)).toBe(true);
});

it.each(["chain", "number", "hash", "parentHash"])(
  "rejects an archive with a conflicting %s",
  async (field) => {
    const { check, fallback, used } = fixture();
    if (field === "chain") fallback.getChainId.mockResolvedValue(1);
    else
      fallback.getBlock.mockResolvedValue({
        ...block,
        [field]: field === "number" ? 43n : zeroHash,
      });
    await expect(check()).rejects.toThrow("Inconsistent archive block");
    expect(fallback.readContract).not.toHaveBeenCalled();
    expect(client).toHaveBeenCalledTimes(1);
    expect(used.size).toBe(0);
  },
);

it.each([false, true])(
  "never retries a deployment mismatch (pruned primary %s)",
  async (pruned) => {
    const { check, primary, used } = fixture(pruned);
    codeAt.mockImplementation(async (rpc) => {
      if (!pruned || rpc !== primary) throw Error("Deployment changed");
      return block.hash;
    });
    await expect(check()).rejects.toThrow("Deployment changed");
    expect(client).toHaveBeenCalledTimes(pruned ? 1 : 0);
    expect(used.size).toBe(0);
  },
);

it.each([false, true])(
  "requires the exact event delta (pruned primary %s)",
  async (pruned) => {
    const { check, primary, fallback, used } = fixture(pruned);
    (pruned ? fallback : primary).readContract.mockResolvedValue(wallet.usdt);
    await expect(check()).rejects.toThrow("Ambiguous delivery balance change");
    expect(client).toHaveBeenCalledTimes(pruned ? 1 : 0);
    expect(used.size).toBe(0);
  },
);

it("tries the second archive after the first times out", async () => {
  const { check, fallback } = fixture();
  fallback.getBlock.mockRejectedValue(Error("HTTP request timed out"));
  await expect(check()).resolves.toMatchObject({ delivered: proof.amount });
  expect(client).toHaveBeenCalledTimes(2);
  expect(client.mock.calls[0][0]).not.toBe(client.mock.calls[1][0]);
});

it("honors a configured archive without contacting public backups", async () => {
  const url = "https://example.invalid/custom-rpc";
  vi.stubEnv("BSC_ARCHIVE_RPC_URL", url);
  const { check, fallback } = fixture();
  fallback.readContract.mockRejectedValue(
    Error("Archive requests require a personal token"),
  );
  await expect(check()).rejects.toBeInstanceOf(HistoryUnavailable);
  expect(client).toHaveBeenCalledTimes(1);
  expect(client.mock.calls[0][0]).toBe(url);
});

it("distinguishes exhausted archives from an invalid proof", async () => {
  const { check, used } = fixture();
  const unavailable = archive();
  unavailable.readContract.mockRejectedValue(Error("missing trie node"));
  client.mockReset().mockReturnValue(unavailable);
  await expect(check()).rejects.toBeInstanceOf(HistoryUnavailable);
  expect(client).toHaveBeenCalledTimes(2);
  expect(used.size).toBe(0);
});
