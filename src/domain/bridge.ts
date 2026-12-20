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
import { hashOf, vaultScript, zAddress } from "./vault";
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
export type Config = {
  address: Address;
  vault: Hex;
  operators: Address[];
  mainnet?: { lender: Address; borrower: Address; pubs: string[] };
};
// Public manifest only. Reconstruct the 2-of-3 address instead of trusting a supplied script hash.
export function mainnetConfig(input: string): Config {
  const [address, lender, borrower, ...keys] = input.trim().split(",");
  ensure(
    keys.length === 6,
    "Expected three operator addresses and three fresh Zcash public keys.",
  );
  const pubs = keys.slice(3),
    vault = vaultScript(pubs);
  const cfg = config([address, vault.hash, ...keys.slice(0, 3)].join(","));
  const parties = [getAddress(lender), getAddress(borrower)];
  ensure(
    new Set([cfg.address, ...cfg.operators, ...parties, zeroAddress]).size ===
      7,
    "Invalid or overlapping roles.",
  );
  return {
    ...cfg,
    mainnet: { lender: parties[0], borrower: parties[1], pubs },
  };
}
export const usdtHash =
  "0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59";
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
  mainnet?: boolean;
  ready?: boolean;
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
  const open = !s.mainnet || s.ready === true;
  if (l) {
    if (
      s.state === 0 &&
      s.phase === 0 &&
      !s.paused &&
      open &&
      (!s.mainnet || !s.expiry)
    )
      a.unshift("supply");
    if (s.state === 1 && (!s.mainnet || s.now > s.expiry || s.phase >= 2))
      a.unshift("cancel");
    if (s.state === 2 && s.now > s.expiry + 172800n) a.unshift("claim");
  } else {
    if (s.state === 1 && !s.paused && open) {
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
  const item = buildPlan(s, k, refund);
  if (s.mainnet) item.label = item.label.replace("tUSDT", "USDT");
  return item;
}
function buildPlan(s: BridgeState, k: Step, refund?: string): Plan {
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
      return s.mainnet
        ? { to: zAddress(s.vault, "vault"), label: "Deposit 0.003 ZEC" }
        : { to: testZ(s.vault, true), label: "Deposit 0.003 test ZEC" };
    case "supply":
    case "repay": {
      const due = k === "supply" ? cash : repayment;
      ensure(
        (k === "supply" ? s.lenderCash : s.borrowerCash) >= due,
        "Insufficient USDT.",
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
        "Reserve 0.00075 USDT for interest.",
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
          args: [s.mainnet ? hashOf(refund!, "return") : testHash(refund!)],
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
