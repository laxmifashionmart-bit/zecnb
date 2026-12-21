"use client";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { type Address } from "viem";
import {
  Star,
  Copy,
  ChevronDown,
  ArrowUpRight,
  X,
  Search,
  Clipboard,
  Trash2,
  RotateCw,
  Check,
} from "lucide-react";
import { assets } from "@/domain/registry";
import { contract, label, type Asset, type Wire } from "@/domain/market";
import { Coin } from "./frame";
import { api } from "./wallets";
import type { Listing } from "@/adapters/discovery";

export type Item = { address: Address; name: string; symbol: string };
export const link = (a: Address, sell = false) =>
  "/trade?chain=56&token=" + a + (sell ? "&side=sell" : "");
export const short = (a: string) => a.slice(0, 7) + "…" + a.slice(-5);
export const usd = (n?: number) =>
  n
    ? "$" +
      n.toLocaleString("en-US", {
        maximumSignificantDigits: 6,
        notation: n >= 1e5 ? "compact" : "standard",
      })
    : "—";
type Book = { items: Item[]; stars: Address[] };
const event = "zecnb:tokens";
const subscribe = (f: () => void) => {
  window.addEventListener(event, f);
  window.addEventListener("storage", f);
  return () => {
    window.removeEventListener(event, f);
    window.removeEventListener("storage", f);
  };
};
export function useBook(scope?: Address) {
  const key = event + ":56:" + (scope ?? "device");
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const book: Book = { items: [], stars: [] };
  try {
    const b = JSON.parse(raw ?? "{}");
    book.items = (b.items ?? []).slice(0, 50).map((a: Item) => ({
      address: contract(a.address),
      symbol: label(a.symbol).slice(0, 16),
      name: label(a.name),
    }));
    book.stars = (
      b.stars ??
      (!scope
        ? JSON.parse(localStorage.getItem("zecnb:favorites") ?? "[]")
        : [])
    )
      .slice(0, 50)
      .map(contract);
  } catch {}
  const commit = (items: Item[], stars: Address[]) => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          items: items.slice(0, 50),
          stars: stars.slice(0, 50),
        }),
      );
      window.dispatchEvent(new Event(event));
    } catch {}
  };
  const without = (a: Address) => book.items.filter((t) => t.address !== a);
  const rest = (a: Address) => book.stars.filter((s) => s !== a);
  const remember = ({ address, name, symbol }: Item, stars = book.stars) =>
    commit([{ address, name, symbol }, ...without(address)], stars);
  const list = [
    ...book.items,
    ...assets.filter((a) => !book.items.some((b) => b.address === a.address)),
  ];
  return {
    ...book,
    list,
    remember,
    remove: (a: Address) => commit(without(a), rest(a)),
    star: (a: Item) =>
      remember(
        a,
        book.stars.includes(a.address)
          ? rest(a.address)
          : [a.address, ...book.stars],
      ),
  };
}
export function Icon({ item }: { item: Item }) {
  const known = assets.find((t) => t.address === item.address);
  return known ? (
    <Coin name={known.symbol} />
  ) : (
    <span className="monogram" aria-hidden>
      {Array.from(item.symbol)[0]}
    </span>
  );
}
export function Contract({ address }: { address: Address }) {
  const [copied, C] = useState<"copied" | "failed">();
  return (
    <div className="contract">
      <a
        title="View contract on BscScan"
        href={"https://bscscan.com/token/" + address}
        target="_blank"
        rel="noreferrer"
      >
        <code>{address}</code> <ArrowUpRight size={13} />
      </a>
      <button
        aria-label="Copy contract"
        title={copied === "copied" ? "Copied" : "Copy contract"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(address);
            C("copied");
          } catch {
            C("failed");
          } finally {
            setTimeout(() => C(undefined), 2500);
          }
        }}
      >
        {copied === "copied" ? <Check size={16} /> : <Copy size={16} />}
      </button>
      {copied === "failed" && <small role="alert">Clipboard blocked</small>}
    </div>
  );
}
export type Resolved = {
  asset: Wire<Asset>;
  balance: string | null;
  beacon: boolean;
  time: string;
  allowances: { spender: Address; amount: string }[];
};
export function useAsset(token?: Address, account?: Address) {
  return useQuery({
    queryKey: ["asset", 56, token, account],
    enabled: !!token,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api<Resolved>("asset", { token, chain: 56, account }, signal),
    refetchInterval: 30000,
  });
}
export function usePrice(token?: Address) {
  return useQuery({
    queryKey: ["price", 56, token],
    enabled: !!token,
    queryFn: ({ signal }) =>
      api<Listing | null>("price", { token, chain: 56 }, signal),
    staleTime: 45000,
    refetchInterval: 60000,
  });
}
type Props = { scope?: Address; pick?: (t: Item) => void };
export function Favorite({ item, scope }: { item: Item; scope?: Address }) {
  const b = useBook(scope),
    on = b.stars.includes(item.address);
  return (
    <button
      className={"star " + (on ? "active" : "")}
      aria-pressed={on}
      aria-label={"Favorite " + item.symbol}
      onClick={() => b.star(item)}
    >
      <Star size={18} fill={on ? "currentColor" : "none"} />
    </button>
  );
}
function Inspect({ address, pick, scope }: { address: Address } & Props) {
  const resolved = useAsset(address),
    a = resolved.data?.asset;
  const book = useBook(scope);
  return (
    <section className="box stack">
      <small>BNB Smart Chain · BEP-20</small>
      {a && (
        <div className="row">
          <Icon item={a} />
          <div>
            <h2>{a.symbol}</h2>
            <p>
              {a.name} · {a.decimals} decimals
            </p>
          </div>
        </div>
      )}
      <Contract address={address} />
      {a ? (
        <>
          <small>
            Read at block {a.metadataBlock} ·{" "}
            {a.proxy
              ? "Upgradeable proxy detected. Implementation can change."
              : "No standard proxy slot detected. Other upgrade methods may exist."}
          </small>
          <p className="note">
            The contract identifies the token. Names can be copied and this
            token may restrict transfers or sales.
          </p>
          <button
            className="btn"
            onClick={() => {
              book.remember(a);
              if (pick) pick(a);
              else location.assign(link(address));
            }}
          >
            Import {a.symbol}
          </button>
        </>
      ) : (
        <div className="flex spread">
          <p role="status">
            {resolved.isFetching
              ? "Checking contract…"
              : "Unable to verify this BEP-20 contract."}
          </p>
          {!resolved.isFetching && (
            <button className="link" onClick={() => void resolved.refetch()}>
              Retry check
            </button>
          )}
        </div>
      )}
    </section>
  );
}
const tabs = ["Recent", "Favorites", "Trending", "New pools"] as const;
export function SearchTokens({ pick, scope }: Props) {
  const [q, Q] = useState(""),
    [query, A] = useState(""),
    [choice, C] = useState<Address>(),
    [tab, T] = useState<(typeof tabs)[number]>(pick ? "Recent" : "Trending"),
    [page, P] = useState(1);
  const book = useBook(scope);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = setTimeout(() => A(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  const direct = /^0x/i.test(q.trim());
  let address = choice;
  if (direct && !choice)
    try {
      address = contract(q.trim());
    } catch {}
  const remote = !!q.trim() || tab === "Trending" || tab === "New pools";
  const results = useQuery({
    queryKey: ["discovery", 56, query, tab, page],
    enabled: remote && !address && !direct && q.trim() === query,
    staleTime: 45000,
    queryFn: ({ signal }) =>
      api<Listing[]>(
        "discover",
        { query, mode: tab === "New pools" ? "new" : "trending", page },
        signal,
      ),
  });
  const rows = remote
    ? (results.data ?? [])
    : book.list.filter(
        (a) => tab !== "Favorites" || book.stars.includes(a.address),
      );
  function edit(s: string) {
    Q(s);
    C(undefined);
    P(1);
  }
  return (
    <div ref={panel} className="stack tokenSearch">
      <div className="searchBar">
        <Search size={19} />
        <input
          type="search"
          maxLength={64}
          value={q}
          autoComplete="off"
          aria-label="Search markets"
          placeholder="Name, symbol or address"
          onChange={(e) => edit(e.target.value)}
        />
        <button
          aria-label="Paste contract"
          onClick={async (e) => {
            const field = e.currentTarget
              .previousElementSibling as HTMLInputElement;
            try {
              edit((await navigator.clipboard.readText()).trim().slice(0, 64));
            } catch {
              field.focus();
            }
          }}
        >
          <Clipboard size={18} />
        </button>
      </div>
      {address ? (
        <>
          <button
            className="link back"
            onClick={() => {
              if (direct) edit("");
              else C(undefined);
            }}
          >
            ← Back to results
          </button>
          <Inspect key={address} address={address} scope={scope} pick={pick} />
        </>
      ) : direct ? (
        <p>Enter a nonzero 20-byte BSC contract and check the checksum.</p>
      ) : (
        <>
          {!q.trim() && (
            <div className="switch" role="group" aria-label="Market lists">
              {tabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  className={tab === t ? "chosen" : ""}
                  onClick={() => {
                    T(t);
                    P(1);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          {remote && (results.isPending || query !== q.trim()) ? (
            <p>Searching BNB Chain…</p>
          ) : results.isError && remote ? (
            <div className="flex spread">
              <p>Discovery offline. Contract lookup is still available.</p>
              <button
                className="link"
                disabled={results.isFetching}
                onClick={() => void results.refetch()}
              >
                <RotateCw size={14} /> Retry search
              </button>
            </div>
          ) : (
            <div className="marketRows">
              {!rows.length && (
                <p>
                  {!remote && tab === "Favorites"
                    ? "No favorites on this device."
                    : "No matching tokens."}
                </p>
              )}
              {rows.map((item) => {
                const row = "source" in item ? (item as Listing) : null;
                return (
                  <div key={item.address} className="tokenRow">
                    <Favorite item={item} scope={scope} />
                    <button
                      className="choose"
                      onClick={() => {
                        C(item.address);
                        requestAnimationFrame(() =>
                          panel.current
                            ?.querySelector<HTMLButtonElement>(".back")
                            ?.focus(),
                        );
                      }}
                    >
                      <Icon item={item} />
                      <span>
                        <b>{item.symbol}</b> <small>{item.name}</small>
                        <code title={item.address}>{short(item.address)}</code>
                        {row && (
                          <small>
                            {[row.source, row.venue]
                              .filter(Boolean)
                              .join(" · ")}{" "}
                            · {new Date(row.asOf).toLocaleTimeString()}
                          </small>
                        )}
                      </span>
                      {row && (
                        <span className="right">
                          {usd(row.usd)}
                          <small>{usd(row.liquidity)} liquidity</small>
                        </span>
                      )}
                    </button>
                    {book.items.some((a) => a.address === item.address) && (
                      <button
                        aria-label={"Remove " + item.symbol}
                        onClick={() => book.remove(item.address)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {remote && (
            <div className="row spread">
              <button
                disabled={page <= 1 || results.isFetching}
                onClick={() => P(page - 1)}
              >
                Previous
              </button>
              <small>Page {page}</small>
              <button
                disabled={page >= 10 || !rows.length || results.isFetching}
                onClick={() => P(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      <small>
        Unverified listings · Search providers receive queries · Favorites saved
        on this device
      </small>
    </div>
  );
}
export function Selector({
  item,
  pick,
  scope,
  text,
}: { item?: Item; text?: string } & Props) {
  const d = useRef<HTMLDialogElement>(null),
    [open, O] = useState(false);
  return (
    <>
      <button
        aria-label="Select token"
        className="selectToken"
        onClick={() => {
          O(true);
          d.current?.showModal();
          requestAnimationFrame(() =>
            d.current?.querySelector("input")?.focus(),
          );
        }}
      >
        {item ? (
          <>
            <Icon item={item} />
            <b>{item.symbol}</b>
            <small>{short(item.address)}</small>
          </>
        ) : (
          (text ?? "Select token")
        )}
        <ChevronDown size={18} />
      </button>
      <dialog
        className="drawer"
        aria-label="Select a token"
        ref={d}
        onClose={() => O(false)}
      >
        <div className="stack">
          <div className="row spread">
            <h2>Select a token</h2>
            <button
              aria-label="Close selector"
              onClick={() => d.current?.close()}
            >
              <X />
            </button>
          </div>
          {open && (
            <SearchTokens
              scope={scope}
              pick={(t) => {
                d.current?.close();
                pick?.(t);
              }}
            />
          )}
        </div>
      </dialog>
    </>
  );
}
export function Watch({
  pick,
  scope,
  selected,
}: {
  pick: (t: Item) => void;
  scope?: Address;
  selected?: Address;
}) {
  const b = useBook(scope);
  return (
    <section className="stack box mini">
      <h3>Watchlist</h3>
      {b.list
        .slice()
        .sort(
          (a, c) =>
            Number(b.stars.includes(c.address)) -
            Number(b.stars.includes(a.address)),
        )
        .slice(0, 10)
        .map((a) => (
          <div
            key={a.address}
            className="tokenRow"
            data-selected={a.address === selected}
          >
            <Favorite item={a} scope={scope} />
            <button
              className="choose"
              aria-pressed={a.address === selected}
              onClick={() => pick(a)}
            >
              <Icon item={a} />
              <span>
                {a.symbol}
                <code>{short(a.address)}</code>
              </span>
            </button>
          </div>
        ))}
      <a href="/markets" className="link">
        All markets →
      </a>
    </section>
  );
}
