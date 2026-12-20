"use client";
import { useState } from "react";
import { formatUnits, type Address, encodeFunctionData, erc20Abi } from "viem";
import { useWallet, Wallets } from "@/components/wallets";
import {
  Selector,
  useAsset,
  usePrice,
  Icon,
  Contract,
  useBook,
  link,
  usd,
  type Item,
} from "@/components/tokens";
import { USDT, router, WBNB } from "@/domain/registry";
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
    a = r.data?.asset,
    price = usePrice(address).data;
  const quantity =
    a && r.data?.balance != null
      ? formatUnits(BigInt(r.data.balance), a.decimals)
      : undefined;
  const [revoke, R] = useState<Address>();
  return (
    <section className="box stack holding">
      <div className="flex spread">
        <div className="row">
          <Icon item={item} />
          <h3>{a?.symbol ?? item.symbol}</h3>
        </div>
        <strong>
          {quantity ?? (r.isPending ? "Checking…" : "Balance unavailable")}
        </strong>
      </div>
      <Contract address={address} />
      <div className="split">
        <span>
          {price?.usd ? usd(price.usd) + " per token" : "Price unavailable"}
        </span>
        {quantity && price?.usd && (
          <strong>
            ≈ {quantity === "0" ? "$0" : usd(Number(quantity) * price.usd)}
          </strong>
        )}
      </div>
      {price && (
        <small>
          {price.source} · {new Date(price.asOf).toLocaleTimeString()} ·
          indicative USD
        </small>
      )}
      {a && (
        <small>
          {a.decimals} decimals · finalized #{a.metadataBlock} · cost basis
          unknown
        </small>
      )}
      {r.data?.allowances.map(({ spender, amount }) => (
        <div className="stack" key={spender}>
          <small>
            {spender === router ? "V2" : "V3"} allowance ·{" "}
            {formatUnits(BigInt(amount), r.data.asset.decimals)}
          </small>
          {amount !== "0" && (
            <>
              <button
                className="link back"
                onClick={() => R(revoke === spender ? undefined : spender)}
              >
                Review revocation
              </button>
              {revoke === spender && (
                <>
                  <code>{spender}</code>
                  <p>
                    Reset this spender to zero in a separate wallet transaction.
                    Requires BNB.
                  </p>
                  <code>
                    {encodeFunctionData({
                      abi: erc20Abi,
                      functionName: "approve",
                      args: [spender, 0n],
                    })}
                  </code>
                  <button className="btn" disabled>
                    Confirm revoke · signing disabled
                  </button>
                </>
              )}
            </>
          )}
        </div>
      ))}
      <div className="flex">
        <a className="link" href={link(address)}>
          {address === USDT ? "Fund" : "Buy"}
        </a>
        {address !== USDT && quantity && quantity !== "0" && (
          <a className="link" href={link(address, true)}>
            Sell to USDT
          </a>
        )}
        {address === USDT && (
          <small>Return to ZEC unavailable · keep USDT</small>
        )}
        {address === WBNB && <small>Wrapped BNB · cannot pay gas</small>}
        {remove && <button onClick={remove}>Remove</button>}
      </div>
    </section>
  );
}
export default function Portfolio() {
  const w = useWallet(),
    scope = w.evm?.a,
    b = useBook(scope),
    guest = useBook();
  const list = [
    ...b.list,
    ...guest.items.filter((a) => !b.list.some((t) => t.address === a.address)),
  ];
  const [count, C] = useState(6);
  return (
    <main className="page wrap narrow stack">
      <h1>Portfolio</h1>
      <a className="link" href="/borrow#positions">
        Monitor collateral, USDT debt and lending shares →
      </a>
      <p>Wallet-scoped balances · BNB Smart Chain · Read-only</p>
      <section className="box stack">
        <Wallets w={w} />
        {!scope ? (
          <p>
            Connect a BSC wallet to check finalized balances and router
            allowances.
          </p>
        ) : (
          !w.hide && (
            <small>
              Native BNB pays gas. Imported tokens never trigger approvals.
            </small>
          )
        )}
      </section>
      <div className="flex spread">
        <h2>Positions</h2>
        <Selector scope={scope} text="Import holding" pick={() => C(6)} />
      </div>
      <p>
        Outside transfers have incomplete cost basis. Entry price and P&amp;L
        are unavailable. Inspection sends the connected BSC account and contract
        to the RPC.
      </p>
      {scope &&
        !w.hide &&
        list.slice(0, count).map((t) => (
          <Holding
            key={scope + t.address}
            scope={scope}
            item={t}
            remove={
              b.items.concat(guest.items).some((a) => a.address === t.address)
                ? () => {
                    b.remove(t.address);
                    guest.remove(t.address);
                  }
                : undefined
            }
          />
        ))}
      {scope && !w.hide && count < list.length && (
        <button className="link" onClick={() => C(count + 6)}>
          More holdings
        </button>
      )}
      <a className="link" href="/orders">
        View orders and receipts →
      </a>
    </main>
  );
}
