"use client";
import { useEffect, useRef, useState } from "react";
import record from "../../../public/bridge-regtest.json";
import { formatUnits, type Address, type Hex } from "viem";
import { ArrowRight, LockKeyhole, Wallet } from "lucide-react";
import { ensure } from "@/domain/amount";
import {
  steps,
  testZ,
  type Config,
  type BridgeState,
  type Step,
} from "@/domain/bridge";
import {
  connectBridge,
  review,
  send,
  settled,
  type Review,
  type Session,
} from "@/adapters/bridge-wallet";
import { zAddress } from "@/domain/vault";
import { configuredClient, inspectBridge } from "@/adapters/bridge-read";
import "../borrow/loan.css";
import "./bridge.css";

const names: Record<Step, string> = {
  supply: "Supply test USDT",
  deposit: "Deposit test ZEC",
  draw: "Borrow test USDT",
  repay: "Repay and unlock",
  redeem: "Return to Zcash",
  cancel: "Cancel offer",
  revoke: "Revoke test USDT",
  unlock: "Revoke zZEC",
  claim: "Claim overdue collateral",
};
const phases = [
  "Awaiting deposit",
  "Minted",
  "Payout pending",
  "Payout attested",
];
const states = ["Empty", "Funded", "Active", "Repaid", "Default claimed"];
const z = (n: bigint) => formatUnits(n, 8),
  usd = (n: bigint) => formatUnits(n, 18);
