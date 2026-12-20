// Read-only mainnet route check. Skip registration and never print a deposit address.
import { formatUnits } from "viem";

import { checkTrialRoute } from "../src/adapters/omni";
import { marketQuote } from "../src/adapters/pool-market";

import { raw, ensure } from "../src/domain/amount";
import { minimum, principal } from "../src/domain/trial";
async function check() {
  const [quote, reference] = await Promise.all([
    checkTrialRoute(),
    marketQuote(),
  ]);
  const { block } = quote;
  const incoming = raw(quote.incoming),
    returned = raw(quote.returned);
  console.log("Read-only quote · synthetic accounts · BSC block", block);
  console.log("USDT per ZEC", reference.price / 1e8, reference.venues);
  console.log(
    "Estimated wrapped ZEC",
    formatUnits(incoming, 8),
    "· estimated native return",
    formatUnits(returned, 8),
  );
  console.log(
    "Excludes Noir miner fee and BNB gas. This does not prove bridge settlement.",
  );
  ensure(
    BigInt(reference.price) * minimum * 40n >= principal,
    "Below the trial price floor. Stop.",
  );
}
check().catch(() => {
  console.error(
    "No eligible trial quote. Stop before funding and retry later.",
  );
  process.exitCode = 1;
});
