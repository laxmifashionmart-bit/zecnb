"use client";
import { useState, useEffect, useRef } from "react";
import { getAddress, isHash, zeroHash, type Address, type Hex } from "viem";
import { LockKeyhole, Wallet, ArrowRight, Landmark } from "lucide-react";
import { connectPool, zaccount, type Session } from "@/adapters/pool-wallet";
import {
  title,
  inspect,
  origin,
  prepare,
  submit,
  verifyCall,
  fmt,
  zfmt,
  type Action,
  type Review,
  type View,
} from "@/adapters/custody-wallet";
import { terms, cent, ceiling, instance } from "@/domain/custody";
import { hashOf, zAddress } from "@/domain/vault";
import { ensure, parse } from "@/domain/amount";
import "../borrow/loan.css";
import "./custody.css";
type Entry = {
  action: Action;
  who: Address;
  to: string;
  data?: Hex;
  id?: string;
  status?: string;
  amount?: string;
};
const stages = [
  "No loan",
  "Liquidity reserved",
  "Deposit reported",
  "USDT borrowed",
  "ZEC return due",
  "Return authorized",
  "Closed",
  "Cancelled or expired",
];
const journal = (o: Address, p: Address) => "zecnb:custody:1:" + o + ":" + p;
const recent = (o: Address) => "zecnb:custody:pool:" + o;
function read(o: Address, p: Address): Entry[] {
  return JSON.parse(localStorage.getItem(journal(o, p)) || "[]");
}
function row(k: string, val: string) {
  return (
    <div className="split">
      <span>{k}</span>
      <strong>{val}</strong>
    </div>
  );
}
function error(e: unknown) {
  const err = e as { code?: number; message?: string };
  return err?.code === 4001
    ? "Request rejected in NoirWallet. No retry was sent."
    : err?.message && err.message.length < 190
      ? err.message
      : "Could not verify this step. Check your account, network and wallet history before proceeding.";
}
export default function Custody() {
  const [s, S] = useState<Session>(),
    [v, V] = useState<View>(),
    [p, P] = useState<Review>(),
    [busy, B] = useState(false),
    [msg, M] = useState(""),
    [log, L] = useState<Entry[]>([]),
    [pool, A] = useState(""),
    [user, U] = useState(""),
    [amount, N] = useState("2"),
    [draw, setDraw] = useState("0.25"),
    [tx, T] = useState(""),
    [hash, H] = useState(""),
    [ack, K] = useState(false),
    [mode, F] = useState<"lend" | "borrow" | "desk">("borrow");
  const busyRef = useRef(false),
    epoch = useRef(0);
  const admin = v?.live && v.desk === s?.owner;
  const last = log.at(-1),
    pending = last?.data && !last.status ? last : undefined;
  const who = v?.who;
  function reset() {
    epoch.current++;
    S(undefined);
    V(undefined);
    P(undefined);
    A("");
    L([]);
    K(false);
    T("");
    H("");
    U("");
    F("borrow");
    M("Wallet changed. Reconnect to load the correct position.");
  }
  useEffect(() => {
    if (!s) return;
    const providers = [s.p, s.zc],
      events = ["accountsChanged", "chainChanged", "disconnect"];
    for (const x of providers)
      for (const event of events) x?.on?.(event, reset);
    function sync(e: StorageEvent) {
      if (!e.key || e.key.startsWith("zecnb:custody:")) reset();
    }
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("storage", sync);
      for (const x of providers)
        for (const event of events) x?.removeListener?.(event, reset);
    };
  }, [s]);
  async function run(task: (check: () => void) => Promise<void>) {
    if (busyRef.current) return;
    const n = epoch.current;
    busyRef.current = true;
    B(true);
    M("");
    P(undefined);
    K(false);
    try {
      origin();
      await task(() =>
        ensure(n === epoch.current, "Wallet changed. Reconnect."),
      );
    } catch (e) {
      M(error(e));
    } finally {
      busyRef.current = false;
      B(false);
    }
  }
  async function load(
    session: Session,
    address: Address,
    target: Address,
    check: () => void,
    create = false,
  ) {
    const current = await inspect(session, address, target);
    check();
    ensure(
      current.live ||
        create ||
        read(session.owner, address).some((e) => e.action === "create"),
      "No verified custody contract at this address.",
    );
    const entries = read(session.owner, address);
    localStorage.setItem(recent(session.owner), address);
    L(entries);
    V(current);
    A(address);
    H("");
    T(
      entries.findLast(
        (e) =>
          e.who === target &&
          e.action === (session.owner === target ? "deposit" : "return"),
      )?.id || "",
    );
  }
  const connect = () =>
    run(async (check) => {
      const session = await connectPool();
      check();
      S(session);
      const previous = localStorage.getItem(recent(session.owner));
      if (previous) {
        A(previous);
        await load(session, getAddress(previous), session.owner, check);
      }
    });
  function openPool(create = false) {
    return run(async (check) => {
      ensure(s);
      let address: Address;
      if (create) {
        const zec = await zaccount(s, true);
        address = instance(s.owner, hashOf(zec, "return")).pool;
      } else address = getAddress(pool.trim());
      await load(s, address, s.owner, check, create);
      if (create) F("desk");
    });
  }
  function save(entries: Entry[]) {
    ensure(s && v);
    localStorage.setItem(journal(s.owner, v.pool), JSON.stringify(entries));
    L(entries);
  }
  function review(a: Action) {
    return run(async (check) => {
      ensure(s && v && !pending);
      const value = ["invite", "remove"].includes(a)
        ? user
        : a === "supply"
          ? amount
          : a === "reserve"
            ? draw
            : tx;
      const r = await prepare(s, {
        pool: v.pool,
        who: v.who,
        action: a,
        value,
      });
      check();
      P(r);
    });
  }
  const confirm = () =>
    run(async (check) => {
      ensure(s && v && p && ack && navigator.locks);
      await navigator.locks.request(
        journal(s.owner, v.pool),
        { ifAvailable: true },
        async (lock) => {
          const unchanged = () => {
            check();
            ensure(
              lock &&
                JSON.stringify(read(s.owner, v.pool)) === JSON.stringify(log) &&
                !pending,
              "Journal changed. Refresh and check both histories.",
            );
          };
          unchanged();
          const e: Entry = {
            action: p.input.action,
            who: p.input.who,
            to: p.to,
            data: p.data,
            amount: p.amount?.toString(),
          };
          if (!p.data)
            ensure(
              permit(p.input.action),
              "One-time request already used. Recover the ID from Noir.",
            );
          let marked = false;
          try {
            const id = await submit(s, p, () => {
              unchanged();
              save([...log, e]);
              marked = true;
            });
            check();
            ensure(
              JSON.stringify(read(s.owner, v.pool)) ===
                JSON.stringify([...log, e]),
              "Journal changed. Check Noir history.",
            );
            save([
              ...log,
              { ...e, id, status: p.data ? undefined : "submitted" },
            ]);
            if (!p.data) T(id);
            M(
              p.data
                ? "Submitted to BSC. Check settlement before continuing."
                : "Zcash request sent once. Save the ID and wait for 24 confirmations. Never resend.",
            );
          } catch (err) {
            if (
              marked &&
              (err as { code?: number }).code === 4001 &&
              JSON.stringify(read(s.owner, v.pool)) ===
                JSON.stringify([...log, e])
            )
              save(log);
            throw err;
          }
        },
      );
    });
  const verify = () =>
    run(async (check) => {
      ensure(s && pending?.data && v);
      const id = pending.id || hash.trim();
      ensure(isHash(id), "Enter the BSC transaction hash from Noir.");
      const status = await verifyCall(
        s,
        id,
        getAddress(pending.to),
        pending.data,
      );
      check();
      ensure(JSON.stringify(read(s.owner, v.pool)) === JSON.stringify(log));
      save([...log.slice(0, -1), { ...pending, status, id }]);
      await load(s, v.pool, pending.who, check);
      M(
        status === "success"
          ? "BSC settlement verified."
          : "Reverted on BSC. Review the cause.",
      );
    });
  function permit(a: Action) {
    return (
      log.some(
        (e) =>
          e.who === who &&
          e.action === (a === "deposit" ? "reserve" : "beginReturn") &&
          e.status === "success",
      ) && !log.some((e) => e.who === who && e.action === a)
    );
  }
  function action(a: Action, disabled = false) {
    return (
      <button
        className={
          "btn " +
          (["cancel", "remove", "pause", "revoke", "correct"].includes(a)
            ? "secondary"
            : "")
        }
        disabled={busy || disabled}
        onClick={() => review(a)}
      >
        Review {title[a]}
      </button>
    );
  }
  function exportJournal() {
    if (!v || !s) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              scope:
                "ZECNB custody · mainnet · private journal, check both chains",
              chain: 56,
              account: s.owner,
              pool: v.pool,
              position: v,
              entries: log,
            },
            (_, n) => (typeof n === "bigint" ? String(n) : n),
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    link.download = "zecnb-custody-" + s.owner.slice(-4) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const input = (
    name: string,
    value: string,
    update: (value: string) => void,
    placeholder = "",
  ) => (
    <label>
      {name}
      <input
        spellCheck={false}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        disabled={busy}
        onChange={(e) => update(e.target.value)}
      />
    </label>
  );
  const txInput = input(
    "Zcash transaction ID",
    tx,
    T,
    "64 characters from NoirWallet",
  );
  const limit = v?.live ? v.limit : 0n;
  const quoted = /^(0|[1-9]\d?)(\.\d{1,2})?$/.test(draw)
    ? parse(draw, 18, true)
    : 0n;
  const { principal, due, interest, lenderYield } = terms(
    v?.live && v.stage !== 0 ? v.principal : quoted <= ceiling ? quoted : 0n,
  );
  const position = v?.live && v.stage !== 0 && (
    <div className="stack position">
      {row("Loan", stages[v.stage])}
      {row("Principal", fmt(v.principal) + " USDT")}
      {row("Collateral", zfmt(v.amount) + " ZEC")}
      {row("Debt", v.stage === 3 ? fmt(due) + " USDT" : "0 USDT")}
      {[1, 2, 3].includes(v.stage) &&
        row(
          v.stage === 3 ? "Repay by" : "Offer ends",
          new Date(Number(v.until) * 1000).toUTCString(),
        )}
      <span>Return address</span>
      <code>{zAddress(v.recipient, "return")}</code>
      {v.deposit !== zeroHash && (
        <>
          <span>Reported deposit</span>
          <code>{v.deposit.slice(2)}</code>
        </>
      )}
      {v.payout !== zeroHash && (
        <>
          <span>Returned ZEC · verify in Noir</span>
          <code>{v.payout.slice(2)}</code>
        </>
      )}
    </div>
  );
  return (
    <main className="wrap page stack loan custody">
      <div className="flex spread">
        <span className="badge">BNB Smart Chain · Mainnet</span>
        <a className="link" href="/borrow">
          All loan options
        </a>
      </div>
      <section className="custHead">
        <div>
          <span>PRIVATE PILOT · REAL FUNDS</span>
          <h1>Borrow against native ZEC</h1>
          <p>
            Deposit native ZEC with the custodian and borrow from the funded
            USDT vault on BNB Chain. Repay to get your ZEC back through
            NoirWallet.
          </p>
        </div>
      </section>
      <section className="loanStats">
        {[
          [
            "Available to borrow",
            v?.live ? fmt(limit) + " USDT" : "Load vault",
          ],
          ["Maximum LTV", "40%"],
          ["Fixed term", "7 days"],
          ["Vault cap", "2 USDT"],
        ].map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      <div className="summary">
        <LockKeyhole size={19} />
        Own funds only. The custodian can lose or withhold ZEC. Transparent
        addresses and transaction IDs link both chains publicly. The unaudited
        pool cannot force a Zcash refund or prevent default.
      </div>
      <div className="loanCols">
        <section className="box stack">
          <h2 className="flex">
            <Wallet size={21} /> {s ? "Your wallet" : "Open a pool"}
          </h2>
          {!s ? (
            <>
              <p>
                Use an invited NoirWallet account with BNB for gas. The
                custodian creates the pool once and shares its BSC address with
                participants. Never continue through a wallet security warning.
              </p>
              <button className="btn" onClick={connect} disabled={busy}>
                Connect NoirWallet <ArrowRight size={18} />
              </button>
            </>
          ) : (
            <>
              <code>{s.owner}</code>
              {!v ? (
                <>
                  {input("Verified pool address", pool, A, "0x…")}
                  <button
                    className="btn"
                    disabled={busy || !pool}
                    onClick={() => openPool()}
                  >
                    Load existing pool
                  </button>
                  <button
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => openPool(true)}
                  >
                    Set up as custodian
                  </button>
                  <p>
                    Only the custodian needs setup. Choose a dedicated account
                    with a fresh transparent Zcash address. Do not share it
                    between pools.
                  </p>
                </>
              ) : (
                <>
                  <span>
                    Pool address {v.live ? "· code verified" : "· predicted"}
                  </span>
                  <code>{v.pool}</code>
                  {row("BNB for gas", fmt(v.bnb))}
                  {row("USDT balance", fmt(v.balance))}
                  {pending ? (
                    <>
                      <strong>Pending · {title[pending.action]}</strong>
                      {pending.id ? (
                        <code>{pending.id}</code>
                      ) : (
                        input("Recover the BSC hash from Noir", hash, H)
                      )}
                      <button className="btn" onClick={verify} disabled={busy}>
                        Check settlement
                      </button>
                      <p>
                        Do not repeat a pending request. Check the transaction
                        history on BSC first.
                      </p>
                    </>
                  ) : p ? (
                    <div className="stack reviewBox">
                      <h2>{p.label}</h2>
                      <p>{p.summary}</p>
                      <span>Destination</span>
                      <code>{p.to}</code>
                      {p.reference &&
                        row(
                          "Reference",
                          p.reference.toFixed(2) + " USDT / ZEC",
                        )}
                      {row(
                        "Fee estimate",
                        p.data ? fmt(p.cost) + " BNB" : zfmt(p.cost) + " ZEC",
                      )}
                      {p.data && (
                        <details>
                          <summary>Exact calldata · 0 BNB value</summary>
                          <code>{p.data}</code>
                        </details>
                      )}
                      <label>
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => K(e.target.checked)}
                        />{" "}
                        I checked the accounts, amount and fees.{" "}
                        {["release", "beginReturn", "close"].includes(
                          p.input.action,
                        )
                          ? "I independently verified the Zcash payment in NoirWallet."
                          : !p.data
                            ? "I have never sent this payment."
                            : "I understand this uses real funds."}
                      </label>
                      <button
                        className="btn"
                        disabled={busy || !ack}
                        onClick={confirm}
                      >
                        Confirm in NoirWallet
                      </button>
                      <button className="link" onClick={() => P(undefined)}>
                        Cancel review
                      </button>
                    </div>
                  ) : !v.live ? (
                    <>
                      <p>
                        One-time deployment of the fixed BSC pool. No ZEC or
                        USDT is sent during deployment. Only invite accounts you
                        control for this test.
                      </p>
                      {action("create")}
                    </>
                  ) : (
                    <>
                      <div className="poolTabs">
                        {(["lend", "borrow", "desk"] as const).map((f) => (
                          <button
                            key={f}
                            disabled={busy}
                            aria-pressed={mode === f}
                            onClick={() => {
                              F(f);
                              if (v.who !== s.owner)
                                void run((check) =>
                                  load(s, v.pool, s.owner, check),
                                );
                            }}
                          >
                            {f === "desk"
                              ? "Custodian"
                              : f === "lend"
                                ? "Supply"
                                : "Borrow"}
                          </button>
                        ))}
                      </div>
                      {!v.member && (
                        <p>
                          New activity requires a custodian invitation. Existing
                          repayment and withdrawal rights remain available.
                        </p>
                      )}
                      {v.paused && (
                        <p>New lending is paused. Exits remain available.</p>
                      )}
                      {mode === "lend" ? (
                        <>
                          {row("Your claim", fmt(v.claim) + " USDT")}
                          {row("Available now", fmt(v.withdraw) + " USDT")}
                          {v.member && (
                            <>
                              {input("Supply USDT", amount, N)}
                              {action(
                                "supply",
                                v.paused || v.lent + v.reserved > 0n,
                              )}
                            </>
                          )}
                          {v.lent + v.reserved > 0n && (
                            <p>
                              New deposits reopen once all reservations and
                              loans are settled.
                            </p>
                          )}
                          {v.withdraw > 0n && action("redeem")}
                          <p>
                            Withdrawals are limited to idle cash. Your share
                            earns interest only on loans repaid. Borrower
                            default can lock principal.
                          </p>
                        </>
                      ) : mode === "borrow" ? (
                        admin ? (
                          <p>
                            The custodian can supply liquidity. Use a different
                            invited NoirWallet account to borrow.
                          </p>
                        ) : (
                          <>
                            {position}
                            {v.stage === 0 && (
                              <>
                                {input("Borrow USDT", draw, setDraw)}
                                <button
                                  className="btn"
                                  disabled={busy || !limit}
                                  onClick={() => setDraw(fmt(limit))}
                                >
                                  Use max · {fmt(limit)} USDT
                                </button>
                                {quoted < cent || quoted > limit ? (
                                  <p role="alert">
                                    {!limit
                                      ? "No USDT available. Wait for funding or repayment."
                                      : "Enter 0.01 to " +
                                        fmt(limit) +
                                        " USDT, in cents."}
                                  </p>
                                ) : (
                                  <>
                                    <p>
                                      Reserve {fmt(quoted)} USDT for 24 hours.
                                      Review the exact ZEC deposit before
                                      signing. The quote targets 35% LTV, with a
                                      40% maximum.
                                    </p>
                                    {row("Repay in 7 days", fmt(due) + " USDT")}
                                    <p>
                                      Keep {fmt(interest)} USDT for interest,
                                      plus BNB and ZEC for fees. Send ZEC only
                                      after settlement.
                                    </p>
                                  </>
                                )}
                                {action(
                                  "reserve",
                                  !v.member ||
                                    v.paused ||
                                    quoted < cent ||
                                    quoted > limit ||
                                    v.count >= 32n,
                                )}
                              </>
                            )}
                            {[1, 7].includes(v.stage) && (
                              <>
                                {v.stage === 1 &&
                                  permit("deposit") &&
                                  action(
                                    "deposit",
                                    v.paused ||
                                      !v.member ||
                                      v.until <= v.now + 7200n,
                                  )}
                                <p>
                                  Already sent ZEC? Wait for 24 confirmations
                                  and report the transaction ID. Do not send
                                  twice. Late deposits require a refund.
                                </p>
                                {txInput}
                                {action("report", !tx)}
                                {v.stage === 1 && action("cancel")}
                              </>
                            )}
                            {v.stage === 2 && (
                              <>
                                <p>
                                  Awaiting custodian verification and payment to
                                  this wallet.
                                </p>
                                {action("cancel")}
                              </>
                            )}
                            {(v.stage === 2 ||
                              (v.stage === 4 && !v.released)) && (
                              <details>
                                <summary>
                                  Correct an erroneous deposit ID
                                </summary>
                                {txInput}
                                {action("correct", !tx)}
                              </details>
                            )}
                            {v.stage === 3 && action("repay")}
                            {[4, 5].includes(v.stage) && (
                              <p>
                                Custodian action required to return your ZEC.
                                Check NoirWallet before requesting help.
                              </p>
                            )}
                          </>
                        )
                      ) : !admin ? (
                        <p>
                          Only the verified custodian can approve participants
                          and release funds.
                        </p>
                      ) : (
                        <>
                          {input("Participant BSC address", user, U, "0x…")}
                          <div className="flex">
                            {action("invite", !user)}
                            {action("remove", !user)}
                          </div>
                          <label>
                            Borrower queue
                            <select
                              disabled={busy}
                              value={v.who}
                              onChange={(e) => {
                                const selected = getAddress(e.target.value);
                                void run((check) =>
                                  load(s, v.pool, selected, check),
                                );
                              }}
                            >
                              <option value={s.owner}>
                                Choose a borrower ({v.list.length})
                              </option>
                              {v.list.map((addr) => (
                                <option key={addr} value={addr}>
                                  {addr}
                                </option>
                              ))}
                            </select>
                          </label>
                          {position}
                          {v.stage === 2 &&
                            action(
                              "release",
                              v.paused || v.until <= v.now + 120n,
                            )}
                          {[1, 2].includes(v.stage) && action("cancel")}
                          {v.stage === 4 && action("beginReturn")}
                          {v.stage === 5 && (
                            <>
                              {permit("return") && action("return")}
                              <p>
                                Return once, then verify after 24 confirmations.
                                Recover the ID from Noir if this browser did not
                                initiate the return.
                              </p>
                              {txInput}
                              {action("close", !tx)}
                            </>
                          )}
                          {row("Uncollected spread", fmt(v.fees) + " USDT")}
                          {v.fees > 0n && action("collect")}
                          {action(v.paused ? "resume" : "pause")}
                        </>
                      )}
                      {v.allowance > 0n && (
                        <>
                          {row("USDT allowance", fmt(v.allowance))}
                          {action("revoke")}
                        </>
                      )}
                    </>
                  )}
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() =>
                      run((check) => load(s, v.pool, v.who, check))
                    }
                  >
                    Refresh finalized state
                  </button>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={exportJournal}
                  >
                    Export private journal
                  </button>
                  {!pending && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        V(undefined);
                        P(undefined);
                        A("");
                        L([]);
                        M("");
                      }}
                    >
                      Change pool
                    </button>
                  )}
                </>
              )}
              <button className="link" onClick={reset} disabled={busy}>
                Disconnect / switch account
              </button>
            </>
          )}
          <p className="notice" role="status">
            {busy ? "Checking NoirWallet and chain state…" : msg}
          </p>
        </section>
        <aside className="box stack">
          <h2 className="flex">
            <Landmark size={20} /> {v?.live ? "Pool balances" : "Loan terms"}
          </h2>
          {v?.live && (
            <>
              {row("Available", fmt(v.cash - v.reserved) + " USDT")}
              {row("Reserved", fmt(v.reserved) + " USDT")}
              {row("Lent", fmt(v.lent) + " USDT")}
              <span>Custodian · verify independently</span>
              <code>{v.desk}</code>
              <span>Zcash vault · never send manually</span>
              <code>{zAddress(v.vault, "return")}</code>
              <hr />
            </>
          )}
          {row(
            v?.live && v.stage !== 0 ? "Principal" : "Example loan",
            fmt(principal) + " USDT",
          )}
          {row("Borrower interest · 12% APR", fmt(interest))}
          {row("Repayment", fmt(due) + " USDT")}
          {row("Lender share · 8% APR basis", fmt(lenderYield))}
          {row("Custodian spread", fmt(interest - lenderYield))}
          <p>
            Interest is fixed for seven days, even if repaid early. Lenders
            split the lender share in proportion to pool ownership. Returns
            depend on actual lending and repayment.
          </p>
          <p>
            Collateral stays with the custodian until repayment. The recipient
            receives the deposit less the Zcash network fee. Late repayment
            stays open. This pilot has no automatic liquidation or default
            insurance.
          </p>
          <p>
            One loan per borrower and up to 32 reservations per pool. ZEC prices
            are checked before opening and disbursing a loan. Blockchair
            verifies transparent outputs. The custodian must independently check
            NoirWallet.
          </p>
          <details>
            <summary>How settlement works</summary>
            <p>
              Supply USDT and reserve liquidity on BSC. Send native ZEC once and
              report its ID. After verification, the custodian releases USDT to
              that borrower. Repay in USDT. The custodian then signs the ZEC
              return. The public transaction history and local journal can link
              your addresses.
            </p>
          </details>
        </aside>
      </div>
    </main>
  );
}
