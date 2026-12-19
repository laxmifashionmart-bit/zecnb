import { usdtId } from "../../src/domain/loan";
import { it, expect, describe, vi, afterEach } from "vitest";
import {
  checkOpen,
  minimumCollateral,
  risk,
  nextLoan,
  projectedInterest,
  marketId,
  collateralId,
  debtId,
  type Rates,
} from "../../src/domain/loan";
import {
  parseMarket,
  positions,
  inspectLoan,
  relayRead,
} from "../../src/adapters/templar";
import { loanRequest } from "../../src/adapters/loan-routes";
import { emptyIntent, startSession } from "../../src/adapters/confidential";
import { base64, base58 } from "@scure/base";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hexToString, type Hex } from "viem";
const r: Rates = {
  time: Date.now(),
  zec: 500,
  usdc: 1,
  liquidity: "9999999999",
  max: 6000,
  liquidation: 6500,
  apy: 0.05,
  minimum: "1000000",
  withdrawal: "1000000",
  fee: "47000",
  relay: false,
};
const c = 100000000n,
  d = 1500000000n;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("isolated loan lifecycle", () => {
  it("caps starting debt and accounts for depeg, market depth and minimum return", () => {
    expect(risk(r, c, d).max).toBe(1750000000n);
    expect(risk({ ...r, usdc: 2 }, c, d).max).toBe(875000000n);
    expect(risk({ ...r, liquidity: "1200" }, c, d).max).toBe(1200n);
    expect(() => checkOpen(r, c, 1750000001n)).toThrow();
    expect(() => checkOpen(r, 1000000n, 50000n)).toThrow(/withdrawal/);
    expect(() => checkOpen({ ...r, liquidity: "0" }, c, d)).toThrow();
  });
  it("recognizes exact liquidation boundaries and zero debt", () => {
    expect(risk(r, c, 3250000000n).liquidating).toBe(true);
    expect(risk(r, c, 3249999999n).liquidating).toBe(false);
    expect(risk(r, c, d, 54).liquidating).toBe(true);
    expect(risk(r, c, d).ltv).toBe(3000);
    expect(risk(r, c, 0n).health).toBeNull();
  });
  it("prevents duplicate drawing or delivery, allows top-ups and repayment even before routing", () => {
    const posted = nextLoan(r, undefined, { kind: "post", amount: c }),
      borrowed = nextLoan(r, posted, { kind: "draw", amount: d, days: 365 });
    expect(borrowed.owed).toBe(d + 75000000n);
    expect(() =>
      nextLoan(r, borrowed, { kind: "draw", amount: d, days: 30 }),
    ).toThrow();
    expect(
      nextLoan(r, borrowed, { kind: "repay", amount: borrowed.owed }).stage,
    ).toBe("repaid");
    const quote = {
      asset: usdtId,
      decimals: 18,
      input: String(d),
      output: "99",
      minimum: "96",
      expires: Date.now() + 29000,
    };
    expect(() =>
      nextLoan(r, borrowed, {
        kind: "deliver",
        quote: { ...quote, expires: Date.now() - 1000 },
      }),
    ).toThrow();
    expect(() =>
      nextLoan(r, borrowed, {
        kind: "deliver",
        quote: { ...quote, asset: "wrong" },
      }),
    ).toThrow();
    const delivered = nextLoan(r, borrowed, { kind: "deliver", quote });
    expect(delivered.minimumUsdt).toBe(96n);
    expect(() => nextLoan(r, delivered, { kind: "deliver", quote })).toThrow();
    const topped = nextLoan(r, delivered, { kind: "add", amount: c });
    const partial = nextLoan(r, topped, { kind: "repay", amount: d });
    expect(() => nextLoan(r, partial, { kind: "release" })).toThrow();
    expect(() => nextLoan(r, partial, { kind: "repay", amount: d })).toThrow();
    const paid = nextLoan(r, partial, { kind: "repay", amount: partial.owed });
    const released = nextLoan(r, paid, { kind: "release" });
    expect(released.returned).toBe(2n * c - BigInt(r.fee));
    expect(() => nextLoan(r, released, { kind: "release" })).toThrow();
    expect(projectedInterest(1n, 0.04, 1)).toBe(1n);
  });
});
function fixtures() {
  const timestamp = Math.floor(Date.now() / 1000),
    meta = { timestamp };
  const token = (token_id: string) => ({
    Nep245: { contract_id: "intents.near", token_id },
  });
  const data = {
    marketId,
    status: "active",
    collateralAsset: collateralId,
    borrowAsset: debtId,
    availableLiquidity: "9999",
    borrowLiquidity: { available: "9999", maxBorrowLimit: null },
    borrowApy: 0.05,
    configuration: {
      price_oracle_configuration: {
        account_id: "proxy-oracle-" + marketId,
        collateral_asset_decimals: 8,
        borrow_asset_decimals: 7,
      },
      borrow_asset: token(debtId),
      collateral_asset: token(collateralId),
      borrow_mcr_maintenance: "1.6666666666666666",
      borrow_mcr_liquidation: "1.5384615384615384",
      borrow_range: { minimum: "1", maximum: null },
      borrow_origination_fee: { Flat: "0" },
    },
  };
  return [
    { meta, data },
    {
      meta,
      data: [
        { assetId: collateralId, price: 500, timestamp },
        { assetId: debtId, price: 1, timestamp },
      ],
    },
    {
      tokens: [
        {
          chain: "zec:mainnet",
          nearTokenId: "zec.omft.near",
          defuseAssetId: "zec:mainnet:native",
          decimals: 8,
          minDepositAmount: "1000000",
          minWithdrawalAmount: "1000000",
          withdrawalFee: "47000",
        },
      ],
    },
  ] as const;
}
it("rejects stale prices, changed markets, bridge substitution and hidden charges", () => {
  expect(parseMarket(...fixtures()).liquidation).toEqual(6500);
  const changed = fixtures();
  changed[0].data.status = "deprecated";
  expect(() => parseMarket(...changed)).toThrow();
  const stale = fixtures();
  Object.assign(stale[1].data[1], { timestamp: 1 });
  expect(() => parseMarket(...stale)).toThrow();
  const replaced = fixtures();
  Object.assign(replaced[2].tokens[0], { nearTokenId: "other.near" });
  expect(() => parseMarket(...replaced)).toThrow();
  const fee = fixtures();
  fee[0].data.configuration.borrow_origination_fee.Flat = "10";
  expect(() => parseMarket(...fee)).toThrow();
});
it("never treats failed reads as absent loans or offers a relay write", async () => {
  const f = vi.fn().mockResolvedValueOnce(
    Response.json({
      meta: fixtures()[0].meta,
      data: {
        account: "alice.near",
        borrowPositions: [],
        unavailable: [{ marketId, side: "borrow" }],
      },
    }),
  );
  vi.stubGlobal("fetch", f);
  await expect(positions("alice.near")).rejects.toThrow();
  await expect(loanRequest({ action: "submit" })).rejects.toThrow();
  await expect(
    loanRequest({ action: "position", account: "../../secret" }),
  ).rejects.toThrow();
  vi.stubEnv("TEMPLAR_API_KEY", "");
  await expect(
    loanRequest({ action: "lookup", evm: "0x" + "1".repeat(40) }),
  ).rejects.toThrow();
  expect(f).toHaveBeenCalledTimes(1);
});
it("only returns a non-executable partner summary for the reviewed market", async () => {
  const [m, p, t] = fixtures();
  const evm = "0x" + "1".repeat(40),
    id = "alice.near";
  vi.stubEnv("TEMPLAR_API_KEY", "fixture");
  const f = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/prepare")) {
      expect(url.endsWith("/lending/borrow/prepare")).toBe(true);
      expect(JSON.parse(String(init.body))).toMatchObject({
        accountId: id,
        borrowAmount: "1000",
        marketContract: marketId,
        authMethod: "universal",
        collateralToken: { tokenId: collateralId },
      });
      return Response.json({
        transactions: [
          {
            chain: "near",
            receiverId: marketId,
            actions: [
              {
                methodName: "borrow",
                args: { amount: "1000" },
                deposit: "1",
                gas: "10",
                type: "FunctionCall",
              },
            ],
          },
        ],
      });
    }
    if (url.includes("/relay/")) return Response.json({ account_id: id });
    if (url.endsWith("/positions"))
      return Response.json({
        meta: m.meta,
        data: { account: id, borrowPositions: [], unavailable: [] },
      });
    return Response.json(
      url.includes("/markets/") ? m : url.includes("/prices?") ? p : t,
    );
  });
  vi.stubGlobal("fetch", f);
  const result = await inspectLoan(evm, {
    kind: "open",
    collateral: String(c),
    debt: "1000",
  });
  expect(result.steps).toEqual([{ to: marketId, calls: ["borrow"] }]);
  expect(JSON.stringify(result)).not.toContain("args");
});
it("builds a time-bounded empty user session and discards refresh material", async () => {
  const signer = privateKeyToAccount(generatePrivateKey());
  const now = Date.now(),
    intent = JSON.parse(emptyIntent(signer.address, now));
  const bytes = base64.decode(intent.nonce);
  expect(bytes.length).toBe(32);
  expect(new DataView(bytes.buffer).getBigUint64(17, true)).toBe(
    BigInt(now) * 1000000n,
  );
  expect(intent.intents).toEqual([]);
  const f = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("https://1click.chaindefuser.com/v0/auth/authenticate");
    const { signedData } = JSON.parse(String(init.body));
    expect(signedData.standard).toBe("erc191");
    expect(JSON.parse(signedData.payload).intents).toEqual([]);
    expect(base58.decode(signedData.signature.split(":")[1])[64]).toBeLessThan(
      2,
    );
    return Response.json({
      accessToken: "a".repeat(40),
      refreshToken: "do-not-retain",
      expiresIn: 3600,
    });
  });
  vi.stubGlobal("fetch", f);
  const p = {
    request: async ({
      method,
      params,
    }: {
      method: string;
      params?: unknown[];
    }) =>
      method === "eth_accounts"
        ? [signer.address]
        : method === "eth_chainId"
          ? "0x38"
          : signer.signMessage({ message: hexToString(params?.[0] as Hex) }),
  };
  const session = await startSession({ p, a: signer.address });
  expect(JSON.stringify(session)).not.toContain("do-not-retain");
  expect(f).toHaveBeenCalledTimes(1);
});

