"use client";
import {
  ArrowRight,
  Play,
  ArrowDownRight,
  Minus,
  Plus,
  CheckCircle2,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  RefreshCw,
  MousePointer2,
  ChevronDown,
} from "lucide-react";
import { useState } from "react";
import { Coin } from "@/components/frame";
import { decision } from "@/domain/order";
function Preview() {
  const [floor, F] = useState(4700),
    [offer, Q] = useState(4742);
  const ok = !decision(
    BigInt(offer) * 10n ** 16n,
    BigInt(floor) * 10n ** 16n,
    50n,
  ).reason;
  const price = (x: number) => (x / 100).toFixed(2);
  const meter = (x: number) => (x - 4500) / 4 + "%";
  return (
    <section className="preview box" aria-label="Interactive trade example">
      <div className="row spread">
        <h2>Trade preview</h2>
        <span className="badge">
          <i />
          Simulation
        </span>
      </div>
      <div className="pair row spread">
        <div className="row">
          <Coin name="USDT" />
          67.00 USDT
        </div>
        <span className="flow">
          <ArrowRight size={18} />
        </span>
        <div className="row">
          <Coin name="CAKE" />
          CAKE
        </div>
      </div>
      <div className="row spread">
        <b>Your minimum</b>
        <div className="counter">
          <button
            aria-label="Decrease minimum"
            disabled={floor <= 4500}
            onClick={() => F(floor - 10)}
          >
            <Minus />
          </button>
          <strong>
            {price(floor)} <small>CAKE</small>
          </strong>
          <button
            aria-label="Increase minimum"
            disabled={floor >= 4900}
            onClick={() => F(floor + 10)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className="row spread estimate">
        <label htmlFor="estimate">Current estimate</label>
        <strong>
          {price(offer)} <small>CAKE</small>
        </strong>
      </div>
      <div className="slide">
        <div className="track">
          <span style={{ width: meter(offer) }} />
          <i style={{ left: meter(floor) }} />
        </div>
        <input
          id="estimate"
          aria-valuetext={price(offer) + " CAKE"}
          type="range"
          min="4500"
          max="4900"
          value={offer}
          onChange={(e) => Q(+e.target.value)}
        />
      </div>
      <div className="ticks row spread">
        <span>45.00</span>
        <span>49.00</span>
      </div>
      <div role="status" className={"decision " + (ok ? "good" : "warn")}>
        {ok ? <CheckCircle2 /> : <ShieldCheck />}
        <div>
          <b>{ok ? "Minimum met" : "Swap skipped"}</b>
          <p>
            {ok
              ? "Ready for your review."
              : "You keep 67.00 USDT in your wallet."}
          </p>
        </div>
        {ok && <ArrowDownRight className="hide" />}
      </div>
      <div className="hint row">
        <MousePointer2 size={14} /> Drag the slider to simulate a price change
      </div>
    </section>
  );
}
const steps = [
  [
    SlidersHorizontal,
    "Set your minimum",
    "Choose a BNB Chain token and the least you’ll accept.",
  ],
  [
    Wallet,
    "Fund with ZEC",
    "Review the conversion from ZEC to USDT in your BNB Chain wallet.",
  ],
  [
    RefreshCw,
    "Review the trade",
    "Confirm the protected purchase in your BSC wallet, or keep the USDT.",
  ],
] as const;
export default function Home() {
  return (
    <main>
      <div className="hero">
        <div className="waves" />
        <div className="wrap heroGrid">
          <section className="copy">
            <div className="chain row">
              <Coin name="ZEC" /> Zcash{" "}
              <span className="trail">
                <i />
              </span>
              <Coin name="BNB" /> BNB Chain
            </div>
            <h1>
              Fund with ZEC.
              <br />
              Trade on <em>BNB Chain.</em>
            </h1>
            <p>
              Set the minimum you’ll accept before you send. If the market moves
              too far, keep your USDT.
            </p>
            <div className="actions row">
              <a className="btn" href="/trade">
                Open terminal <ArrowRight />
              </a>
              <a className="btn secondary" href="/demo">
                <Play size={17} /> Try demo
              </a>
            </div>
            <a className="link" href="/fund">
              Fund with real ZEC on mainnet →
            </a>
            <div>
              <a className="link" href="/borrow">
                Explore borrowing against ZEC →
              </a>
            </div>
          </section>
          <Preview />
        </div>
      </div>
      <section className="wrap about" id="how">
        <h2>How it works</h2>
        <div className="three">
          {steps.map(([Icon, title, text], i) => (
            <article key={title}>
              <div className="row spread">
                <Icon />
                <span>0{i + 1}</span>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
        <div className="boundary row">
          <ShieldCheck />
          <p>
            Choose shielded or transparent ZEC. The deposit and BNB Chain
            transactions are public. Timing and amounts can link transfers.
          </p>
          <a href="/privacy">
            Privacy guide <ArrowRight size={16} />
          </a>
        </div>
        <h2>Common questions</h2>
        {[
          [
            "Is my exchange rate locked?",
            "No. Set a USDT minimum for the ZEC conversion. A separate on-chain minimum protects the token purchase.",
          ],
          [
            "What if the market moves?",
            "If the fresh estimate falls below your minimum, the purchase is skipped. Delivered USDT stays in your wallet. Returning to ZEC would require a new trade.",
          ],
          [
            "Do I need two wallet extensions?",
            "Noir can handle Zcash and BNB Chain when both providers are available. Approve each account separately. You can choose a different BSC wallet if needed.",
          ],
          [
            "Can I trade with real funds?",
            "You can convert ZEC from Noir to USDT in your own BNB Smart Chain wallet. Select a BEP-20 contract in Trade to buy with the verified delivery when market and safety checks pass. Keep BNB for gas. Testnet and the wallet-free demo are also available.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <ChevronDown />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </main>
  );
}
