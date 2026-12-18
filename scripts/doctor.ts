import { client, fresh, snapshot } from "../src/adapters/bsc";
import { json, unit } from "../src/domain/amount";
async function doctor() {
  console.log(
    new Date().toISOString(),
    "Node",
    process.version,
    "chain 56 · wallet requirements: Noir mainnet + EIP-1193 chain 0x38 · 350k gas + 80k per approval + 25%",
  );
  console.log(
    "Writes hard disabled. Keys present:",
    Object.fromEntries(
      [
        "BSC_RPC_URL",
        "BSC_FORK_RPC_URL",
        "ONECLICK_API_KEY",
        "COINGECKO_API_KEY",
      ].map((k) => [k, !!process.env[k]]),
    ),
  );
  for (const url of [
    process.env.BSC_RPC_URL || "https://bsc-rpc.publicnode.com",
    process.env.BSC_FALLBACK_RPC_URL || "https://bsc-dataseed.bnbchain.org",
  ]) {
    try {
      const c = client(url);
      const s = await snapshot(c, 67n * unit);
      console.log(
        json(s),
        "fresh",
        fresh(s.time),
        "finalized",
        String((await c.getBlock({ blockTag: "finalized" })).number),
      );
    } catch (e) {
      console.log(
        "Registry unavailable",
        e instanceof Error ? e.name : "error",
        e instanceof Error && !e.message.includes("http")
          ? e.message.slice(0, 60)
          : "RPC error",
      );
    }
  }
}
doctor();
async function providers() {
  const { catalog } = await import("../src/adapters/funding");
  const { markets, candles } = await import("../src/adapters/markets");
  for (const check of [
    async () => {
      const x = await catalog();
      console.log("1Click native ZEC + USDT metadata OK, CAKE", x.cake);
    },
    async () => {
      const data = await markets();
      console.log(
        data.source,
        data.rows.map((r) => [r.symbol, !!r.market]),
        "CAKE/USDT candles",
        (await candles("hour")).bars.length,
      );
    },
    async () => {
      const url = "https://api.rhea.finance/";
      const data = await Promise.all(
        [
          "get_chain_prices?chain=900010",
          "api/swap/supported_to_tokens?chain=56",
        ].map(
          async (p) =>
            (
              await (
                await fetch(url + p, { signal: AbortSignal.timeout(10000) })
              ).json()
            ).data,
        ),
      );
      const { USDT, CAKE } = await import("../src/domain/registry");
      console.log(
        "RHEA ZEC, USDT, CAKE metadata",
        Object.values(data[0]).some(
          (x) =>
            !!x && typeof x === "object" && "symbol" in x && x.symbol === "ZEC",
        ),
        ...[USDT, CAKE].map((a) =>
          data[1].tokens.some(
            (t: { address: string; decimals: number }) =>
              t.address.toLowerCase() === a.toLowerCase() && t.decimals === 18,
          ),
        ),
      );
    },
  ])
    try {
      await check();
    } catch {
      console.log("Provider check unavailable");
    }
}
providers();
