import { isAddressEqual, type Address } from "viem";
import { ensure } from "../domain/amount";
import { historical } from "./archive";
import type { RPC } from "./bsc";
import { canonical, type DeliveryProof } from "./settlement";

// Read destination hashes from the status bound to the signed 1Click quote. Native BNB
// has no ERC-20 Transfer log. Check the entire credit at the finalized block
// and the payment target (direct send or recipient named in a contract call).
// No purchase authorization is ever derived from this balance check.
export async function gasDelivery(
  c: RPC,
  proof: DeliveryProof,
  recipient: Address,
  firstBlock: bigint,
  minimum: bigint,
) {
  ensure(
    proof.recipient === recipient &&
      proof.amount >= minimum &&
      minimum > 0n &&
      proof.destination.length > 0 &&
      proof.destination.length <= 8,
    "Wrong BNB payment",
  );
  const blocks = new Set<string>();
  let delivered = 0n;
  for (const hash of proof.destination) {
    const { tx, r, block } = await canonical(c, hash);
    ensure(
      r.status === "success" &&
        r.transactionHash === hash &&
        r.blockNumber > firstBlock &&
        !blocks.has(String(r.blockNumber)) &&
        tx.to &&
        !isAddressEqual(tx.from, recipient),
      "Ambiguous BNB payment",
    );
    blocks.add(String(r.blockNumber));
    const to = tx.to;
    const direct = isAddressEqual(to, recipient);
    const [before, after, code] = await historical(c, block, (reader) =>
      Promise.all([
        reader.getBalance({
          address: recipient,
          blockNumber: r.blockNumber - 1n,
        }),
        reader.getBalance({ address: recipient, blockNumber: r.blockNumber }),
        direct
          ? undefined
          : reader.getCode({ address: to, blockNumber: r.blockNumber }),
      ]),
    );
    const delta = after - before;
    ensure(
      delta > 0n &&
        (direct
          ? tx.value === delta
          : code &&
            code !== "0x" &&
            tx.input.toLowerCase().includes(recipient.slice(2).toLowerCase())),
      "Unmatched BNB recipient or credit",
    );
    delivered += delta;
  }
  ensure(delivered === proof.amount, "Unexpected BNB balance change");
  const available = await c.getBalance({
    address: recipient,
    blockTag: "finalized",
  });
  return {
    blocks: Array.from(blocks),
    delivered: String(delivered),
    available: String(available),
  };
}
