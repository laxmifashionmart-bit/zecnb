"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, type Address } from "viem";
import { ArrowUpRight, Landmark } from "lucide-react";
import { contract } from "@/domain/market";
import { readDesk } from "@/adapters/custody-wallet";
import { readTrial } from "@/adapters/trial-read";
import { short } from "@/components/tokens";
import {
  lenderHistory,
  loanAmounts,
  type Activity,
  type Position,
  type Vault,
} from "./positions";
import s from "./portfolio.module.css";

const usdt = (amount: bigint) => formatUnits(amount, 18) + " USDT";
const stages = [
  "No loan",
  "Liquidity reserved",
  "Deposit reported",
  "Active loan",
  "ZEC return due",
  "Return authorized",
  "Closed",
  "Canceled or expired",
  "Awaiting your receipt",
];
export const vaultLink = (shielded: boolean, supply = false) =>
  "/custody" +
  (shielded ? "?privacy=shielded" : "") +
  (supply ? (shielded ? "&" : "?") + "mode=supply" : "");

function Lender({ v, rows }: { v: Position; rows: Activity[] }) {
  const earnings = useQuery({
    queryKey: [
      "portfolio",
      "earnings",
      v.owner,
      v.pool,
      v.block.toString(),
      rows.filter((r) => r.flow).map((r) => r.hash),
    ],
    gcTime: 0,
    queryFn: () =>
      readTrial("Lender history", (c) => lenderHistory(c, v, rows)),
  });
  return (
    <>
      <div className={s.fact}>
        <span>Share value</span>
        <strong>{usdt(v.claim)}</strong>
      </div>
      <div className={s.fact}>
        <span>Available to withdraw</span>
        <strong>{usdt(v.withdraw)}</strong>
      </div>
      <div className={s.fact}>
        <span>Interest earned</span>
        <strong>
          {earnings.data
            ? usdt(earnings.data.earned)
            : earnings.isPending
              ? "Checking…"
              : "Unavailable"}
        </strong>
      </div>
      <details>
        <summary>Lender accounting</summary>
        <div className={s.fact}>
          <span>Your shares</span>
          <strong>{formatUnits(v.units, 18)}</strong>
        </div>
        {earnings.data ? (
          <>
            <div className={s.fact}>
              <span>Total supplied</span>
              <strong>{usdt(earnings.data.supplied)}</strong>
            </div>
            <div className={s.fact}>
              <span>Total withdrawn</span>
              <strong>{usdt(earnings.data.withdrawn)}</strong>
            </div>
            <small>
              Share value plus withdrawals less deposits, before gas. Based on
              finalized transactions in this browser’s journal. Other devices
              can have additional activity.
            </small>
          </>
        ) : (
          <small>
            Earnings require matching finalized supply and withdrawal records
            from this browser. A pool rate alone cannot show your earnings.
          </small>
        )}
      </details>
    </>
  );
}

