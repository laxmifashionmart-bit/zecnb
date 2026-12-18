import { read } from "../src/adapters/bsc";
import { market } from "../src/adapters/engine";
import { USDT, WBNB, CAKE } from "../src/domain/registry";
import { contract, stable } from "../src/domain/market";
import { json, unit } from "../src/domain/amount";
import { info } from "../src/adapters/discovery";
async function probe() {
  const targets = process.argv.slice(2);
  for (const target of targets.length
    ? targets.map(contract)
    : [
        stable,
        contract("0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c"),
        contract("0xba2ae424d960c26247dd6c32edc70b295c744c43"),
        WBNB,
        CAKE,
        USDT,
      ]) {
    try {
      const [s, listing] = await Promise.all([
        read((c) => market(c, { target, side: "buy", spend: 25n * unit })),
        info(target).catch(() => null),
      ]);
      const {
        asset,
        spend,
        blockNumber,
        time,
        best,
        simulation,
        gas,
        min,
        state,
        partial,
        routes,
      } = s;
      console.log(
        json({
          kind: "read-only BSC simulation · no transactions",
          asset,
          blockNumber,
          utc: new Date(Number(time) * 1000).toISOString(),
          spend,
          state,
          partial,
          routes: routes.length,
          best,
          simulation,
          gas,
          min,
          listing,
        }),
      );
    } catch {
      console.log(json({ target, error: "Probe unavailable" }));
      process.exitCode = 1;
    }
  }
}
probe();
