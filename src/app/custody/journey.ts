import type { Address } from "viem";
import type { View } from "@/adapters/custody-wallet";

type Live = Extract<View, { live: true }>;

export type Handoff = {
  role: "borrower" | "custodian";
  account: Address;
  pool: Address;
  borrower: Address;
};

// This is an explicit, same-tab convenience for people operating both accounts.
// Never persist a handoff or carry the open file or payment IDs between roles.
export function nextAccount(
  v: Pick<Live, "owner" | "pool" | "desk" | "who" | "stage">,
): Handoff | undefined {
  if (v.who === v.desk) return;
  const common = { pool: v.pool, borrower: v.who };
  if (v.owner === v.desk && [3, 8].includes(v.stage))
    return { ...common, role: "borrower", account: v.who };
  if (v.owner === v.who && [2, 4, 5].includes(v.stage))
    return { ...common, role: "custodian", account: v.desk };
}

export function shortAccount(address: Address) {
  return address.slice(0, 6) + "…" + address.slice(-4);
}

export function checkAccount(handoff: Handoff, selected: Address) {
  if (handoff.account !== selected)
    throw Error(
      "NoirWallet selected " +
        shortAccount(selected) +
        ". Reconnect and choose the " +
        handoff.role +
        " under Edit accounts.",
    );
}

export function loanSteps(stage: number, shielded: boolean, released: bigint) {
  if (stage === 7) return;
  // A cancelled reservation may also reach the return path. Its final
  // snapshot cannot distinguish a refund from a previously repaid loan.
  if (stage >= 5 || (stage === 4 && !released)) {
    const steps = ["Authorize", "Return", ...(shielded ? ["Confirm"] : [])];
    return {
      steps,
      active:
        stage === 6 ? steps.length : stage === 8 ? 2 : stage === 5 ? 1 : 0,
    };
  }
  const steps = ["Reserve", "Deposit", "Receive", "Repay", "Return"];
  return { steps, active: stage };
}

export function lenderSteps(
  v: Pick<Live, "allowance" | "units" | "withdraw">,
  redeemed: boolean,
) {
  return {
    steps: ["Approve", "Supply", "Shares", "Withdraw"],
    active: v.units ? (v.withdraw ? 3 : 2) : v.allowance ? 1 : redeemed ? 4 : 0,
  };
}
