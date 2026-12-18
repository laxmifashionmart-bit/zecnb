import { describe, it, vi, expect, afterEach } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { base58, createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  quoteHash,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import {
  authorized,
  pilot,
  pilotRequest,
  verifyPilotQuote,
  pilotEnabled,
  payload,
  bindStatus,
} from "../../src/adapters/pilot";
import {
  pilotTerms,
  historyAuth,
  pilotMessage,
  checkCost,
  checkTicket,
  sourceId,
} from "../../src/domain/pilot";
import { USDT } from "../../src/domain/registry";

const mocks = vi.hoisted(() => ({
  manager: "",
  api: vi.fn(),
  deliver: vi.fn(),
}));
vi.mock("@defuse-protocol/one-click-sdk-typescript", async (load) => {
  const actual =
    await load<typeof import("@defuse-protocol/one-click-sdk-typescript")>();
  return {
    ...actual,
    verifyQuoteSignature: (r: OneClickQuoteResponse) =>
      actual.verifyQuoteSignature(r, mocks.manager),
  };
});
vi.mock("../../src/adapters/funding", async (load) => ({
  ...(await load<typeof import("../../src/adapters/funding")>()),
  api: mocks.api,
  catalog: async () => assets,
}));
vi.mock("../../src/adapters/settlement", () => ({ delivery: mocks.deliver }));
vi.mock("../../src/adapters/asset", () => ({ codeAt: vi.fn() }));
vi.mock("../../src/adapters/bsc", () => ({
  fresh: () => true,
  read: async (fn: (c: unknown) => unknown) =>
    fn({
      getBlock: async () => ({ number: 42n }),
      getChainId: async () => 56,
      getTransactionReceipt: async () => ({ blockNumber: 45n }),
    }),
}));
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
mocks.manager = base58.encode(
  publicKey.export({ format: "der", type: "spki" }).subarray(-32),
);
const owner = privateKeyToAccount(generatePrivateKey());
const origin = "https://example.org";
const address = (b: number) =>
  createBase58check(sha256).encode(
    Uint8Array.of(28, 184, ...new Array(20).fill(b)),
  );
const t = pilotTerms.parse({
  nonce: crypto.randomUUID(),
  issued: Date.now(),
  recipient: owner.address,
  amount: "1000000",
  feeCap: "3000",
  floor: "3000000",
  refund: address(3),
});
const assets = { source: "source", target: "target", cake: false };
const source = "b".repeat(64),
  dest = "0x" + "a".repeat(64);
function signed(
  dry: boolean,
  requestChanges = {},
  quoteChanges = {},
  plan = t,
) {
  const req = { ...pilotRequest(plan, assets, dry), ...requestChanges };
  const r = {
    correlationId: "synthetic",
    quoteRequest: req,
    timestamp: new Date().toISOString(),
    quote: {
      amountIn: t.amount,
      minAmountOut: t.floor,
      amountOut: "3150000",
      ...(dry ? {} : { depositAddress: address(2), deadline: req.deadline }),
      ...quoteChanges,
    },
  } as unknown as OneClickQuoteResponse;
  return {
    ...r,
    signature: base58.encode(
      sign(null, new TextEncoder().encode(quoteHash(r)), privateKey),
    ),
  };
}
async function auth() {
  vi.stubEnv("ONECLICK_API_KEY", "test-only");
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("ZECNB_ENABLE_PUBLIC_FUNDING", "true");
  return {
    terms: t,
    signature: await owner.signMessage({ message: pilotMessage(t, origin) }),
  };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
describe("public native ZEC funding", () => {
  it("fails closed if any gate is missing", async () => {
    await auth();
    expect(pilotEnabled()).toBe(true);
    for (const k of [
      "ZECNB_ENABLE_PUBLIC_FUNDING",
      "ONECLICK_API_KEY",
      "APP_ORIGIN",
    ]) {
      vi.stubEnv(k, "");
      expect(pilotEnabled()).toBe(false);
      vi.unstubAllEnvs();
      await auth();
    }
  });
  it("binds wallet signature to network, origin, age and terms", async () => {
    const a = await auth();
    expect(await authorized(a, owner.address, origin)).toBe(true);
    expect(await authorized(a, USDT, origin)).toBe(false);
    expect(await authorized(a, owner.address, origin + "/bad")).toBe(false);
    expect(
      await authorized(a, owner.address, origin, false, t.issued + 600001),
    ).toBe(false);
    await expect(
      pilot({
        action: "preview",
        auth: { ...a, terms: { ...t, refund: address(8) } },
      }),
    ).resolves.toMatchObject({ error: expect.any(String) });
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it("requires transparent balance and bounded, nonzero fee", () => {
    expect(checkCost(t, 2500n, 1000000n, 1002500n)).toBe(1002500n);
    for (const fee of [0n, 3001n])
      expect(() => checkCost(t, fee, 1000001n, 2000000n)).toThrow();
    expect(() => checkCost(t, 1000n, 1000000n, 1000000n)).toThrow();
    expect(() => pilotTerms.parse({ ...t, amount: "5000000" })).toThrow();
    expect(() => sourceId.parse("0".repeat(64))).toThrow();
  });
  it.each([
    { recipient: USDT },
    { refundTo: address(6) },
    { amount: "95" },
    { destinationAsset: "wrong" },
    { confidentiality: "basic" },
    { appFees: [{}] },
    { insured: true },
    { quoteWaitingTimeMs: 2500 },
    { unknown: false },
    { connectedWallets: [] },
  ])("rejects signed term substitution %j", (delta) => {
    expect(() =>
      verifyPilotQuote(signed(false, delta), t, assets, false),
    ).toThrow();
  });
  it.each([
    { depositMemo: "unsafe" },
    { depositAddress: "bad" },
    { minAmountOut: "2999999" },
    { amountIn: "99999" },
    { deadline: "invalid" },
  ])("rejects malformed deposits %j", (delta) => {
    expect(() =>
      verifyPilotQuote(signed(false, {}, delta), t, assets, false),
    ).toThrow();
  });
  it("rejects forged signatures and a dry deposit", () => {
    expect(() =>
      verifyPilotQuote(
        { ...signed(false), signature: "bad" },
        t,
        assets,
        false,
      ),
    ).toThrow();
    expect(() =>
      verifyPilotQuote(
        signed(true, {}, { depositAddress: address(2) }),
        t,
        assets,
        true,
      ),
    ).toThrow();
  });
  it("requires original signed status, matched txid, exact delivery and independent BSC verification", async () => {
    const a = await auth(),
      dry = signed(true),
      firm = signed(false);
    mocks.api.mockResolvedValueOnce(dry).mockResolvedValueOnce(firm);
    const preview = await pilot({ action: "preview", auth: a });
    expect(preview).toMatchObject({ dry, pricing: { minimum: t.floor } });
    const prepared = await pilot({
      action: "prepare",
      auth: a,
      dry: { ...dry },
    });
    if (!("ticket" in prepared) || !prepared.ticket) throw Error("No ticket");
    const { ticket } = prepared;
    expect(() => checkTicket(t, ticket, ticket.expires)).toThrow();
    const pending = {
      quoteResponse: firm,
      status: "PENDING_DEPOSIT",
      swapDetails: { originChainTxHashes: [] },
    };
    expect(() =>
      bindStatus(pending, t, { ...ticket, deposit: address(9) }, assets),
    ).toThrow();
    mocks.api.mockResolvedValueOnce(pending);
    await expect(
      pilot({ action: "recheck", auth: a, ticket }),
    ).resolves.toMatchObject({ unused: true });
    const status = {
      quoteResponse: firm,
      status: "SUCCESS",
      swapDetails: {
        amountIn: t.amount,
        amountOut: "3150000",
        originChainTxHashes: [{ hash: source }],
        destinationChainTxHashes: [{ hash: dest }],
      },
    };
    mocks.api.mockResolvedValue(status);
    const lookup = { action: "status" as const, auth: a, ticket, source };
    await expect(pilot({ ...lookup, action: "recheck" })).rejects.toThrow();
    await expect(
      pilot({ ...lookup, source: "e".repeat(64) }),
    ).rejects.toThrow();
    await expect(
      pilot({ ...lookup, source: undefined }),
    ).resolves.toMatchObject({ verified: false });
    mocks.deliver
      .mockRejectedValueOnce(Error("not finalized"))
      .mockResolvedValueOnce({
        delivered: 3150000n,
        wallet: { usdt: 3200000n },
      });
    await expect(pilot(lookup)).resolves.toMatchObject({ verified: false });
    await expect(pilot(lookup)).resolves.toMatchObject({
      verified: true,
      delivered: "3150000",
      source,
      destination: [dest],
      blocks: ["45"],
    });
  });
});

it("serves different self-verified recipients without any invitation", async () => {
  const first = await auth();
  const other = privateKeyToAccount(generatePrivateKey());
  const terms = {
    ...t,
    nonce: crypto.randomUUID(),
    recipient: other.address,
    refund: address(9),
  };
  const second = {
    terms,
    signature: await other.signMessage({
      message: pilotMessage(terms, origin),
    }),
  };
  for (const user of [first, second]) {
    mocks.api.mockResolvedValueOnce(signed(true, {}, {}, user.terms));
    const result = await pilot(
      payload.parse({ action: "preview", auth: user }),
    );
    expect(result).toMatchObject({ pricing: { minimum: t.floor } });
    expect(mocks.api).toHaveBeenLastCalledWith(
      "quote",
      expect.objectContaining({
        dry: true,
        recipient: user.terms.recipient,
        refundTo: user.terms.refund,
      }),
    );
  }
  await expect(
    pilot({ action: "preview", auth: { terms, signature: first.signature } }),
  ).resolves.toMatchObject({ error: expect.any(String) });
  expect(mocks.api).toHaveBeenCalledTimes(2);
});

it("requires explicit public opt-in even on a former private deployment", async () => {
  await auth();
  vi.stubEnv("ZECNB_ENABLE_PUBLIC_FUNDING", "");
  vi.stubEnv("ZECNB_ENABLE_ZEC_PILOT", "true");
  vi.stubEnv("ZECNB_PILOT_PUBLIC_KEY", "former-key");
  expect(pilotEnabled()).toBe(false);
  vi.stubEnv("ZECNB_ENABLE_PUBLIC_FUNDING", "true");
  for (const bad of [
    "http://example.org",
    "https://",
    origin + "/path",
    origin + "/",
  ]) {
    vi.stubEnv("APP_ORIGIN", bad);
    expect(pilotEnabled()).toBe(false);
  }
});

it("accepts historical signatures only for tracking and discards the previous file proof", async () => {
  await auth();
  const old = {
    terms: t,
    signature: await owner.signMessage({
      message: pilotMessage(t, origin, true),
    }),
    invitation: "a".repeat(86) + "==",
  };
  expect(payload.safeParse({ action: "preview", auth: old }).success).toBe(
    false,
  );
  const recovered = historyAuth.parse(old);
  expect(recovered).not.toHaveProperty("invitation");
  expect(await authorized(recovered, t.recipient, origin, true)).toBe(true);
  expect(await authorized(recovered, t.recipient, origin)).toBe(false);
  await expect(
    pilot({ action: "preview", auth: recovered }),
  ).resolves.toMatchObject({ error: expect.any(String) });
  expect(mocks.api).not.toHaveBeenCalled();
});

it("never sends malformed proof to the provider", async () => {
  const current = await auth();
  const bad = { ...current, signature: "0x" + "0".repeat(130) };
  await expect(pilot({ action: "preview", auth: bad })).resolves.toMatchObject({
    error: expect.any(String),
  });
  expect(mocks.api).not.toHaveBeenCalled();
});
