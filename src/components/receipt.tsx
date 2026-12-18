"use client";
import { Download } from "lucide-react";
import { replay, redact, marker, type RecordData } from "@/replay/model";
import { download } from "@/storage/replay";
import { fmt } from "@/domain/amount";
export function Receipt({ r }: { r: RecordData }) {
  const s = replay(r);
  return (
    <section id="receipt" className="box stack">
      <div className="split">
        <h2>Order receipt</h2>
        <em>{marker}</em>
      </div>
      <p>
        {r.scenario} · {s.phase} · {s.elapsed}s virtual time
      </p>
      {[
        ["Fixed spend", "67.00 USDT"],
        ["Your minimum", r.minimum + " CAKE"],
        ["Quote", fmt(s.q) + " CAKE"],
        ["Required output", fmt(s.min, 18, 18) + " CAKE"],
        ["Route", "USDT → CAKE · V2 simulation"],
        ["Slippage", "50 bps"],
        ["Wallet debit", fmt(s.debited, 8, 8) + " ZEC"],
        ["Network fee included", s.debited ? "0.00001 ZEC" : "—"],
        ["Delivery", fmt(s.delivered) + " USDT"],
        ["Spent", fmt(s.spent) + " USDT"],
        ["Received", fmt(s.received) + " CAKE"],
        ["Wallet balance", fmt(s.balance) + " USDT"],
        ["Gas spent", fmt(s.gas, 18, 8) + " BNB"],
        ["Remaining allowance", fmt(s.allowance) + " USDT"],
        ["Purchase requests", s.requests],
      ].map(([k, v]) => (
        <div className="split" key={k}>
          <span>{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
      <details>
        <summary>Local audit trail</summary>
        <p>
          Demo provider · source, delivery and purchase IDs are fictional.
          Finality is simulated. Funding deadline +15 min, purchase expiry +30
          min. The local digest cannot prove prior intent.
        </p>
        <code>{s.digest}</code>
        {s.log.map((l) => (
          <p key={l.op}>
            <strong>
              {l.op} · +{l.elapsed}s
            </strong>{" "}
            {l.phase}
          </p>
        ))}
      </details>
      {r.previous && (
        <a className="link" href={"/orders/" + r.previous}>
          Previous decision
        </a>
      )}
      <div className="controls">
        <button
          className="btn small secondary"
          onClick={() => download(redact(r), "zecnb-simulation")}
        >
          <Download size={16} />
          Export redacted receipt
        </button>
        <a className="link" href="/verify">
          Verify file
        </a>
      </div>
    </section>
  );
}
