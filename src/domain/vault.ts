import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { bytesToHex, hexToBytes, type Hex } from "viem";
import { ensure } from "./amount";
const codec = createBase58check(sha256);
export function zAddress(hash: Hex, kind: "vault" | "return") {
  ensure(/^0x[0-9a-f]{40}$/i.test(hash) && BigInt(hash) > 0n);
  return codec.encode(
    Uint8Array.of(0x1c, kind === "vault" ? 0xbd : 0xb8, ...hexToBytes(hash)),
  );
}
export function hashOf(address: string, kind: "vault" | "return") {
  const hash = bytesToHex(codec.decode(address).slice(2));
  ensure(zAddress(hash, kind) === address, "Invalid Zcash mainnet destination");
  return hash;
}
// Deterministic 2-of-3 transparent multisig. Each binding needs fresh public keys.
export function vaultScript(keys: string[]) {
  const ordered = keys.map((x) => x.toLowerCase()).sort();
  ensure(
    ordered.length === 3 &&
      new Set(ordered).size === 3 &&
      ordered.every((k) => /^0[23][0-9a-f]{64}$/.test(k)),
  );
  const script = `0x52${ordered.map((k) => "21" + k).join("")}53ae` as Hex;
  const hash = bytesToHex(ripemd160(sha256(hexToBytes(script))));
  return { script, hash, address: zAddress(hash, "vault") };
}
export function outputProof(
  tx: unknown,
  txid: string,
  vout: number,
  destination: string,
  amount: bigint,
  returning: boolean,
) {
  const t = tx as {
    txid: string;
    confirmations: number;
    blockhash: string;
    vout: Array<{ n: number; valueZat: number; scriptPubKey: { hex: string } }>;
  };
  ensure(
    /^[0-9a-f]{64}$/.test(txid) &&
      t.txid === txid &&
      Number.isSafeInteger(t.confirmations) &&
      t.confirmations >= 24 &&
      /^[0-9a-f]{64}$/.test(t.blockhash),
    "Unconfirmed Zcash transaction",
  );
  ensure(Number.isInteger(vout) && vout >= 0 && vout < 2 ** 32 && amount > 0n);
  const output = t.vout[vout];
  const h = hashOf(destination, returning ? "return" : "vault").slice(2);
  ensure(
    output.n === vout &&
      Number.isSafeInteger(output.valueZat) &&
      BigInt(output.valueZat) === amount &&
      output.scriptPubKey.hex ===
        (returning ? "76a914" + h + "88ac" : "a914" + h + "87"),
    "Unexpected Zcash output",
  );
}
