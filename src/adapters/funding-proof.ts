import { ensure, raw } from "../domain/amount";
import type { Saved } from "../domain/pilot";
import type { NativeReceipt } from "../domain/custody";
import { hashOf } from "../domain/vault";
import { verifyShieldedDeposit } from "./zcash-receipt";

// Funding deposits are routinely swept by 1Click. Check their original
// transaction output, not whether that output is still spendable.
export function shieldedFunding(
  record: Pick<Saved, "ticket" | "source"> & {
    auth: Pick<Saved["auth"], "terms">;
  },
  receipt: NativeReceipt,
  now = Date.now(),
) {
  const {
    ticket,
    auth: { terms },
    source,
  } = record;
  ensure(terms.shielded && source && receipt.txid === source);
  ensure(
    Number.isSafeInteger(receipt.height) &&
      receipt.height > 0 &&
      Number.isSafeInteger(receipt.confirmations) &&
      receipt.confirmations >= 24,
    "Wait for 24 Zcash confirmations.",
  );
  ensure(
    Number.isSafeInteger(receipt.time) &&
      receipt.time * 1000 >= terms.issued - 120000 &&
      receipt.time * 1000 <= Math.min(now + 7200000, ticket.deadline + 7200000),
  );
  verifyShieldedDeposit(receipt);
  const o = receipt.outputs[0];
  const p2pkh = ticket.deposit.startsWith("t1");
  const hash = hashOf(ticket.deposit, p2pkh ? "return" : "vault").slice(2);
  ensure(
    o.address === ticket.deposit &&
      o.script === (p2pkh ? "76a914" + hash + "88ac" : "a914" + hash + "87") &&
      BigInt(o.amount) === raw(terms.amount),
  );
  return {
    source,
    confirmations: receipt.confirmations,
    height: receipt.height,
    feeZat: receipt.fee,
    withinFeeCap: BigInt(receipt.fee) <= raw(terms.feeCap),
  };
}
