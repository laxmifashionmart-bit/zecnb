import { readFileSync } from "node:fs";
import { type Hex, type Abi } from "viem";
export async function compilePool() {
  const solc = (await import("solc")).default;
  const compiled = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: Object.fromEntries(
          ["contracts/ZecPool.sol", "tests/PoolToken.sol"].map((path) => [
            path,
            { content: readFileSync(path, "utf8") },
          ]),
        ),
        settings: {
          evmVersion: "cancun",
          optimizer: { enabled: true, runs: 200 },
          outputSelection: { "*": { "*": ["evm.bytecode.object", "abi"] } },
        },
      }),
    ),
  );
  if (
    compiled.errors?.some((x: { severity: string }) => x.severity === "error")
  )
    throw Error(compiled.errors[0].formattedMessage);
  function get(path: string, name: string) {
    const c = compiled.contracts[path][name];
    return {
      abi: c.abi as Abi,
      bytecode: ("0x" + c.evm.bytecode.object) as Hex,
    };
  }
  return {
    pool: get("contracts/ZecPool.sol", "ZecPool"),
    mock: get("tests/PoolToken.sol", "PoolToken"),
  };
}
