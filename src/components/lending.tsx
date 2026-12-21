"use client";
import { useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, isHash, type Address, type Hex } from "viem";
import { Landmark, ShieldCheck, Wallet, ArrowUpRight } from "lucide-react";
import { api } from "@/components/wallets";
import { ensure, fmt, parse } from "@/domain/amount";
import { zAddress } from "@/domain/vault";
import type { PoolInfo } from "@/adapters/pool-market";
import {
  connectPool,
  snapshot,
  review,
  send,
  verifyPoolCall,
  verifyPosted,
  type Plan,
  type Operation,
  type Source,
  type Session,
} from "@/adapters/pool-wallet";
import "@/app/borrow/loan.css";

type Pool = NonNullable<PoolInfo["pool"]>;
const percent = (v: number) => v.toFixed(2) + "%";
function row(name: string, value: string) {
  return (
    <div className="split">
      <span>{name}</span>
      <strong>{value}</strong>
    </div>
  );
}
function Field({
  name,
  unit,
  value,
  set,
}: {
  name: string;
  unit: string;
  value: string;
  set: (n: string) => void;
}) {
  return (
    <label className="loanInput">
      {name}
      <span>
        <input
          inputMode="decimal"
          autoComplete="off"
          aria-label={name}
          value={value}
          onChange={(e) => set(e.target.value)}
          maxLength={32}
        />
        {unit}
      </span>
    </label>
  );
}
function number(s: string, d = 18) {
  try {
    return Number(formatUnits(parse(s, d), d));
  } catch {
    return 0;
  }
}
function Planner({ price, stake }: { price: number; stake: boolean }) {
  const [side, S] = useState(stake ? "Supply" : "Borrow"),
    [zec, Z] = useState("0.02"),
    [usdt, U] = useState("3"),
    [days, D] = useState(30),
    [shock, H] = useState(0),
    [supply, L] = useState("20"),
    [util, T] = useState(60);
  const debt = number(usdt),
    base = price * number(zec, 8),
    stress = (base * (100 - shock)) / 100;
  const interest = Math.expm1((0.08 * days) / 365),
    due = debt * (1 + interest),
    principal = number(supply);
  return (
    <section className="box stack">
      <div className="flex spread">
        <h2>Explore the pool</h2>
        <span className="badge">Estimate only</span>
      </div>
      <div className="poolTabs">
        {["Borrow", "Supply"].map((x) => (
          <button key={x} aria-pressed={side === x} onClick={() => S(x)}>
            {x} estimate
          </button>
        ))}
      </div>
      {side === "Borrow" ? (
        <>
          <Field name="ZEC collateral" value={zec} set={Z} unit="ZEC" />
          <Field name="Borrow USDT" value={usdt} set={U} unit="USDT" />
          {row(
            "Starting limit · 40% LTV",
            base ? (base * 0.4).toFixed(4) + " USDT" : "Unavailable",
          )}
          {debt > base * 0.4 && base > 0 && (
            <p className="warn">
              Over the starting limit. Reduce the loan or add collateral.
            </p>
          )}
        </>
      ) : (
        <>
          <Field name="Supply USDT" value={supply} set={L} unit="USDT" />
          <label className="stress">
            Assumed pool utilization · {util}%
            <input
              aria-label="Pool utilization"
              type="range"
              min="0"
              max="100"
              value={util}
              onChange={(e) => T(Number(e.target.value))}
            />
          </label>
          {row("Estimated lender APR", percent(0.08 * util))}
        </>
      )}
      <div className="flex spread">
        <span>Projection</span>
        <div className="flex">
          {[7, 30, 90, 365].map((n) => (
            <button
              className={"btn small " + (days === n ? "" : "secondary")}
              key={n}
              onClick={() => D(n)}
            >
              {n}d
            </button>
          ))}
        </div>
      </div>
      {side === "Borrow" ? (
        <>
          {row("Estimated interest", (debt * interest).toFixed(6) + " USDT")}
          {row("Projected debt", due.toFixed(6) + " USDT")}
          <label className="stress">
            ZEC price drop · {shock}%
            <input
              type="range"
              aria-label="ZEC price drop"
              min="0"
              max="95"
              value={shock}
              onChange={(e) => H(Number(e.target.value))}
            />
          </label>
          {row(
            "Projected LTV",
            stress ? percent((100 * due) / stress) : "Unavailable",
          )}
          {row(
            "Liquidation price",
            number(zec, 8) && debt
              ? (due / (0.65 * number(zec, 8))).toFixed(2) + " USDT"
              : "—",
          )}
          {stress > 0 && due >= 0.65 * stress && (
            <p className="warn" role="alert">
              Liquidation risk
            </p>
          )}
        </>
      ) : (
        <>
          {row(
            "Estimated earnings",
            (
              principal * Math.expm1((((0.08 * days) / 365) * util) / 100)
            ).toFixed(6) + " USDT",
          )}
          <p className="note">
            Assumes constant utilization and no losses. Idle funds earn nothing.
            Redemptions depend on available cash.
          </p>
        </>
      )}
    </section>
  );
}
type Pending = {
  chain: "zec" | "bsc";
  id?: string;
  to?: Address;
  data?: Hex;
  amount?: string;
  label: string;
};
function Desk({
  pool,
  s,
  reset,
}: {
  pool: Pool;
  s: Session;
  reset: () => void;
}) {
  const q = useQuery({
    queryKey: ["zec-pool", s.owner, pool.address, pool.hash],
    queryFn: () => snapshot(s, pool),
    refetchInterval: 15000,
    gcTime: 0,
  });
  const key = "zecnb:pool:" + pool.address + ":" + s.owner;
  const [action, A] = useState<Operation>("Supply"),
    [amount, N] = useState(""),
    [src, F] = useState<Source>("transparent"),
    [plan, P] = useState<Plan>(),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [pending, H] = useState<Pending | undefined>(() =>
      JSON.parse(localStorage.getItem(key) ?? "null"),
    ),
    [recovery, R] = useState("");
  const guard = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const sync = (e: StorageEvent) => {
      if (e.key === key) {
        P(undefined);
        H(JSON.parse(e.newValue ?? "null"));
      }
    };
    window.addEventListener("storage", sync);
    return () => {
      alive.current = false;
      window.removeEventListener("storage", sync);
    };
  }, [key]);
  const v = q.isError ? undefined : q.data;
  async function run(fn: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    B(true);
    M("");
    try {
      await fn();
    } catch (e) {
      const code = (e as { code?: number }).code;
      const reason = e instanceof Error ? e.message : "";
      M(
        code === 4001
          ? "Request canceled in NoirWallet."
          : reason.length < 145 && reason
            ? reason
            : "Request unavailable. Check Noir, BSC gas, transaction history and current pool terms.",
      );
    } finally {
      guard.current = false;
      B(false);
    }
  }
  function save(p?: Pending) {
    if (p) localStorage.setItem(key, JSON.stringify(p));
    else localStorage.removeItem(key);
    H(p);
  }
  async function confirm() {
    ensure(plan && navigator.locks && pool.enabled);
    P(undefined);
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      ensure(
        lock && !localStorage.getItem(key),
        "A wallet action is unresolved. Check activity first.",
      );
      const rec: Pending =
        plan.chain === "zec"
          ? { chain: "zec", amount: String(plan.zat), label: plan.label }
          : {
              chain: "bsc",
              to: plan.address,
              data: plan.data,
              label: plan.label,
            };
      let marked = false;
      try {
        const id = await send(s, pool, plan, () => {
          ensure(alive.current && !localStorage.getItem(key));
          save(rec);
          marked = true;
        });
        save({ ...rec, id });
      } catch (e) {
        if (marked && (e as { code?: number }).code === 4001) save();
        throw e;
      }
    });
  }
  async function check() {
    ensure(pending);
    const id = pending.id || recovery.trim();
    let result = "Vault credit finalized.";
    if (pending.chain === "zec") {
      ensure(/^[0-9a-f]{64}$/i.test(id) && pending.amount);
      await verifyPosted(s, pool, ("0x" + id) as Hex, BigInt(pending.amount));
    } else {
      ensure(isHash(id) && pending.to && pending.data);
      const ok = await verifyPoolCall(s, id, pending.to, pending.data);
      result =
        ok === "success"
          ? "BSC transaction finalized. Review the updated position before continuing."
          : "Transaction reverted. Review the position and gas.";
    }
    ensure(JSON.stringify(pending) === localStorage.getItem(key));
    save();
    R("");
    M(result + " " + id);
    await q.refetch();
  }
  const change = (a: Operation) => {
    A(a);
    P(undefined);
    N("");
    M("");
  };
  const zec = action === "Post ZEC" || action === "Return ZEC";
  const needs = !["Pay off", "Revoke", "Request vault"].includes(action);
  return (
    <section id="positions" className="box stack">
      <div className="flex spread">
        <h2>Your position</h2>
        <button className="link" disabled={busy} onClick={reset}>
          Disconnect
        </button>
      </div>
      <p className="note">{s.owner} · BSC 56</p>
      {v ? (
        <>
          <div className="values">
            <div>
              <small>Supplied value</small>
              <strong>{fmt(v.redeemable)} USDT</strong>
            </div>
            <div>
              <small>Outstanding debt</small>
              <strong>{formatUnits(v.owed, 18)} USDT</strong>
            </div>
          </div>
          {row("Collateral", formatUnits(v.collateralZat, 8) + " ZEC")}
          {row(
            "Borrow capacity",
            v.quote
              ? fmt(
                  v.owed
                    ? 0n
                    : [v.liquid, v.collateralZat * v.quote * 40n - 1n].reduce(
                        (a, b) => (b < 0n ? 0n : a < b ? a : b),
                      ),
                ) + " USDT"
              : "Oracle paused",
          )}
          {row(
            "Pool price",
            v.quote ? formatUnits(v.quote, 8) + " USDT" : "Stale or disputed",
          )}
          {v.owed > 0n && v.quote > 0n && v.collateralZat > 0n && (
            <>
              {row(
                "Current loan to value",
                percent(Number(v.owed) / Number(v.quote * v.collateralZat)),
              )}
              {row(
                "Liquidation price",
                (Number(v.owed) / Number(65n * v.collateralZat) / 1e8).toFixed(
                  2,
                ) + " USDT",
              )}
              {v.owed >= v.quote * v.collateralZat * 65n && (
                <p role="alert" className="warn">
                  Liquidation threshold reached. Check position immediately.
                </p>
              )}
            </>
          )}
          {row(
            "Current supply APR before losses",
            v.nav
              ? percent((8 * Number(v.nav - v.liquid)) / Number(v.nav))
              : "0.00%",
          )}
          {row("Cash available", fmt(v.liquid) + " USDT")}
          {row("Net pool assets", fmt(v.nav) + " USDT")}
          {row(
            "Wallet",
            fmt(v.walletBalance) + " USDT · " + fmt(v.bnb, 18, 7) + " BNB",
          )}
          {row("Pool shares", formatUnits(v.owned, 18))}
          {row(
            "Net earnings incl. unpaid interest",
            formatUnits(v.paidOut + v.redeemable - v.principalIn, 18) + " USDT",
          )}
          {row(
            "Withdrawable now",
            formatUnits(
              v.supplyUnits ? (v.availableUnits * v.nav) / v.supplyUnits : 0n,
              18,
            ) + " USDT",
          )}
          {row("Allowance", formatUnits(v.approved, 18) + " USDT")}
          {v.halted && (
            <p className="warn">
              New risk paused. You can still repay and request withdrawals.
            </p>
          )}
          {v.exit && (
            <p className="note">
              ZEC return #{String(v.last)} · {formatUnits(v.exit[2], 8)} to{" "}
              {zAddress(v.exit[1], "return")} ·{" "}
              {BigInt(v.exit[3])
                ? "Vault reported " + v.exit[3] + ". Confirm receipt in Noir."
                : "Awaiting release by vault signers."}
            </p>
          )}
        </>
      ) : (
        <p className="note">
          {q.isError
            ? "Pool read failed. Check code, network and NoirWallet."
            : "Checking the deployed pool…"}
        </p>
      )}
      <button className="link" onClick={() => void q.refetch()}>
        Refresh position
      </button>
      {pending ? (
        <div className="summary stack">
          <strong>{pending.label}</strong>
          <p>
            {pending.chain === "zec"
              ? "Wait for 24 Zcash confirmations and two vault votes."
              : "Check finality on BSC."}{" "}
            Do not resend.
          </p>
          {pending.id ? (
            <code>{pending.id}</code>
          ) : (
            <Field
              name="Transaction ID from Noir activity"
              set={R}
              value={recovery}
              unit=""
            />
          )}
          <button className="btn" disabled={busy} onClick={() => run(check)}>
            Check settlement
          </button>
          {!pending.id && (
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Only clear if you verified in Noir that nothing was sent. A second payment cannot be undone.",
                  )
                )
                  save();
              }}
            >
              I verified no transaction was sent
            </button>
          )}
        </div>
      ) : v && pool.enabled ? (
        <>
          <div className="poolActions">
            {(
              [
                "Supply",
                "Redeem",
                ...(!BigInt(v.scriptHash) ? ["Request vault"] : ["Post ZEC"]),
                "Borrow",
                "Repay",
                "Pay off",
                "Return ZEC",
                ...(v.approved ? ["Revoke"] : []),
              ] as Operation[]
            ).map((x) => (
              <button
                key={x}
                disabled={busy}
                onClick={() => change(x)}
                aria-pressed={action === x}
              >
                {x}
              </button>
            ))}
          </div>
          {action === "Request vault" && (
            <p>
              {v.awaitingVault
                ? "Waiting for two operators to assign your Zcash vault."
                : "Register your address to receive a dedicated two-of-three Zcash vault."}
            </p>
          )}
          {action === "Post ZEC" && (
            <>
              <p className="warn">
                Two vault operators can spend this ZEC. Transparent deposits and
                returns are public. Use a shielded source only if supported by
                Noir.
              </p>
              <div className="poolTabs">
                {(["transparent", "shielded"] as const).map((x) => (
                  <button
                    key={x}
                    aria-pressed={x === src}
                    disabled={busy}
                    onClick={() => {
                      F(x);
                      P(undefined);
                    }}
                  >
                    {x}
                  </button>
                ))}
              </div>
            </>
          )}
          {needs && (
            <Field
              name={action + " amount"}
              unit={zec ? "ZEC" : action === "Redeem" ? "shares" : "USDT"}
              value={amount}
              set={(n) => {
                N(n);
                P(undefined);
              }}
            />
          )}
          {action === "Redeem" && (
            <button
              className="link"
              disabled={busy || !v.availableUnits}
              onClick={() => {
                N(formatUnits(v.availableUnits, 18));
                P(undefined);
              }}
            >
              Use available shares
            </button>
          )}
          {action === "Supply" && (
            <p className="note">
              Shares earn interest while loans are outstanding. Borrower
              defaults can reduce your stake. Available cash limits withdrawals.
            </p>
          )}
          {action === "Pay off" && (
            <p className="note">
              Allowance includes up to 0.004% for interest plus two raw units.
              Repayment takes only the amount owed. Verify zero debt and revoke
              any remainder.
            </p>
          )}
          {action === "Return ZEC" && (
            <p>
              Debt must be zero. Release depends on the vault signers. Confirm
              the return address in Noir.
            </p>
          )}
          {action === "Borrow" && (
            <p>
              One draw per position · 8% APR · 40% maximum starting LTV.
              Liquidation starts at 65%.
            </p>
          )}
          {plan ? (
            <div className="summary stack">
              <strong>{plan.label}</strong>
              {plan.chain === "zec" ? (
                <p>
                  Vault {plan.to} · estimated fee {formatUnits(plan.cost, 8)}{" "}
                  ZEC
                </p>
              ) : (
                <>
                  <p>
                    BSC 56 · {plan.address} · zero BNB value · maximum gas{" "}
                    {formatUnits(plan.gas * plan.gasPrice, 18)} BNB
                  </p>
                  <details>
                    <summary>Call data</summary>
                    <code>{plan.data}</code>
                  </details>
                </>
              )}
              <button
                className="btn"
                disabled={busy}
                onClick={() => run(confirm)}
              >
                Confirm in NoirWallet
              </button>
              <button
                className="link"
                disabled={busy}
                onClick={() => P(undefined)}
              >
                Cancel review
              </button>
            </div>
          ) : (
            <button
              className="btn"
              disabled={
                busy ||
                (needs && !amount) ||
                (action === "Request vault" && v.awaitingVault) ||
                (action === "Return ZEC" && !!v.owed)
              }
              onClick={() =>
                run(async () => P(await review(s, pool, action, amount, src)))
              }
            >
              Review {action.toLowerCase()}
            </button>
          )}
        </>
      ) : null}
      <p role="status">{busy ? "Checking NoirWallet…" : msg}</p>
    </section>
  );
}
export default function Lending({ stake = false }: { stake?: boolean }) {
  const query = useQuery({
    queryKey: ["pool-info"],
    queryFn: () => api<PoolInfo>("borrow"),
    refetchInterval: 30000,
  });
  const pool = query.isError ? null : query.data?.pool,
    ref = query.data?.reference;
  const [s, S] = useState<Session>(),
    [msg, M] = useState(""),
    [now, T] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => T(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!s) return;
    const clear = () => {
      S(undefined);
      M("Noir account or network changed. Reconnect to verify your position.");
    };
    const names = ["chainChanged", "accountsChanged", "disconnect"];
    for (const p of [s.p, s.zc]) names.forEach((n) => p?.on?.(n, clear));
    return () => {
      for (const p of [s.p, s.zc])
        names.forEach((n) => p?.removeListener?.(n, clear));
    };
  }, [s]);
  const fresh =
    ref && now - ref.time < 90000 && now >= ref.time - 5000 && !query.isError
      ? ref
      : null;
  return (
    <main className="wrap page stack loan">
      <div className="flex spread">
        <div>
          <div className="flex">
            <span className="badge">BNB Smart Chain</span>
            <span className="note">ZEC / USDT</span>
          </div>
          <h1>
            {!pool?.enabled
              ? stake
                ? "Supply calculator"
                : "Loan calculator"
              : stake
                ? "Stake USDT"
                : "Borrow against ZEC"}
          </h1>
          <p>
            {!pool?.enabled
              ? "Explore a separate variable-rate pool model. Its rates and liquidation rules differ from the mainnet custody vault."
              : stake
                ? "Lend USDT to borrowers who pledge native ZEC. Interest depends on loans and repayment."
                : "Deposit native ZEC and borrow USDT on BNB Smart Chain without selling your ZEC."}
          </p>
        </div>
        {pool && !s && (
          <button
            className="btn"
            onClick={async () => {
              try {
                S(await connectPool());
                M("");
              } catch {
                M("Unlock NoirWallet, select BSC mainnet and reconnect.");
              }
            }}
          >
            <Wallet size={18} />
            Connect NoirWallet
          </button>
        )}
      </div>
      <div className="flex spread">
        <div className="poolTabs">
          <a aria-current={!stake ? "page" : undefined} href="/borrow">
            Borrow
          </a>
          <a aria-current={stake ? "page" : undefined} href="/stake">
            Supply
          </a>
        </div>
        <a
          className="btn small"
          href={stake ? "/custody?mode=supply" : "/custody"}
        >
          {stake ? "Supply to the mainnet vault" : "Open mainnet vault"}{" "}
          <ArrowUpRight size={16} />
        </a>
        <a className="btn small secondary" href="/pool-demo">
          Run loan demo <ArrowUpRight size={16} />
        </a>
      </div>
      {msg && <p role="status">{msg}</p>}
      <div className="summary flex">
        <ShieldCheck color="var(--gold)" size={20} />
        <div>
          {!pool?.enabled ? (
            <>
              <strong>Loan model · Live deposits disabled</strong>
              <p>No wallet is required for estimates.</p>
            </>
          ) : (
            <>
              <strong>External Zcash custody · Risk of loss</strong>
              <p>
                Two of three vault operators control withdrawals. Verify the
                pool and vault before sending funds.
              </p>
            </>
          )}
        </div>
      </div>
      <section className="loanStats">
        {[
          [
            "Reference · USDT per ZEC",
            fresh ? (fresh.price / 1e8).toFixed(2) : "—",
          ],
          ["Borrow APR", "8%"],
          ["Max starting LTV", "40%"],
          ["Liquidation LTV", "65%"],
        ].map(([a, b]) => (
          <div key={a}>
            <small>{a}</small>
            <strong>{b}</strong>
          </div>
        ))}
      </section>
      <div className="loanCols">
        {pool && s ? (
          <Desk
            key={pool.address + pool.hash + s.owner}
            pool={pool}
            s={s}
            reset={() => S(undefined)}
          />
        ) : (
          <Planner stake={stake} price={fresh ? fresh.price / 1e8 : 0} />
        )}
        <div className="stack">
          {pool && s && (
            <Planner stake={stake} price={fresh ? fresh.price / 1e8 : 0} />
          )}
          <section className="box stack">
            <div className="flex spread">
              <h2>How the model works</h2>
              <Landmark color="var(--gold)" />
            </div>
            <strong>Supply USDT</strong>
            <p>
              Staking here means supplying USDT to the lending pool. Pool shares
              accrue borrower interest. Withdrawals depend on available
              liquidity. Uncovered losses reduce share value.
            </p>
            <strong>Borrow with NoirWallet</strong>
            <p>
              Request a vault. Wait for ZEC credit before borrowing USDT. BSC
              transactions require BNB for gas. Repay in full before requesting
              your ZEC back.
            </p>
            <strong>Liquidation and custody</strong>
            <p>
              At 65% LTV, a liquidator can repay the debt and take collateral
              with a 5% bonus. Oracle errors, vault delays and signer collusion
              can cause losses. Deposits and payouts can be linked publicly.
            </p>
            <p className="note">
              {fresh
                ? "Reference from " +
                  fresh.venues.join(", ") +
                  " at " +
                  new Date(fresh.time).toISOString().slice(11, 19) +
                  " UTC."
                : "Reference price unavailable or stale. New plans paused."}{" "}
              The contract uses separate on-chain price reports.
            </p>
            {pool && (
              <a
                className="link"
                href={"https://bscscan.com/address/" + pool.address}
                target="_blank"
                rel="noreferrer"
              >
                Pool {pool.address} <ArrowUpRight size={15} />
              </a>
            )}
          </section>
        </div>
      </div>
      <details className="poolOther">
        <summary>Other loan tools</summary>
        <div className="flex">
          <a className="link" href="/trial">
            Omni Bridge trial
          </a>
          <a className="link" href="/bridge">
            ZECNB Bridge testnet
          </a>
        </div>
      </details>
    </main>
  );
}
