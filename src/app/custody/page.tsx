"use client";
import { useState, useEffect, useRef } from "react";
import { getAddress, isHash, zeroHash, type Address, type Hex } from "viem";
import { useSearchParams } from "next/navigation";
import {
  Wallet,
  ArrowRight,
  Landmark,
  ArrowUpRight,
  Check,
  Copy,
  ChevronDown,
  Clock3,
  RefreshCw,
  Download,
  LoaderCircle,
} from "lucide-react";
import { Progress, VaultRoute, ReviewPrivacy } from "./vault-guide";
import {
  type Handoff,
  checkAccount,
  nextAccount,
  shortAccount,
  loanSteps,
  lenderSteps,
} from "./journey";
import { PrivateFile } from "./loan-file";
import type { LoanFile } from "@/domain/private-loan";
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
import {
  terms,
  cent,
  ceiling,
  instance,
  proofId,
  type NativeReceipt,
} from "@/domain/custody";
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
  "Awaiting borrower receipt",
];
const journal = (o: Address, p: Address) => "zecnb:custody:1:" + o + ":" + p;
const recent = (o: Address, shielded: boolean) =>
  (shielded ? "zecnb:custody:v2:pool:" : "zecnb:custody:pool:") + o;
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
function AddressLine({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied");
    } catch {
      setStatus("Select the text to copy");
    }
  }
  return (
    <div className="vaultAddress">
      <span>{label}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={"Copy " + label}
        title={"Copy " + label}
      >
        {status && <small role="status">{status}</small>}
        {status === "Copied" ? <Check size={16} /> : <Copy size={16} />}
      </button>
      <code>{value}</code>
    </div>
  );
}
function ReviewTimer({
  expires,
  expired,
}: {
  expires: number;
  expired: () => void;
}) {
  const [seconds, setSeconds] = useState(90);
  useEffect(() => {
    function tick() {
      const remaining = Math.ceil((expires - Date.now()) / 1000);
      if (remaining <= 0) expired();
      else setSeconds(remaining);
    }
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expires, expired]);
  return (
    <small className="vaultTimer">
      <Clock3 size={14} />
      {seconds}s to review
    </small>
  );
}
function ConfirmationCount({ id }: { id: string }) {
  const [message, setMessage] = useState("");
  const [looking, setLooking] = useState(false);
  const [confirmations, setConfirmations] = useState<number>();
  async function lookup() {
    setLooking(true);
    setConfirmations(undefined);
    try {
      const txid = proofId(id);
      const r = await fetch("/api/custody-proof", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: txid }),
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      ensure(r.ok);
      const p: NativeReceipt = await r.json();
      ensure(
        p.txid === txid.slice(2) &&
          Number.isSafeInteger(p.confirmations) &&
          p.confirmations >= 0,
      );
      setConfirmations(p.confirmations);
      setMessage(
        p.confirmations +
          " confirmations · " +
          (p.confirmations >= 24 ? "Ready for review" : "24 required"),
      );
    } catch {
      setMessage("Transaction unavailable in the Zcash index.");
    } finally {
      setLooking(false);
    }
  }
  return (
    <div className="flex spread vaultCount">
      <button className="link" disabled={looking} onClick={lookup}>
        <RefreshCw size={14} /> {looking ? "Checking…" : "Check confirmations"}
      </button>
      <small role="status">{message}</small>
      {confirmations !== undefined && (
        <progress
          aria-label="Zcash confirmations"
          max={24}
          value={Math.min(24, confirmations)}
        />
      )}
    </div>
  );
}
function parseAmount(input: string, digits: number) {
  if (
    !/^(0|[1-9]\d?)(\.\d+)?$/.test(input) ||
    (input.split(".")[1]?.length ?? 0) > digits
  )
    return 0n;
  return parse(input, 18, true);
}
type Role = "lend" | "borrow" | "desk";
export default function Custody() {
  const shielded = useSearchParams().get("privacy") === "shielded";
  return <Vault key={String(shielded)} shielded={shielded} />;
}
function Vault({ shielded }: { shielded: boolean }) {
  const [switchTo, setSwitchTo] = useState<Handoff>();
  const [file, setFile] = useState<LoanFile>();
  const [depositId, setDepositId] = useState("");
  const initialRole =
    useSearchParams().get("mode") === "supply" ? "lend" : "borrow";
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
    [mode, F] = useState<Role>(initialRole);
  const busyRef = useRef(false),
    epoch = useRef(0);
  const admin = v?.live && v.desk === s?.owner;
  const last = log.at(-1),
    pending = last?.data && !last.status ? last : undefined;
  const who = v?.who;
  function reset() {
    epoch.current++;
    setFile(undefined);
    setDepositId("");
    setSwitchTo(undefined);
    S(undefined);
    V(undefined);
    P(undefined);
    A("");
    L([]);
    K(false);
    T("");
    H("");
    U("");
    N("2");
    setDraw("0.25");
    F((role) => (role === "desk" ? "borrow" : role));
    M(
      "Wallet changed. Reconnect and check the selected account under Edit accounts.",
    );
  }
  useEffect(() => {
    if (!s) return;
    const providers = [s.p, s.zc],
      events = [
        "accountChanged",
        "accountsChanged",
        "chainChanged",
        "disconnect",
      ];
    for (const x of providers)
      for (const event of events) x?.on?.(event, reset);
    function sync(e: StorageEvent) {
      if (!e.key || e.key.startsWith("zecnb:custody:")) reset();
    }
    // Keep the unlocked file out of back/forward cache on navigation.
    if (shielded) window.addEventListener("pagehide", reset);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("storage", sync);
      for (const x of providers)
        for (const event of events) x?.removeListener?.(event, reset);
    };
  }, [s, shielded]);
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
    const current = await inspect(session, address, target, shielded);
    check();
    ensure(
      current.live ||
        create ||
        read(session.owner, address).some((e) => e.action === "create"),
      "No verified custody contract at this address.",
    );
    const entries = read(session.owner, address);
    const changed = v?.who !== target || v?.pool !== address;
    const finished = current.live && current.stage === 6;
    if (changed || finished) {
      setFile(undefined);
      setDepositId("");
    }
    localStorage.setItem(recent(session.owner, shielded), address);
    L(entries);
    V(current);
    A(address);
    H("");
    if (shielded) {
      if (
        changed ||
        finished ||
        (current.live && current.stage === 8 && v?.live && v.stage !== 8)
      )
        T("");
    } else
      T(
        entries.findLast(
          (e) =>
            e.who === target &&
            e.action === (session.owner === target ? "deposit" : "return"),
        )?.id || "",
      );
    return current;
  }
  function roleForPool(current: View) {
    if (!current.live) return F("desk");
    if (current.desk === current.owner && mode === "borrow") F("desk");
    else if (current.desk !== current.owner && mode === "desk") F("borrow");
  }
  const connect = () =>
    run(async (check) => {
      const session = await connectPool();
      check();
      if (switchTo) {
        checkAccount(switchTo, session.owner);
        const current = await load(
          session,
          switchTo.pool,
          switchTo.borrower,
          check,
        );
        check();
        S(session);
        setSwitchTo(undefined);
        F(current.live && current.desk === session.owner ? "desk" : "borrow");
        M(
          "Connected the " +
            switchTo.role +
            ". Check the pool and position before continuing.",
        );
        return;
      }
      S(session);
      const previous = localStorage.getItem(recent(session.owner, shielded));
      if (previous) {
        A(previous);
        roleForPool(
          await load(session, getAddress(previous), session.owner, check),
        );
      }
    });
  function openPool(create = false) {
    return run(async (check) => {
      ensure(s);
      let address: Address;
      if (create) {
        const zec = await zaccount(s, true);
        address = instance(s.owner, hashOf(zec, "return"), shielded).pool;
      } else address = getAddress(pool.trim());
      roleForPool(await load(s, address, s.owner, check, create));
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
        shielded,
        file,
        depositId,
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
            to: !p.data && shielded ? "private Zcash transfer" : p.to,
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
              {
                ...e,
                id: !p.data && shielded ? undefined : id,
                status: p.data ? undefined : "submitted",
              },
            ]);
            if (!p.data) T(id);
            M(
              p.data
                ? "Submitted to BSC. Check settlement before continuing."
                : shielded
                  ? "Save this Zcash ID from NoirWallet. It stays out of your local journal. Wait for 24 confirmations."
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
      if (status === "success" && ["invite", "remove"].includes(pending.action))
        U("");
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
        disabled={
          busy ||
          disabled ||
          (shielded &&
            (([
              "reserve",
              "deposit",
              "report",
              "correct",
              "release",
              "beginReturn",
              "return",
              "close",
              "acknowledge",
            ].includes(a) &&
              !file) ||
              (["release", "beginReturn", "return"].includes(a) &&
                !depositId.trim())))
        }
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
              scope: shielded
                ? "ZECNB custody V2 · private journal · Zcash IDs omitted"
                : "ZECNB custody · mainnet · private journal, check both chains",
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
        autoCapitalize="none"
        placeholder={placeholder}
        disabled={busy}
        onChange={(e) => update(e.target.value)}
      />
    </label>
  );
  const txInput = (
    <>
      {input("Zcash transaction ID", tx, T, "64 characters from NoirWallet")}
      {shielded && (
        <small>
          Confirmation checks share this ID with ZECNB and Blockchair. Keep a
          private copy in NoirWallet.
        </small>
      )}
      {/^(?:0x)?[0-9a-f]{64}$/i.test(tx.trim()) && (
        <ConfirmationCount id={tx} key={tx} />
      )}
    </>
  );
  const supplying = mode === "lend";
  const managing = mode === "desk" && (admin || (v && !v.live));
  const limit = v?.live ? v.limit : 0n;
  const quoted = parseAmount(draw, 2),
    supply = parseAmount(amount, 18);
  const hasLoan = v?.live && v.stage !== 0 && !supplying;
  const preview = supplying ? supply : quoted;
  const { principal, due, interest, lenderYield } = terms(
    hasLoan ? v.principal : preview <= ceiling ? preview : 0n,
  );
  const capacity =
    v?.live && v.cash < ceiling && !v.lent && !v.reserved
      ? ceiling - v.cash
      : 0n;
  const canSupply = v?.live && v.balance < capacity ? v.balance : capacity;
  const supplyError =
    v?.live && v.member && !v.paused && !v.lent && !v.reserved
      ? capacity < cent
        ? "The vault has no room for a new deposit."
        : supply < cent || supply > capacity
          ? "Supply between 0.01 and " + fmt(capacity) + " USDT."
          : supply > v.balance
            ? "Insufficient USDT in this wallet."
            : v.allowance !== 0n && v.allowance !== supply
              ? "The amount differs from the existing approval of " +
                fmt(v.allowance) +
                " USDT."
              : ""
      : "";
  const drawError =
    v?.live && v.member && !v.paused
      ? v.count >= 32n
        ? "All 32 reservation slots have been used."
        : !limit
          ? "All available USDT is in use or the vault is empty."
          : quoted < cent || quoted > limit
            ? "Enter 0.01 to " + fmt(limit) + " USDT, in cents."
            : v.balance < interest
              ? "This wallet needs " + fmt(interest) + " USDT for interest."
              : v.bnb < 30000000000000n
                ? "This wallet needs at least 0.00003 BNB for gas."
                : ""
      : "";
  const canReview = !!v?.live && v.member && !v.paused;
  const [roleTitle, roleText] =
    managing || switchTo?.role === "custodian"
      ? [
          "Manage the vault",
          "Authorize borrowers, verify Zcash deposits and settle loans.",
        ]
      : supplying
        ? [
            "Supply USDT",
            "Earn interest when borrowers repay ZEC-backed loans on BNB Chain.",
          ]
        : [
            "Borrow against native ZEC",
            "Deposit ZEC with a custodian and borrow USDT on BNB Chain without selling your ZEC.",
          ];
  const amountInput = (lend: boolean, max?: bigint) => {
    const update = lend ? N : setDraw;
    return (
      <div className="vaultAmount">
        <div className="flex spread">
          <label htmlFor="vault-input">
            {lend ? "Supply USDT" : "Borrow USDT"}
          </label>
          {max !== undefined ? (
            <button
              className="link"
              disabled={busy || max < cent}
              onClick={() => update(fmt(max))}
            >
              Use max · {fmt(max)} USDT
            </button>
          ) : (
            <small>Example</small>
          )}
        </div>
        <div className="flex">
          <input
            id="vault-input"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={lend ? amount : draw}
            disabled={busy}
            onChange={(e) => update(e.target.value)}
          />
          <span>USDT</span>
        </div>
      </div>
    );
  };
  const switchRole = (role: Role) => {
    function change() {
      const url = new URL(window.location.href);
      if (role === "lend") url.searchParams.set("mode", "supply");
      else url.searchParams.delete("mode");
      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash,
      );
      F(role);
    }
    if (s && v && v.who !== s.owner) {
      void run(async (check) => {
        await load(s, v.pool, s.owner, check);
        change();
      });
    } else {
      M("");
      change();
    }
  };
  const tabs = (
    <div className="poolTabs" role="group" aria-label="Vault activity">
      {(["borrow", "lend", "desk"] as const)
        .filter((f) => f !== "desk" || admin)
        .map((f) => (
          <button
            key={f}
            disabled={busy}
            aria-pressed={mode === f}
            onClick={() => switchRole(f)}
          >
            {f === "desk" ? "Custodian" : f === "lend" ? "Supply" : "Borrow"}
          </button>
        ))}
    </div>
  );
  const progress = v?.live && (!managing || v.stage > 0) && (
    <Progress
      label="Loan progress"
      state={loanSteps(v.stage, shielded, v.released)}
    />
  );
  const handoff =
    v?.live && !supplying && !p && !pending ? nextAccount(v) : undefined;
  const position = v?.live && v.stage !== 0 && (
    <div className="stack position">
      <div className="flex spread">
        <h3>Loan status</h3>
        <span className={v.stage === 6 ? "safe" : "active"}>
          {stages[v.stage]}
        </span>
      </div>
      {row("Principal", fmt(v.principal) + " USDT")}
      {row("Collateral", zfmt(v.amount) + " ZEC")}
      {row("Debt", v.stage === 3 ? fmt(due) + " USDT" : "0 USDT")}
      {[1, 2, 3].includes(v.stage) &&
        row(
          v.stage === 3 ? "Repay by" : "Offer ends",
          new Date(Number(v.until) * 1000).toUTCString(),
        )}
      {handoff && (
        <details>
          <summary>
            Managing both accounts? <ChevronDown size={16} />
          </summary>
          <div className="stack">
            <p>
              The next step belongs to the {handoff.role} (
              {shortAccount(handoff.account)}). If both wallets are yours,
              switch here to reopen this pool. This locks the loan file and
              clears private IDs from the form.
            </p>
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                reset();
                setSwitchTo(handoff);
                F("borrow");
                M("");
              }}
            >
              Switch to {handoff.role}
            </button>
          </div>
        </details>
      )}
      {v.stage === 6 && (
        <p>
          Loan closed. The original collateral and principal are shown for your
          records.
        </p>
      )}
      <details>
        <summary>
          {shielded ? "Public commitments" : "Return address & Zcash records"}{" "}
          <ChevronDown size={16} />
        </summary>
        <div className="stack">
          <AddressLine
            label={shielded ? "Return address commitment" : "Return address"}
            value={shielded ? v.recipient : zAddress(v.recipient, "return")}
          />
          {v.deposit !== zeroHash && (
            <AddressLine
              label={shielded ? "Deposit commitment" : "Reported deposit"}
              value={v.deposit.slice(2)}
            />
          )}
          {v.payout !== zeroHash && (
            <AddressLine
              label={shielded ? "Return commitment" : "Reported return"}
              value={v.payout.slice(2)}
            />
          )}
        </div>
      </details>
    </div>
  );
  const repayment = v?.live && v.stage === 3;
  const privateFile = shielded &&
    v?.live &&
    s &&
    v.stage !== 6 &&
    (v.who !== s.owner || v.member || v.stage > 0) && (
      <PrivateFile
        key={v.pool + v.who}
        view={v}
        session={s}
        file={file}
        setFile={setFile}
        busy={busy}
        run={run}
      />
    );
  const versionLink =
    (shielded ? "/custody" : "/custody?privacy=shielded") +
    (supplying ? (shielded ? "?mode=supply" : "&mode=supply") : "");
  return (
    <main className="wrap page stack loan custody">
      <section className="custHead">
        <div className="vaultIntro">
          <div className="flex spread">
            <span className="vaultKicker">
              <i /> BNB Smart Chain · Mainnet
            </span>
            <a className="link" href="/proof">
              Mainnet proof <ArrowUpRight size={16} />
            </a>
          </div>
          <h1>{roleTitle}</h1>
          <p>{roleText}</p>
          <div className="vaultVersion flex spread">
            <strong>{shielded ? "Shielded V2" : "Transparent V1"}</strong>
            {!s && (
              <a className="link" href={versionLink}>
                {shielded ? "Open transparent V1" : "Use shielded ZEC"}{" "}
                <ArrowUpRight size={16} />
              </a>
            )}
            <a className="link" href="/privacy">
              Who can see my loan?
            </a>
          </div>
        </div>
        <VaultRoute supplying={supplying} shielded={shielded} />
      </section>
      <section className="loanStats" aria-label="Vault terms">
        {[
          v?.live
            ? ["Available to borrow", fmt(limit) + " USDT"]
            : supplying
              ? ["Lender APR", "8%"]
              : ["Borrower APR", "12%"],
          ["Maximum LTV", "40%"],
          ["Fixed term", "7 days"],
          ["Vault cap", "2 USDT"],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      <div className="loanCols">
        <section className="box stack vaultWork" aria-label="Vault actions">
          {!s ? (
            <>
              {switchTo ? (
                <div className="stack position">
                  <h2>Reconnect the {switchTo.role}</h2>
                  <AddressLine
                    label="Expected BSC account"
                    value={switchTo.account}
                  />
                  <p>
                    Switch in NoirWallet, then choose <b>Edit accounts</b> in
                    the connection prompt and select only this account. Check
                    both Zcash and BNB Smart Chain.
                  </p>
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setSwitchTo(undefined);
                      M("");
                    }}
                  >
                    Cancel account switch
                  </button>
                </div>
              ) : (
                <>
                  {tabs}
                  {amountInput(supplying)}
                  {preview < cent || preview > ceiling ? (
                    <p role="alert">
                      Enter 0.01 to 2 USDT{supplying ? "." : ", in cents."}
                    </p>
                  ) : supplying ? (
                    row(
                      "Interest at full use for 7 days",
                      fmt(lenderYield) + " USDT",
                    )
                  ) : (
                    row("Repay in 7 days", fmt(due) + " USDT")
                  )}
                </>
              )}
              <button className="btn" onClick={connect} disabled={busy}>
                <Wallet size={19} /> Connect NoirWallet <ArrowRight size={17} />
              </button>
              <p className="vaultFine">
                {!switchTo && (
                  <>
                    In NoirWallet, use <b>Edit accounts</b> to select one
                    account on both chains.{" "}
                  </>
                )}
                Joining a pool requires an invitation. Keep BNB for gas.
              </p>
            </>
          ) : (
            <>
              <div className="flex spread">
                <h2 className="flex">
                  <Wallet size={19} /> Your wallet
                </h2>
                <button
                  className="link"
                  onClick={() => {
                    reset();
                    F(initialRole);
                    M(
                      "Disconnected from this page. Switch in NoirWallet, then use Edit accounts when reconnecting.",
                    );
                  }}
                  disabled={busy}
                >
                  Disconnect / switch account
                </button>
              </div>
              <div className="vaultIdentity">
                <small>
                  {v?.live && admin
                    ? "Custodian account"
                    : "Selected BSC account"}
                </small>
                <code className="walletAddress">{s.owner}</code>
                <p>
                  {admin &&
                    !supplying &&
                    "To borrow, select a separate invited account. "}
                  Switch via <b>Edit accounts</b> in NoirWallet after
                  disconnecting.
                </p>
              </div>
              {!v ? (
                <>
                  {tabs}
                  {input("Verified pool address", pool, A, "0x…")}
                  <button
                    className="btn"
                    disabled={busy || !pool.trim()}
                    onClick={() => openPool()}
                  >
                    Load existing pool
                  </button>
                  <div className="vaultDivider">New vault</div>
                  <button
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => openPool(true)}
                  >
                    Set up as custodian
                  </button>
                  <p className="vaultFine">
                    Each vault requires a dedicated transparent Zcash address
                    controlled by the custodian.{" "}
                    {shielded &&
                      "Use a fresh vault address for V2. The V1 balance stays in its original contract."}
                  </p>
                </>
              ) : (
                <>
                  <AddressLine
                    key={v.pool}
                    label={
                      v.live
                        ? "Pool address · code verified"
                        : "Predicted pool address"
                    }
                    value={v.pool}
                  />
                  <div className="walletBalances">
                    <span>
                      <small>Gas balance</small>
                      <strong>{fmt(v.bnb)} BNB</strong>
                    </span>
                    <span>
                      <small>Wallet balance</small>
                      <strong>{fmt(v.balance)} USDT</strong>
                    </span>
                  </div>
                  {!pending && !p && v.bnb < 30000000000000n && (
                    <div className="vaultContext">
                      <p>
                        {v.bnb === 0n
                          ? "This account needs BNB to pay BSC fees."
                          : "Low BNB balance. Borrowers need at least 0.00003 BNB to reserve or deposit."}{" "}
                        <a
                          className="link"
                          href={
                            shielded
                              ? "/trade?gas=1&source=shielded"
                              : "/trade?gas=1"
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          Review gas options <ArrowUpRight size={13} />
                        </a>
                      </p>
                    </div>
                  )}
                  {pending ? (
                    <div className="stack reviewBox">
                      <h3>Pending · {title[pending.action]}</h3>
                      {pending.id ? (
                        <AddressLine
                          label="BSC transaction"
                          value={pending.id}
                        />
                      ) : busy ? (
                        <p role="status">
                          Waiting for NoirWallet. Do not resubmit.
                        </p>
                      ) : (
                        input("Recover the BSC hash from Noir", hash, H)
                      )}
                      <button
                        className="btn"
                        onClick={verify}
                        disabled={busy || !isHash(pending.id || hash.trim())}
                      >
                        Check settlement
                      </button>
                      <p>
                        Settlement checks the original transaction without
                        sending it again.
                      </p>
                    </div>
                  ) : p ? (
                    <div className="stack reviewBox">
                      <div className="flex spread">
                        <h2>{p.label}</h2>
                        <ReviewTimer
                          expires={p.expires}
                          expired={() => {
                            P(undefined);
                            K(false);
                            M("Review expired. Request fresh terms.");
                          }}
                        />
                      </div>
                      <p>{p.summary}</p>
                      <ReviewPrivacy review={p} />
                      <AddressLine label="Destination" value={p.to} />
                      {p.reference &&
                        row(
                          "Reference",
                          p.reference.toFixed(2) + " USDT / ZEC",
                        )}
                      {row(
                        p.walletFees ? "Reviewed fee limit" : "Fee estimate",
                        p.data ? fmt(p.cost) + " BNB" : zfmt(p.cost) + " ZEC",
                      )}
                      {p.walletFees && (
                        <small>
                          NoirWallet sets the final gas fee. Reject the request
                          if its maximum fee exceeds the reviewed limit.
                        </small>
                      )}
                      {!p.data && shielded && (
                        <small>
                          V2 fee ceiling · 0.0002 ZEC. Check the exact amount
                          and fee in NoirWallet. Reject a different return fee.
                        </small>
                      )}
                      {p.data?.startsWith("0x095ea7b3") &&
                        p.input.action !== "revoke" && (
                          <small>
                            This only sets the allowance. After settlement,
                            review the{" "}
                            {p.input.action === "repay"
                              ? "repayment"
                              : "supply"}{" "}
                            separately.
                          </small>
                        )}
                      {p.data && (
                        <details>
                          <summary>
                            Exact calldata · 0 BNB value{" "}
                            <ChevronDown size={15} />
                          </summary>
                          <code>{p.data}</code>
                        </details>
                      )}
                      <label className="vaultCheck">
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => K(e.target.checked)}
                        />
                        <span>
                          I checked the accounts, amount and fees.{" "}
                          {p.input.action === "acknowledge"
                            ? "I received this exact shielded amount in NoirWallet and matched the return ID."
                            : ["release", "beginReturn", "close"].includes(
                                  p.input.action,
                                )
                              ? "I independently verified the Zcash payment in NoirWallet."
                              : !p.data
                                ? "I have never sent this payment."
                                : "I understand this uses real funds."}
                        </span>
                      </label>
                      <button
                        className="btn"
                        disabled={busy || !ack}
                        onClick={confirm}
                      >
                        Confirm in NoirWallet
                      </button>
                      <button
                        className="link"
                        onClick={() => {
                          P(undefined);
                          K(false);
                        }}
                      >
                        Cancel review
                      </button>
                    </div>
                  ) : !v.live ? (
                    <>
                      <p>
                        Deploy the pool once on BNB Chain. This transaction uses
                        BNB for gas and transfers no ZEC or USDT.
                      </p>
                      {action("create")}
                    </>
                  ) : (
                    <>
                      {tabs}
                      {!v.member && (
                        <p>
                          New activity requires an invitation. Existing loans
                          can still be repaid and available funds withdrawn.
                        </p>
                      )}
                      {v.paused && (
                        <p>
                          New lending is paused. Repayments and withdrawals
                          remain available.
                        </p>
                      )}
                      {supplying ? (
                        <>
                          <Progress
                            label="Lending progress"
                            state={lenderSteps(
                              v,
                              log.some(
                                (e) =>
                                  e.action === "redeem" &&
                                  e.status === "success",
                              ),
                            )}
                          />
                          {row("Your claim", fmt(v.claim) + " USDT")}
                          {v.units > 0n && v.withdraw < v.claim && (
                            <p>
                              {fmt(v.claim - v.withdraw)} USDT is currently
                              unavailable. Refresh after loans or reservations
                              settle.
                            </p>
                          )}
                          {row(
                            "Available to withdraw",
                            fmt(v.withdraw) + " USDT",
                          )}
                          {v.withdraw > 0n && action("redeem")}
                          {v.member &&
                            (v.lent + v.reserved > 0n ? (
                              <p>
                                Deposits reopen when all reservations and loans
                                settle.
                              </p>
                            ) : capacity < cent ? (
                              <p>The vault has reached its deposit limit.</p>
                            ) : (
                              <>
                                {amountInput(true, canSupply)}
                                {supplyError ? (
                                  <p role="alert">{supplyError}</p>
                                ) : (
                                  canReview && (
                                    <p>
                                      {v.allowance
                                        ? "Step 2 of 2 · Supply the approved amount."
                                        : "Step 1 of 2 · Approve the exact USDT amount."}
                                    </p>
                                  )
                                )}
                                {action("supply", !canReview || !!supplyError)}
                              </>
                            ))}
                        </>
                      ) : mode === "borrow" ? (
                        admin ? (
                          <p>
                            The custodian can supply USDT. Borrowing requires a
                            separate invited wallet.
                          </p>
                        ) : (
                          <>
                            {progress}
                            {position}
                            {(file || ![3, 4, 5].includes(v.stage)) &&
                              privateFile}
                            {v.stage === 0 && (
                              <>
                                {amountInput(false, limit)}
                                {drawError ? (
                                  <p role="alert">{drawError}</p>
                                ) : (
                                  canReview && (
                                    <>
                                      {row(
                                        "Repay in 7 days",
                                        fmt(due) + " USDT",
                                      )}
                                      <p>
                                        The reservation holds USDT for 24 hours.
                                        The review shows the exact ZEC amount at
                                        a target 35% LTV.
                                      </p>
                                    </>
                                  )
                                )}
                                {action("reserve", !canReview || !!drawError)}
                              </>
                            )}
                            {[1, 7].includes(v.stage) && (
                              <>
                                {v.stage === 1 &&
                                  permit("deposit") &&
                                  (v.until <= v.now + 7200n ? (
                                    <p>
                                      The deposit window has closed. Existing
                                      deposits can still be reported.
                                    </p>
                                  ) : (
                                    action("deposit", !canReview)
                                  ))}
                                <p>
                                  {v.stage === 7
                                    ? "Cancelled reservations with deposited ZEC qualify for a refund. "
                                    : ""}
                                  Check the original deposit in NoirWallet and
                                  report it after 24 confirmations. Never resend
                                  to resolve a delay.
                                </p>
                                {txInput}
                                {action("report", !tx)}
                                {shielded && (
                                  <p>
                                    Share the original deposit ID with the
                                    custodian privately.{" "}
                                    {v.stage === 7
                                      ? "This report can only initiate a refund."
                                      : "Borrowing requires zero transparent inputs and a single matching vault output."}
                                  </p>
                                )}
                                {v.stage === 1 && action("cancel")}
                              </>
                            )}
                            {v.stage === 2 && (
                              <>
                                <p>
                                  Waiting for the custodian to verify the ZEC
                                  deposit and release USDT to your wallet.
                                </p>
                                {action("cancel")}
                              </>
                            )}
                            {(v.stage === 2 ||
                              (v.stage === 4 && !v.released)) && (
                              <details>
                                <summary>
                                  Correct deposit ID <ChevronDown size={16} />
                                </summary>
                                <div className="stack">
                                  {txInput}
                                  {action("correct", !tx)}
                                </div>
                              </details>
                            )}
                            {shielded && v.stage === 8 && (
                              <>
                                <p>
                                  Match the return ID, shielded receiver and
                                  actual incoming amount in NoirWallet. The
                                  custodian checks the memo at signing. A public
                                  explorer cannot verify your private credit.
                                </p>
                                {txInput}
                                {action("acknowledge", !tx)}
                              </>
                            )}
                            {repayment && (
                              <>
                                {shielded && (
                                  <p>
                                    Keep the encrypted file. You’ll need it to
                                    acknowledge the shielded return.
                                  </p>
                                )}
                                <p>
                                  {v.balance < due
                                    ? "Insufficient USDT to repay the full debt."
                                    : v.allowance === 0n
                                      ? "Step 1 of 2 · Approve the exact repayment."
                                      : v.allowance === due
                                        ? "Step 2 of 2 · Repay the approved amount."
                                        : "Existing approval differs from repayment. Revoke it to continue."}
                                </p>
                                {action(
                                  "repay",
                                  v.balance < due ||
                                    (!!v.allowance && v.allowance !== due),
                                )}
                              </>
                            )}
                            {[4, 5].includes(v.stage) && (
                              <p>
                                The custodian signs the ZEC return. Final
                                settlement requires 24 Zcash confirmations.
                              </p>
                            )}
                          </>
                        )
                      ) : (
                        managing && (
                          <>
                            {v.who === s.owner && (
                              <p className="vaultContext">
                                {v.list.length
                                  ? "Choose a borrower to check their next step. Refresh after a payment or repayment."
                                  : "Invite each participant, then have the lender supply USDT. Reservations will appear in your queue."}
                              </p>
                            )}
                            {input("Participant BSC address", user, U, "0x…")}
                            <div className="flex vaultAccess">
                              {action("invite", !user.trim())}
                              {action("remove", !user.trim())}
                            </div>
                            <label>
                              Borrower queue
                              <select
                                disabled={busy}
                                value={v.who}
                                onChange={(e) => {
                                  const selected = getAddress(e.target.value);
                                  void run(async (check) => {
                                    await load(s, v.pool, selected, check);
                                  });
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
                            {progress}
                            {position}
                            {v.who !== s.owner &&
                              [2, 4, 5].includes(v.stage) &&
                              privateFile}
                            {shielded &&
                              v.who !== s.owner &&
                              [2, 4, 5].includes(v.stage) && (
                                <>
                                  <p>
                                    Enter the original loan deposit ID shared
                                    privately by the borrower. Keep it separate
                                    from the return ID. Only the commitment goes
                                    on BSC.
                                  </p>
                                  {input(
                                    "Private deposit ID",
                                    depositId,
                                    setDepositId,
                                    "64 characters",
                                  )}
                                </>
                              )}
                            {shielded && v.stage === 8 && (
                              <p>
                                Share the return ID privately with the borrower.
                                Only the borrower can acknowledge receipt in
                                NoirWallet.
                              </p>
                            )}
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
                                  Confirm the original return transaction after
                                  24 Zcash confirmations.
                                </p>
                                {txInput}
                                {action("close", !tx)}
                              </>
                            )}
                            {row("Uncollected spread", fmt(v.fees) + " USDT")}
                            {v.fees > 0n && action("collect")}
                            {action(v.paused ? "resume" : "pause")}
                          </>
                        )
                      )}
                      {v.allowance > 0n && (
                        <>
                          {row("USDT allowance", fmt(v.allowance))}
                          {action("revoke")}
                        </>
                      )}
                    </>
                  )}
                  {log.length > 0 && (
                    <details className="vaultHistory">
                      <summary>
                        Activity on this device · {log.length}
                        <ChevronDown size={16} />
                      </summary>
                      <ol>
                        {log
                          .slice()
                          .reverse()
                          .map((entry, i) => (
                            <li key={log.length - i}>
                              <div>
                                {entry.data?.startsWith("0x095ea7b3") &&
                                entry.action !== "revoke"
                                  ? "Approve USDT"
                                  : title[entry.action]}
                              </div>
                              <small>
                                {entry.status === "success"
                                  ? "Finalized"
                                  : entry.status === "reverted"
                                    ? "Reverted"
                                    : entry.status === "submitted"
                                      ? "Submitted"
                                      : "Check wallet"}
                              </small>
                              {entry.data && entry.id && isHash(entry.id) && (
                                <a
                                  className="link"
                                  href={"https://bscscan.com/tx/" + entry.id}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  BscScan <ArrowUpRight size={13} />
                                </a>
                              )}
                            </li>
                          ))}
                      </ol>
                      <small>
                        Private journal exports contain wallet and pool details.{" "}
                        {shielded && "Zcash IDs stay out of V2 exports. "}
                        <a
                          className="link"
                          href="/proof#disclose"
                          rel="noreferrer"
                          target="_blank"
                        >
                          Choose IDs to share <ArrowUpRight size={13} />
                        </a>
                      </small>
                    </details>
                  )}
                  <div className="flex vaultTools">
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() =>
                        run(async (check) => {
                          await load(s, v.pool, v.who, check);
                          M("Finalized state refreshed.");
                        })
                      }
                    >
                      <RefreshCw size={15} /> Refresh finalized state
                    </button>
                    <button
                      className="link"
                      disabled={busy}
                      onClick={exportJournal}
                    >
                      <Download size={15} /> Export private journal
                    </button>
                    {!pending && (
                      <button
                        className="link"
                        disabled={busy}
                        onClick={() => {
                          V(undefined);
                          setFile(undefined);
                          setDepositId("");
                          P(undefined);
                          A("");
                          L([]);
                          U("");
                          T("");
                          H("");
                          M("");
                          F(initialRole);
                        }}
                      >
                        Change pool
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          <p className="notice" role="status">
            {busy ? (
              <>
                <LoaderCircle size={17} /> Checking wallet and chain state…
              </>
            ) : (
              msg
            )}
          </p>
        </section>
        <aside className="stack vaultAside">
          {v?.live && (
            <section className="box stack">
              <h2 className="flex">
                <Landmark size={19} /> Pool balances
              </h2>
              {row("Available cash", fmt(v.cash - v.reserved) + " USDT")}
              {row("Reserved", fmt(v.reserved) + " USDT")}
              {row("Lent", fmt(v.lent) + " USDT")}
              <small>Finalized at block {String(v.block)}</small>
              <AddressLine label="Custodian" value={v.desk} />
              <AddressLine
                label="Zcash vault"
                value={zAddress(v.vault, "return")}
              />
            </section>
          )}
          <section className="box stack vaultTerms">
            <h2 className="flex">
              {v?.live ? (
                supplying ? (
                  "Lending terms"
                ) : (
                  "Loan terms"
                )
              ) : (
                <>
                  <Landmark size={19} />
                  {supplying ? "How lending works" : "How borrowing works"}
                </>
              )}
            </h2>
            {!v?.live && (
              <ol className="vaultGuide">
                {(supplying
                  ? [
                      [
                        "Supply USDT",
                        "Approve the exact amount, then supply to the pool.",
                      ],
                      [
                        "Earn interest",
                        "Repaid loans distribute interest in proportion to lender shares.",
                      ],
                      ["Withdraw", "Redeem your share of available USDT."],
                    ]
                  : [
                      [
                        "Reserve USDT",
                        "Lock in available liquidity for 24 hours.",
                      ],
                      [
                        "Deposit native ZEC",
                        "The custodian verifies 24 confirmations, then releases USDT.",
                      ],
                      [
                        "Repay and recover ZEC",
                        shielded
                          ? "Check the shielded credit after fees, then acknowledge receipt to close."
                          : "The custodian returns your collateral less the Zcash network fee.",
                      ],
                    ]
                ).map(([title, copy], index) => (
                  <li key={title}>
                    <span>{index + 1}</span>
                    <div>
                      <h3>{title}</h3>
                      <p>{copy}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {principal > 0n && (
              <details open={!!v?.live}>
                <summary>
                  {hasLoan
                    ? "Loan breakdown"
                    : supplying
                      ? "Full utilization example"
                      : "Example repayment"}
                  <ChevronDown size={16} />
                </summary>
                <div className="stack vaultBreakdown">
                  {row("Principal", fmt(principal) + " USDT")}
                  {row("Borrower interest · 12% APR", fmt(interest) + " USDT")}
                  {row("Repayment", fmt(due) + " USDT")}
                  {row("Lender share · 8% APR", fmt(lenderYield) + " USDT")}
                  {row(
                    "Custodian spread",
                    fmt(interest - lenderYield) + " USDT",
                  )}
                </div>
              </details>
            )}
            <p className="vaultFine">
              Interest covers all seven days, including early repayment. Lenders
              earn only on repaid loans. Default can lock lender funds.
            </p>
          </section>
        </aside>
      </div>
      <section className="vaultPolicy">
        <h2>Custody terms</h2>
        <p>
          Invitation-only pilot for your own funds. The custodian controls the
          ZEC and signs returns. The unaudited BSC contract cannot enforce a
          refund.{" "}
          {shielded
            ? "V2 stores commitments. Timing, vault addresses and unique amounts can still link both chains. ZECNB and Blockchair receive transaction IDs during checks."
            : "Transparent addresses and transaction IDs publicly link both chains."}
        </p>
        <details>
          <summary>
            How settlement works <ChevronDown size={16} />
          </summary>
          <p>
            Each borrower can reserve once per pool, with 32 reservations per
            pool. Prices are checked before reservation, deposit and payout.{" "}
            {shielded &&
              "V2 limits each Zcash fee estimate to 0.0002 ZEC. Check the exact fee shown by NoirWallet. "}
            Blockchair provides Zcash output data and the custodian checks the
            transfer in NoirWallet. Late repayment remains open. There is no
            automatic liquidation or default insurance.
          </p>
        </details>
      </section>
    </main>
  );
}
