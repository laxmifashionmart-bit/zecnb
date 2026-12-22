"use client";
import { useEffect, useEffectEvent, useState, useRef } from "react";
import { formatUnits, toHex } from "viem";
import { Purchase } from "./buy";
import "@/app/trade/exchange.css";
import {
  purchaseIntent,
  checkIndication,
  indicationSchema,
  type Selection,
  type Indication,
} from "@/domain/buy";
import {
  SessionChoice,
  SourceChoice,
  Wallets,
  type WalletState,
  api,
} from "@/components/wallets";
import { account } from "@/adapters/wallet";
import { shieldedFunding } from "@/adapters/funding-proof";
import type { NativeReceipt } from "@/domain/custody";
import { ensure, parse, raw, zat } from "@/domain/amount";
import { USDT } from "@/domain/registry";
import {
  bscHistoryNotice,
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
import { archiveCompleted } from "@/storage/history";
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
type Review = {
  auth: Auth;
  pricing: Pricing;
  dry?: unknown;
  firm?: Saved;
  available?: string;
};
const actionErrors = {
  preview:
    "No signed preview. Check your wallet signature, 1Click access, balance, amount and output minimum.",
  prepare: "No usable deposit. Refresh the quote. No transfer requested.",
  pay: "Check Noir activity before trying anything else. Never pay a deposit twice.",
  status:
    "Evidence unavailable. Check your wallet and try tracking later. Never resend.",
  archive:
    "Could not save encrypted history. Keep the local record and check browser storage.",
  unlock: "Could not open this browser’s receipt. Check the local password.",
};
type InputProof = ReturnType<typeof shieldedFunding>;
function InputCheck({
  proof,
  message,
  disabled,
  checking,
  check,
}: {
  proof?: InputProof;
  message: string;
  disabled: boolean;
  checking: boolean;
  check: () => void;
}) {
  return (
    <div className="stack summary">
      <b>Shielded input check</b>
      <small>
        Optional · ZECNB sends this transaction ID to Blockchair to check the
        source pool and exact public deposit after 24 confirmations. The check
        cannot identify the sender. If 1Click omits the ID, ZECNB may repeat
        this lookup during delivery checks and purchase reviews for this
        transfer until you reload or close the record.
      </small>
      <button
        className="btn secondary small"
        type="button"
        disabled={disabled}
        onClick={check}
      >
        {checking ? "Checking Zcash…" : "Check shielded inputs"}
      </button>
      {message && <p role="status">{message}</p>}
      {proof && (
        <>
          <strong>Shielded inputs verified · Block {proof.height}</strong>
          <small>
            {proof.confirmations} confirmations · No transparent inputs · Single
            matching deposit · Network fee {zec(BigInt(proof.feeZat))}
          </small>
          {!proof.withinFeeCap && (
            <p role="alert">Network fee exceeded the reviewed fee limit.</p>
          )}
        </>
      )}
    </div>
  );
}

export function Funding({
  w,
  selection,
  back,
}: {
  w: WalletState;
  selection?: Selection;
  back?: () => void;
}) {
  const plan = selection?.plan;
  const [buys, enable] = useState(false);
  const [trading, processing] = useState(false);
  function inspect(auth: Auth, p: Pricing, binding = 0n) {
    if (!auth.terms.buy) return;
    const t = purchaseIntent(auth.terms, p.minimum);
    checkIndication(t, indicationSchema.parse(p.market), binding);
  }

  const [live, L] = useState<boolean>(),
    [amount, A] = useState(selection?.zec ?? ""),
    [floor, F] = useState(selection?.minimum ?? ""),
    [cap, C] = useState(""),
    [password, K] = useState("");
  const [consent, Y] = useState(false),
    [accept, T] = useState(false),
    [review, R] = useState<Review>(),
    [saved, S] = useState<Saved>(),
    [locked, Q] = useState<boolean>();
  const [busy, B] = useState(false),
    [note, N] = useState(""),
    [txid, X] = useState(""),
    [result, U] = useState<Result>(),
    [clock, D] = useState(0);
  // An explorer lookup is opt-in for one exact ticket and Zcash ID. Never
  // persist the permission in the encrypted order or share it across tabs.
  const [checked, setChecked] = useState<{
      ticket: string;
      proof: InputProof;
    }>(),
    [checking, setChecking] = useState(false),
    [checkMessage, setCheckMessage] = useState("");
  const session = useRef(0);
  const candidate =
    saved?.source ?? (txid ? sourceId.safeParse(txid.trim()).data : undefined);
  const inputProof =
    saved?.auth.terms.shielded &&
    checked?.ticket === saved.ticket.signature &&
    checked.proof.source === candidate
      ? checked.proof
      : undefined;
  const barrier = useRef(false);
  // Async quote and payment checks can outlive a wallet or screen change.
  // Invalidate the entire in-flight action even if an account switches back.
  const activeReview = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const reviewPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (review) reviewPanel.current?.scrollIntoView({ block: "start" });
  }, [review]);
  useEffect(() => {
    if (note) feedback.current?.scrollIntoView({ block: "nearest" });
  }, [note]);
  const { evm, noir, source } = w;
  const gas = !!(saved ? saved.auth.terms.gasTopUp : selection?.gasTopUp);
  const payout = (n: string) =>
    gas ? formatUnits(raw(n, true), 18) + " BNB" : usdt(n);
  const [watch, setWatch] = useState(false);
  const canWatch = !!(
    live &&
    saved?.source &&
    !saved.purchase &&
    result &&
    !result.verified &&
    [
      "PENDING_DEPOSIT",
      "KNOWN_DEPOSIT_TX",
      "PROCESSING",
      "INCOMPLETE_DEPOSIT",
    ].includes(result.status)
  );

  const privateReady = !w.confidential || w.authorized;
  const supported = source !== "shielded" || !!noir?.supportsShielded;
  const trackingReady =
    !saved?.auth.terms.confidential ||
    (w.authorized && evm?.a === saved.auth.terms.recipient);
  function matches(auth: Auth) {
    const t = auth.terms;
    ensure(
      activeReview.current &&
        !!t.gasTopUp === !!selection?.gasTopUp &&
        !!t.confidential === w.confidential &&
        !!t.shielded === (source === "shielded") &&
        supported &&
        evm?.a === t.recipient &&
        noir?.refund === t.refund,
      "Wallet changed. Review the funding options again.",
    );
    w.access(t);
  }
  useEffect(() => {
    api<{ publicFunding?: boolean; zecBuys?: boolean }>("health")
      .then((h) => {
        L(h.publicFunding === true);
        enable(h.zecBuys === true);
      })
      .catch(() => L(false));
    try {
      Q(!!localStorage.getItem(pilotKey));
    } catch {
      N("Enable local storage for recovery and reload before funding.");
    }
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === pilotKey) {
        session.current++;
        setWatch(false);
        setChecked(undefined);
        setCheckMessage("");
        R(undefined);
        S(undefined);
        U(undefined);
        T(false);
        Y(false);
        K("");
        X("");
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
    return () => {
      activeReview.current = false;
    };
  }, [evm, noir, source, w.confidential, privateReady]);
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
    activeReview.current = true;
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
        /^(Trade check:|Quote expired|Network fee|Insufficient|Another funding|A funding|Deposit or|Wallet changed|Account changed|Switch to|Enter a plain|Too many decimals|Maximum is|Invalid value|Saved|Wallet disconnected|Use a|Noir account|Order changed|Unable to|No funding)/.test(
          e.message,
        )
      )
        text = e.message;
      if (phase === "preview" && (e as { code?: number } | null)?.code === 4001)
        text =
          "Signature declined in your BSC wallet. No deposit or transfer requested.";
      N(text);
    } finally {
      barrier.current = false;
      B(false);
    }
  }
  async function preview() {
    ensure(
      live &&
        evm &&
        noir &&
        consent &&
        supported &&
        privateReady &&
        !localStorage.getItem(pilotKey),
    );
    const recipient = await account(evm.p, false, evm.a);
    const principal = zat(amount),
      feeCap = zat(cap);
    ensure(
      principal + feeCap <= 5000000n,
      "Maximum is 0.05 ZEC including the fee budget.",
    );
    if (plan)
      ensure(
        buys && (!plan.spend || parse(floor) >= raw(plan.spend)),
        "Trade check: Minimum USDT must cover the fixed spend.",
      );
    const terms = pilotTerms.parse({
      confidential: w.confidential ? true : undefined,
      shielded: source === "shielded" ? true : undefined,
      gasTopUp: selection?.gasTopUp,
      buy: plan,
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
      parse(balance[source], 8, true) > principal,
      "Insufficient " + source + " ZEC for this amount plus fees.",
    );
    ensure(
      activeReview.current,
      "Wallet changed. Review the funding options again.",
    );
    w.access(terms);
    const signature = await evm.p.request({
      method: "personal_sign",
      params: [toHex(pilotMessage(terms, location.origin)), recipient],
    });
    const auth = authSchema.parse({ terms, signature });
    await quote(auth);
  }
  async function quote(auth: Auth) {
    const { terms } = auth;
    ensure(
      live &&
        evm &&
        noir &&
        consent &&
        supported &&
        privateReady &&
        !localStorage.getItem(pilotKey),
    );
    matches(auth);
    await account(evm.p, false, terms.recipient);
    const latest = await noir.current();
    ensure(
      parse(latest[source], 8, true) > raw(terms.amount),
      "Insufficient " + source + " ZEC for this amount plus fees.",
    );
    const { pricing, dry } = await api<{ pricing: Pricing; dry: unknown }>(
      "pilot",
      { action: "preview", auth },
      undefined,
      w.access(terms),
    );
    ensure(
      raw(pricing.minimum) >= raw(terms.floor) && pricing.expires > Date.now(),
    );
    matches(auth);
    inspect(auth, pricing);
    T(false);
    R({ auth, pricing, dry });
  }
  async function fee(auth: Auth, deposit: string) {
    ensure(noir && evm && noir.refund === auth.terms.refund, "Wallet changed.");
    await account(evm.p, false, auth.terms.recipient);
    matches(auth);
    const cost = await noir.fee(deposit, "standard", source);
    const balance = cost.balance;
    checkCost(
      auth.terms,
      cost.fee,
      cost.available,
      parse(balance[source], 8, true),
    );
    return { fee: String(cost.fee), available: String(cost.available) };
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
    matches(auth);
    await account(evm.p, false, auth.terms.recipient);
    await noir.current();
    const response = await api<{ ticket: Saved["ticket"]; pricing: Pricing }>(
      "pilot",
      { action: "prepare", auth, dry },
      undefined,
      w.access(auth.terms),
    );
    const ticket = ticketSchema.parse(response.ticket);
    checkTicket(auth.terms, ticket);
    ensure(
      !localStorage.getItem(used(ticket.deposit)) &&
        ticket.minimum === response.pricing.minimum &&
        ticket.estimate === response.pricing.estimate,
    );
    inspect(auth, response.pricing);
    if (plan)
      ensure(ticket.binding && ticket.binding === response.pricing.market?.min);
    const price = await fee(auth, ticket.deposit);
    matches(auth);
    checkTicket(auth.terms, ticket);
    R({
      auth,
      pricing: response.pricing,
      available: price.available,
      firm: { auth, ticket, fee: price.fee },
    });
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
    matches(auth);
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
          api<{ signature: string; unused: boolean; market?: Indication }>(
            "pilot",
            {
              action: "recheck",
              auth,
              ticket,
            },
            undefined,
            w.access(auth.terms),
          ),
          fee(auth, ticket.deposit),
        ]);
        ensure(
          confirmation.unused &&
            confirmation.signature === ticket.signature &&
            currentFee.fee === record.fee,
          "Network fee or deposit changed. Review again.",
        );
        checkTicket(auth.terms, ticket);
        if (auth.terms.buy) {
          ensure(
            ticket.binding &&
              confirmation.market &&
              review?.pricing.market &&
              JSON.stringify(confirmation.market.route) ===
                JSON.stringify(review.pricing.market.route),
            "Trade check: Route changed. Get a new quote.",
          );
          checkIndication(
            purchaseIntent(auth.terms, ticket.minimum),
            indicationSchema.parse(confirmation.market),
            raw(ticket.binding),
          );
        }
        matches(auth);
        await account(evm.p, false, auth.terms.recipient);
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
            matches(auth);
            ensure(
              localStorage.getItem(pilotKey) &&
                localStorage.getItem(used(ticket.deposit)),
              "Saved request missing. Check activity.",
            );
          },
          auth.terms.shielded ? "shielded" : "transparent",
          raw(record.fee),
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
  async function checkInputs() {
    ensure(saved?.auth.terms.shielded && candidate);
    const current = session.current;
    setChecking(true);
    setCheckMessage("");
    setChecked(undefined);
    try {
      const receipt = await api<NativeReceipt>("custody-proof", {
        id: candidate,
      });
      const proof = shieldedFunding({ ...saved, source: candidate }, receipt);
      if (current !== session.current) return;
      setChecked({ ticket: saved.ticket.signature, proof });
    } catch (e) {
      if (current !== session.current) return;
      if (result?.shieldedProof) U(undefined);
      setCheckMessage(
        e instanceof Error && e.message === "Wait for 24 Zcash confirmations."
          ? e.message
          : "Shielded inputs unverified. A mixed transaction, missing index data or a mismatched output cannot establish shielded funding.",
      );
    } finally {
      setChecking(false);
    }
  }
  async function track() {
    ensure(saved);
    const current = session.current;
    let record = saved;
    if (!record.source && txid) {
      record = { ...saved, source: sourceId.parse(txid.trim()) };
    }
    if (record.auth.terms.confidential) {
      ensure(
        evm && trackingReady,
        "Trade check: Authorize the original BSC wallet for confidential tracking.",
      );
      await account(evm.p, false, record.auth.terms.recipient);
    }
    if (current !== session.current) return;
    const check = await api<Result>(
      "pilot",
      {
        action: "status",
        auth: record.auth,
        ticket: record.ticket,
        source: record.source,
        ...(inputProof ? { checkShielded: true } : {}),
      },
      undefined,
      w.access(record.auth.terms),
    );
    if (current !== session.current) return;
    if (check.verified) {
      ensure(
        check.source === record.source &&
          (!check.shieldedProof ||
            (inputProof &&
              check.shieldedProof.height === inputProof.height &&
              check.shieldedProof.feeZat === inputProof.feeZat &&
              Number.isSafeInteger(check.shieldedProof.confirmations) &&
              check.shieldedProof.confirmations >= 24)) &&
          check.recipient === record.auth.terms.recipient &&
          check.destination?.length &&
          check.delivered &&
          raw(check.delivered) >= raw(record.ticket.minimum),
      );
      if (!saved.source) {
        await updateSource(record, password);
        if (current !== session.current) return;
        S(record);
      }
    }
    U(check);
    if (check.verified) setWatch(false);
  }
  const poll = useEffectEvent(() => {
    if (document.visibilityState === "visible" && !barrier.current)
      void run("status", track);
  });
  useEffect(() => {
    if (!watch || !canWatch || !trackingReady || busy || note) return;
    const id = window.setInterval(() => poll(), 30000);
    return () => clearInterval(id);
  }, [watch, canWatch, trackingReady, busy, note]);
  async function archive() {
    ensure(saved && result);
    await archiveCompleted(saved, result, password);
    if (back) {
      if (evm) void w.balances.refetch();
      if (noir)
        void noir
          .current()
          .then((balance) =>
            w.N((old) => (old === noir ? { ...old, balance } : old)),
          )
          .catch(() => {});
      back();
    } else
      location.assign(
        saved.auth.terms.shielded ? "/trade?source=shielded" : "/trade",
      );
  }
  const p = review?.pricing,
    firm = review?.firm;
  const expired = p && p.expires <= clock;
  const feedbackText = note && (
    <p ref={feedback} className="box warn" role="alert">
      {note}
    </p>
  );
  const overGas =
    plan &&
    evm &&
    w.balances.data &&
    raw(plan.gasCap) > BigInt(w.balances.data.bnb);
  let overZec = false;
  try {
    if (noir && amount)
      overZec = zat(amount) >= parse(noir.balance[source], 8, true);
  } catch {
    /* Invalid decimals are rejected in preview. */
  }
  let issue = "";
  try {
    const principal = amount ? zat(amount) : 0n;
    const fee = cap ? zat(cap) : 0n;
    const minimum = floor ? parse(floor) : 0n;
    if (principal + fee > 5000000n)
      issue = "Maximum is 0.05 ZEC including the fee budget.";
    else if (floor && plan?.spend && minimum < raw(plan.spend))
      issue =
        "Minimum USDT must cover the fixed spend of " + usdt(plan.spend) + ".";
  } catch {
    issue =
      "Enter positive amounts with up to 8 decimals for ZEC and 18 for " +
      (gas ? "BNB." : "USDT.");
  }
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
        A separate password encrypts this order on your device. Wallet
        credentials are never required here.
      </small>
    </label>
  );
  return (
    <>
      <main className="page wrap narrow stack fundZec">
        {back && !locked && (
          <button className="link" disabled={busy} onClick={back}>
            {gas ? "← Edit gas top-up" : "← Edit trade"}
          </button>
        )}
        <div className="fundIntro">
          <div className="flex spread">
            <span className="badge">
              <i />
              Mainnet · Real funds
            </span>
            <small>Zcash → BNB Smart Chain</small>
          </div>
          <h1>
            {locked
              ? gas && saved
                ? "Your BNB top-up"
                : "Your funding request"
              : gas
                ? "Get BNB for gas"
                : plan
                  ? "Buy " + plan.symbol + " with ZEC"
                  : "Fund BNB Chain with ZEC"}
          </h1>
          <p>
            {locked
              ? "Track your transfer and retrieve receipts on this device."
              : gas
                ? "Convert ZEC to native BNB with 1Click. Receiving BNB requires no gas. This is a separate payment. You review any token purchase afterwards."
                : plan
                  ? "Convert ZEC to USDT with 1Click. Your purchase requires separate approval and BNB for gas. If the price moves below your minimum, the USDT stays in your wallet."
                  : "Convert native ZEC into USDT with 1Click. Receiving USDT requires no BNB."}
          </p>
        </div>
        {locked !== undefined && (!locked || saved) && (
          <Progress
            purchase={!!(saved ? saved.auth.terms.buy : plan)}
            stage={
              saved
                ? saved.purchase?.receipt?.status === "completed"
                  ? 5
                  : saved.purchase?.pending || saved.purchase?.approved
                    ? 4
                    : result?.verified
                      ? 4
                      : 3
                : firm
                  ? 2
                  : review || (evm && noir)
                    ? 1
                    : 0
            }
          />
        )}
        {plan && !locked && live && !buys && (
          <p role="alert">Mainnet purchases are paused.</p>
        )}
        {live === false && (
          <div className="box stack" role="alert">
            <h2>Funding unavailable</h2>
            <p>
              The mainnet route is locked. Do not send funds.{" "}
              <a className="link" href="/demo">
                Open simulation
              </a>
            </p>
          </div>
        )}
        {locked !== false && feedbackText}
        {locked === undefined ? (
          !note && <p role="status">Checking for a saved funding request…</p>
        ) : locked ? (
          saved ? (
            <section className="box stack">
              <h2>
                {result?.verified
                  ? "BSC delivery verified"
                  : "Check your funding request"}
              </h2>
              {!result?.verified && (
                <p>
                  Single-use deposit · Sending ZEC again can duplicate the
                  payment. The provider report and BSC transfer confirm
                  delivery.
                </p>
              )}
              <p>
                {zec(saved.auth.terms.amount)} → at least{" "}
                {payout(saved.ticket.minimum)}
              </p>
              <code>BNB Chain recipient · {saved.auth.terms.recipient}</code>
              {saved.auth.terms.confidential && (
                <>
                  <Wallets w={w} />
                  <SessionChoice
                    w={w}
                    restore={saved.auth.terms.recipient}
                    disabled={busy || trading}
                  />
                </>
              )}
              <p className="note">
                Requested source ·{" "}
                {saved.auth.terms.shielded ? "Shielded" : "Transparent"} ZEC ·{" "}
                {saved.auth.terms.confidential
                  ? "Confidential settlement requested"
                  : "Public settlement"}
              </p>
              <details>
                <summary>Private tracking details</summary>
                <p>1Click reference · {saved.ticket.reference}</p>
                <p>Deposit for lookup only · {saved.ticket.deposit}</p>
                <p>Original cutoff · {display(saved.ticket.deadline)}</p>
                {saved.ticket.providerDeadline && (
                  <p>
                    1Click deadline · {display(saved.ticket.providerDeadline)}
                  </p>
                )}
                <p>
                  ZEC source ·{" "}
                  {saved.auth.terms.shielded ? "shielded" : "transparent"}
                </p>
                <p>Refund · {saved.auth.terms.refund}</p>
                <p>Network fee estimate · {zec(saved.fee)}</p>
              </details>
              {saved.source ? (
                <code>Zcash txid · {saved.source}</code>
              ) : (
                <label className="field">
                  If Noir sent ZEC, enter the txid from wallet history
                  <input
                    value={txid}
                    onChange={(e) => {
                      X(e.target.value);
                      U(undefined);
                      setChecked(undefined);
                      setCheckMessage("");
                    }}
                    placeholder="64 hexadecimal characters"
                    disabled={busy}
                  />
                </label>
              )}
              {saved.auth.terms.shielded && candidate && (
                <InputCheck
                  proof={inputProof}
                  message={checkMessage}
                  disabled={busy || trading}
                  checking={checking}
                  check={() => run("status", checkInputs)}
                />
              )}
              <button
                className="btn"
                disabled={!live || busy || trading || !trackingReady}
                onClick={() => run("status", track)}
              >
                Check provider and BSC
              </button>
              {canWatch && (
                <label className="watchDelivery">
                  <input
                    type="checkbox"
                    checked={watch}
                    disabled={busy || !trackingReady}
                    onChange={(event) => setWatch(event.target.checked)}
                  />{" "}
                  Check every 30 seconds while this tab is visible
                </label>
              )}
              {result && (
                <>
                  <p>Provider report · {result.status}</p>
                  {result.verified && result.delivered && result.available ? (
                    <>
                      <strong>
                        {payout(result.delivered)} received on chain 56
                      </strong>
                      <p>Balance when checked · {payout(result.available)}</p>
                      {result.shieldedProof ? (
                        <p>
                          1Click omitted the Zcash transaction ID. ZECNB checked
                          Blockchair for shielded inputs and matched the deposit
                          at block {result.shieldedProof.height} with{" "}
                          {result.shieldedProof.confirmations} confirmations.
                          {!gas &&
                            " The USDT contract, finalized BSC transfers and balance changes match the provider’s delivery."}
                        </p>
                      ) : (
                        <p>
                          {gas
                            ? "The provider’s Zcash ID matches."
                            : "The provider’s Zcash ID, USDT contract, finalized BSC transfers and balance changes match."}{" "}
                          This delivery check alone cannot establish the funding
                          source.
                        </p>
                      )}
                      {gas && (
                        <p>
                          The finalized BSC transactions and native BNB balance
                          increases match the 1Click report. This check uses
                          block balances and does not trace internal transfers.
                        </p>
                      )}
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
                              scope: result.shieldedProof
                                ? "ZECNB verified shielded ZEC inputs and the exact deposit using Blockchair. 1Click omitted the Zcash ID. BSC delivery verified separately."
                                : "Provider-linked native ZEC and independently verified BSC delivery. Recheck hashes separately.",
                              ...(result.shieldedProof
                                ? {
                                    shieldedProof: {
                                      height: result.shieldedProof.height,
                                      confirmations:
                                        result.shieldedProof.confirmations,
                                      feeZat: result.shieldedProof.feeZat,
                                    },
                                  }
                                : {}),
                              zecTxid: result.source,
                              zecZatoshis: saved.auth.terms.amount,
                              chain: 56,
                              ...(gas
                                ? {
                                    asset: "BNB",
                                    native: true,
                                    method:
                                      "Finalized block balance change and 1Click payout",
                                  }
                                : { usdt: USDT }),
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
                  ) : result.issue === "bsc-history" ? (
                    <p role="status">Delivery unverified. {bscHistoryNotice}</p>
                  ) : result.issue === "check-shielded" ? (
                    <p role="status">
                      Delivery unverified. 1Click omitted the Zcash transaction
                      ID.{" "}
                      {inputProof
                        ? "The deposit matches. Select Check provider and BSC again."
                        : "Use the original transaction ID from NoirWallet. Select Check shielded inputs, then Check provider and BSC."}
                    </p>
                  ) : result.issue === "shielded-unverified" ? (
                    <p role="status">
                      Delivery unverified. Wait for 24 Zcash confirmations,
                      confirm the original ID in NoirWallet and retry Check
                      provider and BSC for this request. Never resend ZEC.
                    </p>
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
              {saved.auth.terms.buy &&
                saved.source &&
                saved.ticket.binding &&
                (result?.verified || saved.purchase) && (
                  <Purchase
                    record={saved}
                    checkShielded={
                      !!(inputProof && result?.verified && result.shieldedProof)
                    }
                    password={password}
                    save={S}
                    w={w}
                    disabled={busy || trading}
                    enabled={
                      !!live && buys && !!result?.verified && trackingReady
                    }
                    onBusy={processing}
                  />
                )}
              {saved.auth.terms.buy && !result?.verified && (
                <p>Purchase review unlocks after USDT delivery is verified.</p>
              )}
              {result?.verified &&
                saved.source &&
                (!saved.auth.terms.buy ||
                  saved.purchase?.receipt?.status === "completed") &&
                !saved.purchase?.approved &&
                !saved.purchase?.pending && (
                  <div className="archivePanel stack">
                    <button
                      className="btn"
                      disabled={busy || trading}
                      onClick={() => run("archive", archive)}
                    >
                      Archive &amp; return to trade
                    </button>
                    <small>
                      Save this completed order in Portfolio on this device with
                      the same password. No new payment is started.
                    </small>
                  </div>
                )}
              <details>
                <summary>Close this record</summary>
                <p>
                  Keep your evidence first. Clearing this encrypted record
                  cannot cancel a payment. Never clear a pending request to
                  retry. Closing the record removes access to this purchase.
                  {saved.auth.terms.buy &&
                    "Check and revoke any unused USDT allowance first."}
                </p>
                <button
                  disabled={busy || trading || !!saved.purchase?.pending}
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
              <h2>1. Connect your accounts</h2>
              <Wallets w={w} />
              <SourceChoice w={w} disabled={busy || !!review} />
              <SessionChoice w={w} disabled={busy || !!review || !live} />
            </section>
            <section className="box stack">
              <h2>2. Set your terms</h2>
              {plan && (
                <>
                  <code>
                    {plan.symbol} · {plan.target} · {plan.decimals} decimals
                  </code>
                  <strong>
                    Minimum {formatUnits(raw(plan.floor), plan.decimals)}{" "}
                    {plan.symbol} · {plan.slip} bps slippage
                  </strong>
                  <p>
                    Spend{" "}
                    {plan.spend
                      ? usdt(plan.spend)
                      : "the firm guaranteed USDT minimum"}
                    . Gas cap {formatUnits(raw(plan.gasCap), 18)} BNB. Latest
                    purchase {display(Number(plan.expiry) * 1000)}.
                  </p>
                  <small>
                    Confirm the contract with its issuer. An upgrade, malicious
                    token or transfer restriction may cause loss. A simulated
                    sale does not guarantee future sales.
                  </small>
                </>
              )}
              <p>
                Maximum 0.05 ZEC including the fee budget. NoirWallet sets the
                final network fee.
              </p>
              <div className="fundInputs">
                {(
                  [
                    ["ZEC to convert", amount, A],
                    ["Maximum network fee · ZEC", cap, C],
                    [
                      gas
                        ? "Minimum BNB to receive"
                        : "Minimum USDT to receive",
                      floor,
                      F,
                    ],
                  ] as const
                ).map(([name, value, set]) => (
                  <label key={name} className="field">
                    {name}
                    <input
                      inputMode="decimal"
                      placeholder="0.00"
                      autoComplete="off"
                      maxLength={115}
                      disabled={busy || !!review}
                      value={value}
                      onChange={(e) => {
                        set(e.target.value);
                        Y(false);
                        N("");
                      }}
                    />
                  </label>
                ))}
              </div>
              {issue && (
                <p className="warn" role="alert">
                  {issue}
                </p>
              )}
              {overZec && (
                <p className="warn" role="alert">
                  Insufficient {source} ZEC. Leave room for the network fee.
                </p>
              )}
              {overGas && (
                <p className="warn" role="alert">
                  Insufficient BNB for this gas limit. Edit the trade or add
                  BNB.
                </p>
              )}
              {gas ? (
                <code>Native BNB · chain 56</code>
              ) : (
                <code>USDT · chain 56 · {USDT}</code>
              )}
              {evm && <code>Recipient · {evm.a}</code>}
              {noir && (
                <code>
                  ZEC source · {source} · Public refund · {noir.refund}
                </code>
              )}
              <p>
                1Click · 0.5% slippage · Irreversible conversion. ZECNB and
                1Click receive both addresses. Deposits and payouts are public
                and can be linked. Execution and refund times vary.
              </p>
              <details>
                <summary>Mainnet terms and eligibility</summary>
                <p>
                  Use only your own wallets, on your own initiative, where
                  lawful. Restricted persons and anyone located, organized,
                  incorporated or ordinarily resident in a restricted
                  jurisdiction under the provider terms may not use this
                  service. Do not mask the origin of funds, evade screening or
                  act for a restricted person.
                </p>
                <p>
                  1Click routes the conversion through the NEAR Intents
                  protocol. You assume wallet, network, software, asset and
                  bridge risks, including loss, delays, price changes,
                  stablecoin depegging and bridge failure. Screening can block
                  funds indefinitely. This tool offers no recommendation or
                  inducement to trade.
                </p>
                <p>
                  To the extent permitted by law, you release Intents Technology
                  and its affiliates, officers, directors, employees,
                  contractors and agents from all liability. They disclaim all
                  express, implied and statutory warranties and do not guarantee
                  pricing, execution or uptime. Using ZECNB gives you no direct
                  contract with or rights against Intents Technology.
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
                I control both accounts, accept the mainnet terms and choose{" "}
                {source} ZEC for a public deposit. I am eligible to use 1Click.
              </label>
              {!review && (
                <>
                  <p className="note">
                    Your BSC signature verifies wallet ownership. It cannot
                    transfer tokens.
                  </p>
                  <button
                    disabled={
                      !privateReady ||
                      !supported ||
                      !live ||
                      (plan !== undefined && !buys) ||
                      !evm ||
                      !noir ||
                      !consent ||
                      !amount ||
                      !floor ||
                      !!issue ||
                      overZec ||
                      !!overGas ||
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
              <section ref={reviewPanel} className="box stack reviewPanel">
                <h2>
                  {firm
                    ? "4. Review real ZEC payment"
                    : "3. Review signed estimate"}
                </h2>
                <div className="summary stack">
                  <p>Expected net · {payout(p.estimate)}</p>
                  <strong>Provider minimum · {payout(p.minimum)}</strong>
                </div>
                {plan && p.market && (
                  <>
                    <p>
                      {firm ? "Fixed" : "Proposed"} spend{" "}
                      {usdt(plan.spend ?? p.minimum)} · Estimated surplus{" "}
                      {usdt(
                        String(raw(p.estimate) - raw(plan.spend ?? p.minimum)),
                      )}
                    </p>
                    <p>
                      Estimated{" "}
                      {formatUnits(raw(p.market.quote), plan.decimals)}{" "}
                      {plan.symbol} · Impact{" "}
                      {formatUnits(BigInt(p.market.impact), 2)}%
                    </p>
                    <strong>
                      Protected minimum{" "}
                      {formatUnits(raw(p.market.min), plan.decimals)}{" "}
                      {plan.symbol}
                    </strong>
                    <code>
                      PancakeSwap {p.market.route.venue} ·{" "}
                      {p.market.route.path.join(" → ")}{" "}
                      {p.market.route.fees.join(" / ")}
                    </code>
                    <small>
                      BNB provision {formatUnits(raw(p.market.gas), 18)} · Buy
                      and reverse sale simulated. At settlement a new quote must
                      clear the protected minimum.
                    </small>
                  </>
                )}
                <small>
                  Provider time estimate after confirmation ·{" "}
                  {p.seconds == null ? "Unavailable" : p.seconds + " seconds"}.
                  Withdrawal fee · {p.withdrawFee ?? "unreported"}. Refund fee ·{" "}
                  {p.refundFee ?? "unreported"}. Provider fees are reflected in
                  output.
                </small>
                <p className={expired ? "warn" : "reviewTimer"}>
                  {expired
                    ? "Review expired. Request fresh terms."
                    : `Review within ${Math.max(0, Math.ceil((p.expires - clock) / 1000))} seconds`}{" "}
                  · ZECNB cutoff {display(p.deadline)}
                </p>
                {firm ? (
                  <>
                    <code>1Click deposit · {firm.ticket.deposit}</code>
                    {firm.ticket.providerDeadline && (
                      <p>
                        1Click deadline ·{" "}
                        {display(firm.ticket.providerDeadline)}. The longer
                        provider window does not extend this review.
                      </p>
                    )}
                    {!w.hide && review.available && (
                      <p>
                        Available for this transfer after fees ·{" "}
                        {zec(review.available)}
                      </p>
                    )}
                    <p>Estimated network fee · {zec(firm.fee)}</p>
                    <strong>
                      Total estimated debit ·{" "}
                      {zec(raw(firm.auth.terms.amount) + raw(firm.fee))}
                    </strong>
                    <p>
                      One payment from {source} ZEC ·{" "}
                      {w.confidential ? "Confidential" : "Public"} 1Click
                      settlement. The fee is an estimate. NoirWallet sets the
                      final fee. Confirm the source, amount, address and fee in
                      NoirWallet.
                    </p>
                    <label className="fundChoice">
                      <input
                        disabled={busy}
                        type="checkbox"
                        checked={accept}
                        onChange={(e) => T(e.target.checked)}
                      />
                      {plan &&
                        "I accept the fixed spend and protected token minimum. "}
                      I accept the final minimum and authorize one real payment
                      request in Noir.
                    </label>
                    <button
                      disabled={
                        busy ||
                        expired ||
                        !accept ||
                        !privateReady ||
                        !supported ||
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
                        busy ||
                        expired ||
                        password.length < 12 ||
                        !live ||
                        !supported ||
                        !privateReady
                      }
                      className="btn"
                      onClick={() => run("prepare", prepare)}
                    >
                      Prepare single-use deposit
                    </button>
                  </>
                )}
                {expired && clock < review.auth.terms.issued + 600000 && (
                  <button
                    className="btn secondary"
                    disabled={
                      busy ||
                      !consent ||
                      !evm ||
                      !noir ||
                      !privateReady ||
                      !supported ||
                      !live ||
                      !!overGas ||
                      overZec
                    }
                    onClick={() => run("preview", () => quote(review.auth))}
                  >
                    Refresh estimate with verified wallet
                  </button>
                )}
                <button className="link" disabled={busy} onClick={reset}>
                  Cancel and edit terms
                </button>
              </section>
            )}
          </>
        )}
        {locked === false && feedbackText}
        {busy && <p role="status">Checking your request…</p>}
        <div className="flex spread">
          <a className="link" href="/privacy">
            Privacy &amp; terms
          </a>
          {!plan && !locked && (
            <a
              className="link"
              href={source === "shielded" ? "/trade?source=shielded" : "/trade"}
            >
              Trade tokens →
            </a>
          )}
        </div>
      </main>
    </>
  );
}

function Progress({ stage, purchase }: { stage: number; purchase: boolean }) {
  const labels = [
    "Wallet",
    "Review",
    "Deposit",
    "Delivery",
    ...(purchase ? ["Purchase"] : []),
  ];
  return (
    <ol className="fundSteps" aria-label="Funding progress">
      {labels.map((label, n) => (
        <li
          key={label}
          aria-current={stage === n ? "step" : undefined}
          className={stage > n ? "done" : ""}
        >
          {stage > n && <span aria-label="Complete">✓ </span>}
          {label}
        </li>
      ))}
    </ol>
  );
}
