// Public RPC is used only to read finalized BSC bytecode. All writes target
// an ephemeral, loopback-only Anvil instance with synthetic USDT balances.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import {
  concatHex,
  createPublicClient,
  createTestClient,
  encodeDeployData,
  getContractAddress,
  erc20Abi,
  http,
  keccak256,
  parseEventLogs,
  publicActions,
  stringToHex,
  toHex,
  walletActions,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { bsc } from "viem/chains";
import { storageKey } from "../src/adapters/engine";
import { USDT } from "../src/domain/registry";
import {
  custodyAbi as v1Abi,
  runtimeHash as v1Hash,
} from "../src/domain/custody-code";
import {
  custodyAbi as abi,
  init,
  runtimeHash,
} from "../src/domain/custody-shielded-code";
import {
  instance,
  factory,
  factoryCode,
  stableCode,
  terms,
} from "../src/domain/custody";

function checkCompatibility() {
  // V1 and V2 share viem calls, especially the ordered Loan tuple.
  for (const old of v1Abi) {
    if (old.type !== "function") continue;
    const next = abi.find(
      (item) => item.type === "function" && item.name === old.name,
    );
    assert(next?.type === "function", old.name);
    assert.deepEqual(
      next.inputs.map((p) => p.type),
      old.inputs.map((p) => p.type),
      old.name,
    );
    assert.deepEqual(
      next.outputs.map((p) => [p.name, p.type]),
      old.outputs.map((p) => [p.name, p.type]),
      old.name,
    );
    assert.equal(next.stateMutability, old.stateMutability);
  }
  assert.notEqual(runtimeHash, v1Hash);
  assert.equal(
    runtimeHash,
    "0xbc39debffd4ca73155d59272e5c5453e1dcd1b7119727987aeb3775e0e0c5dd8",
    "Review V2 bytecode changes before updating the deployment pin",
  );
}

