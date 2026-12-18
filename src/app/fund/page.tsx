"use client";
import { useEffect, useState, useRef } from "react";
import { formatUnits, toHex } from "viem";
import { Wallets, useWallet, api } from "@/components/wallets";
import { signInvite } from "@/domain/invitation";
import { account } from "@/adapters/wallet";
import { ensure, parse, raw, zat } from "@/domain/amount";
import { USDT } from "@/domain/registry";
import {
  pilotTerms,
  authSchema,
  ticketSchema,
  pilotMessage,
  checkTicket,
  checkCost,
  sourceId,
  type Saved,
  type Pricing,
  type Auth,
  type Result,
} from "@/domain/pilot";
import { download } from "@/storage/replay";
import {
  markAttempt,
  updateSource,
  pilotKey,
  recoverPilot,
  used,
} from "@/storage/pilot";

const zec = (n: string | bigint) => formatUnits(BigInt(n), 8) + " ZEC";
const usdt = (n: string) => formatUnits(raw(n, true), 18) + " USDT";
const display = (ms: number) => new Date(ms).toLocaleString();
type Review = { auth: Auth; pricing: Pricing; dry?: unknown; firm?: Saved };
const actionErrors = {
  preview:
    "No signed preview. Check the authorized wallet, 1Click access, balance, amount and USDT minimum.",
  prepare: "No usable deposit. Refresh the quote. No transfer requested.",
  pay: "Check Noir activity before trying anything else. Never pay a deposit twice.",
  status:
    "Evidence unavailable. Check your wallet and try tracking later. Never resend.",
  unlock: "Could not open this browser’s receipt. Check the local password.",
};
export default function Fund() {
  const w = useWallet();
  const [inviteRequired, requireFile] = useState(false),
    [invite, setFile] = useState<File>();
  const [live, L] = useState<boolean>(),
    [amount, A] = useState(""),
    [floor, F] = useState(""),
    [cap, C] = useState(""),
    [password, K] = useState("");
  const [consent, Y] = useState(false),
    [accept, T] = useState(false),
    [review, R] = useState<Review>(),
    [saved, S] = useState<Saved>(),
    [locked, Q] = useState(true);
  const [busy, B] = useState(false),
    [note, N] = useState(""),
    [source, X] = useState(""),
    [result, U] = useState<Result>(),
    [clock, D] = useState(0);
  const barrier = useRef(false);
  const { evm, noir } = w;
  useEffect(() => {
    api<{ zecPilot: boolean; inviteRequired?: boolean }>("health")
      .then((h) => {
        requireFile(!!h.inviteRequired);
        L(h.zecPilot);
      })
      .catch(() => L(false));
    try {
      Q(!!localStorage.getItem(pilotKey));
    } catch {
      N("Enable local storage for recovery.");
    }
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === pilotKey) {
        R(undefined);
        S(undefined);
        U(undefined);
        T(false);
        Q(!!localStorage.getItem(pilotKey));
        N("Funding activity changed in another tab. Reopen the record.");
      }
    };
    window.addEventListener("storage", sync);
    const timer = setInterval(() => D(Date.now()), 1000);
    return () => {
      window.removeEventListener("storage", sync);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    R(undefined);
    T(false);
    Y(false);
  }, [evm, noir]);
  function reset() {
    T(false);
    R(undefined);
    N("");
  }
  async function run(
    phase: keyof typeof actionErrors,
    fn: () => Promise<void>,
  ) {
    if (barrier.current) return;
    barrier.current = true;
    B(true);
    N("");
    try {
      await fn();
    } catch (e) {
      let text = actionErrors[phase];
      if (
        phase !== "unlock" &&
        e instanceof Error &&
        e.constructor === Error &&
        /^(Quote expired|Network fee|Insufficient|Another funding|A funding|Deposit or|Wallet changed|Account changed|Switch to|Enter a plain|Too many decimals|Test cap|Invalid value|Saved|Wallet disconnected|Use a|Noir account|Order changed|Unable to|No funding)/.test(
          e.message,
        )
      )
        text = e.message;
      N(text);
    } finally {
      barrier.current = false;
      B(false);
    }
  }
  async function preview() {
    ensure(live && evm && noir && consent && !localStorage.getItem(pilotKey));
    const recipient = await account(evm.p, false, evm.a);
    const principal = zat(amount),
      feeCap = zat(cap);
    ensure(
      principal + feeCap <= 5000000n,
      "Test cap is 0.05 ZEC including the fee budget.",
    );
    const terms = pilotTerms.parse({
      nonce: crypto.randomUUID(),
      issued: Date.now(),
      recipient,
      refund: noir.refund,
      amount: String(principal),
      floor: String(parse(floor)),
      feeCap: String(feeCap),
    });
    const balance = await noir.current();
    ensure(
      parse(balance.transparent, 8, true) > principal,
      "Insufficient transparent ZEC for this amount plus fees.",
    );
    if (inviteRequired)
      ensure(invite && invite.size < 350, "Use a ZECNB invitation file only.");
    const invitation =
      inviteRequired && invite
        ? await signInvite(
            await invite.text(),
            pilotMessage(terms, location.origin),
          )
        : undefined;
    const signature = await evm.p.request({
      method: "personal_sign",
      params: [toHex(pilotMessage(terms, location.origin)), recipient],
    });
    const auth = authSchema.parse({ terms, signature, invitation });
    await account(evm.p, false, terms.recipient);
    await noir.current();
    const { pricing, dry } = await api<{ pricing: Pricing; dry: unknown }>(
      "pilot",
      { action: "preview", auth },
    );
    ensure(
      raw(pricing.minimum) >= raw(terms.floor) && pricing.expires > Date.now(),
    );
    R({ auth, pricing, dry });
  }
  async function fee(auth: Auth, deposit: string) {
    ensure(noir && evm && noir.refund === auth.terms.refund, "Wallet changed.");
    await account(evm.p, false, auth.terms.recipient);
    const cost = await noir.fee(deposit, "standard", "transparent");
    const balance = await noir.current();
    checkCost(
      auth.terms,
      cost.fee,
      cost.available,
      parse(balance.transparent, 8, true),
    );
    return String(cost.fee);
  }
  async function prepare() {
    ensure(
      review?.dry &&
        review.pricing.expires > Date.now() &&
        consent &&
        evm &&
        noir,
    );
    const { auth, dry } = review;
    await account(evm.p, false, auth.terms.recipient);
    await noir.current();
    const response = await api<{ ticket: Saved["ticket"]; pricing: Pricing }>(
      "pilot",
      { action: "prepare", auth, dry },
    );
    const ticket = ticketSchema.parse(response.ticket);
    checkTicket(auth.terms, ticket);
    ensure(
      !localStorage.getItem(used(ticket.deposit)) &&
        ticket.minimum === response.pricing.minimum &&
        ticket.estimate === response.pricing.estimate,
    );
    const price = await fee(auth, ticket.deposit);
    checkTicket(auth.terms, ticket);
    R({ auth, pricing: response.pricing, firm: { auth, ticket, fee: price } });
  }
  async function pay() {
    ensure(
      live &&
        navigator.locks &&
        noir &&
        evm &&
        accept &&
        consent &&
        review?.firm &&
        password.length >= 12,
    );
    const record = review.firm,
      { auth, ticket } = record;
    await navigator.locks.request(
      pilotKey,
      { ifAvailable: true },
      async (held) => {
        ensure(
          held && !localStorage.getItem(pilotKey),
          "Another funding request is pending.",
        );
        checkTicket(auth.terms, ticket);
        const [confirmation, currentFee] = await Promise.all([
          api<{ signature: string; unused: boolean }>("pilot", {
            action: "recheck",
            auth,
            ticket,
          }),
          fee(auth, ticket.deposit),
        ]);
        ensure(
          confirmation.unused &&
            confirmation.signature === ticket.signature &&
            currentFee === record.fee,
          "Network fee or deposit changed. Review again.",
        );
        checkTicket(auth.terms, ticket);
        await markAttempt(record, password);
        Q(true);
        S(record);
        R(undefined);
        T(false);
        await account(evm.p, false, auth.terms.recipient);
        const hash = await noir.sendPilot(
          ticket.deposit,
          raw(auth.terms.amount),
          () => {
            checkTicket(auth.terms, ticket);
            ensure(
              localStorage.getItem(pilotKey) &&
                localStorage.getItem(used(ticket.deposit)),
              "Saved request missing. Check activity.",
            );
          },
        );
        const sent = { ...record, source: sourceId.parse(hash) };
        S(sent);
        await updateSource(sent, password);
        N(
          "Noir returned a transaction ID. Delivery is still unverified. Check progress below.",
        );
      },
    );
  }
  async function track() {
    ensure(saved);
    let record = saved;
    if (!record.source && source) {
      record = { ...saved, source: sourceId.parse(source.trim()) };
    }
    const check = await api<Result>("pilot", {
      action: "status",
      auth: record.auth,
      ticket: record.ticket,
      source: record.source,
    });
    if (check.verified) {
      ensure(
        check.source === record.source &&
          check.recipient === record.auth.terms.recipient &&
          check.destination?.length &&
          check.delivered &&
          raw(check.delivered) >= raw(record.ticket.minimum),
      );
      if (!saved.source) {
        await updateSource(record, password);
        S(record);
      }
    }
    U(check);
  }
  const p = review?.pricing,
    firm = review?.firm;
  const expired = p && p.expires <= clock;
  const keyField = (
    <label className="field">
      Local recovery password · at least 12 characters
      <input
        type="password"
        autoComplete="off"
        maxLength={512}
        value={password}
        onChange={(e) => K(e.target.value)}
        disabled={busy}
      />
      <small>
        Use a new password. Never enter your wallet password or recovery phrase.
        This password stays on this device.
      </small>
    </label>
  );
  return (
    <>
      <div className="banner">Mainnet · Real funds · Private pilot</div>
      <main className="page wrap narrow stack fundZec">
        <h1>Fund BNB Chain with ZEC</h1>
        <p>
          Send native transparent ZEC from Noir and receive USDT in your BNB
          Smart Chain wallet. No token purchase or BSC approval. You don’t need
          BNB to receive USDT.
        </p>
        {live === false && (
          <div className="box stack" role="alert">
            <h2>Funding unavailable</h2>
            <p>
              The private mainnet route is locked. Do not send funds.{" "}
              <a className="link" href="/demo">
                Open simulation
              </a>
            </p>
          </div>
        )}
        {note && (
          <p className="box" role="status">
            {note}
          </p>
        )}
        {locked ? (
          saved ? (
            <section className="box stack">
              <h2>
                {result?.verified
                  ? "BSC delivery verified"
                  : "Check your funding request"}
              </h2>
              <strong>Do not send again.</strong>
              <p>
                Check Noir history if the wallet closed, timed out or rejected
                the request. A transaction ID alone cannot prove delivery.
              </p>
              <p>
                {zec(saved.auth.terms.amount)} → at least{" "}
                {usdt(saved.ticket.minimum)}
              </p>
              <code>BNB Chain recipient · {saved.auth.terms.recipient}</code>
              <details>
                <summary>Private tracking details</summary>
                <p>1Click reference · {saved.ticket.reference}</p>
                <p>Deposit for lookup only · {saved.ticket.deposit}</p>
                <p>Deadline · {display(saved.ticket.deadline)}</p>
                <p>Refund · {saved.auth.terms.refund}</p>
                <p>Network fee estimate · {zec(saved.fee)}</p>
              </details>
              {saved.source ? (
                <code>Zcash txid · {saved.source}</code>
              ) : (
                <label className="field">
                  If Noir sent ZEC, enter the txid from wallet history
                  <input
                    value={source}
                    onChange={(e) => {
                      X(e.target.value);
                      U(undefined);
                    }}
                    placeholder="64 hexadecimal characters"
                    disabled={busy}
                  />
                </label>
              )}
              <button
                className="btn"
                disabled={!live || busy}
                onClick={() => run("status", track)}
              >
                Check provider and BSC
              </button>
              {result && (
                <>
                  <p>Provider report · {result.status}</p>
                  {result.verified && result.delivered && result.available ? (
                    <>
                      <strong>
                        {usdt(result.delivered)} received on chain 56
                      </strong>
                      <p>Balance when checked · {usdt(result.available)}</p>
                      <p>
                        Source txid matched the provider report. Verified the
                        USDT contract, finalized BSC transfers and balance
                        changes. This does not prove shielded origin.
                      </p>
                      {result.destination?.map((hash, i) => (
                        <a
                          key={hash}
                          className="link"
                          href={"https://bscscan.com/tx/" + hash}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Block {result.blocks?.[i]} · {hash} ↗
                        </a>
                      ))}
                      <button
                        className="btn secondary"
                        onClick={() =>
                          download(
                            {
                              app: "ZECNB",
                              scope:
                                "Provider-linked native ZEC and independently verified BSC delivery. Recheck hashes separately.",
                              zecTxid: result.source,
                              zecZatoshis: saved.auth.terms.amount,
                              chain: 56,
                              usdt: USDT,
                              recipient: result.recipient,
                              transactions: result.destination,
                              blocks: result.blocks,
                              deliveredRaw: result.delivered,
                              minimumRaw: result.minimum,
                              decimals: 18,
                            },
                            "zecnb-mainnet-evidence",
                          )
                        }
                      >
                        Export linked transaction evidence
                      </button>
                      <small>
                        Sharing this file links your public Zcash and BSC
                        transactions. It excludes the private authorization,
                        balance, refund details and provider signature.
                      </small>
                    </>
                  ) : (
                    <p>
                      Delivery unverified. Wait for confirmations. For a failed,
                      incomplete, refunded or delayed transfer, use the private
                      reference to contact provider support. Refunds can incur
                      fees.
                    </p>
                  )}
                </>
              )}
              <details>
                <summary>Close this record</summary>
                <p>
                  Keep your evidence first. Clearing this encrypted record
                  cannot cancel a payment. Never clear a pending request to
                  retry.
                </p>
                <button
                  disabled={busy}
                  className="link"
                  onClick={() =>
                    run("unlock", async () => {
                      await navigator.locks.request(
                        pilotKey,
                        { ifAvailable: true },
                        async (held) => {
                          ensure(
                            held &&
                              (await recoverPilot(password)).ticket
                                .signature === saved.ticket.signature,
                          );
                          if (
                            window.confirm(
                              "Have you independently confirmed the request is settled, refunded or never broadcast? This deletes local recovery data.",
                            )
                          ) {
                            localStorage.removeItem(pilotKey);
                            location.reload();
                          }
                        },
                      );
                    })
                  }
                >
                  Remove after reconciling with Noir
                </button>
              </details>
            </section>
          ) : (
            <section className="box stack">
              <h2>Resume an existing request</h2>
              {keyField}
              <button
                disabled={busy || password.length < 12}
                className="btn"
                onClick={() =>
                  run("unlock", async () => S(await recoverPilot(password)))
                }
              >
                Open local record
              </button>
            </section>
          )
        ) : (
          <>
            <section className="box stack">
              <h2>1. Connect your own wallets</h2>
              {inviteRequired && (
                <label className="field">
                  ZECNB pilot invitation
                  <input
                    type="file"
                    accept=".txt"
                    disabled={busy || !!review}
                    onChange={(e) => setFile(e.target.files?.[0])}
                  />
                  <small>
                    Select only the ZECNB-pilot.txt file supplied privately. It
                    stays on this device. Never choose a wallet or backup file.
                  </small>
                </label>
              )}
              <Wallets w={w} />
              <p className="note">
                Use{" "}
                <a
                  className="link"
                  href="https://zknoir.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  NoirWallet
                </a>{" "}
                on Zcash mainnet and the authorized BSC account on chain 56. No
                automatic network switch or unshielding.
              </p>
            </section>
            <section className="box stack">
              <h2>2. Set your terms</h2>
              <p>
                Maximum 0.05 ZEC including the fee budget. Your wallet sets the
                final network fee. Review it before signing.
              </p>
              {(
                [
                  ["ZEC to convert", amount, A],
                  ["Maximum network fee · ZEC", cap, C],
                  ["Minimum USDT to receive", floor, F],
                ] as const
              ).map(([name, value, set]) => (
                <label key={name} className="field">
                  {name}
                  <input
                    inputMode="decimal"
                    disabled={busy || !!review}
                    value={value}
                    onChange={(e) => set(e.target.value)}
                  />
                </label>
              ))}
              <code>USDT · chain 56 · {USDT}</code>
              {evm && <code>Recipient · {evm.a}</code>}
              {noir && (
                <code>Transparent source and refund · {noir.refund}</code>
              )}
              <p>
                1Click processes a public, irreversible conversion with 0.5%
                quote slippage. Network fees, delays, screening, loss and
                refunds are possible. ZECNB and 1Click receive both wallet
                addresses. Transactions may be linked. No guaranteed execution,
                price or refund time.
              </p>
              <details>
                <summary>Private pilot terms</summary>
                <p>
                  Only the registered operator controlling both wallets may
                  test. Restricted persons and jurisdictions are excluded. You
                  assume wallet, transfer, bridge and smart contract risks. For
                  this application you release Intents Technology and its
                  affiliates, officers, directors, employees, contractors and
                  agents from liability to the extent permitted by law. They
                  provide no warranties, pricing, execution or uptime
                  guarantees. Use through this application creates no direct
                  contract or rights against them.
                </p>
                <a
                  className="link"
                  href="https://docs.near-intents.org/security-compliance/terms-of-service"
                  target="_blank"
                  rel="noreferrer"
                >
                  Provider terms ↗
                </a>
              </details>
              <label className="fundChoice">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy || !!review}
                  onChange={(e) => Y(e.target.checked)}
                />
                I control both wallets, accept the pilot terms and choose public
                transparent ZEC. I am eligible to use 1Click.
              </label>
              {!review && (
                <>
                  <p className="note">
                    Sign a message in the BSC wallet to verify ownership for
                    quote access. This cannot transfer tokens.
                  </p>
                  <button
                    disabled={
                      !live ||
                      !evm ||
                      !noir ||
                      !consent ||
                      (inviteRequired && !invite) ||
                      !amount ||
                      !floor ||
                      !cap ||
                      busy
                    }
                    className="btn"
                    onClick={() => run("preview", preview)}
                  >
                    Verify wallet &amp; preview conversion
                  </button>
                </>
              )}
            </section>
            {review && p && (
              <section className="box stack">
                <h2>
                  {firm
                    ? "4. Review real ZEC payment"
                    : "3. Review signed estimate"}
                </h2>
                <p>Expected net · {usdt(p.estimate)}</p>
                <strong>Provider minimum · {usdt(p.minimum)}</strong>
                <small>
                  Provider time estimate after confirmation ·{" "}
                  {p.seconds == null ? "Unavailable" : p.seconds + " seconds"}.
                  Withdrawal fee · {p.withdrawFee ?? "unreported"}. Refund fee ·{" "}
                  {p.refundFee ?? "unreported"}. Provider fees are reflected in
                  output.
                </small>
                <p>
                  {expired
                    ? "Review expired. Request fresh terms."
                    : `Review within ${Math.max(0, Math.ceil((p.expires - clock) / 1000))} seconds`}{" "}
                  · Deposit deadline {display(p.deadline)}
                </p>
                {firm ? (
                  <>
                    <code>1Click deposit · {firm.ticket.deposit}</code>
                    <p>Estimated network fee · {zec(firm.fee)}</p>
                    <strong>
                      Total estimated debit ·{" "}
                      {zec(raw(firm.auth.terms.amount) + raw(firm.fee))}
                    </strong>
                    <p>
                      Check the exact address, amount, transparent funding
                      source and fee inside Noir. Reject any change. Do not pay
                      manually or after the deadline.
                    </p>
                    <label className="fundChoice">
                      <input
                        disabled={busy}
                        type="checkbox"
                        checked={accept}
                        onChange={(e) => T(e.target.checked)}
                      />
                      I accept the final minimum and authorize one real payment
                      request in Noir.
                    </label>
                    <button
                      disabled={
                        busy ||
                        expired ||
                        !accept ||
                        !consent ||
                        !evm ||
                        !noir ||
                        !live
                      }
                      className="btn"
                      onClick={() => run("pay", pay)}
                    >
                      Open Noir to send {zec(firm.auth.terms.amount)}
                    </button>
                  </>
                ) : (
                  <>
                    {keyField}
                    <p>
                      Preparing creates a single-use deposit. It does not send
                      ZEC. Confirm the recipient-specific network fee next.
                    </p>
                    <button
                      disabled={
                        busy || expired || password.length < 12 || !live
                      }
                      className="btn"
                      onClick={() => run("prepare", prepare)}
                    >
                      Prepare single-use deposit
                    </button>
                  </>
                )}
                <button className="link" disabled={busy} onClick={reset}>
                  Cancel and edit terms
                </button>
              </section>
            )}
          </>
        )}
        {busy && <p role="status">Checking your request…</p>}
        <a className="link" href="/privacy">
          Privacy and risks
        </a>
      </main>
    </>
  );
}
