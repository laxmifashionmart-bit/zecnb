import { describe, it, expect, vi } from "vitest";
import { getAddress, zeroHash, maxUint256 } from "viem";
import { bindMarket, approve, swap, type Path } from "../../src/domain/market";
import { USDT, CAKE, WBNB } from "../../src/domain/registry";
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
import * as asset from "../../src/adapters/asset";
import { nextBuy, checkUnusedApproval } from "../../src/adapters/buy";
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
    { quote: "9994" },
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

describe("wallet refresh and the reviewed spend", () => {
  it("preserves the reviewed swap bytes across small price movements in the same pool", () => {
    const shown = make();
    for (const quote of ["9995", "10005"]) {
      const next = {
        ...shown,
        quote,
        block: "119",
        deadline: String(now + 91n),
        data: swap(user, path, order.spend, 9970n, now + 91n).data,
      };
      expect(revalidate(order, ticket, shown, next, 0n, now).data).toBe(
        shown.data,
      );
    }
  });
  it("requires another review if a fresh swap needs a higher minimum, or can no longer meet the old one", () => {
    const original = make();
    const originalTicket = { ...ticket, binding: "9950" };
    function offer(quote: string, min: string): Offer {
      return {
        ...original,
        quote,
        min,
        data: swap(user, path, order.spend, BigInt(min), now + 90n).data,
      };
    }
    const first = offer("10000", "9950");
    expect(() =>
      revalidate(order, originalTicket, first, offer("10001", "9951"), 0n, now),
    ).toThrow(/higher minimum/);
    expect(
      revalidate(order, originalTicket, offer("10001", "9951"), first, 0n, now)
        .data,
    ).toBe(offer("10001", "9951").data);
    const strict = { ...ticket, binding: "9999" };
    expect(() =>
      revalidate(
        order,
        strict,
        offer("10000", "9999"),
        offer("9998", "9999"),
        0n,
        now,
      ),
    ).toThrow(/minimum/);
  });
  it("preserves exact 6.70 USDT approval for an eligible V3 route despite small market ticks", async () => {
    const t = {
      ...order,
      spend: 6700000000000000000n,
      floor: 4600000000000000000n,
      gasCap: 100000000000000n,
    };
    const route: Path = {
      venue: "V3",
      path: [USDT, WBNB, CAKE],
      fees: [100, 500],
    };
    const tx = approve(user, route, t.spend);
    const first = {
      ...make("approve"),
      order: bindMarket(t).id,
      route,
      quote: "4613102038111819699",
      min: String(t.floor),
      gas: "58220",
      gasPrice: "50000000",
      to: tx.to,
      data: tx.data,
    };
    const next = { ...first, quote: "4613049206206163914", block: "123" };
    const bound = { ...ticket, binding: String(t.floor) };
    const calls: unknown[] = [];
    const request = async ({
      method,
      params,
    }: {
      method: string;
      params?: unknown[];
    }) => {
      if (method === "eth_accounts") return [user];
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_getTransactionCount") return 1;
      if (method === "eth_call") return "0x01";
      if (method === "eth_sendTransaction") {
        calls.push(params);
        return "0x" + "a".repeat(64);
      }
      throw Error(method);
    };
    await sendBuy(
      { request },
      t,
      bound,
      0n,
      first,
      async () => next,
      vi.fn(),
      vi.fn(),
    );
    expect(calls).toEqual([
      [
        expect.objectContaining({
          to: USDT,
          data: tx.data,
          value: "0x0",
          nonce: "0x1",
          chainId: "0x38",
        }),
      ],
    ]);
    for (const changed of [
      { route: { ...route, fees: [100, 2500] } },
      { data: approve(user, route, maxUint256).data },
      { nonce: 2 },
      { gasPrice: "50000001" },
      { action: "reset" as const, data: approve(user, route, 0n).data },
    ]) {
      await expect(
        sendBuy(
          { request },
          t,
          bound,
          0n,
          first,
          async () => ({ ...next, ...changed }),
          vi.fn(),
          vi.fn(),
        ),
      ).rejects.toThrow();
    }
    expect(calls).toHaveLength(1);
  });
  it("does not expand the review threshold above the user's slippage", () => {
    const t = { ...order, slip: 1n };
    const a = { ...make("approve"), order: bindMarket(t).id, min: "9999" };
    expect(() =>
      revalidate(t, ticket, a, { ...a, quote: "10002", min: "10001" }, 0n, now),
    ).toThrow(/estimated output/);
  });
  it.each([
    ["0x2", "0x2"],
    ["0x1", "0x2"],
    ["", ""],
    [null, null],
    [-1, -1],
  ])(
    "refuses mismatched or invalid wallet counts before prompting (%s, %s)",
    async (first, second) => {
      const counts = [first, second],
        rejected = vi.fn(),
        reserve = vi.fn(),
        send = vi.fn();
      const request = async ({ method }: { method: string }) => {
        if (method === "eth_accounts") return [user];
        if (method === "eth_chainId") return "0x38";
        if (method === "eth_getTransactionCount") return counts.shift();
        if (method === "eth_call") return "0x01";
        return send();
      };
      await expect(
        sendBuy(
          { request },
          order,
          ticket,
          0n,
          make("approve"),
          async () => make("approve"),
          reserve,
          rejected,
        ),
      ).rejects.toThrow(/Nonce/);
      expect(send).not.toHaveBeenCalled();
      expect(reserve).toHaveBeenCalledTimes(first === "0x1" ? 1 : 0);
      expect(rejected).toHaveBeenCalledTimes(first === "0x1" ? 1 : 0);
    },
  );
});

