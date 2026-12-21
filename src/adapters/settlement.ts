import { historical } from "./archive";
import {
  decodeEventLog,
  decodeFunctionData,
  erc20Abi,
  getAddress,
  type Address,
  type Hash,
  type Log,
  isAddressEqual,
} from "viem";
import { USDT, CAKE, router, abi, paths } from "../domain/registry";
import { ensure, raw } from "../domain/amount";
import { type Evidence } from "../domain/evidence";
import { type RPC, balance, settlementBalance } from "./bsc";
export function flows(logs: Log[], asset: Address, owner: Address) {
  const seen = new Set<string>();
  let incoming = 0n,
    outgoing = 0n,
    count = 0;
  for (const log of logs) {
    if (
      !isAddressEqual(log.address, asset) ||
      log.topics[0] !==
        "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
    )
      continue;
    ensure(
      !log.removed && log.transactionHash && log.logIndex !== null,
      "Missing log position",
    );
    const key = "56:" + log.transactionHash + ":" + log.logIndex;
    ensure(!seen.has(key), "Duplicate log");
    seen.add(key);
    const { args } = decodeEventLog({
      abi: erc20Abi,
      eventName: "Transfer",
      data: log.data,
      topics: log.topics,
    });
    if (isAddressEqual(args.to, owner)) {
      incoming += args.value;
      count++;
    }
    if (isAddressEqual(args.from, owner)) outgoing += args.value;
  }
  return { incoming, outgoing, count };
}
export async function canonical(c: RPC, hash: Hash) {
  const [id, tx, r, final] = await Promise.all([
    c.getChainId(),
    c.getTransaction({ hash }),
    c.getTransactionReceipt({ hash }),
    c.getBlock({ blockTag: "finalized" }),
  ]);
  ensure(
    id === 56 &&
      final.number >= r.blockNumber &&
      tx.blockHash === r.blockHash &&
      tx.hash === r.transactionHash,
    "Not finalized",
  );
  const block = await c.getBlock({ blockNumber: r.blockNumber });
  ensure(
    block.hash === r.blockHash &&
      block.transactions.includes(hash) &&
      r.logs.every(
        (l) => l.transactionHash === hash && l.blockHash === block.hash,
      ),
    "Reorg or inconsistent receipt",
  );
  return { tx, r, block, gas: r.gasUsed * r.effectiveGasPrice };
}
export interface DeliveryProof {
  source: string;
  reference: string;
  recipient: Address;
  destination: Hash[];
  amount: bigint;
}
export async function delivery(
  c: RPC,
  expected: Omit<DeliveryProof, "destination" | "amount"> & {
    firstBlock: bigint;
    spend: bigint;
  },
  proof: DeliveryProof,
  used: Set<string>,
  confirmDelta = false,
) {
  ensure(
    proof.source === expected.source &&
      proof.reference === expected.reference &&
      proof.recipient === expected.recipient,
  );
  ensure(proof.destination.length > 0 && proof.destination.length <= 8);
  const ids = new Set(proof.destination.map((h) => h.toLowerCase()));
  ensure(
    ids.size === proof.destination.length &&
      [...ids].every((h) => !used.has(h)),
    "Reused deposit",
  );
  let delivered = 0n;
  for (const h of proof.destination) {
    const { r, block } = await canonical(c, h);
    ensure(
      r.status === "success" && r.blockNumber >= expected.firstBlock,
      "Old or failed delivery",
    );
    const f = flows(r.logs, USDT, proof.recipient);
    ensure(f.count === 1 && f.outgoing === 0n, "Ambiguous credit");
    if (confirmDelta) {
      const { codeAt } = await import("./asset");
      const [pre, post] = await historical(c, block, async (reader) => {
        const usdt = (blockNumber: bigint) =>
          reader.readContract({
            address: USDT,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [proof.recipient],
            blockNumber,
          });
        return Promise.all([
          usdt(r.blockNumber - 1n),
          usdt(r.blockNumber),
          codeAt(reader, USDT, r.blockNumber),
        ]);
      });
      ensure(post - pre === f.incoming, "Ambiguous delivery balance change");
    }
    delivered += f.incoming;
  }
  ensure(delivered === proof.amount, "Provider mismatch");
  const wallet = await settlementBalance(c, expected.recipient);
  ids.forEach((h) => used.add(h));
  return {
    delivered,
    wallet,
    covered: delivered >= expected.spend && wallet.usdt >= expected.spend,
  };
}
export async function verifyPublic(c: RPC, e: Evidence) {
  const owner = getAddress(e.recipient),
    hash = e.purchase.toLowerCase() as Hash;
  const { tx, r, block, gas } = await canonical(c, hash);
  ensure(
    tx.to === router &&
      tx.from === owner &&
      tx.value === 0n &&
      tx.chainId === 56,
    "Unexpected transaction",
  );
  const d = decodeFunctionData({ abi, data: tx.input });
  ensure(d.functionName === "swapExactTokensForTokens");
  const [spend, min, path, to, deadline] = d.args;
  ensure(
    spend === raw(e.spend) &&
      min === raw(e.minimum) &&
      min >= raw(e.floor) &&
      deadline === raw(e.deadline) &&
      path.join() === paths[e.path].join() &&
      to === owner,
  );
  if (r.status !== "success")
    return "Purchase reverted. Gas " + gas + " wei. No verified fill.";
  ensure(block.timestamp <= deadline);
  const debits = flows(r.logs, USDT, owner),
    credits = flows(r.logs, CAKE, owner);
  ensure(
    debits.outgoing === spend &&
      debits.incoming === 0n &&
      credits.count === 1 &&
      credits.outgoing === 0n &&
      credits.incoming === raw(e.received) &&
      credits.incoming >= min,
  );
  const [pre, post] = await historical(c, block, (reader) =>
    Promise.all([
      balance(reader, owner, r.blockNumber - 1n),
      balance(reader, owner, r.blockNumber),
    ]),
  );
  ensure(
    pre.usdt - post.usdt === spend && post.cake - pre.cake === credits.incoming,
    "Disputed block balance changes",
  );
  let result =
    "Finalized BSC purchase at block " +
    r.blockNumber +
    ". Calldata, transfers and balance changes match. Gas " +
    gas +
    " wei.";
  if (e.approval) {
    const a = await canonical(c, e.approval.toLowerCase() as Hash);
    ensure(
      a.tx.from === owner &&
        a.tx.to === USDT &&
        a.r.status === "success" &&
        a.r.blockNumber < r.blockNumber,
    );
    const x = decodeFunctionData({ abi: erc20Abi, data: a.tx.input });
    ensure(
      x.functionName === "approve" &&
        x.args[0] === router &&
        x.args[1] === spend,
    );
    result += " Exact approval confirmed.";
  }
  if (e.delivery) {
    const f = await canonical(c, e.delivery.toLowerCase() as Hash);
    const v = flows(f.r.logs, USDT, owner);
    ensure(
      f.r.status === "success" &&
        f.r.blockNumber < r.blockNumber &&
        v.incoming >= spend &&
        !v.outgoing &&
        v.count === 1,
    );
    result +=
      " Earlier USDT credit confirmed. Attribution to this order is unproven.";
  }
  return (
    result +
    " ZEC origin, provider, and original user minimum are not independently proven."
  );
}
