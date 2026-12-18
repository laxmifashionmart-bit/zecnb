import type { OneClickQuoteResponse } from "@defuse-protocol/one-click-sdk-typescript";
import { ensure, json, parse, raw } from "../domain/amount";
import { bindMarket, type Intent } from "../domain/market";
import { USDT } from "../domain/registry";
import { type Credit, advance } from "../domain/delivery";
import { type RPC } from "./bsc";
import {
  type RequestPlan,
  catalog,
  signed,
  confirmBudget,
  request,
  track,
} from "./funding";
import { guard, market, prepare, type Snapshot } from "./engine";
import type { Noir } from "./wallet";

// Validation only. This adapter cannot create an address or submit a transaction.
export async function reviewConversion(
  c: RPC,
  t: Intent,
  previous: Snapshot,
  wallet: Noir,
  plan: RequestPlan,
  response: OneClickQuoteResponse,
  seen: Set<string>,
  accepted: boolean,
) {
  const order = bindMarket(t);
  ensure(
    accepted &&
      t.source === "1click-transparent" &&
      plan.recipient === t.account &&
      plan.refund === wallet.refund &&
      raw(plan.cap) === t.depositCap &&
      BigInt(plan.slip) === t.slip,
  );
  ensure(
    plan.exactInput
      ? raw(plan.amount) === t.depositCap
      : raw(plan.amount) === t.spend,
  );
  const deposit = response.quote.depositAddress;
  ensure(
    deposit && !response.quoteRequest.dry && response.correlationId,
    "No payable deposit",
  );
  const expected = request(plan, await catalog(), false);
  const offer = signed(response, expected, plan.cap, new Set(seen));
  const cost = await wallet.fee(deposit, "standard", "transparent");
  const [balance, latest] = await Promise.all([wallet.current(), market(c, t)]);
  guard(t, latest);
  ensure(
    previous.account === t.account &&
      previous.asset.address === t.target &&
      previous.state === "eligible" &&
      previous.min === latest.min &&
      json(previous.best) === json(latest.best) &&
      previous.gas === latest.gas,
    "Market changed. Review again",
  );
  const checked = confirmBudget(
    t,
    offer,
    { ...cost, transparent: parse(balance.transparent, 8, true) },
    accepted,
  );
  signed(response, expected, plan.cap, seen);
  return {
    ...checked,
    fee: cost.fee,
    reference: response.correlationId,
    firstBlock: latest.blockNumber,
    order: order.id,
    expires: offer.expires,
  };
}
export async function recheckArrival(
  c: RPC,
  t: Intent,
  credit: Credit,
  original: {
    reference: string;
    source: string;
    signature: string;
    deposit: string;
    firstBlock: bigint;
  },
) {
  ensure(
    t.source === "1click-transparent" &&
      credit.phase === "funding pending" &&
      credit.terms === bindMarket(t).id &&
      credit.hash === original.source.toLowerCase(),
  );
  const result = await track(original.deposit, original.signature, {
    source: original.source,
    reference: original.reference,
    firstBlock: String(original.firstBlock),
    recipient: t.account,
    spend: String(t.spend),
  });
  if (
    !result.verified ||
    result.delivered === undefined ||
    result.available === undefined
  )
    return { credit, status: result.providerReported };
  const arrived = advance(credit, t, {
    op: "arrival",
    delivered: result.delivered,
    balance: result.available,
  });
  if (t.target === USDT || !result.covered)
    return {
      credit: arrived,
      status: result.covered ? "Funding complete" : "Short arrival",
      available: result.available,
    };
  return repriceCredit(c, t, arrived, result.available);
}
export async function repriceCredit(
  c: RPC,
  t: Intent,
  current: Credit,
  balance: bigint,
) {
  const reserved = advance(current, t, { op: "reserve", balance });
  try {
    const review = await prepare(c, t, t.account, 0n, false, reserved);
    return { status: "Explicit review required", credit: reserved, review };
  } catch {
    return {
      status: "Purchase skipped. Check again or keep USDT.",
      credit: advance(reserved, t, { op: "hold" }),
      available: balance,
    };
  }
}
