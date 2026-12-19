import { type Address } from "viem";
import { z } from "zod";
import { USDT, WBNB } from "../domain/registry";
import { contract, label, stable } from "../domain/market";
import { ensure } from "../domain/amount";
import { bounded, feed, normalize, source } from "./markets";

export type Listing = {
  address: Address;
  name: string;
  symbol: string;
  source: string;
  asOf: number;
  pool?: Address;
  pair?: Address[];
  venue?: string;
  usd?: number;
  liquidity?: number;
  volume24h?: number;
};
const value = (x: unknown) =>
  Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : undefined;
const id = (s: string) => {
  ensure(s.startsWith("bsc_"));
  return contract(s.slice(4));
};
const relation = z.object({ data: z.object({ id: z.string() }) });
const token = z.object({ name: z.string(), symbol: z.string() });
const gecko = z.object({
  data: z.array(
    z.object({
      attributes: z.record(z.string(), z.unknown()),
      relationships: z.object({
        base_token: relation,
        quote_token: relation,
        dex: relation.optional(),
      }),
    }),
  ),
  included: z
    .array(z.object({ id: z.string(), attributes: z.unknown() }))
    .optional(),
});
export function geckoRows(data: unknown) {
  const v = gecko.parse(data),
    rows: Listing[] = [];
  for (const pool of v.data) {
    try {
      const r = pool.relationships,
        a = pool.attributes,
        pair = [id(r.base_token.data.id), id(r.quote_token.data.id)];
      for (const [i, address] of pair.entries()) {
        const meta = token.safeParse(
          v.included?.find(
            (t) => t.id.toLowerCase() === "bsc_" + address.toLowerCase(),
          )?.attributes,
        );
        rows.push({
          address,
          symbol: label(meta.data?.symbol, "Token").slice(0, 16),
          name: label(meta.data?.name, "Unnamed token"),
          pool: contract(String(a.address)),
          pair,
          venue: label(r.dex?.data.id),
          source,
          asOf: Date.now(),
          liquidity: value(a.reserve_in_usd),
          volume24h: value((a.volume_usd as { h24?: unknown } | null)?.h24),
          usd: value(i ? a.quote_token_price_usd : a.base_token_price_usd),
        });
      }
    } catch {}
  }
  return rows;
}
export function dexRows(data: unknown) {
  const rows: Listing[] = [];
  for (const item of z.array(z.unknown()).parse(data)) {
    const t = token.extend({ address: z.string() });
    const parsed = z
      .object({
        chainId: z.literal("bsc"),
        dexId: z.string(),
        baseToken: t,
        quoteToken: t,
        pairAddress: z.string(),
        priceUsd: z.unknown().optional(),
        liquidity: z.object({ usd: z.unknown() }).nullish(),
      })
      .safeParse(item);
    if (!parsed.success) continue;
    const a = parsed.data;
    try {
      const pair = [
        contract(a.baseToken.address),
        contract(a.quoteToken.address),
      ];
      for (const [i, b] of [a.baseToken, a.quoteToken].entries()) {
        rows.push({
          address: pair[i],
          symbol: label(b.symbol).slice(0, 16),
          name: label(b.name),
          pool: contract(a.pairAddress),
          pair,
          venue: label(a.dexId),
          usd: i ? undefined : value(a.priceUsd),
          liquidity: value(a.liquidity?.usd),
          source: "DEX Screener",
          asOf: Date.now(),
        });
      }
    } catch {}
  }
  return rows;
}
export function unique(rows: Listing[], query = "") {
  const map = new Map<Address, Listing>();
  for (const a of rows) {
    if (!(a.symbol + " " + a.name).toLowerCase().includes(query.toLowerCase()))
      continue;
    const old = map.get(a.address);
    if (!old || (a.liquidity ?? 0) > (old.liquidity ?? 0))
      map.set(a.address, a);
  }
  return [...map.values()];
}
async function dex(path: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(5500);
  const data = await bounded(
    await fetch("https://api.dexscreener.com/" + path, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: "error",
      next: { revalidate: 45 },
    }),
  );
  return dexRows(data.pairs ?? data);
}
const include = "include=base_token,quote_token";
export async function discover(
  query: string,
  mode: "trending" | "new",
  page: number,
  signal?: AbortSignal,
) {
  const q = encodeURIComponent(query);
  const path = query
    ? "/search/pools?network=bsc&query=" + q + "&"
    : "/networks/bsc/" + mode + "_pools?";
  const results = await Promise.allSettled([
    feed(path + include + "&page=" + page, signal).then(geckoRows),
    ...(q && page === 1 ? [dex("latest/dex/search?q=" + q, signal)] : []),
  ]);
  ensure(results.some((r) => r.status === "fulfilled"));
  return unique(
    results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
    query,
  );
}
// Only public market data is shared. A cancelled browser request must
// not abort the feed for another chart or the price widget.
function publicCache<T>(ttl: number) {
  const entries = new Map<string, { at: number; task: Promise<T> }>();
  return (key: string, load: () => Promise<T>) => {
    const hit = entries.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.task;
    const task = load().catch((error) => {
      if (entries.get(key)?.task === task) entries.delete(key);
      throw error;
    });
    if (entries.size >= 128) entries.delete(entries.keys().next().value!);
    entries.set(key, { at: Date.now(), task });
    return task;
  };
}
const poolCache = publicCache<Listing[]>(120000);
const pools = (a: Address) =>
  poolCache(a, () =>
    feed("/networks/bsc/tokens/" + a.toLowerCase() + "/pools?" + include).then(
      geckoRows,
    ),
  );
