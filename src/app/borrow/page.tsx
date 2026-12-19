"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { ArrowDown, ShieldCheck, RotateCcw, Landmark } from "lucide-react";
import {
  api,
  useWallet,
  Wallets,
  type WalletState,
} from "@/components/wallets";
import { Estimate, RepaymentGap } from "@/components/route-estimate";
import { Coin } from "@/components/frame";
import { parse, fmt, ensure } from "@/domain/amount";
import {
  risk,
  checkOpen,
  minimumCollateral,
  nextLoan,
  projectedInterest,
  draft,
  marketId,
  accountId,
  type Position,
  type Rates,
  type Rehearsal,
  type Step,
} from "@/domain/loan";
import { seal, unlock } from "@/storage/vault";
import type { inspectLoan, operation } from "@/adapters/templar";
import "./loan.css";

const percent = (bps: number) => (bps / 100).toFixed(2) + "%";
const usd = (v: number) =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const money = (v: string, d: number) => formatUnits(BigInt(v), d);
const draftKey = "zecnb:loan-draft:v1";
function read(s: string, d: number) {
  try {
    return parse(s, d);
  } catch {
    return 0n;
  }
}
function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="split">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function Amount({
  label,
  unit,
  value,
  onChange,
  disabled,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="loanInput">
      {label}
      <span>
        <input
          disabled={disabled}
          aria-label={label}
          autoComplete="off"
          inputMode="decimal"
          maxLength={28}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit === "ZEC" ? (
          <Coin name="ZEC" />
        ) : (
          <span className="dollar">$</span>
        )}
        {unit}
      </span>
    </label>
  );
}
function Health({ r, c, d }: { r: Rates; c: bigint; d: bigint }) {
  const [shock, set] = useState(0);
  if (!c) return <p>Enter collateral to see loan health.</p>;
  const h = risk(r, c, d, shock),
    danger = h.liquidating || h.ltv >= r.max;
  return (
    <div className="stack">
      <div className="flex spread">
        <h2>Loan health</h2>
        <span className={danger ? "warn" : "safe"}>
          {h.liquidating
            ? "Liquidation risk"
            : h.ltv >= r.max
              ? "High exposure"
              : d
                ? "Above liquidation price"
                : "No debt"}
        </span>
      </div>
      <div className="values">
        <div>
          <small>Loan to value</small>
          <strong>{percent(h.ltv)}</strong>
        </div>
        <div>
          <small>Liquidation price</small>
          <strong>{d ? usd(h.threshold) : "—"}</strong>
        </div>
      </div>
      <svg
        viewBox="0 0 400 45"
        role="img"
        aria-label={
          "Loan to value " + percent(h.ltv) + " at the selected price"
        }
      >
        <rect x="5" y="9" rx="4" width="390" height="10" fill="#31363d" />
        <rect
          x="5"
          y="9"
          rx="4"
          width={(390 * r.max) / 10000}
          height="10"
          fill="#265b4e"
        />
        <rect
          x={5 + (390 * r.max) / 10000}
          y="9"
          width={(390 * (r.liquidation - r.max)) / 10000}
          height="10"
          fill="#e2ad4b"
        />
        <rect
          x={5 + (390 * r.liquidation) / 10000}
          y="9"
          rx="3"
          width={(390 * (10000 - r.liquidation)) / 10000}
          height="10"
          fill="#9b4949"
        />
        <path
          stroke="white"
          strokeWidth={4}
          strokeLinecap="round"
          d={"M" + (5 + (390 * Math.min(10000, h.ltv)) / 10000) + " 4v20"}
        />
        <g fill="#b9bec8" fontSize="11">
          <text x="3" y="40">
            0%
          </text>
          <text
            x={5 + (390 * r.liquidation) / 10000}
            textAnchor="middle"
            y="40"
          >
            {percent(r.liquidation)} liquidation
          </text>
          <text x="397" textAnchor="end" y="40">
            100%
          </text>
        </g>
      </svg>
      <Item
        label="Health factor"
        value={h.health === null ? "—" : h.health.toFixed(3)}
      />
      <Item label="Protocol opening limit" value={percent(r.max)} />
      <label className="stress">
        Stress test · ZEC falls {shock}% to {usd(r.zec * (1 - shock / 100))}
        <input
          aria-label="ZEC price drop"
          type="range"
          min={0}
          max={95}
          value={shock}
          onChange={(e) => set(Number(e.target.value))}
        />
      </label>
      <p className={danger ? "warn" : "note"}>
        {h.liquidating
          ? "At this price the protocol could sell your ZEC. A top-up or repayment may arrive too late."
          : "Only this chart changes. Interest, oracle updates and USDC price changes can bring liquidation closer."}
      </p>
    </div>
  );
}
function Inspector({
  w,
  op,
}: {
  w: WalletState;
  op: typeof operation._output;
}) {
  const [report, set] = useState<Awaited<ReturnType<typeof inspectLoan>>>(),
    [status, note] = useState("");
  const evm = w.evm;
  if (!evm) return null;
  return (
    <details>
      <summary>Inspect unsigned partner plan</summary>
      <p className="note">
        Shares this BSC address and proposed {op.kind} amounts with Templar for
        a universal account lookup and a read-only preview. No signature or
        deposit.
      </p>
      <button
        className="link"
        disabled={status === "Checking…"}
        onClick={async () => {
          set(undefined);
          note("Checking…");
          try {
            set(
              await api("borrow", {
                action: "inspect",
                evm: evm.a,
                operation: op,
              }),
            );
            note(
              "Provider preview only. Calls are unverified and cannot be executed here.",
            );
          } catch {
            note("Partner plan unavailable. Verify access and account state.");
          }
        }}
      >
        Request {op.kind} summary
      </button>
      <p role="status">{status}</p>
      {report && (
        <div>
          {report.steps.map((s, i) => (
            <p key={i}>
              {s.to} · {s.calls.join(", ")}
            </p>
          ))}
          <p>Provider warnings · {report.warnings}</p>
        </div>
      )}
    </details>
  );
}
function Monitor({ w, r, now }: { w: WalletState; r: Rates; now: number }) {
  const [id, I] = useState(""),
    [active, A] = useState(""),
    [note, N] = useState(""),
    [amt, M] = useState(""),
    [kind, K] = useState<"topup" | "repay" | "withdraw">("repay"),
    [derived, D] = useState("");
  const q = useQuery({
    queryKey: ["loan-position", active],
    enabled: !!active,
    refetchInterval: 30000,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api<{ position: Position | null; time: number }>(
        "borrow",
        { action: "position", account: active },
        signal,
      ),
  });
  const p = q.data?.position;
  const invalid = q.isError || (q.data && now - q.data.time > 60000);
  return (
    <section id="positions" className="box stack">
      <h2>Monitor a Templar position</h2>
      <p className="note">
        Enter an existing public NEAR account. Checking shares that ID with
        ZECNB and Templar every 30 seconds while this page is open. The account
        is never stored in your draft.
      </p>
      <label className="field">
        NEAR account
        <input
          autoComplete="off"
          value={id}
          maxLength={64}
          onChange={(e) => {
            I(e.target.value);
            A("");
            D("");
            N("");
          }}
          placeholder="account.near"
        />
      </label>
      <div className="flex">
        <button
          className="btn secondary small"
          disabled={!accountId.safeParse(id).success || q.isFetching}
          onClick={() => {
            if (id === active) void q.refetch();
            else A(id);
          }}
        >
          Check position
        </button>
        {active && (
          <button
            className="link"
            onClick={() => {
              A("");
              I("");
              D("");
            }}
          >
            Stop monitoring
          </button>
        )}
        {r.relay && w.evm && (
          <button
            className="link"
            onClick={async () => {
              N("Checking…");
              A("");
              try {
                const result = await api<{ account: string }>("borrow", {
                  action: "lookup",
                  evm: w.evm?.a,
                });
                I(result.account);
                D(result.account);
                N("Review the derived account before checking its positions.");
              } catch {
                N("Account lookup unavailable.");
              }
            }}
          >
            Share BSC address to find universal account
          </button>
        )}
      </div>
      <div role="status">
        {note}
        {invalid
          ? " Position unavailable or stale."
          : q.isFetching
            ? " Checking position…"
            : active && p === null
              ? " No ZEC position in this market."
              : ""}
      </div>
      {active &&
        p &&
        !invalid &&
        (w.hide ? (
          <p>Balances hidden</p>
        ) : (
          <>
            <Item label="Collateral" value={money(p.collateral, 8) + " ZEC"} />
            <Item
              label="Pending withdrawal"
              value={money(p.inFlight, 8) + " ZEC"}
            />
            <Item label="Recorded debt" value={money(p.debt, 7) + " USDC"} />
            <Item
              label="Included interest"
              value={money(p.interest, 7) + " USDC"}
            />
            <Item label="Included fees" value={money(p.fees, 7) + " USDC"} />
            <Health r={r} c={BigInt(p.collateral)} d={BigInt(p.debt)} />
            {p.debt !== "0" && (
              <>
                <p className="note">
                  Unfinalized interest may increase the payoff. Recheck debt
                  after repayment and before requesting release.
                </p>
                <Estimate action="repayment" amount={BigInt(p.debt)} />
              </>
            )}
            {derived === active && r.relay && (
              <>
                <select
                  aria-label="Position action"
                  value={kind}
                  onChange={(e) => {
                    K(e.target.value as typeof kind);
                    M("");
                  }}
                >
                  <option value="topup">Add collateral</option>
                  <option value="repay">Repay debt</option>
                  <option value="withdraw">Release collateral</option>
                </select>
                <Amount
                  label="Proposed amount"
                  value={amt}
                  onChange={M}
                  unit={kind === "repay" ? "USDC" : "ZEC"}
                />
                {read(amt, kind === "repay" ? 7 : 8) > 0n && (
                  <Inspector
                    w={w}
                    key={kind + amt}
                    op={{
                      kind,
                      amount: String(read(amt, kind === "repay" ? 7 : 8)),
                    }}
                  />
                )}
              </>
            )}
          </>
        ))}
    </section>
  );
}
export default function Borrow() {
  const w = useWallet();
  const market = useQuery({
    queryKey: ["loan-market"],
    queryFn: () => api<Rates>("borrow"),
    refetchInterval: 30000,
  });
  const [now, time] = useState(() => Date.now()),
    [zec, Z] = useState("0.10"),
    [usdc, U] = useState("15"),
    [days, D] = useState(30),
    [msg, M] = useState(""),
    [pw, P] = useState(""),
    [s, S] = useState<Rehearsal>(),
    [frozen, F] = useState<Rates>(),
    [extra, E] = useState("");
  useEffect(() => {
    const id = setInterval(() => time(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const fresh =
    market.data &&
    !market.isError &&
    now - market.data.time <= 60000 &&
    market.data.time - now < 6000
      ? market.data
      : undefined;
  const r = frozen ?? fresh,
    c = read(zec, 8),
    d = read(usdc, 7);
  const cost = r ? projectedInterest(d, r.apy, days) : 0n;
  let reason = "";
  try {
    if (r) {
      ensure(c && d, "Enter valid positive ZEC and USDC amounts.");
      checkOpen(r, c, d);
    }
  } catch (e) {
    reason = (e as Error).message;
  }
  function act(a: Step) {
    try {
      ensure(r);
      S(nextLoan(r, s, a));
      F(r);
      E("");
      M("");
    } catch (e) {
      M((e as Error).message);
    }
  }
  async function save(load: boolean) {
    try {
      ensure(pw.length >= 12);
      if (load) {
        const v = draft.parse(
          JSON.parse(await unlock(localStorage.getItem(draftKey) ?? "", pw)),
        );
        Z(v.zec);
        U(v.usdc);
        D(v.days);
      } else {
        const body = await seal(
          JSON.stringify(draft.parse({ version: 1, zec, usdc, days })),
          pw,
        );
        localStorage.setItem(draftKey, body);
      }
      P("");
      M(
        load
          ? "Plan restored. Review current rates."
          : "Encrypted plan saved on this device.",
      );
    } catch {
      M("Could not access draft. Check the passphrase and device storage.");
    }
  }
  return (
    <main className="wrap page stack loan">
      <div className="flex spread">
        <div>
          <div className="flex">
            <h1>Borrow against ZEC</h1>
            <span className="badge">Rehearsal</span>
          </div>
          <p>Keep exposure to ZEC while borrowing USDC for BNB Chain.</p>
        </div>
        <Wallets w={w} />
      </div>
      <div className="summary flex">
        <ShieldCheck size={20} color="var(--gold)" />
        <div>
          <strong>No live loans or deposits.</strong> The planner never signs or
          moves funds.
          {fresh && (
            <p className="note">
              {fresh.relayRead === "verified"
                ? "Templar account configuration is readable. Signing, repayment and withdrawal remain unverified."
                : fresh.relayRead === "unavailable"
                  ? "Templar account access could not be verified."
                  : "Templar relay access is not configured."}{" "}
              Do not send ZEC.
            </p>
          )}
        </div>
      </div>
      {!fresh && (
        <div role="status" className="flex">
          {market.isFetching
            ? "Checking Templar prices and liquidity…"
            : "Market data unavailable or stale. New plans paused."}
          <button className="link" onClick={() => void market.refetch()}>
            Refresh market
          </button>
        </div>
      )}
      {r && (
        <>
          <section className="loanStats">
            <div>
              <small>ZEC price</small>
              <strong>{usd(r.zec)}</strong>
            </div>
            <div>
              <small>Borrow APY · variable</small>
              <strong>{(r.apy * 100).toFixed(2)}%</strong>
            </div>
            <div>
              <small>Available liquidity</small>
              <strong>
                {Number(money(r.liquidity, 7)).toLocaleString("en-US", {
                  maximumFractionDigits: 2,
                })}{" "}
                USDC
              </strong>
            </div>
            <div>
              <small>Templar · {s ? "frozen example" : "market data"}</small>
              <strong>
                {new Date(r.time).toISOString().slice(11, 19)} UTC
              </strong>
            </div>
          </section>
          <div className="loanCols">
            <section className="box stack">
              <div className="flex spread">
                <h2>{s ? "Rehearsal · " + s.stage : "Plan your loan"}</h2>
                <Landmark color="var(--gold)" size={20} />
              </div>
              {!s ? (
                <>
                  <Amount
                    label="ZEC collateral"
                    value={zec}
                    onChange={Z}
                    unit="ZEC"
                  />
                  <p className="note">
                    Minimum collateral for this plan{" "}
                    <strong>{formatUnits(minimumCollateral(r), 8)} ZEC</strong>{" "}
                    before the Zcash network fee. Bridge minimum{" "}
                    {money(r.minimum, 8)} ZEC · withdrawal minimum{" "}
                    {money(r.withdrawal, 8)} ZEC · withdrawal fee{" "}
                    {money(r.fee, 8)} ZEC
                  </p>
                  {w.noir &&
                    !w.hide &&
                    (["shielded", "transparent"] as const).map((source) => {
                      const balance = read(w.noir!.balance[source], 8);
                      const missing = minimumCollateral(r) - balance;
                      return (
                        <p key={source} className="note">
                          {source === "shielded" ? "Shielded" : "Transparent"}{" "}
                          source ·{" "}
                          {missing > 0n ? (
                            <span className="warn">
                              {formatUnits(missing, 8)} ZEC below the minimum
                              before network fees.
                            </span>
                          ) : balance <= c ? (
                            "Insufficient for this plan plus a network fee."
                          ) : (
                            "Confirm spendable funds and fees in Noir."
                          )}
                        </p>
                      );
                    })}
                  <ArrowDown className="loanArrow" size={24} />
                  <Amount
                    label="Borrow USDC"
                    value={usdc}
                    onChange={U}
                    unit="USDC"
                  />
                  <div className="split">
                    <span>Starting limit · up to 35% LTV</span>
                    <button
                      className="link"
                      disabled={!c}
                      onClick={() => U(formatUnits(risk(r, c, d).max, 7))}
                    >
                      {c ? fmt(risk(r, c, d).max, 7, 7) : "—"} USDC
                    </button>
                  </div>
                  <div className="flex spread">
                    <span>Projection</span>
                    <div className="flex">
                      {[7, 30, 90, 365].map((n) => (
                        <button
                          className={
                            "btn small " + (days === n ? "" : "secondary")
                          }
                          key={n}
                          aria-pressed={days === n}
                          onClick={() => D(n)}
                        >
                          {n}d
                        </button>
                      ))}
                    </div>
                  </div>
                  <Item
                    label="Estimated interest"
                    value={fmt(cost, 7, 7) + " USDC"}
                  />
                  <Item
                    label="Projected debt"
                    value={fmt(d + cost, 7, 7) + " USDC"}
                  />
                  {reason && (
                    <p className="warn" role="alert">
                      {reason}
                    </p>
                  )}
                  <button
                    className="btn"
                    disabled={!!reason}
                    onClick={() => act({ kind: "post", amount: c })}
                  >
                    Rehearse collateral deposit
                  </button>
                  {r.relay && !reason && (
                    <Inspector
                      key={w.evm?.a + zec + ":" + usdc}
                      w={w}
                      op={{
                        kind: "open",
                        collateral: String(c),
                        debt: String(d),
                      }}
                    />
                  )}
                  <details>
                    <summary>Encrypted draft</summary>
                    <div className="stack">
                      <p className="note">
                        Saves only these amounts and projection days. Saving
                        replaces your previous plan.
                      </p>
                      <label className="field">
                        Local passphrase · 12+ characters
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={pw}
                          onChange={(e) => P(e.target.value)}
                        />
                      </label>
                      <div className="flex">
                        <button
                          className="link"
                          disabled={pw.length < 12 || !!reason}
                          onClick={() => void save(false)}
                        >
                          Save plan
                        </button>
                        <button
                          className="link"
                          disabled={pw.length < 12}
                          onClick={() => void save(true)}
                        >
                          Restore plan
                        </button>
                        <button
                          className="link"
                          onClick={() => {
                            localStorage.removeItem(draftKey);
                            P("");
                            M("Local plan deleted.");
                          }}
                        >
                          Delete plan
                        </button>
                      </div>
                    </div>
                  </details>
                </>
              ) : (
                <>
                  <p className="note">
                    Local scenario · rates frozen at entry. Actual market
                    conditions may change. No wallet required.
                  </p>
                  <Item label="Locked" value={fmt(s.locked, 8, 8) + " ZEC"} />
                  <Item
                    label={"Projected debt after " + days + " days"}
                    value={fmt(s.owed, 7, 7) + " USDC"}
                  />
                  <Item label="Repaid" value={fmt(s.paid, 7, 7) + " USDC"} />
                  {s.stage === "posted" && (
                    <button
                      className="btn"
                      onClick={() => act({ kind: "draw", amount: d, days })}
                    >
                      Rehearse borrowing {usdc} USDC
                    </button>
                  )}
                  {s.stage === "borrowed" && (
                    <p className="note">
                      Use a fresh payout quote under BNB Chain delivery to model
                      the USDT conversion. Repayment in USDC remains available
                      if routing fails.
                    </p>
                  )}
                  {s.minimumUsdt !== undefined && (
                    <Item
                      label="Simulated minimum on BSC"
                      value={formatUnits(s.minimumUsdt, 18) + " USDT"}
                    />
                  )}
                  {s.owed > 0n && (
                    <>
                      <label className="field">
                        Adjustment amount
                        <input
                          value={extra}
                          inputMode="decimal"
                          onChange={(e) => E(e.target.value)}
                        />
                      </label>
                      <div className="flex">
                        <button
                          className="btn secondary small"
                          disabled={!read(extra, 8)}
                          onClick={() =>
                            act({ kind: "add", amount: read(extra, 8) })
                          }
                        >
                          Add ZEC
                        </button>
                        <button
                          className="btn secondary small"
                          disabled={!read(extra, 7)}
                          onClick={() =>
                            act({ kind: "repay", amount: read(extra, 7) })
                          }
                        >
                          Repay USDC
                        </button>
                      </div>
                      <button
                        className="btn"
                        onClick={() => act({ kind: "repay", amount: s.owed })}
                      >
                        Rehearse full repayment
                      </button>
                    </>
                  )}
                  {s.owed === 0n && s.locked > 0n && (
                    <button
                      className="btn"
                      onClick={() => act({ kind: "release" })}
                    >
                      Rehearse ZEC withdrawal
                    </button>
                  )}
                  {s.stage === "released" && (
                    <Item
                      label="Simulated return after bridge fee"
                      value={fmt(s.returned, 8, 8) + " ZEC"}
                    />
                  )}
                  <button
                    className="btn secondary"
                    onClick={() => {
                      S(undefined);
                      F(undefined);
                      M("");
                      E("");
                    }}
                  >
                    <RotateCcw size={16} /> Reset rehearsal
                  </button>
                </>
              )}
              <p role="status">{msg}</p>
            </section>
            <div className="stack">
              <section className="box">
                <Health r={r} c={s?.locked ?? c} d={s?.owed ?? d} />
              </section>
              <section className="box stack">
                <h2>BNB Chain delivery</h2>
                <p>
                  Templar suppliers lend Stellar USDC on NEAR Intents. 1Click
                  converts it to BSC USDT. Repayment requires USDC back on
                  Intents.
                </p>
                <p className="note">
                  Each estimate shares only an amount and disposable addresses
                  with 1Click. Network gas and changing interest are extra.
                </p>
                {(!s || s.stage === "posted" || s.stage === "borrowed") && (
                  <Estimate
                    action="payout"
                    amount={d}
                    rehearse={
                      s?.stage === "borrowed"
                        ? (quote) => act({ kind: "deliver", quote })
                        : undefined
                    }
                  />
                )}
                {(!s || s.owed > 0n) && (
                  <Estimate action="repayment" amount={s ? s.owed : d + cost} />
                )}
                {!s && fresh && !reason && (
                  <RepaymentGap principal={d} debt={d + cost} now={now} />
                )}
              </section>
            </div>
          </div>
        </>
      )}
      <section className="box stack">
        <h2>Privacy and collateral risk</h2>
        <p>
          ZEC would leave Noir for a bridge and become collateral on NEAR
          Intents. Shielding can hide the sending address. The bridge, lending
          position and BSC payout can still be linked. A price drop can cause
          forced sales. Contracts, oracle failures and bridge delays can also
          cause loss.
        </p>
        <p className="note">
          Public execution is disabled pending relay access, account recovery
          checks and review of retained market permissions. Use a dedicated
          receiving account. Do not fund an Incognito account directly from a
          known public address.
        </p>
        <div className="flex">
          <a
            href={"https://api.templarfi.org/v1/markets/" + marketId}
            className="link"
            rel="noreferrer"
            target="_blank"
          >
            Market data ↗
          </a>
          <a href="/privacy" className="link">
            Privacy details
          </a>
        </div>
      </section>
      {fresh && <Monitor key={w.evm?.a} w={w} r={fresh} now={now} />}
    </main>
  );
}
