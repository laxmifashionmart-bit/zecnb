import {
  concatHex,
  encodeDeployData,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  getContractAddress,
  keccak256,
  parseAbi,
  stringToHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { ensure } from "./amount";
import { USDT } from "./registry";
import { init, trialAbi } from "./trial-code";
import { hashOf } from "./vault";
export const omni = "0x073C8a225c8Cf9d3f9157F5C1a1DbE02407f5720",
  wrapped = "0x44b1BB720082209bDbBBED58eF2d9988984b0BFc",
  factory =
    "0x4e59b44847b379578588920ca78fbf26c0B4956C".toLowerCase() as Address;
export const principal = 500000000000000000n,
  due = 500750000000000000n,
  deposit = 300000n,
  minimum = 250000n;
export const omniAbi = parseAbi([
  "function nearToEthToken(string) view returns(address)",
  "function ethToNearToken(address) view returns(string)",
  "function isBridgeToken(address) view returns(bool)",
  "function paused(uint256) view returns(bool)",
  "function owner() view returns(address)",
  "function initTransfer(address,uint128,uint128,uint128,string,string) payable",
]);
export function pair(l: string, b: string) {
  const lender = getAddress(l),
    borrower = getAddress(b);
  ensure(
    lender !== borrower && lender !== zeroAddress && borrower !== zeroAddress,
    "Use two distinct Noir accounts.",
  );
  const salt = keccak256(stringToHex("ZECNB fixed loan v1 · BSC 56"));
  const bytecode = encodeDeployData({
    abi: trialAbi,
    bytecode: init,
    args: [lender, borrower],
  });
  const address = getContractAddress({
    opcode: "CREATE2",
    from: factory,
    salt,
    bytecode,
  });
  return { lender, borrower, address, creation: concatHex([salt, bytecode]) };
}
export type Pair = ReturnType<typeof pair>;
export type Position = {
  party: Pair;
  account: Address;
  state: number;
  expiry: bigint;
  pledged: bigint;
  usdt: bigint;
  zec: bigint;
  stableApproval: bigint;
  zecApproval: bigint;
  bnb: bigint;
  now: bigint;
  borrowerZec: bigint;
};
export const labels = {
  deploy: "Deploy loan",
  fund: "Supply USDT",
  cancel: "Recover unborrowed USDT",
  bridge: "Bridge native ZEC",
  draw: "Borrow USDT",
  repay: "Repay and unlock",
  claim: "Claim defaulted collateral",
  exit: "Return to Zcash",
  revokeZ: "Revoke ZEC allowance",
  revokeU: "Revoke USDT allowance",
};
export type Action = keyof typeof labels;
export type Call = { to: Address; data: Hex; label: string };
export function trialCall(
  v: Position,
  action: Action,
  exit?: { to: string; gas: bigint },
): Call {
  const p = v.party,
    l = v.account === p.lender,
    b = v.account === p.borrower;
  ensure(l || b, "Wallet outside this loan.");
  const approve = (token: Address, n: bigint, label: string) => ({
    to: token,
    label,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [p.address, n],
    }),
  });
  const loan = (
    fn: "fund" | "cancel" | "claimDefault" | "repay",
    label: string,
  ) => ({
    to: p.address,
    label,
    data: encodeFunctionData({ abi: trialAbi, functionName: fn }),
  });
  if (action === "revokeZ" && v.zecApproval)
    return approve(wrapped, 0n, "Revoke ZEC allowance");
  if (action === "revokeU" && v.stableApproval)
    return approve(USDT, 0n, "Revoke USDT allowance");
  if (action === "deploy" && l && v.state === -1)
    return { to: factory, data: p.creation, label: "Deploy fixed loan on BSC" };
  if (action === "fund" && l && v.state === 0) {
    ensure(v.usdt >= principal, "Lender needs 0.50 BSC USDT.");
    ensure(
      !v.stableApproval || v.stableApproval === principal,
      "Revoke previous allowance first.",
    );
    return v.stableApproval
      ? loan("fund", "Supply 0.50 USDT for up to 24 hours")
      : approve(USDT, principal, "Approve exactly 0.50 USDT");
  }
  if (action === "cancel" && l && v.state === 1)
    return loan("cancel", "Cancel offer and recover 0.50 USDT");
  if (action === "draw" && b && v.state === 1) {
    ensure(
      v.expiry > v.now + 120n,
      "Offer expired or closing. Ask lender to cancel and fund again.",
    );
    ensure(
      v.usdt >= due - principal,
      "Keep 0.00075 USDT for interest before drawing.",
    );
    ensure(v.zec >= minimum, "Wait for at least 0.0025 Omni ZEC.");
    const amount = v.zec > deposit ? deposit : v.zec;
    ensure(
      !v.zecApproval || v.zecApproval === amount,
      "Revoke previous allowance first.",
    );
    return v.zecApproval
      ? {
          to: p.address,
          label: "Lock collateral and draw 0.50 USDT",
          data: encodeFunctionData({
            abi: trialAbi,
            functionName: "draw",
            args: [amount, v.expiry, v.now + 120n],
          }),
        }
      : approve(wrapped, amount, "Approve exact wrapped collateral");
  }
  if (action === "repay" && b && v.state === 2) {
    ensure(v.usdt >= due, "Repayment requires 0.50075 USDT.");
    ensure(
      !v.stableApproval || v.stableApproval === due,
      "Revoke previous allowance first.",
    );
    return v.stableApproval
      ? loan("repay", "Repay 0.50075 USDT and release collateral")
      : approve(USDT, due, "Approve exactly 0.50075 USDT");
  }
  if (action === "claim" && l && v.state === 2 && v.now > v.expiry + 172800n)
    return loan("claimDefault", "Claim all pledged ZEC after grace period");
  if (action === "exit" && exit && v.zec >= 100000n) {
    hashOf(exit.to, "return");
    ensure(exit.gas > 0n && exit.gas <= 40000n);
    return {
      to: omni,
      label: "Burn wrapped ZEC and request native payout",
      data: encodeFunctionData({
        abi: omniAbi,
        functionName: "initTransfer",
        args: [
          wrapped,
          v.zec > deposit ? deposit : v.zec,
          0n,
          0n,
          "zcash:" + exit.to,
          JSON.stringify({ MaxGasFee: String(exit.gas) }),
        ],
      }),
    };
  }
  throw Error("Operation unavailable for this account or loan state.");
}
