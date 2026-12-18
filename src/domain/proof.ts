import { z } from "zod";
import { address, integer, hash, publicReceipt } from "./evidence";
import { contract, checkPath } from "./market";
import { ensure, raw } from "./amount";
import { decision } from "./order";
const asset = address.transform(contract);
export const proof = z
  .object({
    version: z.literal(2),
    mode: z.literal("public-bsc"),
    chain: z.literal(56),
    side: z.enum(["buy", "sell"]),
    target: asset,
    decimals: z.number().int().min(0).max(36),
    code: hash,
    implementation: hash,
    recipient: asset,
    spend: integer,
    floor: integer,
    minimum: integer,
    quote: integer,
    slip: z.number().int().min(0).max(500),
    routeFloor: z.string(),
    deadline: integer,
    expiry: integer,
    venue: z.enum(["V2", "V3"]),
    path: z.array(asset).min(2).max(3),
    fees: z.array(z.number().int()).max(2),
    received: z.string(),
    purchase: hash,
    approval: hash.optional(),
    status: z.enum(["completed", "reverted"]),
    gasWei: integer,
  })
  .strict();
export const receipts = z.union([publicReceipt, proof]);
export type Proof = z.infer<typeof proof>;
export function validateProof(p: Proof) {
  checkPath(p, p.target, p.side);
  const check = decision(
    raw(p.quote),
    raw(p.floor),
    BigInt(p.slip),
    raw(p.routeFloor, true),
    raw(p.minimum),
  );
  ensure(
    !check.reason &&
      raw(p.deadline) <= raw(p.expiry) &&
      raw(p.expiry) < 10000000000n,
  );
  ensure(
    p.status === "completed"
      ? raw(p.received) >= check.min
      : p.received === "0",
  );
}
export function privateSummary(p: Proof) {
  const {
    chain,
    side,
    target,
    decimals,
    spend,
    floor,
    minimum,
    venue,
    path,
    fees,
    received,
    status,
    gasWei,
  } = p;
  return {
    version: 2,
    mode: "redacted · unverified",
    chain,
    side,
    target,
    decimals,
    spend,
    floor,
    minimum,
    venue,
    path,
    fees,
    received,
    status,
    gasWei,
  };
}
