import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
// V2 uses a transparent vault and shielded endpoints. Three ZIP 317 actions
// at 5,000 zats each can exceed the historical two-action V1 ceiling.
export const custodyFeeV1 = 10000;
export const custodyFeeV2 = 20000;
export function transparent(a: string) {
  try {
    if (typeof a !== "string" || a.length !== 35) return false;
    const bytes = createBase58check(sha256).decode(a);
    return (
      bytes.length === 22 &&
      bytes[0] === 0x1c &&
      (bytes[1] === 0xb8 || bytes[1] === 0xbd)
    );
  } catch {
    return false;
  }
}
