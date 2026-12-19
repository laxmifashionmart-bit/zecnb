// Read-only probe. No borrower identifier or wallet is needed.
import { z } from "zod";
import { formatUnits } from "viem";
import { rates } from "../src/adapters/templar";
import { estimate } from "../src/adapters/loan-routes";
import {
  checkOpen,
  collateralId,
  debtId,
  marketId,
  minimumCollateral,
  projectedInterest,
  units,
} from "../src/domain/loan";
import { ensure, parse } from "../src/domain/amount";

async function read(
  type: "view_account" | "view_access_key_list" | "call_function",
  block?: string,
  method?: "get_configuration" | "get_borrow_asset_metrics",
) {
  const res = await fetch("https://rpc.mainnet.near.org", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "zecnb",
      method: "query",
      params: {
        request_type: type,
        account_id: marketId,
        ...(block ? { block_id: block } : { finality: "final" }),
        ...(method ? { method_name: method, args_base64: "e30=" } : {}),
      },
    }),
  });
  ensure(res.ok);
  const data = z
    .object({
      id: z.literal("zecnb"),
      result: z
        .object({
          block_hash: z.string().min(32),
          block_height: z.number().int().positive(),
        })
        .passthrough(),
    })
    .parse(await res.json()).result;
  ensure(!block || data.block_hash === block);
  return data;
}
const decode = (x: unknown) =>
  JSON.parse(
    Buffer.from(z.array(z.number().int().min(0).max(255)).parse(x)).toString(),
  );
const asset = (id: string) =>
  z.object({
    Nep245: z.object({
      contract_id: z.literal("intents.near"),
      token_id: z.literal(id),
    }),
  });
async function main() {
  console.log(
    "Mainnet reads and disposable dry quotes only. No loan or wallet transaction.",
  );
  const [r, account] = await Promise.all([rates(), read("view_account")]);
  const block = account.block_hash;
  const [keys, config, metrics] = await Promise.all([
    read("view_access_key_list", block),
    read("call_function", block, "get_configuration"),
    read("call_function", block, "get_borrow_asset_metrics"),
  ]);
  const permissions = z
    .array(
      z.object({
        access_key: z.object({
          permission: z.union([
            z.literal("FullAccess"),
            z.object({ FunctionCall: z.object({}) }),
          ]),
        }),
      }),
    )
    .parse(keys.keys);
  const terms = z
    .object({
      borrow_asset: asset(debtId),
      collateral_asset: asset(collateralId),
      price_oracle_configuration: z.object({
        account_id: z.literal("proxy-oracle-" + marketId),
        collateral_asset_decimals: z.literal(8),
        borrow_asset_decimals: z.literal(7),
      }),
      borrow_origination_fee: z.object({ Flat: z.literal("0") }),
      borrow_mcr_maintenance: z.string(),
      borrow_mcr_liquidation: z.string(),
    })
    .parse(decode(config.result));
  ensure(
    Math.floor(10000 / Number(terms.borrow_mcr_maintenance)) === r.max &&
      Math.floor(10000 / Number(terms.borrow_mcr_liquidation)) ===
        r.liquidation,
  );
  const available = BigInt(units.parse(decode(metrics.result).available));
  console.log({
    marketId,
    block: account.block_height,
    codeHash: z.string().min(32).parse(account.code_hash),
    fullAccessKeys: permissions.filter(
      (k) => k.access_key.permission === "FullAccess",
    ).length,
    availableUsdc: formatUnits(available, 7),
    minimumZecBeforeNetworkFees: formatUnits(minimumCollateral(r), 8),
    relayRead: r.relayRead,
    relaySubmission: "untested",
  });
  const c = parse(process.argv[2] ?? "0.011", 8),
    d = parse(process.argv[3] ?? "1", 7);
  checkOpen(r, c, d);
  ensure(d <= available);
  const due = d + projectedInterest(d, r.apy, 1);
  const payout = await estimate({ action: "payout", amount: String(d) });
  const repay = await estimate({ action: "repayment", amount: String(due) });
  ensure(
    payout &&
      repay &&
      Date.now() < Math.min(payout.expires, repay.expires, r.time + 60000),
  );
  const diff = BigInt(repay.input) - BigInt(payout.minimum);
  console.log({
    hypotheticalCollateralZec: formatUnits(c, 8),
    borrowUsdc: formatUnits(d, 7),
    projectedOneDayDebtUsdc: formatUnits(due, 7),
    estimatedPayoutUsdt: formatUnits(BigInt(payout.output), 18),
    minimumPayoutUsdt: formatUnits(BigInt(payout.minimum), 18),
    estimatedRepaymentUsdt: formatUnits(BigInt(repay.input), 18),
    extraUsdtAtMinimumBeforeGas: formatUnits(diff > 0n ? diff : 0n, 18),
    quotesExpire: new Date(
      Math.min(payout.expires, repay.expires),
    ).toISOString(),
  });
}
main().catch(() => {
  console.error(
    "Read-only check incomplete. Check mainnet RPC, bridge limits, market terms and quote availability.",
  );
  process.exitCode = 1;
});
