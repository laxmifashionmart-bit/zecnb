import {
  verifyQuoteSignature,
  type OneClickQuoteResponse,
} from "@defuse-protocol/one-click-sdk-typescript";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, getAddress } from "viem";
import { api } from "./funding";
import { raw, ensure } from "../domain/amount";
import { gasAssets, nativeBNB, nativeZEC as collateralId } from "../domain/gas";
import { address } from "../domain/evidence";

import { z } from "zod";
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const size = z.string().regex(/^[1-9][0-9]{0,37}$/);
const quoteRequest = z
  .object({
    action: z.enum(["gas", "direct"]),
    amount: size,
    token: address.optional(),
  })
  .strict();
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
  ensure(!!token === (action === "direct") && raw(amount) < 5000000n);
  const tokens = catalog.parse(await api("tokens"));
  if (action === "gas") gasAssets(tokens);
  const bsc = tokens.filter(
    (row) =>
      row.blockchain === "bsc" &&
      (token
        ? row.contractAddress?.toLowerCase() === token.toLowerCase()
        : row.assetId === nativeBNB &&
          !row.contractAddress &&
          row.decimals === 18),
  );
  if (token && !bsc.length) return null;
  ensure(
    bsc.length === 1 &&
      tokens.filter(
        (row) =>
          row.assetId === collateralId &&
          row.blockchain === "zec" &&
          row.decimals === 8,
      ).length === 1,
  );
  const asset = bsc[0].assetId;
  const request = {
    dry: true,
    swapType: "EXACT_INPUT",
    slippageTolerance: 50,
    amount,
    originAsset: collateralId,
    destinationAsset: asset,
    depositType: "ORIGIN_CHAIN",
    refundType: "ORIGIN_CHAIN",
    refundTo: createBase58check(sha256).encode(
      Uint8Array.of(0x1c, 0xb8, ...random(20)),
    ),
    recipientType: "DESTINATION_CHAIN",
    recipient: getAddress(bytesToHex(random(20))),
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
  ensure(q.amountIn === amount);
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
export async function gasCatalog() {
  return gasAssets(catalog.parse(await api("tokens")));
}

export async function loanRequest(input: unknown) {
  return { route: await estimate(quoteRequest.parse(input)) };
}
