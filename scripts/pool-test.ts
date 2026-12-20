import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import {
  createTestClient,
  publicActions,
  walletActions,
  http,
  toHex,
  keccak256,
  type Address,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";
import assert from "node:assert/strict";
import lab from "../src/domain/lab-bytecode.json";
import { poolAbi } from "../src/domain/pool-abi";
import { compilePool } from "./pool-build";
async function test() {
  const port = 23600 + Math.floor(Math.random() * 1500),
    url = "http://127.0.0.1:" + port;
  const anvil = spawn(
    "node_modules/.bin/anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--chain-id",
      "31337",
    ],
    { stdio: "ignore" },
  );
  try {
    const artifacts = await compilePool();
    assert.equal(lab.pool, artifacts.pool.bytecode);
    assert.equal(lab.token, artifacts.mock.bytecode);
    assert.deepEqual(artifacts.pool.abi, poolAbi, "Regenerate pool ABI");
    const c = createTestClient({
      chain: foundry,
      mode: "anvil",
      transport: http(url, { retryCount: 0 }),
      pollingInterval: 30,
    })
      .extend(publicActions)
      .extend(walletActions);
    for (let i = 0; i < 60; i++) {
      try {
        await c.getAutomine();
        break;
      } catch {
        await wait(80);
      }
    }
    assert(anvil.exitCode === null && (await c.getChainId()) === 31337);
    const [l, b, k, s1, s2, s3, p1, p2, p3, l2] = await c.getAddresses();
    const U = 10n ** 18n,
      Z = 10n ** 8n;
    async function receipt(hash: Hex) {
      const r = await c.waitForTransactionReceipt({ hash });
      assert.equal(r.status, "success");
      return r;
    }
    async function deploy(type: keyof typeof artifacts, args: unknown[]) {
      return (
        await receipt(
          await c.deployContract({ ...artifacts[type], account: l, args }),
        )
      ).contractAddress!;
    }
    const token = await deploy("mock", []),
      pool = await deploy("pool", [
        token,
        [s1, s2, s3],
        [p1, p2, p3],
        500n * U,
      ]);
    function spec(fn: string, args: unknown[]) {
      const mock = ["approve", "mint", "balanceOf", "allowance"].includes(fn);
      return {
        address: mock ? token : pool,
        abi: mock ? artifacts.mock.abi : artifacts.pool.abi,
        functionName: fn,
        args,
      };
    }
    const send = async (account: Address, fn: string, ...args: unknown[]) => {
      const { request } = await c.simulateContract({
        ...spec(fn, args),
        account,
      });
      return receipt(await c.writeContract(request));
    };
    const read = async (fn: string, ...args: unknown[]) =>
      (await c.readContract(spec(fn, args))) as bigint;
    async function denied(account: Address, fn: string, ...args: unknown[]) {
      await assert.rejects(
        () => c.simulateContract({ ...spec(fn, args), account }),
        /revert/i,
      );
    }
    async function advance(t: number) {
      await c.increaseTime({ seconds: t });
      await c.mine({ blocks: 1 });
    }
    async function tick(n: bigint) {
      const ts = (await c.getBlock()).timestamp;
      await send(p1, "publish", n * Z, ts);
      await send(p2, "publish", n * Z, ts);
    }
    const script = toHex(123, { size: 20 }),
      tx = toHex(301, { size: 32 }),
      dest = toHex(801, { size: 20 });
    const deadline = 2n ** 48n;
    for (const addr of [l, l2, k, b]) await send(l, "mint", addr, 200n * U);
    await denied(l, "supply", 100n * U, 1n);
    await send(l, "approve", pool, 100n * U);
    await send(l, "supply", 100n * U, 100n * U);
    assert.equal(await read("allowance", l, pool), 0n);
    await denied(s1, "bind", b, script);
    await send(b, "requestVault");
    await denied(b, "bind", b, script);
    await send(s1, "bind", b, script);
    await denied(s1, "bind", b, script);
    await send(s2, "bind", b, script);
    await denied(s2, "bind", k, script);
    const post = [script, tx, 0, Z / 10n];
    await send(s1, "credit", ...post);
    assert.equal(await read("collateral", b), 0n);
    await send(s2, "credit", ...post);
    await denied(s3, "credit", ...post);
    await denied(b, "borrow", 10n * U, 1n, deadline);
    await tick(500n);
    await denied(b, "borrow", 21n * U, 1n, deadline);
    await denied(b, "borrow", 10n * U, 501n * Z, deadline);
    await denied(b, "borrow", 10n * U, 1n, 1n);
    await send(b, "borrow", 15n * U, 490n * Z, deadline);
    assert.equal(await read("balanceOf", b), 215n * U);
    assert.equal(await read("supplied", l), 100n * U);
    assert.equal(await read("supplied", b), 0n);
    assert.equal(await read("liquidShares", b), 0n);
    assert((await read("liquidShares", l)) <= 85n * U);
    assert((await read("liquidShares", l)) > 84n * U);
    await denied(b, "borrow", U, 1n, deadline);
    await denied(b, "requestExit", dest, 1n);
    await denied(l, "redeem", 100n * U, 0n);
    await denied(k, "liquidate", b, 100n * U, 0n, deadline);
    await advance(30 * 86400);
    assert.equal(await read("price"), 0n);
    await denied(k, "liquidate", b, 100n * U, 0n, deadline);
    const debt = await read("debt", b);
    assert(debt > 15n * U && debt < 16n * U);
    await send(l2, "approve", pool, 10n * U);
    await send(l2, "supply", 10n * U, 1n);
    assert((await read("claim", l2)) <= 10n * U);
    await send(b, "approve", pool, 1n * U);
    await send(b, "repay", 1n * U);
    await denied(b, "requestExit", dest, Z / 10n);
    await send(s1, "halt", true, 0n);
    await send(s2, "halt", true, 0n);
    await send(b, "approve", pool, 15n * U);
    await send(b, "repay", 15n * U);
    assert.equal(await read("debt", b), 0n);
    await send(b, "approve", pool, 0n);
    await send(b, "requestExit", dest, Z / 10n);
    await denied(b, "requestExit", dest, 1n);
    await denied(s1, "confirmExit", 1n, tx, 0);
    const payout = toHex(302, { size: 32 });
    for (const s of [s1, s2]) await send(s, "confirmExit", 1n, payout, 0);
    await denied(s1, "credit", script, payout, 0, 10n);
    await send(l, "redeem", 100n * U, 100n * U);
    assert((await read("balanceOf", l)) > 200n * U);
    assert.equal(await read("liquidShares", l), 0n);
    assert((await read("withdrawn", l)) > 100n * U);
    console.log(
      "PASS · supply, single-use collateral, protected draw, stale feed, repayment during halt, exit, lender yield",
    );
    await send(s1, "halt", false, 1n);
    await send(s3, "halt", false, 1n);
    await send(k, "approve", pool, 10n * U);
    for (const n of [120n, 50n]) {
      await advance(400);
      await tick(500n);
      await send(s1, "credit", script, tx, Number(n), Z / 25n);
      await send(s3, "credit", script, tx, Number(n), Z / 25n);
      await send(b, "borrow", 4n * U, 1n, deadline);
      await advance(400);
      await tick(n);
      const nav = await read("assets");
      await send(k, "liquidate", b, 5n * U, 1n, deadline);
      assert.equal(await read("debt", b), 0n);
      assert((await read("collateral", k)) > 0n);
      if (n === 120n) {
        assert((await read("collateral", b)) > 0n);
        assert((await read("assets")) >= nav);
        await send(b, "requestExit", dest, await read("collateral", b));
      } else {
        assert.equal(await read("collateral", b), 0n);
        assert((await read("assets")) < nav);
      }
    }
    await send(l2, "redeem", await read("shares", l2), 1n);
    assert.equal(await read("assets"), 0n);
    assert.equal(await read("balanceOf", pool), 0n);
    console.log(
      "PASS · liquidation, borrower surplus, uncovered loss charged to shares, final reconciliation",
    );
    console.log(
      "Local-only code hash",
      keccak256((await c.getCode({ address: pool }))!),
    );
  } finally {
    anvil.kill();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
