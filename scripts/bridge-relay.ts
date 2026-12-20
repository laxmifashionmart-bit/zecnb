// One process per independent operator. A private per-bridge exchange holds
// partial transactions and IDs only. Neither host trusts the other host's data.
import {
  existsSync,
  readFileSync,
  writeFileSync,
  linkSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ensure } from "../src/domain/amount";
import { testZ, type BridgeState } from "../src/domain/bridge";
import type { NativeRpc, nativeBridge } from "./bridge-native";
import type { Hex } from "viem";
export type RelayOptions = {
  native: ReturnType<typeof nativeBridge>;
  rpc: NativeRpc;
  directory: string;
  role: "first" | "second";
  deposit: (id: Hex, index: number) => Promise<void>;
  paid: (id: Hex) => Promise<void>;
  regtestKey?: string;
};
export async function relayStep(s: BridgeState, o: RelayOptions) {
  const { native, rpc, directory, role } = o;
  const base = join(directory, s.bridge.toLowerCase());
  function publish(key: string, value: string) {
    const tmp = base + "." + randomUUID();
    writeFileSync(tmp, value, { mode: 0o600, flag: "wx" });
    try {
      linkSync(tmp, base + key);
    } finally {
      unlinkSync(tmp);
    }
  }
  function once(key: string) {
    if (existsSync(base + key)) return false;
    publish(key, "started");
    return true;
  }
  if (s.phase === 3) return "complete";
  if (s.phase === 0) {
    const key = "." + role + ".mint";
    if (existsSync(base + key)) return "waiting for mint quorum";
    const found = await rpc("listunspent", 24, 9999999, [testZ(s.vault, true)]);
    ensure(Array.isArray(found));
    const matches = found.filter((t) => t.amount === 0.003);
    if (!matches.length) return "waiting for deposit";
    ensure(
      matches.length === 1,
      "Multiple vault outputs. Stop for reconciliation.",
    );
    const { txid, index } = await native.deposit(
      s,
      matches[0].txid,
      matches[0].vout,
    );
    if (once(key)) await o.deposit(txid, index);
    return "deposit observed";
  }
  if (s.phase === 1) return "waiting for burn";
  if (existsSync(base + ".payout")) {
    const id = readFileSync(base + ".payout", "utf8").trim();
    ensure(/^[0-9a-f]{64}$/.test(id));
    const tx = await rpc("getrawtransaction", id, 1);
    if (!(tx.confirmations >= 24)) return "waiting for native confirmations";
    const proof = await native.payout(s, id);
    if (once("." + role + ".paid")) await o.paid(proof);
    return "waiting for payout quorum";
  }
  if (role === "first") {
    if (!existsSync(base + ".partial"))
      publish(".partial", await native.sign(s, undefined, o.regtestKey));
    return "waiting for second signature";
  }
  if (!existsSync(base + ".partial")) return "waiting for first signature";
  if (existsSync(base + ".broadcast"))
    return "check pending native broadcast manually";
  const raw = await native.sign(
    s,
    readFileSync(base + ".partial", "utf8"),
    o.regtestKey,
  );
  if (once(".broadcast")) {
    const id = await rpc("sendrawtransaction", raw);
    ensure(/^[0-9a-f]{64}$/.test(id));
    publish(".payout", id);
  }
  return "native transaction submitted";
}
