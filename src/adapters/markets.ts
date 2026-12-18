import { type Address } from "viem";
import { z } from "zod";
import { CAKE, USDT, WBNB, assets } from "../domain/registry";
import { ensure } from "../domain/amount";
export const pools = [
  "0xa39af17ce4a8eb807e076805da1e2b8ea7d0755b",
  "0x16b9a82891338f9ba80e2d6970fdda79d1eb0dae",
];
const frames = { minute: 60, hour: 3600, day: 86400 };
export const frame = z.enum(["minute", "hour", "day"]);
const key = process.env.COINGECKO_API_KEY,
  plan = process.env.COINGECKO_PLAN;
const paid = !!key && (plan === "pro" || plan === "demo");
const base = paid
  ? "https://" +
    (plan === "pro" ? "pro-" : "") +
    "api.coingecko.com/api/v3/onchain"
  : "https://api.geckoterminal.com/api/v2";
export const source = paid ? "CoinGecko" : "GeckoTerminal";
export async function bounded(res: Response) {
  ensure(
    res.ok &&
      res.body &&
      Number(res.headers.get("content-length") || 0) < 2000000,
    "Market feed unavailable",
  );
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 2000000) {
      await reader.cancel();
      throw Error("Oversized response");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
async function get(path: string) {
  return feed("/networks/bsc/pools/" + path);
}
export async function feed(path: string, signal?: AbortSignal) {
  const res = await fetch(base + path, {
    headers: paid ? { ["x-cg-" + plan + "-api-key"]: key! } : {},
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(6500)])
      : AbortSignal.timeout(6500),
    redirect: "error",
    next: { revalidate: 60 },
  });
  ensure(res.ok, "Market feed unavailable");
  return bounded(res);
}
const num = z.coerce.number().finite();
const candle = z.tuple([
  z.number().int().positive(),
  ...([0, 1, 2, 3] as const).map(() => z.number().positive()),
  z.number().nonnegative(),
]);
export function normalize(
  data: unknown,
  period: keyof typeof frames,
  pair: Address[] = [CAKE, USDT],
) {
  const v = z
    .object({
      data: z.object({
        attributes: z.object({ ohlcv_list: z.array(candle).max(500) }),
      }),
      meta: z.object({
        base: z.object({ address: z.string() }),
        quote: z.object({ address: z.string() }),
      }),
    })
    .parse(data);
  ensure(
    v.meta.base.address.toLowerCase() === pair[0].toLowerCase() &&
      v.meta.quote.address.toLowerCase() === pair[1].toLowerCase(),
    "Wrong quote currency",
  );
  const rows = new Map<
    number,
    {
      time: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }
  >();
  for (const [time, open, high, low, close, volume] of v.data.attributes
    .ohlcv_list) {
    ensure(
      time <= Date.now() / 1000 &&
        high >= Math.max(open, close) &&
        low <= Math.min(open, close) &&
        low > 0,
    );
    rows.set(time, { time, open, high, low, close, volume });
  }
  const bars = [...rows.values()].sort((a, b) => a.time - b.time);
  ensure(bars.length);
  return {
    bars,
    gaps: bars.slice(1).filter((x, i) => x.time - bars[i].time > frames[period])
      .length,
    period,
    source,
    asOf: Date.now(),
  };
}
export async function candles(period: keyof typeof frames) {
  return normalize(
    await get(
      pools[0] + "/ohlcv/" + period + "?currency=token&token=base&limit=100",
    ),
    period,
  );
}
const price = z.string().transform((v) => num.parse(v));
export async function markets() {
  const results = await Promise.allSettled(
    pools.map(async (id, i) => {
      const { data } = await get(id);
      const a = data.attributes;
      ensure(a.address.toLowerCase() === id);
      const b = data.relationships.base_token.data.id,
        q = data.relationships.quote_token.data.id;
      const asset = i ? WBNB : CAKE;
      const forward =
        b === "bsc_" + asset.toLowerCase() && q === "bsc_" + USDT.toLowerCase();
      ensure(
        forward ||
          (q === "bsc_" + asset.toLowerCase() &&
            b === "bsc_" + USDT.toLowerCase()),
      );
      return {
        usd: price.parse(
          forward ? a.base_token_price_usd : a.quote_token_price_usd,
        ),
        other: price.parse(
          forward ? a.quote_token_price_usd : a.base_token_price_usd,
        ),
        liquidity: price.parse(a.reserve_in_usd),
        volume: price.parse(a.volume_usd.h24),
        change: forward ? price.parse(a.price_change_percentage.h24) : null,
      };
    }),
  );
  const rows = assets.map((asset, i) => {
    const r = results[i === 2 ? 0 : i];
    return {
      ...asset,
      market:
        r.status === "fulfilled"
          ? {
              ...r.value,
              ...(i === 2 ? { usd: r.value.other, change: null } : {}),
            }
          : null,
    };
  });
  return { rows, source, asOf: Date.now() };
}
