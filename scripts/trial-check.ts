// Read-only mainnet route check. Skip registration and never print a deposit address.
import { formatUnits, toHex } from "viem";
import { z } from "zod";
import { omniRequest } from "../src/adapters/omni";
import { marketQuote } from "../src/adapters/pool-market";
import { zAddress } from "../src/domain/vault";
import { raw, ensure } from "../src/domain/amount";
import { deposit, minimum, principal } from "../src/domain/trial";
async function check() {
  const [quote, reference] = await Promise.all([
    omniRequest(
      {
        action: "quote",
        direction: "in",
        amount: String(deposit),
        account: toHex(1, { size: 20 }),
        refund: zAddress(toHex(1, { size: 20 }), "return"),
      },
      true,
    ),
    marketQuote(),
  ]);
  const { relay, depositFee, gas, protocol, block } = z
    .object({
      relay: z.string(),
      depositFee: z.string(),
      gas: z.string(),
      protocol: z.string(),
      block: z.string(),
      to: z.string().length(35),
    })
    .parse(quote);
  const incoming = deposit - raw(depositFee) - raw(relay);
  const returned = incoming - raw(gas) - raw(protocol);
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
