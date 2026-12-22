import {
  isAddressEqual,
  isHash,
  parseEventLogs,
  type Address,
  type Hash,
} from "viem";
import { contract } from "../../domain/market";
import { proof, validateProof, type Proof } from "../../domain/proof";
import { ensure } from "../../domain/amount";
import { terms } from "../../domain/custody";
import { custodyAbi } from "../../domain/custody-shielded-code";
import { type TrialReader } from "../../adapters/trial-read";
import { type View } from "../../adapters/custody-wallet";

export type Vault = { pool: Address; shielded: boolean };
export type Position = Extract<View, { live: true }>;

export function parseTrade(text: string, owner: Address) {
  ensure(text.length <= 65536);
  const p = proof.parse(JSON.parse(text));
  validateProof(p);
  ensure(p.recipient === owner);
  return p;
}

export function localPortfolio(storage: Storage, owner: Address) {
  const pools: Vault[] = [],
    trades: Proof[] = [];
  for (const shielded of [true, false]) {
    const value = storage.getItem(
      (shielded ? "zecnb:custody:v2:pool:" : "zecnb:custody:pool:") + owner,
    );
    if (value)
      try {
        pools.push({ pool: contract(value), shielded });
      } catch {}
  }
  const prefix = "zecnb:receipt:2:56:";
  for (const key of Object.keys(storage)
    .filter((k) => k.startsWith(prefix))
    .slice(0, 128)) {
    try {
      const trade = parseTrade(storage.getItem(key) ?? "", owner);
      if (key === prefix + trade.purchase.toLowerCase()) trades.push(trade);
    } catch {}
  }
  return { pools, trades };
}

export type Activity = {
  name: string;
  status: string;
  hash?: Hash;
  flow?: "Supply" | "Withdraw";
};
const actionNames = new Map([
  ["create", "Deploy vault"],
  ["invite", "Invite wallet"],
  ["remove", "Remove wallet"],
  ["supply", "Supply USDT"],
  ["redeem", "Withdraw USDT"],
  ["reserve", "Reserve a loan"],
  ["report", "Report deposit"],
  ["release", "Pay borrower"],
  ["repay", "Repay loan"],
  ["beginReturn", "Authorize return"],
  ["close", "Confirm payout"],
  ["acknowledge", "Confirm receipt"],
  ["collect", "Collect spread"],
  ["revoke", "Revoke allowance"],
  ["pause", "Pause loans"],
  ["resume", "Resume loans"],
  ["correct", "Correct deposit"],
  ["cancel", "Cancel reservation"],
]);

// Never copy private Zcash IDs, addresses, commitment data or arbitrary labels into activity.
export function journalRows(text: string | null): Activity[] {
  if (!text || text.length > 1_000_000) return [];
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data) || data.length > 512) return [];
    const list: Activity[] = [];
    for (const e of data) {
      if (!e || typeof e !== "object") continue;
      if (e.action === "deposit" || e.action === "return") {
        list.push({
          name: e.action === "deposit" ? "ZEC deposit" : "ZEC return",
          status: e.status === "submitted" ? "Submitted" : "Check NoirWallet",
        });
        continue;
      }
      const title = actionNames.get(e.action);
      if (!title) continue;
      const approval =
        typeof e.data === "string" &&
        /^0x095ea7b3/i.test(e.data) &&
        e.action !== "revoke";
      const hash =
        typeof e.id === "string" && isHash(e.id)
          ? (e.id.toLowerCase() as Hash)
          : undefined;
      const status =
        e.status === "success" && hash
          ? "Settled"
          : e.status === "reverted"
            ? "Reverted"
            : "Check status";
      const flow =
        approval || status !== "Settled"
          ? undefined
          : e.action === "supply"
            ? "Supply"
            : e.action === "redeem"
              ? "Withdraw"
              : undefined;
      list.push({
        name: approval ? "Approve USDT" : title,
        status,
        hash,
        flow,
      });
    }
    return list;
  } catch {
    return [];
  }
}

export function loanAmounts(
  v: Pick<Position, "stage" | "principal" | "amount">,
) {
  const debt = v.stage === 3 ? terms(v.principal).due : 0n;
  const held = [2, 3, 4, 5].includes(v.stage);
  return { debt, held, collateral: held ? v.amount : 0 };
}

export type Flow = {
  amount: bigint;
  shares: bigint;
  kind: "Supply" | "Withdraw";
};
// Net return = current value + withdrawn - supplied. Missing records must never
// make an unmatched claim appear as a windfall.
export function yieldFromFlows(flows: Flow[], units: bigint, claim: bigint) {
  let balance = 0n,
    supplied = 0n,
    withdrawn = 0n;
  for (const f of flows) {
    if (f.kind === "Supply") {
      balance += f.shares;
      supplied += f.amount;
    } else {
      balance -= f.shares;
      withdrawn += f.amount;
    }
    if (balance < 0n || f.shares <= 0n || f.amount <= 0n) return null;
  }
  if (balance !== units || supplied === 0n || claim + withdrawn < supplied)
    return null;
  return { supplied, withdrawn, earned: claim + withdrawn - supplied };
}

export async function lenderHistory(
  c: TrialReader,
  v: Position,
  rows: Activity[],
) {
  const flows = rows.filter((x) => x.flow);
  if (
    !flows.length ||
    flows.length > 24 ||
    new Set(flows.map((x) => x.hash?.toLowerCase())).size !== flows.length
  )
    return null;
  const checked = await Promise.all(
    flows.map(async (row) => {
      const hash = row.hash!;
      const r = await c.getTransactionReceipt({ hash });
      ensure(
        r.status === "success" &&
          r.transactionHash === hash &&
          isAddressEqual(r.from, v.owner) &&
          r.to &&
          isAddressEqual(r.to, v.pool) &&
          r.blockNumber <= v.block,
      );
      const canonical = await c.getBlock({ blockNumber: r.blockNumber });
      ensure(
        canonical.hash === r.blockHash && canonical.transactions.includes(hash),
      );
      const events = parseEventLogs({
        abi: custodyAbi,
        eventName: ["Supply", "Withdraw"],
        logs: r.logs.filter(
          (l) =>
            !l.removed &&
            l.blockHash === r.blockHash &&
            l.transactionHash === hash &&
            isAddressEqual(l.address, v.pool),
        ),
      });
      const e = events[0];
      ensure(
        events.length === 1 &&
          e.eventName === row.flow &&
          isAddressEqual(e.args.user, v.owner),
      );
      return {
        kind: e.eventName,
        amount: e.args.amount,
        shares: e.eventName === "Supply" ? e.args.issued : e.args.burned,
      };
    }),
  );
  return yieldFromFlows(checked, v.units, v.claim);
}