type Entry = {
  owner: Address;
  to: string;
  data?: Hex;
  label: string;
  id?: string;
  status?: string;
};
function row(name: string, value: string) {
  return (
    <div className="split">
      <span>{name}</span>
      <strong>{value}</strong>
    </div>
  );
}
function balances(v: BridgeState) {
  const cash = v.mainnet ? "USDT" : "tUSDT",
    zec = v.mainnet ? " ZEC" : " test ZEC";
  return (
    <>
      <h2>Attested reserves</h2>
      {row("Vault obligation", z(v.reserves[0]) + zec)}
      {row("zZEC supply", z(v.reserves[1]))}
      {row("Pending burn settlement", z(v.reserves[2]) + zec)}
      <p>
        Two operators report deposits and payouts. Pending obligations include
        the miner fee. Check the native transactions independently.
      </p>
      <h2>
        Loan ·{" "}
        {v.state === 1 && v.expiry <= v.now ? "Expired" : states[v.state]}
      </h2>
      {row("Lender", usd(v.lenderCash) + " " + cash)}
      {row("Borrower", usd(v.borrowerCash) + " " + cash)}
      {row("Locked", z(v.locked) + " zZEC")}
      {row("Debt", (v.state === 2 ? "0.50075 " : "0 ") + cash)}
      {row("Your zZEC", z(v.receipt))}
      {row("Your " + cash + " allowance", usd(v.stable))}
      {row("Your zZEC allowance", z(v.approved))}
      {(v.state === 1 || v.state === 2) &&
        row(
          v.state === 1 ? "Offer ends" : "Repay by",
          new Date(Number(v.expiry) * 1000).toUTCString(),
        )}
      <details>
        <summary>Contract and vault details</summary>
        {Object.entries({
          Bridge: v.bridge,
          Loan: v.loan,
          [cash]: v.dollar,
          Vault: v.mainnet ? zAddress(v.vault, "vault") : testZ(v.vault, true),
          Lender: v.lender,
          Borrower: v.borrower,
        }).map(([k, a]) => (
          <div key={k}>
            <p>{k}</p>
            <code>{a}</code>
          </div>
        ))}
      </details>
    </>
  );
}
function LocalRecord() {
  const [pos, select] = useState(0);
  const runs = [
    [
      "Deposit",
      "Zcash regtest mined the transparent vault output. The operators waited for 24 confirmations.",
      3,
    ],
    [
      "Mint",
      "Two matching votes issued 0.003 zZEC. One operator alone could not mint.",
      5,
    ],
    [
      "Loan",
      "The contract locked the receipt and transferred 0.50 tUSDT to the borrower.",
      7,
    ],
    [
      "Repay",
      "The lender received 0.50075 tUSDT. The loan returned the full collateral.",
      9,
    ],
    [
      "Burn",
      "Burning 0.003 zZEC left a payout obligation until the Zcash transfer was verified.",
      10,
    ],
    [
      "Payout",
      "Two signatures released 0.0028 test ZEC after the 0.0002 fee. Both operators verified the payout.",
      11,
    ],
  ] as const;
  const event = record.events[runs[pos][2]];
  return (
    <section className="box stack recorded">
      <div className="flex spread">
        <h2>Explore the local test run</h2>
        <span className="badge">Recorded · no public funds</span>
      </div>
      <p>
        Zcash regtest and a private EVM. These transaction IDs are local to the
        test.
      </p>
      <div className="recordSteps">
        {runs.map(([label], i) => (
          <button
            key={label}
            aria-pressed={pos === i}
            onClick={() => select(i)}
          >
            {i + 1} · {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="stack">
        <strong>{runs[pos][1]}</strong>
        <code>{event.tx}</code>
      </div>
      <a className="link" href="/bridge-regtest.json" download>
        Download local transaction log
      </a>
    </section>
  );
}
export default function Bridge({ cfg }: { cfg: Config | null }) {
  const [local, setLocal] = useState(false),
    [s, S] = useState<Session>(),
    [v, V] = useState<BridgeState>(),
    [p, P] = useState<Review>(),
    [busy, B] = useState(false),
    [msg, M] = useState(""),
    [log, L] = useState<Entry[]>([]),
    [hash, H] = useState(""),
    [ack, A] = useState(false);
  const guard = useRef(false),
    epoch = useRef(0);
  const live = !!cfg?.mainnet;
  const asset = live ? "ZEC" : "test ZEC",
    stable = live ? "USDT" : "tUSDT",
    gas = live ? "BNB" : "tBNB";
  const enabled = local && cfg,
    storage =
      (live ? "zecnb:main-bridge:1:" : "zecnb:test-bridge:1:") + cfg?.address;
  const last = log.at(-1),
    pending = last && !last.status ? last : undefined;
  useEffect(() => {
    setLocal(
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin),
    );
  }, []);
  function reset() {
    epoch.current++;
    S(undefined);
    V(undefined);
    P(undefined);
    L([]);
    H("");
    A(false);
    M("Wallet changed. Reconnect to refresh.");
  }
  useEffect(() => {
    if (!s) return;
    const ev = ["accountsChanged", "chainChanged", "disconnect"];
    for (const provider of [s.p, s.zc])
      for (const e of ev) provider.on?.(e, reset);
    function sync(e: StorageEvent) {
      if (!e.key || e.key === storage) reset();
    }
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("storage", sync);
      for (const provider of [s.p, s.zc])
        for (const e of ev) provider.removeListener?.(e, reset);
    };
  }, [s, storage]);
  function read(): Entry[] {
    return JSON.parse(localStorage.getItem(storage) || "[]");
  }
  function save(entries: Entry[]) {
    localStorage.setItem(storage, JSON.stringify(entries));
    L(entries);
  }
  async function run(task: (cfg: Config, check: () => void) => Promise<void>) {
    if (!enabled || guard.current) return;
    const gen = epoch.current;
    guard.current = true;
    B(true);
    M("");
    P(undefined);
    A(false);
    try {
      await task(enabled, () =>
        ensure(gen === epoch.current, "Reconnect after the wallet change."),
      );
    } catch (e) {
      const err = e as Error & { code?: number };
      M(
        err.code === 4001
          ? "NoirWallet request cancelled."
          : err.message && err.message.length < 165
            ? err.message
            : "Unable to verify this step. Check both histories before retrying.",
      );
    } finally {
      guard.current = false;
      B(false);
    }
  }
  const refresh = () =>
    run(async (c, check) => {
      if (!s) {
        const { s: session, v: state } = await connectBridge(c);
        check();
        L(read());
        S(session);
        V(state);
      } else {
        const state = await inspectBridge(configuredClient(c), c, s.owner);
        check();
        V(state);
        L(read());
      }
    });
  const confirm = () =>
    run(async (c, check) => {
      ensure(p && s && ack && navigator.locks);
      await navigator.locks.request(
        storage,
        { ifAvailable: true },
        async (lock) => {
          const unchanged = () =>
            ensure(
              lock &&
                JSON.stringify(read()) === JSON.stringify(log) &&
                !pending,
              "Recheck pending activity first.",
            );
          unchanged();
          check();
          const entry: Entry = {
            owner: s.owner,
            label: p.label,
            to: p.to,
            data: p.data,
          };
          let marked = false;
          try {
            const id = await send(c, s, p, () => {
              check();
              unchanged();
              save([...log, entry]);
              marked = true;
            });
            ensure(
              JSON.stringify(read()) === JSON.stringify([...log, entry]),
              "History changed. Check Noir.",
            );
            save([...log, { ...entry, id }]);
            M("Request submitted. Verify settlement before proceeding.");
          } catch (e) {
            if (marked && (e as { code?: number }).code === 4001) save(log);
            throw e;
          }
        },
      );
    });
  const verify = () =>
    run(async (c, check) => {
      ensure(
        pending && s && pending.owner === s.owner,
        "Select the account that sent this request.",
      );
      const id = pending.id || hash.trim();
      const outcome = pending.data
        ? await settled(c, s.owner, pending.to, pending.data, id)
        : "mint attested";
      const state = await inspectBridge(configuredClient(c), c, s.owner);
      check();
      V(state);
      if (!pending.data)
        ensure(
          state.phase >= 1 && state.depositId.slice(2) === id.toLowerCase(),
          "Wait for 24 Zcash confirmations and two operator votes on this deposit. Do not resend.",
        );
      ensure(JSON.stringify(read()) === JSON.stringify(log));
      save([...log.slice(0, -1), { ...pending, id, status: outcome }]);
      H("");
      M(
        outcome === "reverted"
          ? "Transaction reverted. Verify the cause before retrying."
          : "Settlement checked.",
      );
    });
  function download() {
    if (!v) return;
    const data = {
      scope: live
        ? "ZECNB mainnet · verify both chains independently"
        : "ZECNB test networks only · local journal, verify independently",
      chainId: live ? 56 : 97,
      block: String(v.block),
      bridge: v.bridge,
      loan: v.loan,
      deposit: v.depositId,
      vout: v.outputIndex,
      payout: v.payoutId,
      phase: phases[v.phase],
      state: states[v.state],
      entries: log,
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.download = live ? "zecnb-mainnet-bridge.json" : "zecnb-test-bridge.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const stage = !v
    ? 0
    : v.phase === 3
      ? 5
      : v.phase === 2
        ? 4
        : v.state >= 3
          ? 3
          : v.state === 2
            ? 2
            : v.phase === 1
              ? 1
              : 0;
  return (
    <main className="wrap page stack loan ownBridge">
      <div className="flex spread">
        <span className="badge">
          {live ? "Mainnet · real funds" : "Test networks only"}
        </span>
        <a className="link" href="/borrow">
          Back to borrowing
        </a>
      </div>
      <section className="bridgeHeader stack">
        <h1>ZECNB Bridge</h1>
        <p>
          Lock {asset} in a 2-of-3 vault. Use the receipt as loan collateral on
          {live ? "BSC Mainnet" : "BSC Testnet"}, then repay and return to
          Zcash.
        </p>
        <div className="bridgePath">
          {["Zcash", "zZEC", "Loan", "Repay", "Burn", "Payout"].map(
            (item, i) => (
              <div key={item} data-live={!!v && i <= stage}>
                {i > 0 && <ArrowRight size={16} />}
                {item}
              </div>
            ),
          )}
        </div>
      </section>
      <section className="loanStats">
        {[
          ["Deposit", "0.003 " + asset],
          ["Principal", "0.50 " + stable],
          ["Repayment", "0.50075 " + stable],
          ["Net return", "0.0028 " + asset],
        ].map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      {!enabled && !live && <LocalRecord />}
      <div className="loanCols">
        <section className="box stack">
          <h2>
            {s && v
              ? s.owner === v.lender
                ? "Lender"
                : "Borrower"
              : live
                ? "NoirWallet mainnet"
                : "NoirWallet test"}
          </h2>
          {!enabled ? (
            <>
              <strong className="flex">
                <LockKeyhole size={16} />{" "}
                {live ? "Local signing only" : "Test deployment required"}
              </strong>
              <p>
                Wallet requests are disabled here.{" "}
                {live
                  ? "Use your verified local application."
                  : "Use a configured local build with Zcash testnet and BSC Testnet (97). Never send mainnet funds."}
              </p>
              <a
                href="https://github.com/laxmifashionmart-bit/zecnb/blob/main/docs/bridge.md"
                className="link"
              >
                Setup and test instructions
              </a>
            </>
          ) : (
            <>
              {!s && (
                <p>
                  {live
                    ? "Real funds. Use NoirWallet on Zcash mainnet and BSC 56."
                    : "Use NoirWallet Testnet Mode and BSC Testnet."}{" "}
                  The lender and borrower use separate accounts. Only use this
                  vault for one deposit.
                </p>
              )}
              {s && v && (
                <>
                  <code>{s.owner}</code>
                  <strong>
                    {phases[v.phase]} ·{" "}
                    {v.state === 1 && v.expiry <= v.now
                      ? "Expired"
                      : states[v.state]}
                  </strong>
                  {live && (
                    <p>
                      Two operators control custody. The offer locks 0.50 USDT
                      for up to 24 hours. Never repeat a ZEC transfer, including
                      after changing devices.
                    </p>
                  )}
                  {live && !v.ready && v.phase < 2 && (
                    <p>
                      Waiting for two recent operator confirmations. Repayment
                      and exits stay open.
                    </p>
                  )}
                  {v.paused && (
                    <p>
                      New borrowing halted. Repayment and redemption remain
                      available.
                    </p>
                  )}
                  {v.phase > 0 && (
                    <div>
                      Deposit · output {v.outputIndex}
                      <code>{v.depositId.slice(2)}</code>
                    </div>
                  )}
                  {v.phase >= 2 && (
                    <div>
                      Native recipient
                      <code>
                        {live
                          ? zAddress(v.destination, "return")
                          : testZ(v.destination)}
                      </code>
                    </div>
                  )}
                  {v.phase === 2 && (
                    <p>
                      Burn finalized. Native payout pending. Do not repeat the
                      burn.
                    </p>
                  )}
                  {v.phase === 3 && (
                    <div>
                      Verify this native payment in NoirWallet
                      <code>{v.payoutId.slice(2)}</code>
                    </div>
                  )}
                  {pending ? (
                    <>
                      <strong>{pending.label} · pending</strong>
                      {pending.id ? (
                        <code>{pending.id}</code>
                      ) : (
                        <label>
                          Transaction ID from Noir
                          <input
                            value={hash}
                            onChange={(e) => H(e.target.value)}
                          />
                        </label>
                      )}
                      {!pending.data && (
                        <p>
                          The operators check the vault after 24 confirmations.
                          Wait for both votes. Never resend.
                        </p>
                      )}
                      <button className="btn" disabled={busy} onClick={verify}>
                        Check settlement
                      </button>
                    </>
                  ) : p ? (
                    <>
                      <strong>{p.label}</strong>
                      <code>{p.to}</code>
                      {p.refund && (
                        <p>
                          {p.k === "deposit"
                            ? "Zcash account"
                            : "Return 0.0028 " + asset + " to"}{" "}
                          · {p.refund}
                        </p>
                      )}
                      {row(
                        "Estimated fee cap",
                        p.data
                          ? usd(p.fee) + " " + gas
                          : z(p.fee) + " " + asset,
                      )}
                      {p.data && (
                        <details>
                          <summary>Exact call · 0 {gas} value</summary>
                          <code>{p.data}</code>
                        </details>
                      )}
                      <label>
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => A(e.target.checked)}
                        />{" "}
                        I checked the{" "}
                        {live ? "mainnet accounts" : "test networks"},
                        destination and amount.{" "}
                        {p.k === "deposit"
                          ? "I have never funded this vault."
                          : ""}
                      </label>
                      <button
                        className="btn"
                        disabled={!ack || busy}
                        onClick={confirm}
                      >
                        Confirm in NoirWallet
                      </button>
                      <button className="link" onClick={() => P(undefined)}>
                        Cancel review
                      </button>
                    </>
                  ) : (
                    <>
                      {steps(v).map((k) => (
                        <button
                          className={
                            "btn " +
                            (["cancel", "revoke", "unlock", "redeem"].includes(
                              k,
                            )
                              ? "secondary"
                              : "")
                          }
                          key={k}
                          disabled={busy}
                          onClick={() =>
                            run(async (c, check) => {
                              const r = await review(c, s, k);
                              check();
                              P(r);
                            })
                          }
                        >
                          Review{" "}
                          {live ? names[k].replace("test ", "") : names[k]}
                        </button>
                      ))}
                      {!steps(v).length && v.phase < 2 && (
                        <p>
                          {v.state === 1
                            ? "Check both histories. The borrower needs an open offer and confirmed mint."
                            : "Check the other loan account."}
                        </p>
                      )}
                    </>
                  )}
                  <button className="link" disabled={busy} onClick={reset}>
                    Switch account
                  </button>
                  <button className="link" onClick={download}>
                    Export private journal
                  </button>
                </>
              )}
              <button
                className="btn secondary"
                disabled={busy}
                onClick={refresh}
              >
                <Wallet size={18} />
                {s ? "Refresh finalized state" : "Connect NoirWallet"}
              </button>
              <p role="status">{busy ? "Checking both networks…" : msg}</p>
            </>
          )}
        </section>
        <section className="box stack">
          {v ? (
            balances(v)
          ) : (
            <>
              <h2>How the vault works</h2>
              <p>
                Two of three operators verify a single deposit after 24
                confirmations. The loan receipt can move only between the
                parties and this loan.
              </p>
              <p>
                The borrower has seven days to repay. After a further 48 hours
                the lender may claim all collateral. A burn requests a separate
                native payout with a fixed 0.0002 {asset} miner fee.
              </p>
            </>
          )}
        </section>
      </div>
      <div className="summary">
        {live
          ? "Unaudited · loss of funds possible."
          : "Experimental · no monetary value."}{" "}
        Operators control redemption. A quorum can lose or misdirect funds.
        Transparent payments and the exported journal link both chains. This
        bridge cannot recover a deposit sent to another provider.
      </div>
    </main>
  );
}
