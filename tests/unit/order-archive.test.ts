import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { toHex } from "viem";
import { savedSchema, type Result } from "../../src/domain/pilot";
import { CAKE, USDT } from "../../src/domain/registry";
import {
  archiveCompleted,
  listArchives,
  readArchive,
  removeArchive,
} from "../../src/storage/history";
import { markAttempt, pilotKey, used } from "../../src/storage/pilot";

// Resolve the app's path aliases to real modules when running outside Next.
vi.mock("@/domain/amount", () => import("../../src/domain/amount"));
vi.mock("@/domain/pilot", () => import("../../src/domain/pilot"));

const zcash = (n: number) =>
  createBase58check(sha256).encode(
    Uint8Array.of(28, 184, ...new Array(20).fill(n)),
  );
const password = "archive test password";
const record = savedSchema.parse({
  auth: {
    terms: {
      nonce: crypto.randomUUID(),
      issued: Date.now(),
      recipient: toHex(1, { size: 20 }),
      refund: zcash(1),
      amount: "150000",
      floor: "920000",
      feeCap: "5000",
    },
    signature: toHex(1, { size: 65 }),
  },
  ticket: {
    deposit: zcash(2),
    reference: "test-only-order",
    signature: "s".repeat(80),
    minimum: "925000",
    estimate: "930000",
    block: "42",
    expires: Date.now() + 30000,
    deadline: Date.now() + 3600000,
  },
  fee: "3000",
  source: "a".repeat(64),
});
const marker = used(record.ticket.deposit);
const hash = toHex(123, { size: 32 });
const settled: Result = {
  status: "SUCCESS",
  verified: true,
  source: record.source,
  recipient: record.auth.terms.recipient,
  minimum: record.ticket.minimum,
  destination: [hash],
  delivered: "926000",
};
const request = vi.fn(
  async (
    _key: string,
    _opts: LockOptions,
    callback: LockGrantedCallback<Promise<void>>,
  ) => callback({ name: pilotKey, mode: "exclusive" }),
);

beforeEach(() => {
  vi.stubGlobal(
    "localStorage",
    Object.create({
      getItem(this: Record<string, string>, key: string) {
        return this[key] ?? null;
      },
      setItem(this: Record<string, string>, key: string, value: string) {
        this[key] = value;
      },
      removeItem(this: Record<string, string>, key: string) {
        delete this[key];
      },
    }),
  );
  vi.stubGlobal("navigator", { locks: { request } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockClear();
});
it("archives encrypted evidence under the funding lock and preserves the deposit reuse marker even after deletion", async () => {
  await markAttempt(record, password);
  await archiveCompleted(record, settled, password);
  expect(request).toHaveBeenCalledWith(
    pilotKey,
    { ifAvailable: true },
    expect.any(Function),
  );
  expect(localStorage.getItem(pilotKey)).toBeNull();
  const keys = listArchives();
  expect(keys).toHaveLength(1);
  const [key] = keys;
  for (const secret of [
    record.ticket.deposit,
    record.ticket.reference,
    record.source!,
    hash,
    password,
  ]) {
    expect(JSON.stringify(localStorage)).not.toContain(secret);
  }
  await expect(readArchive(key, "different password")).rejects.toThrow();
  await expect(readArchive(key, password)).resolves.toEqual({
    ...record,
    delivery: { amount: settled.delivered, hashes: [hash] },
  });
  expect(() => removeArchive(marker)).toThrow();
  removeArchive(key);
  expect(listArchives()).toEqual([]);
  expect(localStorage.getItem(marker)).toBe("1");
  await expect(markAttempt(record, password)).rejects.toThrow(/already exists/);
}, 30000);

it("rejects unverified, unrelated and incomplete delivery evidence before touching the active order", async () => {
  const invalid: Partial<Result>[] = [
    { verified: false },
    { status: "PENDING" },
    { minimum: "923000" },
    { source: "c".repeat(64) },
    { recipient: CAKE },
    { delivered: "924999" },
    { destination: [] },
    { destination: ["invalid"] },
    { destination: Array(9).fill(hash) },
  ];
  for (const change of invalid) {
    await expect(
      archiveCompleted(record, { ...settled, ...change }, password),
    ).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

it("keeps pending transfers, open approvals and unfinished purchases out of completed history", async () => {
  const route = { venue: "V2", path: [USDT, CAKE], fees: [] };
  const offer = {
    route,
    action: "approve",
    order: hash,
    quote: "5",
    min: "4",
    deadline: "300",
    block: "1",
    gas: "1",
    gasPrice: "1",
    nonce: 0,
    to: USDT,
    data: "0x12345678",
  };
  const buy = {
    target: CAKE,
    decimals: 18,
    symbol: "CAKE",
    code: hash,
    implementation: hash,
    floor: "4",
    slip: 50,
    gasCap: "10",
    expiry: "2000000000",
  };
  const unfinished = savedSchema.parse({
    ...record,
    auth: { ...record.auth, terms: { ...record.auth.terms, buy } },
    ticket: { ...record.ticket, binding: "4" },
  });
  const pending = savedSchema.parse({
    ...record,
    purchase: { paid: "0", steps: [], pending: { offer } },
  });
  const approved = savedSchema.parse({
    ...record,
    purchase: { paid: "1", steps: [], approved: route },
  });
  for (const input of [pending, approved, unfinished]) {
    await expect(archiveCompleted(input, settled, password)).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

it("leaves the original ciphertext in place when another tab holds the lock or the active order differs", async () => {
  await markAttempt(record, password);
  const original = localStorage.getItem(pilotKey);
  request.mockImplementationOnce(async (_key, _opts, callback) =>
    callback(null),
  );
  await expect(archiveCompleted(record, settled, password)).rejects.toThrow();
  const stale = {
    ...record,
    ticket: { ...record.ticket, reference: "other order" },
  };
  await expect(archiveCompleted(stale, settled, password)).rejects.toThrow();
  expect(localStorage.getItem(pilotKey)).toBe(original);
  expect(localStorage.getItem(marker)).toBe("1");
  expect(listArchives()).toEqual([]);
}, 30000);
