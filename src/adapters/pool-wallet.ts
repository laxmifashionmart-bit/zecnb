import { custodyFeeV1, custodyFeeV2 } from "../domain/zcash";
import {
  createPublicClient,
  custom,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  getAddress,
  isHash,
  keccak256,
  toHex,
  type Address,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { bsc } from "viem/chains";
import { z } from "zod";
import { poolAbi as abi } from "../domain/pool-abi";
import { USDT } from "../domain/registry";
import { ensure, parse } from "../domain/amount";
import { zAddress, hashOf } from "../domain/vault";
import type { PoolInfo } from "./pool-market";
import type { Provider } from "./wallet";
type Pool = NonNullable<PoolInfo["pool"]>;
export type Session = { p: Provider; owner: Address; zc?: Provider };
export type Operation =
  | "Supply"
  | "Redeem"
  | "Borrow"
  | "Repay"
  | "Pay off"
  | "Request vault"
  | "Post ZEC"
  | "Return ZEC"
  | "Revoke";
export type Source = "shielded" | "transparent";
function noir() {
  const n = (
    window as Window & {
      noirwallet?: {
        isNoirWallet?: boolean;
        ethereum?: Provider;
        zcash?: Provider;
        version?: string;
      };
    }
  ).noirwallet;
  ensure(
    n?.isNoirWallet && n.ethereum?.request,
    "Open NoirWallet and enable its EVM provider.",
  );
  return n;
}
export async function bound(p: Provider, owner?: Address) {
  ensure(noir().ethereum === p, "Noir provider changed. Reconnect.");
  const a = await p.request({
    method: owner ? "eth_accounts" : "eth_requestAccounts",
  });
  ensure(
    Array.isArray(a) && a.length && (!owner || getAddress(a[0]) === owner),
    "Noir account changed. Reconnect.",
  );
  ensure(
    (await p.request({ method: "eth_chainId" })) === "0x38",
    "Select BNB Smart Chain (56) in Noir and reconnect.",
  );
  return getAddress(a[0]);
}
export async function connectPool(): Promise<Session> {
  const n = noir(),
    p = n.ethereum!;
  return { p, owner: await bound(p), zc: n.zcash };
}
export function client(s: Session) {
  return createPublicClient({
    chain: bsc,
    cacheTime: 0,
    transport: custom(s.p as EIP1193Provider, { retryCount: 0 }),
  });
}
export async function snapshot(s: Session, pool: Pool) {
  await bound(s.p, s.owner);
  const c = client(s),
    block = await c.getBlock();
  ensure(
    Math.abs(Date.now() - Number(block.timestamp) * 1000) < 60000,
    "Stale BSC block. Refresh Noir.",
  );
  const b = { address: pool.address, blockNumber: block.number };
  const [code, v, bnb] = await Promise.all([
    c.getCode(b),
    c.readContract({ ...b, abi, functionName: "snapshot", args: [s.owner] }),
    c.getBalance({ ...b, address: s.owner }),
  ]);
  ensure(
    code && keccak256(code) === pool.hash && v.token === USDT,
    "Pool code or asset mismatch.",
  );
  const exit = v.last
    ? await c.readContract({ ...b, abi, functionName: "exits", args: [v.last] })
    : null;
  await bound(s.p, s.owner);
  return { ...v, exit, bnb, block: block.number };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
export async function zaccount(s: Session, connect = false) {
  ensure(s.zc && s.zc === noir().zcash, "Noir Zcash access required.");
  const a = z.object({ transparent: z.string() }).parse(
    await s.zc.request({
      method: connect ? "zcash_requestAccounts" : "zcash_getAccounts",
    }),
  );
  hashOf(a.transparent, "return");
  return a.transparent;
}
export async function fee(
  s: Session,
  to: string,
  source: Source,
  zat: bigint,
  memo?: string,
  v2 = false,
) {
  const provider = noir();
  ensure(s.zc && provider.zcash === s.zc, "Noir Zcash provider changed.");
  const ver = provider.version?.split(".").map(Number);
  ensure(
    ver?.length === 3 &&
      ver.every((x) => Number.isInteger(x) && x >= 0) &&
      (ver[0] > 1 || (ver[0] === 1 && (ver[1] > 0 || ver[2] >= 27))),
    "Update Noir for explicit source selection.",
  );
  const b = (await s.zc!.request({
    method: "zcash_getBalance",
    params: [],
  })) as Record<Source, string> & { accounts?: { synced?: boolean }[] };
  if (source === "shielded" || memo) {
    ensure(
      !b.accounts || (Array.isArray(b.accounts) && b.accounts.length <= 1),
      "Choose a single Zcash account in Noir for this payment.",
    );
  }
  ensure(
    b.accounts?.[0]?.synced !== false,
    "Noir is syncing. Wait for Zcash sync.",
  );
  const balance = parse(b[source] ?? "0", 8, true);
  ensure(
    balance > zat,
    source === "shielded"
      ? "Insufficient shielded ZEC for the collateral and fee."
      : "Insufficient transparent ZEC for the payment and fee.",
  );
  const f = z.object({ maxAmount: z.string(), fee: z.string() }).parse(
    await s.zc!.request({
      method: "zcash_getMaxTransfer",
      params: [
        {
          to,
          feeTier: "standard",
          fundingSource: source,
          ...(memo ? { memo } : {}),
        },
      ],
    }),
  );
  const cost = parse(f.fee, 8);
  ensure(
    parse(f.maxAmount, 8, true) >= zat &&
      balance >= cost + zat &&
      cost <= BigInt(v2 ? custodyFeeV2 : custodyFeeV1) &&
      cost + zat <= 5000000n,
    "Check ZEC balance and fee. Pilot ceiling is 0.05 ZEC including fees.",
  );
  return cost;
}
export function intent(
  v: Snapshot,
  pool: Pool,
  action: Operation,
  amount: string,
  returnAddress?: string,
) {
  const a = () => parse(amount),
    args = { address: pool.address };
  const approval = (limit: bigint) => ({
    address: USDT,
    label: limit
      ? "Approve " + formatUnits(limit, 18) + " USDT"
      : "Revoke USDT approval",
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [pool.address, limit],
    }),
  });
  if (action === "Revoke") return approval(0n);
  if (action === "Request vault")
    return {
      ...args,
      label: action,
      data: encodeFunctionData({ abi, functionName: "requestVault" }),
    };
  if (action === "Return ZEC")
    return {
      ...args,
      label: "Request " + amount + " ZEC to " + returnAddress,
      data: encodeFunctionData({
        abi,
        functionName: "requestExit",
        args: [hashOf(returnAddress!, "return"), parse(amount, 8)],
      }),
    };
  if (action === "Borrow") {
    ensure(
      v.quote > 0n &&
        a() <= v.liquid &&
        a() <= v.collateralZat * v.quote * 40n &&
        !v.owed,
      "Check liquidity, collateral, existing debt and price.",
    );
    return {
      ...args,
      label: "Borrow " + amount + " USDT at 8% APR",
      data: encodeFunctionData({
        abi,
        functionName: "borrow",
        args: [
          a(),
          (v.quote * 995n) / 1000n,
          BigInt(Math.floor(Date.now() / 1000) + 120),
        ],
      }),
    };
  }
  if (action === "Redeem") {
    const units = a();
    ensure(units <= v.owned && v.owned > 0n, "Insufficient pool shares.");
    const out = (units * v.nav) / v.supplyUnits;
    ensure(
      out > 0n && out <= v.liquid,
      "Insufficient available USDT. Reduce shares or wait for repayments.",
    );
    return {
      ...args,
      label:
        "Redeem " +
        amount +
        " shares · minimum " +
        formatUnits(out, 18) +
        " USDT",
      data: encodeFunctionData({
        abi,
        functionName: "redeem",
        args: [units, out],
      }),
    };
  }
  ensure(action === "Supply" || action === "Repay" || action === "Pay off");
  const full = action === "Pay off";
  // A fixed, small allowance buffer covers up to ~15 minutes of accrual.
  const ceiling = v.owed + v.owed / 25000n + 2n;
  const value = full
    ? v.approved >= v.owed && v.approved <= ceiling
      ? v.approved
      : ceiling
    : a();
  if (action === "Supply")
    ensure(
      !v.halted && value >= 10n ** 15n && v.nav + value <= v.limit,
      "Supply exceeds the pool cap or falls below 0.001 USDT.",
    );
  else
    ensure(
      v.owed > 0n && (full || value <= v.owed),
      "Check your current debt.",
    );
  ensure(v.walletBalance >= (full ? v.owed : value), "Insufficient USDT.");
  if (v.approved !== value) return approval(v.approved ? 0n : value);
  if (action === "Supply") {
    const shares = v.supplyUnits ? (value * v.supplyUnits) / v.nav : value;
    return {
      ...args,
      label: "Supply " + amount + " USDT",
      data: encodeFunctionData({
        abi,
        functionName: "supply",
        args: [value, (shares * 9999n) / 10000n],
      }),
    };
  }
  return {
    ...args,
    label: "Repay up to " + formatUnits(value, 18) + " USDT",
    data: encodeFunctionData({ abi, functionName: "repay", args: [value] }),
  };
}
export async function review(
  s: Session,
  pool: Pool,
  action: Operation,
  amount: string,
  source: Source,
) {
  ensure(pool.enabled, "Execution disabled.");
  const v = await snapshot(s, pool);
  const from =
    action === "Post ZEC" || action === "Return ZEC"
      ? await zaccount(s, true)
      : undefined;
  const expires = Date.now() + 60000;
  if (action === "Post ZEC") {
    ensure(
      !v.halted && BigInt(v.scriptHash) > 0n && from,
      "Request a vault first.",
    );
    const to = zAddress(v.scriptHash, "vault"),
      zat = parse(amount, 8);
    ensure(zat >= 10000n, "Minimum 0.0001 ZEC.");
    const cost = await fee(s, to, source, zat);
    return {
      chain: "zec" as const,
      from,
      to,
      zat,
      source,
      cost,
      expires,
      prior: v.collateralZat,
      label: "Post " + amount + " ZEC from " + source,
    };
  }
  const tx = intent(v, pool, action, amount, from);
  const c = client(s),
    call = { account: s.owner, to: tx.address, data: tx.data, value: 0n };
  const [estimate, gasPrice] = await Promise.all([
    c.estimateGas(call),
    c.getGasPrice(),
  ]);
  const gas = (estimate * 125n) / 100n;
  ensure(
    gasPrice > 0n &&
      gas * gasPrice <= v.bnb &&
      gas * gasPrice <= 1000000000000000n,
    "Check BNB balance. Maximum gas cost is 0.001 BNB.",
  );
  return {
    ...tx,
    chain: "bsc" as const,
    gas,
    gasPrice,
    from,
    expires,
    approved: v.approved,
  };
}
export type Plan = Awaited<ReturnType<typeof review>>;
export async function send(
  s: Session,
  pool: Pool,
  plan: Plan,
  mark: () => void,
) {
  ensure(pool.enabled);
  const v = await snapshot(s, pool);
  if (plan.from)
    ensure((await zaccount(s)) === plan.from, "Zcash account changed.");
  if (plan.chain === "zec") {
    ensure(
      !v.halted &&
        zAddress(v.scriptHash, "vault") === plan.to &&
        v.collateralZat === plan.prior,
    );
    ensure(
      (await fee(s, plan.to, plan.source, plan.zat)) <= plan.cost,
      "Zcash fee changed.",
    );
    await bound(s.p, s.owner);
    ensure((await zaccount(s)) === plan.from && Date.now() < plan.expires);
    mark();
    const id = await s.zc!.request({
      method: "zcash_sendTransaction",
      params: [
        {
          to: plan.to,
          amount: formatUnits(plan.zat, 8),
          fundingSource: plan.source,
        },
      ],
    });
    ensure(typeof id === "string" && /^[0-9a-f]{64}$/i.test(id));
    return id;
  }
  ensure(v.approved === plan.approved, "Allowance changed. Review again.");
  const call = {
    account: s.owner,
    to: plan.address,
    data: plan.data,
    gas: plan.gas,
    gasPrice: plan.gasPrice,
    value: 0n,
  };
  const c = client(s);
  await c.call(call);
  await bound(s.p, s.owner);
  ensure(Date.now() < plan.expires, "Review expired.");
  mark();
  const id = await s.p.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: s.owner,
        to: plan.address,
        chainId: "0x38",
        value: "0x0",
        data: plan.data,
        gas: toHex(plan.gas),
        gasPrice: toHex(plan.gasPrice),
      },
    ],
  });
  ensure(typeof id === "string" && isHash(id));
  return id;
}
export async function verifyPoolCall(
  s: Session,
  hash: Hex,
  to: Address,
  data: Hex,
  c: Pick<
    ReturnType<typeof client>,
    "getTransaction" | "getTransactionReceipt" | "getBlock"
  > = client(s),
) {
  await bound(s.p, s.owner);
  const [tx, receipt, block] = await Promise.all([
    c.getTransaction({ hash }),
    c.getTransactionReceipt({ hash }),
    c.getBlock({ blockTag: "finalized" }),
  ]);
  ensure(
    getAddress(tx.from) === s.owner &&
      tx.to &&
      getAddress(tx.to) === getAddress(to) &&
      tx.value === 0n &&
      tx.input === data &&
      receipt.transactionHash === hash &&
      tx.blockHash === receipt.blockHash &&
      receipt.blockNumber <= block.number,
    "Wait for finality and verify the wallet transaction.",
  );
  ensure(
    (await c.getBlock({ blockNumber: receipt.blockNumber })).hash ===
      receipt.blockHash,
  );
  await bound(s.p, s.owner);
  return receipt.status;
}
export async function verifyPosted(
  s: Session,
  pool: Pool,
  id: Hex,
  amount: bigint,
) {
  await bound(s.p, s.owner);
  const c = client(s);
  const credit = await c.readContract({
    address: pool.address,
    abi,
    functionName: "posted",
    args: [s.owner, id],
    blockTag: "finalized",
  });
  ensure(
    credit >= amount,
    "No finalized credit yet. Check this Zcash ID with the vault operators. Do not resend.",
  );
}
