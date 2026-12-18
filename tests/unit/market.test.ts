import { it, expect } from "vitest";
import {
  getAddress,
  zeroAddress,
  maxUint256,
  zeroHash,
  toHex,
  encodeAbiParameters,
  decodeFunctionData,
} from "viem";
import { parse, unit, json, sec } from "../../src/domain/amount";
import { decision } from "../../src/domain/order";
import {
  contract,
  label,
  checkPath,
  pathsFor,
  policy,
  v3,
  packed,
  protectedSwap,
  approve,
  assertCall,
  swapAbi,
  swap,
  type Intent,
  type Path,
} from "../../src/domain/market";
import { advance, budget, creditKey } from "../../src/domain/delivery";
import { USDT, WBNB, CAKE, router } from "../../src/domain/registry";
import { confirmBudget, matchQuote, request } from "../../src/adapters/funding";
import { type RPC } from "../../src/adapters/bsc";
import { metadata, display } from "../../src/adapters/asset";
import { dexRows, unique } from "../../src/adapters/discovery";
import { choices, scenario } from "../../src/replay/markets";
import { checkReplay } from "../../src/domain/evidence";
import {
  guard,
  checkReview,
  type Snapshot,
  type Review,
} from "../../src/adapters/engine";
import { type OneClickQuoteResponse } from "@defuse-protocol/one-click-sdk-typescript";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
const target = getAddress("0xabcdef1234567890abcdef1234567890abcdef12"),
  owner = getAddress("0x" + "1".repeat(40));
const t: Intent = {
  version: 2,
  policy,
  chain: 56,
  account: owner,
  side: "buy",
  source: "1click-transparent",
  target,
  decimals: 6,
  code: zeroHash,
  implementation: zeroHash,
  settlement: USDT,
  spend: 25n * unit,
  floor: 2120000n,
  slip: 50n,
  gasCap: 1000n,
  depositCap: 4000000n,
  expiry: 1800000150n,
};
const now = sec(1800000000n);
const direct: Path = { venue: "V2", path: [USDT, target], fees: [] };
const via: Path = { venue: "V3", path: [USDT, WBNB, target], fees: [100, 500] };
it.each([
  [0, "101", "100", "101"],
  [6, "2.123456", "2.12", "2120000"],
  [8, "0.00000003", "0.00000002", "3"],
  [9, "1000", "970", "995000000000"],
  [18, "48.000000000000000001", "47", "47760000000000000001"],
] as const)("%i decimals enforce rounded-up %s", (d, q, u, min) =>
  expect(decision(parse(q, d), parse(u, d), 50n)).toEqual({
    min: BigInt(min),
    reason: null,
  }),
);
it("skips below the original floor without a request", () =>
  expect(() => protectedSwap(t, direct, 2119999n, now)).toThrow(/Below/));
it("rejects excess precision", () =>
  expect(() => parse("2.1200001", 6)).toThrow());
it("refuses immutable weaker terms", () =>
  expect(
    decision(parse("47.113"), parse("47"), 50n, 0n, parse("46.87")).reason,
  ).toBe("unsafe call"));
it.each(["1e3", "01", "0.1", "-1", "0", String(maxUint256 + 1n)])(
  "rejects %s at precision zero",
  (n) => expect(() => parse(n, 0)).toThrow(),
);
it("rejects overflow and zero floors", () => {
  expect(() => decision(maxUint256 + 1n, 10n, 50n)).toThrow();
  expect(() => decision(1n, 0n, 50n)).toThrow();
});
it.each([
  zeroAddress,
  "0x12",
  "BNB",
  "0xAbcdef1234567890abcdef1234567890abcdef12",
])("rejects invalid contract %s", (v) => expect(() => contract(v)).toThrow());
it("sanitizes missing, control and malformed labels", () => {
  expect(display(toHex("IRIS", { size: 32 }), "?")).toEqual("IRIS");
  expect(display("0xdead", "?")).toBe("?");
  expect(label("CA\u202eK\u0000E")).toBe("CAKE");
  expect(
    display(encodeAbiParameters([{ type: "string" }], ["a".repeat(800)]), "?"),
  ).toBe("?");
});
const mock = (chain = 56, code = "0x1234", decimals = 0n) =>
  ({
    getChainId: async () => chain,
    getCode: async () => code,
    getStorageAt: async () => zeroHash,
    call: async ({ data }: { data: string }) => ({
      data:
        data === "0x313ce567"
          ? toHex(decimals, { size: 32 })
          : data.startsWith("0x70a0")
            ? zeroHash
            : "0x11",
    }),
  }) as unknown as RPC;
