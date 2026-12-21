import { it, expect } from "vitest";
import { keccak256, toHex } from "viem";
import {
  matchRecords,
  normalizeId,
  records,
} from "../../src/app/proof/records";

const zec = toHex(123456n, { size: 32 }),
  bsc = toHex(36879n, { size: 32 });
const sample = [
  ["loan", "Zcash", "Test return", keccak256(zec).slice(2)],
  ["trade", "BSC", "Test purchase", keccak256(bsc).slice(2)],
] as const;

it("matches a transaction by its bytes in conventional explorer order", () => {
  expect(normalizeId(" " + zec.toUpperCase() + " ")).toBe(zec.slice(2));
  expect(matchRecords(zec.slice(2), sample)).toEqual([
    {
      run: "loan",
      chain: "Zcash",
      action: "Test return",
      id: zec.slice(2),
      url: "https://blockchair.com/zcash/transaction/" + zec.slice(2),
    },
  ]);
  expect(matchRecords(bsc.toUpperCase(), sample)[0].url).toBe(
    "https://bscscan.com/tx/" + bsc,
  );
  expect(matchRecords(zec, records)).toEqual([]);
});

it("finds whole IDs inside local JSON, deduplicates them and ignores external links", () => {
  const payload = {
    txs: [
      { hash: bsc, url: "https://invalid.example/" },
      { hash: bsc.slice(2) },
    ],
    other: [{ asset: "BSC", id: zec }],
    [zec]: "bad",
  };
  expect(matchRecords(payload, sample).map((m) => m.url)).toEqual([
    "https://blockchair.com/zcash/transaction/" + zec.slice(2),
    "https://bscscan.com/tx/" + bsc,
  ]);
  expect(
    matchRecords({ [zec]: 1, link: "https://example.com/" + bsc }, sample),
  ).toEqual([]);
});
it("rejects malformed IDs and never creates a fallback explorer link", () => {
  for (const text of [
    "",
    "0".repeat(64),
    "a".repeat(63),
    "0x" + zec,
    "g".repeat(64),
    zec + "?x=1",
    zec + "/../",
    "0x" + bsc.slice(2) + "a",
  ]) {
    expect(normalizeId(text)).toBeNull();
    expect(matchRecords(text, sample)).toEqual([]);
  }
});

it("has distinct recorded fingerprints for the two mainnet cases", () => {
  expect(records.filter(([run]) => run === "trade")).toHaveLength(4);
  expect(records.filter(([run]) => run === "loan")).toHaveLength(15);
  expect(new Set(records.map((r) => r[3])).size).toBe(records.length);
  for (const [, , , digest] of records)
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
});
