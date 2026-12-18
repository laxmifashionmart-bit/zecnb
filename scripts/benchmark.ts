import { client, snapshot } from "../src/adapters/bsc";
import { unit, fmt } from "../src/domain/amount";
async function benchmark() {
  const rpc = client();
  const block = await rpc.getBlock({ blockTag: "finalized" });
  console.log(
    "Read-only V2 benchmark · BSC",
    String(block.number),
    new Date(Number(block.timestamp) * 1000).toISOString(),
  );
  for (const n of [50n, 67n, 100n]) {
    const r = await snapshot(rpc, n * unit, undefined, block.number);
    console.log(
      String(n),
      "USDT",
      ...r.routes.map((x) =>
        x.eligible
          ? fmt(x.q, 18, 9) + " CAKE / " + x.impact + " bps"
          : "unavailable",
      ),
      "gas price (current wei)",
      String(r.gasPrice),
    );
  }
}
benchmark().catch(() => {
  console.error("Unable to obtain benchmark");
  process.exitCode = 1;
});
