// Read-only chain checks and Omni routing. Signing remains in NoirWallet.
import { getAddress, keccak256, toHex, type Address } from "viem";
import { z } from "zod";
import { ensure, raw } from "../domain/amount";
import { hashOf, zAddress } from "../domain/vault";
import { wrapped, omni, omniAbi, deposit, minimum } from "../domain/trial";
import { read } from "./bsc";
const api = "https://mainnet.api.bridge.nearone.org/api/";
const connector = "zcash-connector.bridge.near",
  bridge = "omni.bridge.near",
  token = "zec.omft.near";
async function fetchJSON(url: string, data?: unknown) {
  const r = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    ...(data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {}),
  });
  ensure(r.ok, "Omni or RPC unavailable.");
  return r.json();
}
async function near(account_id: string, method_name: string, args: object) {
  const payload = {
    jsonrpc: "2.0",
    id: 1,
    method: "query",
    params: {
      request_type: "call_function",
      finality: "final",
      account_id,
      method_name,
      args_base64: Buffer.from(JSON.stringify(args)).toString("base64"),
    },
  };
  for (const rpc of [
    "https://rpc.mainnet.fastnear.com",
    "https://rpc.mainnet.near.org",
  ]) {
    try {
      const response = await fetchJSON(rpc, payload);
      ensure(Array.isArray(response.result?.result));
      return JSON.parse(Buffer.from(response.result.result).toString());
    } catch {}
  }
  throw Error("NEAR view unavailable.");
}
const slot =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
export async function route() {
  const [cfg, binding, back, paused, methods, bsc] = await Promise.all([
    near(connector, "get_config", {}),
    near(bridge, "get_token_address", { chain_kind: "Bnb", token }),
    near(bridge, "get_token_id", { address: "bnb:" + wrapped.toLowerCase() }),
    near(connector, "pa_all_paused", {}),
    near(bridge, "pa_all_paused", {}),
    read(async (c) => {
      const block = await c.getBlock({ blockTag: "finalized" }),
        blockNumber = block.number;
      ensure(Math.abs(Date.now() - Number(block.timestamp) * 1000) < 90000);
      const opt = { address: omni, blockNumber, abi: omniAbi } as const;
      const pin = async (address: Address, proxy: string, impl: string) => {
        const [code, storage] = await Promise.all([
          c.getCode({ address, blockNumber }),
          c.getStorageAt({ address, slot, blockNumber }),
        ]);
        ensure(code && keccak256(code) === proxy && storage);
        const logic = await c.getCode({
          address: getAddress("0x" + storage.slice(-40)),
          blockNumber,
        });
        ensure(
          logic && keccak256(logic) === impl,
          "Omni implementation changed.",
        );
      };
      const [chain, owner, target, origin, recognized, halt1, halt2] =
        await Promise.all([
          c.getChainId(),
          c.readContract({ ...opt, address: wrapped, functionName: "owner" }),
          c.readContract({
            ...opt,
            functionName: "nearToEthToken",
            args: [token],
          }),
          c.readContract({
            ...opt,
            functionName: "ethToNearToken",
            args: [wrapped],
          }),
          c.readContract({
            ...opt,
            functionName: "isBridgeToken",
            args: [wrapped],
          }),
          c.readContract({ ...opt, functionName: "paused", args: [1n] }),
          c.readContract({ ...opt, functionName: "paused", args: [2n] }),
          pin(
            wrapped,
            "0x8b3384c4d2591cd6d4030d02f44508fe33e1cd854b3b40cc05f5da4945360eeb",
            "0x2b24a663eea7c172e17dc5f39b61a3f1dfb77c94c9535d5bdcd0cc72a952aed2",
          ),
          pin(
            omni,
            "0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6",
            "0x9e8b4774e966a16ddb7f914301684948f5c0f0fbae0f35dbcbe9491355c90990",
          ),
        ]);
      ensure(
        chain === 56 &&
          owner === omni &&
          target === wrapped &&
          origin === token &&
          recognized &&
          !halt1 &&
          !halt2,
        "Bridge mapping or pause changed.",
      );
      return String(blockNumber);
    }),
  ]);
  ensure(
    cfg.chain === "ZcashMainnet" &&
      cfg.nbtc_account_id === token &&
      cfg.btc_light_client_account_id === "zcash-client.bridge.near" &&
      cfg.chain_signatures_account_id === "v1.signer" &&
      binding === "bnb:" + wrapped.toLowerCase() &&
      back === token,
  );
  ensure(
    !paused?.length &&
      (!methods || methods.every((m: string) => m === "update_transfer_fee")),
  );
  for (const fee of [cfg.deposit_bridge_fee, cfg.withdraw_bridge_fee])
    ensure(fee.fee_rate === 0 && raw(fee.fee_min) <= 10000n);
  ensure(
    raw(cfg.min_deposit_amount) <= deposit &&
      raw(cfg.min_withdraw_amount) <= 100000n,
  );
  return { block: bsc, depositFee: cfg.deposit_bridge_fee.fee_min };
}
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("health") }).strict(),
  z
    .object({
      action: z.literal("status"),
      id: z.string().regex(/^(0x)?[a-fA-F0-9]{64}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal("quote"),
      account: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
      refund: z.string().length(35),
      amount: z.string().regex(/^[1-3]\d{5}$/),
      direction: z.enum(["in", "out"]),
      sourceFee: z
        .string()
        .regex(/^\d{1,5}$/)
        .optional(),
    })
    .strict(),
]);
export async function omniRequest(body: unknown, preview = false) {
  const data = input.parse(body);
  if (data.action === "health") return route();
  if (data.action === "status") {
    const r = await fetchJSON(
      api + "v4/transfers/transfer?transaction_hash=" + data.id,
    );
    return transferStatus(data.id, r);
  }
  const amount = raw(data.amount),
    incoming = data.direction === "in";
  ensure(
    incoming ? amount === deposit : amount >= 100000n && amount <= deposit,
  );
  hashOf(data.refund, "return");
  const zec = "zcash:" + data.refund,
    bnb = "bnb:" + getAddress(data.account).toLowerCase();
  const fee = async (toBsc: boolean, n: bigint) => {
    const params = new URLSearchParams({
      sender: toBsc ? zec : bnb,
      recipient: toBsc ? bnb : zec,
      token: toBsc ? "near:" + token : "bnb:" + wrapped.toLowerCase(),
      amount: String(n),
    });
    const result = await fetchJSON(api + "v3/transfer-fee?" + params);
    ensure(result.insufficient_utxo === false);
    return result;
  };
  const [info, out, into] = await Promise.all([
    route(),
    fee(false, incoming ? minimum : amount),
    incoming ? fee(true, amount) : null,
  ]);
  const gas = raw(out.gas_fee),
    protocol = raw(out.protocol_fee);
  ensure(
    gas <= 40000n &&
      protocol <= 10000n &&
      raw(out.min_amount) <= 100000n &&
      raw(out.transferred_token_fee, true) === 0n &&
      raw(out.native_token_fee, true) === 0n,
  );
  const base = {
    ...info,
    gas: String(gas),
    protocol: String(protocol),
    time: Date.now(),
  };
  if (!incoming) return base;
  const estimate = raw(into.transferred_token_fee);
  const relay = data.sourceFee
    ? raw(data.sourceFee)
    : ((estimate * 110n + 9999n) / 10000n) * 100n;
  ensure(
    relay >= estimate &&
      relay <= 5000n &&
      deposit - raw(info.depositFee) - relay >= minimum,
  );
  // Match the canonical Rust SDK serialization (sorted keys).
  const msg = JSON.stringify({
    UtxoFinTransfer: {
      msg: "",
      recipient: bnb,
      relayer_fee: String(relay),
      utxo_id: "will_be_replaced_by_the_bridge",
    },
  });
  const fields = { safe_deposit: { msg }, refund_address: data.refund };
  const [direct, indexed] = await Promise.all([
    near(connector, "get_user_deposit_address", {
      deposit_msg: { recipient_id: bridge, ...fields },
    }),
    fetchJSON(api + "v3/utxo/get_user_deposit_address", {
      chain: "zcash",
      recipient: bridge,
      ...fields,
      ...(preview ? { skip_tx: true } : {}),
    }),
  ]);
  ensure(
    direct === indexed.address && direct !== data.refund,
    "Deposit derivation mismatch.",
  );
  hashOf(direct, "return");
  return { ...base, to: direct as string, relay: String(relay) };
}

