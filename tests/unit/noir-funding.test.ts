import { afterEach, expect, it, vi } from "vitest";
import { toHex } from "viem";
import { connectNoir } from "../../src/adapters/wallet";
import { shieldedFunding } from "../../src/adapters/funding-proof";
import { zAddress } from "../../src/domain/vault";
import type { NativeReceipt } from "../../src/domain/custody";
import type { Saved } from "../../src/domain/pilot";

const hash = toHex(99, { size: 20 });
const deposit = zAddress(hash, "return");
const refund = zAddress(toHex(50, { size: 20 }), "return");
const id = "a".repeat(64);
const now = Date.now();
function fixture(version: string | null = "2.2.1") {
  const state = {
    refund,
    shielded: "0.002",
    maximum: "0.00199",
    change: false,
    multiple: false,
    aggregateOnly: false,
    synced: true,
  };
  const request = vi.fn(async ({ method }: { method: string }) => {
    if (
      [
        "zcash_requestAccounts",
        "zcash_getAccounts",
        "zcash_getAddresses",
      ].includes(method)
    )
      return {
        transparent: state.refund,
        shielded: "synthetic",
        accounts: state.multiple
          ? [
              {
                accountId: "a",
                walletId: "wallet",
                addresses: { transparent: deposit, shielded: "other" },
              },
              {
                accountId: "b",
                walletId: "wallet",
                addresses: { transparent: state.refund, shielded: "synthetic" },
              },
            ]
          : undefined,
      };
    if (method === "zcash_getBalance") {
      if (state.change) state.refund = deposit;
      if (state.multiple)
        return {
          transparent: "0.03",
          shielded: "1.002",
          accounts: state.aggregateOnly
            ? undefined
            : [
                {
                  accountId: "a",
                  walletId: "wallet",
                  balance: { transparent: "0", shielded: "1" },
                  synced: true,
                },
                {
                  accountId: "b",
                  walletId: "wallet",
                  balance: { transparent: "0.03", shielded: state.shielded },
                  synced: state.synced,
                },
              ],
        };
      return { transparent: "0.03", shielded: state.shielded, total: "0.032" };
    }
    if (method === "zcash_getMaxTransfer")
      return { maxAmount: state.maximum, fee: "0.00001" };
    if (method === "zcash_sendTransaction") return id;
    throw Error(method);
  });
  vi.stubGlobal("window", {
    noirwallet: {
      isNoirWallet: true,
      version,
      zcash: { request, on() {}, removeListener() {} },
    },
  });
  return { state, request };
}
afterEach(() => vi.unstubAllGlobals());

it("refuses a combined-pool fee quote and never tops up a shielded spend with transparent funds", async () => {
  const { state, request } = fixture();
  const wallet = await connectNoir(vi.fn());
  await expect(
    wallet.fee(deposit, "standard", "shielded"),
  ).resolves.toMatchObject({ available: 199000n, fee: 1000n });
  state.maximum = "0.03199";
  await expect(wallet.fee(deposit, "standard", "shielded")).rejects.toThrow(
    /selected ZEC balance/,
  );
  state.shielded = "0.001";
  const prompt = vi.fn();
  await expect(
    wallet.sendPilot(deposit, 100000n, prompt, "shielded", 1000n),
  ).rejects.toThrow(/including fees/);
  expect(prompt).not.toHaveBeenCalled();
  expect(
    request.mock.calls.some(
      ([{ method }]) => method === "zcash_sendTransaction",
    ),
  ).toBe(false);
});
it("does not request shielded spending from an unversioned wallet", async () => {
  const { request } = fixture(null);
  const wallet = await connectNoir(vi.fn());
  expect(wallet.supportsShielded).toBe(false);
  await expect(wallet.fee(deposit, "standard", "shielded")).rejects.toThrow(
    /source support/,
  );
  expect(
    request.mock.calls.some(
      ([{ method }]) => method === "zcash_getMaxTransfer",
    ),
  ).toBe(false);
});
it("invalidates a silent account change during a balance refresh before prompting", async () => {
  const { state } = fixture();
  const clear = vi.fn(),
    prompt = vi.fn();
  const wallet = await connectNoir(clear);
  state.change = true;
  await expect(
    wallet.sendPilot(deposit, 100000n, prompt, "shielded", 1000n),
  ).rejects.toThrow(/account or network changed/);
  expect(clear).toHaveBeenCalledOnce();
  expect(prompt).not.toHaveBeenCalled();
});

it("matches only the selected account and rejects aggregate-only or unsynced balances", async () => {
  const { state } = fixture();
  state.multiple = true;
  const wallet = await connectNoir(vi.fn());
  expect(wallet.balance.shielded).toBe("0.002");
  state.synced = false;
  await expect(wallet.current()).rejects.toThrow(/syncing/);
  state.aggregateOnly = true;
  await expect(wallet.current()).rejects.toThrow(/could not be matched/);
});

const record = {
  auth: {
    terms: { shielded: true, feeCap: "2000", amount: "100000", issued: now },
  },
  ticket: { deadline: now + 3600000, deposit },
  source: id,
} as Saved;
const proof: NativeReceipt = {
  txid: id,
  height: 10000,
  confirmations: 24,
  time: Math.floor(now / 1000),
  fee: 1000,
  transparentInputs: 0,
  inputScripts: [],
  shieldedNet: -101000,
  outputs: [
    {
      address: deposit,
      script: "76a914" + hash.slice(2) + "88ac",
      amount: 100000,
      spent: true,
    },
  ],
};
it("verifies a swept 1Click output, including the actual fee and reviewed fee cap", () => {
  expect(shieldedFunding(record, proof, now)).toMatchObject({
    source: id,
    height: 10000,
    feeZat: 1000,
    withinFeeCap: true,
  });
  expect(
    shieldedFunding(record, { ...proof, fee: 3000, shieldedNet: -103000 }, now)
      .withinFeeCap,
  ).toBe(false);
});
it("binds the shielded proof to the transfer and rejects ambiguous or mixed funding", () => {
  const output = proof.outputs[0];
  const edits: Partial<NativeReceipt>[] = [
    { txid: "b".repeat(64) },
    { confirmations: 23 },
    { time: proof.time - 121 },
    { time: proof.time + 7201 },
    { transparentInputs: 1 },
    { inputScripts: undefined },
    { shieldedNet: -101001 },
    { outputs: [output, output] },
    { outputs: [{ ...output, address: refund }] },
    { outputs: [{ ...output, script: "00" }] },
    { outputs: [{ ...output, amount: 99999 }], shieldedNet: -100999 },
  ];
  for (const edit of edits)
    expect(() => shieldedFunding(record, { ...proof, ...edit }, now)).toThrow();
  const terms = { ...record.auth.terms, shielded: undefined };
  expect(() =>
    shieldedFunding({ ...record, auth: { ...record.auth, terms } }, proof, now),
  ).toThrow();
});
