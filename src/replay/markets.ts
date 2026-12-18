import { getAddress, formatUnits } from "viem";
import { z } from "zod";
import { decision } from "../domain/order";
import { USDT, WBNB } from "../domain/registry";
import { ensure, parse, json } from "../domain/amount";
import { marker } from "./model";

export const choices = [
  "Unlisted token",
  "Funding only",
  "Price drop",
  "Unavailable market",
  "Sell holding",
] as const;
const input = z.object({
  scenario: z.enum(choices),
  step: z.number().int().min(0).max(4),
});
export type DemoInput = z.infer<typeof input>;
export function scenario(inputValue: DemoInput) {
  const { scenario, step } = input.parse(inputValue);
  const sell = scenario === "Sell holding",
    drop = scenario === "Price drop",
    only = scenario === "Funding only",
    blocked = scenario === "Unavailable market";
  const token = only
    ? USDT
    : getAddress(
        blocked
          ? "0x3333333333333333333333333333333333333333"
          : "0x2222222222222222222222222222222222222222",
      );
  const decimals = only ? 18 : 6,
    d = sell ? 18 : decimals;
  const spend = sell ? parse("2.12", 6) : parse("25", 18),
    floor = only ? spend : parse(sell ? "24" : "2.12", d);
  const q = blocked
    ? 0n
    : only
      ? spend
      : parse(sell ? "24.76" : drop && step >= 2 ? "2.119999" : "2.123456", d);
  const check = q ? decision(q, floor, 50n) : null;
  const stages = blocked
    ? ["No supported route yet"]
    : sell
      ? [
          "Review holding",
          "Review exact approval",
          "Review sale",
          "Sale complete",
        ]
      : [
          "Review funding",
          "Verify delivery",
          ...(only
            ? ["USDT kept"]
            : drop
              ? ["Purchase skipped"]
              : [
                  "Review exact approval",
                  "Review purchase",
                  "Purchase complete",
                ]),
        ];
  ensure(step < stages.length);
  const complete = step === stages.length - 1;
  const traded = complete && !drop && !only && !blocked;
  const path =
    only || blocked ? [] : sell ? [token, WBNB, USDT] : [USDT, WBNB, token];
  const received = traded || (only && complete) ? q : 0n;
  const details = {
    version: 2,
    mode: marker,
    scenario,
    step,
    phase: stages[step],
    chain: 56,
    token,
    decimals,
    side: sell ? "sell" : "buy",
    path,
    fees: path.length ? [2500, 2500] : [],
    venue: path.length ? "V2" : null,
    spend,
    quote: q,
    floor,
    minimum: check?.min ?? null,
    received,
    usdt: sell ? received : step >= 2 && !traded ? spend : 0n,
    gas: traded
      ? parse("0.00002", 18)
      : step >= (sell ? 2 : 3)
        ? parse("0.000005", 18)
        : 0n,
    deposit: !sell && step >= 1 ? parse("0.04", 8) : 0n,
    zecFee: !sell && step >= 1 ? 1000n : 0n,
    fundingRequests: !sell && step >= 1 ? 1 : 0,
    swapRequests: traded ? 1 : 0,
  };
  ensure(!traded || (check && !check.reason));
  return {
    details,
    complete,
    sell,
    out: sell || only ? "USDT" : "IRIS",
    format: (amount: bigint) => formatUnits(amount, d),
  };
}
export function verifyScenario(value: unknown) {
  const x = scenario(input.parse(value));
  const data = value as Record<string, unknown>;
  ensure(
    Object.keys(data).length === Object.keys(x.details).length &&
      Object.entries(x.details).every(([k, v]) => json(v) === json(data[k])),
    "Altered simulation",
  );
  return (
    marker +
    " · " +
    x.details.phase +
    " · Synthetic arithmetic and transitions match."
  );
}
