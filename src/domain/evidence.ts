import { verifyScenario } from "../replay/markets";
import { z } from "zod";
import { isAddress, zeroAddress } from "viem";
import { record, redact, marker } from "../replay/model";
import { ensure } from "./amount";
export const address = z
  .string()
  .length(42)
  .refine((s) => isAddress(s) && s !== zeroAddress);
export const hash = z.string().regex(/^0x[a-fA-F0-9]{64}$/);
export const integer = z
  .string()
  .max(78)
  .regex(/^[1-9]\d*$/);
export const publicReceipt = z
  .object({
    version: z.literal(1),
    mode: z.literal("public-bsc"),
    purchase: hash,
    recipient: address,
    spend: integer,
    floor: integer,
    minimum: integer,
    deadline: integer,
    path: z.union([z.literal(0), z.literal(1)]),
    received: integer,
    delivery: hash.optional(),
    approval: hash.optional(),
  })
  .strict();
export type Evidence = z.infer<typeof publicReceipt>;
export function checkReplay(input: unknown) {
  if ((input as { version?: unknown })?.version === 2)
    return verifyScenario(input);
  const r = z
    .object({
      version: z.literal(1),
      mode: z.literal(marker),
      scenario: record.shape.scenario,
      minimum: record.shape.minimum,
      events: record.shape.events,
    })
    .parse(input);
  const clean = redact({
    scenario: r.scenario,
    minimum: r.minimum,
    events: r.events,
    id: "00000000-0000-4000-8000-000000000000",
    created: 1,
  });
  const data = input as Record<string, unknown>;
  ensure(
    Object.keys(data).length === Object.keys(clean).length &&
      Object.entries(clean).every(
        ([k, v]) => JSON.stringify(data[k]) === JSON.stringify(v),
      ),
    "Receipt mismatch",
  );
  return (
    marker +
    " · " +
    clean.phase +
    " · Arithmetic and transitions match. No independent evidence of funds, origin or original intent."
  );
}
