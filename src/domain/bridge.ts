import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  bytesToHex,
  hexToBytes,
  type Hex,
  type Address,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  zeroAddress,
  isAddress,
} from "viem";
import { ensure } from "./amount";
import { bridgeAbi } from "./bridge-code";
import { trialAbi } from "./trial-code";
export { bridgeRpc } from "./bridge-rpc";
export const lot = 300000n,
  paid = 280000n,
  cash = 500000000000000000n,
  repayment = 500750000000000000n;
const codec = createBase58check(sha256);
export function testZ(hash: Hex, vault = false) {
  ensure(/^0x[0-9a-f]{40}$/i.test(hash) && BigInt(hash) > 0n);
  return codec.encode(
    Uint8Array.of(
      ...(vault ? [0x1c, 0xba] : [0x1d, 0x25]),
      ...hexToBytes(hash),
    ),
  );
}
export function testHash(address: string, vault = false) {
  const hash = bytesToHex(codec.decode(address).slice(2));
  ensure(
    testZ(hash, vault) === address,
    "Use a Zcash testnet transparent address.",
  );
  return hash;
}
export type Config = { address: Address; vault: Hex; operators: Address[] };
export function config(input: string): Config {
  const [address, hash, ...ops] = input.split(",");
  ensure(
    [address, hash, ...ops].every(
      (a) => isAddress(a) && getAddress(a) !== zeroAddress,
    ) &&
      ops.length === 3 &&
      new Set(ops.map((a) => getAddress(a))).size === 3,
  );
  return {
    address: getAddress(address),
    vault: hash as Hex,
    operators: ops.map((a) => getAddress(a)),
  };
}
export type BridgeState = {
  bridge: Address;
  loan: Address;
  dollar: Address;
  lender: Address;
  borrower: Address;
  vault: Hex;
  phase: number;
  paused: boolean;
  destination: Hex;
  depositId: Hex;
  outputIndex: number;
  payoutId: Hex;
  state: number;
  expiry: bigint;
  pledged: bigint;
  now: bigint;
  block: bigint;
  reserves: readonly [bigint, bigint, bigint];
  lenderCash: bigint;
  borrowerCash: bigint;
  escrow: bigint;
  locked: bigint;
  owner: Address;
  receipt: bigint;
  approved: bigint;
  stable: bigint;
};
export type Step =
  | "supply"
  | "cancel"
  | "deposit"
  | "draw"
  | "repay"
  | "redeem"
  | "claim"
  | "revoke"
  | "unlock";
export function steps(s: BridgeState): Step[] {
  const a: Step[] = [],
    l = s.owner === s.lender;
  if (s.stable > 0n) a.push("revoke");
  if (s.approved > 0n) a.push("unlock");
  if (l) {
    if (s.state === 0 && s.phase === 0 && !s.paused) a.unshift("supply");
    if (s.state === 1) a.unshift("cancel");
    if (s.state === 2 && s.now > s.expiry + 172800n) a.unshift("claim");
  } else {
    if (s.state === 1 && !s.paused) {
      if (s.phase === 0 && s.expiry > s.now + 3600n) a.unshift("deposit");
      if (s.phase === 1 && s.receipt === lot && s.expiry > s.now + 120n)
        a.unshift("draw");
    }
    if (s.state === 2) a.unshift("repay");
  }
  if (s.receipt === lot && s.phase === 1) a.push("redeem");
  return a;
}
export type Plan = { label: string; to: string; data?: Hex };
export function plan(s: BridgeState, k: Step, refund?: string): Plan {
  ensure(steps(s).includes(k), "Terms changed. Refresh and review.");
  const approval = (to: Address, value: bigint, label: string) => ({
    to,
    label,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [s.loan, value],
    }),
  });
  const loan = (
    functionName: "fund" | "repay" | "cancel" | "claimDefault",
    label: string,
  ) => ({
    label,
    to: s.loan,
    data: encodeFunctionData({ abi: trialAbi, functionName }),
  });
  switch (k) {
    case "deposit":
      return { to: testZ(s.vault, true), label: "Deposit 0.003 test ZEC" };
    case "supply":
    case "repay": {
      const due = k === "supply" ? cash : repayment;
      ensure(
        (k === "supply" ? s.lenderCash : s.borrowerCash) >= due,
        "Insufficient test USDT.",
      );
      ensure(
        s.stable === 0n || s.stable === due,
        "Revoke the prior allowance.",
      );
      if (!s.stable)
        return approval(
          s.dollar,
          due,
          k === "supply" ? "Approve 0.50 tUSDT" : "Approve 0.50075 tUSDT",
        );
      return k === "supply"
        ? loan("fund", "Supply 0.50 tUSDT")
        : loan("repay", "Repay and unlock");
    }
    case "draw":
      ensure(
        s.approved === 0n || s.approved === lot,
        "Revoke the prior allowance.",
      );
      ensure(
        s.borrowerCash >= repayment - cash,
        "Reserve 0.00075 tUSDT for interest.",
      );
      if (!s.approved) return approval(s.bridge, lot, "Approve 0.003 zZEC");
      return {
        to: s.loan,
        label: "Borrow 0.50 tUSDT",
        data: encodeFunctionData({
          abi: trialAbi,
          functionName: "draw",
          args: [lot, s.expiry, s.now + 120n],
        }),
      };
    case "redeem":
      return {
        to: s.bridge,
        label: "Burn 0.003 zZEC",
        data: encodeFunctionData({
          abi: bridgeAbi,
          functionName: "redeem",
          args: [testHash(refund!)],
        }),
      };
    case "cancel":
      return loan("cancel", "Recover undrawn tUSDT");
    case "claim":
      return loan("claimDefault", "Claim overdue collateral");
    case "revoke":
      return approval(s.dollar, 0n, "Revoke tUSDT");
    case "unlock":
      return approval(s.bridge, 0n, "Revoke zZEC");
  }
}
