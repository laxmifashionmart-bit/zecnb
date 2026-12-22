"use client";
import {
  ArrowRight,
  Fuel,
  ArrowRightLeft,
  BadgeCheck,
  Vault,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Plus,
  CheckCircle2,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import "./home.css";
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
              ? "The estimate clears your minimum."
              : "You keep 67.00 USDT in your wallet."}
          </p>
        </div>
        {ok && <ArrowDownRight className="hide" />}
      </div>
    </section>
  );
}
const flows = [
  {
    title: "Trade",
    icon: ArrowRightLeft,
    heading: "Buy tokens with ZEC",
    intro: "Choose a BEP-20 token and set the minimum amount you’ll accept.",
    text: "1Click converts ZEC to USDT. A separate PancakeSwap trade runs only if your minimum is met. Otherwise, the USDT stays in your wallet.",
    href: "/trade",
    link: "Open trading",
  },
  {
    title: "Borrow",
    icon: Vault,
    heading: "Keep your ZEC exposure",
    intro: "Invited borrowers deposit native ZEC with the vault custodian.",
    text: "The custodian verifies your deposit and releases USDT on BNB Chain. Repay the principal and fixed interest to receive your ZEC back, less the network fee.",
    href: "/custody?privacy=shielded",
    link: "Open the vault",
  },
  {
    title: "Earn",
    icon: Layers,
    heading: "Supply USDT to the vault",
    intro: "Invited lenders deposit USDT into a shared BNB Chain pool.",
    text: "Lenders share interest from repaid loans. Returns depend on utilization and repayment. Only unreserved funds are available to withdraw.",
    href: "/custody?privacy=shielded&mode=supply",
    link: "View supply",
  },
] as const;
export default function Home() {
  return (
    <main className="home">
      <div className="introStage">
        <div className="waves" />
        <div className="wrap front">
          <section className="headline">
            <div className="chain row">
              <Coin name="ZEC" /> Zcash{" "}
              <span className="trail">
                <i />
              </span>
              <Coin name="BNB" /> BNB Chain
            </div>
            <h1>
              Use ZEC on
              <br />
              <em>BNB Chain.</em>
            </h1>
            <p>
              Use shielded ZEC in NoirWallet to buy tokens with a price limit or
              borrow USDT against native ZEC.
            </p>
            <div className="actions row">
              <a className="btn" href="/trade">
                Trade with ZEC <ArrowRight />
              </a>
              <a className="btn secondary" href="/custody?privacy=shielded">
                <Vault /> Borrow USDT
              </a>
            </div>
            <a className="gasEntry" href="/trade?gas=1">
              <Fuel size={16} /> Need gas? Get BNB with ZEC{" "}
              <ArrowUpRight size={15} />
            </a>
          </section>
          <div className="medals" aria-hidden="true">
            <svg viewBox="0 0 620 490" fill="none" className="orbits">
              <defs>
                <linearGradient id="loop" x1="0" y1="0" x2="1" y2="0.3">
                  <stop stopColor="#80541e" stopOpacity="0.08" />
                  <stop offset=".4" stopColor="#ffca32" stopOpacity=".5" />
                  <stop offset="1" stopColor="#ffca32" stopOpacity=".12" />
                </linearGradient>
              </defs>
              <g transform="rotate(-24,310,245)" stroke="url(#loop)">
                <ellipse
                  cx="310"
                  cy="245"
                  rx="345"
                  ry="177"
                  strokeDasharray="2 6"
                />
                <ellipse
                  cx="310"
                  cy="245"
                  rx="376"
                  ry="202"
                  strokeWidth=".65"
                />
                <ellipse cx="310" cy="245" rx="293" ry="157" strokeWidth=".8" />
              </g>
              {[
                [97, 147, 2],
                [518, 28, 2],
                [561, 295, 2.5],
                [422, 415, 2],
                [240, 30, 1.5],
                [40, 210, 1],
                [5, 414, 2.5],
                [475, 430, 1.5],
                [573, 360, 1],
                [586, 78, 1],
                [410, 52, 1.5],
              ].map(([x, y, r]) => (
                <circle key={x} fill="#ffd765" cx={x} cy={y} r={r} />
              ))}
            </svg>
            <img
              alt=""
              width="1250"
              height="975"
              src="/zecnb.webp"
              fetchPriority="high"
            />
          </div>
        </div>
      </div>
      <div className="results">
        <div className="wrap resultsBar">
          <a className="runIntro" href="/proof">
            <span className="runTitle">
              <BadgeCheck size={21} />
              Mainnet results
            </span>
            <span>
              View evidence <ArrowUpRight size={15} />
            </span>
          </a>
          <a className="runLink" href="/proof#shielded-trade">
            <span className="duo">
              <Coin name="ZEC" />
              <Coin name="CAKE" />
            </span>
            <div>
              <small>Shielded ZEC · Price protected</small>
              <b>
                0.0015 ZEC <ArrowRight size={15} /> 0.64894 CAKE
              </b>
            </div>
            <ArrowUpRight size={19} />
          </a>
          <a className="runLink" href="/proof#shielded-loan">
            <span className="duo">
              <Coin name="ZEC" />
              <Coin name="USDT" />
            </span>
            <div>
              <small>Shielded return · Loan closed</small>
              <b>
                0.25 USDT <ArrowRight size={15} /> ZEC returned
              </b>
            </div>
            <ArrowUpRight size={19} />
          </a>
        </div>
      </div>
      <section className="wrap process" id="how">
        <div className="introLine">
          <h2>How it works</h2>
          <a href="/privacy">
            Privacy dashboard <ArrowUpRight size={16} />
          </a>
        </div>
        <div className="three">
          {flows.map(
            ({ title, icon: Icon, heading, intro, text, href, link }) => (
              <article key={title}>
                <div className="row">
                  <Icon size={22} />
                  <span>{title}</span>
                </div>
                <h3>{heading}</h3>
                <p>
                  {intro} {text}
                </p>
                <a className="link" href={href}>
                  {link} <ArrowRight size={16} />
                </a>
              </article>
            ),
          )}
        </div>
      </section>
      <section className="wrap learn">
        <div>
          <h2>Price protection</h2>
          <p>
            Move the estimate above or below your minimum to see when the
            purchase would go through.
          </p>
          {[
            [
              "Is the ZEC exchange rate locked?",
              "The ZEC conversion has its own USDT minimum. The BNB Chain swap separately enforces the minimum token amount in the router call.",
            ],
            [
              "Can I use one wallet?",
              "NoirWallet supports Zcash and BNB Chain. Each network requires its own account permission. BNB covers BNB Chain fees.",
            ],
            [
              "Where does my ZEC go when I borrow?",
              "In the invitation-only pilot, a custodian holds the native ZEC in a transparent Zcash wallet. The BNB Chain contract tracks USDT and cannot force the custodian to return ZEC.",
            ],
            [
              "Which transfers are private?",
              "Trading and V2 loans support shielded ZEC inputs. V2 uses shielded returns and keeps raw Zcash IDs off BNB Chain. Deposit addresses, amounts and BSC activity remain public.",
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
        <Preview />
      </section>
    </main>
  );
}
