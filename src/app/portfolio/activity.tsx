"use client";
import { useState } from "react";
import { formatUnits, type Address } from "viem";
import { ArrowUpRight } from "lucide-react";
import { ensure } from "@/domain/amount";
import { validateProof, type Proof } from "@/domain/proof";
import { assets } from "@/domain/registry";
import { pilotKey, recoverPilot } from "@/storage/pilot";
import { readArchive } from "@/storage/history";
import { short } from "@/components/tokens";
import { parseTrade, type Activity, type Vault } from "./positions";
import s from "./portfolio.module.css";

export type Loaded = { trade?: Proof; funding?: string; delivery?: string[] };

function Scan({ hash }: { hash: string }) {
  return (
    <a
      className="link"
      href={"https://bscscan.com/tx/" + hash}
      target="_blank"
      rel="noreferrer"
    >
      {short(hash)} <ArrowUpRight size={14} />
    </a>
  );
}
function OpenRecords({
  owner,
  keys,
  show,
}: {
  owner: Address;
  keys: string[];
  show: (key: string, entry: Loaded) => void;
}) {
  const [notice, note] = useState(""),
    [busy, set] = useState(false);
  async function read(fn: () => Promise<void>) {
    set(true);
    note("");
    try {
      await fn();
      note("Added to this view only. Hide balances to lock again.");
    } catch {
      note("Check the selected wallet, record type and password.");
    } finally {
      set(false);
    }
  }
  return (
    <details className={s.load}>
      <summary>Open a saved record</summary>
      <small>
        Files and passwords stay here. Opening a purchase checks that token’s
        balance using your BSC account.
      </small>
      {keys.length > 0 && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form),
              key = String(data.get("record")),
              password = String(data.get("password"));
            form.reset();
            void read(async () => {
              const archive =
                key === pilotKey ? undefined : await readArchive(key, password);
              const r = archive ?? (await recoverPilot(password));
              const t = r.auth.terms,
                trade = r.purchase?.receipt;
              ensure(t.recipient === owner);
              if (trade) {
                ensure(trade.recipient === owner);
                validateProof(trade);
              }
              const paid = archive?.delivery;
              const destination = t.gasTopUp ? "BNB" : "USDT";
              show(key, {
                trade,
                funding:
                  formatUnits(BigInt(t.amount), 8) +
                  " ZEC → " +
                  (paid ? formatUnits(BigInt(paid.amount), 18) + " " : "") +
                  destination +
                  (paid ? "" : " · Check progress in Fund"),
                delivery: paid?.hashes,
              });
            });
          }}
        >
          <label className="field">
            Funding record
            <select name="record" disabled={busy}>
              {keys.map((k, i) => (
                <option key={k} value={k}>
                  {k === pilotKey
                    ? "Current record"
                    : "Archive " +
                      (i + 1) +
                      " · " +
                      new Date(Number(k.split(":")[3])).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Order recovery password
            <input
              required
              disabled={busy}
              name="password"
              type="password"
              autoComplete="off"
              maxLength={512}
            />
          </label>
          <button className="btn small secondary" disabled={busy} type="submit">
            Unlock locally
          </button>
        </form>
      )}
      <label className="field">
        BSC purchase receipt (.json)
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              void read(async () => {
                ensure(file.size <= 65536);
                const trade = parseTrade(await file.text(), owner);
                show(trade.purchase, { trade });
              });
          }}
        />
      </label>
      {(busy || notice) && (
        <p role="status">{busy ? "Reading locally…" : notice}</p>
      )}
    </details>
  );
}

export function ActivityPanel({
  owner,
  keys,
  trades,
  loaded,
  journals,
  show,
  clear,
}: {
  owner?: Address;
  keys: string[];
  trades: Proof[];
  loaded: Record<string, Loaded>;
  journals: (Vault & { rows: Activity[] })[];
  show: (key: string, entry: Loaded) => void;
  clear: () => void;
}) {
  const funding = Object.entries(loaded).filter(([, v]) => v.funding);
  return (
    <section className={s.panel} id="activity">
      <div className={s.line}>
        <h2>Activity</h2>
        <a className="link" href="/orders">
          Orders & receipts →
        </a>
      </div>
      <p>
        {owner
          ? "This wallet’s local history. Saved entries may be incomplete. Verify receipts independently."
          : "Connect BSC for local purchases, funding and vault history."}
      </p>
      {owner && <OpenRecords keys={keys} owner={owner} show={show} />}
      {Object.keys(loaded).length > 0 && (
        <button className="link" onClick={clear}>
          Close opened records
        </button>
      )}
      {funding.map(([key, item]) => (
        <div key={key} className={s.fact}>
          <span>{item.funding}</span>
          {item.delivery?.map((h) => (
            <Scan key={h} hash={h} />
          ))}
        </div>
      ))}
      {trades.map((t) => {
        const asset =
          assets.find((a) => a.address === t.target)?.symbol ?? short(t.target);
        const amount = formatUnits(
          BigInt(t.side === "buy" ? t.received : t.spend),
          t.decimals,
        );
        return (
          <div className={s.fact} key={t.purchase}>
            <span>
              {t.side === "buy" ? "Buy" : "Sell"} {asset} · {t.status}
            </span>
            {t.status === "completed" && (
              <strong>
                {amount} {asset}
              </strong>
            )}
            <Scan hash={t.purchase} />
          </div>
        );
      })}
      {journals
        .filter((j) => j.rows.length)
        .map((j) => (
          <details className={s.load} key={j.pool} open>
            <summary>
              {j.shielded ? "V2" : "V1"} vault · {short(j.pool)} ·{" "}
              {j.rows.length} entries
            </summary>
            {[...j.rows].reverse().map((r, i) => (
              <div className={s.fact} key={i}>
                <span>
                  {r.name} · {r.status}
                </span>
                {r.hash && <Scan hash={r.hash} />}
              </div>
            ))}
          </details>
        ))}
      <div className="flex">
        <a href="/verify" className="link">
          Verify a receipt
        </a>
        <a href="/fund" className="link">
          Resume funding
        </a>
      </div>
    </section>
  );
}
