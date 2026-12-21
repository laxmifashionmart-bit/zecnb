import { historical } from "./archive";
import { type Hash, erc20Abi, getAddress } from "viem";
import { ensure, raw } from "../domain/amount";
import { assertCall, swap, approve, spender } from "../domain/market";
import { type Proof, validateProof } from "../domain/proof";
import { type Evidence } from "../domain/evidence";
import { type RPC } from "./bsc";
import { metadata, codeAt } from "./asset";
import { canonical, flows, verifyPublic } from "./settlement";
import { deployment } from "./routes";
export async function verify(c: RPC, p: Proof | Evidence) {
  if (p.version === 1) return verifyPublic(c, p);
  validateProof(p);
  const owner = p.recipient,
    input = p.path[0],
    out = p.path.at(-1)!,
    amount = raw(p.spend);
  const { tx, r, block, gas } = await canonical(
    c,
    p.purchase.toLowerCase() as Hash,
  );
  const matches = (t: typeof tx, call: ReturnType<typeof swap>) => {
    ensure(t.to && t.chainId === 56 && t.value === 0n);
    assertCall(
      {
        chainId: 56,
        account: getAddress(t.from),
        to: getAddress(t.to),
        data: t.input,
        value: 0n,
      },
      call,
    );
  };
  matches(tx, swap(owner, p, amount, raw(p.minimum), raw(p.deadline)));
  ensure(
    gas === raw(p.gasWei) &&
      (r.status === "success") === (p.status === "completed"),
  );
  const state = async (reader: RPC, blockNumber: bigint) => {
    const { asset } = await metadata(reader, p.target, blockNumber, owner);
    ensure(
      asset.decimals === p.decimals &&
        asset.code === p.code &&
        asset.implementation === p.implementation,
    );
    const cfg = { abi: erc20Abi, blockNumber };
    const bal = (address: typeof owner) =>
      reader.readContract({
        ...cfg,
        address,
        functionName: "balanceOf",
        args: [owner],
      });
    const [a, b, allowance] = await Promise.all([
      bal(input),
      bal(out),
      reader.readContract({
        ...cfg,
        address: input,
        functionName: "allowance",
        args: [owner, spender(p)],
      }),
      deployment(reader, blockNumber, p.venue),
      ...p.path.map((a) => codeAt(reader, a, blockNumber)),
    ]);
    return { a, b, allowance };
  };
  const [pre, post] = await historical(c, block, (reader) =>
    Promise.all([
      state(reader, r.blockNumber - 1n),
      state(reader, r.blockNumber),
    ]),
  );
  ensure(pre.allowance === amount, "No exact approval before swap");
  let fees = gas;
  if (p.approval) {
    const a = await canonical(c, p.approval.toLowerCase() as Hash);
    ensure(a.r.status === "success" && a.r.blockNumber < r.blockNumber);
    matches(a.tx, approve(owner, p, amount));
    fees += a.gas;
  }
  if (r.status === "reverted") {
    ensure(pre.a === post.a && pre.b === post.b);
    return "Finalized revert. Input unchanged. Gas " + fees + " wei.";
  }
  const f = flows(r.logs, input, owner),
    g = flows(r.logs, out, owner),
    net = raw(p.received);
  ensure(
    block.timestamp <= raw(p.deadline) &&
      pre.a - post.a === amount &&
      post.b - pre.b === net &&
      post.allowance === 0n &&
      f.outgoing === amount &&
      !f.incoming &&
      g.count === 1 &&
      g.incoming === net &&
      !g.outgoing,
    "Disputed token deltas",
  );
  return (
    "Finalized BSC " +
    p.side +
    " at block " +
    block.number +
    " · " +
    p.target +
    " · " +
    net +
    " raw units received. " +
    p.venue +
    " calldata, minimum and balances match. Gas " +
    fees +
    " wei including supplied approval. Original intent, price and ZEC funding remain unproven."
  );
}
