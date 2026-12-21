import { beforeAll, describe, expect, it } from "vitest";
import {
  getAddress,
  keccak256,
  stringToHex,
  zeroAddress,
  zeroHash,
} from "viem";
import { instance } from "../../src/domain/custody";
import {
  createLoanFile,
  readLoanFile,
  recipientTag,
  paymentTag,
  bindLoanFile,
  type LoanFile,
} from "../../src/domain/private-loan";

// Public ZIP 316 unified address test vector. No wallet data.
const recipient =
  "u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0";
const pool = getAddress("0x" + "11".repeat(20)),
  who = getAddress("0x" + "22".repeat(20));
const view = { pool, who, stage: 0, recipient: zeroAddress };
const password = "long fixture password for unit tests";
const tx = keccak256(stringToHex("demo fixture"));
let file: LoanFile, locked: string;
beforeAll(async () => {
  locked = await createLoanFile(pool, who, recipient, password);
  file = await readLoanFile(locked, password, view);
});
describe("V2 private handoff", () => {
  it("keeps addresses, secret and password out of saved data", () => {
    for (const value of [pool, who, recipient, password, file.secret])
      expect(locked).not.toContain(value);
    expect(file.recipient).toBe(recipient);
    expect(Object.isFrozen(file)).toBe(true);
  });
  it("uses a fresh random opening per handoff", async () => {
    const second = await readLoanFile(
      await createLoanFile(pool, who, recipient, password),
      password,
      view,
    );
    expect(second.secret).not.toBe(file.secret);
    expect(recipientTag(file)).not.toBe(recipientTag(second));
    expect(paymentTag(file, "deposit", tx)).not.toBe(
      paymentTag(second, "deposit", tx),
    );
  });
  it("rejects altered, truncated or incorrectly unlocked files", async () => {
    const parts = JSON.parse(locked);
    parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
    await expect(
      readLoanFile(JSON.stringify(parts), password, view),
    ).rejects.toThrow();
    await expect(readLoanFile(locked, password + "!", view)).rejects.toThrow();
    await expect(
      readLoanFile(locked.slice(0, 75), password, view),
    ).rejects.toThrow();
    await expect(
      readLoanFile("x".repeat(8500), password, view),
    ).rejects.toThrow();
    await expect(
      createLoanFile(pool, who, recipient, "pass"),
    ).rejects.toThrow();
    await expect(createLoanFile(pool, who, "t1", password)).rejects.toThrow();
  });
  it("binds the return address to the right borrower, pool and reservation", () => {
    const reserved = { ...view, stage: 2, recipient: recipientTag(file) };
    expect(bindLoanFile(file, reserved)).toEqual(file);
    for (const changed of [
      { who: pool },
      { pool: who },
      { secret: zeroHash },
      { recipient: recipient + "a" },
    ])
      expect(() => bindLoanFile({ ...file, ...changed }, reserved)).toThrow();
  });
  it("separates deposit and return commitments, rejects invalid IDs", () => {
    expect(recipientTag(file)).toMatch(/^0x[0-9a-f]{40}$/);
    expect(
      new Set([
        tx,
        paymentTag(file, "return", tx),
        paymentTag(file, "deposit", tx),
        paymentTag({ ...file, pool: who }, "deposit", tx),
        paymentTag({ ...file, who: pool }, "deposit", tx),
      ]).size,
    ).toBe(5);
    expect(() => paymentTag(file, "deposit", zeroHash)).toThrow();
    expect(() => paymentTag(file, "return", "0xab")).toThrow();
  });
  it("cannot present a V1 pool as V2 even for the same operator", () => {
    const legacy = instance(who, pool);
    expect(legacy.pool).not.toEqual(instance(who, pool, true).pool);
    expect(legacy.data).not.toEqual(instance(who, pool, true).data);
  });
});
