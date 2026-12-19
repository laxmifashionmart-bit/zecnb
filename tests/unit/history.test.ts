import { it, expect, vi } from "vitest";
import {
  history,
  marketPool,
  priceHistory,
} from "../../src/adapters/discovery";
import { USDT, WBNB, CAKE, router } from "../../src/domain/registry";
it("prefers active pairs over unrelated inflated reserves", () => {
  const r = {
    address: CAKE,
    pool: router,
    source: "fixture",
    asOf: 1,
    symbol: "CAKE",
    name: "Cake",
  };
  const active = {
    ...r,
    pair: [CAKE, WBNB],
    volume24h: 200000,
    liquidity: 300000,
  };
  expect(
    marketPool(
      [
        { ...r, pair: [router, CAKE], volume24h: 25, liquidity: 100000000 },
        active,
      ],
      CAKE,
    ),
  ).toBe(active);
});
it("checks both contracts in target-first USD history and coalesces identical reads", async () => {
  const id = (a: string) => ({ data: { id: "bsc_" + a.toLowerCase() } });
  const response = (data: unknown) => new Response(JSON.stringify(data));
  const chart = (quote: string) =>
    response({
      meta: { base: { address: CAKE }, quote: { address: quote } },
      data: { attributes: { ohlcv_list: [[3600, 1, 2, 1, 2, 0]] } },
    });
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      response({
        data: [
          {
            attributes: { address: router },
            relationships: { base_token: id(USDT), quote_token: id(CAKE) },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(chart(USDT))
    .mockResolvedValueOnce(chart(WBNB));
  vi.stubGlobal("fetch", mock);
  try {
    const [a, b] = await Promise.all([
      history(CAKE, "minute"),
      history(CAKE, "minute"),
    ]);
    expect(a).toEqual(b);
    if (a.kind !== "candles") throw Error("Missing candles");
    expect(a.side).toBe("quote");
    expect(a.bars[0].close).toBe(2);
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock.mock.calls[1][0]).toContain("token=quote");
    await expect(history(CAKE, "hour")).rejects.toThrow("Wrong quote currency");
  } finally {
    vi.unstubAllGlobals();
  }
});
it("uses dated BSC price samples on rate limits without inventing candles or volume", async () => {
  const now = Math.floor(Date.now() / 1000);
  const key = "bsc:" + WBNB.toLowerCase();
  const obj = {
    coins: {
      [key]: {
        confidence: 0.99,
        prices: [
          { timestamp: now - 400, price: 123 },
          { timestamp: now - 70, price: 124 },
        ],
      },
    },
  };
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response("", { status: 429 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(obj)));
  vi.stubGlobal("fetch", mock);
  try {
    const a = await history(WBNB, "minute");
    expect(a.kind).toBe("samples");
    expect(a.gaps).toBe(1);
    expect(a.bars[0]).toEqual({ time: now - 400, close: 123 });
    expect(mock.mock.calls[1][0]).toContain(key + "?span=100&period=1m");
    expect(() => priceHistory(obj, CAKE, "minute")).toThrow();
    expect(() =>
      priceHistory(obj, WBNB, "minute", (now - 200) * 1000),
    ).toThrow();
    obj.coins[key].confidence = 0.1;
    expect(() => priceHistory(obj, WBNB, "minute")).toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});
