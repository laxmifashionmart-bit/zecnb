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

// Never display arbitrary provider data. Wallet errors may include signed
// requests, addresses or whole RPC payloads, and need not be Error objects.
export class PurchaseFailure extends Error {}

function walletFailure(method: string, reason: unknown) {
  type Detail = {
    code?: unknown;
    message?: unknown;
    data?: { originalError?: Detail };
    error?: Detail;
    cause?: Detail;
  };
  const outer = reason as Detail | null;
  const nested = outer?.data?.originalError ?? outer?.error ?? outer?.cause;
  const code = outer?.code ?? nested?.code;
  const id =
    typeof code === "number" || typeof code === "string" ? String(code) : "";
  const number = /^-?\d{1,10}$/.test(id) ? " · " + id : "";
  const info = outer?.message ?? nested?.message;
  const msg = typeof info === "string" ? info.slice(0, 512) : "";
  const field =
    /(?:transaction )?field ["']?(nonce|gasPrice|gas|chainId|from|to|data|value)["']? is not supported/i.exec(
      msg,
    )?.[1];
  const detail = field
    ? "Unsupported transaction field " + field + "."
    : /insufficient funds/i.test(msg)
      ? "Insufficient funds for this call."
      : /execution reverted/i.test(msg)
        ? "The contract call reverted."
        : /invalid params|invalid parameters/i.test(msg) || id === "-32602"
          ? "Invalid RPC parameters."
          : /pending request|already pending/i.test(msg) || id === "-32002"
            ? "Another wallet request is open."
            : id === "4200" || id === "-32601"
              ? "Unsupported wallet request."
              : id === "4100"
                ? "Wallet access is missing."
                : id === "4900" || id === "4901"
                  ? "Wallet disconnected."
                  : id === "4001"
                    ? "Request canceled."
                    : /timeout|timed out/i.test(msg)
                      ? "The wallet timed out."
                      : "Wallet request failed.";
  return new PurchaseFailure(
    method +
      number +
      " · " +
      detail +
      (method === "eth_sendTransaction"
        ? " Submission unknown. Check wallet history and do not resend."
        : " This check did not submit a transaction."),
  );
}

async function walletRead(
  p: Provider,
  request: Parameters<Provider["request"]>[0],
) {
  try {
    return await p.request(request);
  } catch (error) {
    throw walletFailure(request.method, error);
  }
}

export function purchaseAccount(p: Provider, t: Intent) {
  return account({ request: (r) => walletRead(p, r) }, false, t.account);
}

// Some injected wallets return a numeric count rather than the RPC hex quantity.
// Never coerce an empty response, missing value or unsafe number to a nonce.
export async function checkNonce(p: Provider, t: Intent, expected: number) {
  const pending = await walletRead(p, {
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
  await purchaseAccount(p, t);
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
  // Noir prepares fees for both RPC paths. Keep the reviewed gas check in
  // validateOffer and the server simulation. Give the provider a separate
  // copy so a simulation cannot modify the bytes we submit.
  const noir = noirTransaction(p);
  const call = await walletRead(p, {
    method: "eth_call",
    params: [{ ...(noir ? transfer : params) }, "latest"],
  });
  ensure(
    typeof call === "string" &&
      /^0x[0-9a-f]*$/i.test(call) &&
      (shown.action === "swap" || call === "0x" || /^0x0*1$/i.test(call)),
    "Wallet simulation failed (eth_call). Unexpected contract result. No transaction sent.",
  );
  await purchaseAccount(p, t);
  ensure(raw(shown.deadline) > seconds(Date.now()) + 10n, "Review expired.");
  await reserve();
  try {
    await purchaseAccount(p, t);
    await checkNonce(p, t, shown.nonce);
    validateOffer(t, ticket, shown, paid);
  } catch (e) {
    await rejected();
    throw e;
  }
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
    throw walletFailure("eth_sendTransaction", error);
  }
  if (typeof hash !== "string" || !isHash(hash)) {
    throw new PurchaseFailure(
      "eth_sendTransaction · Missing transaction hash. Check wallet history and do not resend.",
    );
  }
  return hash.toLowerCase() as `0x${string}`;
}
