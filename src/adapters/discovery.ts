import { type Address } from "viem";
import { z } from "zod";
import { contract, label } from "../domain/market";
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
const pools = (a: Address, signal?: AbortSignal) =>
  feed(
    "/networks/bsc/tokens/" + a.toLowerCase() + "/pools?" + include,
    signal,
  ).then(geckoRows);
export async function info(address: Address, signal?: AbortSignal) {
  const results = await Promise.allSettled([
    pools(address, signal),
    dex("token-pairs/v1/bsc/" + address, signal),
  ]);
  const rows = results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((a) => a.address === address);
  return unique(rows)[0] ?? null;
}
export async function history(
  address: Address,
  period: "hour" | "minute" | "day",
  signal?: AbortSignal,
) {
  const row = unique(await pools(address, signal)).find(
    (r) => r.address === address,
  );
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
    signal,
  );
  return {
    ...normalize(data, period, row.pair),
    pool: row.pool,
    side,
    address,
  };
}
