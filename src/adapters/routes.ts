import { type Address, zeroAddress, erc20Abi } from "viem";
import { abi, factory, router, USDT, WBNB } from "../domain/registry";
import {
  type Route,
  type Path,
  type Side,
  fees,
  packed,
  pathsFor,
  v3,
  core,
  quoter,
  swapAbi,
  spender,
} from "../domain/market";
import { ensure } from "../domain/amount";
import { type RPC } from "./bsc";
import { codeAt } from "./asset";

export async function deployment(
  c: RPC,
  blockNumber: bigint,
  venue: Path["venue"],
) {
  const v2 = venue === "V2",
    address = v2 ? router : v3;
  const [f, w] = await Promise.all([
    c.readContract({ abi, address, blockNumber, functionName: "factory" }),
    v2
      ? c.readContract({ abi, address, blockNumber, functionName: "WETH" })
      : c.readContract({
          abi: swapAbi,
          address,
          blockNumber,
          functionName: "WETH9",
        }),
    ...(v2 ? [router, factory] : [v3, core, quoter]).map((x) =>
      codeAt(c, x, blockNumber),
    ),
    ...(v2
      ? []
      : [
          c
            .readContract({
              abi,
              address: quoter,
              blockNumber,
              functionName: "factory",
            })
            .then((a) => ensure(a === core)),
        ]),
  ]);
  ensure(f === (v2 ? factory : core) && w === WBNB);
}
type Leg = Route["pools"][number] & { fee: number; n: bigint; d: bigint };
async function leg(
  c: RPC,
  blockNumber: bigint,
  a: Address,
  b: Address,
  fee: number,
): Promise<Leg | null> {
  const address = fee
    ? await c.readContract({
        address: core,
        blockNumber,
        abi: swapAbi,
        functionName: "getPool",
        args: [a, b, fee],
      })
    : await c.readContract({
        address: factory,
        blockNumber,
        abi,
        functionName: "getPair",
        args: [a, b],
      });
  if (address === zeroAddress) return null;
  const config = { address, blockNumber, abi },
    p = { ...config, abi: swapAbi };
  const identity = Promise.all([
    c.readContract({ ...config, functionName: "token0" }),
    c.readContract({ ...config, functionName: "token1" }),
    c.readContract({ ...config, functionName: "factory" }),
    codeAt(c, address, blockNumber),
  ]).then(([x, y, f]) =>
    ensure(
      f === (fee ? core : factory) &&
        x.toLowerCase() < y.toLowerCase() &&
        ((x === a && y === b) || (x === b && y === a)),
      "Invalid pool",
    ),
  );
  const forward = a.toLowerCase() < b.toLowerCase();
  if (!fee) {
    const [[r, s]] = await Promise.all([
      c.readContract({ ...config, functionName: "getReserves" }),
      identity,
    ]);
    const [input, output] = forward ? [r, s] : [s, r];
    return { address, fee, input, output, n: output, d: input };
  }
  const [tier, [sqrt, , , , , , unlocked], liq] = await Promise.all([
    c.readContract({ ...p, functionName: "fee" }),
    c.readContract({ ...p, functionName: "slot0" }),
    c.readContract({ ...p, functionName: "liquidity" }),
    identity,
  ]);
  ensure(tier === fee);
  if (!sqrt || !liq || !unlocked)
    return { address, fee, input: 0n, output: 0n, n: 0n, d: 1n };
  const Q = 1n << 96n;
  const [n, d] = forward ? [sqrt, Q] : [Q, sqrt];
  return {
    address,
    fee,
    input: (liq * d) / n,
    output: (liq * n) / d,
    n: n * n,
    d: d * d,
  };
}
export function rank(a: Route, b: Route) {
  if (a.liquid !== b.liquid) return a.liquid ? -1 : 1;
  for (const delta of [b.q - a.q, a.impact - b.impact, a.gasUnits - b.gasUnits])
    if (delta) return delta > 0n ? 1 : -1;
  return 0;
}
export async function search(
  c: RPC,
  blockNumber: bigint,
  target: Address,
  side: Side,
  spend: bigint,
) {
  const paths = pathsFor(target, side);
  let failed = false,
    found = false;
  const tryRead = async <T>(p: Promise<T>) =>
    p.catch(() => {
      failed = true;
      return null;
    });
  const cache = new Map<string, Promise<Leg | null>>();
  async function venue(venue: Path["venue"]) {
    const v2 = venue === "V2";
    const [, tiers] = await Promise.all([
      deployment(c, blockNumber, venue),
      v2
        ? [0]
        : Promise.all(
            fees.map(async (fee) =>
              (await tryRead(
                c.readContract({
                  address: core,
                  abi: swapAbi,
                  blockNumber,
                  functionName: "feeAmountTickSpacing",
                  args: [fee],
                }),
              ))
                ? fee
                : 0,
            ),
          ).then((v) => v.filter(Boolean)),
    ]);
    return (
      await Promise.all(
        paths.map(async (path) => {
          const groups = await Promise.all(
            path.slice(1).map(async (b, i) => {
              const a = path[i];
              return (
                await Promise.all(
                  tiers.map((fee) => {
                    const k = [a, b, fee].join();
                    if (!cache.has(k))
                      cache.set(k, tryRead(leg(c, blockNumber, a, b, fee)));
                    return cache.get(k)!;
                  }),
                )
              ).filter((l): l is Leg => !!l);
            }),
          );
          if (!groups.every((g) => g.length)) return [];
          found = true;
          const combos = groups.reduce<Leg[][]>(
            (prev, next) =>
              prev.flatMap((prefix) => next.map((item) => [...prefix, item])),
            [[]],
          );
          return combos
            .filter((ls) => ls.every((l) => l.input && l.output))
            .map((ls) => ({
              venue,
              path,
              fees: v2 ? [] : ls.map((l) => l.fee),
              ls,
            }));
        }),
      )
    ).flat();
  }
  const possible = (
    await Promise.all([tryRead(venue("V2")), tryRead(venue("V3"))])
  ).flatMap((v) => v ?? []);
  const routes: Route[] = [];
  for (let offset = 0; offset < possible.length; offset += 12) {
    await Promise.all(
      possible.slice(offset, offset + 12).map(async (p) =>
        tryRead(
          (async () => {
            const { venue, path, fees, ls } = p;
            let q = 0n,
              gasUnits = 350000n,
              ideal = spend,
              liquid = true;
            const amounts =
              venue === "V2"
                ? await c.readContract({
                    address: router,
                    abi,
                    blockNumber,
                    functionName: "getAmountsOut",
                    args: [spend, path],
                  })
                : null;
            if (amounts) {
              ensure(amounts.length === path.length && amounts[0] === spend);
              q = amounts.at(-1)!;
            } else {
              const {
                result: [out, prices, ticks, gas],
              } = await c.simulateContract({
                address: quoter,
                abi: swapAbi,
                blockNumber,
                functionName: "quoteExactInput",
                args: [packed(p), spend],
                gas: 3000000n,
              });
              ensure(
                prices.length === ls.length &&
                  ticks.length === ls.length &&
                  prices.every((x) => x > 0n) &&
                  gas > 0n,
              );
              q = out;
              gasUnits = gas + 250000n;
            }
            for (const [i, l] of ls.entries()) {
              const amount = amounts?.[i] ?? ideal;
              if (amounts) {
                const net = amount * 9975n;
                ensure(
                  (net * l.output) / (10000n * l.input + net) ===
                    amounts[i + 1],
                );
              }
              if (l.input < amount * 100n) liquid = false;
              ideal = (ideal * l.n) / l.d;
            }
            if (!q || !ideal) return;
            const impact =
              ideal > q ? ((ideal - q) * 10000n + ideal - 1n) / ideal : 0n;
            routes.push({
              venue,
              path,
              fees,
              q,
              gasUnits,
              impact,
              liquid: liquid && impact <= 150n && q <= ideal + 1n,
              pools: ls.map(({ address, input, output }) => ({
                address,
                input,
                output,
              })),
            });
          })(),
        ),
      ),
    );
  }
  return { routes: routes.sort(rank), failed, found };
}
export async function funds(
  c: RPC,
  blockNumber: bigint,
  account: Address,
  p: Path,
) {
  const base = { abi: erc20Abi, address: p.path[0] ?? USDT, blockNumber };
  const [bnb, available, allowance] = await Promise.all([
    c.getBalance({ address: account, blockNumber }),
    c.readContract({ ...base, functionName: "balanceOf", args: [account] }),
    p.path.length
      ? c.readContract({
          ...base,
          functionName: "allowance",
          args: [account, spender(p)],
        })
      : 0n,
  ]);
  return { bnb, available, allowance };
}
