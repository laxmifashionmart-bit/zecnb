import {
  type Address,
  type Hex,
  toHex,
  keccak256,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  decodeFunctionResult,
  decodeFunctionData,
  getAddress,
} from "viem";
import { budget, type Credit } from "../domain/delivery";
import { type RPC, fresh } from "./bsc";
import { metadata, codeAt } from "./asset";
import { search, funds, rank } from "./routes";
import { ensure, raw, seconds, json } from "../domain/amount";
import { decision } from "../domain/order";
import { USDT, abi } from "../domain/registry";
import {
  type Path,
  type Side,
  type Route,
  type Intent,
  type Tx,
  approve,
  swap,
  spender,
  quoter,
  packed,
  swapAbi,
  protectedSwap,
  assertCall,
  bindMarket,
  contract,
} from "../domain/market";

const observer = getAddress("0x7e7bc6199b85f8449a76dfb9b873bbd86156d730");
export const storageKey = (a: Address) =>
  keccak256(
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [a, 1n]),
  );
const reverse = (p: Path): Path => ({
  venue: p.venue,
  path: [...p.path].reverse(),
  fees: [...p.fees].reverse(),
});
const quoteCall = (p: Path, x: bigint) =>
  p.venue === "V2"
    ? {
        to: spender(p),
        data: encodeFunctionData({
          abi,
          functionName: "getAmountsOut",
          args: [x, p.path],
        }),
      }
    : {
        to: quoter,
        data: encodeFunctionData({
          abi: swapAbi,
          functionName: "quoteExactInput",
          args: [packed(p), x],
        }),
      };
const output = (p: Path, data: Hex) =>
  p.venue === "V2"
    ? decodeFunctionResult({ abi, functionName: "getAmountsOut", data }).at(-1)!
    : decodeFunctionResult({
        abi: swapAbi,
        functionName: "quoteExactInput",
        data,
      })[0];

// A disposable RPC state overlay. Only the pinned USDT balance slot may be seeded.
// Requote after the buy so the return calculation includes our own price movement.
export async function simulate(
  c: RPC,
  blockNumber: bigint,
  account: Address,
  p: Route,
  side: Side,
  spend: bigint,
  deadline: bigint,
  min: bigint,
  seed: boolean,
  allowance: bigint,
) {
  const buy = side === "buy",
    token = buy ? p.path.at(-1)! : p.path[0];
  const read = (to: Address) => ({
    to,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account],
    }),
  });
  const limit = (path: Path) => ({
    to: path.path[0],
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "allowance",
      args: [account, spender(path)],
    }),
  });
  const r = reverse(p);
  const calls: { to: Address; data: Hex }[] = [];
  function add(call: { to: Address; data: Hex }) {
    return calls.push(call) - 1;
  }
  const supply = {
    to: token,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" }),
  };
  const initialSupply = add(supply);
  const before = add(read(token)),
    usd = add(read(USDT));
  if (allowance !== spend) {
    if (allowance) add(approve(account, p, 0n));
    add(approve(account, p, spend));
  }
  const approved = add(limit(p)),
    trade = add(swap(account, p, spend, min, deadline)),
    remaining = add(limit(p)),
    after = add(read(token)),
    interim = add(read(USDT));
  let quote = -1,
    final = -1,
    residual = -1,
    back = -1;
  if (buy) {
    quote = add(quoteCall(r, p.q));
    add(approve(account, r, 0n));
    add(approve(account, r, p.q));
    back = add(swap(account, r, p.q, 1n, deadline));
    final = add(read(USDT));
    residual = add(read(token));
  }
  const finalSupply = add(supply);
  const [block] = await c.simulateBlocks({
    blockNumber,
    blocks: [
      {
        stateOverrides:
          buy && seed
            ? [
                {
                  address: USDT,
                  stateDiff: [
                    {
                      slot: storageKey(account),
                      value: toHex(spend, { size: 32 }),
                    },
                  ],
                },
              ]
            : [],
        calls: calls.map(({ to, data }) => ({
          account,
          to,
          data,
          gas: 1500000n,
        })),
      },
    ],
  });
  const rows = block.calls;
  ensure(
    rows.length === calls.length && rows.every((v) => v.status === "success"),
    "Simulation reverted",
  );
  const num = (i: number) => BigInt(rows[i].data);
  ensure(
    num(initialSupply) > 0n &&
      num(initialSupply) === num(finalSupply) &&
      num(after) <= num(initialSupply) &&
      num(approved) === spend &&
      num(remaining) === 0n &&
      num(after) - num(before) === (buy ? p.q : -spend) &&
      num(usd) - num(interim) === (buy ? spend : -p.q),
    "Abnormal transfer",
  );
  if (buy) {
    const q = output(r, rows[quote].data);
    ensure(
      num(residual) === num(before) &&
        num(final) - num(interim) === q &&
        q * 100n >= spend * 97n,
      "Restricted or taxed sale",
    );
  }
  return {
    gas: rows[trade].gasUsed,
    reverse: back >= 0 ? num(final) - num(interim) : null,
  };
}
export type State =
  | "eligible"
  | "no_route"
  | "thin_liquidity"
  | "unsupported_behavior"
  | "unverified"
  | "temporarily_unavailable"
  | "below_minimum"
  | "insufficient_balance";
