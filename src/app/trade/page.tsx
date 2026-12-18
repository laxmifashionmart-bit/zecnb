"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ArrowRight, LockKeyhole, RefreshCw } from "lucide-react";
import { Chart, MarketList } from "@/components/market";
import { Wallets, useWallet, api } from "@/components/wallets";
import { account } from "@/adapters/wallet";
import {
  fmt,
  token,
  zat,
  bps,
  wei,
  priceCeiling,
  seconds,
  unit,
  json,
  ensure,
  raw,
} from "@/domain/amount";
import { decision, bind } from "@/domain/order";
import { CAKE, USDT, router, registry } from "@/domain/registry";
import { seal, unlock } from "@/storage/vault";
const initial = {
  spend: "",
  minimum: "",
  cap: "",
  slip: "50",
  expiry: "",
  gas: "",
};
const ticket = z
  .object({
    spend: z.string(),
    minimum: z.string(),
    cap: z.string(),
    slip: z.string(),
    expiry: z.string(),
    gas: z.string(),
  })
  .strict();
type Quote = {
  blockNumber: string;
  time: string;
  gasPrice: string;
  routes: Array<{
    q: string;
    eligible: boolean;
    impact: string;
    index: number;
  }>;
};
function read(s: string) {
  try {
    return token(s);
  } catch {
    return 0n;
  }
}
const names = ["USDT → CAKE", "USDT → WBNB → CAKE"];
export default function Trade() {
  const w = useWallet(),
    [f, F] = useState(initial),
    [tab, T] = useState(false),
    [msg, M] = useState(""),
    [key, K] = useState(""),
    [notice, N] = useState(""),
    [now, U] = useState(0),
    [amount, A] = useState(""),
    [busy, P] = useState(false),
    [preview, V] = useState<{
      amountIn: string;
      net: string;
      expires: number;
      refundFee: string | null;
      withdrawFee: string | null;
      identity: string;
    }>();
  useEffect(() => {
    const tick = () => U(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  const spend = read(f.spend),
    floor = read(f.minimum);
  useEffect(() => {
    const t = setTimeout(() => A(spend ? String(spend) : ""), 450);
    return () => clearTimeout(t);
  }, [spend]);
  const quotes = useQuery({
    queryKey: ["quote", amount],
    queryFn: () => api<Quote>("quote", { spend: amount }),
    enabled: !!amount,
    refetchInterval: 12000,
    gcTime: 0,
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api<{ funding: boolean }>("health"),
  });
  const data =
    amount === String(spend) && !quotes.isError ? quotes.data : undefined;
  const fresh =
    !!data &&
    now / 1000 - Number(data.time) <= 20 &&
    Number(data.time) - now / 1000 <= 3;
  const best = data?.routes
    .filter((r) => r.eligible)
    .sort((a, b) => (BigInt(a.q) > BigInt(b.q) ? -1 : 1))[0];
  const q = best && fresh ? BigInt(best.q) : 0n;
  const ceiling =
    spend && floor ? Number(priceCeiling(spend, floor)) / 1e18 : undefined;
  const balances = w.balances.data,
    allowance = BigInt(balances?.allowance ?? "0");
  const gas = data
    ? ((350000n +
        (!balances
          ? 160000n
          : allowance >= spend
            ? 0n
            : allowance
              ? 160000n
              : 80000n)) *
        BigInt(data.gasPrice) *
        125n) /
      100n
    : 0n;
  const identity = json([f, w.evm?.a, w.noir?.refund]);
  const current =
    preview && identity === preview.identity && now < preview.expires
      ? preview
      : undefined;
  const scope = w.evm?.a;
  useEffect(() => {
    K("");
    N("");
    V(undefined);
    M("");
  }, [scope, w.noir]);
  let reason = "",
    required = 0n;
  try {
    if (!spend || !floor)
      throw Error("Enter a USDT budget and a minimum in CAKE.");
    const slip = bps(f.slip);
    ensure(slip <= 500n, "Maximum slippage is 500 bps.");
    if (!q)
      throw Error(
        quotes.isError
          ? "Router unavailable. Retry the quote."
          : data && !fresh
            ? "Quote stale. Refresh before review."
            : data
              ? "No liquid path within risk limits."
              : "Checking both V2 paths…",
      );
    const result = decision(q, floor, slip);
    required = result.min;
    ensure(!result.reason, "Below your minimum. Do not fund this order.");
    ensure(
      f.cap && f.expiry && f.gas,
      "Set your ZEC ceiling, expiry and BNB gas limit.",
    );
    zat(f.cap);
    ensure(wei(f.gas) >= gas, "Gas limit is below the conservative estimate.");
    ensure(
      Date.parse(f.expiry) > now + 1800000,
      "Allow at least 30 minutes for settlement.",
    );
    ensure(w.evm && w.noir, "Connect Noir and a BSC wallet to check funding.");
    ensure(
      balances &&
        !w.balances.isError &&
        Math.abs(now / 1000 - Number(balances.time)) <= 20 &&
        BigInt(balances.bnb) >= gas,
      "Verify your BNB balance and top up for gas if needed.",
    );
    ensure(
      health.data?.funding,
      "1Click dry previews require approved credentials. Shielded funding is unavailable.",
    );
  } catch (e) {
    reason = e instanceof Error ? e.message : "Invalid terms";
  }
  async function dry() {
    if (reason || !w.evm || !w.noir) return;
    P(true);
    M("");
    try {
      const recipient = await account(w.evm.p, false, w.evm.a);
      const b = await w.noir.current();
      const fundBy = seconds(Date.now() + 1200000);
      const { terms } = bind({
        version: 1,
        chain: 56,
        mode: "live",
        recipient,
        registry,
        input: USDT,
        output: CAKE,
        source: "zcash:mainnet",
        funding: "transparent",
        provider: "1click",
        spend: token(f.spend),
        delivery: token(f.spend),
        floor: token(f.minimum),
        depositCap: zat(f.cap),
        slip: bps(f.slip),
        gas: wei(f.gas),
        expiry: seconds(Date.parse(f.expiry)),
        fundBy,
      });
      const v = await api<NonNullable<typeof preview>>("funding/preview", {
        recipient,
        refund: w.noir.refund,
        amount: String(spend),
        cap: String(terms.depositCap),
        deadline: new Date(Number(fundBy) * 1000).toISOString(),
        slip: Number(terms.slip),
      });
      ensure(
        raw(v.amountIn) <= terms.depositCap &&
          raw(v.net) >= spend &&
          (read(b.transparent) * 100000000n) / unit >= raw(v.amountIn),
      );
      V({ ...v, identity });
    } catch {
      M(
        "Funding preview unavailable. Check wallet funds and provider support.",
      );
    } finally {
      P(false);
    }
  }
  const field = (key: keyof typeof f, label: string) => (
    <label className="field">
      {label}
      <input
        autoComplete="off"
        inputMode={key === "expiry" ? undefined : "decimal"}
        type={key === "expiry" ? "datetime-local" : "text"}
        placeholder={key === "slip" ? "0" : "0.00"}
        value={f[key]}
        onChange={(e) => {
          F({ ...f, [key]: e.target.value });
          V(undefined);
          M("");
        }}
      />
    </label>
  );
  async function vault(action: string) {
    try {
      const name = "zecnb:live:56:" + scope;
      ensure(scope);
      if (action === "delete") {
        localStorage.removeItem(name);
        N("Draft deleted.");
      } else if (action === "save") {
        localStorage.setItem(name, await seal(json({ scope, f }), key));
        N("Draft encrypted on this device.");
      } else {
        const result = JSON.parse(
          await unlock(localStorage.getItem(name) || "", key),
        );
        ensure(result.scope === scope);
        F(ticket.parse(result.f));
        N("Draft restored. Review fresh prices.");
      }
    } catch {
      N(
        "Check the connected account, browser storage and passphrase (12+ characters).",
      );
    } finally {
      K("");
    }
  }
  return (
    <main className="terminal page stack">
      <div className="flex spread">
        <div className="flex">
          <h1>Trade</h1>
          <span className="badge">
            <i />
            Read-only
          </span>
          <small>BNB Smart Chain · 56</small>
        </div>
        <Wallets w={w} />
      </div>
      <div className="tabs">
        <button onClick={() => T(false)} className={!tab ? "active" : ""}>
          Order
        </button>
        <button onClick={() => T(true)} className={tab ? "active" : ""}>
          Chart &amp; routes
        </button>
      </div>
      <div className={"workspace " + (tab ? "chartOpen" : "")}>
        <MarketList mini />
        <div className="center stack">
          <Chart ceiling={ceiling} />
          <section className="box stack">
            <div className="row spread">
              <h3>PancakeSwap V2</h3>
              <button
                aria-label="Refresh quote"
                disabled={!spend}
                onClick={() => quotes.refetch()}
              >
                <RefreshCw size={18} />
              </button>
            </div>
            {data ? (
              <>
                <small>
                  Block {data.blockNumber} ·{" "}
                  {Math.max(0, Math.round(now / 1000 - Number(data.time)))}s ago
                  · {fresh ? "Indicative" : "Stale"}
                </small>
                {data.routes.map((r) => (
                  <div key={r.index} className="split">
                    <span>{names[r.index]}</span>
                    <strong>
                      {r.eligible
                        ? fmt(BigInt(r.q), 18, 7) +
                          " CAKE · " +
                          Number(r.impact) / 100 +
                          "% impact"
                        : "Unavailable or outside limits"}
                    </strong>
                  </div>
                ))}
              </>
            ) : (
              <p>
                {quotes.isError
                  ? "Live router check unavailable."
                  : "Enter your budget to compare routes at the same block."}
              </p>
            )}
            {ceiling !== undefined && (
              <small>
                Maximum average price {ceiling.toFixed(6)} USDT per CAKE. Chart
                values are rounded.
              </small>
            )}
            <small>
              Limits · at most 1% of each input reserve and 1.5% impact
              including pool fees. Quotes expire after 20 seconds.
            </small>
          </section>
          <section className="box stack">
            <h3>Funding status</h3>
            <p>
              Shielded origin eligibility is unresolved. Return to ZEC and
              shielding are unavailable because no reverse route has been
              verified. RHEA lists both destinations. Direct ZEC → CAKE pricing
              is unverified. No funds have been requested.
            </p>
            <h3>Recent verified activity</h3>
            <p>No verified orders on this device.</p>
          </section>
        </div>
        <section className="box stack ticket">
          <div className="row spread">
            <h2>Buy CAKE</h2>
            <span className="badge">Fixed spend</span>
          </div>
          {field("spend", "Budget · USDT")}
          {field("minimum", "Your minimum · CAKE")}
          <div className="values summary">
            <div>
              <small>Your minimum</small>
              <strong>
                <em>{floor ? fmt(floor) : "—"}</em>
              </strong>
              <small>CAKE</small>
            </div>
            <div>
              <small>Current estimate</small>
              <strong>{q ? fmt(q) : "—"}</strong>
              <small>CAKE</small>
            </div>
          </div>
          <div className="inputGrid">
            {field("cap", "Deposit ceiling · ZEC")}
            {field("slip", "Slippage · bps")}
          </div>
          {field("expiry", "Latest purchase · local time")}
          {field("gas", "Gas limit · BNB")}
          <div className="split">
            <span>Gas provision</span>
            <strong>{gas ? fmt(gas, 18, 9) : "—"} BNB</strong>
          </div>
          <small>
            ZEC network fee is separate. Total wallet debit needs a verified
            deposit and wallet fee.
          </small>
          <details>
            <summary>Review route and fees</summary>
            <div className="stack space note">
              <b>1 · ZEC → USDT</b>1Click · Transparent preview only. Refund to
              Noir, destination your connected BSC account. Funding deadline 20
              minutes from request. Provider fees and total debit unavailable
              until quoted.
              <b>2 · USDT → CAKE</b>
              <code>{router}</code>
              {best ? names[best.index] : "Path unavailable"}
              <span>
                Spend {f.spend || "—"} USDT · enforced minimum{" "}
                {required ? fmt(required, 18, 18) : "—"} CAKE
              </span>
              <span>
                Expiry {f.expiry || "—"} · maximum transaction lifetime 90s.
              </span>
              {scope && !w.hide && (
                <>
                  <code>{scope}</code>Allowance{" "}
                  {balances ? fmt(allowance) : "—"} USDT.{" "}
                  {allowance > spend
                    ? "Excess allowance. Review revocation in your wallet."
                    : allowance && allowance < spend
                      ? "Reset before exact approval."
                      : "Only exact approvals supported."}
                </>
              )}
              Gas includes 25% headroom and potential approval costs. Pool fees
              are included in the quote.
            </div>
          </details>
          <p className="note" role="status">
            {reason ||
              "Previewing discloses refund and destination addresses to 1Click. Only preview transparent funding."}
          </p>
          <button disabled={!!reason || busy} onClick={dry} className="btn">
            <LockKeyhole size={16} />
            Preview funding
          </button>
          {msg && <p>{msg}</p>}
          {current && (
            <p>
              Signed preview · deposit {fmt(BigInt(current.amountIn), 8, 8)} ZEC
              for {fmt(BigInt(current.net))} USDT · expires{" "}
              {new Date(current.expires).toLocaleTimeString()}. Withdrawal fee{" "}
              {current.withdrawFee ?? "unreported"} · refund fee{" "}
              {current.refundFee ?? "unreported"}. No send permitted.
            </p>
          )}
          <a className="btn secondary" href="/demo">
            Try demo <ArrowRight size={17} />
          </a>
          <details>
            <summary>Remember this draft</summary>
            <div className="stack space">
              <p className="note">
                Connect BSC first. Use a unique passphrase, never wallet
                credentials. Clearing site data deletes the encrypted draft.
              </p>
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Draft passphrase"
                aria-label="Draft passphrase"
                value={key}
                onChange={(e) => K(e.target.value)}
              />
              <div className="flex">
                {["save", "restore", "delete"].map((k) => (
                  <button key={k} className="link" onClick={() => vault(k)}>
                    {k}
                  </button>
                ))}
              </div>
              <p>{notice}</p>
            </div>
          </details>
        </section>
      </div>
    </main>
  );
}
