"use client";
import { useEffect, useRef, useState } from "react";
import { formatEther, isHash, type Address, type Hash } from "viem";
import { FlaskConical, ArrowUpRight, ChevronRight } from "lucide-react";
import { discover, type Choice } from "@/adapters/wallet";
import {
  bound97,
  balances97,
  review97,
  submit97,
  receipt97,
  router97,
  assets97,
  directions,
  path97,
  type Plan97,
  type Side97,
} from "@/adapters/testnet";
import { ensure, json } from "@/domain/amount";

const scan = "https://testnet.bscscan.com";
const faucet = "https://www.bnbchain.org/en/testnet-faucet";
const sides = ["Fund", "Buy", "Sell"] as const;
const actionText = {
  approve: "Approve exact amount",
  swap: "Swap",
  reset: "Reset allowance to zero",
};
type Session = Choice & { owner: Address };
type Balances = Awaited<ReturnType<typeof balances97>>;
type Pending = { plan: Plan97; hash?: Hash };
const storageKey = (a: Address) => "zecnb:97:pending:" + a;
function readPending(a: Address): Pending | undefined {
  const s = localStorage.getItem(storageKey(a));
  if (!s) return;
  const item = JSON.parse(s, (k, v) =>
    [
      "spend",
      "expected",
      "min",
      "deadline",
      "allowance",
      "gas",
      "gasPrice",
      "blockNumber",
      "reviewed",
      "value",
    ].includes(k)
      ? BigInt(v)
      : v,
  );
  ensure(
    item.plan.owner === a &&
      sides.includes(item.plan.side) &&
      (!item.hash || isHash(item.hash)),
    "Local request damaged. Check wallet activity.",
  );
  return item;
}
function reason(e: unknown) {
  const code = (e as { code?: number })?.code;
  if (code === 4001) return "Wallet request rejected.";
  if (code === 4902)
    return "Add BNB Smart Chain Testnet (97) in your wallet and reconnect.";
  if (e instanceof Error && e.constructor === Error && e.message.length < 140)
    return e.message;
  return "Could not verify the request. Check your wallet, testnet RPC and transaction history.";
}
export default function Testnet() {
  const [wallets, W] = useState<Choice[]>([]),
    [session, S] = useState<Session>(),
    [balances, B] = useState<Balances>();
  const [side, D] = useState<Side97>("Fund"),
    [input, I] = useState("0.001"),
    [floor, F] = useState("");
  const [review, R] = useState<Plan97>(),
    [pending, P] = useState<Pending>(),
    [info, M] = useState(""),
    [busy, L] = useState(false);
  const [last, H] = useState<Hash>();
  const live = useRef<Session | undefined>(undefined),
    lock = useRef(false);
  const [from, to] = directions[side];
  const missing = balances
    ? Object.entries(balances)
        .filter(([, value]) => value === undefined)
        .map(([coin]) => coin)
    : [];
  useEffect(() => discover(W), []);
  function clear() {
    live.current = undefined;
    S(undefined);
    B(undefined);
    P(undefined);
    R(undefined);
    H(undefined);
    M("Session cleared. Reconnect on chain 97.");
  }
  useEffect(() => {
    if (!session) return;
    const p = session.provider;
    const events = ["accountsChanged", "chainChanged", "disconnect"];
    events.forEach((k) => p.on?.(k, clear));
    function sync(e: StorageEvent) {
      if (session && e.key === storageKey(session.owner)) {
        P(readPending(session.owner));
        R(undefined);
        M("Test activity changed in another tab. Check your wallet.");
      }
    }
    window.addEventListener("storage", sync);
    return () => {
      events.forEach((k) => p.removeListener?.(k, clear));
      window.removeEventListener("storage", sync);
    };
  }, [session]);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    L(true);
    M("");
    try {
      await fn();
    } catch (e) {
      M(reason(e));
    } finally {
      lock.current = false;
      L(false);
    }
  }
  async function refresh(s: Session) {
    if (live.current === s) B(undefined);
    const b = await balances97(s.provider, s.owner);
    if (live.current === s) B(b);
  }
  async function connect(w: Choice) {
    const owner = await bound97(w.provider, undefined, true);
    const s = { ...w, owner };
    const prev = readPending(owner);
    live.current = s;
    S(s);
    P(prev);
    if (prev) M("Unresolved test request found. Check before continuing.");
    await refresh(s);
  }
  function change(next: Side97, value?: string) {
    D(next);
    I(value ?? (next === "Fund" ? "0.001" : ""));
    F("");
    R(undefined);
    M("");
    H(undefined);
  }
  async function reviewStep(s: Session) {
    R(undefined);
    const plan = await review97(s.provider, s.owner, side, input, floor);
    if (live.current === s) R(plan);
  }
  async function send(s: Session, plan: Plan97) {
    R(undefined);
    const key = storageKey(s.owner);
    ensure(navigator.locks, "Use a browser that supports Web Locks.");
    await navigator.locks.request(key, { ifAvailable: true }, async (held) => {
      ensure(
        held && !localStorage.getItem(key),
        "Wallet request pending. Check the other tab.",
      );
      let prompted = false;
      try {
        const hash = await submit97(s.provider, plan, () => {
          ensure(live.current === s, "Wallet changed.");
          localStorage.setItem(key, json({ plan }));
          prompted = true;
          P({ plan });
          M(
            "Confirm only on chain 97. Check the amount and the recipient in your wallet.",
          );
        });
        localStorage.setItem(key, json({ hash, plan }));
        if (live.current !== s) return;
        P({ hash, plan });
        M(
          "Submitted on testnet. Wait for four confirmations, then check the receipt.",
        );
      } catch (e) {
        if (prompted && (e as { code?: number })?.code === 4001) {
          localStorage.removeItem(key);
          P(undefined);
        }
        throw e;
      }
    });
  }
  async function check(s: Session, req: Pending) {
    const { plan, hash } = req;
    ensure(hash);
    const proof = await receipt97(s.provider, plan, hash);
    if (live.current !== s) return;
    const fee = " Gas paid " + formatEther(proof.fee) + " tBNB.";
    const key = storageKey(s.owner);
    ensure(
      readPending(s.owner)?.hash === hash,
      "Request changed in another tab.",
    );
    localStorage.removeItem(key);
    P(undefined);
    if (proof.status === "reverted") {
      change(plan.side, plan.input);
      F(plan.floor);
      M("Reverted on testnet." + fee);
    } else if (plan.action !== "swap") {
      change(plan.side, plan.input);
      F(plan.floor);
      M(
        (plan.action === "approve"
          ? "Exact approval confirmed."
          : "Allowance reset confirmed.") +
          fee +
          " Review the next step separately.",
      );
    } else {
      const next = plan.side === "Buy" ? "Sell" : "Buy";
      change(next, formatEther(proof.received));
      M(
        "Confirmed at block " +
          proof.blockNumber +
          ". Received " +
          formatEther(proof.received) +
          " " +
          directions[plan.side][1] +
          "." +
          fee,
      );
    }
    H(hash);
    // A balance read failure cannot undo or replace a verified receipt.
    try {
      await refresh(s);
    } catch {
      if (live.current === s)
        B({ tBNB: undefined, tUSDC: undefined, tCAKE: undefined });
    }
  }
  return (
    <>
      <div className="banner">
        <FlaskConical size={16} />
        BSC Testnet · Chain 97 · Test tokens only
      </div>
      <main className="page wrap narrow stack test97">
        <div className="stack">
          <h1>Test with faucet funds</h1>
          <p>
            Use a separate test wallet. Swap free tBNB for test USDC, buy test
            CAKE, then sell it back. Keep some tBNB for gas. No ZEC is deposited
            or converted here.
          </p>
        </div>
        <section className="box stack">
          <div className="split">
            <h2>{session ? "Test wallet" : "Connect a test wallet"}</h2>
            <a className="link" href={faucet} target="_blank" rel="noreferrer">
              Get free tBNB <ArrowUpRight size={15} />
            </a>
          </div>
          {session ? (
            <>
              <code>{session.owner}</code>
              <div className="test97balance">
                {(["tBNB", "tUSDC", "tCAKE"] as const).map((coin) => (
                  <div key={coin}>
                    <small>{coin}</small>
                    <div>
                      {balances?.[coin] !== undefined
                        ? formatEther(balances[coin])
                        : balances
                          ? "Unavailable"
                          : "—"}
                    </div>
                  </div>
                ))}
              </div>
              {missing.length > 0 && (
                <p className="warn" role="alert">
                  Wallet RPC could not read {missing.join(", ")}. Check the
                  chain 97 RPC in Noir, then refresh balances. An unavailable
                  balance is unknown.
                </p>
              )}
              {balances?.tBNB === 0n && (
                <p className="note">
                  This account has 0 tBNB. You need test tokens for funding and
                  gas. Use a separate test account. Sending from a known wallet
                  can link addresses publicly. Never send real BNB to get test
                  tokens.
                </p>
              )}
              <div className="flex">
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => run(() => refresh(session))}
                >
                  Refresh balances
                </button>
                <button disabled={busy} onClick={clear}>
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="note">
                Select BNB Smart Chain Testnet (97) in your EVM wallet. Test
                transactions are public. Only use tokens with no real value.
              </p>
              {wallets.length === 0 && (
                <p>
                  Open in a wallet browser or install an EVM wallet extension to
                  begin.
                </p>
              )}
              {wallets.map((w, i) => (
                <div className="flex" key={i}>
                  <button
                    disabled={busy}
                    className="btn small"
                    onClick={() => run(() => connect(w))}
                  >
                    Connect {w.name}
                  </button>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await w.provider.request({
                          method: "wallet_switchEthereumChain",
                          params: [{ chainId: "0x61" }],
                        });
                        M("Check the network, then connect.");
                      })
                    }
                  >
                    Switch to testnet
                  </button>
                </div>
              ))}
              <details>
                <summary>Network settings</summary>
                <p className="note">
                  Chain ID 97 · tBNB · RPC
                  https://bsc-testnet-rpc.publicnode.com · Explorer {scan}
                </p>
              </details>
            </>
          )}
        </section>
        {(info || busy || last) && (
          <div className="box stack" role="status">
            {info || (busy ? "Checking testnet…" : "")}
            {last && (
              <a
                className="link"
                target="_blank"
                rel="noreferrer"
                href={scan + "/tx/" + last}
              >
                View test receipt ↗
              </a>
            )}
          </div>
        )}
        {pending && session ? (
          <section className="box stack">
            <h2>
              {pending.hash
                ? "Check test transaction"
                : "Wallet status unknown"}
            </h2>
            <p>
              {pending.plan.side} · {actionText[pending.plan.action]} ·{" "}
              {pending.plan.input} {directions[pending.plan.side][0]}
            </p>
            {pending.hash && (
              <>
                <a
                  href={scan + "/tx/" + pending.hash}
                  target="_blank"
                  rel="noreferrer"
                  className="link"
                >
                  {pending.hash} ↗
                </a>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => run(() => check(session, pending))}
                >
                  Check receipt
                </button>
              </>
            )}
            <details>
              <summary>Recover an interrupted request</summary>
              <p className="note">
                Check wallet activity and the testnet explorer before clearing.
                Clearing this record cannot cancel a transaction or revoke an
                approval. Never submit twice.
              </p>
              <button
                disabled={busy}
                className="link"
                onClick={() =>
                  run(async () => {
                    const key = storageKey(session.owner);
                    await navigator.locks.request(
                      key,
                      { ifAvailable: true },
                      async (held) => {
                        ensure(
                          held &&
                            readPending(session.owner)?.hash === pending.hash,
                          "Request still active or changed.",
                        );
                        if (
                          window.confirm(
                            "Have you checked the wallet and confirmed that no request is pending?",
                          )
                        ) {
                          localStorage.removeItem(key);
                          P(undefined);
                          await refresh(session);
                        }
                      },
                    );
                  })
                }
              >
                Clear local record after checking wallet
              </button>
            </details>
          </section>
        ) : (
          <section className="box stack">
            <div className="controls flex">
              {sides.map((s, i) => (
                <button
                  className={"btn small" + (s === side ? "" : " secondary")}
                  aria-pressed={s === side}
                  key={s}
                  disabled={busy}
                  onClick={() => change(s)}
                >
                  {i + 1}. {s}
                </button>
              ))}
            </div>
            <div className="flex">
              <h2>{from}</h2>
              <ChevronRight color="var(--gold)" />
              <h2>{to}</h2>
            </div>
            <label className="field">
              Spend · {from}
              <input
                disabled={busy}
                inputMode="decimal"
                value={input}
                onChange={(e) => {
                  I(e.target.value);
                  R(undefined);
                  M("");
                }}
              />
            </label>
            {balances?.[from] !== undefined && from !== "tBNB" && (
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  const current = balances[from];
                  if (current !== undefined) I(formatEther(current));
                  R(undefined);
                }}
              >
                Use {from} balance
              </button>
            )}
            <label className="field">
              Minimum received · {to}
              <input
                disabled={busy}
                inputMode="decimal"
                value={floor}
                placeholder="Automatic · 0.5% maximum slippage"
                onChange={(e) => {
                  F(e.target.value);
                  R(undefined);
                  M("");
                }}
              />
            </label>
            <small>
              PancakeSwap V2 ·{" "}
              {side === "Fund"
                ? "tBNB wrapped by the router"
                : from + " → wrapped tBNB → " + to}
              . The stricter of your minimum and the rounded-up 0.5% slippage
              limit applies.
            </small>
            {review && session ? (
              <div className="box stack">
                <h2>{actionText[review.action]}</h2>
                {Object.entries({
                  "Expected output": formatEther(review.expected) + " " + to,
                  "Swap minimum": formatEther(review.min) + " " + to,
                  "Gas budget for this step":
                    formatEther(review.gas * review.gasPrice) + " tBNB",
                  "Quote block": String(review.blockNumber),
                  "Review expires": new Date(
                    Number(review.reviewed + 60n) * 1000,
                  ).toLocaleTimeString(),
                }).map(([k, v]) => (
                  <div key={k} className="split">
                    <span>{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
                <p>
                  {review.action === "swap"
                    ? "Swap " +
                      input +
                      " " +
                      from +
                      " to your connected wallet."
                    : review.action === "approve"
                      ? "Allow the router to spend exactly " +
                        input +
                        " " +
                        from +
                        ". Review the swap separately."
                      : "Clear the existing " +
                        from +
                        " allowance before approving this amount."}
                </p>
                <code>Router · {router97}</code>
                <details>
                  <summary>Inspect exact test call</summary>
                  <p>Recipient · {session.owner}</p>
                  <p>Path · {path97(side).join(" → ")}</p>
                  <p>Call target · {review.to}</p>
                  <code>{review.data}</code>
                </details>
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => run(() => send(session, review))}
                >
                  Confirm {review.action} on testnet
                </button>
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => R(undefined)}
                >
                  Cancel review
                </button>
              </div>
            ) : (
              <button
                className="btn"
                disabled={!session || busy || !input || balances?.tBNB === 0n}
                onClick={() => session && run(() => reviewStep(session))}
              >
                Review {side === "Fund" ? "test funding" : side.toLowerCase()}
              </button>
            )}
          </section>
        )}
        <details className="box">
          <summary>Contracts and test limits</summary>
          <p className="note">
            Maximum per request is 0.01 tBNB, 0.2 tUSDC or 10 tCAKE. Your wallet
            RPC reads balances and simulates each call. Pending test details are
            saved in this browser for recovery.
          </p>
          {Object.entries({ ...assets97, Router: router97 }).map(
            ([name, a]) => (
              <p key={name}>
                <a
                  className="link"
                  href={scan + "/address/" + a}
                  target="_blank"
                  rel="noreferrer"
                >
                  {name === "tBNB" ? "Wrapped tBNB" : name} · {a} ↗
                </a>
              </p>
            ),
          )}
        </details>
        <p className="note">
          For a simulated ZEC deposit without a wallet,{" "}
          <a className="link" href="/demo">
            open replay
          </a>
          . Mainnet ZEC purchases use real funds and separate wallet
          confirmations.
        </p>
      </main>
    </>
  );
}
