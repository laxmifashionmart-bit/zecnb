"use client";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Wallet } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Address } from "viem";
import {
  account,
  connectNoir,
  discover,
  type Choice,
  type Noir,
  type Provider,
} from "@/adapters/wallet";
import { fmt } from "@/domain/amount";
export const privacy =
  "Mainnet funding requires transparent ZEC in Noir. The deposit and refund addresses are public. The swap provider can see the addresses and details it needs to route your funds. Transfers and purchases on BNB Chain are public. Timing and amounts can link them.";
export async function api<T>(
  name: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(
    "/api/" + name,
    body
      ? {
          method: "POST",
          signal,
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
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
      B(undefined);
      query.removeQueries({ queryKey: ["balance"] });
    };
    const names = ["accountsChanged", "chainChanged", "disconnect"];
    names.forEach((n) => evm.p.on?.(n, clear));
    return () => names.forEach((n) => evm.p.removeListener?.(n, clear));
  }, [evm, query]);
  return { evm, noir, hide, B, N, H, balances };
}
export type WalletState = ReturnType<typeof useWallet>;
export function Wallets({ w }: { w: WalletState }) {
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
    S(s);
    E("");
    T(undefined);
    dlg.current?.showModal();
  }
  const { evm, noir, hide, balances } = w;
  async function connect(choice?: Choice, change = false) {
    P(true);
    E("");
    try {
      if (choice) {
        if (change)
          await choice.provider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: "0x38" }],
          });
        const a = await account(choice.provider, true);
        w.B({ a, p: choice.provider });
      } else w.N(await connectNoir(() => w.N(undefined)));
      dlg.current?.close();
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Switch to")) {
        T(choice);
        E("BNB Smart Chain required.");
      } else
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
        <button className="btn small secondary" onClick={() => open("Noir")}>
          <Wallet size={17} />
          {noir ? "Noir connected" : "Connect Noir"}
        </button>
        <button className="btn small secondary" onClick={() => open("BSC")}>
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
      {!hide && noir && (
        <p className="note">
          ZEC · Shielded {noir.balance.shielded} · Transparent{" "}
          {noir.balance.transparent} · Spendable transparent ZEC is checked with
          Noir for the specific deposit and fee.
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
          {side === "Noir" ? (
            noir ? (
              <button
                className="btn"
                onClick={() => {
                  void noir.disconnect();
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
