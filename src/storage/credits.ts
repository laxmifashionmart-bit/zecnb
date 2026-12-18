import { type Intent } from "../domain/market";
import {
  advance,
  creditKey,
  type Update,
  type Credit,
} from "../domain/delivery";
import { ensure } from "../domain/amount";
import { seal, unlock } from "./vault";
// Lock across all same-origin tabs. Never retry a pending wallet prompt.
export async function saveCredit(
  reference: string,
  t: Intent,
  e: Update,
  version: number,
  password: string,
) {
  const key = "zecnb:credit:2:" + creditKey(t.account, reference);
  ensure(navigator.locks, "Cross-tab lock unavailable");
  return navigator.locks.request(key, async () => {
    const data = localStorage.getItem(key);
    const prev: Credit | undefined = data
      ? JSON.parse(await unlock(data, password))
      : undefined;
    ensure((prev?.version ?? 0) === version, "Order changed in another tab");
    const next = advance(prev, t, e);
    localStorage.setItem(key, await seal(JSON.stringify(next), password));
    return next;
  });
}