it("requires enough collateral to cover both bridge directions without rounding down", () => {
  expect(minimumCollateral(r)).toBe(1047000n);
  expect(minimumCollateral({ ...r, minimum: "1100000" })).toBe(1100000n);
  expect(() => checkOpen(r, 1046999n, 1n)).toThrow(/withdrawal/);
  expect(() => checkOpen(r, 1047000n, 1n)).not.toThrow();
});
it("only reports relay reads for verified mainnet configuration and never submits", async () => {
  const config = {
    registry_id: "user0.tmplr.near",
    executor_id: "user0.tmplr.near",
    chain_id: "397",
    pow_difficulty: 17,
    version_key: "version",
    blockref_max_age_secs: "600",
  };
  const f = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe(
      "https://api.templarfi.org/v1/relay/universal-account/config",
    );
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.headers).toMatchObject({ "X-API-Key": "fixture" });
    return Response.json(config);
  });
  vi.stubGlobal("fetch", f);
  vi.stubEnv("TEMPLAR_API_KEY", "");
  expect(await relayRead()).toBe("missing");
  expect(f).not.toHaveBeenCalled();
  vi.stubEnv("TEMPLAR_API_KEY", "fixture");
  f.mockResolvedValueOnce(new Response("", { status: 403 }))
    .mockResolvedValueOnce(Response.json({ ...config, chain_id: "398" }))
    .mockResolvedValueOnce(
      Response.json({ ...config, executor_id: "wrong.near" }),
    );
  for (let i = 0; i < 3; i++) expect(await relayRead()).toBe("unavailable");
  expect(await relayRead()).toBe("verified");
  expect(f).toHaveBeenCalledTimes(4);
});
