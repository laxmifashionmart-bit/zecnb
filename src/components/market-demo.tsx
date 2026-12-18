"use client";
import { useState, useEffect } from "react";
import { formatUnits } from "viem";
import { choices, scenario, type DemoInput } from "@/replay/markets";
import { json } from "@/domain/amount";
import { download } from "@/storage/replay";
const key = "zecnb:market-replay:2";
export function MarketDemo({ close }: { close: () => void }) {
  const [value, V] = useState<DemoInput>({ scenario: choices[0], step: 0 });
  useEffect(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "");
      scenario(data);
      V(data);
    } catch {}
  }, []);
  function update(v: DemoInput) {
    V(v);
    try {
      localStorage.setItem(key, json(v));
    } catch {}
  }
  const { details: d, complete, sell, out, format } = scenario(value);
  return (
    <main className="page wrap narrow stack">
      <div className="flex spread">
        <h1>Market replay</h1>
        <button className="link" onClick={close}>
          CAKE scenarios
        </button>
      </div>
      <label className="field">
        Simulation
        <select
          aria-label="Simulation"
          value={value.scenario}
          onChange={(e) =>
            update({
              scenario: e.target.value as DemoInput["scenario"],
              step: 0,
            })
          }
        >
          {choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <section className="box stack">
        <span className="badge">Synthetic amounts · no funds move</span>
        <h2>{d.phase}</h2>
        <code>{d.token}</code>
        <p>
          BSC · 56 · {d.decimals} decimals ·{" "}
          {d.path.length
            ? sell
              ? "IRIS → WBNB → USDT"
              : "USDT → WBNB → IRIS"
            : d.quote
              ? "Funding to USDT only"
              : "No validated pool"}
        </p>
        {!sell && !!d.quote && <p>0.04 ZEC + 0.00001 fee · 25 USDT delivery</p>}
        {Object.entries({
          "Fixed spend": sell ? "2.12 IRIS" : "25 USDT",
          "Your minimum": format(d.floor) + " " + out,
          Quote: d.quote ? format(d.quote) + " " + out : "Unavailable",
          "Required output": d.minimum ? format(d.minimum) + " " + out : "—",
          Received: format(d.received) + " " + out,
          "USDT remaining": formatUnits(d.usdt, 18),
          "BNB gas": formatUnits(d.gas, 18),
          "Funding requests": d.fundingRequests,
          "Swap requests": d.swapRequests,
        }).map(([k, v]) => (
          <div className="split" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
        {d.phase === "Purchase skipped" && (
          <p>
            The price moved during settlement. Keep the verified USDT. A new
            selection needs fresh consent.
          </p>
        )}
        {!d.quote && <p>Funding blocked before requesting ZEC.</p>}
        {!complete && (
          <button
            className="btn"
            onClick={() => update({ ...value, step: value.step + 1 })}
          >
            {d.phase === "Verify delivery"
              ? "Check arrival"
              : "Simulate " + d.phase.toLowerCase()}
          </button>
        )}
        <div className="flex">
          <button onClick={() => update({ ...value, step: 0 })}>Restart</button>
          <button
            className="link"
            onClick={() => download(JSON.parse(json(d)), "market-simulation")}
          >
            Export simulation
          </button>
        </div>
      </section>
    </main>
  );
}
