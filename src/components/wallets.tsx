"use client";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Wallet } from "lucide-react";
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
  "You choose the ZEC source in Noir. Shielded funds can hide the sending address. The deposit and refund addresses are public. The swap provider can see the addresses and details it needs to route your funds. Transfers and purchases on BNB Chain are public. Timing and amounts can link them.";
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
          headers: {
            "Content-Type": "application/json",
            ...(session && (name === "pilot" || name === "zec-buy")
              ? { "x-zecnb-session": session }
              : {}),
          },
          body: JSON.stringify(body),
        }
      : {},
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
  const [source, setSource] = useState<"transparent" | "shielded">(
    "transparent",
  );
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
export function Wallets({ w }: { w: WalletState }) {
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
    try {
      if (!choice) {
        const zec = await connectNoir(() => {
          w.N(undefined);
          w.setWalletNotice(
            "Noir account or connection changed. Reconnect and verify both accounts before continuing.",
          );
        });
        w.N(zec);
        if (Number(zec.balance.shielded) > 0) w.setSource("shielded");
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
        /^(Update Noir|Noir is still syncing)/.test(e.message)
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
    <div className="stack">
      <div className="flex">
        <button
          className={"btn small " + (noir ? "secondary" : "")}
          onClick={() => open("Noir")}
        >
          <Wallet size={17} />
          {noir ? "Noir connected" : "Connect Noir"}
        </button>
        <button
          className={evm ? "btn small secondary" : "link"}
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
      {!hide && noir && (
        <p className="note">
          {noir.version ? "Noir " + noir.version + " · " : ""}ZEC · Shielded{" "}
          {noir.balance.shielded} · Transparent {noir.balance.transparent} ·
          Spendable ZEC is checked with Noir for the specific deposit and fee.
        </p>
      )}
      {!hide && evm && (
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
        onClose={() => {
          S("");
          L([]);
        }}
      >
        <div className="stack">
          <h2>{side} wallet</h2>
          <p>{privacy}</p>
          <p className="note">
            Connecting BSC shares your address with this server and its RPC to
            check balances. Connecting alone requests no signature.
          </p>
          {side === "Noir" && !noir && !evm && (
            <p className="note">
              Noir will request Zcash and, where available, BNB Chain access.
              Choose your receiving account in Noir. You can also connect BSC
              separately.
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
                      Local check only. Chain 56, account permissions and
                      signing support are checked separately. Use version 1.0.27
                      or later for source selection.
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
                onClick={() => {
                  if (w.evm?.p === noirEvm()?.provider) w.B(undefined);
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
            <p>
              No EVM wallet detected. Install a desktop wallet that supports BNB
              Smart Chain, then reopen this panel.
            </p>
          )}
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
  return (
    <div className="stack">
      <div className="flex">
        <strong>ZEC source</strong>
        {(["transparent", "shielded"] as const).map((mode) => (
          <button
            type="button"
            className={"btn small " + (w.source === mode ? "" : "secondary")}
            disabled={disabled}
            key={mode}
            aria-pressed={w.source === mode}
            onClick={() => w.setSource(mode)}
          >
            {mode === "shielded" ? "Shielded" : "Transparent"}
          </button>
        ))}
      </div>
      <p className="note">
        {w.source === "shielded"
          ? "Noir must spend shielded funds. Check the source in Noir. The deposit amount, address and BSC activity are public. 1Click sees your transparent refund and receiving addresses."
          : "Your ZEC source and BSC activity are public."}{" "}
        For separation, select a fresh BSC account in Noir before connecting.
        ZECNB cannot verify Incognito mode.
      </p>
    </div>
  );
}
export function SessionChoice({
  w,
  disabled,
  restore = false,
}: {
  w: WalletState;
  disabled?: boolean;
  restore?: boolean;
}) {
  const [busy, B] = useState(false),
    [note, N] = useState("");
  async function authorize() {
    if (!w.evm || busy) return;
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
          <button
            type="button"
            className="btn secondary small"
            disabled={busy || !w.evm || disabled}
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
