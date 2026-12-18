import { it, expect } from "vitest";
import * as fc from "fast-check";
import { formatUnits, zeroAddress } from "viem";
import {
  parse,
  unit,
  priceCeiling,
  seconds,
  sec,
  token,
  zat,
} from "../../src/domain/amount";
import { purchase, funding, decision, step } from "../../src/domain/order";
import {
  example,
  replay,
  scenarios,
  type Action,
} from "../../src/replay/model";
const t = replay(example("Limit met")).terms;
const ok = {
  q: token("47.113"),
  delivered: t.delivery,
  balance: token("250"),
  allowance: t.spend,
  simulated: true,
  now: 1n,
  bnb: 2n,
  gas: 1n,
  recipient: t.recipient,
  fresh: true,
  deposit: zat("0.1"),
  fee: 1000n,
  available: 11000000n,
  net: t.delivery,
};
it.each([
  ["47.113", "47", null],
  ["46.99", "47", "below minimum"],
  ["47", "47", null],
  ["46.999999999999999999", "47", "below minimum"],
  ["48", "47.76", null],
])("floor for %s", (q, m, reason) =>
  expect(decision(parse(q), t.floor, t.slip)).toEqual({
    min: parse(m!),
    reason,
  }),
);
it.each([
  [{}, "review purchase"],
  [{ immutable: token("46.87") }, "unsafe call"],
  [{ delivered: token("66.99") }, "short"],
  [{ delivered: token("82") }, "review purchase"],
  [{ delivered: 0n }, "short"],
  [{ balance: 1n }, "balance"],
  [{ allowance: 1n }, "reset"],
  [{ allowance: 0n }, "approve"],
  [{ bnb: 0n }, "gas"],
  [{ fresh: false }, "stale"],
  [{ recipient: zeroAddress }, "account changed"],
  [{ now: t.expiry }, "expired"],
  [{ simulated: false }, "simulation failed"],
  [{ routeMin: token("48") }, "below minimum"],
] as const)("purchase %o -> %s", (x, r) =>
  expect(purchase(t, { ...ok, ...x })).toBe(r),
);
it.each([
  [{}, "review funding"],
  [{ deposit: zat("0.10000001") }, "cap"],
  [{ available: ok.deposit }, "source funds"],
  [{ now: t.fundBy }, "deadline"],
  [{ net: t.spend - 1n }, "short"],
  [{ gas: t.gas + 1n }, "gas"],
] as const)("funding %o", (x, r) =>
  expect(funding(t, { ...ok, ...x })).toBe(r),
);
it.each([
  "",
  "1.",
  ".1",
  "0.000000001",
  "01",
  "+2",
  "-1",
  "1e3",
  "1,234",
  " 5",
  "0",
  "ZEC",
])("reject %s", (s) => expect(() => zat(s)).toThrow());
it("unit precision, inversion and monotonicity", () =>
  fc.assert(
    fc.property(
      fc.bigInt({ min: 1n, max: 2n ** 230n }),
      fc.bigInt({ min: 0n, max: 9999n }),
      (q, b) => {
        expect(parse(formatUnits(q, 18))).toBe(q);
        const m = decision(q, 1n, b).min;
        expect(
          m * 10000n >= q * (10000n - b) &&
            (m - 1n) * 10000n < q * (10000n - b),
        ).toBe(true);
        expect(decision(q + 1n, 1n, b).min >= m).toBe(true);
        expect(priceCeiling(q, t.floor) * t.floor <= q * unit).toBe(true);
        const d = decision(q, t.floor, b);
        if (!d.reason) expect(d.min >= t.floor && d.min <= q).toBe(true);
      },
    ),
  ));
it("rejects time unit confusion and invalid transitions", () => {
  expect(() => seconds(1800000000)).toThrow();
  expect(() => sec(1800000000000n)).toThrow();
  expect(() => step("uncertain", "confirm")).toThrow();
});
it.each(scenarios)("replay %s", (scenario) => {
  const events: Action[] = ["start", "confirm"];
  const r = example(scenario);
  for (let i = 0; i < 10; i++) {
    const s = replay({ ...r, events });
    if (s.phase === "settled") {
      expect(s.spent).toBe(t.spend);
      expect(s.received >= s.min).toBe(true);
      expect(s.balance).toBe(scenario === "Surplus" ? parse("15") : 0n);
      return;
    }
    if (["skipped", "short", "expired"].includes(s.phase)) {
      expect(s.requests).toBe(0);
      if (scenario === "Drops after approval")
        expect(s.allowance).toBe(t.spend);
      return;
    }
    events.push(
      ["funded", "purchaseReview"].includes(s.phase) ? "confirm" : "advance",
    );
  }
  expect(scenario).toBe("Unknown status");
});
