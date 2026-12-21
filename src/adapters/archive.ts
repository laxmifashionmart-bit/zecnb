import { type Hash } from "viem";
import { ensure } from "../domain/amount";
import { client, type RPC } from "./bsc";

export class HistoryUnavailable extends Error {
  constructor() {
    super("BSC historical state unavailable");
  }
}

// viem wraps RPC errors differently for eth_call and eth_getCode. Only retry
// unavailable state or transport failures, never a completed validation.
function unavailable(error: unknown) {
  return (
    error instanceof Error &&
    (/missing trie node|archive (requests?|node|access)|historical state|state is not available|state unavailable|pruned|rate limit|too many requests|timed out|HTTP request failed/i.test(
      error.message,
    ) ||
      /^(HttpRequestError|TimeoutError|BlockNotFoundError)$/.test(error.name))
  );
}

type Anchor = { number: bigint; hash: Hash; parentHash: Hash };

export async function historical<T>(
  primary: RPC,
  block: Anchor,
  readState: (reader: RPC) => Promise<T>,
): Promise<T> {
  try {
    return await readState(primary);
  } catch (error) {
    if (!unavailable(error)) throw error;
  }

  const archives = process.env.BSC_ARCHIVE_RPC_URL
    ? [process.env.BSC_ARCHIVE_RPC_URL]
    : ["https://bsc-mainnet.public.blastapi.io", "https://56.rpc.thirdweb.com"];
  for (const url of archives) {
    const reader = client(url, 4000);
    try {
      const [chain, header] = await Promise.all([
        reader.getChainId(),
        reader.getBlock({ blockNumber: block.number }),
      ]);
      // Both state heights (N and N-1) must belong to the finalized receipt's chain.
      ensure(
        chain === 56 &&
          header.number === block.number &&
          header.hash === block.hash &&
          header.parentHash === block.parentHash,
        "Inconsistent archive block",
      );
      return await readState(reader);
    } catch (error) {
      if (!unavailable(error)) throw error;
    }
  }
  throw new HistoryUnavailable();
}
