"use client";
import { useState } from "react";
import { Fuel, ChevronDown } from "lucide-react";
import { formatUnits } from "viem";
import { useEstimate } from "@/components/route-estimate";
import type { WalletState } from "@/components/wallets";
import { nativeBNB } from "@/domain/gas";
import { parse, raw, fmt } from "@/domain/amount";
import type { Selection } from "@/domain/buy";
import type { RouteEstimate } from "@/adapters/loan-routes";

function balance(value: string, decimals: number) {
  try {
    return parse(value, decimals, true);
  } catch {
    return 0n;
  }
}
function validQuote(r: RouteEstimate | null | undefined, amount: bigint) {
  try {
    return r &&
      r.asset === nativeBNB &&
      r.decimals === 18 &&
      raw(r.input) === amount &&
      raw(r.minimum) <= raw(r.output) &&
      Number.isSafeInteger(r.expires)
      ? r
      : undefined;
  } catch {
    return undefined;
  }
}
export function GasTopUp({
  w,
  needed,
  orderZec,
  now,
  startOpen,
  canFund,
  review,
}: {
  w: WalletState;
  needed: bigint;
  orderZec: bigint;
  now: number;
  startOpen: boolean;
  canFund: boolean;
  review: (selection: Selection) => void;
}) {
  const [open, setOpen] = useState<boolean>();
  const [value, set] = useState("0.0015");
  const amount = balance(value, 8);
  const valid = amount > 0n && amount < 5000000n;
  const bnb =
    w.evm && w.balances.data && !w.balances.isError
      ? BigInt(w.balances.data.bnb)
      : undefined;
  const low = bnb !== undefined && (bnb === 0n || bnb < needed);
  const expanded = open ?? (low || startOpen);
  const zec = w.noir && balance(w.noir.balance[w.source], 8);
  const query = useEstimate("gas", amount);
  const r =
    !query.isFetching && !query.isError && valid
      ? validQuote(query.data?.route, amount)
      : undefined;
  return (
    <div className="gasTopUp" data-low={low}>
      <button
        type="button"
        className="gasToggle"
        aria-expanded={expanded}
        aria-controls="gas-details"
        onClick={() => setOpen(!expanded)}
      >
        <Fuel size={17} aria-hidden />
        <span>{low ? "Add BNB for gas" : "Get BNB for gas"}</span>
        <small>
          {bnb === undefined || w.hide ? "ZEC → BNB" : fmt(bnb, 18, 8) + " BNB"}
        </small>
        <ChevronDown size={15} aria-hidden />
      </button>
      <div id="gas-details" hidden={!expanded}>
        <div className="stack">
          <p className="note">
            Pay for BSC approvals and swaps with native BNB. Convert ZEC
            separately using 1Click, even with zero BNB. Your trade draft stays
            in this tab until you reload.
          </p>
          {low && !w.hide && needed > 0n && (
            <strong>Short by {formatUnits(needed - bnb, 18)} BNB</strong>
          )}
          <label className="field">
            ZEC for gas
            <input
              inputMode="decimal"
              maxLength={115}
              value={value}
              onChange={(e) => set(e.target.value)}
              autoComplete="off"
            />
          </label>
          {!canFund && (
            <small>Estimates only. Mainnet funding is unavailable here.</small>
          )}
          {!valid ? (
            <p className="warn">Enter a positive amount below 0.05 ZEC.</p>
          ) : zec !== undefined && amount >= zec ? (
            <p className="warn">
              Insufficient {w.source} ZEC for a top-up plus network fee.
            </p>
          ) : zec !== undefined && orderZec > 0n && orderZec + amount >= zec ? (
            <p className="warn">
              This top-up leaves too little {w.source} ZEC for the current trade
              and both fees.
            </p>
          ) : null}
          <button
            className="btn secondary small"
            disabled={!valid || query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? "Checking 1Click…" : "Quote BNB for gas"}
          </button>
          <div role="status" className="note">
            {query.isFetching ? null : query.isError ? (
              "No verified quote. Try another amount or retry."
            ) : !r ? (
              "This estimate sends no wallet addresses. Each conversion has a separate Zcash fee."
            ) : now >= r.expires ? (
              "Estimate expired. Request another quote."
            ) : (
              <>
                Estimated {fmt(raw(r.output), 18, 8)} BNB · 50 bps
                <br />
                Minimum <strong>{formatUnits(raw(r.minimum), 18)} BNB</strong>
                {raw(r.minimum) + (bnb ?? 0n) < needed && (
                  <p className="warn">
                    The quoted minimum may leave you short of the gas budget.
                  </p>
                )}
              </>
            )}
          </div>
          {canFund && r && now < r.expires && (
            <>
              <small>
                {w.source === "shielded"
                  ? "Shielded inputs hide the source address on Zcash."
                  : "Transparent inputs reveal the source address on Zcash."}{" "}
                At checkout, 1Click receives the refund and BSC addresses. The
                deposit and BNB payout are public.
              </small>
              <button
                className="btn primary small"
                disabled={zec !== undefined && amount >= zec}
                onClick={() => {
                  if (Date.now() < r.expires)
                    review({
                      gasTopUp: true,
                      zec: value,
                      minimum: formatUnits(raw(r.minimum), 18),
                    });
                }}
              >
                Review BNB top-up
              </button>
              <small>
                Estimate expires in {Math.ceil((r.expires - now) / 1000)}s · A
                fresh quote is required at checkout.
              </small>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
