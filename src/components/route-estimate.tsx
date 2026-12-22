"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./wallets";
import { fmt } from "@/domain/amount";
import type { RouteEstimate } from "@/adapters/loan-routes";
export function Estimate({
  action,
  amount,
  token,
  symbol,
  decimals,
}: {
  action: "direct" | "gas";
  amount: bigint;
  token?: string;
  symbol?: string;
  decimals?: number;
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
              <>
                Estimated{" "}
                <strong>
                  {fmt(BigInt(result.output), result.decimals, 8)} {unit}
                </strong>{" "}
                · minimum {fmt(BigInt(result.minimum), result.decimals, 8)}{" "}
                {unit}
              </>{" "}
              · {Math.ceil((result.expires - now) / 1000)}s left · 50 bps · dry
              quote only
            </>
          )
        ) : null}
      </div>
    </div>
  );
}

export function useEstimate(
  action: "direct" | "gas",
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
