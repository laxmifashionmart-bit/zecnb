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
