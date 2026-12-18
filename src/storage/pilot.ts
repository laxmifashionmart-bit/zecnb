import { keccak256, toHex } from "viem";
import { ensure, json } from "@/domain/amount";
import { savedSchema, type Saved } from "@/domain/pilot";
import { seal, unlock } from "./vault";

// Keep only static order history. The full quote and the password never go to storage.
export const pilotKey = "zecnb:funding:mainnet:1";
export function used(deposit: string) {
  return pilotKey + ":" + keccak256(toHex(deposit));
}
export async function recoverPilot(password: string) {
  const box = localStorage.getItem(pilotKey);
  ensure(box, "No saved funding record.");
  return savedSchema.parse(JSON.parse(await unlock(box, password)));
}
export async function markAttempt(record: Saved, password: string) {
  ensure(
    !localStorage.getItem(pilotKey) &&
      !localStorage.getItem(used(record.ticket.deposit)),
    "A funding request already exists. Check your wallet.",
  );
  const box = await seal(json(savedSchema.parse(record)), password);
  localStorage.setItem(pilotKey, box);
  localStorage.setItem(used(record.ticket.deposit), "1");
  ensure(localStorage.getItem(pilotKey) === box, "Failed to save request.");
}
export async function updateSource(record: Saved, password: string) {
  const current = await recoverPilot(password);
  ensure(
    current.ticket.signature === record.ticket.signature &&
      record.source &&
      (!current.source || current.source === record.source),
    "Another funding request is active.",
  );
  localStorage.setItem(
    pilotKey,
    await seal(json(savedSchema.parse(record)), password),
  );
}

// Caller holds pilotKey's Web Lock through the prompt. Compare the entire
// authenticated snapshot so a stale tab cannot overwrite another receipt.
export async function savePurchase(
  record: Saved,
  purchase: NonNullable<Saved["purchase"]>,
  password: string,
) {
  const prior = localStorage.getItem(pilotKey);
  const current = await recoverPilot(password);
  const parsed = savedSchema.parse(record);
  ensure(
    prior &&
      parsed.source &&
      parsed.auth.terms.buy &&
      parsed.ticket.binding &&
      json(current) === json(parsed),
    "Order changed in another tab.",
  );
  const updated = savedSchema.parse({ ...parsed, purchase });
  const box = await seal(json(updated), password);
  ensure(
    localStorage.getItem(pilotKey) === prior,
    "Order changed in another tab.",
  );
  localStorage.setItem(pilotKey, box);
  ensure(localStorage.getItem(pilotKey) === box, "Unable to save transaction.");
  return updated;
}
