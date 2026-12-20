"use client";
import { useEffect, useRef, useState } from "react";
import { formatUnits, getAddress, isHash, type Hex } from "viem";
import { Wallet, ShieldAlert } from "lucide-react";
import { connectPool, type Session, type Source } from "@/adapters/pool-wallet";
import {
  prepare,
  confirmTrial,
  checkTrial,
  inspect,
  verifyTrialCall,
  readPosition,
  status,
  type Plan,
} from "@/adapters/trial-wallet";
import {
  labels,
  pair,
  deposit,
  wrapped,
  minimum,
  type Position,
  type Action,
} from "@/domain/trial";
import { ensure } from "@/domain/amount";
import { allowTrial } from "@/domain/trial-origin";
import { USDT } from "@/domain/registry";
import "../borrow/loan.css";
import "./trial.css";
type Entry = {
  action: Action;
  label: string;
  to: string;
  data?: Hex;
  id?: string;
  settled?: string;
  time: string;
  refund?: string;
};
const cache = "zecnb:trial:1:";
const states = [
  "Ready to supply",
  "Offer funded",
  "Loan active",
  "Repaid",
  "Default claimed",
];
const d = (x: bigint) => formatUnits(x, 18),
  z = (x: bigint) => formatUnits(x, 8);
const date = (x: bigint) => new Date(Number(x) * 1000).toUTCString();
function row(key: string, value: string) {
  return (
    <div className="split">
      <span>{key}</span>
      <strong>{value}</strong>
    </div>
  );
}
function loanState(v: Position) {
  if (v.state === -1) return "Undeployed";
  if (v.state === 1 && v.now >= v.expiry) return "Offer expired · undrawn";
  return states[v.state];
}
function ReadOnlyPosition({ v }: { v: Position }) {
  const borrower = v.account === v.party.borrower;
  const who = borrower ? "Borrower" : "Lender";
  return (
    <div className="trialSnapshot stack" role="status">
      <strong>Read only · wallet disconnected</strong>
      {row("Loan", loanState(v))}
      {v.state === 1 &&
        row(v.now >= v.expiry ? "Offer ended" : "Offer ends", date(v.expiry))}
      {v.state === 2 && row("Repay by", date(v.expiry))}
      {row("Debt", v.state === 2 ? "0.50075 USDT" : "0 USDT")}
      {row("Locked ZEC", v.state === 2 ? z(v.pledged) : "0")}
      {row(who + " BNB", d(v.bnb))}
      {row(who + " USDT", d(v.usdt))}
      {row(who + " USDT allowance", d(v.stableApproval))}
      {borrower && (
        <>
          {row("Borrower Omni ZEC", z(v.zec))}
          {row("Borrower ZEC allowance", z(v.zecApproval))}
          {v.state === 1 && (
            <p>
              {v.zec < minimum
                ? "Below the 0.0025 Omni ZEC minimum. If you already sent ZEC, track the original deposit. Do not resend."
                : "A balance alone cannot prove delivery. Verify the mint in the borrower’s BSC transaction history."}
            </p>
          )}
        </>
      )}
      {v.state === 1 && v.expiry <= v.now + 120n && (
        <p>
          The borrowing window has closed. The lender can recover the undrawn
          USDT. The bridge transfer is separate.
        </p>
      )}
      {row("Finalized at", date(v.now))}
      <span>Loan contract · never send directly</span>
      <code>{v.party.address}</code>
    </div>
  );
}
function Desk({
  s,
  v: initial,
  disconnect,
}: {
  s: Session;
  v: Position;
  disconnect: () => void;
}) {
  const [v, V] = useState(initial),
    [plan, P] = useState<Plan>(),
    [message, M] = useState(""),
    [busy, B] = useState(false),
    [ack, A] = useState(false),
    [source, F] = useState<Source>("transparent"),
    [hash, H] = useState("");
  const { party, account } = v;
  const key = cache + party.address + ":" + account;
  const read = (): Entry[] => JSON.parse(localStorage.getItem(key) || "[]");
  const [list, L] = useState(read);
  const active = useRef(true),
    guard = useRef(false);
  const last = list.at(-1),
    pending = last && !last.settled ? last : undefined,
    lend = account === party.lender;
  useEffect(() => {
    active.current = true;
    function sync(e: StorageEvent) {
      if (!e.key || e.key === key) {
        P(undefined);
        L(JSON.parse(localStorage.getItem(key) || "[]"));
      }
    }
    window.addEventListener("storage", sync);
    return () => {
      active.current = false;
      window.removeEventListener("storage", sync);
    };
  }, [key]);
  function save(entries: Entry[]) {
    localStorage.setItem(key, JSON.stringify(entries));
    L(entries);
  }
  async function run(task: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    B(true);
    M("");
    try {
      await task();
    } catch (err) {
      const e = err as Error & { code?: number };
      M(
        e.code === 4001
          ? "Noir request cancelled."
          : e.message && e.message.length < 170
            ? e.message
            : "Check Noir, RPC, gas and loan state. Check Activity before retrying.",
      );
    } finally {
      guard.current = false;
      B(false);
    }
  }
  async function refresh() {
    P(undefined);
    V(await inspect(s, party));
  }
  function review(action: Action) {
    return (
      <button
        key={action}
        disabled={busy}
        className={
          "btn " +
          (["revokeZ", "revokeU", "exit", "cancel", "claim"].includes(action)
            ? "secondary"
            : "")
        }
        onClick={() =>
          run(async () => {
            A(false);
            P(undefined);
            const p = await prepare(s, party, action, source);
            V(p.v);
            P(p);
          })
        }
      >
        Review {labels[action].toLowerCase()}
      </button>
    );
  }
  async function confirm() {
    ensure(ack && plan && navigator.locks && active.current);
    P(undefined);
    A(false);
    await navigator.locks.request(
      cache + account,
      { ifAvailable: true },
      async (lock) => {
        ensure(
          lock && JSON.stringify(read()) === JSON.stringify(list) && !pending,
          "Recheck pending requests in this browser.",
        );
        const record: Entry = {
          action: plan.action,
          label: plan.label,
          to: plan.to,
          data: plan.data,
          time: new Date().toISOString(),
          refund: plan.refund,
        };
        let marked = false;
        try {
          const id = await confirmTrial(s, plan, () => {
            ensure(
              active.current && JSON.stringify(read()) === JSON.stringify(list),
              "State changed. Reconnect.",
            );
            save([...list, record]);
            marked = true;
          });
          save([...list, { ...record, id }]);
          M("Submitted. Check finality before the next step.");
        } catch (e) {
          if (marked && (e as { code: number }).code === 4001) save(list);
          throw e;
        }
      },
    );
  }
  async function check() {
    ensure(pending && JSON.stringify(read()) === JSON.stringify(list));
    const id = pending.id || hash.trim();
    let settled = "";
    if (pending.data) {
      ensure(isHash(id), "Enter the BSC transaction hash.");
      settled = await verifyTrialCall(
        s,
        id,
        getAddress(pending.to),
        pending.data,
      );
    } else {
      ensure(
        /^[a-fA-F0-9]{64}$/.test(id),
        "Enter the native Zcash transaction ID.",
      );
      const latest = await inspect(s, party);
      ensure(
        latest.zec >= 100000n,
        "Waiting for Omni ZEC on BSC. Do not send a second deposit. Check bridge status.",
      );
      settled =
        "Wrapped balance observed. Confirm the mint in your BSC history.";
    }
    ensure(JSON.stringify(read()) === JSON.stringify(list));
    save([...list.slice(0, -1), { ...pending, id, settled }]);
    H("");
    await refresh();
    M(
      settled === "success"
        ? "BSC transaction finalized. Review the next action."
        : settled,
    );
  }
  const activeLoan = v.state === 2,
    ready = v.state === 1 && v.now + 120n < v.expiry;
  const actions: Action[] = [];
  if (lend) {
    if (v.state === -1) actions.push("deploy");
    if (v.state === 0) actions.push("fund");
    if (v.state === 1) actions.push("cancel");
    if (activeLoan && v.now > v.expiry + 172800n) actions.push("claim");
  } else {
    if (
      ready &&
      v.expiry > v.now + 3600n &&
      !v.zec &&
      !list.some((e) => e.action === "bridge")
    )
      actions.push("bridge");
    if (ready && v.zec >= minimum) actions.push("draw");
    if (activeLoan) actions.push("repay");
  }
  if (v.zec >= 100000n) actions.push("exit");
  if (v.zecApproval) actions.push("revokeZ");
  if (v.stableApproval) actions.push("revokeU");
  function exportFile() {
    const a = document.createElement("a");
    a.download = "zecnb-trial-journal.json";
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              scope:
                "Local wallet journal. Verify hashes on their respective chains.",
              chain: 56,
              lender: party.lender,
              borrower: party.borrower,
              loan: party.address,
              account,
              list,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const bridgeEntry = [...list]
    .reverse()
    .find((e) => e.id && (e.action === "bridge" || e.action === "exit"));
  return (
    <div className="loanCols">
      <section className="stack box">
        <div className="flex spread">
          <h2>{lend ? "Lender" : "Borrower"}</h2>
          <button className="link" disabled={busy} onClick={disconnect}>
            Switch account
          </button>
        </div>
        <code>{account}</code>
        {row("Loan", loanState(v))}
        {row("Wallet USDT", d(v.usdt))}
        {row("Wallet BNB", d(v.bnb))}
        {row("Wallet Omni ZEC", z(v.zec))}
        {row("Locked ZEC", activeLoan ? z(v.pledged) : "0")}
        {row("Debt", activeLoan ? "0.50075 USDT" : "0 USDT")}
        {v.state === 1 &&
          row(v.now >= v.expiry ? "Offer ended" : "Offer ends", date(v.expiry))}
        {activeLoan && (
          <>
            {row("Repay by", date(v.expiry))}
            {row("Lender can claim after", date(v.expiry + 172800n))}
          </>
        )}
        {row("USDT allowance", d(v.stableApproval))}
        {row("ZEC allowance", z(v.zecApproval))}
        <button disabled={busy} className="link" onClick={() => run(refresh)}>
          Refresh finalized balances
        </button>
        <details>
          <summary>Loan addresses</summary>
          <p>Lender</p>
          <code>{party.lender}</code>
          <p>Borrower</p>
          <code>{party.borrower}</code>
          <p>Deterministic loan contract</p>
          <code>{party.address}</code>
          <p>Never transfer to the contract manually.</p>
        </details>
      </section>
      <section className="stack box">
        <h2>
          {pending
            ? "Check settlement"
            : plan
              ? "Confirm details"
              : "Next action"}
        </h2>
        {pending ? (
          <>
            <strong>{pending.label}</strong>
            <p>Check Activity. Do not repeat the payment.</p>
            {pending.id ? (
              <code>{pending.id}</code>
            ) : (
              <label>
                Transaction ID from Noir
                <input
                  className="addr"
                  value={hash}
                  onChange={(e) => H(e.target.value)}
                />
              </label>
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
                      "Clear only after verifying no transaction was signed or broadcast in Noir and both chain histories.",
                    ) &&
                    JSON.stringify(read()) === JSON.stringify(list)
                  )
                    save(list.slice(0, -1));
                }}
              >
                I verified nothing was sent
              </button>
            )}
          </>
        ) : plan ? (
          <>
            <strong>{plan.label}</strong>
            <p>
              {plan.data
                ? "BSC 56 · 0 BNB value"
                : "Zcash mainnet · " + source + " funds"}{" "}
              · {plan.to}
            </p>
            {plan.price && row("Reference only", plan.price + " USDT per ZEC")}
            {plan.refund && (
              <p>
                Zcash refund or return address <code>{plan.refund}</code>
              </p>
            )}
            {plan.action === "bridge" && plan.q && (
              <>
                {row("Native deposit", "0.003 ZEC")}
                {row(
                  "Estimated Omni delivery",
                  z(
                    deposit - BigInt(plan.q.relay!) - BigInt(plan.q.depositFee),
                  ) + " ZEC",
                )}
                <p className="warn">
                  This transfer is irreversible. Relayers and NEAR signers are
                  required. Delay, shortfall or loss is possible even if the
                  offer expires. Check your refund address.
                </p>
              </>
            )}
            {plan.action === "draw" &&
              row(
                "Wrapped collateral",
                z(v.zec > deposit ? deposit : v.zec) + " ZEC",
              )}
            {plan.action === "exit" && plan.q && (
              <>
                {row(
                  "Wrapped ZEC to burn",
                  z(v.zec > deposit ? deposit : v.zec),
                )}
                {row(
                  "Estimated payout",
                  z(
                    (v.zec > deposit ? deposit : v.zec) -
                      BigInt(plan.q.gas) -
                      BigInt(plan.q.protocol),
                  ) + " ZEC",
                )}
                <p className="warn">
                  Burning is irreversible. The BSC receipt alone cannot confirm
                  native ZEC delivery. Check Noir Activity.
                </p>
              </>
            )}
            {row(
              plan.data ? "Max transaction fee" : "Estimated miner fee",
              plan.data ? d(plan.cost) + " BNB" : z(plan.cost) + " ZEC",
            )}
            {plan.data && (
              <details>
                <summary>Exact wallet call</summary>
                <code>{plan.data}</code>
              </details>
            )}
            <label>
              <input
                type="checkbox"
                checked={ack}
                disabled={busy}
                onChange={(e) => A(e.target.checked)}
              />{" "}
              I checked both accounts, the destination and fees. I accept bridge
              and collateral loss risk.
            </label>
            <button
              disabled={!ack || busy}
              className="btn"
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
          </>
        ) : (
          <>
            {actions.includes("bridge") && (
              <>
                <p>
                  Only start a new deposit if you have never sent ZEC for this
                  offer. Check Noir history first. This browser may be missing
                  earlier activity. Omni sees the transparent refund address and
                  BSC recipient. A shielded source cannot hide the loan.
                </p>
                <div className="poolTabs">
                  {(["transparent", "shielded"] as const).map((x) => (
                    <button
                      key={x}
                      aria-pressed={source === x}
                      disabled={busy}
                      onClick={() => F(x)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!actions.length && (
              <p>
                {activeLoan
                  ? "Waiting for repayment."
                  : ready
                    ? "Check the Omni delivery or switch to the borrower."
                    : "Check the loan state, refresh or switch accounts."}
              </p>
            )}
            {actions.map(review)}
          </>
        )}
        <p role="status">{busy ? "Checking chain and wallet…" : message}</p>
        {bridgeEntry && (
          <button
            className="link"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const result = await status(bridgeEntry.id!);
                M(
                  "Omni report · " +
                    result.status +
                    " " +
                    (result.recipient || "") +
                    " " +
                    (result.destination || "") +
                    ". Confirm receipt in your wallet.",
                );
              })
            }
          >
            Check latest bridge status
          </button>
        )}
        {list.length > 0 && (
          <details>
            <summary>Activity · {list.length}</summary>
            {list.map((e) => (
              <div key={e.time}>
                <p>
                  {e.label} · {e.settled || "pending"}
                </p>
                <code>{e.id}</code>
              </div>
            ))}
            <p>Export links both chains. Keep private.</p>
            <button className="link" onClick={exportFile}>
              Export wallet journal
            </button>
          </details>
        )}
      </section>
    </div>
  );
}
function BridgeLookup() {
  const [id, setId] = useState(""),
    [checking, setChecking] = useState(false),
    [message, setMessage] = useState("");
  async function check() {
    const tx = id.trim();
    if (!/^(0x)?[a-fA-F0-9]{64}$/.test(tx)) {
      setMessage(
        "Enter a 64-digit hexadecimal transaction ID. Include 0x for a BSC withdrawal.",
      );
      return;
    }
    setChecking(true);
    setMessage("");
    try {
      const r = await status(tx);
      setMessage(
        [r.status, r.recipient, r.destination].filter(Boolean).join(" · "),
      );
    } catch {
      setMessage(
        "Omni status unavailable. Keep your original transaction ID and retry the lookup. Do not resend.",
      );
    } finally {
      setChecking(false);
    }
  }
  return (
    <section className="box stack" id="bridge-status">
      <h2>Track an Omni transfer</h2>
      <p>
        Check a native ZEC deposit or a BSC withdrawal without connecting a
        wallet. The transaction ID is shared with Omni. Confirm delivery on the
        destination chain.
      </p>
      <label>
        Bridge transaction ID
        <input
          className="addr"
          autoComplete="off"
          spellCheck={false}
          value={id}
          maxLength={80}
          disabled={checking}
          onChange={(e) => {
            setId(e.target.value);
            setMessage("");
          }}
          placeholder="Zcash transaction ID or BSC hash"
        />
      </label>
      <button
        className="btn secondary"
        disabled={checking || !id.trim()}
        onClick={check}
      >
        {checking ? "Checking Omni…" : "Check bridge status"}
      </button>
      <div role="status" aria-live="polite">
        {message}
      </div>
      <details>
        <summary>Transfer taking longer than expected?</summary>
        <p>
          A Zcash confirmation does not prove delivery on BSC. Keep the original
          ID and wallet journal. Use the borrower lookup to check the wrapped
          balance. If the transfer stalls, contact Omni through its official
          developer support channel. Never share a seed phrase or sign a
          recovery request from a direct message.
        </p>
      </details>
    </section>
  );
}
const accountsKey = cache + "accounts";
export default function Trial() {
  const [s, S] = useState<Session>(),
    [position, V] = useState<Position>(),
    [lookup, showLookup] = useState<Position>(),
    [lender, L] = useState(""),
    [borrower, B] = useState(""),
    [error, M] = useState(""),
    [waiting, W] = useState(false),
    [enabled, T] = useState(false),
    [checking, setChecking] = useState(false),
    [preview, setPreview] = useState<Awaited<ReturnType<typeof checkTrial>>>(),
    [checkError, setCheckError] = useState("");
  useEffect(() => {
    T(allowTrial(location.origin));
    const fields = localStorage.getItem(accountsKey)?.split(",");
    if (fields?.length === 2) {
      L(fields[0]);
      B(fields[1]);
    }
  }, []);
  function reset() {
    S(undefined);
    V(undefined);
  }
  useEffect(() => {
    if (!s) return;
    const clear = () => {
      reset();
      M("Wallet changed. Reconnect the selected account.");
    };
    const events = ["accountsChanged", "chainChanged", "disconnect"];
    for (const p of [s.p, s.zc]) for (const e of events) p?.on?.(e, clear);
    return () => {
      for (const p of [s.p, s.zc])
        for (const e of events) p?.removeListener?.(e, clear);
    };
  }, [s]);
  async function preflight() {
    setChecking(true);
    setPreview(undefined);
    setCheckError("");
    try {
      setPreview(await checkTrial());
    } catch {
      setCheckError(
        "Could not confirm the bridge, fees or price floor. Stop before funding. Retry later. Existing loans can still be managed.",
      );
    } finally {
      setChecking(false);
    }
  }
  async function open(readOnly?: "lender" | "borrower") {
    if (!allowTrial(location.origin)) return;
    W(true);
    M("");
    try {
      showLookup(undefined);
      let p;
      try {
        p = pair(lender.trim(), borrower.trim());
      } catch {
        M(
          "Enter two different, valid BSC addresses. Check the full addresses and their checksums.",
        );
        return;
      }
      if (readOnly) {
        showLookup(await readPosition(p, p[readOnly]));
        return;
      }
      const session = await connectPool().catch((err) => {
        if (err?.code === 4001) throw Error("NoirWallet connection cancelled.");
        if (
          err?.message?.startsWith("Select BNB") ||
          err?.message?.startsWith("Open Noir")
        )
          throw err;
        throw Error(
          "NoirWallet account access failed. Unlock Noir, select BSC 56 and reconnect.",
        );
      });
      const v = await inspect(session, p);
      localStorage.setItem(accountsKey, [p.lender, p.borrower].join(","));
      S(session);
      V(v);
    } catch (err) {
      M(
        err instanceof Error && err.message.length < 130
          ? err.message
          : "Account or network verification failed. Check Noir access to the selected BSC account and retry.",
      );
    } finally {
      W(false);
    }
  }
  return (
    <main className="wrap page stack loan trial">
      <div className="flex spread">
        <span className="badge">BNB Smart Chain · Real funds</span>
        <a href="#bridge-status" className="link">
          Track existing transfer
        </a>
        <a href="/pool-demo" className="link">
          Try without funds
        </a>
      </div>
      <div>
        <h1>Borrow 0.50 USDT</h1>
        <p>
          One fixed loan between two NoirWallet accounts. Native ZEC goes
          through NEAR Omni Bridge. The loan locks the resulting wrapped ZEC on
          BSC.
        </p>
      </div>
      <section className="loanStats">
        {[
          ["Native deposit", "0.003 ZEC"],
          ["Fixed interest", "0.00075 USDT"],
          ["Repay within", "7 days"],
          ["Total due", "0.50075 USDT"],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </section>
      <div className="summary flex">
        <ShieldAlert color="var(--gold)" />
        <div>
          <strong>
            Experimental · unaudited · mainnet round trip unverified
          </strong>
          <p>
            Pay the full fixed fee even for early repayment. After 7 days plus
            48 hours, the lender can take all pledged ZEC. No automatic price
            liquidation. The lender risks the entire principal. A price check in
            the app cannot guarantee collateral value or redemption.
          </p>
        </div>
      </div>
      {s && position ? (
        <Desk
          key={position.party.address + s.owner}
          s={s}
          v={position}
          disconnect={reset}
        />
      ) : (
        <div className="loanCols">
          <section className="box stack">
            <h2>Two BSC accounts</h2>
            {enabled && (
              <>
                <button
                  className="btn secondary"
                  disabled={checking || waiting}
                  onClick={preflight}
                >
                  {checking ? "Checking current fees…" : "Check route and fees"}
                </button>
                <div role="status" aria-live="polite">
                  {checkError}
                  {preview && (
                    <>
                      {row("ZEC reference", preview.price.toFixed(2) + " USDT")}
                      {row(
                        "Estimated on BSC",
                        z(preview.incoming) + " wrapped ZEC",
                      )}
                      {row(
                        "Estimated return",
                        z(preview.returned) + " native ZEC",
                      )}
                      <p>
                        Sample quote at{" "}
                        {date(BigInt(Math.floor(preview.time / 1000)))} · BSC
                        block {preview.block}. Excludes miner fees and BNB gas.
                        Delivery is unverified.
                      </p>
                    </>
                  )}
                </div>
              </>
            )}
            <label>
              Lender address
              <input
                className="addr"
                value={lender}
                placeholder="0x…"
                autoComplete="off"
                disabled={waiting}
                onChange={(e) => {
                  showLookup(undefined);
                  L(e.target.value);
                }}
              />
            </label>
            <label>
              Borrower address
              <input
                className="addr"
                value={borrower}
                placeholder="0x…"
                autoComplete="off"
                disabled={waiting}
                onChange={(e) => {
                  showLookup(undefined);
                  B(e.target.value);
                }}
              />
            </label>
            <p>
              Use two accounts you control. Reconnect after switching in Noir.
              Addresses and pending actions are stored in this browser. Never
              paste keys. Checking balances or connecting sends public BSC
              addresses to BNB Chain RPC or PublicNode. No Zcash address is
              needed for this check.
            </p>
            <div className="trialChecks">
              {(["lender", "borrower"] as const).map((role) => (
                <button
                  key={role}
                  className="btn secondary"
                  disabled={waiting || !enabled || !lender || !borrower}
                  onClick={() => open(role)}
                >
                  Check {role} without wallet
                </button>
              ))}
            </div>
            {lookup && <ReadOnlyPosition v={lookup} />}
            {waiting && (
              <p role="status">Checking account and finalized BSC state…</p>
            )}
            <button
              className="btn"
              disabled={waiting || !enabled || !lender || !borrower}
              onClick={() => open()}
            >
              <Wallet size={17} />
              Connect NoirWallet
            </button>
            {!enabled && (
              <p>
                Mainnet testing requires https://zecnb.vercel.app/trial or your
                verified local build.
              </p>
            )}
          </section>
          <section className="box stack">
            <h2>Already sent ZEC?</h2>
            <p>
              Keep the same browser profile. Check the borrower balance without
              a wallet and{" "}
              <a className="link" href="#bridge-status">
                track your original transaction
              </a>
              . Do not deposit again.
            </p>
            <h2>How to test</h2>
            <p>
              1. Lender deploys the loan and supplies 0.50 USDT. Verify every
              approval, then review again to execute. The offer lasts 24 hours
              and can be cancelled until drawn.
            </p>
            <p>
              2. Borrower bridges 0.003 native ZEC once. Reserve Zcash fees,
              0.00075 USDT for interest and BNB for both accounts. Bridge fees
              are additional.
            </p>
            <p>
              3. Borrower approves 0.0025–0.003 wrapped ZEC and draws 0.50 USDT.
              Repay to unlock collateral. Request native payout separately and
              verify it in Noir.
            </p>
            <details>
              <summary>Asset contracts</summary>
              <p>Omni ZEC</p>
              <code>{wrapped}</code>
              <p>USDT</p>
              <code>{USDT}</code>
            </details>
          </section>
        </div>
      )}
      <p role="alert">{error}</p>
      <BridgeLookup />
    </main>
  );
}
