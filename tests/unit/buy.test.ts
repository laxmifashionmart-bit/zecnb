import { describe, it, expect, vi } from "vitest";
import { getAddress, zeroHash, maxUint256 } from "viem";
import { bindMarket, approve, swap, type Path } from "../../src/domain/market";
import { USDT, CAKE } from "../../src/domain/registry";
import {
  pilotMessage,
  type Ticket,
  type PilotTerms,
} from "../../src/domain/pilot";
import {
  purchaseIntent,
  validateOffer,
  revalidate,
  type Offer,
} from "../../src/domain/buy";
import { sendBuy } from "../../src/adapters/submit";
import { nextBuy } from "../../src/adapters/buy";
import { type RPC } from "../../src/adapters/bsc";

const user = getAddress("0x" + "1".repeat(40));
const now = BigInt(Math.floor(Date.now() / 1000));
const terms: PilotTerms = {
  recipient: user,
  refund: "synthetic",
  amount: "1000000",
  feeCap: "1000",
  floor: "2000",
  issued: Date.now(),
  nonce: crypto.randomUUID(),
  buy: {
    target: CAKE,
    symbol: "CAKE",
    code: zeroHash,
    implementation: zeroHash,
    decimals: 18,
    slip: 50,
    gasCap: "10000000",
    expiry: String(now + 4000n),
    floor: "9900",
  },
};
const ticket: Ticket = {
  binding: "9970",
  deposit: "test",
  reference: "test",
  signature: "test",
  deadline: Date.now() + 3600000,
  expires: Date.now() + 30000,
  minimum: "3000",
  estimate: "4000",
  block: "110",
};
const order = purchaseIntent(terms, ticket.minimum);
const path: Path = { venue: "V2", path: [USDT, CAKE], fees: [] };
const make = (action: "swap" | "approve" = "swap"): Offer => {
  const deadline = now + 90n;
  const tx =
    action === "swap"
      ? swap(user, path, 3000n, 9970n, deadline)
      : approve(user, path, 3000n);
  return {
    action,
    order: bindMarket(order).id,
    route: path,
    quote: "10000",
    min: "9970",
    deadline: String(deadline),
    block: "115",
    gas: "100000",
    gasPrice: "10",
    nonce: 1,
    to: tx.to,
    data: tx.data,
  };
};
describe("ZEC funded buys", () => {
  it("limits auto spend to the guaranteed credit, supports smaller fixed budgets and rejects shortfall", () => {
    expect(order.spend).toBe(3000n);
    expect(
      purchaseIntent(
        { ...terms, buy: { ...terms.buy!, spend: "1999" } },
        ticket.minimum,
      ).spend,
    ).toBe(1999n);
    expect(() => purchaseIntent(terms, "1999")).toThrow();
    expect(() =>
      purchaseIntent(
        { ...terms, buy: { ...terms.buy!, spend: "2001" } },
        ticket.minimum,
      ),
    ).toThrow();
  });
  it("wallet message binds token identity, spend, floor and expiry", () => {
    const msg = (t: PilotTerms) => pilotMessage(t, "https://example.org");
    for (const patch of [
      { floor: "9" },
      { spend: "50" },
      { code: ("0x" + "a".repeat(64)) as typeof zeroHash },
      { target: user },
      { slip: 100 },
      { expiry: "1844000000" },
    ]) {
      expect(msg({ ...terms, buy: { ...terms.buy!, ...patch } })).not.toBe(
        msg(terms),
      );
    }
  });
  it("refuses spot deterioration and weaker calldata even when above the manual minimum", () => {
    expect(validateOffer(order, ticket, make(), 0n, now).data).toBe(
      make().data,
    );
    expect(() =>
      validateOffer(order, ticket, { ...make(), quote: "9969" }, 0n, now),
    ).toThrow();
    expect(() =>
      validateOffer(order, ticket, { ...make(), min: "9950" }, 0n, now),
    ).toThrow();
    expect(() =>
      validateOffer(
        order,
        ticket,
        { ...make(), data: swap(user, path, 3000n, 9950n, now + 90n).data },
        0n,
        now,
      ),
    ).toThrow();
    expect(() =>
      validateOffer(
        order,
        ticket,
        { ...make("approve"), data: approve(user, path, maxUint256).data },
        0n,
        now,
      ),
    ).toThrow();
  });
  it.each([
    { nonce: 2 },
    { quote: "9999" },
    { gas: "100001" },
    { to: user },
    { block: "110" },
    { gasPrice: "11" },
    { deadline: String(now) },
  ])("blocks changed terms %j", (patch) => {
    expect(() =>
      revalidate(order, ticket, make(), { ...make(), ...patch }, 0n, now),
    ).toThrow();
  });
  it("counts gas already paid and refuses insufficient or unrelated delivery", async () => {
    expect(() => validateOffer(order, ticket, make(), 9000001n, now)).toThrow();
    vi.stubEnv("ZECNB_ENABLE_ZEC_BUYS", "true");
    try {
      const c = {
        getChainId: async () => 56,
        getTransactionCount: async () => 1,
      } as unknown as RPC;
      const delivered = {
        verified: true,
        recipient: user,
        source: "b".repeat(64),
        minimum: "3000",
        delivered: "3000",
        available: "900000",
        status: "SUCCESS",
      };
      for (const patch of [
        { verified: false },
        { available: "2600" },
        { delivered: "2600" },
        { recipient: CAKE },
      ]) {
        await expect(
          nextBuy(c, order, ticket, { ...delivered, ...patch }, 0n),
        ).rejects.toThrow(/delivery/);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("never asks a changed network or account to sign", async () => {
    for (const wrong of ["eth_accounts", "eth_chainId"]) {
      const request = vi.fn(async ({ method }: { method: string }) =>
        method === "eth_accounts" ? [wrong === method ? CAKE : user] : "0x61",
      );
      const reserve = vi.fn();
      await expect(
        sendBuy(
          { request },
          order,
          ticket,
          0n,
          make(),
          async () => make(),
          reserve,
          vi.fn(),
        ),
      ).rejects.toThrow();
      expect(reserve).not.toHaveBeenCalled();
    }
  });
});
