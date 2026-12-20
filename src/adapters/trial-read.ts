import { BaseError, createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import { trialRpc } from "../domain/trial-rpc";
import { ensure } from "../domain/amount";

function reader(endpoint: string) {
  return createPublicClient({
    chain: bsc,
    cacheTime: 0,
    transport: http(endpoint, {
      batch: { wait: 5, batchSize: 12 },
      timeout: 9000,
      retryCount: 0,
      fetchOptions: {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
      },
    }),
  });
}
export type TrialReader = ReturnType<typeof reader>;

// Retry a whole read on one provider. Never mix state from different RPCs,
// retry signing, or accept another result after an identity check fails.
export async function readTrial<T>(
  stage: string,
  task: (c: TrialReader) => Promise<T>,
): Promise<T> {
  for (const url of trialRpc) {
    const c = reader(url);
    try {
      ensure(
        (await c.getChainId()) === 56,
        "BSC RPC returned the wrong network. Stop.",
      );
      return await task(c);
    } catch (e) {
      if (!(e instanceof BaseError)) throw e;
      if (
        e.walk(
          (cause) =>
            cause instanceof Error &&
            [
              "ExecutionRevertedError",
              "ContractFunctionRevertedError",
            ].includes(cause.name),
        ) instanceof Error ||
        /revert/i.test(e.shortMessage)
      )
        throw Error(
          stage + " reverted on BSC. Refresh balances and loan terms.",
        );
    }
  }
  throw Error(
    stage + " failed on both BSC RPCs. Check connectivity and retry the read.",
  );
}
