"use client";
import type { NoirZcashWalletAdapter } from "@rhea-finance/zcash-wallet-adapter/noir-wallet";
import type { Address } from "viem";
import { ensure, raw, zat } from "../domain/amount";
import { transparent } from "../domain/zcash";
import { USDT, CAKE } from "../domain/registry";
// Deliberately not reachable from the public UI until origin terms and routing are cleared.
// Keep the executor private. This facade can never invoke buildSwap or executeSwap.
export async function rheaReader(wallet: NoirZcashWalletAdapter) {
  const { createNoirSwapClient, parseUnits } =
    await import("@rhea-finance/zcash-wallet-adapter/aggregation");
  const sdk = createNoirSwapClient({
    wallet,
    baseUrl: "https://api.rhea.finance",
    reportMode: "disabled",
    zcash: { fundingSource: "shielded" },
  });
  return {
    async preview(
      amount: string,
      target: typeof CAKE | typeof USDT,
      recipient: Address,
      spend: bigint,
      allowedRouter: string,
    ) {
      const sender = wallet.transparentAddress;
      ensure(
        wallet.isConnected &&
          wallet.chainId === "zcash:mainnet" &&
          sender &&
          transparent(sender),
      );
      const [origin, dest] = await Promise.all([
        sdk.getFromTokens({ chainId: 900010 }),
        sdk.getCrossChainToTokens({ chainId: 56 }),
      ]);
      const sources = origin.filter(
        (t) =>
          t.blockchain === "zec" &&
          t.symbol === "ZEC" &&
          t.decimals === 8 &&
          !t.contractAddress,
      );
      const targets = dest.filter(
        (t) =>
          t.blockchain === "bsc" &&
          t.address.toLowerCase() === target.toLowerCase() &&
          t.decimals === 18,
      );
      ensure(
        [CAKE, USDT].includes(target) &&
          sources.length === 1 &&
          targets.length === 1 &&
          zat(amount) > 0n,
      );
      const tokenIn = sources[0],
        tokenOut = targets[0];
      const q = await sdk.quote({
        fromChain: "zcash",
        toChain: tokenOut.chain,
        tokenIn,
        tokenOut,
        amountIn: parseUnits(amount, 8),
        slippageBps: 50,
        sender,
        recipient,
      });
      ensure(
        q.route.router === allowedRouter &&
          !!allowedRouter &&
          q.tokenIn.address === tokenIn.address &&
          q.tokenOut.address === tokenOut.address &&
          q.amountIn === String(zat(amount)) &&
          q.expiresAt &&
          q.expiresAt > Date.now() + 30000,
      );
      ensure(
        raw(q.minAmountOut) >= spend &&
          raw(q.estimatedOut) >= raw(q.minAmountOut),
      );
      return {
        net: q.minAmountOut,
        expires: q.expiresAt,
        estimated: q.estimatedOut,
        provider: q.route.router,
      };
    },
    async status(recordId: string) {
      ensure(/^[a-zA-Z0-9_-]{1,128}$/.test(recordId));
      return (await sdk.getOrderStatus({ recordId })).status;
    },
  };
}
