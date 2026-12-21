import { getAddress, erc20Abi, type Hash } from "viem";
import {
  bindMarket,
  spender,
  approve,
  assertCall,
  checkPath,
  type Intent,
  type Path,
} from "../domain/market";
import { ensure, raw, seconds } from "../domain/amount";
import { USDT } from "../domain/registry";
import { advance } from "../domain/delivery";
import { proof } from "../domain/proof";
import {
  checkIndication,
  indicationSchema,
  offerSchema,
  validateOffer,
  type Offer,
} from "../domain/buy";
import type { Ticket, Result } from "../domain/pilot";
import { market, guard, prepare } from "./engine";
import { fresh, read, type RPC } from "./bsc";
import { deployment, funds } from "./routes";
import { codeAt } from "./asset";
import { canonical, flows } from "./settlement";
import { verify } from "./verify";

export const buying = () => process.env.ZECNB_ENABLE_ZEC_BUYS === "true";
const pathOf = ({ venue, path, fees }: Path) => ({ venue, path, fees });
export async function preflight(t: Intent, binding = 0n) {
  ensure(
    buying() && t.expiry > seconds(Date.now()) + 1800n,
    "Allow at least 30 minutes for settlement.",
  );
  return read(async (c) => {
    const s = await market(c, { ...t, routeMin: binding });
    ensure(
      s.state === "eligible" && s.best && s.simulation,
      "No eligible route at your minimum. Check the token, price and liquidity.",
    );
    ensure(
      s.wallet && s.wallet.bnb >= s.gas && t.gasCap >= s.gas,
      "Insufficient BNB or gas budget.",
    );
    guard(t, s);
    const q = indicationSchema.parse({
      route: pathOf(s.best),
      quote: String(s.best.q),
      min: String(s.min),
      block: String(s.blockNumber),
      gas: String(s.gas),
      impact: String(s.best.impact),
    });
    checkIndication(t, q, binding);
    return q;
  });
}

export async function nextBuy(
  c: RPC,
  t: Intent,
  ticket: Ticket,
  delivery: Result,
  paid: bigint,
  revoke?: Path,
) {
  const account = t.account;
  ensure(
    ticket.binding &&
      t.side === "buy" &&
      (t.source === "1click-transparent" || t.source === "1click-shielded"),
  );
  const [chain, latest, pending] = await Promise.all([
    c.getChainId(),
    c.getTransactionCount({ address: account, blockTag: "latest" }),
    c.getTransactionCount({ address: account, blockTag: "pending" }),
  ]);
  ensure(
    chain === 56 && pending === latest,
    "Wait for pending BSC transactions.",
  );
  const review = async () => {
    if (revoke) {
      checkPath(revoke, t.target, "buy");
      const block = await c.getBlock({ blockTag: "latest" });
      ensure(fresh(block.timestamp));
      const [balances, gasPrice] = await Promise.all([
        funds(c, block.number, account, revoke),
        c.getGasPrice(),
        deployment(c, block.number, revoke.venue),
        codeAt(c, USDT, block.number),
      ]);
      ensure(balances.allowance > 0n);
      const call = approve(account, revoke, 0n);
      const input = { account, to: call.to, data: call.data, value: 0n };
      const [{ data }, gas] = await Promise.all([
        c.call(input),
        c.estimateGas(input),
      ]);
      ensure(
        (!data || BigInt(data) === 1n) &&
          (gas * gasPrice * 125n) / 100n <= balances.bnb,
      );
      return {
        action: "revoke",
        call,
        gas,
        gasPrice,
        block: block.number,
        deadline: seconds(Date.now()) + 90n,
        route: { ...revoke, q: 1n },
        min: 1n,
      };
    }
    ensure(
      buying() &&
        delivery.verified &&
        delivery.recipient === account &&
        delivery.source &&
        delivery.delivered &&
        delivery.available &&
        delivery.minimum === ticket.minimum &&
        raw(delivery.delivered) >= raw(ticket.minimum) &&
        raw(delivery.available, true) >= t.spend,
      "Verified delivery or available USDT insufficient.",
    );
    let credit = advance(undefined, t, { op: "confirm funding" });
    credit = advance(credit, t, {
      op: "submitted",
      hash: ("0x" + delivery.source) as Hash,
    });
    credit = advance(credit, t, {
      op: "arrival",
      delivered: raw(delivery.delivered),
      balance: raw(delivery.available, true),
    });
    credit = advance(credit, t, {
      op: "reserve",
      balance: raw(delivery.available, true),
    });
    credit.gas = String(paid);
    return prepare(c, t, account, raw(ticket.binding!), false, credit);
  };
  const r = await review();
  const gas = (r.gas * 125n + 99n) / 100n;
  ensure(
    gas * r.gasPrice + paid <= t.gasCap &&
      gas * r.gasPrice <= (await c.getBalance({ address: account })),
    "BNB budget exceeded.",
  );
  const offer = offerSchema.parse({
    action: r.action,
    order: bindMarket(t).id,
    route: pathOf(r.route),
    quote: String(r.route.q),
    min: String(r.min),
    block: String(r.block),
    deadline: String(r.deadline),
    gas: String(gas),
    gasPrice: String(r.gasPrice),
    nonce: latest,
    to: r.call.to,
    data: r.call.data.toLowerCase(),
  });
  validateOffer(t, ticket, offer, paid);
  return offer;
}

