import { custodyFeeV1, custodyFeeV2 } from "../domain/zcash";
import {
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  getAddress,
  isHash,
  keccak256,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import {
  custodyAbi as privateAbi,
  runtimeHash as privateRuntime,
} from "../domain/custody-shielded-code";
import {
  bindLoanFile,
  paymentTag,
  recipientTag,
  type LoanFile,
} from "../domain/private-loan";
import { shieldedAddress } from "../domain/shielded-address";
import { verifyShieldedDeposit, verifyShieldedReturn } from "./zcash-receipt";
import { custodyAbi as abi, runtimeHash } from "../domain/custody-code";
import {
  terms,
  available,
  collateral,
  ceiling,
  proofId,
  verifyNative,
  instance,
  factory,
  stableCode,
  factoryCode,
  type NativeReceipt,
} from "../domain/custody";
import { ensure, parse } from "../domain/amount";
import { USDT } from "../domain/registry";
import { hashOf, zAddress } from "../domain/vault";
import { allowTrial } from "../domain/trial-origin";
import { noirCapabilities } from "./wallet";
import { readTrial, type TrialReader } from "./trial-read";
import {
  bound,
  fee,
  zaccount,
  verifyPoolCall,
  type Session,
} from "./pool-wallet";

export type Action =
  | "create"
  | "invite"
  | "remove"
  | "pause"
  | "resume"
  | "supply"
  | "redeem"
  | "collect"
  | "reserve"
  | "deposit"
  | "report"
  | "correct"
  | "cancel"
  | "release"
  | "repay"
  | "beginReturn"
  | "return"
  | "close"
  | "acknowledge"
  | "revoke";
export const title: Record<Action, string> = {
  create: "Deploy custody pool",
  invite: "Invite wallet",
  remove: "Remove access",
  pause: "Pause new loans",
  resume: "Resume lending",
  supply: "Supply USDT",
  redeem: "Withdraw available USDT",
  collect: "Collect spread",
  reserve: "Reserve a loan",
  deposit: "Deposit ZEC",
  report: "Report ZEC deposit",
  correct: "Correct deposit ID",
  cancel: "Cancel undrawn loan",
  release: "Pay borrower",
  repay: "Repay and unlock",
  beginReturn: "Authorize ZEC return",
  return: "Return ZEC",
  close: "Confirm ZEC payout",
  acknowledge: "Acknowledge receipt",
  revoke: "Revoke USDT allowance",
};
export const fmt = (n: bigint) => formatUnits(n, 18);
export const zfmt = (n: bigint | number) => formatUnits(BigInt(n), 8);
export type Input = {
  action: Action;
  pool: Address;
  who: Address;
  value: string;
  lockedZat?: number;
  shielded?: boolean;
  file?: LoanFile;
  depositId?: string;
};
export function origin() {
  ensure(
    allowTrial(location.origin),
    "Wallet actions are restricted to the official site or localhost.",
  );
}
export async function readDesk(
  c: TrialReader,
  pool: Address,
  owner: Address,
  who: Address = owner,
  shielded = false,
) {
  const b = await c.getBlock({ blockTag: "finalized" }),
    blockNumber = b.number;
  ensure(
    (await c.getChainId()) === 56 &&
      Math.abs(Date.now() / 1000 - Number(b.timestamp)) < 100,
    "Stale or incorrect BSC chain.",
  );
  const opt = { address: pool, abi, blockNumber };
  const code = async (address: Address) => {
    const a = await c.getCode({ address, blockNumber });
    return a && a !== "0x" ? keccak256(a) : null;
  };
  const token = { address: USDT, abi: erc20Abi, blockNumber };
  const [contract, asset, bnb, balance, allowance] = await Promise.all([
    code(pool),
    code(USDT),
    c.getBalance({ address: owner, blockNumber }),
    c.readContract({ ...token, functionName: "balanceOf", args: [owner] }),
    c.readContract({
      ...token,
      functionName: "allowance",
      args: [owner, pool],
    }),
  ]);
  ensure(asset === stableCode, "Unexpected BSC USDT code.");
  const base = {
    owner,
    who,
    pool,
    shielded,
    balance,
    bnb,
    allowance,
    block: blockNumber,
    now: b.timestamp,
  };
  if (!contract) {
    ensure((await code(factory)) === factoryCode, "Factory code mismatch.");
    return { ...base, live: false as const };
  }
  ensure(
    contract === (shielded ? privateRuntime : runtimeHash),
    shielded
      ? "Expected a shielded V2 pool. Verify the pool address and version."
      : "Expected a transparent V1 pool. Open Shielded V2 for a new private loan.",
  );
  if (shielded)
    ensure(
      (await c.readContract({
        ...opt,
        abi: privateAbi,
        functionName: "version",
      })) === 2n,
      "Wrong custody version.",
    );
  const [
    desk,
    vault,
    cash,
    reserved,
    lent,
    fees,
    shares,
    units,
    member,
    paused,
    count,
    escrow,
    l,
  ] = await Promise.all([
    c.readContract({ ...opt, functionName: "custodian" }),
    c.readContract({ ...opt, functionName: "vault" }),
    c.readContract({ ...opt, functionName: "cash" }),
    c.readContract({ ...opt, functionName: "reserved" }),
    c.readContract({ ...opt, functionName: "lent" }),
    c.readContract({ ...opt, functionName: "fees" }),
    c.readContract({ ...opt, functionName: "shares" }),
    c.readContract({ ...opt, functionName: "units", args: [owner] }),
    c.readContract({ ...opt, functionName: "member", args: [owner] }),
    c.readContract({ ...opt, functionName: "paused" }),
    c.readContract({ ...opt, functionName: "count" }),
    c.readContract({ ...token, functionName: "balanceOf", args: [pool] }),
    c.readContract({ ...opt, functionName: "loans", args: [who] }),
  ]);
  ensure(
    instance(desk, vault, shielded).pool === pool &&
      reserved <= cash &&
      cash + fees <= escrow &&
      count <= 32n &&
      units <= shares,
    "Pool identity or accounting mismatch.",
  );
  const list =
    owner === desk
      ? await Promise.all(
          Array.from({ length: Number(count) }, (_, i) =>
            c.readContract({
              ...opt,
              functionName: "borrowers",
              args: [BigInt(i)],
            }),
          ),
        )
      : [];
  const [
    stage,
    recipient,
    started,
    until,
    amount,
    deposit,
    payout,
    released,
    principal,
  ] = l;
  const nav = cash + lent,
    claim = shares ? (units * nav) / shares : 0n;
  const liquid =
    nav && cash > reserved ? ((cash - reserved + 1n) * shares - 1n) / nav : 0n;
  const burn = units < liquid ? units : liquid;
  ensure(
    (await c.getBlock({ blockNumber })).hash === b.hash,
    "BSC finality changed. Refresh.",
  );
  return {
    ...base,
    live: true as const,
    principal,
    count,
    limit: available(cash, reserved, lent),
    desk,
    vault,
    cash,
    reserved,
    lent,
    fees,
    shares,
    units,
    member,
    paused,
    list,
    stage,
    recipient,
    started,
    until,
    amount,
    deposit,
    payout,
    released,
    claim,
    burn,
    withdraw: shares ? (burn * nav) / shares : 0n,
  };
}
export type View = Awaited<ReturnType<typeof readDesk>>;
export async function inspect(
  s: Session,
  pool: Address,
  who = s.owner,
  shielded = false,
) {
  origin();
  await bound(s.p, s.owner);
  const v = await readTrial("Pool lookup", (c) =>
    readDesk(c, pool, s.owner, who, shielded),
  );
  await bound(s.p, s.owner);
  return v;
}
async function reference() {
  const r = await fetch("/api/borrow", {
    cache: "no-store",
    signal: AbortSignal.timeout(14000),
  });
  const q = (await r.json()).reference;
  ensure(
    r.ok &&
      q &&
      new Set(q.venues).size >= 2 &&
      Number.isSafeInteger(q.price) &&
      Math.abs(Date.now() - q.time) < 90000 &&
      q.price > 0,
    "Need two fresh prices and at most 40% LTV. Existing exits remain available.",
  );
  return BigInt(q.price);
}
async function native(
  id: Hex,
  recipient: Hex,
  amount: number,
  since: bigint,
  returning = false,
  shielded = false,
  refundOnly = false,
) {
  const r = await fetch("/api/custody-proof", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  ensure(
    r.ok,
    "Zcash index unavailable or unmined. Wait and check the same ID. Do not resend.",
  );
  const proof: NativeReceipt = await r.json();
  if (shielded && returning)
    verifyShieldedReturn(proof, id, recipient, amount, since);
  else {
    verifyNative(proof, id, recipient, amount, since, returning, shielded);
    if (shielded && !refundOnly) verifyShieldedDeposit(proof);
  }
  return proof;
}
const returnMemo = "Collateral return";
async function maxReturn(s: Session, to: string, memo?: string) {
  const max = (await s.zc!.request({
    method: "zcash_getMaxTransfer",
    params: [
      {
        to,
        feeTier: "standard",
        fundingSource: "transparent",
        ...(memo ? { memo } : {}),
      },
    ],
  })) as { fee: string; maxAmount: string };
  const cost = parse(max.fee, 8);
  ensure(
    cost <= BigInt(memo ? custodyFeeV2 : custodyFeeV1),
    memo ? "Return fee above 0.0002 ZEC." : "Return fee above 0.0001 ZEC.",
  );
  return cost;
}
export async function noirRecipient(s: Session, connect = false) {
  await bound(s.p, s.owner);
  const transparent = await zaccount(s, connect);
  const account = (await s.zc!.request({ method: "zcash_getAccounts" })) as {
    transparent?: string;
    shielded?: string;
  };
  ensure(
    account?.transparent === transparent,
    "Noir account changed. Reconnect.",
  );
  const to = shieldedAddress(account.shielded);
  await bound(s.p, s.owner);
  return to;
}

export type Review = {
  input: Input;
  owner: Address;
  label: string;
  to: string;
  data?: Hex;
  gas?: bigint;
  price?: bigint;
  walletFees?: boolean;
  fromZ?: string;
  amount?: bigint;
  cost: bigint;
  expires: number;
  summary: string;
  reference?: number;
  source?: "shielded" | "transparent";
  memo?: string;
};
export async function prepare(
  s: Session,
  input: Input,
  again = false,
): Promise<Review> {
  const { action: a, who, pool, value } = input;
  const shielded = input.shielded === true;
  const v = await inspect(s, pool, who, shielded);
  let label = title[a],
    to: Address = pool,
    data: Hex,
    fromZ: string | undefined,
    summary = "",
    market: number | undefined;
  const common = { input, owner: s.owner, expires: Date.now() + 90000 };
  if (a === "create") {
    ensure(!v.live, "Pool already deployed. Load it instead.");
    fromZ = await zaccount(s, false);
    const p = instance(s.owner, hashOf(fromZ, "return"), shielded);
    ensure(p.pool === pool);
    data = p.data;
    to = getAddress(factory);
    summary =
      "Custodian " +
      s.owner +
      " · Zcash vault " +
      fromZ +
      " · New pool " +
      pool;
  } else {
    ensure(v.live, "Pool unavailable. Check finalized deployment.");
    const admin = s.owner === v.desk;
    const loan = () => {
      ensure(shielded && input.file, "Unlock the encrypted loan file first.");
      return bindLoanFile(input.file, v);
    };
    const destination = () =>
      shielded ? loan().recipient : zAddress(v.recipient, "return");
    const depositId = () => {
      if (!shielded) return v.deposit;
      const id = proofId(input.depositId || "");
      ensure(
        paymentTag(loan(), "deposit", id) === v.deposit,
        "Private deposit ID does not match this loan.",
      );
      return id;
    };
    const principal = a === "reserve" ? parse(value) : v.principal;
    const { due } = terms(principal);
    if (
      [
        "invite",
        "remove",
        "pause",
        "resume",
        "collect",
        "release",
        "beginReturn",
        "return",
        "close",
      ].includes(a)
    )
      ensure(admin, "Custodian only.");
    if (
      [
        "reserve",
        "deposit",
        "report",
        "correct",
        "repay",
        "acknowledge",
      ].includes(a)
    )
      ensure(s.owner === who);
    if (["reserve", "deposit", "release"].includes(a)) {
      ensure(!v.paused, "New borrowing paused.");
      const price = await reference();
      market = Number(price) / 1e8;
      if (a === "reserve") {
        ensure(
          principal <= v.limit,
          "Above the available vault balance. Refresh the vault.",
        );
        common.input = {
          ...input,
          lockedZat: collateral(principal, price, v.count, input.lockedZat),
        };
      } else
        ensure(
          price * BigInt(v.amount) * 40n >= principal,
          "ZEC collateral is below the 40% LTV requirement. Do not send more. Cancel and refund if necessary.",
        );
    }
    if (["reserve", "deposit"].includes(a))
      ensure(
        v.balance >= due - principal && v.bnb >= 30000000000000n,
        "Reserve the interest in USDT and at least 0.00003 BNB for gas.",
      );
    if (
      ["reserve", "deposit", "return", "beginReturn", "release"].includes(a)
    ) {
      fromZ = await zaccount(s, !again);
      if (shielded && !admin)
        ensure(
          (await noirRecipient(s)) === loan().recipient,
          "Select the Noir account bound to the shielded return.",
        );
      if (admin)
        ensure(
          hashOf(fromZ, "return") === v.vault,
          "Choose the custodian Zcash account.",
        );
    }
    switch (a) {
      case "invite":
      case "remove": {
        const addr = getAddress(value.trim());
        ensure(addr !== zeroAddress && addr !== v.desk);
        data = encodeFunctionData({
          abi,
          functionName: "invite",
          args: [addr, a === "invite"],
        });
        summary = addr;
        break;
      }
      case "pause":
      case "resume":
        data = encodeFunctionData({
          abi,
          functionName: "pause",
          args: [a === "pause"],
        });
        break;
      case "collect":
        data = encodeFunctionData({ abi, functionName: "collect" });
        summary = fmt(v.fees) + " USDT to " + v.desk;
        break;
      case "revoke":
        to = USDT;
        data = encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [pool, 0n],
        });
        summary = "Remove allowance for " + pool;
        break;
      case "supply":
      case "repay": {
        const n = a === "repay" ? due : parse(value);
        if (a === "supply")
          ensure(
            !v.paused &&
              v.member &&
              n >= 10n ** 16n &&
              n + v.cash <= ceiling &&
              v.lent + v.reserved === 0n,
            "Supply 0.01 USDT or more during an open funding round. Pool cap 2 USDT.",
          );
        else ensure(v.stage === 3, "No active loan.");
        ensure(
          v.balance >= n,
          "Insufficient available USDT. Funds held in other contracts are excluded.",
        );
        ensure(
          !v.allowance || v.allowance === n,
          "Revoke the existing allowance first.",
        );
        summary = fmt(n) + " USDT · pool " + pool;
        if (!v.allowance) {
          label = "Approve exactly " + fmt(n) + " USDT";
          to = USDT;
          data = encodeFunctionData({
            abi: erc20Abi,
            functionName: "approve",
            args: [pool, n],
          });
        } else
          data =
            a === "repay"
              ? encodeFunctionData({ abi, functionName: "repay" })
              : encodeFunctionData({
                  abi,
                  functionName: "supply",
                  args: [n, v.shares ? (n * v.shares) / v.cash : n],
                });
        break;
      }
      case "redeem":
        ensure(v.withdraw > 0n);
        data = encodeFunctionData({
          abi,
          functionName: "redeem",
          args: [v.burn, v.withdraw],
        });
        summary = "At least " + fmt(v.withdraw) + " USDT to " + s.owner;
        break;
      case "reserve": {
        const target = hashOf(fromZ!, "return");
        const tag = shielded ? recipientTag(loan()) : target;
        ensure(
          v.member &&
            v.stage === 0 &&
            target !== v.vault &&
            v.limit >= principal,
          "Verify membership, vault and available liquidity.",
        );
        data = encodeFunctionData({
          abi,
          functionName: "reserve",
          args: [tag, principal, common.input.lockedZat!],
        });
        if (shielded)
          await fee(
            s,
            zAddress(v.vault, "return"),
            "shielded",
            BigInt(common.input.lockedZat!),
            undefined,
            true,
          );
        summary =
          "Reserve " +
          fmt(principal) +
          " USDT for 24 hours · Deposit " +
          zfmt(common.input.lockedZat!) +
          " ZEC plus network fee after settlement · Repay " +
          fmt(due) +
          (shielded
            ? " USDT · Shielded source and return · Public vault and amount · " +
              loan().recipient
            : " USDT · ZEC return " + fromZ);
        break;
      }
      case "report":
      case "correct":
      case "acknowledge":
      case "close": {
        const id = proofId(value),
          ack = a === "acknowledge",
          exit = a === "close" || ack;
        const tag = shielded
          ? paymentTag(loan(), exit ? "return" : "deposit", id)
          : id;
        if (ack) {
          ensure(
            shielded && v.stage === 8 && tag === v.payout,
            "The return ID does not match the custodian’s commitment.",
          );
          ensure(
            (await noirRecipient(s, !again)) === loan().recipient,
            "Select the receiving Noir account.",
          );
        }
        ensure(
          exit
            ? ack || v.stage === 5
            : a === "report"
              ? [1, 7].includes(v.stage)
              : [2, 4].includes(v.stage) && !v.released,
          "Position changed.",
        );
        // A verified transfer that used public inputs can only be
        // recovered after cancellation. It cannot authorize a V2 loan.
        const refundOnly =
          shielded &&
          !exit &&
          (v.stage === 7 || (v.stage === 4 && !v.released));
        const proof = await native(
          id,
          exit && !shielded ? v.recipient : v.vault,
          v.amount,
          exit ? v.released : v.started,
          exit,
          shielded,
          refundOnly,
        );
        summary =
          proof.confirmations +
          " confirmations · " +
          id.slice(2) +
          " · " +
          zfmt(v.amount - (exit ? proof.fee : 0)) +
          " ZEC";
        if (refundOnly)
          summary +=
            " · Refund only. This report cannot release USDT or establish shielded funding.";
        else if (shielded)
          summary += exit
            ? " entered the shielded pool. Check the exact recipient and amount in NoirWallet. Only the commitment goes to BSC."
            : " from shielded funds · 0 transparent inputs. Only the commitment goes to BSC.";
        if (ack)
          data = encodeFunctionData({
            abi: privateAbi,
            functionName: "acknowledge",
            args: [tag],
          });
        else if (a === "close")
          data = encodeFunctionData({
            abi,
            functionName: "close",
            args: [who, tag],
          });
        else data = encodeFunctionData({ abi, functionName: a, args: [tag] });
        break;
      }
      case "cancel":
        ensure([1, 2].includes(v.stage));
        data = encodeFunctionData({ abi, functionName: "cancel", args: [who] });
        summary =
          "Release the reservation for " +
          who +
          ". Any ZEC already sent still requires a refund.";
        break;
      case "release":
      case "beginReturn": {
        ensure(
          a === "release"
            ? v.stage === 2 && v.until > v.now + 120n
            : v.stage === 4,
          "Loan changed or offer too near expiry.",
        );
        const id = depositId();
        if (!v.released)
          await native(
            id,
            v.vault,
            v.amount,
            v.started,
            false,
            shielded,
            a === "beginReturn",
          );
        if (shielded) {
          // Test the exact return address before disbursing the loan.
          const quote = await maxReturn(s, destination(), returnMemo);
          ensure(
            quote < BigInt(v.amount) &&
              (await fee(
                s,
                destination(),
                "transparent",
                BigInt(v.amount) - quote,
                returnMemo,
                true,
              )) === quote,
            "Check the vault balance and fee before authorizing the payout.",
          );
        }
        data = encodeFunctionData({
          abi,
          functionName: a,
          args: [who, v.deposit],
        });
        summary =
          (a === "release"
            ? "Pay " + fmt(principal) + " USDT to " + who
            : "Start one return to " + destination()) +
          " · ZEC deposit " +
          id.slice(2);
        break;
      }
      case "deposit":
      case "return": {
        const sending = a === "deposit";
        ensure(
          sending
            ? v.stage === 1 && v.member && v.until > v.now + 7200n
            : v.stage === 5,
          "Check position and remaining deposit window.",
        );
        ensure(
          sending && shielded
            ? hashOf(fromZ!, "return") !== v.vault
            : hashOf(fromZ!, "return") === (sending ? v.recipient : v.vault),
          "Zcash sender changed.",
        );
        const dest = sending ? zAddress(v.vault, "return") : destination();
        const source = sending && shielded ? "shielded" : "transparent";
        const memo = !sending && shielded ? returnMemo : undefined;
        if (!sending && shielded) depositId();
        const gross = BigInt(v.amount);
        let amount = gross,
          cost: bigint;
        if (sending)
          cost = await fee(s, dest, source, amount, undefined, shielded);
        else {
          cost = await maxReturn(s, dest, memo);
          amount = gross - cost;
          ensure(
            (await fee(s, dest, "transparent", amount, memo, shielded)) ===
              cost,
            "Network fee changed.",
          );
        }
        const latest = await readTrial("Final position", (c) =>
          c.readContract({
            address: pool,
            abi,
            functionName: "loans",
            args: [who],
            blockTag: "latest",
          }),
        );
        ensure(
          latest[0] === v.stage &&
            latest[1] === v.recipient &&
            latest[5] === v.deposit &&
            latest[4] === v.amount,
          "Loan changed. Stop.",
        );
        return {
          ...common,
          label,
          to: dest,
          amount,
          fromZ,
          cost,
          reference: market,
          source,
          memo,
          summary: shielded
            ? zfmt(amount) +
              (sending
                ? " ZEC from Noir’s shielded balance to the public vault."
                : " ZEC from the vault to the borrower’s shielded receiver. Confirm the private memo and exact fee in Noir.")
            : zfmt(amount) + " ZEC from " + fromZ + " · transparent payment",
        };
      }
    }
  }
  const req = { account: s.owner, to, data, value: 0n };
  const { gas, price } = await readTrial("BSC simulation", async (c) => {
    const [estimated, price] = await Promise.all([
      c.estimateGas(req),
      c.getGasPrice(),
    ]);
    // A storage write to the current block time can cost more in the next block.
    // Keep a fixed review ceiling and simulate again inside it before signing.
    const gas = (estimated * 12n + 9n) / 10n + (again ? 6000n : 18000n);
    ensure(
      price > 0n &&
        gas * price <= v.bnb &&
        gas * price <= (a === "create" ? 300000000000000n : 100000000000000n),
      "Insufficient BNB or gas cap exceeded.",
    );
    await c.call({ ...req, gas, gasPrice: price });
    return { gas, price };
  });
  // V2 uses the same minimal request as the protected trade on Noir 2.3.
  // Keep the simulated fee bound in the review, including on the second read.
  const [major, minor] = shielded
    ? (noirCapabilities()?.version ?? "").split(".").map(Number)
    : [];
  const walletFees = major > 2 || (major === 2 && minor >= 3);
  return {
    ...common,
    label,
    to,
    data,
    walletFees,
    gas,
    price,
    cost: gas * price,
    fromZ,
    summary,
    reference: market,
  };
}
export async function submit(s: Session, p: Review, mark: () => void) {
  const fresh = await prepare(s, p.input, true);
  ensure(
    p.owner === s.owner &&
      fresh.label === p.label &&
      fresh.to === p.to &&
      fresh.data === p.data &&
      fresh.fromZ === p.fromZ &&
      fresh.amount === p.amount &&
      fresh.source === p.source &&
      fresh.memo === p.memo &&
      fresh.walletFees === p.walletFees &&
      fresh.cost <= p.cost &&
      (!p.data || (fresh.gas! <= p.gas! && fresh.price! <= p.price!)),
    "Terms or fees changed. Review again.",
  );
  if (p.fromZ)
    ensure((await zaccount(s)) === p.fromZ, "Zcash account changed.");
  if (
    p.source === "shielded" ||
    p.input.action === "acknowledge" ||
    (p.input.shielded && p.input.action === "reserve")
  )
    ensure(
      (await noirRecipient(s)) === p.input.file?.recipient,
      "Shielded account changed.",
    );
  await bound(s.p, s.owner);
  ensure(Date.now() < p.expires, "Review expired.");
  mark();
  if (!p.data) {
    const tx = await s.zc!.request({
      method: "zcash_sendTransaction",
      params: [
        {
          to: p.to,
          amount: zfmt(p.amount!),
          fundingSource: fresh.source,
          ...(fresh.memo ? { memo: fresh.memo } : {}),
        },
      ],
    });
    ensure(
      typeof tx === "string" && /^[a-f0-9]{64}$/i.test(tx),
      "Check Noir history. Do not resend.",
    );
    return tx.toLowerCase();
  }
  const tx = await s.p.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: s.owner,
        to: p.to,
        value: "0x0",
        ...(fresh.walletFees
          ? {}
          : {
              chainId: "0x38",
              gas: toHex(fresh.gas!),
              gasPrice: toHex(fresh.price!),
            }),
        data: p.data,
      },
    ],
  });
  ensure(
    typeof tx === "string" && isHash(tx),
    "Check Noir history before continuing.",
  );
  return tx;
}
export async function verifyCall(
  s: Session,
  hash: Hex,
  to: Address,
  data: Hex,
) {
  return readTrial("BSC receipt", (c) => verifyPoolCall(s, hash, to, data, c));
}
