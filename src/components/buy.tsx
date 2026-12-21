"use client";
import { useEffect, useRef, useState } from "react";
import { formatUnits, isHash, type Hash } from "viem";
import { api, Wallets, type WalletState } from "./wallets";
import {
  sendBuy,
  checkNonce,
  noirTransaction,
  purchaseAccount,
  PurchaseFailure,
} from "@/adapters/submit";
import { ensure, raw, seconds } from "@/domain/amount";
import {
  purchaseIntent,
  initialPurchase,
  offerSchema,
  validateOffer,
  type Offer,
  type PurchaseState,
} from "@/domain/buy";
import type { Saved } from "@/domain/pilot";
import { spender } from "@/domain/market";
import { proof } from "@/domain/proof";
import { pilotKey, savePurchase } from "@/storage/pilot";
import { download } from "@/storage/replay";

const amount = (v: string | bigint, d = 18) => formatUnits(BigInt(v), d);
const labels = {
  approve: "Approve exact USDT",
  reset: "Reset previous allowance",
  swap: "Buy tokens",
  revoke: "Revoke USDT allowance",
};
type Props = {
  record: Saved;
  checkShielded: boolean;
  password: string;
  w: WalletState;
  save: (r: Saved) => void;
  disabled: boolean;
  enabled: boolean;
  onBusy: (b: boolean) => void;
};
export function Purchase({
  record,
  checkShielded,
  password,
  w,
  save,
  disabled,
  enabled,
  onBusy,
}: Props) {
  const { auth, ticket, source } = record;
  const plan = auth.terms.buy!;
  const t = purchaseIntent(auth.terms, ticket.minimum);
  const state = record.purchase ?? initialPurchase();
  const { pending, receipt, approved, steps } = state;
  const paid = raw(state.paid, true);
  const [offer, set] = useState<Offer>(),
    [message, notify] = useState(""),
    [submitting, setSubmitting] = useState(false),
    [replacing, setReplacing] = useState(false),
    [replacement, input] = useState("");
  // Only an explicit replacement can override the hash returned by the wallet.
  const candidate =
    pending?.hash && !replacing ? pending.hash : replacement.trim();
  const validHash = isHash(candidate) && !/^0x0{64}$/i.test(candidate);
  const [rejection, confirmRejection] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    set(undefined);
  }, [w.evm, record, enabled]);
  // Saving or releasing a pending transaction updates the local record.
  // Keep the failure visible until the next action or a different order.
  useEffect(() => {
    notify("");
    confirmRejection(false);
    setReplacing(false);
    input("");
  }, [w.evm, ticket.reference]);
  const connected = w.evm?.a === t.account;
  const noir = !!w.evm && noirTransaction(w.evm.p);
  const legacyApproval =
    pending?.offer.action === "approve" &&
    !pending.hash &&
    !pending.startedAt &&
    !approved &&
    !receipt &&
    !state.stopped;
  const units = (v: string | bigint) =>
    amount(v, t.decimals) + " " + plan.symbol;
  const query = { auth, ticket, source };
  const run = async (fn: () => Promise<void>) => {
    if (disabled || active.current) return;
    active.current = true;
    onBusy(true);
    notify("");
    try {
      if (!navigator.locks || !source || steps.length >= 12)
        throw new PurchaseFailure(
          "Order lock unavailable. Reopen the original funding record and check its transaction history.",
        );
      await navigator.locks.request(
        pilotKey,
        { ifAvailable: true },
        async (held) => {
          ensure(held, "Another tab is active.");
          await fn();
        },
      );
    } catch (e) {
      set(undefined);
      notify(
        e instanceof PurchaseFailure ||
          (e instanceof Error &&
            /^(Wallet disconnected|Wrong order|Wallet rejected a transaction field|Wallet canceled|Trade check:|Terms changed|Nonce changed|Nonce unavailable|Below your minimum|Expired review|Gas budget exceeded|Wallet simulation|Review expired|Order changed|Another tab|Account changed|Switch to|Route changed)/.test(
              e.message,
            ))
          ? e.message
          : pending
            ? "Transaction pending or unverified. Check wallet history and finality. Do not resend."
            : "Purchase check unavailable. Verify the original order and check wallet activity before continuing.",
      );
    } finally {
      active.current = false;
      onBusy(false);
    }
  };
  async function load(revoke = false) {
    ensure(
      !pending &&
        w.evm &&
        (!revoke ? enabled && !state.stopped && !receipt : approved),
    );
    await purchaseAccount(w.evm.p, t);
    const parsed = offerSchema.safeParse(
      await api(
        "zec-buy",
        {
          ...query,
          action: "review",
          ...(!revoke && checkShielded ? { checkShielded: true } : {}),
          paid: state.paid,
          revoke: revoke ? approved : undefined,
        },
        undefined,
        revoke ? undefined : w.access(auth.terms),
      ),
    );
    if (!parsed.success)
      throw new PurchaseFailure(
        "Purchase review · Invalid server response. No transaction sent.",
      );
    const next = parsed.data;
    ensure(
      (next.action === "revoke") === revoke,
      "Terms changed. Review the required wallet action.",
    );
    validateOffer(t, ticket, next, paid);
    if (approved)
      ensure(
        spender(approved) === spender(next.route) &&
          (revoke || next.action === "swap"),
        "Route changed. Revoke the prior allowance before a new approval.",
      );
    await purchaseAccount(w.evm.p, t);
    return next;
  }
  async function submit(shown: Offer) {
    ensure(w.evm && !pending);
    set(undefined);
    let current = record;
    const persist = async (next: PurchaseState) => {
      try {
        current = await savePurchase(current, next, password);
      } catch (error) {
        if (next.pending?.hash)
          throw new PurchaseFailure(
            "Local order · Could not save the transaction hash. Recover it from wallet history. Do not resend.",
          );
        if (error instanceof Error && error.message.startsWith("Order changed"))
          throw error;
        throw new PurchaseFailure(
          "Local order · Could not save the approval or swap step. Check browser storage and reopen the record before continuing.",
        );
      }
      save(current);
    };
    const startedAt = Date.now();
    const hash = await sendBuy(
      w.evm.p,
      t,
      ticket,
      paid,
      shown,
      () => load(shown.action === "revoke"),
      () => persist({ ...state, pending: { offer: shown, startedAt } }),
      () => persist(state),
    );
    await persist({ ...state, pending: { offer: shown, startedAt, hash } });
  }
  async function recoverRejectedApproval() {
    ensure(
      legacyApproval &&
        pending &&
        !replacement.trim() &&
        rejection &&
        connected &&
        noir &&
        w.evm,
    );
    const p = w.evm.p;
    const prior = pending.offer;
    await purchaseAccount(p, t);
    await checkNonce(p, t, prior.nonce);
    const check = await api<{ unused: boolean; nonce: number }>("zec-buy", {
      ...query,
      action: "check-approval",
      offer: prior,
      paid: state.paid,
    });
    ensure(check.unused === true && check.nonce === prior.nonce);
    await purchaseAccount(p, t);
    await checkNonce(p, t, prior.nonce);
    save(
      await savePurchase(record, { ...state, pending: undefined }, password),
    );
    confirmRejection(false);
    notify(
      "Rejected approval cleared. No transaction sent. Review the next step.",
    );
  }
  async function reconcile() {
    ensure(pending);
    const hash = candidate;
    ensure(validHash);
    const { action, route } = pending.offer;
    const approval = approved
      ? steps.findLast((s) => s.action === "approve")?.hash
      : undefined;
    const outcome = await api<{
      success: boolean;
      gas: string;
      receipt?: unknown;
    }>("zec-buy", {
      ...query,
      action: "receipt",
      offer: pending.offer,
      hash,
      approval,
    });
    ensure(typeof outcome.success === "boolean");
    const updated: PurchaseState = {
      ...state,
      paid: String(paid + raw(outcome.gas)),
      pending: undefined,
      steps: [
        ...steps,
        { action, gas: outcome.gas, hash: hash.toLowerCase() as Hash },
      ],
    };
    if (action === "swap") {
      updated.receipt = proof.parse(outcome.receipt);
      ensure(
        updated.receipt.target === t.target &&
          updated.receipt.recipient === t.account &&
          updated.receipt.purchase === hash.toLowerCase() &&
          updated.receipt.minimum === pending.offer.min,
      );
      if (outcome.success) updated.approved = undefined;
    } else if (outcome.success)
      updated.approved = action === "approve" ? route : undefined;
    if (!outcome.success) updated.stopped = true;
    save(await savePurchase(record, updated, password));
    setReplacing(false);
    input("");
  }
  return (
    <section className="box stack">
      <h2>
        {receipt?.status === "completed"
          ? "Purchase verified"
          : pending
            ? "Check BSC transaction"
            : "Protected purchase"}
      </h2>
      <code>
        {plan.symbol} · {t.target}
      </code>
      <p>
        {amount(t.spend)} USDT fixed spend · Your minimum {units(t.floor)} ·
        Protected minimum {units(ticket.binding!)}
      </p>
      <p>
        Gas used {amount(paid)} of {amount(t.gasCap)} BNB · Order ends{" "}
        {new Date(Number(t.expiry) * 1000).toLocaleString()}
      </p>
      {steps.map((s) => (
        <a
          className="link"
          href={"https://bscscan.com/tx/" + s.hash}
          key={s.hash}
          target="_blank"
          rel="noreferrer"
        >
          {labels[s.action]} · {s.hash.slice(0, 12)}… · {amount(s.gas)} BNB ↗
        </a>
      ))}
      {receipt && (
        <>
          <strong>
            {receipt.status === "completed"
              ? units(receipt.received) + " received"
              : "Swap reverted. Gas was spent."}
          </strong>
          <p>
            {receipt.venue} · Enforced minimum {units(receipt.minimum)}
          </p>
          <button
            className="btn secondary"
            onClick={() => download(receipt, "zecnb-bsc-buy")}
          >
            Export public purchase receipt
          </button>
          <a className="link" href="/portfolio">
            Open portfolio →
          </a>
        </>
      )}
      {state.stopped && (
        <p>
          Transaction reverted. The purchase has stopped. Check outstanding
          allowances.
        </p>
      )}
      {pending ? (
        <section className="stack">
          {submitting && !pending.hash ? (
            <strong role="status">
              {labels[pending.offer.action]} · Waiting for the wallet response.
              Do not resubmit.
            </strong>
          ) : (
            <>
              {pending.hash ? (
                <>
                  <strong role="status">
                    {labels[pending.offer.action]} · Transaction hash saved
                  </strong>
                  <a
                    className="link"
                    href={"https://bscscan.com/tx/" + pending.hash}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View on BscScan ↗ <code>{pending.hash}</code>
                  </a>
                  {!replacing && (
                    <p>Verify the saved hash below. No need to paste it.</p>
                  )}
                  <button
                    type="button"
                    className="link"
                    disabled={disabled}
                    aria-expanded={replacing}
                    onClick={() => {
                      input("");
                      notify("");
                      setReplacing(!replacing);
                    }}
                  >
                    {replacing ? "Use saved hash" : "Use a replacement hash"}
                  </button>
                </>
              ) : (
                <strong>
                  {labels[pending.offer.action]} · Pending or unknown. Check
                  wallet history. Do not resubmit.
                </strong>
              )}
              {(!pending.hash || replacing) && (
                <label className="field">
                  {pending.hash
                    ? "Replacement hash"
                    : "Transaction hash from wallet history"}{" "}
                  · nonce {pending.offer.nonce}
                  <input
                    value={replacement}
                    onChange={(e) => input(e.target.value)}
                    placeholder="0x…"
                    disabled={disabled}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={!!replacement.trim() && !validHash}
                  />
                  {!!replacement.trim() && !validHash && (
                    <small>
                      Enter a BSC transaction hash beginning with 0x followed by
                      64 hexadecimal digits.
                    </small>
                  )}
                </label>
              )}
              <button
                className="btn"
                disabled={disabled || !validHash}
                onClick={() => run(reconcile)}
              >
                Verify finalized transaction
              </button>
              <small>
                Verification checks the original nonce and exact transaction
                details. It sends no funds.
              </small>
            </>
          )}
          {legacyApproval && !replacement.trim() && (
            <section className="stack">
              <b>Did NoirWallet reject the nonce before opening a prompt?</b>
              <small>
                For error 4200 only. If a request was signed, submitted or is
                still waiting in the wallet, keep this step pending and use its
                hash above.
              </small>
              {!auth.terms.confidential && <Wallets w={w} />}
              {connected && noir ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={rejection}
                      onChange={(e) => confirmRejection(e.target.checked)}
                    />{" "}
                    NoirWallet rejected the nonce before signing. I checked that
                    no approval was sent or is pending.
                  </label>
                  <button
                    className="btn secondary"
                    disabled={!rejection || disabled}
                    onClick={() => run(recoverRejectedApproval)}
                  >
                    Check rejected approval
                  </button>
                  <small>
                    Checks the original nonce and allowance after the review
                    expires. No transaction will be sent.
                  </small>
                </>
              ) : (
                <p>
                  Connect the original NoirWallet BNB Chain account to check the
                  rejected approval.
                </p>
              )}
            </section>
          )}
        </section>
      ) : (!receipt && !state.stopped) || approved ? (
        <>
          {!auth.terms.confidential && <Wallets w={w} />}
          {!connected && (
            <p>Connect the original receiving wallet on BNB Smart Chain.</p>
          )}
          {approved && (
            <>
              <p>
                Exact allowance granted to {spender(approved)}. Revoke it if you
                stop before swapping.
              </p>
              <button
                disabled={disabled || !connected}
                className="btn secondary"
                onClick={() => run(async () => set(await load(true)))}
              >
                Review allowance revocation
              </button>
            </>
          )}
          {!receipt && !state.stopped && (
            <>
              <p>
                Recheck the funded balance, token and price before each step. If
                blocked, keep USDT. Approval alone does not buy tokens.
              </p>
              <button
                className="btn"
                disabled={!enabled || disabled || !connected}
                onClick={() => run(async () => set(await load()))}
              >
                Review next purchase step
              </button>
            </>
          )}
          {offer && connected && (
            <>
              <strong>
                {labels[offer.action]} · {offer.route.venue}
              </strong>
              {offer.action !== "revoke" && (
                <p>
                  Quote {units(offer.quote)} · Minimum {units(offer.min)}
                </p>
              )}
              <code>
                {offer.route.path.join(" → ")} {offer.route.fees.join(" / ")}
              </code>
              <code>Router · {spender(offer.route)}</code>
              {offer.action === "approve" && (
                <p>
                  Approve exactly {amount(t.spend)} USDT. This only grants an
                  allowance. Review the swap separately.
                </p>
              )}
              {offer.action !== "revoke" && (
                <small>
                  Estimates may move up to {Math.min(plan.slip, 5)} bps during
                  review. Your minimum stays protected.
                </small>
              )}
              <p>
                {noir ? "Reviewed fee limit" : "Maximum fee"}{" "}
                {amount(raw(offer.gas) * raw(offer.gasPrice))} BNB · Review
                expires{" "}
                {new Date(Number(offer.deadline) * 1000).toLocaleTimeString()}
              </p>
              <details>
                <summary>Exact call · chain 56 · 0 BNB value</summary>
                <code>{offer.to}</code>
                <code>{offer.data}</code>
              </details>
              <small>
                {noir &&
                  "NoirWallet chooses the nonce and fees. Check its maximum fee against the reviewed limit before signing. "}
                Reject changes in the wallet, including higher fees or an
                unlimited allowance. A reverted transaction costs gas.
              </small>
              <button
                className="btn"
                disabled={
                  disabled ||
                  (offer.action !== "revoke" && !enabled) ||
                  raw(offer.deadline) <= seconds(Date.now())
                }
                onClick={() =>
                  run(async () => {
                    setSubmitting(true);
                    try {
                      await submit(offer);
                    } finally {
                      setSubmitting(false);
                    }
                  })
                }
              >
                {labels[offer.action]} in wallet
              </button>
            </>
          )}
        </>
      ) : null}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