// Never return the deposit destination for these synthetic recipients.
export async function checkTrialRoute() {
  const sample = toHex(1, { size: 20 });
  const result = await omniRequest(
    {
      action: "quote",
      direction: "in",
      amount: String(deposit),
      account: sample,
      refund: zAddress(sample, "return"),
    },
    true,
  );
  const { relay, depositFee, protocol, gas, block, time } = z
    .object({
      relay: z.string(),
      depositFee: z.string(),
      protocol: z.string(),
      gas: z.string(),
      block: z.string(),
      time: z.number(),
      to: z.string().length(35),
    })
    .parse(result);
  const incoming = deposit - raw(depositFee) - raw(relay);
  const returned = incoming - raw(protocol) - raw(gas);
  ensure(incoming >= minimum && returned > 0n);
  return {
    incoming: String(incoming),
    returned: String(returned),
    block,
    time,
  };
}

// The indexer can list the connector leg before the final BNB Chain leg.
// A finalized NEAR transfer is never evidence of the final payout.
export function transferStatus(id: string, body: unknown) {
  const { transfers } = z
    .object({
      transfers: z.array(
        z.object({
          origin_chain: z.string().nullish(),
          destination_chain: z.string().nullish(),
          status: z.string(),
          recipient: z.string().nullish(),
          initialised: z.object({ transaction_hash: z.string() }).nullish(),
          transfer_id: z.object({ tx_hash: z.string().optional() }).nullish(),
          finalised: z.object({ transaction_hash: z.string() }).nullish(),
          utxo_winning_tx_hash: z.string().nullish(),
          tx_ids: z.array(z.string()).optional(),
        }),
      ),
    })
    .parse(body);
  const [from, to] = id.startsWith("0x") ? ["Bnb", "Zcash"] : ["Zcash", "Bnb"];
  const matching = transfers.filter((t) =>
    [
      t.initialised?.transaction_hash,
      t.transfer_id?.tx_hash,
      ...(t.tx_ids ?? []),
    ].some((hash) => hash?.toLowerCase() === id.toLowerCase()),
  );
  const direct = matching.find(
    (t) => t.origin_chain === from && t.destination_chain === to,
  );
  if (direct)
    return {
      status: direct.status.slice(0, 64),
      recipient: direct.recipient?.slice(0, 130),
      destination:
        direct.utxo_winning_tx_hash ||
        direct.finalised?.transaction_hash ||
        null,
    };
  const connector = matching.find(
    (t) =>
      t.origin_chain === from &&
      t.destination_chain === "Near" &&
      t.recipient === "near:omni.bridge.near",
  );
  if (connector)
    return {
      status:
        (from === "Zcash" ? "Zcash → NEAR" : "BSC → NEAR") +
        " · " +
        connector.status.slice(0, 64) +
        (to === "Bnb"
          ? " · BSC delivery unconfirmed"
          : " · Zcash payout unconfirmed") +
        ". Do not resend",
    };
  return { status: "No matching record yet. Do not resend" };
}
