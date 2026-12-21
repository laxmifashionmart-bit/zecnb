import { bech32, bech32m } from "@scure/base";
import { blake2b } from "@noble/hashes/blake2.js";

// ZIP 316 rev. 0. Bound work to Noir's known receiver set: at most one
// transparent (20 bytes), one Sapling and one Orchard (43 bytes each).
const maxText = 213;
const encoder = new TextEncoder();

function valid(condition: unknown): asserts condition {
  if (!condition) throw Error("Invalid shielded address");
}

// ZIP 316 F4Jumble inverse. Both halves are views of the locally decoded bytes.
// For inputs up to 128 bytes each round uses exactly one BLAKE2b block.
function unjumble(bytes: Uint8Array) {
  valid(bytes.length >= 61 && bytes.length <= 128);
  const split = Math.floor(bytes.length / 2);
  const left = bytes.subarray(0, split),
    right = bytes.subarray(split);
  function apply(
    dst: Uint8Array,
    src: Uint8Array,
    kind: "H" | "G",
    round: number,
  ) {
    const personalization = new Uint8Array(16);
    personalization.set(encoder.encode("UA_F4Jumble_" + kind));
    personalization[13] = round;
    const mask = blake2b(src, {
      dkLen: kind === "H" ? split : 64,
      personalization,
    });
    for (let i = 0; i < dst.length; i++) dst[i] ^= mask[i];
  }
  for (const round of [1, 0]) {
    apply(left, right, "H", round);
    apply(right, left, "G", round);
  }
}

// A shielded receiver is an 11-byte diversifier followed by a 32-byte
// transmission key. Check the encoded coordinate before passing it to Noir;
// Noir's transfer proposal must still accept the diversifier and point.
function receiver(bytes: Uint8Array, kind: 2 | 3) {
  valid(bytes.length === 43);
  const modulus =
    kind === 2
      ? 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001n
      : 0x40000000000000000000000000000000224698fc094cf91b992d30ed00000001n;
  let coordinate = BigInt(bytes[42] & 0x7f);
  for (let i = 41; i >= 11; i--)
    coordinate = (coordinate << 8n) + BigInt(bytes[i]);
  valid(coordinate > 0n && coordinate < modulus);
  if (kind === 2) valid(coordinate !== 1n && coordinate !== modulus - 1n);
}

function unified(input: string) {
  const { prefix, bytes } = bech32m.decodeToBytes(input, maxText);
  valid(prefix === "u");
  unjumble(bytes);
  const end = bytes.length - 16;
  valid(bytes[end] === 0x75 && bytes.subarray(end + 1).every((v) => v === 0));
  let previous = -1,
    shielded = false;
  for (let offset = 0; offset < end;) {
    // All recognized typecodes and lengths use single-byte CompactSize.
    // Unknown types, metadata and noncanonical encodings fail closed.
    const type = bytes[offset++],
      length = bytes[offset++];
    valid(type > previous && offset + length <= end);
    if (type === 0 || type === 1) valid(previous === -1 && length === 20);
    else {
      valid(type === 2 || type === 3);
      receiver(bytes.subarray(offset, offset + length), type);
      shielded = true;
    }
    offset += length;
    previous = type;
  }
  valid(shielded);
}

/** Validate Noir's mainnet ZEC destination encoding without logging or changing it. */
export function shieldedAddress(input: unknown): string {
  try {
    valid(
      typeof input === "string" &&
        input.length <= maxText &&
        input === input.toLowerCase(),
    );
    if (input.startsWith("zs1")) {
      const { prefix, bytes } = bech32.decodeToBytes(input);
      valid(prefix === "zs");
      receiver(bytes, 2);
    } else {
      valid(input.startsWith("u1"));
      unified(input);
    }
    return input;
  } catch {
    // Decoder errors can contain the complete confidential destination.
    throw Error("Noir requires a valid mainnet shielded Zcash address.");
  }
}
