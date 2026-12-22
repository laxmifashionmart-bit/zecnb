import { it, expect } from "vitest";
import { getAddress, type Hash } from "viem";
import { gasAssets, nativeZEC, nativeBNB } from "../../src/domain/gas";
import { gasDelivery } from "../../src/adapters/gas-delivery";
import type { RPC } from "../../src/adapters/bsc";
const bnb = {
  symbol: "BNB",
  blockchain: "bsc",
  assetId: nativeBNB,
  decimals: 18,
};
const zec = {
  symbol: "ZEC",
  blockchain: "zec",
  assetId: nativeZEC,
  decimals: 8,
};
it("only permits identical, unique native assets for mainnet gas", () => {
  expect(gasAssets([bnb, zec])).toEqual({
    source: nativeZEC,
    target: nativeBNB,
    cake: false,
  });
  for (const invalid of [
    [bnb, bnb, zec],
    [bnb, zec, zec],
    [bnb, { ...zec, blockchain: "eth" }],
    [zec, { ...bnb, contractAddress: "0xff" }],
    [zec, { ...bnb, decimals: 8 }],
    [zec, { ...bnb, symbol: "WBNB" }],
  ]) {
    expect(() => gasAssets(invalid)).toThrow();
  }
});
const hash = ("0x" + "d".repeat(64)) as Hash,
  recipient = getAddress("0x" + "2".repeat(40)),
  from = getAddress("0x" + "1".repeat(40));
const proof = {
  recipient,
  source: "id",
  reference: "order",
  destination: [hash],
  amount: 123n,
};
function credit({
  delta = 123n,
  to = recipient,
  sender = from,
  input = "0x",
  code = "0x",
  status = "success",
  final = 12n,
  id = 56,
  value = 123n,
} = {}) {
  return {
    getTransaction: async () => ({
      hash,
      blockHash: hash,
      to,
      from: sender,
      input,
      value,
    }),
    getTransactionReceipt: async () => ({
      transactionHash: hash,
      blockHash: hash,
      blockNumber: 12n,
      logs: [],
      status,
      gasUsed: 1n,
      effectiveGasPrice: 2n,
    }),
    getChainId: async () => id,
    getBlock: async () => ({ number: final, hash, transactions: [hash] }),
    getCode: async () => code,
    getBalance: async ({ blockNumber }: { blockNumber?: bigint }) =>
      blockNumber === 11n ? 2n : blockNumber === 12n ? 2n + delta : 95n,
  } as unknown as RPC;
}
it("checks finalized native transfers or signed destination calls against the exact historical credit", async () => {
  for (const c of [
    credit(),
    credit({ to: from, code: "0x01", input: recipient, value: 0n }),
  ]) {
    await expect(gasDelivery(c, proof, recipient, 10n, 120n)).resolves.toEqual({
      blocks: ["12"],
      available: "95",
      delivered: "123",
    });
  }
});
it("fails closed for substituted, unrelated, reused, failed or insufficient BNB deliveries", async () => {
  for (const c of [
    credit({ delta: 122n }),
    credit({ value: 122n }),
    credit({ sender: recipient }),
    credit({ to: from }),
    credit({ to: from, code: "0xff" }),
    credit({ to: from, input: recipient }),
    credit({ status: "reverted" }),
    credit({ final: 11n }),
    credit({ id: 97 }),
  ]) {
    await expect(gasDelivery(c, proof, recipient, 10n, 120n)).rejects.toThrow();
  }
  await expect(
    gasDelivery(credit(), proof, recipient, 12n, 120n),
  ).rejects.toThrow();
  await expect(
    gasDelivery(credit(), proof, recipient, 10n, 124n),
  ).rejects.toThrow();
  await expect(gasDelivery(credit(), proof, from, 10n, 120n)).rejects.toThrow();
  await expect(
    gasDelivery(
      credit(),
      { ...proof, destination: [hash, hash], amount: 246n },
      recipient,
      10n,
      120n,
    ),
  ).rejects.toThrow();
});
