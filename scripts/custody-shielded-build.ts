import { readFileSync, writeFileSync } from "node:fs";
import { keccak256, type Hex } from "viem";
import { format } from "prettier";
async function compile() {
  const solc = (await import("solc")).default;
  const path = "contracts/CustodyShielded.sol";
  const out = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { [path]: { content: readFileSync(path, "utf8") } },
        settings: {
          evmVersion: "cancun",
          optimizer: { enabled: true, runs: 200 },
          outputSelection: {
            "*": {
              "*": [
                "abi",
                "evm.bytecode.object",
                "evm.deployedBytecode.object",
              ],
            },
          },
        },
      }),
    ),
  );
  if (!out.contracts)
    throw Error(
      out.errors
        .map((x: { formattedMessage: string }) => x.formattedMessage)
        .join("\n"),
    );
  const a = out.contracts[path].CustodyShielded;
  const dest = "src/domain/custody-shielded-code.ts";
  const text = await format(
    "// Generated from contracts/CustodyShielded.sol using scripts/custody-shielded-build.ts\nexport const custodyAbi=" +
      JSON.stringify(a.abi) +
      " as const;\nexport const init='0x" +
      a.evm.bytecode.object +
      "';\nexport const runtimeHash='" +
      keccak256(("0x" + a.evm.deployedBytecode.object) as Hex) +
      "';",
    { parser: "typescript" },
  );
  if (process.argv.includes("--write")) writeFileSync(dest, text);
  else if (text !== readFileSync(dest, "utf8"))
    throw Error("V2 custody artifact changed. Rebuild before use.");
}
void compile();