it("resolves unlisted zero-decimal token without metadata", async () =>
  expect((await metadata(mock(), target, 1n)).asset).toMatchObject({
    address: target,
    decimals: 0,
    symbol: "Token",
  }));
it.each([
  mock(1),
  mock(56, "0x"),
  mock(56, "0xa1", 37n),
  mock(56, "0xa1", 256n),
])(
  "rejects wrong chain, EOA or invalid precision",
  async (c) => await expect(metadata(c, target, 1n)).rejects.toThrow(),
);
it("search checks both sides and separates two symbols on BSC from a lookalike", () => {
  const pair = {
    chainId: "bsc",
    baseToken: { address: target, name: "Iris flower", symbol: "IRIS" },
    quoteToken: { address: CAKE, name: "Other iris", symbol: "IRIS" },
    dexId: "unknown",
    pairAddress: owner,
  };
  const rows = dexRows([
    pair,
    pair,
    {
      ...pair,
      chainId: "ethereum",
      baseToken: { ...pair.baseToken, address: owner },
    },
  ]);
  expect(unique(rows, "iris").map((t) => t.address)).toEqual([target, CAKE]);
  expect(unique(rows, "flower")).toHaveLength(1);
});
it("USDT has no swap, WBNB has no cycle and native BNB is not wrapped implicitly", () => {
  expect(pathsFor(USDT, "buy")).toEqual([]);
  expect(() => pathsFor(USDT, "sell")).toThrow();
  expect(pathsFor(WBNB, "buy").every((p) => p.length === new Set(p).size)).toBe(
    true,
  );
  expect(() => pathsFor(zeroAddress, "buy")).toThrow();
});
it.each([direct, via])(
  "encodes the stricter route floor with on-chain expiry for $venue",
  (p) => {
    const { tx, min, deadline } = protectedSwap(t, p, 2123456n, now, 2123000n);
    const data = decodeFunctionData({ abi: swapAbi, data: tx.data });
    expect(min).toBe(2123000n);
    expect(deadline).toBe(now + 90n);
    if (data.functionName === "exactInput") {
      expect(tx.to).toEqual(v3);
      expect(data.args[0].path).toBe(packed(p).toLowerCase());
      expect(data.args[0].amountOutMinimum).toEqual(min);
    } else {
      expect(data.functionName).toBe(
        "swapExactTokensForTokensSupportingFeeOnTransferTokens",
      );
      expect(data.args?.[1]).toEqual(min);
    }
    for (const other of [
      swap(owner, p, t.spend, min - 1n, deadline),
      swap(CAKE, p, t.spend, min, deadline),
      { ...tx, to: target },
      { ...tx, account: CAKE },
    ])
      expect(() => assertCall(other, tx)).toThrow();
    expect(() =>
      assertCall(approve(owner, p, 0n), approve(owner, p, t.spend)),
    ).toThrow();
  },
);
it("rejects expired, arbitrary intermediate or substituted fee tiers", () => {
  expect(() => protectedSwap(t, direct, 2123456n, t.expiry)).toThrow();
  expect(() =>
    checkPath({ ...via, path: [USDT, CAKE, target] }, target, "buy"),
  ).toThrow();
  expect(() => checkPath({ ...via, fees: [100, 1] }, target, "buy")).toThrow();
});
it("sell approval goes to token with router as spender and independent USDT limit", () => {
  const p: Path = { ...direct, path: [target, USDT] };
  const a = approve(owner, p, 2100000n);
  expect(a.to).toBe(target);
  expect(a.data).toContain(router.toLowerCase().slice(2));
  const sale = {
    ...t,
    side: "sell" as const,
    source: "wallet" as const,
    depositCap: 0n,
    spend: 2100000n,
    floor: 24n * unit,
  };
  expect(() => protectedSwap(sale, p, 23n * unit, now)).toThrow();
  expect(protectedSwap(sale, p, 25n * unit, now).min).toBe(parse("24.875"));
});
const valid = {
  time: now,
  wallet: { bnb: 1000n },
  gas: 900n,
  asset: {
    address: target,
    decimals: 6,
    code: zeroHash,
    implementation: zeroHash,
  },
  account: owner,
  spend: t.spend,
  side: t.side,
  best: { q: 2123456n },
  simulation: {},
  state: "eligible",
  min: 2120000n,
} as unknown as Snapshot;
it.each([
  { gas: 0n },
  { wallet: null },
  { wallet: { bnb: 0n } },
  { simulation: null },
  { account: CAKE },
  { time: now - 21n },
  { asset: { ...valid.asset, implementation: "0x00" } },
  { state: "unsupported_behavior" },
])("rejects changed or unavailable checks %o", (x) => {
  guard(t, valid, now);
  expect(() => guard(t, { ...valid, ...x } as Snapshot, now)).toThrow();
});
it("requires a new review on route change", () => {
  const r = { action: "swap", route: direct, deadline: 9000000000n } as Review;
  expect(() =>
    checkReview(
      r,
      { ...r, route: via } as Review,
      swap(owner, direct, 1n, 1n, now),
    ),
  ).toThrow(/Review/);
});
const start = advance(undefined, t, { op: "confirm funding" });
const pending = advance(start, t, { op: "submitted", hash: zeroHash });
const arrived = advance(pending, t, {
  op: "arrival",
  delivered: 26n * unit,
  balance: 90n * unit,
});
const reserved = advance(arrived, t, { op: "reserve", balance: 90n * unit });
it("cannot use unrelated funds for a short delivery", () => {
  const short = advance(pending, t, {
    op: "arrival",
    delivered: 24n * unit,
    balance: 900n * unit,
  });
  expect(() =>
    advance(short, t, { op: "reserve", balance: 900n * unit }),
  ).toThrow();
});
it("locks prompts and duplicate deposits across terms", () => {
  expect(creditKey(owner, "same")).toEqual(creditKey(owner, "same"));
  expect(() => advance(start, t, { op: "confirm funding" })).toThrow();
  expect(() =>
    advance(reserved, t, { op: "reserve", balance: t.spend }),
  ).toThrow();
  const prompt = advance(reserved, t, { op: "approval" });
  expect(() => advance(prompt, t, { op: "approval" })).toThrow();
  expect(() => advance(prompt, t, { op: "hold" })).toThrow();
  expect(() =>
    advance(prompt, { ...t, target: CAKE }, { op: "rejected" }),
  ).toThrow();
});
it("reload after approval, replacement, final fill and surplus", () => {
  const approved = advance(
    advance(advance(reserved, t, { op: "approval" }), t, {
      op: "submitted",
      hash: zeroHash,
    }),
    t,
    { op: "final", success: true, gas: 10n },
  );
  expect(budget(t, JSON.parse(json(approved)))).toBe(990n);
  const sent = advance(advance(approved, t, { op: "swap" }), t, {
    op: "submitted",
    hash: zeroHash,
  });
  const replacement = advance(sent, t, {
    op: "replacement",
    hash: toHex(1n, { size: 32 }),
  });
  const done = advance(replacement, t, {
    op: "final",
    success: true,
    gas: 100n,
  });
  expect(done.remaining).toBe(String(unit));
  expect(() => advance(done, t, { op: "swap" })).toThrow();
});
it("a failed purchase keeps the deposit and switching needs fresh consent", () => {
  const sent = advance(advance(reserved, t, { op: "swap" }), t, {
    op: "submitted",
    hash: zeroHash,
  });
  const failed = advance(sent, t, { op: "final", success: false, gas: 5n });
  expect(failed.remaining).toBe(String(26n * unit));
  const held = advance(failed, t, { op: "hold" });
  expect(
    advance(
      held,
      { ...t, target: CAKE, decimals: 18 },
      { op: "reserve", balance: 26n * unit },
    ).terms,
  ).not.toBe(reserved.terms);
});
it("exact input sizing binds minimum net USDT, cap, fee and debit", () => {
  const refund = createBase58check(sha256).encode(
    Uint8Array.from([28, 184, ...new Uint8Array(20)]),
  );
  const plan = request(
    {
      amount: "4000000",
      cap: "4000000",
      exactInput: true,
      recipient: owner,
      refund,
      deadline: new Date(Date.now() + 1200000).toISOString(),
      slip: 50,
    },
    { source: "zec", target: "usdt" },
    true,
  );
  expect(plan.swapType).toBe("EXACT_INPUT");
  const quote = {
    amountIn: plan.amount,
    amountOut: String(26n * unit),
    minAmountOut: String(t.spend),
  };
  const v = matchQuote(
    {
      quote,
      quoteRequest: plan,
      timestamp: new Date().toISOString(),
      signature: "test",
    } as unknown as OneClickQuoteResponse,
    plan,
    plan.amount,
    new Set(),
  );
  const wallet = { available: 5000000n, transparent: 5000000n, fee: 1000n };
  expect(confirmBudget(t, v, wallet, true).debit).toBe(4001000n);
  expect(() => confirmBudget(t, v, { ...wallet, fee: 0n }, true)).toThrow();
  expect(() => confirmBudget(t, v, wallet, false)).toThrow();
});
it.each(choices)("recalculates %s without a wallet", (name) => {
  let step = 0,
    s = scenario({ scenario: name, step });
  while (!s.complete) s = scenario({ scenario: name, step: ++step });
  const d = JSON.parse(json(s.details));
  expect(checkReplay(d)).toContain(s.details.phase);
  expect(() => checkReplay({ ...d, received: "19" })).toThrow();
  if (name === "Unavailable market") expect(d.fundingRequests).toBe(0);
  if (["Funding only", "Price drop"].includes(name))
    expect(d.swapRequests).toBe(0);
});