export type Request = {
  target: Address;
  side: Side;
  spend: bigint;
  account?: Address;
  floor?: bigint;
  slip?: bigint;
  routeMin?: bigint;
  existing?: boolean;
};
export async function market(c: RPC, x: Request, at?: bigint) {
  const {
    target,
    side,
    spend,
    account,
    floor = 1n,
    slip = 50n,
    routeMin = 0n,
  } = x;
  raw(String(spend));
  ensure(slip <= 500n && slip >= 0n);
  if (account) ensure(contract(account) === account);
  const [block, gasPrice] = await Promise.all([
    c.getBlock(at ? { blockNumber: at } : { blockTag: "latest" }),
    c.getGasPrice(),
  ]);
  const blockNumber = block.number,
    time = block.timestamp;
  ensure(gasPrice > 0n && block.hash);
  const [{ asset, beacon }, result] = await Promise.all([
    metadata(c, target, blockNumber, account),
    search(c, blockNumber, target, side, spend),
    codeAt(c, USDT, blockNumber),
  ]);
  const { routes, failed, found } = result;
  const eligible = routes.filter((r) => r.liquid);
  let state: State = beacon
    ? "unverified"
    : target === USDT
      ? "eligible"
      : eligible.length
        ? "unverified"
        : failed && !routes.length
          ? "temporarily_unavailable"
          : found
            ? "thin_liquidity"
            : "no_route";
  let best: Route | null = null,
    min = 0n,
    gas = 0n,
    wallet: Awaited<ReturnType<typeof funds>> | null = null,
    simulation: Awaited<ReturnType<typeof simulate>> | null = null;
  const holder = account ?? observer;
  if (!beacon) {
    // Independent venue fallback. An unavailable quoter or simulator never grants eligibility.
    const choices = [
      ...new Set([
        eligible[0],
        eligible.find((r) => r.venue !== eligible[0]?.venue),
        ...eligible.slice(1, 3),
      ]),
    ]
      .filter((r): r is Route => !!r)
      .sort(rank);
    for (const route of choices) {
      const check = decision(route.q, floor, slip, routeMin);
      if (check.reason) {
        if (!best) {
          state = "below_minimum";
          best = route;
          min = check.min;
        }
        break;
      }
      best = route;
      min = check.min;
      try {
        await Promise.all(
          route.path.slice(1, -1).map((a) => codeAt(c, a, blockNumber)),
        );
        const balances = await funds(c, blockNumber, holder, route);
        wallet = account ? balances : null;
        if (
          (side === "sell" || x.existing) &&
          (!account || balances.available < spend)
        ) {
          state = "insufficient_balance";
          break;
        }
        simulation = await simulate(
          c,
          blockNumber,
          holder,
          route,
          side,
          spend,
          time + 90n,
          min,
          !x.existing,
          balances.allowance,
        );
        const units =
          simulation.gas > route.gasUnits ? simulation.gas : route.gasUnits;
        gas =
          ((units +
            (balances.allowance === spend
              ? 0n
              : balances.allowance
                ? 240000n
                : 120000n)) *
            gasPrice *
            125n) /
          100n;
        state = "eligible";
        break;
      } catch (e) {
        state =
          e instanceof Error &&
          /Simulation reverted|Abnormal transfer|Restricted or taxed/.test(
            e.message,
          )
            ? "unsupported_behavior"
            : "temporarily_unavailable";
      }
    }
  }
  if (target === USDT) {
    min = spend;
    if (floor > spend) state = "below_minimum";
  }
  ensure((await c.getBlock({ blockNumber })).hash === block.hash, "Reorg");
  return {
    asset,
    blockNumber,
    time,
    gasPrice,
    gas,
    spend,
    side,
    account,
    wallet,
    best,
    min,
    routes,
    state,
    simulation,
    partial: failed,
  };
}
export type Snapshot = Awaited<ReturnType<typeof market>>;
export function guard(t: Intent, s: Snapshot, now = seconds(Date.now())) {
  bindMarket(t);
  ensure(
    s.account === t.account &&
      s.asset.address === t.target &&
      s.asset.decimals === t.decimals &&
      s.asset.code === t.code &&
      s.asset.implementation === t.implementation &&
      s.side === t.side &&
      s.spend === t.spend,
    "Market or account changed",
  );
  ensure(
    fresh(s.time, now) && now < t.expiry && s.state === "eligible",
    "Stale or blocked market",
  );
  if (t.target !== USDT) {
    ensure(
      s.best &&
        s.simulation &&
        s.gas > 0n &&
        s.gas <= t.gasCap &&
        s.wallet &&
        s.wallet.bnb >= s.gas,
      "Insufficient gas or simulation",
    );
    ensure(!decision(s.best.q, t.floor, t.slip, s.min).reason, "Below minimum");
  }
}
export async function prepare(
  c: RPC,
  t: Intent,
  account: Address,
  routeMin = 0n,
  revoke = false,
  credit?: Credit,
) {
  const gasLeft =
    t.source === "wallet" ? t.gasCap : credit ? budget(t, credit) : 0n;
  ensure(gasLeft > 0n, "Missing verified delivery or gas budget");
  ensure(
    t.account === account && t.target !== USDT,
    "Account changed or funding only",
  );
  const s = await market(c, { ...t, existing: true, routeMin });
  guard(t, s);
  ensure(s.gas <= gasLeft, "Cumulative gas cap exceeded");
  const route = s.best!,
    allowance = s.wallet!.allowance;
  const { tx, min, deadline } = protectedSwap(
    t,
    route,
    route.q,
    seconds(Date.now()),
    routeMin,
  );
  const action = revoke
    ? "revoke"
    : allowance === t.spend
      ? "swap"
      : allowance
        ? "reset"
        : "approve";
  const call =
    action === "swap"
      ? tx
      : approve(account, route, action === "approve" ? t.spend : 0n);
  ensure(s.wallet!.available >= t.spend && min === s.min);
  const { data } = await c.call({
    account,
    to: call.to,
    data: call.data,
    value: 0n,
    blockNumber: s.blockNumber,
  });
  if (action !== "swap")
    ensure(!data || BigInt(data) === 1n, "Approval refused");
  const gas = await c.estimateGas({
    account,
    to: call.to,
    data: call.data,
    value: 0n,
  });
  ensure(
    gas * s.gasPrice <= gasLeft &&
      gas * s.gasPrice <= s.wallet!.bnb &&
      fresh(s.time),
  );
  return {
    action,
    call,
    deadline,
    min,
    route,
    gas,
    gasPrice: s.gasPrice,
    block: s.blockNumber,
    order: bindMarket(t).id,
  };
}
export type Review = Awaited<ReturnType<typeof prepare>>;
export function checkReview(previous: Review, next: Review, proposed: Tx) {
  ensure(
    previous.order === next.order &&
      previous.action === next.action &&
      previous.deadline > seconds(Date.now()) &&
      previous.deadline <= next.deadline &&
      json(previous.route) === json(next.route) &&
      previous.min === next.min &&
      previous.gasPrice === next.gasPrice &&
      previous.gas === next.gas,
    "Terms changed. Review again",
  );
  const expected =
    next.action === "swap"
      ? swap(
          next.call.account,
          next.route,
          decodeSpend(next.call),
          next.min,
          previous.deadline,
        )
      : next.call;
  assertCall(previous.call, expected);
  assertCall(proposed, expected);
}

function decodeSpend(tx: Tx) {
  const d = decodeFunctionData({ abi: swapAbi, data: tx.data });
  if (d.functionName === "exactInput") return d.args[0].amountIn;
  ensure(
    d.functionName === "swapExactTokensForTokensSupportingFeeOnTransferTokens",
  );
  return d.args[0];
}
