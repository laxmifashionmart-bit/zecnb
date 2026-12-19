import { it, expect, vi } from "vitest";
import { history, marketPool } from "../../src/adapters/discovery";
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
    expect(a.side).toBe("quote");
    expect(a.bars[0].close).toBe(2);
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock.mock.calls[1][0]).toContain("token=quote");
    await expect(history(CAKE, "hour")).rejects.toThrow("Wrong quote currency");
  } finally {
    vi.unstubAllGlobals();
  }
});
