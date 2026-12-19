import {
  getAddress,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
  parseAbi,
  concatHex,
  toHex,
  encodeFunctionData,
  decodeFunctionData,
  erc20Abi,
  keccak256,
} from "viem";
import { ensure, json, raw } from "./amount";
import { decision } from "./order";
import { router, USDT, WBNB, factory } from "./registry";

export const stable = getAddress("0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d");
export const v3 = getAddress("0x1b81D678ffb9C0263b24A97847620C99d213eB14");
export const core = getAddress("0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865");
export const quoter = getAddress("0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997");
export const fees = [100, 500, 2500, 10000];
export const policy = "bsc-56-pancake-v2-delta-v3-exact-1";
export const swapAbi = parseAbi([
  "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)",
  "function exactInput((bytes path,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum) params) payable returns(uint256)",
  "function WETH9() view returns(address)",
  "function feeAmountTickSpacing(uint24) view returns(int24)",
  "function getPool(address,address,uint24) view returns(address)",
  "function fee() view returns(uint24)",
  "function slot0() view returns(uint160,int24,uint16,uint16,uint16,uint32,bool)",
  "function liquidity() view returns(uint128)",
  "function quoteExactInput(bytes,uint256) returns(uint256,uint160[],uint32[],uint256)",
]);
export type Asset = {
  chainId: 56;
  kind: "bep20";
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  metadataBlock: bigint;
  code: Hex;
  implementation: Hex;
  proxy: boolean;
};
export type Side = "buy" | "sell";
export type Path = { venue: "V2" | "V3"; path: Address[]; fees: number[] };
export type Route = Path & {
  q: bigint;
  impact: bigint;
  gasUnits: bigint;
  liquid: boolean;
  pools: { address: Address; input: bigint; output: bigint }[];
};
export type Wire<T> = T extends bigint
  ? string
  : T extends object
    ? { [K in keyof T]: Wire<T[K]> }
    : T;
export function contract(s: string) {
  ensure(isAddress(s) && s !== zeroAddress, "Invalid BSC address or checksum");
  return getAddress(s);
}
export function label(s: unknown, fallback = "Unknown") {
  if (typeof s !== "string" || s.length > 256) return fallback;
  return (
    s
      .normalize("NFKC")
      .replace(/[\p{C}\p{Zl}\p{Zp}\uFFFD]/gu, "")
      .trim()
      .slice(0, 48) || fallback
  );
}
export function pathsFor(target: Address, side: Side) {
  ensure(
    contract(target) === target &&
      ["buy", "sell"].includes(side) &&
      ![router, factory, core, v3, quoter].includes(target),
  );
  if (target === USDT) {
    ensure(side === "buy", "USDT is already the settlement asset");
    return [];
  }
  return [
    [USDT, target],
    ...[WBNB, stable].filter((m) => m !== target).map((m) => [USDT, m, target]),
  ].map((p) => (side === "sell" ? p.reverse() : p));
}
export const spender = (p: Path) => (p.venue === "V2" ? router : v3);
export function checkPath(p: Path, target: Address, side: Side) {
  ensure(
    pathsFor(target, side).some((path) => path.join() === p.path.join()) &&
      (p.venue === "V2"
        ? p.fees.length === 0
        : p.venue === "V3" &&
          p.fees.length === p.path.length - 1 &&
          p.fees.every((f) => fees.includes(f))),
    "Unapproved path or fee",
  );
}
export function packed(p: Path) {
  return concatHex([
    p.path[0],
    ...p.fees.flatMap((f, i) => [toHex(f, { size: 3 }), p.path[i + 1]]),
  ]);
}
export type Intent = {
  version: 2;
  chain: 56;
  policy: typeof policy;
  target: Address;
  decimals: number;
  code: Hex;
  implementation: Hex;
  account: Address;
  side: Side;
  source: "1click-transparent" | "1click-shielded" | "wallet";
  settlement: typeof USDT;
  spend: bigint;
  floor: bigint;
  slip: bigint;
  gasCap: bigint;
  expiry: bigint;
  depositCap: bigint;
};
export function bindMarket(t: Intent) {
  pathsFor(t.target, t.side);
  ensure(
    t.chain === 56 &&
      t.version === 2 &&
      t.policy === policy &&
      t.settlement === USDT &&
      contract(t.account) === t.account &&
      Number.isInteger(t.decimals) &&
      t.decimals >= 0 &&
      t.decimals <= 36 &&
      [t.code, t.implementation].every((x) => /^0x[0-9a-f]{64}$/.test(x)),
  );
  for (const n of [t.spend, t.floor, t.expiry, t.gasCap]) raw(String(n));
  ensure(
    t.slip >= 0n &&
      t.slip <= 500n &&
      t.expiry < 10000000000n &&
      (t.source === "wallet"
        ? t.depositCap === 0n
        : t.side === "buy" &&
          (t.source === "1click-transparent" ||
            t.source === "1click-shielded") &&
          t.depositCap > 0n &&
          t.depositCap <= 2100000000000000n),
  );
  if (t.target === USDT) ensure(t.floor === t.spend && t.decimals === 18);
  return {
    terms: Object.freeze({ ...t }),
    id: keccak256(toHex(json(Object.entries(t).sort()))),
  };
}
export type Tx = {
  account: Address;
  chainId: 56;
  to: Address;
  data: Hex;
  value: 0n;
};
export function swap(
  account: Address,
  p: Path,
  spend: bigint,
  min: bigint,
  deadline: bigint,
): Tx {
  for (const n of [spend, min, deadline]) raw(String(n));
  const data =
    p.venue === "V2"
      ? encodeFunctionData({
          abi: swapAbi,
          functionName: "swapExactTokensForTokensSupportingFeeOnTransferTokens",
          args: [spend, min, p.path, account, deadline],
        })
      : encodeFunctionData({
          abi: swapAbi,
          functionName: "exactInput",
          args: [
            {
              path: packed(p),
              recipient: account,
              deadline,
              amountIn: spend,
              amountOutMinimum: min,
            },
          ],
        });
  return { account, chainId: 56, to: spender(p), data, value: 0n };
}
export function approve(account: Address, p: Path, amount: bigint): Tx {
  return {
    account,
    chainId: 56,
    to: p.path[0],
    value: 0n,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [spender(p), amount],
    }),
  };
}
export function assertCall(actual: Tx, expected: Tx) {
  const abi = expected.data.startsWith("0x095ea7b3") ? erc20Abi : swapAbi;
  const decode = (t: Tx) =>
    decodeFunctionData({ abi, data: t.data.toLowerCase() as Hex });
  ensure(
    actual.account === expected.account &&
      actual.chainId === 56 &&
      actual.value === 0n &&
      actual.to === expected.to &&
      json(decode(actual)) === json(decode(expected)) &&
      actual.data.toLowerCase() === expected.data.toLowerCase(),
    "Call changed",
  );
}
export function protectedSwap(
  t: Intent,
  p: Path,
  q: bigint,
  now: bigint,
  routeMin = 0n,
) {
  bindMarket(t);
  checkPath(p, t.target, t.side);
  ensure(now < t.expiry, "Expired");
  const { reason, min } = decision(q, t.floor, t.slip, routeMin);
  ensure(!reason, "Below your minimum");
  const deadline = t.expiry < now + 90n ? t.expiry : now + 90n;
  return { tx: swap(t.account, p, t.spend, min, deadline), min, deadline };
}
