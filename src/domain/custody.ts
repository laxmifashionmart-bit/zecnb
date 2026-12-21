import { custodyFeeV1, custodyFeeV2 } from "./zcash";
import {
  concatHex,
  encodeDeployData,
  getContractAddress,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { init as shieldedInit } from "./custody-shielded-code";
import { custodyAbi, init } from "./custody-code";
import { ensure } from "./amount";
import { zAddress } from "./vault";
export const ceiling = 2n * 10n ** 18n,
  cent = 10n ** 16n;
export function terms(principal: bigint) {
  const interest = (principal * 12n * 7n) / 36500n,
    lenderYield = (principal * 8n * 7n) / 36500n;
  return { principal, interest, lenderYield, due: principal + interest };
}
export function available(cash: bigint, reserved: bigint, lent: bigint) {
  const funds = cash - reserved,
    room = ceiling - reserved - lent;
  const max = funds < room ? funds : room;
  return max > 0n ? (max / cent) * cent : 0n;
}
// Price has 8 decimals, principal has 18, and ZEC has 8. Target 35% and
// leave room up to the 40% check for price movement during confirmation.
export function collateral(
  principal: bigint,
  price: bigint,
  count: bigint,
  locked?: number,
) {
  ensure(
    principal >= cent &&
      principal <= ceiling &&
      principal % cent === 0n &&
      price > 0n,
    "Choose a USDT amount from 0.01 to 2 in cents.",
  );
  ensure(
    count >= 0n && count < 32n,
    "The vault has no reservation slots left.",
  );
  const unit = price * 35n * 100n;
  const base = ((principal + unit - 1n) / unit) * 100n;
  const amount =
    locked === undefined
      ? (base < 50000n ? 50000n : base) + count + 1n
      : BigInt(locked);
  ensure(
    amount % 100n === count + 1n &&
      amount >= 50000n &&
      amount <= 1000000n &&
      price * amount * 40n >= principal,
    "Collateral or queue changed. Refresh and review a smaller amount.",
  );
  return Number(amount);
}
export const factory = "0x4e59b44847b379578588920ca78fbf26c0b4956c" as Address;
export const factoryCode =
  "0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989";
export const stableCode =
  "0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59";
export function instance(owner: Address, vault: Hex, shielded = false) {
  zAddress(vault, "return");
  const salt = keccak256(
    stringToHex(
      shielded
        ? "ZECNB custodial pool 2 / BSC 56"
        : "ZECNB custodial pool 1 / BSC 56",
    ),
  );
  const bytecode = encodeDeployData({
    abi: custodyAbi,
    bytecode: shielded ? shieldedInit : init,
    args: [owner, vault],
  });
  return {
    pool: getContractAddress({
      opcode: "CREATE2",
      bytecode,
      from: factory,
      salt,
    }),
    data: concatHex([salt, bytecode]),
  };
}
export function proofId(input: string): Hex {
  const id = input.trim().toLowerCase().replace(/^0x/, "");
  ensure(
    /^[a-f0-9]{64}$/.test(id) && BigInt("0x" + id) > 0n,
    "Enter the 64-character Zcash transaction ID.",
  );
  return ("0x" + id) as Hex;
}
export type NativeReceipt = {
  txid: string;
  height: number;
  confirmations: number;
  time: number;
  fee: number;
  transparentInputs?: number;
  shieldedNet?: number;
  inputScripts?: string[];
  outputs: {
    amount: number;
    address: string;
    spent: boolean | null;
    script: string;
  }[];
};
export function verifyNative(
  proof: NativeReceipt,
  id: Hex,
  recipient: Hex,
  zat: number,
  since: bigint,
  returning = false,
  v2 = false,
) {
  ensure(
    proof.txid === id.slice(2) &&
      Number.isSafeInteger(proof.confirmations) &&
      proof.confirmations >= 24 &&
      proof.height > 0,
    "Wait for 24 Zcash confirmations. Never resend.",
  );
  ensure(
    Number.isSafeInteger(proof.time) &&
      proof.time >= Number(since) - 120 &&
      proof.time <= Date.now() / 1000 + 7200,
    "Transaction predates this request or has an invalid timestamp.",
  );
  ensure(
    Number.isSafeInteger(proof.fee) &&
      proof.fee > 0 &&
      proof.fee <= (v2 ? custodyFeeV2 : custodyFeeV1),
    "Unexpected Zcash fee.",
  );
  const out = proof.outputs.filter(
    (o) =>
      o.address === zAddress(recipient, "return") &&
      o.script === "76a914" + recipient.slice(2) + "88ac",
  );
  ensure(
    out.length === 1 && out[0].amount === zat - (returning ? proof.fee : 0),
    "Wrong recipient, amount or return fee. Check both wallet histories.",
  );
  if (!returning)
    ensure(out[0].spent === false, "Collateral is spent or unverified.");
  return proof.confirmations;
}
