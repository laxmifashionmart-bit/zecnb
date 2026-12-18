import { type RPC } from "./bsc";
import {
  contract,
  label,
  type Asset,
  stable,
  v3,
  core,
  quoter,
} from "../domain/market";
import { ensure } from "../domain/amount";
import { router, factory, WBNB, USDT } from "../domain/registry";
import {
  type Address,
  type Hex,
  keccak256,
  encodeFunctionData,
  erc20Abi,
  hexToString,
  decodeAbiParameters,
  zeroHash,
  concatHex,
  getAddress,
} from "viem";

const hashes = new Map([
  [
    router,
    "0x69aef35de7236f9ae83edadff736f01ea40edd8919b2e73d87dea5d3255b8c3e",
  ],
  [
    factory,
    "0x9e8d17faaee69b053be6ac65b2b2c317741d770cb5fbdd9512536d17e9e076ca",
  ],
  [core, "0x8191d3ab1d55d3da9822199f28865415c99566b6f1aee4a4b16713f57930678c"],
  [v3, "0x61002a11263b2c38ff8d5ded90a655987ed98f171a31840ee0014dd7052bccda"],
  [
    quoter,
    "0x2734833b7d2a656d4797f4a7d959314654749a7424ec473267613ff26424138a",
  ],
  [USDT, "0x97a48aa4c129657440dafdacd4c836389734d28cc4a0ca7403e68da660a74a59"],
  [WBNB, "0xb7d84205eaaf83ce7b3940c6beaad6d22790255e34a9a2b486aa8cdfff118fe6"],
  [
    stable,
    "0x56069ff2fd59ae482f7984aa894b6d3bc84cb910354dcda9cd6c828d61526914",
  ],
]);
export async function codeAt(c: RPC, address: Address, blockNumber: bigint) {
  const code = await c.getCode({ address, blockNumber });
  ensure(
    code && code !== "0x" && code.length <= 100000,
    "Missing contract code",
  );
  const hash = keccak256(code);
  ensure(
    !hashes.has(address) || hashes.get(address) === hash,
    "Deployment changed",
  );
  return hash;
}
export function display(data: Hex | undefined, fallback: string) {
  try {
    if (!data || data.length > 642) return fallback;
    return label(
      data.length === 66
        ? hexToString(data, { size: 32 })
        : decodeAbiParameters([{ type: "string" }], data)[0],
      fallback,
    );
  } catch {
    return fallback;
  }
}
export async function metadata(
  c: RPC,
  input: string,
  blockNumber: bigint,
  account?: Address,
) {
  const address = contract(input);
  const slot = async (slot: Hex) =>
    (await c.getStorageAt({ address, slot, blockNumber })) ?? zeroHash;
  const call = async (data: Hex) =>
    (await c.call({ to: address, blockNumber, data, gas: 100000n })).data;
  const word = async (data: Hex) => {
    const value = await call(data);
    ensure(value?.length === 66, "Invalid BEP-20 response");
    return BigInt(value);
  };
  const [id, code, d, balance, s, n, impl, beacon] = await Promise.all([
    c.getChainId(),
    codeAt(c, address, blockNumber),
    word("0x313ce567"),
    word(
      encodeFunctionData({
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account ?? router],
      }),
    ),
    call("0x95d89b41").catch(() => undefined),
    call("0x06fdde03").catch(() => undefined),
    slot("0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"),
    slot("0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50"),
  ]);
  ensure(
    id === 56 &&
      d <= 36n &&
      (![USDT, WBNB, stable].includes(address) || d === 18n),
    "Unsupported chain or decimals",
  );
  const proxy = impl !== zeroHash || beacon !== zeroHash;
  const implementation =
    impl === zeroHash
      ? zeroHash
      : keccak256(
          concatHex([
            impl,
            await codeAt(c, getAddress("0x" + impl.slice(-40)), blockNumber),
          ]),
        );
  const asset: Asset = {
    chainId: 56,
    kind: "bep20",
    address,
    decimals: Number(d),
    metadataBlock: blockNumber,
    symbol: display(s, "Token").slice(0, 16),
    name: display(n, "Unnamed token"),
    code,
    implementation,
    proxy,
  };
  return {
    asset,
    balance: account ? balance : null,
    beacon: beacon !== zeroHash,
  };
}
