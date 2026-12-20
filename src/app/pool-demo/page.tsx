"use client";
import { useState, useRef, useEffect } from "react";
import {
  ArrowRight,
  Check,
  Download,
  RotateCcw,
  Landmark,
  Wallet,
} from "lucide-react";
import type { LoanLab, LabResult, Terms } from "@/domain/loan-lab";
import {
  example,
  labTerms,
  stages,
  simulationReceipt,
} from "@/domain/lab-terms";
import "../borrow/loan.css";
import "./lab.css";

const show = (s: string) => s.replace(/(\.\d{6})\d+$/, "$1");
function metric(name: string, value: string) {
  return (
    <div className="split">
      <span>{name}</span>
      <strong title={value}>{show(value)}</strong>
    </div>
  );
}
export default function Demo() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [terms, set] = useState<Terms>(example),
    [history, record] = useState<LabResult[]>([]),
    [busy, work] = useState(false),
    [error, fail] = useState("");
  const engine = useRef<LoanLab | undefined>(undefined),
    guard = useRef(false);
  const i = history.length,
    last = history.at(-1),
    done = i === stages.length;
  let issue = "";
  try {
    labTerms(terms);
  } catch (e) {
    issue = (e as Error).message;
  }
  const { supply, zec, loan, days } = terms;
  const limit = Math.min(Number(supply), Number(zec) * 240);
  const prompts = [
    "A lender supplies " +
      supply +
      " test USDT. The contract issues shares and takes only the approved amount.",
    "Model a " +
      zec +
      " ZEC deposit to the borrower’s vault. Two simulated operators confirm collateral. No Zcash transaction is broadcast.",
    "Borrow " +
      loan +
      " USDT from the lender’s stake. The ZEC stays locked as collateral.",
    "Move the contract clock forward " +
      days +
      " days to see interest accrue. The sample price stays fixed.",
    "Pay the full debt including accrued interest. The borrower starts with 1 extra test USDT to cover interest.",
    "The loan is paid. Request release and simulate two payout votes for " +
      zec +
      " ZEC.",
    "Redeem all lender shares for principal plus collected interest.",
    "Collateral released in the simulation. The lender has withdrawn " +
      show(last?.withdrawn ?? "0") +
      " test USDT. Debt and pool cash are zero.",
  ];
  function input(label: string, key: "supply" | "zec" | "loan", unit: string) {
    return (
      <label className="loanInput">
        {label}
        <span>
          <input
            aria-label={label}
            inputMode="decimal"
            maxLength={22}
            value={terms[key]}
            disabled={!ready || busy}
            onChange={(e) => set({ ...terms, [key]: e.target.value })}
          />
          {unit}
        </span>
      </label>
    );
  }
  async function next() {
    if (guard.current || done || issue || error) return;
    guard.current = true;
    work(true);
    try {
      if (!engine.current)
        engine.current = await (
          await import("@/domain/loan-lab")
        ).createLoanLab(terms);
      const x = await engine.current.advance(i);
      record([...history, x]);
    } catch {
      fail(
        "Contract step failed. Reset to start a fresh local pool. No funds moved.",
      );
    } finally {
      guard.current = false;
      work(false);
    }
  }
  function reset() {
    if (guard.current) return;
    engine.current = undefined;
    record([]);
    fail("");
    set(example);
  }
  function download() {
    const obj = simulationReceipt(terms, history);
    const el = document.createElement("a");
    el.href = URL.createObjectURL(
      new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
    );
    el.download = "zecnb-simulated-loan.json";
    el.click();
    setTimeout(() => URL.revokeObjectURL(el.href), 1000);
  }
  return (
    <main className="wrap page stack loan loanLab">
      <div className="flex spread">
        <span className="badge">Simulation · No funds move</span>
        <button className="link" onClick={reset} disabled={!ready || busy}>
          <RotateCcw size={15} /> Reset
        </button>
      </div>
      <div>
        <h1>Deposit ZEC. Borrow USDT.</h1>
        <p>
          Try both sides of a BNB Chain loan. This browser runs the pool
          contract with test USDT, simulated Zcash deposits and a fixed price of
          600 USDT per ZEC.
        </p>
      </div>
      <div className="loanCols">
        <section className="box stack labControls">
          <div className="flex spread">
            <span className="labRole">
              {done
                ? "Settled"
                : i === 0 || i === 6
                  ? "Lender"
                  : i === 3
                    ? "Pool clock"
                    : "Borrower"}
            </span>
            <small>{done ? "Complete" : "Step " + (i + 1) + " of 7"}</small>
          </div>
          <div className="labTrack">
            {stages.map((s, k) => (
              <i key={s} className={k < i ? "past" : k === i ? "at" : ""} />
            ))}
          </div>
          <h2>{done ? "Loan closed" : stages[i]}</h2>
          {!i && (
            <>
              {input("Lender stake", "supply", "USDT")}
              <div className="termPair">
                {input("ZEC deposit", "zec", "ZEC")}
                {input("USDT loan", "loan", "USDT")}
              </div>
              <div className="poolTabs">
                {[1, 7, 30, 90].map((d) => (
                  <button
                    key={d}
                    aria-pressed={d === days}
                    disabled={!ready || busy}
                    onClick={() => set({ ...terms, days: d })}
                  >
                    {d}d
                  </button>
                ))}
              </div>
              <p className="note">
                Borrow limit{" "}
                {Number.isFinite(limit) && limit >= 0 ? limit.toFixed(4) : "—"}{" "}
                USDT · 40% max starting LTV · 8% APR
              </p>
            </>
          )}
          <p aria-live="polite">{prompts[i]}</p>
          {(issue || error) && (
            <p role="alert" className="warn">
              {error || issue}
            </p>
          )}
          {done ? (
            <button className="btn" onClick={download}>
              <Download size={18} />
              Export simulation
            </button>
          ) : (
            <button
              className="btn"
              onClick={next}
              disabled={!ready || busy || !!issue || !!error}
            >
              {busy ? "Running contract…" : stages[i]}
              <ArrowRight size={18} />
            </button>
          )}
          {i > 0 && (
            <ol className="labLog">
              {history.map((h, k) => (
                <li key={h.step}>
                  <Check size={16} />
                  {h.step}
                  <small>
                    {
                      [
                        supply + " USDT",
                        zec + " ZEC",
                        "+" + loan + " USDT",
                        days + " days",
                        show(history[3]?.debt ?? "0") + " USDT",
                        zec + " ZEC",
                        show(h.withdrawn) + " USDT",
                      ][k]
                    }
                  </small>
                </li>
              ))}
            </ol>
          )}
        </section>
        <div className="stack labPositions">
          <section className="box stack">
            <div className="flex spread">
              <h2>
                <Wallet size={20} /> Borrower
              </h2>
              <span className="note">Day {last?.day ?? 0}</span>
            </div>
            <div className="labBalance">
              {show(last?.borrowerWallet ?? "1")} <small>test USDT</small>
            </div>
            {metric("Locked ZEC", last?.collateral ?? "0")}
            {metric("Debt in USDT", last?.debt ?? "0")}
            <p className="note">
              {i >= 3
                ? "Loan delivered · +" +
                  loan +
                  " USDT. Starting balance 1 USDT."
                : "Starts with 1 test USDT for interest. The loan is paid from pool cash."}
            </p>
          </section>
          <section className="box stack">
            <h2>
              <Landmark size={20} /> Lender &amp; pool
            </h2>
            {metric("Wallet USDT", last?.lenderWallet ?? "100")}
            {metric("Stake value", last?.stake ?? "0")}
            {metric("Available cash", last?.cash ?? "0")}
            {metric(
              i >= 5 ? "Interest collected" : "Interest accrued",
              last?.earnings ?? "0",
            )}
            <p className="note">
              All amounts in test USDT. Unpaid interest is at risk. At 65% LTV
              the position can be liquidated.
            </p>
          </section>
        </div>
      </div>
      <div className="flex spread">
        <a className="link" href="/borrow">
          Borrow calculator
        </a>
        {done && (
          <a className="link" href="/verify">
            Verify simulation
          </a>
        )}
        <a className="link" href="/stake">
          Staking calculator
        </a>
      </div>
    </main>
  );
}
