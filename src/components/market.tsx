"use client";
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAddress } from "viem";
import { Star, Search } from "lucide-react";
import type { markets, candles } from "@/adapters/markets";
import { assets } from "@/domain/registry";
import { Coin } from "./frame";
import { api } from "./wallets";
type Data = Awaited<ReturnType<typeof markets>>;
type Bars = Awaited<ReturnType<typeof candles>>;
export function useMarkets() {
  return useQuery({
    queryKey: ["markets"],
    queryFn: () => api<Data>("markets"),
    refetchInterval: 60000,
  });
}
const usd = (n: number) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  });
const compact = (n: number) =>
  "$" +
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
export function MarketList({ mini = false }: { mini?: boolean }) {
  const { data, isPending } = useMarkets();
  const [search, S] = useState(""),
    [fav, F] = useState<string[]>([]),
    [only, O] = useState(false);
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem("zecnb:favorites") || "[]");
      if (Array.isArray(list))
        F(list.filter((a) => assets.some((b) => b.address === a)));
    } catch {}
  }, []);
  const rows = (
    data?.rows ?? assets.map((a) => ({ ...a, market: null }))
  ).filter(
    (a) =>
      (!only || fav.includes(a.address)) &&
      (search.startsWith("0x")
        ? isAddress(search) && search.toLowerCase() === a.address.toLowerCase()
        : (a.name + " " + a.symbol)
            .toLowerCase()
            .includes(search.toLowerCase())),
  );
  function toggle(a: string) {
    const list = fav.includes(a) ? fav.filter((v) => v !== a) : [...fav, a];
    F(list);
    try {
      localStorage.setItem("zecnb:favorites", JSON.stringify(list));
    } catch {}
  }
  return (
    <section className={"stack box markets " + (mini ? "mini" : "")}>
      {mini ? (
        <h3>Watchlist</h3>
      ) : (
        <div className="flex">
          <Search size={18} />
          <input
            type="search"
            placeholder="Name, symbol or BSC contract"
            aria-label="Search markets"
            value={search}
            onChange={(e) => S(e.target.value.trim())}
          />
          <button
            className={"btn small " + (only ? "" : "secondary")}
            onClick={() => O(!only)}
          >
            Favorites
          </button>
        </div>
      )}
      {rows.map(({ symbol, address, market: m, name }) => (
        <article className="market" key={symbol}>
          <div className="row">
            <button
              className={"star " + (fav.includes(address) ? "active" : "")}
              onClick={() => toggle(address)}
              aria-pressed={fav.includes(address)}
              aria-label={"Favorite " + symbol}
            >
              <Star
                size={17}
                fill={fav.includes(address) ? "currentColor" : "none"}
              />
            </button>
            <Coin name={symbol} />
            <b>{symbol}</b>
          </div>
          {!mini && (
            <div>
              <b>{name}</b>
              <small>
                <code>{address}</code>
              </small>
            </div>
          )}
          <div>
            {!mini && <small>Price</small>}
            <strong>{m ? usd(m.usd) : "—"}</strong>
          </div>
          {!mini && (
            <>
              <div>
                <small>24h change</small>
                <strong>{m?.change != null ? m.change + "%" : "—"}</strong>
              </div>
              <div>
                <small>Pool liquidity</small>
                <strong>{m ? compact(m.liquidity) : "—"}</strong>
              </div>
              <div>
                <small>24h volume</small>
                <strong>{m ? compact(m.volume) : "—"}</strong>
              </div>
              {symbol === "CAKE" ? (
                <a className="link" href="/trade">
                  Trade →
                </a>
              ) : (
                <span className="sub">View only</span>
              )}
            </>
          )}
        </article>
      ))}
      {!rows.length && <p>No matching verified markets.</p>}
      <small>
        {isPending
          ? "Checking feed…"
          : data?.rows.some((x) => x.market)
            ? data.source + " · " + new Date(data.asOf).toLocaleTimeString()
            : "Market feed unavailable"}
      </small>
      {mini ? (
        <a className="link" href="/markets">
          All markets →
        </a>
      ) : (
        <p className="note">
          BSC · PancakeSwap V2 pools against USDT. USDT statistics use the CAKE
          pool. Only CAKE has a purchase planner. No custom token execution.
        </p>
      )}
    </section>
  );
}
export function Chart({ ceiling }: { ceiling?: number }) {
  const [period, P] = useState("hour");
  const { data, isPending, isError } = useQuery({
    queryKey: ["history", period],
    queryFn: () => api<Bars>("candles?period=" + period),
    refetchInterval: 60000,
  });
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!data || !el.current) return;
    let active = true,
      dispose: (() => void) | undefined;
    void import("lightweight-charts").then(
      ({ createChart, CandlestickSeries, HistogramSeries, LineStyle }) => {
        if (!el.current || !active) return;
        const chart = createChart(el.current, {
          autoSize: true,
          layout: {
            background: { color: "#111317" },
            textColor: "#adb4c0",
            fontFamily: "DM Mono",
            fontSize: 11,
            attributionLogo: true,
          },
          grid: {
            horzLines: { color: "#21242a" },
            vertLines: { color: "#1b1e23" },
          },
          rightPriceScale: {
            borderVisible: false,
            scaleMargins: { top: 0.1, bottom: 0.26 },
          },
          timeScale: { timeVisible: period !== "day", borderVisible: false },
        });
        const series = chart.addSeries(CandlestickSeries, {
          upColor: "#54c69d",
          downColor: "#f27b82",
          wickUpColor: "#54c69d",
          wickDownColor: "#f27b82",
          borderVisible: false,
          priceFormat: { type: "price", precision: 4, minMove: 0.0001 },
        });
        const vol = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
          priceLineVisible: false,
          lastValueVisible: false,
        });
        vol
          .priceScale()
          .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
        const bars = data.bars.map((b) => ({
          ...b,
          time: b.time as import("lightweight-charts").UTCTimestamp,
        }));
        series.setData(bars);
        vol.setData(
          bars.map((b) => ({
            time: b.time,
            value: b.volume,
            color: b.open < b.close ? "#20453d" : "#512e35",
          })),
        );
        if (ceiling && Number.isFinite(ceiling))
          series.createPriceLine({
            price: ceiling,
            title: "Max USDT",
            color: "#ffca32",
            lineStyle: LineStyle.Dashed,
          });
        chart.timeScale().fitContent();
        dispose = () => chart.remove();
      },
    );
    return () => {
      active = false;
      dispose?.();
    };
  }, [data, period, ceiling]);
  const latest = data?.bars.at(-1);
  const stale =
    !!latest &&
    Date.now() / 1000 - latest.time >
      2 * ({ minute: 60, hour: 3600, day: 86400 }[period] ?? 60);
  return (
    <section className="stack box history">
      <div className="flex spread">
        <div className="row">
          <Coin name="CAKE" />
          <h2>CAKE / USDT</h2>
        </div>
        <div className="flex">
          {["minute", "hour", "day"].map((k, i) => (
            <button
              key={k}
              onClick={() => P(k)}
              className={"interval " + (period === k ? "active" : "")}
            >
              {["1m", "1h", "1d"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="split">
        <strong className="price">
          {latest?.close.toFixed(5) ?? "—"} <small>USDT / CAKE</small>
        </strong>
        <small>Volume · USD</small>
      </div>
      <div className="plot" ref={el}>
        {!data && (
          <p className="loader">
            {isPending ? "Loading history…" : "History unavailable"}
          </p>
        )}
      </div>
      <small>
        {data && latest
          ? data.source +
            " · " +
            new Date(latest.time * 1000).toUTCString() +
            " · " +
            data.gaps +
            " gaps" +
            (isError || stale ? " · stale" : "")
          : ""}{" "}
        · Indicative only
      </small>
      <small>
        Charts by{" "}
        <a
          className="link"
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noreferrer"
        >
          TradingView Lightweight Charts™
        </a>
      </small>
    </section>
  );
}