it("losing RPC after arrival releases the reservation without placing an order", async () => {
  const { repriceCredit } = await import("../../src/adapters/conversion");
  const result = await repriceCredit({} as RPC, t, arrived, t.spend);
  expect(result.status).toContain("skipped");
  expect(result.credit.phase).toBe("held");
  expect(result.credit.reserved).toBe("0");
  expect(result.credit.remaining).toBe(String(26n * unit));
});
it("a dry quote is never payable", async () => {
  const { reviewConversion } = await import("../../src/adapters/conversion");
  const noir = {
    refund: "local",
  } as unknown as import("../../src/adapters/wallet").Noir;
  const plan = {
    recipient: owner,
    refund: noir.refund,
    cap: String(t.depositCap),
    slip: 50,
    amount: String(t.spend),
    deadline: new Date(Date.now() + 600000).toISOString(),
  };
  await expect(
    reviewConversion(
      {} as RPC,
      t,
      valid,
      noir,
      plan,
      {
        quote: {},
        quoteRequest: { dry: true },
      } as unknown as OneClickQuoteResponse,
      new Set(),
      true,
    ),
  ).rejects.toThrow("No payable deposit");
});
it("provider order without arrival proof cannot use unrelated USDT", async () => {
  const { prepare } = await import("../../src/adapters/engine");
  await expect(prepare({} as RPC, t, owner)).rejects.toThrow(
    "Missing verified delivery",
  );
});
