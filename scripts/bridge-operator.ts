import { createWalletClient, http, getAddress, isHash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { readFileSync, writeFileSync } from "node:fs";
import { bridgeClient, inspectBridge } from "../src/adapters/bridge-read";
import { bridgeRpc, config, testZ } from "../src/domain/bridge";
import { bridgeAbi as abi } from "../src/domain/bridge-code";
import { nativeBridge, type NativeRpc } from "./bridge-native";
import { compileBridge } from "./bridge-build";
import { ensure } from "../src/domain/amount";

import { relayStep } from "./bridge-relay";
import { setTimeout as wait } from "node:timers/promises";
const env = process.env;
function required(name: string) {
  const value = env[name];
  ensure(value, "Missing " + name);
  return value;
}
const rpc: NativeRpc = async (method, ...params) => {
  const res = await fetch("http://127.0.0.1:18232/", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      "content-type": "application/json",
      authorization:
        "Basic " +
        Buffer.from(required("BRIDGE_TEST_RPC_AUTH")).toString("base64"),
    },
    body: JSON.stringify({ jsonrpc: "1.0", method, params, id: 1 }),
  });
  const json = await res.json();
  ensure(!json.error && res.ok, "Zcash testnet RPC error in " + method);
  return json.result;
};
async function main() {
  const [command, a, b] = process.argv.slice(2);
  const c = bridgeClient();
  ensure((await c.getChainId()) === 97);
  const vault = nativeBridge(
    rpc,
    required("BRIDGE_TEST_PUBKEYS").split(","),
    "test",
  );
  const wallet = () => {
    const secret = required("BRIDGE_TEST_OPERATOR_KEY");
    ensure(isHash(secret));
    return createWalletClient({
      account: privateKeyToAccount(secret),
      chain: bscTestnet,
      transport: http(bridgeRpc, { retryCount: 0 }),
    });
  };
  const mined = async (hash: Hex) => {
    console.log("Testnet transaction", hash);
    const r = await c.waitForTransactionReceipt({ hash, confirmations: 5 });
    ensure(r.status === "success", "Test transaction failed.");
    return r;
  };
  if (command === "deploy") {
    const w = wallet(),
      ops = required("BRIDGE_TEST_OPERATORS")
        .split(",")
        .map((x) => getAddress(x));
    ensure(ops.length === 3 && ops.includes(w.account.address));
    const input = required("BRIDGE_TEST_PARTIES").split(",");
    ensure(input.length === 2);
    const [lender, borrower] = input.map((x) => getAddress(x));
    const hash = await w.deployContract({
      abi,
      bytecode: await compileBridge(),
      args: [lender, borrower, vault.vault.hash, [ops[0], ops[1], ops[2]]],
    });
    const r = await mined(hash);
    ensure(r.contractAddress);
    console.log(
      "ZECNB_TEST_BRIDGE=" +
        [r.contractAddress, vault.vault.hash, ...ops].join(","),
    );
    return;
  }
  const cfg = config(required("ZECNB_TEST_BRIDGE")),
    s = await inspectBridge(c, cfg);
  ensure(vault.vault.hash === s.vault);
  if (command === "status") {
    console.log({
      block: s.block,
      phase: s.phase,
      loan: s.loan,
      state: s.state,
      reserves: s.reserves,
      vault: testZ(s.vault, true),
      deposit: s.depositId,
      payout: s.payoutId,
    });
    return;
  }
  if (command === "partial" || command === "release") {
    ensure(a, "Provide a private partial transaction filename");
    const partial =
      command === "release" ? readFileSync(a, "utf8").trim() : undefined;
    const raw = await vault.sign(s, partial);
    if (command === "partial")
      writeFileSync(a, raw, { mode: 0o600, flag: "wx" });
    else {
      const current = await inspectBridge(c, cfg);
      ensure(current.phase === 2 && current.destination === s.destination);
      console.log("Testnet payout ID", await rpc("sendrawtransaction", raw));
    }
    return;
  }
  const w = wallet(),
    account = w.account.address;
  ensure(cfg.operators.includes(account), "Unregistered operator");
  if (command === "watch") {
    ensure(a === "first" || a === "second", "Choose first or second");
    ensure(
      cfg.operators[a === "first" ? 0 : 1] === account,
      "Operator role mismatch",
    );
    const directory = required("BRIDGE_TEST_EXCHANGE");
    while (true) {
      const current = await inspectBridge(c, cfg);
      const result = await relayStep(current, {
        rpc,
        native: vault,
        role: a,
        directory,
        deposit: async (txid, index) => {
          await mined(
            await w.writeContract({
              address: s.bridge,
              abi,
              functionName: "confirmDeposit",
              args: [txid, index],
            }),
          );
        },
        paid: async (txid) => {
          await mined(
            await w.writeContract({
              address: s.bridge,
              abi,
              functionName: "confirmPayout",
              args: [txid],
            }),
          );
        },
      });
      console.log(result);
      if (result === "complete") return;
      await wait(20000);
    }
  }
  if (command === "deposit") {
    ensure(s.phase === 0 && /^\d+$/.test(b));
    const { txid, index } = await vault.deposit(s, a, Number(b));
    await mined(
      await w.writeContract({
        address: s.bridge,
        abi,
        functionName: "confirmDeposit",
        args: [txid, index],
      }),
    );
  } else if (command === "paid") {
    const txid = await vault.payout(s, a);
    await mined(
      await w.writeContract({
        address: s.bridge,
        abi,
        functionName: "confirmPayout",
        args: [txid],
      }),
    );
  } else if (command === "halt")
    await mined(
      await w.writeContract({ address: s.bridge, abi, functionName: "halt" }),
    );
  else
    throw Error(
      "Use deploy, status, watch, deposit, partial, release, paid or halt.",
    );
}
main().catch((e) => {
  console.error(
    e.shortMessage || String(e.message).split("\n")[0].slice(0, 140),
  );
  process.exitCode = 1;
});
