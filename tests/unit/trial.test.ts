import { expect, it } from "vitest";
import { decodeFunctionData, erc20Abi, toHex, zeroAddress } from "viem";
import { trialAbi } from "../../src/domain/trial-code";
import {
  pair,
  trialCall,
  wrapped,
  principal,
  due,
  minimum,
  deposit,
  omniAbi,
  type Position,
} from "../../src/domain/trial";
import { checkPlan, type Plan } from "../../src/adapters/trial-wallet";
import { omniRequest } from "../../src/adapters/omni";
import { zAddress } from "../../src/domain/vault";
const p = pair(toHex(1, { size: 20 }), toHex(2, { size: 20 }));
const v: Position = {
  party: p,
  account: p.borrower,
  state: 1,
  expiry: 6000n,
  now: 1000n,
  stableApproval: 0n,
  zecApproval: 0n,
  bnb: 10n ** 16n,
  usdt: due - principal,
  zec: 288300n,
  borrowerZec: 288300n,
  pledged: 0n,
};
it("fixes borrower and lender at different nonzero addresses", () => {
  expect(() => pair(p.borrower, p.borrower)).toThrow();
  expect(() => pair(zeroAddress, p.lender)).toThrow();
  expect(pair(p.borrower, p.lender).address).not.toBe(p.address);
  expect(() => trialCall(v, "cancel")).toThrow();
  expect(() => trialCall({ ...v, account: p.lender }, "draw")).toThrow();
});
it("caps exact draw approvals and binds the draw to the reviewed offer", () => {
  const a = trialCall({ ...v, zec: deposit + 1n }, "draw");
  expect(a.to).toBe(wrapped);
  expect(decodeFunctionData({ abi: erc20Abi, data: a.data }).args).toEqual([
    p.address,
    deposit,
  ]);
  const draw = trialCall({ ...v, zecApproval: v.zec }, "draw");
  expect(decodeFunctionData({ abi: trialAbi, data: draw.data }).args).toEqual([
    v.zec,
    v.expiry,
    1120n,
  ]);
  for (const bad of [
    { usdt: 0n },
    { expiry: 1120n },
    { zec: minimum - 1n },
    { zecApproval: v.zec + 1n },
    { state: 2 },
  ])
    expect(() => trialCall({ ...v, ...bad }, "draw")).toThrow();
});
it("requires full repayment and enforces grace period boundary", () => {
  const active = { ...v, state: 2 };
  expect(() => trialCall(active, "repay")).toThrow();
  const repay = trialCall({ ...active, usdt: due }, "repay");
  expect(decodeFunctionData({ abi: erc20Abi, data: repay.data }).args).toEqual([
    p.address,
    due,
  ]);
  const end = { ...active, account: p.lender, now: v.expiry + 172800n };
  expect(() => trialCall(end, "claim")).toThrow();
  expect(trialCall({ ...end, now: end.now + 1n }, "claim").to).toBe(p.address);
});
it("rejects stale or changed confirmation terms", () => {
  const a: Plan = {
    ...trialCall(v, "draw"),
    action: "draw",
    v,
    price: 600,
    cost: 1n,
    gas: 1n,
    gasPrice: 1n,
    expires: Date.now() + 20000,
    source: "transparent",
  };
  checkPlan(a, a);
  for (const bad of [
    { v: { ...v, expiry: 7000n } },
    { gasPrice: 2n },
    { price: 590 },
    { data: "0x00" as const },
    { to: p.lender },
  ])
    expect(() => checkPlan(a, { ...a, ...bad })).toThrow();
  expect(() => checkPlan({ ...a, expires: 0 }, a)).toThrow();
});
it("bounds native payout fees and uses the transparent Zcash recipient", () => {
  const to = zAddress(toHex(913, { size: 20 }), "return");
  const out = trialCall(v, "exit", { to, gas: 22000n });
  expect(decodeFunctionData({ abi: omniAbi, data: out.data }).args).toEqual([
    wrapped,
    v.zec,
    0n,
    0n,
    "zcash:" + to,
    '{"MaxGasFee":"22000"}',
  ]);
  expect(() => trialCall(v, "exit", { to, gas: 40001n })).toThrow();
  expect(() => trialCall(v, "exit", { to: "invalid", gas: 10n })).toThrow();
});
it("rejects other amounts and untrusted Omni request fields before network use", async () => {
  const body = {
    action: "quote",
    direction: "in",
    refund: zAddress(toHex(99, { size: 20 }), "return"),
    account: p.borrower,
    amount: "300000",
  };
  for (const bad of [
    { amount: "300001" },
    { recipient: p.lender },
    { refund: "invalid" },
    { direction: "unknown" },
  ])
    await expect(omniRequest({ ...body, ...bad })).rejects.toThrow();
});

import { allowTrial } from "../../src/domain/trial-origin";
it("allows the exact live loan origin and local development only", () => {
  for (const url of [
    "https://zecnb.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3247",
  ])
    expect(allowTrial(url)).toBe(true);
  for (const url of [
    "http://zecnb.vercel.app",
    "https://zecnb.vercel.app:4000",
    "https://zecnb.vercel.app.invalid",
    "https://zecnb-preview.vercel.app",
    "https://zecnb-rishau.vercel.app",
    "null",
  ])
    expect(allowTrial(url)).toBe(false);
});
