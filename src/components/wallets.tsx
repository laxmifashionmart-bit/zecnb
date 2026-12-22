"use client";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Wallet, ShieldCheck } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Address } from "viem";
import {
  account,
  connectNoir,
  noirEvm,
  noirCapabilities,
  discover,
  type Choice,
  type Noir,
  type Provider,
} from "@/adapters/wallet";
import { startSession } from "@/adapters/confidential";
import type { PilotTerms } from "@/domain/pilot";
import { fmt } from "@/domain/amount";
export const privacy =
  "Shielded ZEC can hide the sender. Deposit, refund and BNB Chain activity remain public. The provider sees the route and wallet addresses.";
export async function api<T>(
  name: string,
  body?: unknown,
  signal?: AbortSignal,
  session?: string,
): Promise<T> {
  const response = await fetch(
    "/api/" + name,
    body
      ? {
          method: "POST",
          signal,
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: {
            "Content-Type": "application/json",
            ...(session && (name === "pilot" || name === "zec-buy")
              ? { "x-zecnb-session": session }
              : {}),
          },
          body: JSON.stringify(body),
        }
      : { signal, cache: "no-store" },
  );
  if (!response.ok && (name === "pilot" || name === "zec-buy")) {
    const { reason } = await response.json().catch(() => ({}));
    if (typeof reason === "string") throw Error("Trade check: " + reason);
    if (response.status === 429)
      throw Error(
        "Trade check: Too many requests. Wait a minute before trying again.",
      );
    if (response.status === 403)
      throw Error(
        "Trade check: Wallet verification expired or failed. Reconnect and review again.",
      );
  }
  if (!response.ok) throw Error("Check unavailable");
  return response.json();
}
type Bal = {
  bnb: string;
  usdt: string;

  allowance: string;
  time: string;
  block: string;
};
export function useWallet() {
  const [walletNotice, setWalletNotice] = useState("");
  const [confidential, chooseConfidential] = useState(false);
  const [session, login] = useState<Awaited<ReturnType<typeof startSession>>>();
  const [preferred, setSource] = useState<"transparent" | "shielded">();
  // A new link may opt into a shielded review. It may never downgrade one.
  useEffect(() => {
    const pick = () => {
      if (new URLSearchParams(location.search).get("source") === "shielded")
        setSource("shielded");
    };
    pick();
    window.addEventListener("popstate", pick);
    return () => window.removeEventListener("popstate", pick);
  }, []);
  const source = preferred ?? "transparent";
  function preferShielded() {
    setSource((old) => old ?? "shielded");
  }
  const [evm, B] = useState<{ a: Address; p: Provider }>(),
    [noir, N] = useState<Noir>(),
    [hide, H] = useState(false);
  const query = useQueryClient();
  const balances = useQuery({
    queryKey: ["balance", evm?.a],
    enabled: !!evm,
    refetchInterval: 15000,
    gcTime: 0,
    queryFn: async () => {
      if (!evm) throw Error();
      await account(evm.p, false, evm.a);
      return api<Bal>("balances", { account: evm.a });
    },
  });
  useEffect(() => {
    if (!evm) return;
    const clear = () => {
      setWalletNotice(
        "Wallet connection changed. Reconnect and verify both accounts before continuing.",
      );
      B(undefined);
      login(undefined);
      query.removeQueries({ queryKey: ["balance"] });
    };
    const names = ["accountsChanged", "chainChanged", "disconnect"];
    names.forEach((n) => evm.p.on?.(n, clear));
    return () => names.forEach((n) => evm.p.removeListener?.(n, clear));
  }, [evm, query]);
  useEffect(() => {
    if (!session) return;
    if (session.evm !== evm) {
      login(undefined);
      return;
    }
    const t = setTimeout(
      () => login(undefined),
      Math.max(0, session.expires - Date.now()),
    );
    return () => clearTimeout(t);
  }, [session, evm]);
  function access(terms: PilotTerms) {
    if (!terms.confidential) return;
    if (
      !session ||
      session.evm !== evm ||
      evm.a !== terms.recipient ||
      session.expires <= Date.now()
    )
      throw Error(
        "Trade check: Connect the original BSC account and authorize 1Click again.",
      );
    return session.token;
  }
  return {
    walletNotice,
    setWalletNotice,
    confidential,
    chooseConfidential,
    login,
    access,
    authorized: !!session && session.evm === evm,
    source,
    setSource,
    preferShielded,
    evm,
    noir,
    hide,
    B,
    N,
    H,
    balances,
  };
}
export type WalletState = ReturnType<typeof useWallet>;
export function Wallets({
  w,
  compact = false,
}: {
  w: WalletState;
  compact?: boolean;
}) {
  const [capabilities, inspect] =
    useState<ReturnType<typeof noirCapabilities>>();
  const dlg = useRef<HTMLDialogElement>(null);
  const [list, L] = useState<Choice[]>([]),
    [err, E] = useState(""),
    [busy, P] = useState(false),
    [side, S] = useState(""),
    [switcher, T] = useState<Choice>();
  useEffect(() => {
    if (side === "BSC") return discover(L);
  }, [side]);
  function open(s: string) {
    inspect(undefined);
    S(s);
    E("");
    T(undefined);
    dlg.current?.showModal();
  }
  const { evm, noir, hide, balances } = w;
  async function connect(choice?: Choice, change = false, zcashOnly = false) {
    P(true);
    E("");
    T(undefined);
    try {
      if (!choice) {
        const zec = await connectNoir(() => {
          w.N(undefined);
          w.B((current) =>
            current?.p === noirEvm()?.provider ? undefined : current,
          );
          w.login(undefined);
          w.setWalletNotice(
            "Noir account or connection changed. Reconnect and verify both accounts before continuing.",
          );
        });
        w.N(zec);
        if (Number(zec.balance.shielded) > 0) w.preferShielded();
        if (!evm && !zcashOnly) choice = noirEvm();
      }
      if (choice) {
        if (change)
          await choice.provider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0x38" }],
          });
        const a = await account(choice.provider, true);
        w.B({ a, p: choice.provider });
      }
      w.setWalletNotice("");
      dlg.current?.close();
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Switch to")) {
        T(choice);
        E("BNB Smart Chain required.");
      } else if (
        e instanceof Error &&
        /^(Update Noir|Noir is still syncing|Noir account balance)/.test(
          e.message,
        )
      )
        E(e.message);
      else
        E(
          choice
            ? "Connection unavailable or canceled. Check your wallet, permissions and network."
            : "Unable to connect. Unlock Noir Wallet, check site permissions and try again.",
        );
    } finally {
      P(false);
    }
  }
  return (
    <div className="stack walletPanel">
      <div className="flex walletActions">
        <button
          disabled={busy}
          className={"btn small " + (noir ? "secondary" : "")}
          onClick={() => open("Noir")}
        >
          <Wallet size={17} />
          {noir ? "Noir connected" : "Connect Noir"}
        </button>
        <button
          disabled={busy}
          className="btn small secondary"
          onClick={() => open("BSC")}
        >
          {evm
            ? hide
              ? "BSC connected"
              : evm.a.slice(0, 6) + "…" + evm.a.slice(-4)
            : "Connect BSC"}
        </button>
        <button
          className="icon"
          aria-label="Toggle balances"
          aria-pressed={hide}
          title={hide ? "Show balances" : "Hide balances"}
          onClick={() => w.H(!hide)}
        >
          {hide ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      {w.walletNotice && (
        <p className="warn" role="status">
          {w.walletNotice}
        </p>
      )}
      {!compact && !hide && noir && (
        <p className="note">
          ZEC · Shielded {noir.balance.shielded} · Transparent{" "}
          {noir.balance.transparent}
        </p>
      )}
      {!compact && !hide && evm && (
        <p className="note">
          {balances.isError
            ? "Balance check unavailable"
            : balances.data
              ? ["bnb", "usdt"]
                  .map(
                    (k) =>
                      fmt(BigInt(balances.data[k as keyof Bal]), 18, 8) +
                      " " +
                      k.toUpperCase(),
                  )
                  .join(" · ") +
                " · finalized #" +
                balances.data.block
              : "Checking balances…"}
        </p>
      )}
      <dialog
        ref={dlg}
        aria-label={side + " wallet"}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          S("");
          L([]);
        }}
      >
        <div className="stack">
          <h2>{side} wallet</h2>
          <p className="note">
            BSC balance checks share your address with ZECNB and the RPC
            provider. No signature is required to connect.
          </p>
          <small>
            Switching accounts? In NoirWallet, open <b>Edit accounts</b> and
            select only the account you want to use on both networks.
          </small>
          {side === "Noir" && !noir && !evm && (
            <p className="note">
              NoirWallet can connect both Zcash and BNB Chain. Check the BSC
              receiving account before signing.
            </p>
          )}
          {side === "Noir" && (
            <>
              <button
                className="link"
                disabled={busy}
                onClick={() => inspect(noirCapabilities())}
              >
                Check Noir compatibility
              </button>
              {capabilities === null ? (
                <p role="status">
                  Noir was not detected. Unlock or install the desktop extension
                  and retry.
                </p>
              ) : (
                capabilities && (
                  <div className="summary stack" role="status">
                    <strong>Noir version · {capabilities.version}</strong>
                    <p>
                      {capabilities.zcash
                        ? "Zcash detected"
                        : "Zcash unavailable"}{" "}
                      · {capabilities.evm ? "EVM detected" : "No EVM provider"}
                    </p>
                    <p className="note">
                      Optional interfaces ·{" "}
                      {[
                        capabilities.sessions && "Multichain",
                        capabilities.tokens && "Token list",
                        capabilities.bitcoin && "Bitcoin",
                        capabilities.solana && "Solana beta",
                        capabilities.near && "NEAR beta",
                      ]
                        .filter(Boolean)
                        .join(", ") || "none detected"}
                    </p>
                    <small>
                      Local check · Source selection requires Noir 1.0.27 or
                      later.
                    </small>
                  </div>
                )
              )}
            </>
          )}
          {side === "Noir" ? (
            noir ? (
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (w.evm?.p === noirEvm()?.provider) w.B(undefined);
                  w.login(undefined);
                  void noir
                    .disconnect()
                    .catch(() => E("Check site permissions in Noir."));
                  w.N(undefined);
                  dlg.current?.close();
                }}
              >
                Disconnect Noir
              </button>
            ) : (
              <>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => connect()}
                >
                  Connect Noir mainnet
                </button>
                {!evm && (
                  <button
                    disabled={busy}
                    className="link"
                    onClick={() => connect(undefined, false, true)}
                  >
                    Zcash access only
                  </button>
                )}
                <a
                  className="link"
                  href="https://zknoir.com"
                  target="_blank"
                  rel="noreferrer"
                >
                  Get Noir for desktop ↗
                </a>
              </>
            )
          ) : evm ? (
            <>
              <code>{evm.a}</code>
              <button
                className="btn"
                onClick={() => {
                  w.B(undefined);
                  w.login(undefined);
                  dlg.current?.close();
                }}
              >
                Disconnect BSC
              </button>
            </>
          ) : list.length ? (
            list.map((item, i) => (
              <button
                disabled={busy}
                key={i}
                onClick={() => connect(item)}
                className="btn"
              >
                {item.name}
              </button>
            ))
          ) : (
            <p>No EVM wallet detected for BNB Smart Chain.</p>
          )}
          {side === "Noir" && <small>{privacy}</small>}
          {busy && <p role="status">Waiting for wallet…</p>}
          {err && (
            <p role="alert" className="warn">
              {err}
            </p>
          )}
          {switcher && (
            <button
              disabled={busy}
              className="btn"
              onClick={() => connect(switcher, true)}
            >
              Switch to BNB Smart Chain
            </button>
          )}
          <button
            disabled={busy}
            className="btn secondary"
            onClick={() => dlg.current?.close()}
          >
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}

