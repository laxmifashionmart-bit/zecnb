import { describe, it, vi, expect, afterEach } from "vitest";
import { HistoryUnavailable } from "../../src/adapters/archive";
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
  trade,
} from "../../src/adapters/pilot";
import {
  pilotTerms,
  historyAuth,
  savedSchema,
  pilotMessage,
  checkCost,
  checkTicket,
  sourceId,
} from "../../src/domain/pilot";
import { nativeBNB, nativeZEC } from "../../src/domain/gas";
import { USDT, CAKE } from "../../src/domain/registry";

const mocks = vi.hoisted(() => ({
  manager: "",
  api: vi.fn(),
  deliver: vi.fn(),
  lookup: vi.fn(),
  nextBuy: vi.fn(),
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
vi.mock("../../src/adapters/custody-proof", () => ({
  custodyProof: mocks.lookup,
}));
vi.mock("../../src/adapters/buy", async (load) => ({
  ...(await load<typeof import("../../src/adapters/buy")>()),
  nextBuy: mocks.nextBuy,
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
const gasAssets = { source: nativeZEC, target: nativeBNB, cake: false };
const assets = { source: "source", target: "target", cake: false };
const source = "b".repeat(64),
  dest = "0x" + "a".repeat(64);
function signed(
  dry: boolean,
  requestChanges = {},
  quoteChanges = {},
  plan = t,
) {
  const req = {
    ...pilotRequest(plan, plan.gasTopUp ? gasAssets : assets, dry),
    ...requestChanges,
  };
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
  it("keeps gas top-ups separate through wallet signature, dry quote and single-use address", async () => {
    const { terms } = await auth();
    const gas = pilotTerms.parse({ ...terms, gasTopUp: true, shielded: true });
    const message = pilotMessage(gas, origin);
    expect(message).toContain("Minimum BNB:");
    const signature = await owner.signMessage({ message });
    expect(
      await authorized(
        { terms: { ...gas, gasTopUp: undefined }, signature },
        owner.address,
        origin,
      ),
    ).toBe(false);
    expect(() => pilotRequest(gas, assets, true)).toThrow();
    expect(() => pilotRequest(terms, gasAssets, true)).toThrow();
    const tokens = [
      { blockchain: "bsc", symbol: "BNB", assetId: nativeBNB, decimals: 18 },
      { blockchain: "zec", symbol: "ZEC", assetId: nativeZEC, decimals: 8 },
    ];
    const dry = signed(true, {}, {}, gas);
    const firm = signed(false, {}, {}, gas);
    const authGas = { terms: gas, signature };
    mocks.api
      .mockResolvedValueOnce(tokens)
      .mockResolvedValueOnce(dry)
      .mockResolvedValueOnce(tokens)
      .mockResolvedValueOnce(firm);
    await expect(
      pilot({ action: "preview", auth: authGas }),
    ).resolves.toMatchObject({ dry });
    const prepared = await pilot({
      action: "prepare",
      auth: authGas,
      dry: { ...dry },
    });
    if (!("ticket" in prepared) || !prepared.ticket) throw Error("No ticket");
    const ticket = prepared.ticket;
    expect(ticket.deposit).toBe(address(2));
    const saved = { ticket, auth: authGas, fee: "1000" };
    expect(savedSchema.safeParse(saved).success).toBe(true);
    expect(() =>
      savedSchema.parse({ ...saved, ticket: { ...ticket, binding: "1" } }),
    ).toThrow();
    expect(() =>
      verifyPilotQuote(
        signed(true, { destinationAsset: "USDT" }, {}, gas),
        gas,
        gasAssets,
        true,
      ),
    ).toThrow();
    expect(() =>
      verifyPilotQuote(
        signed(true, {}, { minAmountOut: "1" }, gas),
        gas,
        gasAssets,
        true,
      ),
    ).toThrow("BNB floor");
  });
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

it("prepares the extended ZEC deposit and verifies projected status without changing the local cutoff", async () => {
  const a = await auth();
  const deadline = new Date(t.issued + 73 * 3600000).toISOString();
  const firm = signed(false, {}, { deadline, timeWhenInactive: deadline });
  mocks.api.mockResolvedValueOnce(firm);
  const prepared = await pilot({
    action: "prepare",
    auth: a,
    dry: { ...signed(true) },
  });
  if (!("ticket" in prepared) || !prepared.ticket) throw Error("No ticket");
  const ticket = prepared.ticket;
  expect(ticket.deadline).toBe(t.issued + 3600000);
  expect(ticket.providerDeadline).toBe(Date.parse(deadline));
  expect(() => checkTicket(t, ticket, ticket.expires)).toThrow();
  const request: Record<string, unknown> = {
    ...firm.quoteRequest,
    referral: null,
    virtualChainRecipient: null,
    virtualChainRefundRecipient: null,
  };
  for (const key of ["connectedWallets", "insured", "quoteWaitingTimeMs"])
    delete request[key];
  const quoteResponse = {
    ...firm,
    correlationId: undefined,
    quoteRequest: request,
  };
  const pending = {
    correlationId: "new-status-request",
    quoteResponse,
    status: "PENDING_DEPOSIT",
    swapDetails: { originChainTxHashes: [], depositedAmount: null },
  };
  mocks.api.mockResolvedValueOnce(pending);
  await expect(
    pilot({ action: "recheck", auth: a, ticket }),
  ).resolves.toMatchObject({ unused: true });
  for (const change of [
    { correlationId: "wrong" },
    { signature: "bad" },
    { quoteRequest: { ...request, insured: true } },
    { quoteRequest: { ...request, appFees: [{}] } },
    { quoteRequest: { ...request, connectedWallets: [] } },
  ])
    expect(() =>
      bindStatus(
        { ...pending, quoteResponse: { ...quoteResponse, ...change } },
        t,
        ticket,
        assets,
      ),
    ).toThrow();
  expect(() =>
    bindStatus(pending, t, { ...ticket, providerDeadline: undefined }, assets),
  ).toThrow();
  expect(() =>
    bindStatus(pending, t, { ...ticket, signature: "wrong" }, assets),
  ).toThrow();
  mocks.api.mockResolvedValueOnce({
    ...pending,
    status: "SUCCESS",
    swapDetails: {
      amountIn: t.amount,
      amountOut: "3150000",
      originChainTxHashes: [{ hash: source }],
      destinationChainTxHashes: [{ hash: dest }],
    },
  });
  mocks.deliver.mockResolvedValueOnce({
    delivered: 3150000n,
    wallet: { usdt: 3200000n },
  });
  await expect(
    pilot({ action: "status", auth: a, ticket, source }),
  ).resolves.toMatchObject({ verified: true, source });
});
it("rejects arbitrary deadline shifts, inactive times and changes to the requested deadline", () => {
  for (const hours of [0.5, 2, 72, 74]) {
    const deadline = new Date(t.issued + hours * 3600000).toISOString();
    expect(() =>
      verifyPilotQuote(
        signed(false, {}, { deadline, timeWhenInactive: deadline }),
        t,
        assets,
        false,
      ),
    ).toThrow();
  }
  const deadline = new Date(t.issued + 73 * 3600000).toISOString();
  expect(() =>
    verifyPilotQuote(signed(false, {}, { deadline }), t, assets, false),
  ).toThrow();
  expect(() =>
    verifyPilotQuote(
      signed(false, { deadline }, { deadline }),
      t,
      assets,
      false,
    ),
  ).toThrow();
});

it("binds the selected source and settlement mode and rejects public substitution", async () => {
  const legacy = await auth();
  const terms = pilotTerms.parse({ ...t, shielded: true, confidential: true });
  expect(await authorized({ ...legacy, terms }, owner.address, origin)).toBe(
    false,
  );
  const request = pilotRequest(terms, assets, true);
  expect(request.confidentiality).toBe("basic");
  expect(request).not.toHaveProperty("connectedWallets");
  expect(() =>
    verifyPilotQuote(
      signed(true, { confidentiality: "public" }, {}, terms),
      terms,
      assets,
      true,
    ),
  ).toThrow();
  expect(
    verifyPilotQuote(signed(true, {}, {}, terms), terms, assets, true).minimum,
  ).toBe(t.floor);
  const verified = {
    terms,
    signature: await owner.signMessage({
      message: pilotMessage(terms, origin),
    }),
  };
  await expect(pilot({ action: "preview", auth: verified })).rejects.toThrow(
    /session required/,
  );
  expect(mocks.api).not.toHaveBeenCalled();
});

describe("1Click success with no indexed source hash", () => {
  async function funded(shielded = true) {
    await auth();
    vi.stubEnv("ZECNB_ENABLE_ZEC_BUYS", "true");
    const terms = pilotTerms.parse({
      ...t,
      ...(shielded ? { shielded: true } : {}),
      buy: {
        target: CAKE,
        decimals: 18,
        symbol: "CAKE",
        code: dest,
        implementation: dest,
        spend: "2900000",
        floor: "1000000",
        slip: 50,
        gasCap: "100000000000000",
        expiry: String(Math.floor(t.issued / 1000) + 7200),
      },
    });
    const verified = {
      terms,
      signature: await owner.signMessage({
        message: pilotMessage(terms, origin),
      }),
    };
    const firm = signed(false, {}, {}, terms);
    const ticket = {
      binding: "1200000",
      deposit: address(2),
      reference: firm.correlationId!,
      signature: firm.signature,
      minimum: t.floor,
      estimate: "3150000",
      block: "42",
      expires: Date.parse(firm.timestamp) + 30000,
      deadline: t.issued + 3600000,
    };
    const current = {
      status: "SUCCESS",
      quoteResponse: firm,
      swapDetails: {
        amountIn: t.amount,
        depositedAmount: t.amount,
        refundedAmount: "0",
        amountOut: "3150000",
        originChainTxHashes: [],
        destinationChainTxHashes: [{ hash: dest }],
      },
    };
    const receipt = {
      txid: source,
      height: 1500,
      confirmations: 24,
      time: Math.floor(t.issued / 1000),
      fee: 3000,
      inputScripts: [],
      transparentInputs: 0,
      shieldedNet: -1003000,
      outputs: [
        {
          address: ticket.deposit,
          amount: 1000000,
          script: "76a914" + "02".repeat(20) + "88ac",
          spent: true,
        },
      ],
    };
    mocks.api.mockResolvedValue(current);
    mocks.lookup.mockResolvedValue(receipt);
    mocks.deliver.mockResolvedValue({
      delivered: 3150000n,
      wallet: { usdt: 3200000n },
    });
    const request = {
      action: "status" as const,
      source,
      auth: verified,
      ticket,
      checkShielded: true as const,
    };
    return { current, receipt, request };
  }
  it("requires opt-in, matches the swept shielded deposit and independently verifies BSC delivery", async () => {
    const { request } = await funded();
    expect(
      payload.safeParse({ ...request, shieldedProof: { height: 1 } }).success,
    ).toBe(false);
    await expect(
      pilot({ ...request, source: undefined }),
    ).resolves.toMatchObject({ verified: false });
    await expect(
      pilot({ ...request, checkShielded: undefined }),
    ).resolves.toEqual({
      status: "SUCCESS",
      verified: false,
      issue: "check-shielded",
    });
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.deliver).not.toHaveBeenCalled();
    mocks.deliver.mockRejectedValueOnce(Error("not finalized"));
    await expect(pilot(request)).resolves.toEqual({
      status: "SUCCESS",
      verified: false,
    });
    await expect(pilot(payload.parse(request))).resolves.toMatchObject({
      status: "SUCCESS",
      verified: true,
      delivered: "3150000",
      source,
      destination: [dest],
      shieldedProof: {
        height: 1500,
        confirmations: 24,
        feeZat: 3000,
        withinFeeCap: true,
      },
    });
    expect(mocks.lookup).toHaveBeenCalledWith({ id: source });
    expect(mocks.deliver).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ source, recipient: t.recipient }),
      expect.objectContaining({ source, destination: [dest] }),
      expect.any(Set),
      true,
    );
  });
  it("rejects unconfirmed, inconsistent or missing independent evidence", async () => {
    const { request, receipt } = await funded();
    for (const edit of [
      { txid: "c".repeat(64) },
      { confirmations: 23 },
      { inputScripts: ["ab"], transparentInputs: 1 },
      { outputs: [{ ...receipt.outputs[0], address: address(5) }] },
      { outputs: [{ ...receipt.outputs[0], amount: 1 }], shieldedNet: -3001 },
      { time: receipt.time - 600 },
    ]) {
      mocks.lookup.mockResolvedValueOnce({ ...receipt, ...edit });
      await expect(pilot(request)).resolves.toMatchObject({
        verified: false,
        issue: "shielded-unverified",
      });
    }
    mocks.lookup.mockRejectedValueOnce(Error("offline"));
    await expect(pilot(request)).resolves.toMatchObject({
      verified: false,
      issue: "shielded-unverified",
    });
    expect(mocks.deliver).not.toHaveBeenCalled();
  });
  it("never overrides a conflicting or malformed origin, refund, changed terms or non-shielded transfer", async () => {
    const { request, current } = await funded();
    for (const edit of [
      { originChainTxHashes: [{ hash: "a".repeat(64) }] },
      { originChainTxHashes: [{ hash: source }, { hash: source }] },
      { originChainTxHashes: undefined },
      { originChainTxHashes: null },
      { refundedAmount: "1" },
      { depositedAmount: undefined },
      { depositedAmount: "2" },
      { amountIn: "2" },
      { amountOut: "2" },
    ]) {
      mocks.api.mockResolvedValueOnce({
        ...current,
        swapDetails: { ...current.swapDetails, ...edit },
      });
      await expect(pilot(request)).rejects.toThrow();
    }
    await expect(
      pilot({ ...request, ticket: { ...request.ticket, deposit: address(8) } }),
    ).rejects.toThrow();
    await expect(pilot((await funded(false)).request)).rejects.toThrow();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.deliver).not.toHaveBeenCalled();
  });
  it("distinguishes unavailable BSC history from disputed delivery and blocks purchase until a fresh check", async () => {
    const { request } = await funded();
    const unavailable = new HistoryUnavailable();
    mocks.deliver
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(Error("Ambiguous delivery balance change"));
    await expect(pilot(request)).resolves.toEqual({
      status: "SUCCESS",
      verified: false,
      issue: "bsc-history",
    });
    await expect(
      trade({ ...request, action: "review", paid: "0" }),
    ).rejects.toThrow(
      /Historical BSC balances are unavailable.*same record.*Do not resend ZEC/,
    );
    expect(mocks.nextBuy).not.toHaveBeenCalled();
    await expect(pilot(request)).resolves.toEqual({
      status: "SUCCESS",
      verified: false,
    });
    await expect(pilot(request)).resolves.toMatchObject({
      verified: true,
      source,
    });
  });
  it("rechecks the native proof on purchase review and never trusts previous success", async () => {
    const { request } = await funded();
    const review = { ...request, action: "review", paid: "0" };
    await expect(
      trade({ ...review, checkShielded: undefined }),
    ).rejects.toThrow(/Recheck shielded/);
    expect(mocks.lookup).not.toHaveBeenCalled();
    mocks.nextBuy.mockResolvedValueOnce({ action: "approve" });
    await expect(trade(review)).resolves.toEqual({ action: "approve" });
    mocks.lookup.mockRejectedValueOnce(Error("offline"));
    await expect(trade(review)).rejects.toThrow(/Recheck shielded/);
    expect(mocks.lookup).toHaveBeenCalledTimes(2);
    expect(mocks.nextBuy).toHaveBeenCalledTimes(1);
  });
});
