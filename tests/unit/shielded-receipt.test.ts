import { afterEach, expect, it, vi } from "vitest";
import { toHex } from "viem";
import { custodyProof } from "../../src/adapters/custody-proof";
import {
  verifyShieldedDeposit,
  verifyShieldedReturn,
} from "../../src/adapters/zcash-receipt";
import { proofId, verifyNative } from "../../src/domain/custody";
import { zAddress } from "../../src/domain/vault";

const id = proofId("d".repeat(64));
const vault = toHex(103, { size: 20 });
const script = "76a914" + vault.slice(2) + "88ac";
const address = zAddress(vault, "return");
const time = Math.floor(Date.now() / 1000);
const zat = 112301;
const fee = 3000;
const header = {
  hash: id.slice(2),
  block_id: 3700000,
  time: new Date(time * 1000).toISOString().slice(0, 19).replace("T", " "),
  is_coinbase: false,
  fee,
};
const output = {
  value: zat,
  recipient: address,
  script_hex: script,
  is_spent: false,
};
const deposit = {
  transaction: {
    ...header,
    input_count: 0,
    input_total: 0,
    output_count: 1,
    output_total: zat,
    shielded_value_delta: -(zat + fee),
  },
  inputs: [],
  outputs: [output],
};
const payout = {
  transaction: {
    ...header,
    input_count: 1,
    input_total: zat,
    output_count: 0,
    output_total: 0,
    shielded_value_delta: zat - fee,
  },
  inputs: [output],
  outputs: [],
};
function lookup(transaction: unknown) {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      data: { [id.slice(2)]: transaction },
      context: { state: header.block_id + 23, code: 200 },
    }),
  );
  return custodyProof({ id });
}
afterEach(() => {
  vi.unstubAllGlobals();
});

it("checks shielded origin separately from the vault output and finality", async () => {
  const receipt = await lookup(deposit);
  expect(receipt.transparentInputs).toBe(0);
  expect(receipt.shieldedNet).toBe(-zat - fee);
  expect(verifyNative(receipt, id, vault, zat, BigInt(time))).toBe(24);
  expect(() => verifyShieldedDeposit(receipt)).not.toThrow();
  for (const mismatch of [
    { transparentInputs: undefined },
    { inputScripts: undefined },
    { transparentInputs: 1, inputScripts: [script] },
    { inputScripts: [script] },
    { outputs: [] },
    { outputs: [...receipt.outputs, ...receipt.outputs] },
    { shieldedNet: undefined },
    { shieldedNet: -zat },
    { shieldedNet: 0 },
  ])
    expect(() => verifyShieldedDeposit({ ...receipt, ...mismatch })).toThrow();
});

it("rejects mixed funding even when the exact vault output is present", async () => {
  const receipt = await lookup({
    ...deposit,
    transaction: {
      ...deposit.transaction,
      input_count: 1,
      input_total: 10000,
      shielded_value_delta: 10000 - zat - fee,
    },
    inputs: [{ ...output, value: 10000 }],
  });
  expect(verifyNative(receipt, id, vault, zat, BigInt(time))).toBe(24);
  expect(() => verifyShieldedDeposit(receipt)).toThrow();
});
it("keeps historical transparent receipts usable without labeling them shielded", async () => {
  const receipt = await lookup({
    ...deposit,
    transaction: {
      ...deposit.transaction,
      input_count: 1,
      input_total: zat + fee,
      shielded_value_delta: 0,
    },
    inputs: [{ ...output, value: zat + fee }],
  });
  expect(verifyNative(receipt, id, vault, zat, BigInt(time))).toBe(24);
  expect(() => verifyShieldedDeposit(receipt)).toThrow();
});
it("requires complete and reconciled explorer data", async () => {
  for (const changes of [
    { inputs: undefined },
    { outputs: undefined },
    { inputs: [output] },
    { outputs: [] },
    ...[
      { is_coinbase: true },
      { input_count: 1 },
      { output_count: 0 },
      { input_total: 1000 },
      { output_total: null },
      { output_total: zat + 1 },
      { shielded_value_delta: undefined },
      { shielded_value_delta: 0 },
    ].map((fields) => ({ transaction: { ...deposit.transaction, ...fields } })),
  ])
    await expect(lookup({ ...deposit, ...changes })).rejects.toThrow();
});

it("checks net shielded value from vault inputs without asserting a shielded recipient", async () => {
  const receipt = await lookup(payout);
  const verify = (updates: Partial<typeof receipt>) =>
    verifyShieldedReturn(
      { ...receipt, ...updates },
      id,
      vault,
      zat,
      BigInt(time),
    );
  expect(verify({})).toBe(24);
  for (const mismatch of [
    { txid: "0".repeat(64) },
    { confirmations: 23 },
    { height: 0 },
    { time: time - 121 },
    { time: time + 9000 },
    { fee: 0 },
    { fee: 20001, shieldedNet: zat - 20001 },
    { transparentInputs: 0, inputScripts: [] },
    { inputScripts: ["00"] },
    { inputScripts: [script, script] },
    { outputs: [{ address: "wrong", amount: 1000, script, spent: false }] },
    { shieldedNet: undefined },
    { shieldedNet: zat },
    { shieldedNet: 0 },
  ])
    expect(() => verify(mismatch)).toThrow();
});
it("allows excess vault inputs returned to the vault as transparent change", async () => {
  const receipt = await lookup({
    ...payout,
    transaction: {
      ...payout.transaction,
      input_total: zat + 70000,
      output_count: 1,
      output_total: 70000,
    },
    inputs: [{ ...output, value: zat + 70000 }],
    outputs: [{ ...output, value: 70000 }],
  });
  expect(verifyShieldedReturn(receipt, id, vault, zat, BigInt(time))).toBe(24);
});

it("accepts conventional three-action Zcash fees in V2 only and rejects fees above the V2 ceiling", async () => {
  const input = await lookup(deposit),
    output = await lookup(payout);
  for (const cost of [15000, 18000, 20000, 20001]) {
    const proof = { ...input, fee: cost, shieldedNet: -zat - cost };
    const back = { ...output, fee: cost, shieldedNet: zat - cost };
    expect(() => verifyNative(proof, id, vault, zat, BigInt(time))).toThrow();
    const reserve = () =>
      verifyNative(proof, id, vault, zat, BigInt(time), false, true);
    const receive = () =>
      verifyShieldedReturn(back, id, vault, zat, BigInt(time));
    if (cost <= 20000) {
      expect(reserve()).toBe(24);
      expect(receive()).toBe(24);
    } else {
      expect(reserve).toThrow();
      expect(receive).toThrow();
    }
  }
});
