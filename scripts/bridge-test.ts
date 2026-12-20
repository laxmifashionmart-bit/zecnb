import { mainnetBuild } from "./mainnet-build";
import { mainnetAbi } from "../src/domain/mainnet-code";
import { mainnetConfig, steps, cash } from "../src/domain/bridge";
import { USDT } from "../src/domain/registry";
import { storageKey } from "../src/adapters/engine";
import { testDesk } from "./bridge-browser";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { relayStep } from "./bridge-relay";
import {
  createTestClient,
  createPublicClient,
  toHex,
  http,
  publicActions,
  walletActions,
  formatUnits,
  type Hex,
} from "viem";
import { bsc, bscTestnet } from "viem/chains";
import { compileBridge } from "./bridge-build";
import { regtest } from "./pool-regtest";
import { nativeBridge } from "./bridge-native";
import { bridgeAbi as abi } from "../src/domain/bridge-code";
import { bridgeClient, inspectBridge } from "../src/adapters/bridge-read";
import {
  config,
  lot,
  repayment,
  testZ,
  testHash,
  plan,
  type Step,
} from "../src/domain/bridge";
async function main() {
  const fork = process.argv.includes("--fork");
  const snapshot = fork && process.argv.includes("--token-only");
  const chain = fork ? bsc : bscTestnet;
  const upstream =
    process.env.BSC_FORK_RPC_URL || "https://bsc-dataseed.bnbchain.org";
  const pin = fork
    ? (
        await createPublicClient({
          chain: bsc,
          transport: http(upstream),
        }).getBlock({ blockTag: "finalized" })
      ).number
    : undefined;
  if (fork)
    assert(
      !process.argv.includes("--browser"),
      "Use local RPC for the fork run",
    );
  const init = fork ? await mainnetBuild() : await compileBridge(),
    z = await regtest();
  const port = 25100 + Math.floor(Math.random() * 800),
    url = "http://127.0.0.1:" + port;
  const node = spawn(
    "node_modules/.bin/anvil",
    [
      "--silent",
      "--mnemonic-random",
      "12",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--chain-id",
      String(chain.id),
      ...(pin && !snapshot
        ? [
            "--fork-url",
            upstream,
            "--fork-block-number",
            String(pin),
            "--timeout",
            "10000",
            "--no-rate-limit",
            "--no-storage-caching",
          ]
        : []),
      "--slots-in-an-epoch",
      "1",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const c = createTestClient({
      chain,
      mode: "anvil",
      transport: http(url, { retryCount: 0, timeout: 60000 }),
      cacheTime: 0,
    })
      .extend(publicActions)
      .extend(walletActions),
    reader = bridgeClient(url, fork);
  const directory = mkdtempSync(join(tmpdir(), "zecnb-relay-"));
  const native = nativeBridge(z.rpc, z.keys, "regtest");
  let desk: Awaited<ReturnType<typeof testDesk>> | undefined;
  const evidence = {
    forkBlock: pin?.toString(),
    scope: snapshot
      ? "LOCAL ONLY · Zcash regtest + local chain 56 with BSC USDT bytecode only · seeded balances · no public transactions"
      : fork
        ? "LOCAL ONLY · Zcash regtest + local BSC fork · seeded USDT balances · disposable keys · no public transactions"
        : "LOCAL ONLY · Zcash regtest + Anvil chain 97 · no public transactions",
    events: [] as { step: string; tx: string }[],
  };
  try {
    for (let i = 0; i < 240 && node.exitCode === null; i++) {
      try {
        if ((await c.getChainId()) === chain.id) break;
      } catch {}
      await wait(60);
    }
    assert.equal(await c.getChainId(), chain.id);
    assert.equal(await c.getAutomine(), true);
    if (pin && !snapshot) assert.equal(await c.getBlockNumber(), pin);
    if (pin && snapshot) {
      const bytecode = await createPublicClient({
        chain: bsc,
        transport: http(upstream),
      }).getCode({ address: USDT, blockNumber: pin });
      assert(bytecode);
      await c.setCode({ address: USDT, bytecode });
    }
    const [l, b, o1, o2, o3] = await c.getAddresses(),
      ops = [o1, o2, o3] as const;
    async function mined(tx: Hex, step: string) {
      const r = await c.waitForTransactionReceipt({
        hash: tx,
        pollingInterval: 80,
        timeout: 60000,
      });
      assert.equal(r.status, "success");
      await c.mine({ blocks: 5 });
      evidence.events.push({ step, tx });
      console.log(step, tx);
      return r;
    }
    async function reverted(request: Promise<Hex>) {
      const hash = await request;
      assert.equal(
        (
          await c.waitForTransactionReceipt({
            hash,
            pollingInterval: 80,
            timeout: 60000,
          })
        ).status,
        "reverted",
      );
    }
    if (fork) {
      for (const [owner, amount] of [
        [l, cash],
        [b, repayment - cash],
      ] as const)
        await c.setStorageAt({
          address: USDT,
          index: storageKey(owner),
          value: toHex(amount, { size: 32 }),
        });
      await c.mine({ blocks: 5 });
    }
    const deploy = await mined(
      await c.deployContract({
        account: o1,
        abi,
        bytecode: init,
        args: [l, b, z.script, ops],
      }),
      "deploy",
    );
    const address = deploy.contractAddress!;
    const input = [address, z.script, ...ops].join(","),
      cfg = fork
        ? mainnetConfig([address, l, b, ...ops, ...z.keys].join(","))
        : config(input);
    const state = (account = b) => inspectBridge(reader, cfg, account);
    const contract = { abi, address };
    if (fork) {
      const heartbeat = (account: Hex) =>
        c.writeContract({
          address,
          account,
          abi: mainnetAbi,
          functionName: "heartbeat",
          gas: 120000n,
        });
      assert.equal((await state(l)).lenderCash, cash);
      assert.equal((await state()).dollar, USDT);
      await assert.rejects(inspectBridge(reader, config(input)));
      await reverted(heartbeat(b));
      await mined(await heartbeat(o1), "Operator 1 ready");
      assert(!steps(await state(l)).includes("supply"));
      await mined(await heartbeat(o2), "Operator 2 ready");
      assert(steps(await state(l)).includes("supply"));
      const checkpoint = await c.snapshot();
      await c.increaseTime({ seconds: 1801 });
      await c.mine({ blocks: 5 });
      assert.equal(
        await c.readContract({
          address,
          abi: mainnetAbi,
          functionName: "ready",
        }),
        false,
      );
      await c.revert({ id: checkpoint });
    }
    const dep = (account: Hex, id: Hex, i: number) =>
      c.writeContract({
        ...contract,
        account,
        functionName: "confirmDeposit",
        args: [id, i],
      });
    const finish = (account: Hex, id: Hex) =>
      c.writeContract({
        ...contract,
        account,
        functionName: "confirmPayout",
        args: [id],
      });
    await z.rpc("importaddress", z.vaultAddress, "vault", false);
    const step = async (role: "first" | "second") => {
      const first = role === "first",
        operator = first ? o1 : o2;
      return relayStep(await state(), {
        native,
        rpc: z.rpc,
        directory,
        role,
        regtestKey: z.signTest(first ? 0 : 1),
        deposit: async (id, index) => {
          await mined(
            await dep(operator, id, index),
            first ? "first deposit vote" : "mint",
          );
        },
        paid: async (id) => {
          await mined(
            await finish(operator, id),
            first ? "first payout vote" : "payout confirmed",
          );
        },
      });
    };
    const recipient = testHash(z.recipient);
    assert.equal(testZ(z.script, true), z.vaultAddress);
    let funding = "";
    if (process.argv.includes("--browser")) {
      desk = await testDesk(
        input,
        url,
        l,
        b,
        z.recipient,
        z.vaultAddress,
        async (from, to, data) => {
          const h = await c.sendTransaction({
            account: from,
            to,
            data,
            value: 0n,
          });
          await mined(h, "Noir test provider · " + data.slice(0, 10));
          return h;
        },
        async () => {
          assert(!funding);
          funding = await z.rpc("sendtoaddress", z.vaultAddress, 0.003);
          return funding;
        },
      );
    }
    const act = async (k: Step, account = b) => {
      if (desk) {
        const names = {
          supply: "Supply test USDT",
          draw: "Borrow test USDT",
          repay: "Repay and unlock",
          redeem: "Return to Zcash",
        };
        assert(
          k === "supply" || k === "draw" || k === "repay" || k === "redeem",
        );
        await desk.confirm(names[k]);
        await desk.check();
        return;
      }
      const p = plan(await state(account), k, fork ? z.ret : z.recipient);
      assert(p.data);
      await mined(
        await c.sendTransaction({
          account,
          to: p.to as Hex,
          data: p.data,
          value: 0n,
        }),
        p.label,
      );
    };
    await act("supply", l);
    await act("supply", l);
    if (fork) {
      const pre = await state();
      assert.equal(pre.escrow, cash);
      assert(!steps(await state(l)).includes("cancel"));
      assert(plan(pre, "deposit").to.startsWith("t3"));
    }
    if (desk) await desk.startDeposit();
    else funding = await z.rpc("sendtoaddress", z.vaultAddress, 0.003);
    evidence.events.push({ step: "Zcash deposit", tx: funding });
    await z.rpc("generate", 1);
    const tx = await z.rpc("getrawtransaction", funding, 1);
    const idx = tx.vout.findIndex(
      (o: { scriptPubKey: { hex: string } }) =>
        o.scriptPubKey.hex === "a914" + z.script.slice(2) + "87",
    );
    assert(idx >= 0);
    await assert.rejects(
      native.deposit(await state(), funding, idx),
      /24 Zcash/,
    );
    assert.equal(await step("first"), "waiting for deposit");
    await z.rpc("generate", 23);
    const start = await state();
    await assert.rejects(native.deposit(start, funding, idx + 1));
    const { txid } = await native.deposit(start, funding, idx);
    await reverted(dep(b, txid, idx));
    // zcashd updates watch-only balances asynchronously after generate.
    for (let attempt = 0; attempt < 100; attempt++) {
      const utxos = await z.rpc("listunspent", 24, 9999999, [z.vaultAddress]);
      if (
        utxos.some(
          (o: { txid: string; vout: number }) =>
            o.txid === funding && o.vout === idx,
        )
      )
        break;
      await wait(100);
    }
    assert.equal(await step("first"), "deposit observed");
    assert.equal(await step("first"), "waiting for mint quorum");
    await reverted(dep(o1, txid, idx));
    assert.equal((await state()).receipt, 0n);
    assert.equal(await step("second"), "deposit observed");
    await reverted(dep(o3, txid, idx));
    assert.deepEqual((await state()).reserves, [lot, lot, 0n]);
    const funded = await c.snapshot();
    await mined(
      await c.writeContract({ ...contract, account: o1, functionName: "halt" }),
      "pause (reverted test snapshot)",
    );
    assert.throws(() => plan({ ...start, paused: true }, "deposit"));
    assert.equal((await state()).paused, true);
    await c.revert({ id: funded });
    evidence.events.pop();
    await desk?.check();
    await act("draw");
    await act("draw");
    const drawn = await state();
    assert.equal(drawn.borrowerCash, repayment);
    assert.equal(drawn.approved, 0n);
    assert.equal(drawn.locked, lot);
    await reverted(
      c.writeContract({
        ...contract,
        account: b,
        functionName: "redeem",
        args: [recipient],
      }),
    );
    if (fork) {
      await mined(
        await c.writeContract({
          ...contract,
          account: o2,
          functionName: "halt",
        }),
        "Pause new loans",
      );
      assert.equal((await state()).ready, false);
      assert(steps(await state()).includes("repay"));
    }
    await act("repay");
    await act("repay");
    const repaid = await state();
    assert.equal(repaid.lenderCash, repayment);
    assert.equal(repaid.stable, 0n);
    assert.equal(repaid.receipt, lot);
    assert.equal(repaid.state, 3);
    await assert.rejects(native.sign(repaid));
    await act("redeem");
    const burn = await state();
    assert.deepEqual(burn.reserves, [lot, 0n, lot]);
    assert.equal(burn.destination, recipient);
    await reverted(
      c.writeContract({
        ...contract,
        account: b,
        functionName: "redeem",
        args: [recipient],
      }),
    );
    assert.equal(await step("first"), "waiting for second signature");
    const file = join(directory, address.toLowerCase());
    const partial = readFileSync(file + ".partial", "utf8");
    await assert.rejects(
      native.sign({ ...burn, destination: z.script }, partial, z.signTest(1)),
    );
    assert.equal(await step("second"), "native transaction submitted");
    const payout = readFileSync(file + ".payout", "utf8");
    assert.equal(await step("second"), "waiting for native confirmations");
    evidence.events.push({ step: "Zcash payout", tx: payout });
    await z.rpc("generate", 24);
    const proof = await native.payout(burn, payout);
    await assert.rejects(native.deposit(burn, funding, idx));
    await step("first");
    assert.equal((await state()).phase, 2);
    await step("second");
    assert.equal(await step("first"), "complete");
    await reverted(finish(o2, proof));
    const final = await state();
    assert.deepEqual(final.reserves, [0n, 0n, 0n]);
    assert.equal(final.payoutId, proof);
    await desk?.finish();
    console.log(
      "PASS · local 0.003 ZEC locked, 0.50 " +
        (fork ? "fork USDT" : "tUSDT") +
        " drawn, " +
        formatUnits(final.lenderCash, 18) +
        " repaid, 0.0028 ZEC confirmed.",
    );
    if (process.env.BRIDGE_REPORT)
      writeFileSync(
        process.env.BRIDGE_REPORT,
        JSON.stringify(
          {
            ...evidence,
            address,
            vault: z.vaultAddress,
            output: idx,
            receivedZat: 280000,
            feeZat: 20000,
            confirmations: 24,
          },
          null,
          2,
        ) + "\n",
      );
  } catch (e) {
    await desk?.debug();
    throw e;
  } finally {
    await desk?.close();
    node.kill("SIGKILL");
    await z.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(
    e.shortMessage || e.message?.slice(0, 280),
    e.details?.slice(0, 250),
    e.stack
      ?.split("\n")
      .filter((s: string) => s.includes("scripts/"))
      .slice(0, 4),
  );
  process.exitCode = 1;
});
