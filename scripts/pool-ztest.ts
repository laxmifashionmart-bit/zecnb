import { regtest } from "./pool-regtest";
regtest()
  .then(async (r) => {
    try {
      await (await r.deposit()).payout();
    } finally {
      await r.close();
    }
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
