import {
  verifyQuoteSignature,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, getAddress } from "viem";
import { api } from "./funding";
import { raw, ensure } from "../domain/amount";
import { debtId, usdtId, collateralId, units, accountId } from "../domain/loan";
import { address } from "../domain/evidence";
import { identity, inspectLoan, operation, positions } from "./templar";
import { z } from "zod";
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const size = units.refine((v) => v !== "0");
const quoteRequest = z
  .object({
    action: z.enum(["payout", "repayment", "gas", "direct"]),
    amount: size,
    token: address.optional(),
  })
  .strict();
const incoming = z.union([
  quoteRequest,
  z.object({ action: z.literal("position"), account: accountId }).strict(),
  z.object({ action: z.literal("lookup"), evm: address }).strict(),
  z.object({ action: z.literal("inspect"), evm: address, operation }).strict(),
]);
export type RouteEstimate = {
  input: string;
  output: string;
  minimum: string;
  decimals: number;
  expires: number;
  seconds: number | null;
  asset: string;
};
const catalog = z.array(
  z.object({
    assetId: z.string(),
    decimals: z.number().int().min(0).max(36),
    blockchain: z.string(),
    contractAddress: z.string().nullish(),
    symbol: z.string(),
  }),
);
// Generate disposable, unrelated placeholders. These dry requests never receive a user address.
export async function estimate({
  action,
  amount,
  token,
}: z.infer<typeof quoteRequest>): Promise<RouteEstimate | null> {
  const repay = action === "repayment",
    native = action === "gas" || action === "direct";
  ensure(
    !!token === (action === "direct") && (!native || raw(amount) < 5000000n),
  );
  const tokens = catalog.parse(await api("tokens"));
  const bsc = tokens.filter(
    (row) =>
      row.blockchain === "bsc" &&
      (token
        ? row.contractAddress?.toLowerCase() === token.toLowerCase()
        : native
          ? row.assetId === "nep141:bnb.omdep.near" &&
            !row.contractAddress &&
            row.decimals === 18
          : row.assetId === usdtId &&
            row.decimals === 18 &&
            row.contractAddress?.toLowerCase() ===
              "0x55d398326f99059ff775485246999027b3197955"),
  );
  if (token && !bsc.length) return null;
  const other = native ? collateralId : debtId;
  ensure(
    bsc.length === 1 &&
      tokens.filter(
        (row) =>
          row.assetId === other &&
          row.blockchain === (native ? "zec" : "stellar") &&
          row.decimals === (native ? 8 : 7),
      ).length === 1,
  );
  const asset = bsc[0].assetId;
  const evm = getAddress(bytesToHex(random(20))),
    near = bytesToHex(random(32)).slice(2);
  const request = {
    dry: true,
    swapType: repay ? "EXACT_OUTPUT" : "EXACT_INPUT",
    slippageTolerance: 50,
    amount,
    originAsset: repay ? asset : other,
    destinationAsset: repay ? other : asset,
    depositType: repay || native ? "ORIGIN_CHAIN" : "INTENTS",
    refundType: repay || native ? "ORIGIN_CHAIN" : "INTENTS",
    refundTo: native
      ? createBase58check(sha256).encode(
          Uint8Array.of(0x1c, 0xb8, ...random(20)),
        )
      : repay
        ? evm
        : near,
    recipientType: repay ? "INTENTS" : "DESTINATION_CHAIN",
    recipient: repay ? near : evm,
    deadline: new Date(Date.now() + 1800000).toISOString(),
    depositMode: "SIMPLE",
    confidentiality: "public",
    quoteWaitingTimeMs: 0,
    insured: false,
    appFees: [],
  };
  const response: OneClickQuoteResponse = await api("quote", request);
  ensure(verifyQuoteSignature(response));
  const req: Record<string, unknown> = { ...response.quoteRequest },
    q = response.quote;
  ensure(
    Object.keys(req).length === Object.keys(request).length &&
      Object.entries(request).every(
        ([k, v]) => JSON.stringify(req[k]) === JSON.stringify(v),
      ),
  );
  const time = Date.parse(response.timestamp);
  ensure(
    time <= Date.now() + 3000 &&
      time > Date.now() - 30000 &&
      !q.depositAddress &&
      !q.depositMemo &&
      raw(q.amountIn) > 0n &&
      raw(q.amountOut) >= raw(q.minAmountOut),
  );
  ensure(
    repay
      ? raw(q.minAmountOut) >= raw(amount) && q.amountOut === amount
      : q.amountIn === amount,
  );
  return {
    input: q.amountIn,
    output: q.amountOut,
    minimum: q.minAmountOut,
    decimals: bsc[0].decimals,
    asset,
    seconds: q.timeEstimate ?? null,
    expires: time + 30000,
  };
}
export async function loanRequest(input: unknown) {
  const data = incoming.parse(input);
  switch (data.action) {
    case "position":
      return positions(data.account);
    case "lookup":
      return { account: await identity(data.evm) };
    case "inspect":
      return inspectLoan(data.evm, data.operation);
    default:
      return { route: await estimate(data) };
  }
}
