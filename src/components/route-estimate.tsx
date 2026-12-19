"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./wallets";
import { formatUnits } from "viem";
import { fmt } from "@/domain/amount";
import type { RouteEstimate } from "@/adapters/loan-routes";
export function Estimate({
  action,
  amount,
  token,
  symbol,
  decimals,
  rehearse,
}: {
  action: "payout" | "repayment" | "direct" | "gas";
  amount: bigint;
  token?: string;
  symbol?: string;
  decimals?: number;
  rehearse?: (quote: RouteEstimate) => void;
}) {
  const [now, set] = useState(() => Date.now());
  const query = useEstimate(action, amount, token);
  const result = query.data?.route;
  useEffect(() => {
    if (!result) return;
    const id = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(id);
  }, [result]);
  const title = {
    payout: "Quote BSC payout",
    repayment: "Quote USDT repayment",
    gas: "Quote BNB for gas",
    direct: "Check direct 1Click route",
  }[action];
  const unit = symbol ?? (action === "gas" ? "BNB" : "USDT");
  return (
    <div className="stack">
      <button
        className="btn small secondary"
        disabled={amount <= 0n || query.isFetching}
        onClick={() => {
          set(Date.now());
          void query.refetch();
        }}
      >
        {query.isFetching ? "Checking 1Click…" : title}
      </button>
      <div className="note" role="status">
        {query.isFetching ? null : query.isError ? (
          "No verified quote available. Try another amount or retry."
        ) : result === null ? (
          "1Click does not list this BSC contract. Use the protected USDT route."
        ) : result ? (
          now >= result.expires ? (
            "Estimate expired. Request another quote."
          ) : decimals !== undefined && result.decimals !== decimals ? (
            "Token decimals differ. Route blocked."
          ) : (
            <>
              {action === "repayment" ? (
                <>
                  Estimated input{" "}
                  <strong>{formatUnits(BigInt(result.input), 18)} USDT</strong>{" "}
                  for {fmt(amount, 7, 7)} USDC on Intents. Refresh the actual
                  debt before paying.
                </>
              ) : (
                <>
                  Estimated{" "}
                  <strong>
                    {fmt(BigInt(result.output), result.decimals, 8)} {unit}
                  </strong>{" "}
                  · minimum {fmt(BigInt(result.minimum), result.decimals, 8)}{" "}
                  {unit}
                </>
              )}{" "}
              · {Math.ceil((result.expires - now) / 1000)}s left · 50 bps · dry
              quote only
            </>
          )
        ) : null}
      </div>
      {rehearse &&
        result &&
        !query.isError &&
        !query.isFetching &&
        now < result.expires && (
          <button className="btn" onClick={() => rehearse(result)}>
            Rehearse conversion to BSC USDT
          </button>
        )}
    </div>
  );
}

function useEstimate(
  action: "payout" | "repayment" | "direct" | "gas",
  amount: bigint,
  token?: string,
) {
  return useQuery({
    queryKey: ["route", action, String(amount), token],
    enabled: false,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api<{ route: RouteEstimate | null }>(
        "borrow",
        { action, amount: String(amount), token },
        signal,
      ),
  });
}

// Observe only the two quotes the user requested. No automatic network calls.
export function RepaymentGap({
  principal,
  debt,
  now,
}: {
  principal: bigint;
  debt: bigint;
  now: number;
}) {
  const payout = useEstimate("payout", principal);
  const repay = useEstimate("repayment", debt);
  const a = payout.data?.route,
    b = repay.data?.route;
  if (
    !a ||
    !b ||
    payout.isFetching ||
    repay.isFetching ||
    payout.isError ||
    repay.isError ||
    now >= Math.min(a.expires, b.expires) ||
    a.input !== String(principal) ||
    b.output !== String(debt) ||
    a.asset !== b.asset ||
    a.decimals !== 18 ||
    b.decimals !== 18
  )
    return null;
  const gap = BigInt(b.input) - BigInt(a.minimum);
  return (
    <p className="note" role="status">
      {gap > 0n ? (
        <>
          If you receive the minimum payout, the estimated repayment needs{" "}
          <strong>{formatUnits(gap, 18)} more USDT</strong>.
        </>
      ) : (
        "The estimated repayment fits within this minimum payout."
      )}{" "}
      Allow for BNB gas, changing rates and interest. Check the actual debt
      before repaying.
    </p>
  );
}