async function run() {
  checkCompatibility();
  const remote = createPublicClient({
    chain: bsc,
    transport: http(
      process.env.BSC_FORK_RPC_URL || "https://bsc-dataseed.bnbchain.org",
    ),
  });
  assert.equal(await remote.getChainId(), 56);
  const blockNumber = (await remote.getBlock({ blockTag: "finalized" })).number;
  const code = await Promise.all(
    (
      [
        [USDT, stableCode],
        [factory, factoryCode],
      ] as const
    ).map(async ([address, expected]) => {
      const bytecode = await remote.getCode({ address, blockNumber });
      assert(
        bytecode && keccak256(bytecode) === expected,
        "Unexpected deployed dependency",
      );
      return { address, bytecode };
    }),
  );

  const port = 26200 + Math.floor(Math.random() * 400);
  const proc = spawn(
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
      "56",
      "--slots-in-an-epoch",
      "1",
    ],
    { stdio: "ignore" },
  );
  try {
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      cacheTime: 0,
      transport: http("http://127.0.0.1:" + port, { retryCount: 0 }),
    })
      .extend(publicActions)
      .extend(walletActions);
    for (let i = 0; i < 100; i++) {
      assert.equal(proc.exitCode, null, "Anvil exited");
      try {
        if (await c.getAutomine()) break;
      } catch {}
      await wait(100);
    }
    assert(await c.getAutomine());
    assert.equal(await c.getBlockNumber(), 0n);
    for (const pin of code) await c.setCode(pin);
    const [desk, lp, a, b, other] = await c.getAddresses();
    const vault = toHex(101, { size: 20 });
    const salt = keccak256(stringToHex("ZECNB custodial pool 2 / BSC 56"));
    const bytecode = encodeDeployData({
      abi,
      bytecode: init,
      args: [desk, vault],
    });
    const address = getContractAddress({
      opcode: "CREATE2",
      from: factory,
      bytecode,
      salt,
    });
    const pool = { address, abi };
    const tx = async (request: Promise<Hex>, reject = false) => {
      const hash = await request;
      const receipt = await c.waitForTransactionReceipt({
        hash,
        pollingInterval: 50,
        timeout: 10000,
      });
      assert.equal(receipt.status, reject ? "reverted" : "success", hash);
      return receipt;
    };
    const wire = instance(desk, vault, true);
    assert.equal(wire.pool, address);
    assert.equal(wire.data, concatHex([salt, bytecode]));
    assert.notEqual(instance(desk, vault, false).pool, address);
    const unit = 10n ** 18n;
    const principal = unit / 4n,
      { due, lenderYield, interest } = terms(principal);
    const spread = interest - lenderYield;
    const token = { address: USDT, abi: erc20Abi };
    const balance = (owner: Address) =>
      c.readContract({ ...token, functionName: "balanceOf", args: [owner] });
    const allowance = (owner: Address) =>
      c.readContract({
        ...token,
        functionName: "allowance",
        args: [owner, address],
      });
    if (process.argv.includes("--browser")) {
      const liquidity = 2n * unit;
      for (const [owner, amount] of [
        [lp, liquidity],
        [a, interest],
      ] as const)
        await c.setStorageAt({
          address: USDT,
          index: storageKey(owner),
          value: toHex(amount, { size: 32 }),
        });
      await c.mine({ blocks: 6 });
      const { browserRun } = await import("./custody-shielded-browser");
      const expected = await browserRun(
        port,
        desk,
        lp,
        a,
        vault,
        address,
        async (account, to, data) => {
          assert(
            [address, USDT, factory].some(
              (dest) => dest.toLowerCase() === to.toLowerCase(),
            ),
          );
          const receipt = await tx(
            c.sendTransaction({ account, to, data, value: 0n, gas: 3200000n }),
          );
          await c.mine({ blocks: 6 });
          return receipt.transactionHash;
        },
      );
      const loan = await c.readContract({
        ...pool,
        functionName: "loans",
        args: [a],
      });
      assert.equal(loan[0], 6);
      assert.equal(loan[1], expected.recipient);
      assert.equal(loan[4], 106701);
      assert.equal(loan[5], expected.deposit);
      assert.equal(loan[6], expected.payout);
      assert.equal(loan[8], principal);
      assert.equal(await balance(lp), liquidity + lenderYield);
      assert.equal(await balance(desk), spread);
      assert.equal(await balance(a), 0n);
      assert.equal(await balance(address), 0n);
      for (const owner of [lp, a]) assert.equal(await allowance(owner), 0n);
      assert.equal(await c.readContract({ ...pool, functionName: "cash" }), 0n);
      assert.equal(await c.readContract({ ...pool, functionName: "fees" }), 0n);
      console.log(
        "PASS V2 browser with three NoirWallet 2.3.0-compatible fixtures and local Anvil. Checked commitment tags, acknowledgement, settlement, journal redaction. Synthetic Zcash proofs.",
      );
      return;
    }
    const deploy = () =>
      c.sendTransaction({
        account: desk,
        to: factory,
        data: concatHex([salt, bytecode]),
        gas: 3200000n,
      });
    const deployed = await tx(deploy());
    await tx(deploy(), true);
    assert.equal(keccak256((await c.getCode({ address }))!), runtimeHash);
    assert.equal(
      await c.readContract({ ...pool, functionName: "version" }),
      2n,
    );
    assert.equal(
      await c.readContract({ ...pool, functionName: "vault" }),
      vault,
    );
    assert.equal(
      await c.readContract({ ...pool, functionName: "custodian" }),
      desk,
    );

    for (const owner of [lp, a, b])
      await c.setStorageAt({
        address: USDT,
        index: storageKey(owner),
        value: toHex(10n * unit, { size: 32 }),
      });
    const approve = (account: Address, n: bigint) =>
      tx(
        c.writeContract({
          ...token,
          account,
          functionName: "approve",
          args: [address, n],
          gas: 100000n,
        }),
      );
    const loan = (who: Address) =>
      c.readContract({ ...pool, functionName: "loans", args: [who] });
    const used = (id: Hex) =>
      c.readContract({ ...pool, functionName: "used", args: [id] });
    type Method = Extract<
      (typeof abi)[number],
      { stateMutability: "nonpayable"; type: "function" }
    >["name"];
    const act = (
      account: Address,
      functionName: Method,
      args: readonly unknown[] = [],
      reject = false,
    ) =>
      tx(
        c.writeContract({
          ...pool,
          account,
          functionName,
          args: args as never,
          gas: 500000n,
        }),
        reject,
      );
    const position = (
      receipt: Awaited<ReturnType<typeof tx>>,
      user: Address,
      stage: number,
      referenceId: Hex,
    ) => {
      const events = parseEventLogs({
        abi,
        eventName: "Position",
        logs: receipt.logs,
      });
      assert.equal(events.length, 1);
      assert.deepEqual(events[0].args, { user, stage, referenceId });
    };
    // Opaque per-borrower fixtures. The contract cannot validate or open commitments.
    const commitment = (who: Address, purpose: string) =>
      keccak256(stringToHex("test/" + address + "/" + who + "/" + purpose));
    const recipient = (who: Address) =>
      commitment(who, "recipient").slice(0, 42) as Hex;
    const depA = commitment(a, "deposit"),
      depB = commitment(b, "deposit"),
      payA = commitment(a, "return"),
      payB = commitment(b, "return");
    await act(other, "invite", [a, true], true);
    for (const who of [a, b, lp]) await act(desk, "invite", [who, true]);
    await approve(lp, 2n * unit);
    await act(lp, "supply", [2n * unit, 2n * unit]);
    assert.equal(await allowance(lp), 0n);
    await act(other, "reserve", [recipient(other), principal, 109101], true);
    await act(a, "reserve", [toHex(0, { size: 20 }), principal, 109101], true);
    await act(a, "reserve", [vault, principal, 109101], true);
    await act(a, "reserve", [recipient(a), principal, 109101]);
    await act(b, "reserve", [recipient(b), principal, 109101], true);
    await act(b, "reserve", [recipient(b), 2n * unit, 850002], true);
    await act(b, "reserve", [recipient(b), principal, 109102]);
    await act(lp, "redeem", [2n * unit, 2n * unit], true);
    const first = await loan(a);
    assert.equal(first[1], recipient(a));
    assert.equal(first[4], 109101);
    assert.equal(first[8], principal);
    await act(a, "report", [zeroHash], true);
    await act(a, "report", [depA]);
    await act(b, "report", [depA]); // No preemptive claim over a copied report.
    assert.equal(await used(depA), false);
    await act(b, "release", [a, depA], true);
    await act(desk, "release", [a, depB], true);
    await act(desk, "release", [a, depA]);
    assert(await used(depA));
    await act(desk, "release", [b, depA], true);
    await act(b, "correct", [depB]);
    await act(desk, "release", [b, depB]);
    assert.equal(await balance(a), 10n * unit + principal);
    assert.equal(
      await c.readContract({ ...pool, functionName: "lent" }),
      2n * principal,
    );
    await act(desk, "beginReturn", [a, depA], true);
    await act(desk, "close", [a, payA], true);
    await act(a, "acknowledge", [payA], true);
    // Removal and pausing must leave repayment, collateral returns and receipt open.
    await act(desk, "invite", [a, false]);
    await act(desk, "pause", [true]);
    for (const [who, dep, pay] of [
      [a, depA, payA],
      [b, depB, payB],
    ] as const) {
      await approve(who, due);
      await act(who, "repay");
      assert.equal(await allowance(who), 0n);
      await act(who, "correct", [pay], true);
      await act(desk, "beginReturn", [who, pay], true);
      await act(desk, "beginReturn", [who, dep]);
      await act(desk, "beginReturn", [who, dep], true);
      await act(who, "acknowledge", [pay], true);
      await act(who, "close", [who, pay], true);
      await act(desk, "close", [who, zeroHash], true);
      await act(desk, "close", [who, dep], true);
      if (who === b) await act(desk, "close", [who, payA], true);
      position(await act(desk, "close", [who, pay]), who, 8, pay);
      const waiting = await loan(who);
      assert.equal(waiting[0], 8);
      assert.equal(waiting[5], dep);
      assert.equal(waiting[6], pay);
      assert(await used(pay));
      await act(desk, "close", [who, commitment(who, "overwrite")], true);
      await act(desk, "acknowledge", [pay], true);
      await act(other, "acknowledge", [pay], true);
      await act(who, "acknowledge", [zeroHash], true);
      await act(who, "acknowledge", [dep], true);
    }
    await act(a, "acknowledge", [payB], true);
    await act(b, "acknowledge", [payA], true);
    for (const [who, pay] of [
      [a, payA],
      [b, payB],
    ] as const) {
      position(await act(who, "acknowledge", [pay]), who, 6, pay);
      await act(who, "acknowledge", [pay], true);
      await act(desk, "close", [who, pay], true);
      assert.equal((await loan(who))[0], 6);
      assert.equal(await balance(who), 10n * unit - interest);
    }
    assert.equal(
      await c.readContract({ ...pool, functionName: "fees" }),
      2n * spread,
    );
    await act(lp, "collect", [], true);
    await act(desk, "collect");
    assert.equal(await balance(desk), 2n * spread);
    await act(lp, "redeem", [2n * unit, 2n * unit + 2n * lenderYield]);
    assert.equal(await balance(lp), 10n * unit + 2n * lenderYield);
    assert.equal(await balance(address), 0n);

    // Late deposit/refund, even after expiry. No USDT loan or additional interest.
    await act(desk, "pause", [false]);
    await approve(lp, unit);
    await act(lp, "supply", [unit, unit]);
    const late = commitment(lp, "late"),
      refund = commitment(lp, "refund");
    await act(lp, "reserve", [recipient(lp), principal, 109103]);
    await act(other, "cancel", [lp], true);
    await c.increaseTime({ seconds: 86401 });
    await c.mine({ blocks: 1 });
    await act(other, "cancel", [lp]);
    await act(lp, "report", [payA], true);
    await act(lp, "report", [late]);
    await act(desk, "release", [lp, late], true);
    await act(desk, "beginReturn", [lp, late]);
    assert(await used(late));
    await act(desk, "close", [lp, payB], true);
    position(await act(desk, "close", [lp, refund]), lp, 8, refund);
    position(await act(lp, "acknowledge", [refund]), lp, 6, refund);
    await act(lp, "redeem", [unit, unit]);
    for (const functionName of [
      "cash",
      "lent",
      "fees",
      "reserved",
      "shares",
    ] as const)
      assert.equal(
        await c.readContract({ ...pool, functionName }),
        0n,
        functionName,
      );
    assert.equal(await balance(address), 0n);
    console.log(
      "PASS V2 custody, contract pin, exact interest, replay defenses, borrower-only close and late refund. Loopback only, fixture commitments. BSC bytecode block",
      blockNumber,
      "deployment gas",
      deployed.gasUsed,
    );
  } finally {
    proc.kill("SIGKILL");
  }
}
run().catch((e) => {
  console.error(
    e.shortMessage || e.message?.slice(0, 320),
    e.stack
      ?.split("\n")
      .filter((line: string) => line.includes("custody-shielded-test"))
      .slice(-3),
  );
  process.exitCode = 1;
});
