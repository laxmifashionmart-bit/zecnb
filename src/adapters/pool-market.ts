import { getAddress, isHash, zeroAddress } from "viem";
import { ensure } from "../domain/amount";
import { z } from "zod";
const positive = z.coerce.number().finite().positive();
async function request(url: string) {
  const r = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  ensure(r.ok);
  return r.json();
}
type Reading = { time: number; price: number; venue: string };
export function combine(readings: Reading[], now = Date.now()) {
  const good = readings
    .filter(
      (x) =>
        Number.isSafeInteger(x.time) &&
        now - x.time < 90000 &&
        x.time <= now + 3000 &&
        x.price >= 0.01 &&
        x.price <= 1e6,
    )
    .sort((a, b) => a.price - b.price);
  ensure(
    good.length >= 2 && new Set(good.map((x) => x.venue)).size === good.length,
    "Need independent fresh prices",
  );
  ensure(good.at(-1)!.price <= good[0].price * 1.02, "Prices disagree");
  return {
    time: Math.min(...good.map((x) => x.time)),
    price: Math.floor(
      (good.length === 3
        ? good[1].price
        : (good[0].price + good[1].price) / 2) * 1e8,
    ),
    venues: good.map((x) => x.venue),
  };
}
export async function marketQuote() {
  const coin = async (pair: string) =>
    z
      .object({ price: positive, time: z.string() })
      .parse(
        await request(
          "https://api.exchange.coinbase.com/products/" + pair + "/ticker",
        ),
      );
  const kraken = async (pair: string, key: string) => {
    const x = await request(
      "https://api.kraken.com/0/public/Trades?pair=" + pair + "&count=1",
    );
    const a = x.result[key][0];
    return {
      price: positive.parse(a[0]),
      time: Math.floor(positive.parse(a[2]) * 1000),
    };
  };
  const settled = await Promise.allSettled([
    Promise.all([coin("ZEC-USD"), coin("USDT-USD")]).then(([a, b]) => ({
      venue: "Coinbase",
      time: Math.min(Date.parse(a.time), Date.parse(b.time)),
      price: a.price / b.price,
    })),
    Promise.all([
      kraken("ZECUSD", "XZECZUSD"),
      kraken("USDTUSD", "USDTZUSD"),
    ]).then(([a, b]) => ({
      venue: "Kraken",
      time: Math.min(a.time, b.time),
      price: a.price / b.price,
    })),
    request("https://api.binance.com/api/v3/ticker/24hr?symbol=ZECUSDT").then(
      (x) => {
        const a = z
          .object({
            symbol: z.literal("ZECUSDT"),
            lastPrice: positive,
            closeTime: z.number(),
          })
          .parse(x);
        return { venue: "Binance", time: a.closeTime, price: a.lastPrice };
      },
    ),
  ]);
  return combine(
    settled.flatMap((x) => (x.status === "fulfilled" ? [x.value] : [])),
  );
}
export function deployment() {
  const address = process.env.ZECNB_POOL_ADDRESS,
    hash = process.env.ZECNB_POOL_CODE_HASH;
  if (!address || !hash || !isHash(hash) || getAddress(address) === zeroAddress)
    return null;
  return {
    address: getAddress(address),
    hash,
    enabled: process.env.ZECNB_ENABLE_POOL === "true",
  };
}
export async function poolInfo() {
  return {
    pool: deployment(),
    reference: await marketQuote().catch(() => null),
  };
}
export type PoolInfo = Awaited<ReturnType<typeof poolInfo>>;