// Recovery for legacy Noir approvals rejected before a wallet prompt.
// A nonce read alone cannot establish that an old signed transaction was
// never broadcast. The client also requires confirmation of the field error.
export async function checkUnusedApproval(
  c: RPC,
  t: Intent,
  ticket: Ticket,
  offer: Offer,
  paid: bigint,
) {
  ensure(offer.action === "approve", "Only an approval can be recovered.");
  const deadline = raw(offer.deadline);
  validateOffer(t, ticket, offer, paid, deadline - 90n);
  const [chain, final] = await Promise.all([
    c.getChainId(),
    c.getBlock({ blockTag: "finalized" }),
  ]);
  ensure(
    chain === 56 &&
      fresh(final.timestamp) &&
      final.number >= raw(offer.block) &&
      final.timestamp > deadline,
    "Wait for the original review to expire and BSC to finalize.",
  );
  const address = t.account;
  const allowance = {
    address: USDT,
    abi: erc20Abi,
    functionName: "allowance",
    args: [address, spender(offer.route)],
  } as const;
  const [confirmed, latest, pending, prior, current] = await Promise.all([
    c.getTransactionCount({ address, blockNumber: final.number }),
    c.getTransactionCount({ address, blockTag: "latest" }),
    c.getTransactionCount({ address, blockTag: "pending" }),
    c.readContract({ ...allowance, blockNumber: final.number }),
    c.readContract({ ...allowance, blockTag: "latest" }),
    codeAt(c, USDT, final.number),
  ]);
  ensure(
    confirmed === offer.nonce &&
      latest === confirmed &&
      pending === confirmed &&
      prior === 0n &&
      current === 0n,
    "Nonce or allowance changed. Keep this step pending and check the original transaction.",
  );
  return { unused: true, nonce: confirmed };
}

// A replacement must use the original nonce and exact protected calldata.
export async function reconcileBuy(
  c: RPC,
  t: Intent,
  ticket: Ticket,
  offer: Offer,
  hash: Hash,
  approval?: Hash,
) {
  const { tx, r, gas } = await canonical(c, hash);
  ensure(
    tx.to &&
      tx.value === 0n &&
      tx.chainId === 56 &&
      tx.nonce === offer.nonce &&
      r.blockNumber >= raw(offer.block) &&
      tx.hash === hash,
  );
  const expected = validateOffer(
    t,
    ticket,
    offer,
    0n,
    raw(offer.deadline) - 90n,
  );
  assertCall(
    {
      chainId: 56,
      account: getAddress(tx.from),
      to: getAddress(tx.to),
      data: tx.input,
      value: 0n,
    },
    expected,
  );
  const success = r.status === "success";
  if (offer.action !== "swap") {
    await Promise.all([
      deployment(c, r.blockNumber, offer.route.venue),
      codeAt(c, USDT, r.blockNumber),
    ]);
    if (success) {
      const actual = await c.readContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "allowance",
        args: [t.account, spender(offer.route)],
        blockNumber: r.blockNumber,
      });
      ensure(
        actual === (offer.action === "approve" ? t.spend : 0n),
        "Unexpected allowance",
      );
    }
    return { success, gas: String(gas) };
  }
  const got = flows(r.logs, t.target, t.account).incoming;
  const receipt = proof.parse({
    version: 2,
    mode: "public-bsc",
    chain: 56,
    side: "buy",
    target: t.target,
    decimals: t.decimals,
    code: t.code,
    implementation: t.implementation,
    recipient: t.account,
    spend: String(t.spend),
    floor: String(t.floor),
    minimum: offer.min,
    quote: offer.quote,
    slip: Number(t.slip),
    routeFloor: ticket.binding,
    deadline: offer.deadline,
    expiry: String(t.expiry),
    ...offer.route,
    received: String(got),
    purchase: hash,
    approval,
    status: success ? "completed" : "reverted",
    gasWei: String(gas),
  });
  await verify(c, receipt);
  return { success, gas: String(gas), receipt };
}
