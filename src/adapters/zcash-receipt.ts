import { custodyFeeV2 } from "../domain/zcash";
import type { Hex } from "viem";
import { ensure } from "../domain/amount";
import type { NativeReceipt } from "../domain/custody";
import { zAddress } from "../domain/vault";

// Additional input check only. Callers validate transaction identity, destination,
// amount, spent status and finality separately (verifyNative for collateral).
export function verifyShieldedDeposit(proof: NativeReceipt) {
  const [output] = proof.outputs;
  ensure(
    proof.transparentInputs === 0 &&
      proof.inputScripts?.length === 0 &&
      proof.outputs.length === 1 &&
      Number.isSafeInteger(output.amount) &&
      output.amount > 0 &&
      Number.isSafeInteger(proof.fee) &&
      proof.fee > 0 &&
      proof.shieldedNet === -(output.amount + proof.fee),
    "Unable to verify shielded funding to a single public output. Check Noir history before proceeding.",
  );
}

// Public data identifies transparent inputs and the net amount entering
// shielded pools. Only the borrower can check their own received shielded note.
export function verifyShieldedReturn(
  proof: NativeReceipt,
  id: Hex,
  vault: Hex,
  amount: number,
  since: bigint,
) {
  ensure(
    proof.txid === id.slice(2) &&
      Number.isSafeInteger(proof.confirmations) &&
      proof.confirmations >= 24 &&
      Number.isSafeInteger(proof.height) &&
      proof.height > 0,
    "Check the return ID and wait for 24 Zcash confirmations.",
  );
  ensure(
    Number.isSafeInteger(proof.time) &&
      proof.time >= Number(since) - 120 &&
      proof.time <= Date.now() / 1000 + 7200,
    "The return was sent outside this request's time window.",
  );
  const address = zAddress(vault, "return");
  const script = "76a914" + vault.slice(2).toLowerCase() + "88ac";
  ensure(
    proof.inputScripts &&
      proof.transparentInputs === proof.inputScripts.length &&
      proof.inputScripts.length > 0 &&
      proof.inputScripts.every((s) => s === script) &&
      proof.outputs.every((o) => o.script === script && o.address === address),
    "Cannot verify the return came from the vault with only vault change.",
  );
  ensure(
    Number.isSafeInteger(amount) &&
      Number.isSafeInteger(proof.fee) &&
      proof.fee > 0 &&
      proof.fee <= custodyFeeV2 &&
      amount > proof.fee &&
      proof.shieldedNet === amount - proof.fee,
    "The net amount entering the shielded pool differs from the collateral less the network fee.",
  );
  return proof.confirmations;
}