export function VaultCard({
  vault,
  owner,
  rows,
}: {
  vault: Vault;
  owner: Address;
  rows: Activity[];
}) {
  const { pool, shielded } = vault;
  const snapshot = useQuery({
    queryKey: ["portfolio", "vault", owner, pool, shielded],
    gcTime: 0,
    refetchInterval: 60000,
    queryFn: () =>
      readTrial("Vault", async (c) => {
        const v = await readDesk(c, pool, owner, owner, shielded);
        if (!v.live || !stages[v.stage]) throw Error("Unrecognized pool");
        return v;
      }),
  });
  const v = snapshot.isError ? undefined : snapshot.data;
  const loan = v && loanAmounts(v);
  const managed = v?.desk === owner;
  const lend = !!v && (v.units > 0n || rows.some((r) => r.flow));
  return (
    <article className={s.vault}>
      <div className={s.line}>
        <b>{shielded ? "Shielded V2" : "Transparent V1"}</b>
        <a
          href={"https://bscscan.com/address/" + pool}
          target="_blank"
          rel="noreferrer"
          className="link"
        >
          {short(pool)} <ArrowUpRight size={13} />
        </a>
      </div>
      {!v || !loan ? (
        snapshot.isPending ? (
          <small>Checking finalized pool…</small>
        ) : (
          <p role="alert">
            Vault unavailable. Check the version, contract and BSC connection.{" "}
            <button className="link" onClick={() => snapshot.refetch()}>
              Retry
            </button>
          </p>
        )
      ) : (
        <>
          <small>Contract verified · block {String(v.block)}</small>
          <div className={s.fact}>
            <span>Borrower</span>
            <b>{stages[v.stage]}</b>
          </div>
          {v.stage !== 0 && (
            <>
              <div className={s.fact}>
                <span>Principal</span>
                <strong>{usdt(v.principal)}</strong>
              </div>
              <div className={s.fact}>
                <span>
                  {loan.held
                    ? "Collateral"
                    : v.stage === 1
                      ? "Reserved collateral"
                      : "Original collateral"}
                </span>
                <strong>{formatUnits(BigInt(v.amount), 8)} ZEC</strong>
              </div>
              <div className={s.fact}>
                <span>Debt</span>
                <strong>{usdt(loan.debt)}</strong>
              </div>
              {v.stage <= 3 && (
                <div className={s.fact}>
                  <span>{v.stage === 3 ? "Repay by" : "Offer ends"}</span>
                  <span>
                    {new Date(Number(v.until) * 1000).toLocaleString()}
                  </span>
                </div>
              )}
              {v.stage === 8 && (
                <small>
                  Check the incoming shielded amount in NoirWallet before
                  acknowledging receipt.
                </small>
              )}
            </>
          )}
          {lend && <Lender v={v} rows={rows} />}
          {managed && (
            <>
              <div className={s.fact}>
                <span>Uncollected spread</span>
                <strong>{usdt(v.fees)}</strong>
              </div>
              <div className={s.fact}>
                <span>Pool principal lent</span>
                <strong>{usdt(v.lent)}</strong>
              </div>
            </>
          )}
          <div className={s.fact}>
            <span>Pool allowance</span>
            <strong>{usdt(v.allowance)}</strong>
          </div>
          <div className="flex">
            <a className="link" href={vaultLink(shielded)}>
              {managed
                ? "Manage vault"
                : v.stage === 3
                  ? "Review repayment"
                  : v.stage === 8
                    ? "Check return"
                    : "View loan"}{" "}
              →
            </a>
            <a className="link" href={vaultLink(shielded, true)}>
              View supply →
            </a>
          </div>
          <details>
            <summary>Pool address</summary>
            <code>{pool}</code>
            <p>Confirm this same address when managing your position.</p>
          </details>
        </>
      )}
    </article>
  );
}

export function VaultHeading({
  owner,
  load,
}: {
  owner?: Address;
  load: (vault: Vault) => void;
}) {
  const [address, setAddress] = useState(""),
    [v2, setV2] = useState(true),
    [notice, note] = useState("");
  return (
    <>
      <div className={s.line}>
        <h2>Borrow &amp; earn</h2>
        <Landmark size={21} />
      </div>
      <p>
        {owner
          ? "Recent vaults on this device are checked against finalized BSC state."
          : "Connect your BSC account to see collateral, debt, lender shares and interest."}
      </p>
      {owner && (
        <details className={s.load}>
          <summary>Check another vault</summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                load({ pool: contract(address.trim()), shielded: v2 });
                setAddress("");
                note("Vault added to this view for verification.");
              } catch {
                note("Enter a valid pool address on BNB Chain.");
              }
            }}
          >
            <label className="field">
              Vault version
              <select
                value={v2 ? "2" : "1"}
                onChange={(e) => setV2(e.target.value === "2")}
              >
                <option value="2">Shielded V2</option>
                <option value="1">Transparent V1</option>
              </select>
            </label>
            <label className="field">
              Pool contract
              <input
                autoComplete="off"
                spellCheck={false}
                value={address}
                placeholder="0x…"
                onChange={(e) => {
                  note("");
                  setAddress(e.target.value);
                }}
                maxLength={44}
              />
            </label>
            <button type="submit" className="btn small secondary">
              Check vault
            </button>
            {notice && <small role="status">{notice}</small>}
          </form>
        </details>
      )}
    </>
  );
}
