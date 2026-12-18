import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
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
