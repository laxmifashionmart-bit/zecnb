import { isHash } from "viem";
import { ensure, json, raw } from "@/domain/amount";
import { type Result, type Saved, savedSchema } from "@/domain/pilot";
import { pilotKey, recoverPilot, used } from "./pilot";
import { seal, unlock } from "./vault";

const prefix = "zecnb:completed:1:";
const keyPattern = /^zecnb:completed:1:\d{13}:[a-f0-9-]{36}$/;
export function listArchives() {
  return Object.keys(localStorage)
    .filter((k) => keyPattern.test(k))
    .sort()
    .reverse();
}

function complete(record: Saved) {
  return (
    !!record.source &&
    !record.purchase?.pending &&
    !record.purchase?.approved &&
    (!record.auth.terms.buy || record.purchase?.receipt?.status === "completed")
  );
}
export type Archived = Saved & {
  delivery: { amount: string; hashes: string[] };
};
export async function readArchive(
  key: string,
  password: string,
): Promise<Archived> {
  ensure(keyPattern.test(key));
  const box = localStorage.getItem(key);
  ensure(box);
  const { record, delivery } = JSON.parse(await unlock(box, password));
  const saved = savedSchema.parse(record);
  ensure(
    complete(saved) &&
      raw(delivery.amount) >= raw(saved.ticket.minimum) &&
      Array.isArray(delivery.hashes) &&
      delivery.hashes.length > 0 &&
      delivery.hashes.length <= 8 &&
      delivery.hashes.every((v: unknown) => typeof v === "string" && isHash(v)),
  );
  return {
    ...saved,
    delivery: { amount: delivery.amount, hashes: delivery.hashes },
  };
}
export function removeArchive(key: string) {
  ensure(keyPattern.test(key));
  localStorage.removeItem(key);
}

// A completed, read-only entry can never replace the active order or be used
// to initiate a new payment. Keep the original deposit reuse marker intact.
export async function archiveCompleted(
  record: Saved,
  result: Result,
  password: string,
) {
  ensure(
    result.verified &&
      result.status === "SUCCESS" &&
      result.minimum === record.ticket.minimum &&
      result.delivered &&
      result.source &&
      result.source === record.source &&
      result.recipient === record.auth.terms.recipient &&
      raw(result.delivered) >= raw(record.ticket.minimum) &&
      result.destination?.length &&
      result.destination.length <= 8 &&
      result.destination.every((h) => isHash(h)) &&
      complete(record),
    "Order changed. Verify settlement first.",
  );
  const archived = await seal(
    json({
      record,
      delivery: { amount: result.delivered, hashes: result.destination },
    }),
    password,
  );
  ensure(archived.length <= 32768);
  await navigator.locks.request(
    pilotKey,
    { ifAvailable: true },
    async (held) => {
      const prior = localStorage.getItem(pilotKey);
      ensure(
        held &&
          prior &&
          json(await recoverPilot(password)) ===
            json(savedSchema.parse(record)) &&
          localStorage.getItem(pilotKey) === prior &&
          localStorage.getItem(used(record.ticket.deposit)),
        "Order changed in another tab.",
      );
      const key = prefix + Date.now() + ":" + crypto.randomUUID();
      localStorage.setItem(key, archived);
      ensure(
        localStorage.getItem(key) === archived &&
          localStorage.getItem(pilotKey) === prior,
        "Unable to save local history.",
      );
      localStorage.removeItem(pilotKey);
    },
  );
}
