import { z } from "zod";
import { bind, decision, step, type Phase, type Event } from "../domain/order";
import { bps, sec, token, wei, zat, ensure } from "../domain/amount";
import { CAKE, USDT, registry } from "../domain/registry";
export const scenarios = [
  "Limit met",
  "Market drops",
  "Drops after approval",
  "Partial delivery",
  "Wallet timeout",
  "Unknown status",
  "Expired",
  "Surplus",
] as const;
export type Scenario = (typeof scenarios)[number];
const actions = [
  "start",
  "confirm",
  "advance",
  "cancel",
  "hold",
  "revoke",
  "refresh",
] as const;
export type Action = (typeof actions)[number];
export const record = z
  .object({
    id: z.uuid(),
    previous: z.uuid().optional(),
    scenario: z.enum(scenarios),
    minimum: z.string().max(80),
    created: z.number().int().positive(),
    events: z.array(z.enum(actions)).max(150),
  })
  .strict();
export type RecordData = z.infer<typeof record>;
export const marker = "Simulation · no funds move";
export const example = (
  scenario: Scenario,
  minimum = "47",
  previous?: string,
): RecordData => ({
  id: crypto.randomUUID(),
  scenario,
  minimum,
  created: Date.now(),
  events: [],
  previous,
});
export function replay(data: RecordData) {
  const r = record.parse(data);
  const start = 1800000000n;
  const plan = bind({
    version: 1,
    mode: "simulation",
    provider: "replay",
    source: "fixture",
    funding: "shielded",
    chain: 56,
    recipient: "0x0000000000000000000000000000000000000001",
    input: USDT,
    output: CAKE,
    registry,
    depositCap: zat("0.10"),
    delivery: token("67"),
    spend: token("67"),
    floor: token(r.minimum),
    slip: bps("50"),
    gas: wei("0.002"),
    expiry: sec(start + 1800n),
    fundBy: sec(start + 900n),
  });
  const t = plan.terms;
  let phase: Phase = "preview",
    time = start,
    requests = 0,
    allowance = 0n,
    delivered = 0n,
    spent = 0n,
    received = 0n,
    q: bigint = token("47.113"),
    gas = 0n,
    debited = 0n;
  const log: { phase: Phase; elapsed: number; op: string }[] = [];
  const scenario = r.scenario;
  const move = (from: Phase, event: Event) => {
    const next = step(from, event);
    log.push({
      phase: next,
      elapsed: Number(time - start),
      op: "demo-" + (log.length + 1),
    });
    return next;
  };
  const evaluate = () => {
    q = token(
      scenario === "Market drops" ||
        (scenario === "Drops after approval" && allowance > 0n)
        ? "46.99"
        : "47.113",
    );
    if (time >= t.expiry) return move("funded", "expire");
    if (decision(q, t.floor, t.slip).reason) return move("funded", "skip");
    return "funded" as const;
  };
  for (const action of r.events) {
    time += 5n;
    const s = phase as Phase;
    if (action === "revoke") {
      ensure(allowance > 0n && ["skipped", "held", "funded"].includes(s));
      allowance = 0n;
      gas += wei("0.00001");
      continue;
    }
    if (action === "hold") {
      phase = move(s, "hold");
      continue;
    }
    if (action === "cancel") {
      phase = move(s, "cancel");
      continue;
    }
    if (action === "refresh") {
      phase = move(s, "refresh");
      phase = evaluate();
      continue;
    }
    if (action === "start") {
      ensure(s === "preview" && !decision(q, t.floor, t.slip).reason);
      phase = move(s, "review");
      continue;
    }
    if (action === "confirm") {
      if (s === "fundingReview") {
        phase = move(s, scenario === "Wallet timeout" ? "timeout" : "confirm");
        if (phase === "pending") debited = zat("0.09501");
      } else if (s === "purchaseReview") {
        ensure(
          delivered >= t.spend &&
            allowance >= t.spend &&
            time < t.expiry &&
            !decision(q, t.floor, t.slip).reason,
        );
        phase = move(s, "confirm");
        requests++;
      } else if (s === "funded") {
        ensure(time < t.expiry);
        phase = move(s, allowance >= t.spend ? "review" : "approve");
      } else throw Error("Unexpected confirmation");
      continue;
    }
    ensure(action === "advance");
    switch (s) {
      case "uncertain":
        phase = move(s, "found");
        debited = zat("0.09501");
        break;
      case "pending":
        time += 180n;
        phase = move(s, scenario === "Unknown status" ? "unknown" : "match");
        break;
      case "verifying":
        time += scenario === "Expired" ? 1800n : 25n;
        delivered = token(
          scenario === "Partial delivery"
            ? "66.99"
            : scenario === "Surplus"
              ? "82"
              : "67",
        );
        phase = move(s, delivered < t.delivery ? "partial" : "final");
        if (phase === "funded") phase = evaluate();
        break;
      case "approving":
        allowance = t.spend;
        gas += wei("0.00001");
        phase = move(s, "confirmed");
        phase = evaluate();
        break;
      case "submitted":
        phase = move(s, "final");
        spent = t.spend;
        received = q;
        allowance = 0n;
        gas += wei("0.000035");
        break;
      default:
        throw Error("Not pending");
    }
  }
  return {
    ...plan,
    phase: phase as Phase,
    time,
    requests,
    allowance,
    delivered,
    spent,
    received,
    balance: delivered - spent,
    q,
    gas,
    debited,
    log,
    elapsed: Number(time - start),
    min: decision(q, t.floor, t.slip).min,
  };
}
export type Replay = ReturnType<typeof replay>;
export function redact(r: RecordData) {
  const s = replay(r);
  return {
    version: 1,
    mode: marker,
    scenario: r.scenario,
    minimum: r.minimum,
    events: r.events,
    phase: s.phase,
    quote: String(s.q),
    required: String(s.min),
    spent: String(s.spent),
    received: String(s.received),
    remaining: String(s.balance),
    requests: s.requests,
    gas: String(s.gas),
    elapsed: s.elapsed,
    limits:
      "Synthetic arithmetic only. No chain evidence or proof of original intent.",
  };
}