export function marketPool(rows: Listing[], address: Address) {
  // Avoid idle pairs whose reported reserve value is driven by an unrelated token.
  const rank = (r: Listing) =>
    Number(!!r.volume24h) +
    Number(
      !!r.volume24h &&
        r.pair?.some((a) => a !== address && [USDT, WBNB, stable].includes(a)),
    );
  return rows
    .filter((r) => r.address === address && r.pool && r.pair?.includes(address))
    .sort(
      (a, b) =>
        rank(b) - rank(a) ||
        (b.volume24h ?? 0) - (a.volume24h ?? 0) ||
        (b.liquidity ?? 0) - (a.liquidity ?? 0),
    )[0];
}
export async function info(address: Address, signal?: AbortSignal) {
  const results = await Promise.allSettled([
    pools(address),
    dex("token-pairs/v1/bsc/" + address, signal),
  ]);
  const rows = results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((a) => a.address === address);
  return marketPool(rows, address) ?? null;
}
const barsCache = publicCache<Awaited<ReturnType<typeof fetchHistory>>>(55000);
export async function history(
  address: Address,
  period: "hour" | "minute" | "day",
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  return barsCache(address + ":" + period, () => fetchHistory(address, period));
}
async function fetchHistory(
  address: Address,
  period: "hour" | "minute" | "day",
) {
  try {
    return await poolHistory(address, period);
  } catch (error) {
    // A provider outage may fall back to spot observations. Invalid
    // pair identity and malformed candles still fail verification.
    if (
      !(error instanceof Error) ||
      !(
        error.message === "Market feed unavailable" ||
        error.name === "TimeoutError" ||
        error.message === "fetch failed"
      )
    )
      throw error;
    const key = "bsc:" + address.toLowerCase();
    const interval = { minute: "1m", hour: "1h", day: "1d" }[period];
    const data = await bounded(
      await fetch(
        "https://coins.llama.fi/chart/" + key + "?span=100&period=" + interval,
        {
          redirect: "error",
          signal: AbortSignal.timeout(4500),
          next: { revalidate: 60 },
        },
      ),
    );
    return priceHistory(data, address, period);
  }
}

export function priceHistory(
  data: unknown,
  address: Address,
  period: "minute" | "hour" | "day",
  now = Date.now(),
) {
  const key = "bsc:" + address.toLowerCase();
  const records = z
    .object({ coins: z.record(z.string(), z.unknown()) })
    .parse(data);
  const { prices } = z
    .object({
      confidence: z.number().min(0.8).max(1),
      prices: z
        .array(
          z.object({
            timestamp: z.number().int().positive(),
            price: z.number().positive().finite(),
          }),
        )
        .max(200),
    })
    .parse(records.coins[key]);
  const step = { minute: 60, hour: 3600, day: 86400 }[period];
  const rows = new Map<number, number>();
  for (const { timestamp, price } of prices) {
    ensure(timestamp <= now / 1000);
    if (timestamp >= now / 1000 - 101 * step) rows.set(timestamp, price);
  }
  const bars = Array.from(rows, ([time, close]) => ({ time, close })).sort(
    (a, b) => a.time - b.time,
  );
  ensure(bars.length >= 2, "Insufficient history");
  return {
    source: "DefiLlama",
    kind: "samples" as const,
    period,
    address,
    bars,
    asOf: now,
    gaps: bars.slice(1).filter((bar, i) => bar.time - bars[i].time > step * 1.5)
      .length,
  };
}

async function poolHistory(
  address: Address,
  period: "minute" | "hour" | "day",
) {
  const row = marketPool(await pools(address), address);
  ensure(row?.pool && row.pair && row.pair.includes(address));
  const side = row.pair[0] === address ? "base" : "quote";
  const data = await feed(
    "/networks/bsc/pools/" +
      row.pool.toLowerCase() +
      "/ohlcv/" +
      period +
      "?currency=usd&token=" +
      side +
      "&limit=100",
  );
  return {
    // GeckoTerminal reports the requested token as meta.base even
    // when it is the quote asset in the underlying pool.
    ...normalize(
      data,
      period,
      side === "base" ? row.pair : [address, row.pair[0]],
    ),
    kind: "candles" as const,
    pool: row.pool,
    side,
    address,
  };
}
