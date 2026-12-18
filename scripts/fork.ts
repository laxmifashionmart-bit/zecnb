import { local } from "./local";
const { BSC_FORK_RPC_URL: url, BSC_FORK_BLOCK: block } = process.env;
if (!url || !block)
  console.log("SKIPPED · set BSC_FORK_RPC_URL and BSC_FORK_BLOCK");
else
  local({ url, block: BigInt(block) }).catch((e) => {
    console.error(
      "Fork failed:",
      e instanceof Error ? e.name : "RPC unavailable",
      String(e?.shortMessage || "").slice(0, 120),
      e?.stack
        ?.split("\n")
        .filter((l: string) => l.includes("local.ts"))
        .at(-1),
    );
    process.exitCode = 1;
  });
