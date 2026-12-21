"use client";
import { base58, base64 } from "@scure/base";
import { hexToBytes, toHex, verifyMessage, type Address } from "viem";
import { z } from "zod";
import { account, type Provider } from "./wallet";
import { ensure } from "../domain/amount";

// 1Click ERC-191 user authentication. The v0 nonce layout (including the
// documented intents.near production salt) is fixed by VersionedNonceBuilder.
// A salt rotation requires a new review. Never retry as a public quote.
export function emptyIntent(address: Address, now = Date.now()) {
  const deadline = now + 300000;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  bytes.set([86, 40, 246, 198, 0, 0xe1, 0x10, 0xf3, 0x17]);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(9, BigInt(deadline) * 1000000n, true);
  view.setBigUint64(17, BigInt(now) * 1000000n, true);
  return JSON.stringify({
    signer_id: address.toLowerCase(),
    verifying_contract: "intents.near",
    deadline: new Date(deadline).toISOString(),
    nonce: base64.encode(bytes),
    intents: [],
  });
}
export async function startSession(evm: { a: Address; p: Provider }) {
  const { a, p } = evm;
  await account(p, false, a);
  const payload = emptyIntent(a);
  const signature = await p.request({
    method: "personal_sign",
    params: [toHex(payload), a],
  });
  ensure(typeof signature === "string" && /^0x[0-9a-f]{130}$/i.test(signature));
  const sig = signature as `0x${string}`;
  ensure(await verifyMessage({ address: a, message: payload, signature: sig }));
  const bytes = hexToBytes(sig);
  if (bytes[64] === 27 || bytes[64] === 28) bytes[64] -= 27;
  ensure(bytes[64] === 0 || bytes[64] === 1);
  await account(p, false, a);
  ensure(
    Date.now() < Date.parse(JSON.parse(payload).deadline),
    "Expired 1Click authorization.",
  );
  const issued = Date.now();
  const response = await fetch(
    "https://1click.chaindefuser.com/v0/auth/authenticate",
    {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        signedData: {
          standard: "erc191",
          payload,
          signature: "secp256k1:" + base58.encode(bytes),
        },
      }),
    },
  );
  ensure(response.ok);
  const data = z
    .object({
      accessToken: z
        .string()
        .min(20)
        .max(4096)
        .regex(/^[A-Za-z0-9._-]+$/),
      expiresIn: z.number().int().positive(),
    })
    .parse(await response.json());
  await account(p, false, a);
  const expires = issued + Math.min(3600, data.expiresIn) * 1000 - 10000;
  ensure(Date.now() < expires, "Expired 1Click session.");
  return { evm, token: data.accessToken, expires };
}
