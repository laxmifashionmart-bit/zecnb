"use client";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronDown,
  Fuel,
  ShieldCheck,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { formatUnits, type Address, encodeFunctionData, erc20Abi } from "viem";
import { useWallet, Wallets, type WalletState } from "@/components/wallets";
import { Coin } from "@/components/frame";
import {
  Selector,
  useAsset,
  usePrice,
  Icon,
  Contract,
  useBook,
  link,
  short,
  usd,
  type Item,
} from "@/components/tokens";
import { USDT, router, WBNB } from "@/domain/registry";
import { parse } from "@/domain/amount";
import { listArchives } from "@/storage/history";
import { pilotKey } from "@/storage/pilot";
import { ActivityPanel, type Loaded } from "./activity";
import { VaultCard, VaultHeading, vaultLink } from "./vaults";
import { journalRows, localPortfolio, type Vault } from "./positions";
import s from "./portfolio.module.css";

function Holding({
  item,
  scope,
  remove,
}: {
  item: Item;
  scope: Address;
  remove?: () => void;
}) {
  const { address } = item;
  const r = useAsset(address, scope),
    a = r.isError ? undefined : r.data?.asset,
    price = usePrice(address).data;
  const quantity =
    a && r.data?.balance != null
      ? formatUnits(BigInt(r.data.balance), a.decimals)
      : undefined;
  const approved = r.data?.allowances.some((x) => x.amount !== "0");
  return (
    <details className={s.asset}>
      <summary>
        <Icon item={item} />
        <div>
          <b>{a?.symbol ?? item.symbol}</b>
          <small>{approved ? "Active allowance" : short(address)}</small>
        </div>
        <div>
          <strong>
            {quantity ?? (r.isPending ? "Checking…" : "Unavailable")}
          </strong>
          <small>
            {quantity && price?.usd
              ? quantity === "0"
                ? "$0"
                : "≈ " + usd(Number(quantity) * price.usd)
              : "—"}
          </small>
        </div>
        <ChevronDown size={15} />
      </summary>
      <div className="stack">
        <Contract address={address} />
        <small>
          {price?.usd
            ? usd(price.usd) +
              " per token · " +
              price.source +
              " · " +
              new Date(price.asOf).toLocaleTimeString() +
              " · indicative USD"
            : "Price unavailable"}
        </small>
        {a && (
          <small>
            {a.decimals} decimals · finalized #{a.metadataBlock} · cost basis
            unknown
          </small>
        )}
        {!r.isError &&
          r.data?.allowances.map(({ spender, amount }) => (
            <div key={spender}>
              <div className={s.fact}>
                <span>{spender === router ? "V2" : "V3"} allowance</span>
                <strong>
                  {formatUnits(BigInt(amount), r.data.asset.decimals)}
                </strong>
              </div>
              {amount !== "0" && (
                <details>
                  <summary>Review revocation</summary>
                  <code>{spender}</code>
                  <p>
                    Reset this spender to zero in your wallet. Revoking requires
                    BNB.
                  </p>
                  <code>
                    {encodeFunctionData({
                      abi: erc20Abi,
                      functionName: "approve",
                      args: [spender, 0n],
                    })}
                  </code>
                </details>
              )}
            </div>
          ))}
        {address === WBNB && <small>Wrapped BNB cannot pay gas.</small>}
        <div className="flex">
          <a className="link" href={address === USDT ? "/fund" : link(address)}>
            {address === USDT ? "Fund" : "Buy"}
          </a>
          {address !== USDT && quantity && quantity !== "0" && (
            <a className="link" href={link(address, true)}>
              Sell to USDT
            </a>
          )}
          {remove && <button onClick={remove}>Remove</button>}
        </div>
      </div>
    </details>
  );
}

