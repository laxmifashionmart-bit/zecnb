"use client";
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon, usd, type Item } from "./tokens";
import { api } from "./wallets";
import type { history } from "@/adapters/discovery";
type Bars = Awaited<ReturnType<typeof history>>;
export function Chart({ item }: { item: Item }) {
  const [period, P] = useState("hour");
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["history", 56, item.address, period],
    queryFn: ({ signal }) =>
      api<Bars>("history", { token: item.address, chain: 56, period }, signal),
    refetchInterval: 60000,
    staleTime: 55000,
    retry: 1,
    retryDelay: 2500,
  });
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!data || !el.current) return;
    let active = true,
      dispose: (() => void) | undefined;
    void import("lightweight-charts").then(
      ({ createChart, CandlestickSeries, HistogramSeries, LineSeries }) => {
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
        if (data.kind === "samples") {
          const line = chart.addSeries(LineSeries, {
            color: "#f6b834",
            lineWidth: 2,
            pointMarkersVisible: true,
            priceFormat: {
              type: "custom",
              minMove: 1e-18,
              base: 1e18,
              formatter: (x: number) => x.toPrecision(6),
            },
          });
          line.setData(
            data.bars.map((b) => ({
              time: b.time as import("lightweight-charts").UTCTimestamp,
              value: b.close,
            })),
          );
        } else {
          const series = chart.addSeries(CandlestickSeries, {
            upColor: "#54c69d",
            downColor: "#f27b82",
            wickUpColor: "#54c69d",
            wickDownColor: "#f27b82",
            borderVisible: false,
            priceFormat: {
              type: "custom",
              minMove: 1e-18,
              base: 1e18,
              formatter: (x: number) => x.toPrecision(6),
            },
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
        }
        chart.timeScale().fitContent();
        dispose = () => chart.remove();
      },
    );
    return () => {
      active = false;
      dispose?.();
    };
  }, [data, period]);
  const latest = data?.bars.at(-1);
  const stale =
    !!latest &&
    Date.now() / 1000 - latest.time >
      2 * ({ minute: 60, hour: 3600, day: 86400 }[period] ?? 60);
  return (
    <section className="stack box history">
      <div className="flex spread">
        <div className="row">
          <Icon item={item} />
          <h2>{item.symbol} / USD</h2>
        </div>
        <div className="flex">
          {["minute", "hour", "day"].map((k, i) => (
            <button
              key={k}
              aria-pressed={period === k}
              onClick={() => P(k)}
              className={"interval " + (period === k ? "active" : "")}
            >
              {["1m", "1h", "1d"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="split">
        <strong className="price">{usd(latest?.close)}</strong>
        {data && (
          <small>
            {data.kind === "samples"
              ? "USD samples · No volume"
              : "Volume · USD"}
          </small>
        )}
      </div>
      {isError && (
        <button
          className="link"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Retry chart
        </button>
      )}
      <div className="plot" ref={el} aria-busy={isFetching}>
        {!data && (
          <p className="loader">
            {isPending ? "Loading history…" : "History unavailable"}
          </p>
        )}
      </div>
      {data && latest && (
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
          · Indicative only{" "}
          {data?.kind === "samples" ? (
            <span>
              · Contract price samples at available timestamps. Pool candles
              unavailable.
            </span>
          ) : (
            data && (
              <code>
                {" "}
                · {data.side} · {data.pool}
              </code>
            )
          )}
        </small>
      )}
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
