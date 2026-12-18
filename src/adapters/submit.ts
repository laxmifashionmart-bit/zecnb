import { isHash, toHex } from "viem";
import { ensure, raw, seconds } from "../domain/amount";
import type { Intent } from "../domain/market";
import type { Ticket } from "../domain/pilot";
import { revalidate, validateOffer, type Offer } from "../domain/buy";
import { account, type Provider } from "./wallet";

export async function sendBuy(
  p: Provider,
  t: Intent,
  ticket: Ticket,
  paid: bigint,
  shown: Offer,
  refresh: () => Promise<Offer>,
  reserve: () => Promise<void>,
  rejected: () => Promise<void>,
) {
  await account(p, false, t.account);
  const next = await refresh();
  const tx = revalidate(t, ticket, shown, next, paid);
  const params = {
    from: t.account,
    to: tx.to,
    data: tx.data,
    value: "0x0",
    gas: toHex(raw(shown.gas)),
    gasPrice: toHex(raw(shown.gasPrice)),
  };
  const [nonce, call] = await Promise.all([
    p.request({
      method: "eth_getTransactionCount",
      params: [t.account, "pending"],
    }),
    p.request({ method: "eth_call", params: [params, "latest"] }),
  ]);
  ensure(
    typeof nonce === "string" && BigInt(nonce) === BigInt(shown.nonce),
    "Nonce changed. Review again.",
  );
  ensure(
    typeof call === "string" &&
      (shown.action === "swap" || call === "0x" || BigInt(call) === 1n),
    "Wallet simulation failed.",
  );
  await account(p, false, t.account);
  ensure(raw(shown.deadline) > seconds(Date.now()) + 10n, "Review expired.");
  await reserve();
  try {
    await account(p, false, t.account);
    validateOffer(t, ticket, shown, paid);
  } catch (e) {
    await rejected();
    throw e;
  }
  let hash: unknown;
  try {
    hash = await p.request({
      method: "eth_sendTransaction",
      params: [{ ...params, chainId: "0x38", nonce: toHex(shown.nonce) }],
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 4001) await rejected();
    throw error;
  }
  ensure(
    typeof hash === "string" && isHash(hash),
    "Missing hash. Check your wallet.",
  );
  return hash.toLowerCase() as `0x${string}`;
}