describe("NoirWallet transaction compatibility", () => {
  it.each(["approve", "swap"] as const)(
    "uses matching minimal %s simulation and send calls while Noir manages nonce and fees",
    async (action) => {
      const offer = make(action);
      const calls: Array<{ method: string; params?: unknown[] }> = [];
      const provider = {
        request: async (r: { method: string; params?: unknown[] }) => {
          calls.push(r);
          switch (r.method) {
            case "eth_accounts":
              return [user];
            case "eth_chainId":
              return "0x38";
            case "eth_getTransactionCount":
              return 1;
            case "eth_call":
              return "0x01";
            case "eth_sendTransaction":
              return "0x" + "d".repeat(64);
            default:
              throw new Error("Unexpected wallet method");
          }
        },
      };
      vi.stubGlobal("window", {
        noirwallet: {
          version: "2.3.0",
          isNoirWallet: true,
          ethereum: provider,
        },
      });
      try {
        await sendBuy(
          provider,
          order,
          ticket,
          0n,
          offer,
          async () => offer,
          vi.fn(),
          vi.fn(),
        );
        const tx = { from: user, to: offer.to, data: offer.data, value: "0x0" };
        expect(
          calls.filter((r) => r.method === "eth_getTransactionCount"),
        ).toHaveLength(2);
        expect(calls.find((r) => r.method === "eth_call")?.params).toEqual([
          tx,
          "latest",
        ]);
        expect(calls.filter((r) => r.method === "eth_sendTransaction")).toEqual(
          [{ method: "eth_sendTransaction", params: [tx] }],
        );
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
  it.each([
    {
      code: 4200,
      message:
        'Transaction field "nonce" is not supported. Noir Wallet prepares its own nonce and fees.',
      noir: true,
      clear: true,
    },
    {
      code: 4200,
      message: 'Transaction field "gasPrice" is not supported.',
      noir: true,
      clear: true,
    },
    { code: 4200, message: "Unsupported request", noir: true, clear: false },
    {
      code: 4200,
      message: 'Transaction field "nonce" is not supported.',
      noir: false,
      clear: false,
    },
    { code: 4001, message: "Canceled", noir: true, clear: true },
    { code: 4900, message: "Wallet disconnected", noir: true, clear: false },
  ])(
    "never retries and releases only a definite rejection %j",
    async ({ code, message, noir, clear }) => {
      const reject = vi.fn(),
        reserve = vi.fn();
      const submit = vi.fn().mockRejectedValue({ code, message });
      const provider = {
        request: async ({ method }: { method: string }) => {
          if (method === "eth_accounts") return [user];
          if (method === "eth_chainId") return "0x38";
          if (method === "eth_getTransactionCount") return 1;
          if (method === "eth_call") return "0x01";
          return submit();
        },
      };
      vi.stubGlobal("window", {
        noirwallet: {
          isNoirWallet: true,
          ethereum: noir ? provider : { ...provider },
        },
      });
      try {
        const shown = make("approve");
        await expect(
          sendBuy(
            provider,
            order,
            ticket,
            0n,
            shown,
            async () => shown,
            reserve,
            reject,
          ),
        ).rejects.toBeDefined();
        expect(submit).toHaveBeenCalledTimes(1);
        expect(reserve).toHaveBeenCalledTimes(1);
        expect(reject).toHaveBeenCalledTimes(clear ? 1 : 0);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
  it("requires an expired exact approval with unchanged chain state before releasing a legacy prompt", async () => {
    const spy = vi.spyOn(asset, "codeAt").mockResolvedValue(zeroHash);
    const expired = { ...make("approve"), deadline: String(now - 200n) };
    const timestamp = BigInt(Math.floor(Date.now() / 1000));
    const rpc = {
      getChainId: async () => 56,
      getBlock: async () => ({ number: 120n, timestamp }),
      getTransactionCount: async () => 1,
      readContract: async () => 0n,
    };
    try {
      const run = (patch: object = {}, offer = expired) =>
        checkUnusedApproval(
          { ...rpc, ...patch } as unknown as RPC,
          order,
          ticket,
          offer,
          0n,
        );
      await expect(run()).resolves.toEqual({ unused: true, nonce: 1 });
      await expect(run({}, make("approve"))).rejects.toThrow();
      await expect(run({}, make("swap"))).rejects.toThrow();
      await expect(
        run({}, { ...expired, data: approve(user, path, maxUint256).data }),
      ).rejects.toThrow();
      for (const edit of [
        { getChainId: async () => 1 },
        { getBlock: async () => ({ number: 110n, timestamp }) },
        {
          getBlock: async () => ({ number: 120n, timestamp: timestamp - 60n }),
        },
        ...["pending", "latest", undefined].map((tag) => ({
          getTransactionCount: async ({ blockTag }: { blockTag?: string }) =>
            blockTag === tag ? 2 : 1,
        })),
        ...["latest", undefined].map((tag) => ({
          readContract: async ({ blockTag }: { blockTag?: string }) =>
            blockTag === tag ? order.spend : 0n,
        })),
      ])
        await expect(run(edit)).rejects.toThrow();
      spy.mockRejectedValueOnce(new Error("Wrong token"));
      await expect(run()).rejects.toThrow("Wrong token");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("purchase RPC diagnostics", () => {
  it.each([
    "eth_accounts",
    "eth_chainId",
    "eth_getTransactionCount",
    "eth_call",
    "eth_sendTransaction",
  ])(
    "identifies %s without leaking request data or issuing a second wallet request",
    async (method) => {
      const seen: string[] = [];
      const provider = {
        request: async (r: { method: string }) => {
          seen.push(r.method);
          if (r.method === method)
            throw {
              data: {
                originalError: {
                  code: "-32000",
                  message:
                    "execution reverted 0x" +
                    "d".repeat(128) +
                    " secret payload",
                },
              },
            };
          if (r.method === "eth_accounts") return [user];
          if (r.method === "eth_chainId") return "0x38";
          if (r.method === "eth_getTransactionCount") return 1;
          if (r.method === "eth_call") return "0x01";
          throw Error("Unexpected wallet call");
        },
      };
      const reserve = vi.fn(),
        release = vi.fn(),
        shown = make("approve");
      const failure = await sendBuy(
        provider,
        order,
        ticket,
        0n,
        shown,
        async () => shown,
        reserve,
        release,
      ).catch((e: Error) => e);
      expect(failure).toBeInstanceOf(Error);
      const message = (failure as Error).message;
      expect(message).toContain(method);
      expect(message).toContain("-32000");
      expect(message).toContain("reverted");
      expect(message).not.toMatch(/0x|secret payload/);
      const send = method === "eth_sendTransaction";
      expect(message).toMatch(send ? /Submission unknown/ : /did not submit/);
      expect(seen.filter((m) => m === "eth_sendTransaction")).toHaveLength(
        send ? 1 : 0,
      );
      expect(reserve).toHaveBeenCalledTimes(send ? 1 : 0);
      expect(release).not.toHaveBeenCalled();
    },
  );
  it.each(["garbage", "0x00", null, "", "0xXYZ"])(
    "refuses malformed or unsuccessful approval simulation %s",
    async (result) => {
      const request = async ({ method }: { method: string }) => {
        if (method === "eth_accounts") return [user];
        if (method === "eth_chainId") return "0x38";
        if (method === "eth_getTransactionCount") return 1;
        if (method === "eth_call") return result;
        throw Error("Unexpected send");
      };
      const reserve = vi.fn();
      await expect(
        sendBuy(
          { request },
          order,
          ticket,
          0n,
          make("approve"),
          async () => make("approve"),
          reserve,
          vi.fn(),
        ),
      ).rejects.toThrow("eth_call");
      expect(reserve).not.toHaveBeenCalled();
    },
  );
});
