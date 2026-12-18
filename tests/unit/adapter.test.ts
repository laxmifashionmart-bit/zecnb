import { it, expect, vi } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { createBase58check, base58 } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  getAddress,
  encodeEventTopics,
  encodeAbiParameters,
  erc20Abi,
  zeroAddress,
  type Log,
} from "viem";
import {
  type OneClickQuoteResponse,
  quoteHash,
  verifyQuoteSignature,
} from "@defuse-protocol/one-click-sdk-typescript";
import { transparent } from "../../src/domain/zcash";
import {
  statusName,
  request,
  matchQuote,
  resolveAssets,
  signed,
  correlate,
  backoff,
} from "../../src/adapters/funding";
import { canonical, delivery, flows } from "../../src/adapters/settlement";
import { account } from "../../src/adapters/wallet";
import { fresh, type RPC } from "../../src/adapters/bsc";
import { USDT, CAKE, router } from "../../src/domain/registry";
import { unit, sec } from "../../src/domain/amount";
import { normalize } from "../../src/adapters/markets";
import { seal, unlock } from "../../src/storage/vault";
import { replay, example, redact } from "../../src/replay/model";
import { checkReplay, publicReceipt } from "../../src/domain/evidence";
import { construct, validate } from "../../src/adapters/purchase";
import { position } from "../../src/domain/portfolio";
const t = replay(example("Limit met")).terms;
const refund = createBase58check(sha256).encode(
  Uint8Array.of(28, 184, ...new Array(20).fill(3)),
);
const id = ("0x" + "c".repeat(64)) as `0x${string}`;
const rows = [
  { blockchain: "zec", symbol: "ZEC", decimals: 8, assetId: "source" },
  {
    blockchain: "bsc",
    symbol: "USDT",
    decimals: 18,
    contractAddress: USDT,
    assetId: "target",
  },
];
const req = request(
  {
    amount: "67",
    cap: "100",
    recipient: t.recipient,
    refund,
    deadline: new Date(Date.now() + 1200000).toISOString(),
    slip: 50,
  },
  resolveAssets(rows),
  true,
);
const r = {
  correlationId: "demo",
  signature: "invalid",
  timestamp: new Date().toISOString(),
  quoteRequest: req,
  quote: {
    amountOut: "67",
    minAmountOut: "67",
    amountIn: "100",
    minAmountIn: "98",
  },
} as unknown as OneClickQuoteResponse;
it("rejects invalid signatures, unsupported refunds and buffered input above cap", () => {
  expect(() => signed(r, req, "100", new Set())).toThrow("signature");
  expect(transparent(refund)).toBe(true);
  expect(transparent(refund.slice(0, -1) + "!")).toBe(false);
  expect(transparent("zs1")).toBe(false);
  expect(() => matchQuote(r, req, "99", new Set())).toThrow();
});
it("checks correspondence even when a test signature is valid", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const signature = base58.encode(
    sign(null, new TextEncoder().encode(quoteHash(r)), privateKey),
  );
  const key = base58.encode(
    publicKey.export({ format: "der", type: "spki" }).subarray(-32),
  );
  const valid = { ...r, signature };
  expect(verifyQuoteSignature(valid, key)).toBe(true);
  expect(() =>
    matchQuote(valid, { ...req, recipient: CAKE }, "100", new Set()),
  ).toThrow("Substituted");
  expect(() => signed(valid, req, "100", new Set())).toThrow();
});
it("refuses expired, replayed and substituted deposits", () => {
  const seen = new Set<string>();
  matchQuote(r, req, "100", seen);
  expect(() => matchQuote(r, req, "100", seen)).toThrow();
  expect(() =>
    matchQuote(r, req, "100", new Set(), Date.now() + 31000),
  ).toThrow();
  expect(() =>
    matchQuote(
      { ...r, quote: { ...r.quote, depositAddress: refund } },
      req,
      "100",
      new Set(),
    ),
  ).toThrow();
  expect(() =>
    matchQuote(
      {
        ...r,
        quoteRequest: { ...r.quoteRequest, dry: false },
        quote: { ...r.quote, depositAddress: "wrong" },
      },
      { ...req, dry: false },
      "100",
      new Set(),
    ),
  ).toThrow();
});
it("rejects mismatched registries", () => {
  for (const row of [
    { decimals: 6 },
    { blockchain: "eth" },
    { contractAddress: CAKE },
  ])
    expect(() => resolveAssets([rows[0], { ...rows[1], ...row }])).toThrow();
  expect(() => resolveAssets([...rows, rows[1]])).toThrow();
});
it("rate limiting, unknown states, contradictory status", () => {
  expect(backoff(1, 50000)).toBeGreaterThanOrEqual(50000);
  expect(statusName("unknown")).toBe("UNKNOWN");
  expect(() =>
    correlate(
      { status: "SUCCESS", swapDetails: {} },
      "x",
      "ref",
      t.recipient,
      "67",
    ),
  ).toThrow();
  expect(() =>
    correlate({ status: "REFUNDED" }, "x", "ref", t.recipient, "67"),
  ).toThrow();
});
it("wrong network and disconnected/account changed", async () => {
  for (const [chain, a] of [
    ["0x1", t.recipient],
    ["0x38", null],
    ["0x38", CAKE],
  ]) {
    await expect(
      account(
        {
          request: async ({ method }) =>
            method === "eth_chainId" ? chain : [a],
        },
        false,
        t.recipient,
      ),
    ).rejects.toThrow();
  }
});
const owner = getAddress(t.recipient);
const log = {
  address: USDT,
  logIndex: 1,
  transactionHash: id,
  blockHash: id,
  topics: encodeEventTopics({
    abi: erc20Abi,
    eventName: "Transfer",
    args: { from: router, to: owner },
  }),
  data: encodeAbiParameters([{ type: "uint256" }], [t.spend]),
} as Log;
function mock(final = 5n, logs = [log], hash = id) {
  return {
    getChainId: async () => 56,
    getTransaction: async () => ({ blockHash: id, hash: id }),
    getTransactionReceipt: async () => ({
      blockHash: id,
      transactionHash: id,
      blockNumber: 5n,
      status: "success",
      gasUsed: 3n,
      effectiveGasPrice: 2n,
      logs,
    }),
    getBlock: async () => ({ hash, number: final, transactions: [id] }),
    getBalance: async () => unit,
    readContract: async () => 250n * unit,
  } as unknown as RPC;
}
it("strict emitters, duplicates, old transactions, finality and conflicting hashes", async () => {
  expect(flows([log], CAKE, owner).incoming).toBe(0n);
  expect(() => flows([log, log], USDT, owner)).toThrow();
  await expect(canonical(mock(4n), id)).rejects.toThrow();
  await expect(canonical(mock(5n, [log], "0x00"), id)).rejects.toThrow();
  const proof = {
    source: "demo",
    reference: "fixture",
    recipient: owner,
    destination: [id],
    amount: t.spend,
  };
  const plan = { ...proof, firstBlock: 4n, spend: t.spend };
  const seen = new Set<string>();
  await expect(
    delivery(mock(), { ...plan, firstBlock: 6n }, proof, seen),
  ).rejects.toThrow();
  await expect(delivery(mock(5n, []), plan, proof, seen)).rejects.toThrow();
  expect((await delivery(mock(), plan, proof, seen)).covered).toBe(true);
  await expect(delivery(mock(), plan, proof, seen)).rejects.toThrow();
});
it("validates exact call, expiry and sender", () => {
  const now = sec(1800000000n),
    tx = construct(t, 48n * unit, 1, now, now);
  expect(tx.min).toBe((4776n * unit) / 100n);
  validate(tx, t, tx);
  for (const x of [
    { to: zeroAddress },
    { account: router },
    { chainId: 1 },
    { value: 1n },
    { data: "0x00" as const },
  ])
    expect(() => validate({ ...tx, ...x }, t, tx)).toThrow();
  expect(fresh(now - 21n, now)).toBe(false);
  expect(() => construct(t, 48n * unit, 3, now, now)).toThrow();
});
it("chart timestamps sort, deduplicate, flag gaps and reject reversed currency", () => {
  const data = {
    meta: { base: { address: CAKE }, quote: { address: USDT } },
    data: {
      attributes: {
        ohlcv_list: [4, 1, 4].map((x) => [x * 3600, 1, 2, 1, 1, 0]),
      },
    },
  };
  expect(normalize(data, "hour").gaps).toBe(1);
  data.meta.quote.address = CAKE;
  expect(() => normalize(data, "hour")).toThrow();
});
it("vault authentication and receipt tampering", async () => {
  const box = await seal("example", "example-long-pw");
  expect(box).not.toContain("example");
  expect(await unlock(box, "example-long-pw")).toBe("example");
  await expect(unlock(box, "wrong-passphrase")).rejects.toThrow();
  const x = redact(example("Limit met"));
  expect(checkReplay(x)).toContain("Simulation");
  expect(() => checkReplay({ ...x, requests: 99 })).toThrow();
  expect(() =>
    publicReceipt.parse({ ...x, url: "javascript:alert(1)" }),
  ).toThrow();
});
it("weighted P&L counts fees once, leaves gas separate, rejects unknown cost basis", () => {
  const f = [
    {
      buy: true,
      quantity: 2n * unit,
      usdt: 10n * unit,
      fee: 2n * unit,
      gas: 1n,
    },
    { buy: false, quantity: unit, usdt: 10n * unit, fee: unit, gas: 2n },
  ];
  expect(position(f, unit, 8n * unit)).toEqual({
    qty: unit,
    gas: 3n,
    realized: 3n * unit,
    entry: 6n * unit,
    unrealized: 2n * unit,
  });
  expect(position(f, 3n * unit)).toBeNull();
});
it("provider timeout never authorizes action", async () => {
  const { preview } = await import("../../src/adapters/funding");
  vi.stubEnv("ONECLICK_API_KEY", "fixture");
  vi.stubEnv("ZECNB_ALLOW_DRY", "true");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
  try {
    await expect(
      preview({
        amount: "67",
        cap: "100",
        recipient: owner,
        refund,
        deadline: req.deadline,
        slip: 50,
      }),
    ).rejects.toThrow("timeout");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
