import { describe, it, expect } from "vitest";
import {
  distinct,
  keyOf,
  limit,
  readReferences,
  reference,
  selectedJson,
} from "../../src/app/proof/disclosure";
import { maxFile } from "../../src/app/proof/records";

const id = (n: number) => n.toString(16).padStart(64, "f");
const read = (data: unknown) => readReferences(JSON.stringify(data));

describe("selective transaction disclosure", () => {
  it("only reads recognized fields from funding and trade records", () => {
    const rows = read({
      app: "ZECNB",
      chain: 56,
      zecTxid: id(1),
      transactions: ["0x" + id(2)],
      recipient: id(3),
      blocks: [id(4)],
    });
    expect(rows).toEqual([
      reference("Zcash", id(1), "ZEC payment"),
      reference("BSC", id(2), "USDT delivery"),
    ]);
    const trade = read({
      version: 2,
      mode: "public-bsc",
      chain: 56,
      code: id(3),
      implementation: id(4),
      purchase: "0x" + id(5),
      approval: "0x" + id(6),
    });
    expect(trade.map((r) => r.id)).toEqual(["0x" + id(6), "0x" + id(5)]);
    expect(
      read({
        version: 1,
        mode: "public-bsc",
        purchase: "0x" + id(8),
        delivery: "0x" + id(7),
      }).map((r) => r.label),
    ).toEqual(["USDT delivery", "Swap"]);
  });
  it("extracts the BSC acknowledgment without including private Zcash records", () => {
    const rows = read({
      scope: "ZECNB custody · mainnet · private journal, check both chains",
      chain: 56,
      entries: [
        { action: "acknowledge", id: "0x" + id(1), hidden: id(2) },
        { action: "deposit" },
      ],
    });
    expect(rows).toEqual([reference("BSC", id(1), "Borrower acknowledgment")]);
    expect(() => read({ encrypted: true, ciphertext: id(4) })).toThrow();
  });
  it("extracts loan actions alone without filenames, wallet data or links", () => {
    const rows = read({
      scope: "ZECNB custody · mainnet · private journal, check both chains",
      chain: 56,
      account: id(5),
      position: { deposit: id(6) },
      entries: [
        {
          id: id(4),
          action: "deposit",
          to: id(7),
          label: "<a href='https://unsafe.invalid'>",
        },
        { action: "return", id: id(3) },
        { action: "supply", data: "0x095ea7b3" + id(2), id: id(1) },
        { action: "https://unsafe.invalid/", id: id(9) },
        { action: "constructor", id: id(8) },
        { action: "reserve" },
      ],
    });
    expect(rows.map((r) => r.label)).toEqual([
      "Collateral deposit",
      "Collateral return",
      "USDT approval",
    ]);
    expect(selectedJson(rows, new Set())).toBe("");
    const json = selectedJson(rows, new Set([keyOf(rows[2])]));
    expect(JSON.parse(json)).toEqual({
      version: 1,
      format: "zecnb-transaction-references",
      references: [{ chain: "BSC", id: "0x" + id(1) }],
    });
    expect(readReferences(json)).toEqual([reference("BSC", id(1))]);
  });
  it("normalizes and deduplicates IDs per network, including manual references", () => {
    const a = reference("Zcash", id(5)),
      b = reference("BSC", id(5));
    expect(
      distinct([a, b, reference("Zcash", "0X" + id(5).toUpperCase())]),
    ).toEqual([a, b]);
    const bad = {
      ...a,
      label: "https://bad.invalid",
      url: "https://bad.invalid",
    };
    expect(selectedJson([bad], new Set([keyOf(a)]))).not.toContain(
      "bad.invalid",
    );
  });
  it("fails closed on unknown inputs, non-mainnet chains, URLs and excess size", () => {
    for (const value of [
      "",
      id(1) + "?q",
      "https://example.org/" + id(3),
      "0".repeat(64),
    ])
      expect(() => reference("BSC", value)).toThrow();
    expect(() => reference("Ethereum", id(1))).toThrow();
    expect(() =>
      read({ mode: "public-bsc", version: 2, chain: 97, purchase: id(1) }),
    ).toThrow();
    expect(() => read({ tx: id(3) })).toThrow();
    expect(() =>
      read({
        chain: 56,
        txs: [{ hash: id(1), step: "Repay" }],
        zcash: [{ id: id(2) }],
      }),
    ).toThrow();
    expect(() => readReferences(" ".repeat(maxFile) + "{}")).toThrow();
    expect(() =>
      distinct(
        Array.from({ length: limit + 1 }, (_, i) => reference("Zcash", id(i))),
      ),
    ).toThrow();
  });
});
