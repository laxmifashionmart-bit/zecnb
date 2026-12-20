import { it, expect, vi, afterEach } from "vitest";
import { emptyIntent, startSession } from "../../src/adapters/confidential";
import { base64, base58 } from "@scure/base";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hexToString, type Hex, toHex } from "viem";
import { loanRequest } from "../../src/adapters/loan-routes";
import {
  combine,
  deployment,
  marketQuote,
} from "../../src/adapters/pool-market";
import {
  zAddress,
  hashOf,
  outputProof,
  vaultScript,
} from "../../src/domain/vault";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

it("blocks all hosted lending and unsigned writes", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const action of [
    "submit",
    "position",
    "lookup",
    "inspect",
    "payout",
    "repayment",
  ])
    await expect(loanRequest({ action, amount: "1" })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
it("requires independent recent prices with bounded disagreement", () => {
  const a = { venue: "A", time: 100000, price: 500 },
    b = { ...a, venue: "B", price: 501 };
  expect(combine([b, a], 100001).price).toBe(50050000000);
  for (const x of [
    a,
    { ...b, time: 0 },
    { ...b, time: 120000 },
    { ...b, price: 520 },
  ])
    expect(() => combine([x, a], 100001)).toThrow();
});
it("requires the independent deployment and activation flags", () => {
  vi.stubEnv("ZECNB_POOL_ADDRESS", "");
  vi.stubEnv("ZECNB_ENABLE_POOL", "true");
  expect(deployment()).toBeNull();
  vi.stubEnv("ZECNB_POOL_ADDRESS", "0x" + "1".repeat(40));
  vi.stubEnv("ZECNB_POOL_CODE_HASH", "0x" + "1".repeat(64));
  vi.stubEnv("ZECNB_ENABLE_POOL", "false");
  expect(deployment()?.enabled).toBe(false);
});
const keys = [
  "02" + "1".repeat(64),
  "03" + "2".repeat(64),
  "02" + "3".repeat(64),
];
it("derives deterministic vault addresses and rejects repeated keys and wrong networks", () => {
  const a = vaultScript(keys);
  expect(a.address.startsWith("t3")).toBe(true);
  expect(vaultScript([...keys].reverse())).toEqual(a);
  expect(() => vaultScript([keys[0], keys[0], keys[1]])).toThrow();
  expect(() => hashOf(a.address, "return")).toThrow();
  expect(() => hashOf(a.address.slice(0, -1) + "0", "vault")).toThrow();
});
for (const returning of [true, false])
  it(
    "verifies the exact " +
      (returning ? "return" : "deposit") +
      " output and finality",
    () => {
      const h = toHex(123, { size: 20 }),
        address = zAddress(h, returning ? "return" : "vault");
      const id = "5".repeat(64),
        tx = {
          txid: id,
          confirmations: 24,
          blockhash: "6".repeat(64),
          vout: [
            {
              n: 0,
              valueZat: 100,
              scriptPubKey: {
                hex: returning
                  ? "76a914" + h.slice(2) + "88ac"
                  : "a914" + h.slice(2) + "87",
              },
            },
          ],
        };
      outputProof(tx, id, 0, address, 100n, returning);
      expect(() => outputProof(tx, id, 1, address, 100n, returning)).toThrow();
      expect(() => outputProof(tx, id, 0, address, 101n, returning)).toThrow();
      expect(() =>
        outputProof(
          { ...tx, confirmations: 23 },
          id,
          0,
          address,
          100n,
          returning,
        ),
      ).toThrow();
      expect(() =>
        outputProof(
          tx,
          id,
          0,
          zAddress(toHex(124, { size: 20 }), returning ? "return" : "vault"),
          100n,
          returning,
        ),
      ).toThrow();
    },
  );

it("uses the middle pair for four independent prices", () => {
  expect(
    combine(
      [500, 501, 504, 509].map((price, i) => ({
        venue: String(i),
        price,
        time: 100000,
      })),
      100001,
    ).price,
  ).toBe(50250000000);
});
it("requires both sides of independent fresh ZEC and USDT books", async () => {
  const stamp = Math.floor(Date.now() / 1000);
  let age = 0,
    ask = "670.2";
  vi.stubGlobal("fetch", async (url: string) => {
    const zec = url.toLowerCase().includes("zec");
    if (url.includes("bitstamp"))
      return Response.json({
        timestamp: String(stamp - age),
        bids: [[zec ? "670" : "1", "1"]],
        asks: [[zec ? ask : "1", "1"]],
      });
    if (url.includes("kraken"))
      return Response.json({
        result: {
          [zec ? "XZECZUSD" : "USDTZUSD"]: {
            bids: [[zec ? "670" : "1", "1", stamp]],
            asks: [[zec ? "670.2" : "1", "1", stamp]],
          },
        },
      });
    return new Response(null, { status: 503 });
  });
  const r = await marketQuote();
  expect(r.venues.sort()).toEqual(["Bitstamp", "Kraken"]);
  expect(r.price).toBe(67010000000);
  age = 91;
  await expect(marketQuote()).rejects.toThrow();
  age = 0;
  ask = "690";
  await expect(marketQuote()).rejects.toThrow();
  ask = "665";
  await expect(marketQuote()).rejects.toThrow();
});
