"use client";
import { MarketDemo } from "@/components/market-demo";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  CheckCircle2,
  Circle,
  CircleDot,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { Coin } from "@/components/frame";
import { Receipt } from "@/components/receipt";
import {
  example,
  replay,
  scenarios,
  type RecordData,
  type Scenario,
  type Action,
} from "@/replay/model";
import { load, save } from "@/storage/replay";
import { fmt, parse } from "@/domain/amount";
import { router } from "@/domain/registry";
const labels: Record<string, [string, string]> = {
  preview: [
    "Set your terms",
    "Spend 67 USDT for at least the amount below. The minimum applies to the CAKE purchase only.",
  ],
  fundingReview: [
    "Review funding",
    "Simulate converting 0.095 ZEC into USDT. Your 0.10 ZEC deposit ceiling excludes the 0.00001 ZEC fee. Total debit 0.09501 ZEC.",
  ],
  uncertain: [
    "Wallet timed out",
    "Check the original operation before trying again. No automatic resend.",
  ],
  pending: [
    "Tracking ZEC",
    "Waiting for a matching provider report. The purchase cannot start yet.",
  ],
  verifying: [
    "Verifying arrival",
    "Checking the USDT contract, recipient and finalized transfer.",
  ],
  short: [
    "Partial delivery",
    "The transfer falls short of 67 USDT. Existing funds cannot cover the difference. Keep monitoring with the provider.",
  ],
  funded: [
    "Minimum met",
    "Your USDT arrived. Review a fresh price before purchasing.",
  ],
  approving: [
    "Approval pending",
    "Waiting for confirmation before checking the price again.",
  ],
  purchaseReview: [
    "Review purchase",
    "Spend exactly 67 USDT on PancakeSwap V2. The on-chain minimum and deadline protect this purchase.",
  ],
  submitted: [
    "Purchase pending",
    "Checking the receipt, token transfers and finality.",
  ],
  settled: ["Purchase complete", "The purchase cleared your original minimum."],
  skipped: [
    "Swap skipped",
    "The market moved below your minimum. We skipped the purchase.",
  ],
  held: [
    "USDT kept",
    "The funding conversion still stands. A return to ZEC would be a separate trade.",
  ],
  expired: [
    "Purchase expired",
    "Funding finished after the purchase deadline. No purchase was requested.",
  ],
};
export default function Demo() {
  const [markets, show] = useState(false);
  useEffect(() => {
    show(location.hash === "#markets");
  }, []);
  if (markets)
    return (
      <MarketDemo
        close={() => {
          history.replaceState(null, "", "/demo");
          show(false);
        }}
      />
    );
  return (
    <Classic
      open={() => {
        history.replaceState(null, "", "/demo#markets");
        show(true);
      }}
    />
  );
}
function Classic({ open }: { open: () => void }) {
  const [r, set] = useState<RecordData>(),
    [play, P] = useState(true),
    [err, E] = useState(""),
    [floor, F] = useState("47"),
    [receipt, R] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    const v = load() ?? example("Limit met");
    set(v);
    F(v.minimum);
    if (v.events.length) P(false);
  }, []);
  useEffect(() => {
    const id = r?.id;
    if (!id) return;
    const update = () => {
      const next = load(id);
      if (next) {
        set((old) => (old?.id === id ? next : old));
        F(next.minimum);
      }
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [r?.id]);
  const replace = useCallback(async (next: RecordData, prior?: number) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const commit = () => {
        const persisted = save(next, prior);
        set(next);
        E(
          persisted
            ? ""
            : "Storage unavailable. This replay lasts until refresh.",
        );
        R(false);
      };
      if (navigator.locks)
        await navigator.locks.request("replay-" + next.id, commit);
      else commit();
    } catch (e) {
      E(e instanceof Error ? e.message : "Reload to continue");
    } finally {
      busy.current = false;
    }
  }, []);
  const act = useCallback(
    (a: Action) => {
      if (!r) return;
      if (a === "start") {
        try {
          if (parse(floor) > parse("47.113")) throw Error();
        } catch {
          return E(
            "Enter a positive minimum up to the initial 47.113 CAKE estimate.",
          );
        }
      }
      const next = {
        ...r,
        minimum: a === "start" ? floor : r.minimum,
        events: [...r.events, a],
      };
      void replace(
        next,
        r.events.length || load(r.id) ? r.events.length : undefined,
      );
    },
    [r, replace, floor],
  );
  const s = r && replay(r),
    p = s?.phase;
  const pending =
    p === "approving" ||
    p === "verifying" ||
    p === "submitted" ||
    p === "pending";
  useEffect(() => {
    if (play && pending && r?.scenario !== "Unknown status") {
      const id = setTimeout(() => act("advance"), 1900);
      return () => clearTimeout(id);
    }
  }, [play, pending, r, act]);
  if (!r || !s || !p)
    return <main className="page wrap">Loading local replay…</main>;
  const start = (scenario: Scenario, link = false) => {
    const n = example(
      scenario,
      link ? r.minimum : "47",
      link ? r.id : undefined,
    );
    F(n.minimum);
    void replace(n);
  };
  const [title, detail] = labels[p];
  const done = ["skipped", "settled", "held", "short", "expired"].includes(p);
  const index = [
    "preview",
    "fundingReview",
    "pending",
    "verifying",
    "funded",
    "approving",
    "purchaseReview",
    "submitted",
    "settled",
  ].indexOf(p);
  const status = p === "uncertain" ? 2 : p === "short" ? 3 : done ? 8 : index;
  const skip = p === "skipped" || p === "held" || p === "expired";
  return (
    <main className="wrap page" style={{ maxWidth: 1050 }}>
      <div className="title row spread">
        <h1>Trade replay</h1>
        <button className="link" onClick={open}>
          More token scenarios →
        </button>
        <div className="flex">
          <select
            aria-label="Scenario"
            value={r.scenario}
            onChange={(e) => start(e.target.value as Scenario)}
          >
            {scenarios.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button
            className="icon"
            aria-label="Restart"
            title="Restart"
            onClick={() => start(r.scenario)}
          >
            <RotateCcw size={18} />
          </button>
          <button
            className="icon"
            aria-label={play ? "Pause" : "Play"}
            title={play ? "Pause" : "Play"}
            onClick={() => P(!play)}
          >
            {play ? <Pause size={18} /> : <Play size={18} />}
          </button>
        </div>
      </div>
      <div className="cols">
        <div className="stack">
          <section className="box stack">
            <div className="row">
              <Coin name="CAKE" />
              <h2>CAKE / USDT</h2>
              <span className="badge">BSC · 56</span>
            </div>
            <div className="split">
              <span>Fixed spend</span>
              <strong>67.00 USDT</strong>
            </div>
            <div className="values">
              <div>
                <small>Your minimum</small>
                {p === "preview" ? (
                  <label className="field">
                    <input
                      aria-label="Your minimum in CAKE"
                      inputMode="decimal"
                      value={floor}
                      onChange={(e) => F(e.target.value)}
                    />
                    CAKE
                  </label>
                ) : (
                  <strong>
                    <em>{fmt(s.terms.floor, 18, 18)} CAKE</em>
                  </strong>
                )}
              </div>
              <div>
                <small>Current estimate</small>
                <strong>{fmt(s.q)} CAKE</strong>
              </div>
            </div>
            <div role="status" className="summary stack">
              <h2 className={skip ? "warn" : p === "settled" ? "good" : ""}>
                {title}
              </h2>
              <p>
                {r.scenario === "Unknown status" && p === "pending"
                  ? "Provider status unknown. Do not send again. Check with the provider."
                  : detail}
              </p>
              {s.delivered > 0n && (
                <div className="split">
                  <span>Wallet balance</span>
                  <strong>{fmt(s.balance)} USDT</strong>
                </div>
              )}
              {s.delivered > s.terms.spend && (
                <p>15.00 USDT surplus stays in the wallet.</p>
              )}
              {done && (
                <div className="split">
                  <span>Purchase requests</span>
                  <strong>{s.requests}</strong>
                </div>
              )}
              {s.received > 0n && (
                <strong className="good">+{fmt(s.received)} CAKE</strong>
              )}
              {p === "fundingReview" && (
                <p className="note">
                  Demo provider · shielded balance → transparent deposit Demo A.
                  Refund to Demo Z. Destination Demo B on BSC. Fund by +15 min.
                  Purchase by +30 min.
                </p>
              )}
              {p === "funded" && !s.allowance && (
                <p className="note">
                  Approve exactly 67 USDT to the V2 router. Gas 0.00001 BNB.
                  Approval is separate from the purchase.
                </p>
              )}
              {["funded", "purchaseReview"].includes(p) && (
                <p className="note">
                  USDT → CAKE · to Demo B<br />
                  Router <code>{router}</code>
                </p>
              )}
              {p === "purchaseReview" && (
                <p className="note">
                  Enforced minimum {fmt(s.min, 18, 18)} CAKE · 50 bps · valid 90
                  seconds · gas 0.000035 BNB · simulation passed
                </p>
              )}
            </div>
            {err && (
              <p className="warn" role="alert">
                {err}
              </p>
            )}
            <div className="controls">
              {p === "preview" && (
                <button className="btn" onClick={() => act("start")}>
                  Review funding
                </button>
              )}
              {["fundingReview", "funded", "purchaseReview"].includes(p) && (
                <button className="btn" onClick={() => act("confirm")}>
                  {p === "fundingReview"
                    ? "Simulate funding"
                    : p === "purchaseReview"
                      ? "Simulate purchase"
                      : s.allowance
                        ? "Review purchase"
                        : "Approve 67 USDT"}
                </button>
              )}
              {["fundingReview", "purchaseReview"].includes(p) && (
                <button className="btn secondary" onClick={() => act("cancel")}>
                  Cancel
                </button>
              )}
              {(pending || p === "uncertain") && (
                <button className="btn" onClick={() => act("advance")}>
                  {p === "uncertain" || r.scenario === "Unknown status"
                    ? "Check again"
                    : "Next step"}
                </button>
              )}
              {p === "skipped" && (
                <button
                  className="btn secondary"
                  onClick={() => act("refresh")}
                >
                  Check again
                </button>
              )}
              {["funded", "skipped", "expired"].includes(p) && (
                <button className="btn secondary" onClick={() => act("hold")}>
                  Keep USDT
                </button>
              )}
              {done && (
                <button
                  className="btn"
                  onClick={() => {
                    R(!receipt);
                    if (!receipt)
                      setTimeout(
                        () =>
                          document
                            .getElementById("receipt")
                            ?.scrollIntoView({ block: "start" }),
                        50,
                      );
                  }}
                >
                  {receipt ? "Hide receipt" : "View receipt"}
                </button>
              )}
            </div>
            {s.allowance > 0n && ["held", "funded", "skipped"].includes(p) && (
              <details open>
                <summary>Review remaining allowance</summary>
                <p>67 USDT · V2 router. Revoking costs 0.00001 BNB.</p>
                <button className="link" onClick={() => act("revoke")}>
                  Revoke allowance
                </button>
              </details>
            )}
            {skip && (
              <button className="link" onClick={() => start(r.scenario, true)}>
                Change minimum in a new linked replay
              </button>
            )}
            {done && (
              <button
                className="link"
                onClick={() =>
                  start(
                    r.scenario === "Limit met" ? "Market drops" : "Limit met",
                  )
                }
              >
                Try {r.scenario === "Limit met" ? "market drop" : "limit met"}
              </button>
            )}
          </section>
          {receipt && <Receipt r={r} />}
        </div>
        <aside className="box stack">
          <div className="split">
            <h2>Order progress</h2>
            <strong>+{s.elapsed}s</strong>
          </div>
          <ol className="steps">
            {[
              "Set a minimum",
              "Review ZEC funding",
              "Track conversion",
              "Verify USDT arrival",
              "Check minimum",
              "Approve USDT",
              "Review purchase",
              "Check receipt",
              "Receive CAKE",
            ].map((name, i) => {
              if ((skip && i > 4) || (p === "short" && i > 3)) return null;
              const Icon =
                i < status || p === "settled"
                  ? CheckCircle2
                  : i === status
                    ? CircleDot
                    : Circle;
              return (
                <li
                  key={name}
                  className={
                    i < status || p === "settled"
                      ? "done"
                      : i === status
                        ? "current"
                        : ""
                  }
                >
                  <Icon size={18} />
                  {name}
                </li>
              );
            })}
          </ol>
          <p className="note">
            Virtual clock · 0.002 BNB gas cap. Simulated orders stay in this
            browser.
          </p>
          <a className="link" href="/orders">
            Local orders →
          </a>
        </aside>
      </div>
    </main>
  );
}
