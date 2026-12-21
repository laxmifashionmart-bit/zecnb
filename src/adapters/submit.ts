import { isHash, toHex } from "viem";
import { ensure, raw, seconds } from "../domain/amount";
import type { Intent } from "../domain/market";
import type { Ticket } from "../domain/pilot";
import { revalidate, validateOffer, type Offer } from "../domain/buy";
import { account, noirEvm, type Provider } from "./wallet";

// Only the explicitly selected Noir EVM provider manages transaction fields.
// Never infer wallet identity from the label or the Zcash payment source.
export function noirTransaction(p: Provider) {
  return typeof window !== "undefined" && noirEvm()?.provider === p;
}

// Some injected wallets return a numeric count rather than the RPC hex quantity.
// Never coerce an empty response, missing value or unsafe number to a nonce.
export async function checkNonce(p: Provider, t: Intent, expected: number) {
  const pending = await p.request({
    method: "eth_getTransactionCount",
    params: [t.account, "pending"],
  });
  ensure(
    (typeof pending === "string" &&
      /^(0x[0-9a-fA-F]{1,16}|[0-9]{1,16})$/.test(pending)) ||
      (typeof pending === "number" &&
        Number.isSafeInteger(pending) &&
        pending >= 0),
    "Nonce unavailable. Check the wallet's BNB Chain connection and review again.",
  );
  const actual = BigInt(pending);
  ensure(
    actual === BigInt(expected),
    "Nonce changed. Wallet reports " +
      actual +
      ", BSC review expected " +
      expected +
      ". Check pending BSC transactions. Do not resubmit a pending transaction.",
  );
}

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
  const transfer = {
    from: t.account,
    to: tx.to,
    data: tx.data,
    value: "0x0",
  };
  const params = {
    ...transfer,
    gas: toHex(raw(shown.gas)),
    gasPrice: toHex(raw(shown.gasPrice)),
  };
  await checkNonce(p, t, shown.nonce);
  const call = await p.request({
    method: "eth_call",
    params: [params, "latest"],
  });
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
    await checkNonce(p, t, shown.nonce);
    validateOffer(t, ticket, shown, paid);
  } catch (e) {
    await rejected();
    throw e;
  }
  // Noir prepares its own nonce and fees. Preserve both nonce checks,
  // the fee-bounded eth_call and the exact reviewed approval/swap bytes.
  const noir = noirTransaction(p);
  let hash: unknown;
  try {
    hash = await p.request({
      method: "eth_sendTransaction",
      params: [
        noir
          ? transfer
          : { ...params, chainId: "0x38", nonce: toHex(shown.nonce) },
      ],
    });
  } catch (error) {
    const rejection = error as { code?: number; message?: unknown } | null;
    // Only explicit pre-broadcast failures can release the local reservation.
    // Unknown failures keep it locked. Never issue a second wallet request.
    if (
      noir &&
      rejection?.code === 4200 &&
      typeof rejection.message === "string" &&
      /^Transaction field "(nonce|gas|gasPrice|chainId)" is not supported\./.test(
        rejection.message,
      )
    ) {
      await rejected();
      throw Error(
        "Wallet rejected a transaction field. No retry was sent. Check NoirWallet activity before reviewing again.",
      );
    }
    if (rejection?.code === 4001) {
      await rejected();
      throw Error(
        "Wallet canceled the request. Review the step again when ready.",
      );
    }
    throw error;
  }
  ensure(
    typeof hash === "string" && isHash(hash),
    "Missing hash. Check your wallet.",
  );
  return hash.toLowerCase() as `0x${string}`;
}
