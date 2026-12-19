// Isolated BSC testnet wallet path. No caller-supplied addresses, RPC URLs or calldata.
import {
  createPublicClient,
  custom,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isHash,
  keccak256,
  parseAbi,
  toHex,
  type Address,
  type Hash,
  type Hex,
  type EIP1193Provider,
} from "viem";
import { bscTestnet } from "viem/chains";
import { ensure, parse, seconds, unit } from "../domain/amount";
import { decision } from "../domain/order";
import type { Provider } from "./wallet";

export const router97 = "0xD99D1c33F9fC3444f8101754aBC46c52416550D1";
const factory = "0x6725F303b657a9451d8BA641348b6761A6CC7a17";
const wrapped = "0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd";
export const assets97 = {
  tBNB: wrapped,
  tUSDC: "0x64544969ed7EBf5f083679233325356EbE738930",
  tCAKE: "0x8d008B313C1d6C7fE2982F62d32Da7507cF43551",
} as const;
const pairs = {
  tUSDC: "0xBBbEA32C9f6400d36ABA0804F907bd860BA8a96f",
  tCAKE: "0xd08759B57BBd0158fEAC17457Ce5871B45e85bD9",
} as const;
const pairHash =
  "0x3d0e7f1e341e5f6c886edc91f3b92bef13faef208182137e95420f544f024061";
const hashes: Record<Address, Hex> = {
  [router97]:
    "0x89c56da835bced0ca70200b1628ccc5c2af177e22d2471f5637977419b1681a1",
  [factory]:
    "0x36c7ba456c3a96dd2533d77851ff273705972236486ce2421495e55633d5522a",
  [wrapped]:
    "0xb7d84205eaaf83ce7b3940c6beaad6d22790255e34a9a2b486aa8cdfff118fe6",
  [assets97.tUSDC]:
    "0xc2e17a604b47ac98bba21e12ee9996397b8ad123b8dddfc374a53119d4b70eb8",
  [assets97.tCAKE]:
    "0x54dbe43f10e7ecbf8acd345b6c0360703090ab7c9fb958d4163743e7d8bdae41",
  [pairs.tUSDC]: pairHash,
  [pairs.tCAKE]: pairHash,
};
export const directions = {
  Fund: ["tBNB", "tUSDC"],
  Buy: ["tUSDC", "tCAKE"],
  Sell: ["tCAKE", "tUSDC"],
} as const;
export type Side97 = keyof typeof directions;
type Coin = keyof typeof assets97;
const abi = parseAbi([
  "function getPair(address,address) view returns (address)",
  "function getAmountsOut(uint256,address[]) view returns (uint256[])",
  "function getReserves() view returns (uint112,uint112,uint32)",
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256) payable",
  "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)",
]);
const client = (p: Provider) =>
  createPublicClient({
    chain: bscTestnet,
    cacheTime: 0,
    transport: custom(p as EIP1193Provider, { retryCount: 0 }),
  });
