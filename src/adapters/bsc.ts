import {
  createPublicClient,
  http,
  erc20Abi,
  zeroAddress,
  type Address,
} from "viem";
import { bsc } from "viem/chains";
import {
  abi,
  assets,
  router,
  factory,
  paths,
  USDT,
  WBNB,
  CAKE,
} from "../domain/registry";
import { ensure, seconds, unit } from "../domain/amount";
export const client = (
  url = process.env.BSC_RPC_URL || "https://bsc-rpc.publicnode.com",
  timeout = 9000,
) =>
  createPublicClient({
    chain: bsc,
    transport: http(url, {
      retryCount: 0,
      timeout,
      batch: { wait: 10, batchSize: 30 },
    }),
  });
export type RPC = ReturnType<typeof client>;
export async function read<T>(task: (c: RPC) => Promise<T>) {
  try {
    return await task(client());
  } catch {
    return task(
      client(
        process.env.BSC_FALLBACK_RPC_URL || "https://bsc-dataseed.bnbchain.org",
      ),
    );
  }
}
export async function snapshot(
  c: RPC,
  spend: bigint,
  account?: Address,
  at?: bigint,
) {
  ensure(spend > 0n);
  const [id, block, gasPrice] = await Promise.all([
    c.getChainId(),
    c.getBlock(at ? { blockNumber: at } : { blockTag: "latest" }),
    c.getGasPrice(),
  ]);
  ensure(id === 56 && block.hash && gasPrice > 0n, "Chain mismatch");
  const blockNumber = block.number;
  const code = async (address: Address) => {
    const result = await c.getCode({ address, blockNumber });
    ensure(result && result !== "0x", "No contract");
  };
  const common = { abi, address: router, blockNumber };
  const [f, w] = await Promise.all([
    c.readContract({ ...common, functionName: "factory" }),
    c.readContract({ ...common, functionName: "WETH" }),
    ...[factory, router, ...assets.map((a) => a.address)].map(code),
    ...assets.map(async ({ address }) =>
      ensure(
        (await c.readContract({
          abi: erc20Abi,
          address,
          functionName: "decimals",
          blockNumber,
        })) === 18,
        "Decimals mismatch",
      ),
    ),
  ]);
  ensure(f === factory && w === WBNB, "Router mismatch");
  async function pair(a: Address, b: Address) {
    const address = await c.readContract({
      ...common,
      address: factory,
      functionName: "getPair",
      args: [a, b],
    });
    ensure(address !== zeroAddress, "Missing pair");
    const p = { ...common, address };
    const [x, y, [r, s]] = await Promise.all([
      c.readContract({ ...p, functionName: "token0" }),
      c.readContract({ ...p, functionName: "token1" }),
      c.readContract({ ...p, functionName: "getReserves" }),
      code(address),
    ]);
    ensure((a === x && b === y) || (a === y && b === x), "Wrong pool");
    ensure(r > 0n && s > 0n, "Empty pool");
    return { address, input: a === x ? r : s, output: a === x ? s : r };
  }
  const routes = await Promise.all(
    paths.map(async (path, index) => {
      try {
        const [amounts, ...pools] = await Promise.all([
          c.readContract({
            ...common,
            functionName: "getAmountsOut",
            args: [spend, path],
          }),
          ...path.slice(1).map((b, i) => pair(path[i], b)),
        ]);
        ensure(amounts.length === path.length && amounts[0] === spend);
        let ideal = spend,
          liquid = true;
        for (const [i, { input, output }] of pools.entries()) {
          const net = amounts[i] * 9975n;
          ensure(
            (net * output) / (input * 10000n + net) === amounts[i + 1],
            "Pool math mismatch",
          );
          if (input < amounts[i] * 100n) liquid = false;
          ideal = (ideal * output) / input;
        }
        const q = amounts.at(-1)!;
        ensure(ideal >= q && q > 0n);
        const impact = ((ideal - q) * 10000n + ideal - 1n) / ideal;
        return { index, q, impact, pools, eligible: liquid && impact <= 150n };
      } catch {
        return { index, eligible: false, q: 0n, impact: 0n, pools: [] };
      }
    }),
  );
  const balances = account ? await balance(c, account, blockNumber) : null;
  ensure(
    (await c.getBlock({ blockNumber })).hash === block.hash,
    "Block changed",
  );
  return { blockNumber, time: block.timestamp, gasPrice, routes, balances };
}
export async function settlementBalance(
  c: RPC,
  account: Address,
  blockNumber?: bigint,
) {
  const p = { abi: erc20Abi, address: USDT, blockNumber };
  const [bnb, usdt, allowance] = await Promise.all([
    c.getBalance({ address: account, blockNumber }),
    c.readContract({ ...p, functionName: "balanceOf", args: [account] }),
    c.readContract({
      ...p,
      functionName: "allowance",
      args: [account, router],
    }),
  ]);
  return { bnb, usdt, allowance };
}
// V1 regression fixtures and historical receipts only.
export async function balance(c: RPC, account: Address, blockNumber?: bigint) {
  const [base, cake] = await Promise.all([
    settlementBalance(c, account, blockNumber),
    c.readContract({
      address: CAKE,
      abi: erc20Abi,
      blockNumber,
      functionName: "balanceOf",
      args: [account],
    }),
  ]);
  return { ...base, cake };
}
export function fresh(t: bigint, now = seconds(Date.now())) {
  return t <= now + 3n && now - t <= 20n;
}
export const gasBound = (price: bigint, allowance: bigint, spend: bigint) =>
  ((350000n + (allowance >= spend ? 0n : allowance ? 160000n : 80000n)) *
    price *
    125n) /
  100n;
export const one = unit;