const empty = {
  pools: [] as Vault[],
  trades: [] as ReturnType<typeof localPortfolio>["trades"],
  keys: [] as string[],
  available: true,
};
function Dashboard({ owner }: { owner?: Address }) {
  const book = useBook(owner),
    guest = useBook();
  const [count, setCount] = useState(6),
    [local, setLocal] = useState(empty),
    [manual, add] = useState<Vault[]>([]),
    [loaded, open] = useState<Record<string, Loaded>>({});
  useEffect(() => {
    if (!owner) return;
    const update = () => {
      try {
        const keys = listArchives();
        if (localStorage.getItem(pilotKey)) keys.unshift(pilotKey);
        setLocal({
          ...localPortfolio(localStorage, owner),
          keys,
          available: true,
        });
      } catch {
        setLocal({ ...empty, available: false });
      }
    };
    update();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [owner]);
  const trades = Array.from(
    new Map(
      [
        ...local.trades,
        ...Object.values(loaded).flatMap((e) => (e.trade ? [e.trade] : [])),
      ].map((t) => [t.purchase, t]),
    ).values(),
  );
  const tokens = [...book.list, ...guest.items];
  for (const t of trades)
    if (
      t.side === "buy" &&
      t.status === "completed" &&
      !tokens.some((i) => i.address === t.target)
    )
      tokens.unshift({
        address: t.target,
        symbol: short(t.target),
        name: "Purchased token",
      });
  const list = Array.from(new Map(tokens.map((t) => [t.address, t])).values());
  const journals = Array.from(
    new Map([...local.pools, ...manual].map((v) => [v.pool, v])).values(),
  ).map((v) => {
    let text = null;
    try {
      text = localStorage.getItem("zecnb:custody:1:" + owner + ":" + v.pool);
    } catch {}
    return { ...v, rows: journalRows(text) };
  });
  return (
    <>
      {!local.available && (
        <p role="status">Local history is unavailable in this browser.</p>
      )}
      <div className={s.columns}>
        <section className={s.panel}>
          <div className={s.line}>
            <h2>Tokens</h2>
            <Selector
              scope={owner}
              text="Import holding"
              pick={() => setCount(6)}
            />
          </div>
          <p>
            {owner
              ? "Open a token to inspect its contract and allowances."
              : "Connect BSC to check finalized balances and router allowances."}
          </p>
          {owner ? (
            <>
              <div>
                {list.slice(0, count).map((t) => (
                  <Holding
                    key={t.address}
                    scope={owner}
                    item={t}
                    remove={
                      book.items
                        .concat(guest.items)
                        .some((i) => i.address === t.address)
                        ? () => {
                            book.remove(t.address);
                            guest.remove(t.address);
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
              {count < list.length && (
                <button className="link" onClick={() => setCount(count + 6)}>
                  More holdings
                </button>
              )}
              <small>
                Imported tokens, default assets and opened purchase records
                only. Transfers elsewhere can change cost basis.
              </small>
            </>
          ) : (
            <div className={s.empty}>
              <Wallet size={24} />
              <b>See your BEP-20 holdings</b>
              <small>Imported tokens never trigger approvals.</small>
            </div>
          )}
        </section>
        <section className={s.panel}>
          <VaultHeading
            owner={owner}
            load={(v) =>
              add((old) =>
                [v, ...old.filter((p) => p.pool !== v.pool)].slice(0, 6),
              )
            }
          />
          {owner &&
            journals.map((v) => (
              <VaultCard key={v.pool} owner={owner} vault={v} rows={v.rows} />
            ))}
          {!journals.length && (
            <>
              {owner && (
                <small>
                  No recent vault on this device. Check an existing contract
                  above.
                </small>
              )}
              <div className={s.callouts}>
                <a href={vaultLink(true)}>
                  <b>Borrow</b>
                  <small>Use ZEC collateral</small>
                  <ArrowRight size={16} />
                </a>
                <a href={vaultLink(true, true)}>
                  <b>Earn</b>
                  <small>Supply USDT</small>
                  <ArrowRight size={16} />
                </a>
              </div>
            </>
          )}
          <small>
            The custodian holds ZEC and signs its return. BSC activity and vault
            amounts are public.
          </small>
        </section>
      </div>
      <ActivityPanel
        owner={owner}
        keys={local.keys}
        trades={trades}
        loaded={loaded}
        show={(key, entry) => {
          open((old) => ({ ...old, [key]: entry }));
          setCount(6);
        }}
        clear={() => open({})}
        journals={journals}
      />
    </>
  );
}
function Balances({ w }: { w: WalletState }) {
  const { hide, noir, evm, balances } = w;
  const z = noir?.balance,
    snapshot = !balances.isError && evm ? balances.data : undefined;
  const bsc = (key: "bnb" | "usdt") =>
    hide
      ? "••••"
      : snapshot
        ? formatUnits(BigInt(snapshot[key]), 18)
        : evm && balances.isPending
          ? "Checking…"
          : "—";
  let total: string | undefined;
  if (z)
    try {
      total = formatUnits(
        parse(z.shielded, 8, true) + parse(z.transparent, 8, true),
        8,
      );
    } catch {}
  return (
    <section className={s.cards} aria-label="Wallet balances">
      <article>
        <div className="row">
          <Coin name="ZEC" /> ZEC <small>Zcash</small>
        </div>
        <strong>{hide ? "••••" : (total ?? "—")}</strong>
        {!hide && z ? (
          <small>
            <span className={s.shield}>
              <ShieldCheck size={14} /> {z.shielded} shielded
            </span>{" "}
            · {z.transparent} transparent
          </small>
        ) : (
          <small>Shielded & transparent</small>
        )}
      </article>
      <article>
        <div className="row">
          <Coin name="BNB" /> BNB <small>Gas</small>
        </div>
        <strong>{bsc("bnb")}</strong>
        <a className="link" href="/trade?gas=1">
          <Fuel size={14} /> Get BNB for gas →
        </a>
      </article>
      <article>
        <div className="row">
          <Coin name="USDT" /> USDT <small>BNB Chain</small>
        </div>
        <strong>{bsc("usdt")}</strong>
        <a className="link" href="/fund">
          Fund with ZEC →
        </a>
      </article>
    </section>
  );
}

export default function Portfolio() {
  const w = useWallet(),
    client = useQueryClient();
  const [busy, set] = useState(false),
    [notice, note] = useState("");
  const connected = !!w.noir || !!w.evm;
  async function refresh() {
    set(true);
    note("");
    try {
      const n = w.noir;
      const [balance] = await Promise.all([
        n?.current(),
        client.invalidateQueries({
          predicate: (q) =>
            ["balance", "asset", "price", "portfolio"].includes(
              String(q.queryKey[0]),
            ),
        }),
      ]);
      if (n && balance) w.N((old) => (old === n ? { ...n, balance } : old));
    } catch {
      note("Refresh unavailable. Check the selected NoirWallet account.");
    } finally {
      set(false);
    }
  }
  return (
    <main className={"page wrap " + s.page}>
      <div className={s.line}>
        <div>
          <h1>Portfolio</h1>
          <p>Read-only · Zcash and BNB Smart Chain</p>
        </div>
        <Wallets w={w} compact />
      </div>
      <div className={s.line}>
        <small>
          {w.hide
            ? "Balances and activity hidden."
            : w.evm && w.balances.data && !w.balances.isError
              ? "BSC · Finalized block " + w.balances.data.block
              : w.evm && w.balances.isError
                ? "BSC balances unavailable."
                : "NoirWallet can connect both chains."}
        </small>
        {connected && !w.hide && (
          <button className="link" disabled={busy} onClick={refresh}>
            <RefreshCw size={14} /> {busy ? "Refreshing…" : "Refresh balances"}
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <Balances w={w} />
      <small>
        BSC checks share your account, token contracts and recent vault activity
        with RPC providers. ZEC balances stay in this browser.{" "}
        <a href="/privacy" className="link">
          Privacy details
        </a>
      </small>
      {!w.hide && <Dashboard key={w.evm?.a ?? "guest"} owner={w.evm?.a} />}
    </main>
  );
}