type Client = ReturnType<typeof client>;
export async function bound97(p: Provider, owner?: Address, connect = false) {
  const a = await p.request({
    method: connect ? "eth_requestAccounts" : "eth_accounts",
  });
  ensure(Array.isArray(a) && typeof a[0] === "string", "Connect an EVM wallet");
  const account = getAddress(a[0]);
  ensure(!owner || account === owner, "Account changed. Reconnect.");
  ensure(
    (await p.request({ method: "eth_chainId" })) === "0x61",
    "Select BNB Smart Chain Testnet (97) in your wallet.",
  );
  return account;
}
async function amountAt(
  c: Client,
  account: Address,
  coin: Coin,
  blockNumber: bigint,
) {
  return coin === "tBNB"
    ? c.getBalance({ address: account, blockNumber })
    : c.readContract({
        address: assets97[coin],
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account],
        blockNumber,
      });
}
async function holdings(c: Client, owner: Address, blockNumber: bigint) {
  const [tBNB, tUSDC, tCAKE] = await Promise.all([
    amountAt(c, owner, "tBNB", blockNumber),
    amountAt(c, owner, "tUSDC", blockNumber),
    amountAt(c, owner, "tCAKE", blockNumber),
  ]);
  return { tBNB, tUSDC, tCAKE };
}
// Display reads are independent. Some injected RPCs support only the latest
// block tag. Reviews and receipt verification still use pinned holdings().
export async function balances97(p: Provider, account: Address) {
  await bound97(p, account);
  async function display(coin: Coin) {
    try {
      const native = coin === "tBNB";
      const value = await p.request(
        native
          ? { method: "eth_getBalance", params: [account, "latest"] }
          : {
              method: "eth_call",
              params: [
                {
                  to: assets97[coin],
                  data: encodeFunctionData({
                    abi: erc20Abi,
                    functionName: "balanceOf",
                    args: [account],
                  }),
                },
                "latest",
              ],
            },
      );
      const valid = native ? /^0x[0-9a-f]{1,64}$/i : /^0x[0-9a-f]{64}$/i;
      if (typeof value === "string" && valid.test(value)) return BigInt(value);
    } catch {
      // Never substitute zero for a missing balance.
    }
    return undefined;
  }
  const [tBNB, tUSDC, tCAKE] = await Promise.all([
    display("tBNB"),
    display("tUSDC"),
    display("tCAKE"),
  ]);
  await bound97(p, account);
  return { tBNB, tUSDC, tCAKE };
}
const now = () => seconds(Date.now());
export function path97(side: Side97): Address[] {
  const [from, to] = directions[side];
  return side === "Fund"
    ? [wrapped, assets97.tUSDC]
    : [assets97[from], wrapped, assets97[to]];
}
export function encode97(
  side: Side97,
  owner: Address,
  spend: bigint,
  min: bigint,
  deadline: bigint,
  action: "swap" | "approve" | "reset",
) {
  const [from] = directions[side];
  ensure(min > 0n && spend > 0n && deadline > 0n);
  if (action !== "swap") {
    ensure(side !== "Fund");
    return {
      to: assets97[from] as Address,
      value: 0n,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: "approve",
        args: [router97, action === "reset" ? 0n : spend],
      }),
    };
  }
  const path = path97(side);
  const data =
    side === "Fund"
      ? encodeFunctionData({
          abi,
          functionName: "swapExactETHForTokensSupportingFeeOnTransferTokens",
          args: [min, path, owner, deadline],
        })
      : encodeFunctionData({
          abi,
          functionName: "swapExactTokensForTokensSupportingFeeOnTransferTokens",
          args: [spend, min, path, owner, deadline],
        });
  return { to: router97 as Address, value: side === "Fund" ? spend : 0n, data };
}
async function infrastructure(c: Client, blockNumber: bigint) {
  const config = { abi, blockNumber };
  await Promise.all(
    (Object.keys(hashes) as Address[]).map(async (address) => {
      const code = await c.getCode({ address, blockNumber });
      ensure(
        code && keccak256(code) === hashes[address],
        "Unexpected contract on chain 97. Stop.",
      );
    }),
  );
  return Promise.all(
    (["tUSDC", "tCAKE"] as const).map(async (coin) => {
      const token = assets97[coin],
        pair = pairs[coin];
      const [found, decimals, reserves] = await Promise.all([
        c.readContract({
          ...config,
          address: factory,
          functionName: "getPair",
          args: [token, wrapped],
        }),
        c.readContract({
          abi: erc20Abi,
          address: token,
          functionName: "decimals",
          blockNumber,
        }),
        c.readContract({
          ...config,
          address: pair,
          functionName: "getReserves",
        }),
      ]);
      ensure(
        found === pair &&
          decimals === 18 &&
          reserves[0] > 0n &&
          reserves[1] > 0n,
        "Pool unavailable.",
      );
      return reserves;
    }),
  );
}
export type Plan97 = Awaited<ReturnType<typeof review97>>;
export async function review97(
  p: Provider,
  owner: Address,
  side: Side97,
  input: string,
  floor: string,
  deadline = now() + 240n,
) {
  const spend = parse(input),
    user = floor ? parse(floor) : 1n;
  const [from] = directions[side];
  ensure(
    spend <= { tBNB: unit / 100n, tUSDC: unit / 5n, tCAKE: 10n * unit }[from],
    "Amount exceeds the test limit.",
  );
  await bound97(p, owner);
  const c = client(p),
    block = await c.getBlock(),
    blockNumber = block.number;
  ensure(
    block.timestamp >= now() - 45n && block.timestamp <= now() + 30n,
    "Stale testnet RPC.",
  );
  const path = path97(side);
  const [reserves, balances, amounts, allowance, price] = await Promise.all([
    infrastructure(c, blockNumber),
    holdings(c, owner, blockNumber),
    c.readContract({
      address: router97,
      abi,
      functionName: "getAmountsOut",
      args: [spend, path],
      blockNumber,
    }),
    side === "Fund"
      ? 0n
      : c.readContract({
          address: assets97[from],
          abi: erc20Abi,
          functionName: "allowance",
          args: [owner, router97],
          blockNumber,
        }),
    c.getGasPrice(),
  ]);
  ensure(amounts.length === path.length && amounts[0] === spend);
  // Both pinned pairs sort the token before wrapped tBNB.
  for (let i = 0; i < path.length - 1; i++) {
    const pool =
      reserves[
        path[i] === assets97.tCAKE || path[i + 1] === assets97.tCAKE ? 1 : 0
      ];
    const nativeIn = path[i] === wrapped;
    const a = pool[nativeIn ? 1 : 0],
      b = pool[nativeIn ? 0 : 1];
    ensure(
      amounts[i] * 100n <= a &&
        amounts[i + 1] * 10000n * a >= amounts[i] * b * 9850n,
      "Test pool too thin. Reduce the amount.",
    );
  }
  const expected = amounts[amounts.length - 1],
    limit = decision(expected, user, 50n);
  ensure(!limit.reason, "Below your minimum. No request sent.");
  const action =
    side === "Fund" || allowance === spend
      ? ("swap" as const)
      : allowance === 0n
        ? ("approve" as const)
        : ("reset" as const);
  ensure(
    balances[from] >= spend,
    "Insufficient test balance. Check the selected step.",
  );
  const call = encode97(side, owner, spend, limit.min, deadline, action);
  const gasPrice = price > 1000000000n ? price : 1000000000n;
  ensure(gasPrice <= 20000000000n, "Testnet gas price exceeds the limit.");
  const sim = { ...call, account: owner };
  await c.call(sim);
  const gas = ((await c.estimateGas(sim)) * 125n) / 100n + 1n;
  ensure(
    gas <= 500000n &&
      balances.tBNB >=
        call.value + (gas + (action === "swap" ? 0n : 500000n)) * gasPrice,
    "Check the gas limit and tBNB balance.",
  );
  ensure(
    (await c.getBlock({ blockNumber })).hash === block.hash &&
      now() - block.timestamp <= 45n &&
      deadline > now() + 60n,
    "Review expired. Try again.",
  );
  await bound97(p, owner);
  return {
    owner,
    side,
    input,
    floor,
    spend,
    expected,
    min: limit.min,
    deadline,
    action,
    allowance,
    gas,
    gasPrice,
    blockNumber,
    reviewed: now(),
    ...call,
  };
}
export async function submit97(
  p: Provider,
  previous: Plan97,
  beforePrompt: () => void,
) {
  const { owner, side, input, floor, deadline } = previous;
  ensure(now() - previous.reviewed <= 60n, "Review expired.");
  const plan = await review97(p, owner, side, input, floor, deadline);
  ensure(
    plan.data === previous.data &&
      plan.to === previous.to &&
      plan.value === previous.value &&
      plan.expected === previous.expected &&
      plan.allowance === previous.allowance &&
      plan.gas * plan.gasPrice <= previous.gas * previous.gasPrice,
    "Quote, approval or gas changed. Review again.",
  );
  await bound97(p, owner);
  beforePrompt();
  const hash = await p.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: owner,
        to: plan.to,
        chainId: "0x61",
        value: toHex(plan.value),
        data: plan.data,
        gas: toHex(plan.gas),
        gasPrice: toHex(plan.gasPrice),
      },
    ],
  });
  ensure(
    typeof hash === "string" && isHash(hash),
    "No transaction hash. Check your wallet.",
  );
  return hash;
}
export async function receipt97(p: Provider, plan: Plan97, hash: Hash) {
  const { owner, side, spend, action, min } = plan;
  await bound97(p, owner);
  const c = client(p);
  const [tx, r, head] = await Promise.all([
    c.getTransaction({ hash }),
    c.getTransactionReceipt({ hash }),
    c.getBlockNumber(),
  ]);
  const blockNumber = r.blockNumber;
  ensure(head >= blockNumber + 3n, "Waiting for confirmations. Check again.");
  ensure(
    tx.hash === hash &&
      getAddress(tx.from) === owner &&
      tx.to &&
      getAddress(tx.to) === plan.to &&
      tx.value === plan.value &&
      tx.input === plan.data &&
      tx.blockHash === r.blockHash &&
      r.transactionHash === hash,
    "Wallet transaction differs from review.",
  );
  const block = await c.getBlock({ blockNumber });
  ensure(block.hash === r.blockHash, "Receipt changed. Check again.");
  const fee = r.gasUsed * r.effectiveGasPrice;
  if (r.status === "reverted")
    return { status: "reverted" as const, fee, received: 0n, blockNumber };
  ensure(r.status === "success" && fee <= plan.gas * plan.gasPrice);
  const [from, to] = directions[side];
  const [pre, post, allowance] = await Promise.all([
    holdings(c, owner, blockNumber - 1n),
    holdings(c, owner, blockNumber),
    side === "Fund"
      ? 0n
      : c.readContract({
          address: assets97[from],
          abi: erc20Abi,
          functionName: "allowance",
          args: [owner, router97],
          blockNumber,
        }),
  ]);
  ensure(
    allowance === (action === "approve" ? spend : 0n) &&
      pre.tBNB - post.tBNB === fee + plan.value,
    "Gas or allowance mismatch.",
  );
  const received = post[to] - pre[to];
  if (action === "swap") {
    ensure(
      block.timestamp <= plan.deadline &&
        received >= min &&
        (side === "Fund" || pre[from] - post[from] === spend),
      "Unverified token deltas.",
    );
  }
  await bound97(p, owner);
  return { status: "confirmed" as const, fee, received, blockNumber };
}
