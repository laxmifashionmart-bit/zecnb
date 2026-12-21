"use client";
import { useState, useEffect } from "react";
import {
  proof,
  type Proof,
  privateSummary,
  validateProof,
} from "@/domain/proof";
import { formatUnits } from "viem";
import { assets } from "@/domain/registry";
import { download } from "@/storage/replay";
import { Contract, link } from "./tokens";
const prefix = "zecnb:receipt:2:56:";
export function TradeReceipt({
  p,
  saved = false,
  remove,
}: {
  p: Proof;
  saved?: boolean;
  remove?: () => void;
}) {
  const [status, S] = useState("");
  const label = assets.find((a) => a.address === p.target)?.symbol ?? "tokens";
  const input = (n: string) =>
    p.side === "buy"
      ? formatUnits(BigInt(n), 18) + " USDT"
      : formatUnits(BigInt(n), p.decimals) + " " + label;
  const output = (n: string) =>
    p.side === "buy"
      ? formatUnits(BigInt(n), p.decimals) + " " + label
      : formatUnits(BigInt(n), 18) + " USDT";
  return (
    <section className="box stack holding">
      <div className="flex spread">
        <h3>
          {p.venue} · {p.side} · {p.status}
        </h3>
        <small>{saved ? "Local copy · Unverified" : "BSC · 56"}</small>
      </div>
      <Contract address={p.target} />
      <div className="summary stack">
        <div className="split">
          <span>{p.status === "completed" ? "Spent" : "Requested spend"}</span>
          <strong>{input(p.spend)}</strong>
        </div>
        <div className="split">
          <span>Minimum</span>
          <strong>{output(p.minimum)}</strong>
        </div>
        <div className="split">
          <span>Received</span>
          <strong>{output(p.received)}</strong>
        </div>
        <div className="split">
          <span>Swap gas</span>
          <strong>{formatUnits(BigInt(p.gasWei), 18)} BNB</strong>
        </div>
      </div>
      <details>
        <summary>Raw amounts and route</summary>
        <p>{p.decimals} token decimals · USDT 18 decimals</p>
        {Object.entries({
          Spend: p.spend,
          "Original minimum": p.floor,
          "Executed limit": p.minimum,
          Received: p.received,
          "Swap gas (wei)": p.gasWei,
          "Deadline (s)": p.deadline,
        }).map(([k, v]) => (
          <div className="split" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
        <code>{p.path.join(" → ")}</code>
        <small>
          Fees{" "}
          {p.venue === "V2"
            ? "0.25% per hop"
            : p.fees.map((x) => x / 10000 + "%").join(" → ")}
        </small>
      </details>
      <a
        className="link"
        href={"https://bscscan.com/tx/" + p.purchase}
        target="_blank"
        rel="noreferrer"
      >
        Swap ↗ <code>{p.purchase}</code>
      </a>
      {p.approval && (
        <a
          className="link"
          href={"https://bscscan.com/tx/" + p.approval}
          target="_blank"
          rel="noreferrer"
        >
          Approval ↗ <code>{p.approval}</code>
        </a>
      )}
      <div className="flex">
        <a className="link" href="/portfolio">
          Portfolio
        </a>
        <a className="link" href={link(p.target)}>
          Open market
        </a>
        <button
          className="link"
          onClick={() => download(privateSummary(p), "trade-summary")}
        >
          Redacted summary
        </button>
      </div>
      <p className="note">
        The summary omits wallet and transaction identifiers. Amounts can still
        be linked.
      </p>
      {saved ? (
        <div className="flex">
          <a className="link" href="/verify">
            Verify again
          </a>
          <button onClick={() => download(p, "public-bsc-evidence")}>
            Export public evidence
          </button>
          <button onClick={remove}>Delete</button>
        </div>
      ) : (
        <>
          <button
            className="btn secondary"
            onClick={() => {
              try {
                localStorage.setItem(
                  prefix + p.purchase.toLowerCase(),
                  JSON.stringify(p),
                );
                S("Saved to Orders.");
              } catch {
                S("Local storage unavailable.");
              }
            }}
          >
            Save public details on this device
          </button>
          {status}
        </>
      )}
    </section>
  );
}
export function SavedReceipts() {
  const [items, I] = useState<Proof[]>([]);
  useEffect(() => {
    try {
      I(
        Object.keys(localStorage)
          .filter((k) => k.startsWith(prefix))
          .flatMap((k) => {
            try {
              const p = proof.parse(JSON.parse(localStorage.getItem(k) ?? ""));
              validateProof(p);
              return [p];
            } catch {
              return [];
            }
          }),
      );
    } catch {}
  }, []);
  return (
    <>
      {items.map((p) => (
        <TradeReceipt
          p={p}
          key={p.purchase}
          saved
          remove={() => {
            localStorage.removeItem(prefix + p.purchase.toLowerCase());
            I(items.filter((x) => x.purchase !== p.purchase));
          }}
        />
      ))}
    </>
  );
}
