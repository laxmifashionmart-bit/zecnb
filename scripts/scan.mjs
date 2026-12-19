import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const patterns = [
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  /gh[pousr]_[a-zA-Z0-9]{36}/,
  /AKIA[A-Z0-9]{16}/,
  /0x[a-fA-F\d]{64}\b/,
];
let checked = 0;
function scan(folder, bundle = false) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const file = join(folder, entry.name);
    if (entry.isDirectory()) {
      scan(file, bundle);
      continue;
    }
    if (!/\.(?:tsx?|m?js|json)$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    if (patterns.slice(0, 3).some((x) => x.test(source)))
      throw Error("Possible credential in " + file);
    if (
      bundle &&
      (/TEMPLAR_API_KEY|ONECLICK_API_KEY|COINGECKO_API_KEY|BSC_FORK_RPC_URL/.test(
        source,
      ) ||
        [
          "TEMPLAR_API_KEY",
          "ONECLICK_API_KEY",
          "COINGECKO_API_KEY",
          "UPSTASH_REDIS_REST_TOKEN",
        ].some((k) => process.env[k] && source.includes(process.env[k])))
    )
      throw Error("Server configuration exposed");
    if (!bundle && /NEXT_PUBLIC_\w*(?:SECRET|KEY|TOKEN)/.test(source))
      throw Error("Public secret reference");
    checked++;
  }
}
scan("src");
scan("scripts");
scan(".next/static", true);
console.log(
  "Scanned",
  checked,
  "source and client files. No known key patterns or private provider configuration found.",
);