export function SourceChoice({
  w,
  disabled = false,
}: {
  w: WalletState;
  disabled?: boolean;
}) {
  const [refreshing, pending] = useState(false);
  const [error, note] = useState("");
  const { noir } = w;
  const shielded = w.source === "shielded";
  async function refresh() {
    if (!noir || disabled || refreshing) return;
    pending(true);
    note("");
    try {
      const balance = await noir.current();
      w.N((old) => (old === noir ? { ...old, balance } : old));
    } catch {
      note("Noir balance unavailable. Reconnect if the account changed.");
    } finally {
      pending(false);
    }
  }
  return (
    <div className="stack sourcePanel">
      <div className="flex spread">
        <b>ZEC source</b>
        {noir && (
          <button
            className="link"
            onClick={refresh}
            disabled={disabled || refreshing}
          >
            {refreshing ? "Refreshing…" : "Refresh ZEC"}
          </button>
        )}
      </div>
      <div className="switch" role="group" aria-label="ZEC funding source">
        {(["transparent", "shielded"] as const).map((mode) => (
          <button
            type="button"
            className={w.source === mode ? "chosen" : ""}
            disabled={disabled || refreshing}
            key={mode}
            aria-pressed={w.source === mode}
            onClick={() => w.setSource(mode)}
          >
            {mode === "shielded" ? "Shielded" : "Transparent"}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {shielded ? (
        <>
          <div className="shieldSummary">
            <ShieldCheck size={18} aria-hidden />
            <span>
              {noir && !w.hide
                ? noir.balance.shielded + " ZEC shielded"
                : "Shielded inputs requested"}
            </span>
          </div>
          {!noir ? (
            <small>
              NoirWallet connects Zcash and BNB Chain. Funding requires shielded
              ZEC plus the Zcash fee.
            </small>
          ) : !noir.supportsShielded ? (
            <p role="alert">
              Shielded funding needs a confirmed NoirWallet version of 1.0.27 or
              later and a shielded address.
            </p>
          ) : Number(noir.balance.shielded) === 0 && !w.hide ? (
            <small>
              No shielded funds. Shielding is a separate transaction in
              NoirWallet. Refresh ZEC after it settles.
            </small>
          ) : null}
          <small>
            Shielded ZEC hides the input address. The 1Click deposit amount,
            public refund address and BSC activity can be linked.
          </small>
          <details>
            <summary>What can be verified?</summary>
            <p className="note">
              NoirWallet builds and signs the transaction. ZECNB checks the
              selected account, source balance and estimated fee. It never
              switches funding pools. A wallet request alone cannot prove the
              inputs used or Incognito mode.
            </p>
            <p className="note">
              1Click and ZECNB receive your transparent refund address and BSC
              recipient. Separate BSC accounts can still be linked by timing,
              amounts and gas transfers.
            </p>
          </details>
        </>
      ) : (
        <small>Transparent ZEC and BSC activity are public.</small>
      )}
    </div>
  );
}
export function SessionChoice({
  w,
  disabled,
  restore,
}: {
  w: WalletState;
  disabled?: boolean;
  restore?: Address;
}) {
  const [busy, B] = useState(false),
    [note, N] = useState("");
  async function authorize() {
    if (!w.evm || busy || disabled || (restore && restore !== w.evm.a)) return;
    B(true);
    N("");
    try {
      w.login(await startSession(w.evm));
    } catch {
      N(
        "1Click authorization canceled or unavailable. No fallback to public settlement.",
      );
    } finally {
      B(false);
    }
  }
  return (
    <div className="stack">
      {!restore && (
        <label className="fundChoice">
          <input
            type="checkbox"
            checked={w.confidential}
            disabled={disabled || busy}
            onChange={(e) => {
              w.chooseConfidential(e.target.checked);
              w.login(undefined);
              N("");
            }}
          />
          Use 1Click confidential settlement · basic
        </label>
      )}
      {(restore || w.confidential) && (
        <>
          <p className="note">
            Only the middle swap is confidential. The deposit and BSC payout
            remain public. Sign an empty intents list to authorize 1Click with
            your receiving account. ZECNB forwards the short-lived access token
            for quotes and tracking. It can also reveal your private 1Click
            balances and history. We never request those records or save the
            token.
          </p>
          {restore && restore !== w.evm?.a && (
            <p className="note">
              Confidential tracking needs the original BSC recipient.
            </p>
          )}
          <button
            type="button"
            className="btn secondary small"
            disabled={
              busy ||
              !w.evm ||
              disabled ||
              (!!restore && restore !== w.evm.a && !w.authorized)
            }
            onClick={w.authorized ? () => w.login(undefined) : authorize}
          >
            {w.authorized
              ? "End local 1Click session"
              : busy
                ? "Waiting for wallet…"
                : "Authorize 1Click session"}
          </button>
          {note && (
            <p role="alert" className="warn">
              {note}
            </p>
          )}
        </>
      )}
    </div>
  );
}
