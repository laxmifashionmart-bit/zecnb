import { z } from "zod";
import { ensure } from "../domain/amount";
import { proofId, type NativeReceipt } from "../domain/custody";
const integer = z.number().int().nonnegative().safe();
const entry = z.object({
  transaction: z.object({
    hash: z.string(),
    block_id: integer.positive(),
    time: z.string(),
    fee: integer,
    is_coinbase: z.literal(false),
    input_count: integer,
    output_count: integer,
    input_total: integer.nullable(),
    output_total: integer.nullable(),
    shielded_value_delta: z.number().int().safe(),
  }),
  inputs: z
    .array(z.object({ value: integer, script_hex: z.string().max(20000) }))
    .max(256),
  outputs: z
    .array(
      z.object({
        value: integer,
        recipient: z.string().nullable(),
        script_hex: z.string(),
        is_spent: z.boolean().nullable(),
      }),
    )
    .max(256),
});
export async function custodyProof(input: unknown): Promise<NativeReceipt> {
  const id = proofId(
    z
      .object({
        id: z
          .string()
          .trim()
          .regex(/^(?:0x)?(?!0{64}$)[0-9a-f]{64}$/i),
      })
      .strict()
      .parse(input).id,
  ).slice(2);
  const r = await fetch(
    "https://api.blockchair.com/zcash/dashboards/transaction/" + id,
    { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) },
  );
  ensure(r.ok);
  const json = await r.json(),
    { transaction: t, inputs, outputs } = entry.parse(json.data?.[id]);
  const height = integer.parse(json.context?.state);
  const time = Date.parse(t.time.replace(" ", "T") + "Z") / 1000;
  ensure(
    t.hash === id &&
      Number.isSafeInteger(time) &&
      height >= t.block_id &&
      json.context?.code === 200,
  );
  // An omitted or truncated list cannot establish that no public funds
  // were used. Reconcile both lists to the index totals and shielded delta.
  const total = (list: { value: number }[]) =>
    list.reduce((n, row) => n + BigInt(row.value), 0n);
  const incoming = total(inputs);
  const outgoing = total(outputs);
  ensure(
    inputs.length === t.input_count &&
      outputs.length === t.output_count &&
      (t.input_total !== null || !inputs.length) &&
      (t.output_total !== null || !outputs.length) &&
      incoming === BigInt(t.input_total ?? 0) &&
      outgoing === BigInt(t.output_total ?? 0) &&
      incoming - outgoing - BigInt(t.fee) === BigInt(t.shielded_value_delta),
    "Incomplete or inconsistent Zcash transfer details.",
  );
  return {
    txid: id,
    transparentInputs: inputs.length,
    shieldedNet: t.shielded_value_delta,
    inputScripts: inputs.map((i) => i.script_hex),
    height: t.block_id,
    time,
    confirmations: height - t.block_id + 1,
    fee: t.fee,
    outputs: outputs.map((o) => ({
      amount: o.value,
      address: o.recipient ?? "",
      script: o.script_hex,
      spent: o.is_spent,
    })),
  };
}
