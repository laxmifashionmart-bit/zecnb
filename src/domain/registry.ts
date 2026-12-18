import { getAddress, parseAbi } from "viem";
export const USDT = getAddress("0x55d398326f99059ff775485246999027b3197955");
export const CAKE = getAddress("0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82");
export const WBNB = getAddress("0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c");
export const router = getAddress("0x10ed43c718714eb63d5aa57b78b54704e256024e");
export const factory = getAddress("0xca143ce32fe78f1f7019d7d551a6402fc5350c73");
export const registry = "bsc-56-v2.1";
export const paths = [
  [USDT, CAKE],
  [USDT, WBNB, CAKE],
];
export const assets = [
  { name: "PancakeSwap", symbol: "CAKE", address: CAKE },
  { name: "Wrapped BNB", symbol: "WBNB", address: WBNB },
  { name: "Binance-Peg BSC-USD", symbol: "USDT", address: USDT },
];
export const abi = parseAbi([
  "function getAmountsOut(uint256,address[]) view returns(uint256[])",
  "function swapExactTokensForTokens(uint256,uint256,address[],address,uint256) returns(uint256[])",
  "function factory() view returns(address)",
  "function WETH() view returns(address)",
  "function getPair(address,address) view returns(address)",
  "function token0() view returns(address)",
  "function token1() view returns(address)",
  "function getReserves() view returns(uint112,uint112,uint32)",
]);
