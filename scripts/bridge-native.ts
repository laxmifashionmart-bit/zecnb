// Operators use their own synced zcashd wallets. Only transparent, fixed-size
// outputs are eligible. The server and web client never handle signing keys.
import { ensure } from "../src/domain/amount";
import { lot, paid, testZ, type BridgeState } from "../src/domain/bridge";
import { vaultScript, zAddress } from "../src/domain/vault";
import type { Hex } from "viem";
// zcashd's legacy RPC has method-dependent JSON results.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NativeRpc = (method: string, ...args: unknown[]) => Promise<any>;
export function nativeBridge(
  rpc: NativeRpc,
  pubs: string[],
  chain: "regtest" | "test" | "main",
) {
  const vault = vaultScript(pubs),
    script = "a914" + vault.hash.slice(2) + "87";
  async function guard(s: BridgeState) {
    const info = await rpc("getblockchaininfo");
    ensure(
      info.chain === chain && s.vault === vault.hash,
      "Wrong network or vault.",
    );
    if (chain !== "regtest") {
      ensure(
        (chain === "main") === !!s.mainnet,
        "Network configuration mismatch.",
      );
      ensure(
        info.initialblockdownload !== true &&
          info.blocks >= info.headers - 1 &&
          info.verificationprogress > 0.99,
        "Sync the Zcash node.",
      );
      const tip = await rpc("getblock", info.bestblockhash);
      ensure(
        Math.abs(Date.now() / 1000 - tip.time) < 1800,
        "Stale Zcash node.",
      );
    }
  }
  async function transaction(id: string) {
    ensure(/^[0-9a-f]{64}$/.test(id));
    const t = await rpc("getrawtransaction", id, 1);
    ensure(
      t.txid === id &&
        Number.isSafeInteger(t.confirmations) &&
        t.confirmations >= 24 &&
        t.in_active_chain !== false,
      "Wait for 24 Zcash confirmations.",
    );
    const header = await rpc("getblock", t.blockhash);
    ensure(
      header.confirmations >= 24 && header.hash === t.blockhash,
      "Block detached.",
    );
    return t;
  }
  async function deposit(s: BridgeState, id: string, index: number) {
    await guard(s);
    ensure(Number.isInteger(index) && index >= 0 && index <= 0xffffffff);
    const t = await transaction(id),
      o = t.vout[index];
    ensure(
      o?.n === index &&
        o.valueZat === Number(lot) &&
        o.scriptPubKey.hex === script,
      "Wrong vault, output or amount.",
    );
    const current = await rpc("gettxout", id, index, true);
    ensure(
      current &&
        current.confirmations >= 24 &&
        current.scriptPubKey.hex === script,
      "Deposit spent or unavailable.",
    );
    return { txid: ("0x" + id) as Hex, index };
  }
  function checkPayout(
    s: BridgeState,
    t: {
      vin: { txid: string; vout: number }[];
      vout: { valueZat: number; scriptPubKey: { hex: string } }[];
    },
  ) {
    ensure(
      s.phase === 2 && s.reserves[2] === lot && s.reserves[1] === 0n,
      "Wait for a finalized burn.",
    );
    ensure(
      t.vin.length === 1 &&
        t.vin[0].txid === s.depositId.slice(2) &&
        t.vin[0].vout === s.outputIndex,
      "Wrong payout input.",
    );
    ensure(
      t.vout.length === 1 &&
        t.vout[0].valueZat === Number(paid) &&
        t.vout[0].scriptPubKey.hex ===
          "76a914" + s.destination.slice(2) + "88ac",
      "Wrong recipient or payout.",
    );
  }
  async function sign(s: BridgeState, partial?: string, regtestKey?: string) {
    ensure(
      s.phase === 2 && (!regtestKey || chain === "regtest"),
      "No finalized withdrawal.",
    );
    const id = s.depositId.slice(2),
      index = s.outputIndex;
    await deposit(s, id, index);
    const input = { txid: id, vout: index };
    const raw =
      partial ??
      (await rpc("createrawtransaction", [input], {
        [chain === "main"
          ? zAddress(s.destination, "return")
          : testZ(s.destination)]: 0.0028,
      }));
    ensure(
      typeof raw === "string" && raw.length < 8192 && /^[0-9a-f]+$/.test(raw),
    );
    const decoded = await rpc("decoderawtransaction", raw);
    checkPayout(s, decoded);
    ensure(
      !decoded.vShieldedSpend?.length &&
        !decoded.vShieldedOutput?.length &&
        !decoded.vjoinsplit?.length &&
        !decoded.orchard?.actions?.length &&
        !decoded.valueBalanceZat,
      "Unexpected additional transfer.",
    );
    const prev = [
      {
        ...input,
        scriptPubKey: script,
        redeemScript: vault.script.slice(2),
        amount: 0.003,
      },
    ];
    const signed = await rpc(
      "signrawtransaction",
      raw,
      prev,
      ...(regtestKey ? [[regtestKey]] : []),
    );
    checkPayout(s, await rpc("decoderawtransaction", signed.hex));
    ensure(
      signed.hex !== raw && signed.complete === !!partial,
      "Expected exactly one signature per operator.",
    );
    return signed.hex as string;
  }
  async function payout(s: BridgeState, id: string) {
    await guard(s);
    checkPayout(s, await transaction(id));
    ensure(
      (await rpc("gettxout", s.depositId.slice(2), s.outputIndex, true)) ===
        null,
      "Input not consumed.",
    );
    return ("0x" + id) as Hex;
  }
  return { deposit, sign, payout, vault };
}
