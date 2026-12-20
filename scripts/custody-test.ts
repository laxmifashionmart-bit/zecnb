import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import {
  createTestClient,
  createPublicClient,
  erc20Abi,
  toHex,
  keccak256,
  publicActions,
  walletActions,
  http,
  type Address,
  type Hex,
} from "viem";
import { bsc } from "viem/chains";
import { storageKey } from "../src/adapters/engine";
import { USDT } from "../src/domain/registry";
import { custodyAbi as abi, runtimeHash } from "../src/domain/custody-code";
import { instance, factory, terms } from "../src/domain/custody";
const P = 10n ** 18n,
  { due, lenderYield } = terms(P);
async function run() {
  const endpoint =
    process.env.BSC_FORK_RPC_URL || "https://bsc-dataseed.bnbchain.org";
  const remote = createPublicClient({ chain: bsc, transport: http(endpoint) });
  const pin = (await remote.getBlock({ blockTag: "finalized" })).number;
  const port = 24900 + Math.floor(Math.random() * 400);
  const snapshot = process.argv.includes("--snapshot");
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
      ...(snapshot
        ? []
        : [
            "--fork-url",
            endpoint,
            "--fork-block-number",
            String(pin),
            "--timeout",
            "12000",
            "--no-rate-limit",
            "--no-storage-caching",
          ]),
    ],
    { stdio: "ignore" },
  );
  try {
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      transport: http("http://127.0.0.1:" + port, {
        retryCount: 0,
        timeout: 45000,
      }),
      cacheTime: 0,
    })
      .extend(publicActions)
      .extend(walletActions);
    for (let i = 0; i < 170; i++) {
      try {
        if (await c.getAutomine()) break;
      } catch {}
      await wait(150);
    }
    if (snapshot) {
      for (const address of [factory, USDT]) {
        const code = await remote.getCode({ address, blockNumber: pin });
        assert(code);
        await c.setCode({ address, bytecode: code });
      }
    } else assert.equal(await c.getBlockNumber(), pin);
    const [operator, lp, a, b, outsider] = await c.getAddresses();
    const id = (n: number) => toHex(n, { size: 32 });
    const key = (n: number) => toHex(n, { size: 20 });
    const { pool: address, data } = instance(operator, key(10));
    const contract = { address, abi };
    async function mined(req: Promise<Hex>, bad = false) {
      const hash = await req;
      let r;
      for (let i = 0; i < 240; i++) {
        try {
          r = await c.getTransactionReceipt({ hash });
          break;
        } catch (e) {
          if (
            !(e instanceof Error) ||
            e.name !== "TransactionReceiptNotFoundError"
          )
            throw e;
        }
        await wait(100);
      }
      assert(r, "Mined receipt unavailable");
      assert.equal(r.status, bad ? "reverted" : "success");
      return r.gasUsed;
    }
    if (process.argv.includes("--browser")) {
      assert(snapshot);
      for (const owner of [operator, a])
        await c.setStorageAt({
          address: USDT,
          index: storageKey(owner),
          value: toHex(2n * P, { size: 32 }),
        });
      await c.mine({ blocks: 6 });
      const { browserRun } = await import("./custody-browser");
      await browserRun(port, operator, a, async (account, to, data) => {
        const hash = await c.sendTransaction({
          account,
          to,
          data,
          value: 0n,
          gas: 3000000n,
        });
        await mined(Promise.resolve(hash));
        await c.mine({ blocks: 6 });
        return hash;
      });
      return;
    }
    const deploy = await mined(
      c.sendTransaction({
        account: operator,
        to: factory,
        data,
        gas: 3100000n,
      }),
    );
    assert.equal(keccak256((await c.getCode({ address }))!), runtimeHash);
    console.log(
      snapshot ? "BSC bytecode copy" : "Loopback BSC fork",
      pin,
      "deployment gas",
      deploy,
    );
    for (const owner of [operator, lp, a, b, outsider])
      await c.setStorageAt({
        address: USDT,
        index: storageKey(owner),
        value: toHex(100n * P, { size: 32 }),
      });
    const approve = (account: Address, n: bigint) =>
      mined(
        c.writeContract({
          account,
          address: USDT,
          abi: erc20Abi,
          functionName: "approve",
          args: [address, n],
          gas: 100000n,
        }),
      );
    const balance = (owner: Address) =>
      c.readContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [owner],
      });
    type Method =
      | "invite"
      | "supply"
      | "redeem"
      | "reserve"
      | "report"
      | "correct"
      | "release"
      | "cancel"
      | "repay"
      | "beginReturn"
      | "close"
      | "collect"
      | "pause";
    const act = async (
      account: Address,
      functionName: Method,
      args: readonly unknown[] = [],
      bad = false,
    ) => {
      console.log(functionName, bad ? "expect revert" : "");
      const req = {
        ...contract,
        account,
        functionName,
        args: args as never,
        gas: 500000n,
      };
      if (bad && !snapshot) {
        await assert.rejects(c.simulateContract(req), /revert/i);
        return;
      }
      return mined(c.writeContract(req), bad);
    };
    const loan = (who: Address) =>
      c.readContract({ ...contract, functionName: "loans", args: [who] });
    await act(outsider, "invite", [a, true], true);
    await approve(outsider, P);
    await act(outsider, "supply", [P, P], true);
    for (const who of [a, b, lp]) await act(operator, "invite", [who, true]);
    for (const who of [operator, lp]) {
      await approve(who, P);
      await act(who, "supply", [P, P]);
    }
    await approve(lp, P);
    await act(lp, "supply", [P, P], true);
    await act(a, "reserve", [key(1), 2n * P + P / 100n, 450001], true);
    await act(a, "reserve", [key(1), P + 1n, 450001], true);
    await act(a, "reserve", [key(1), P, 450002], true);
    await act(a, "reserve", [key(10), P, 450001], true);
    await act(a, "reserve", [key(1), P, 450001]);
    await act(b, "reserve", [key(2), P, 450001], true);
    await act(b, "reserve", [key(2), 2n * P, 855002], true);
    await act(b, "reserve", [key(2), P, 450002]);
    await act(lp, "reserve", [key(3), P / 100n, 50003], true);
    assert.notEqual((await loan(a))[4], (await loan(b))[4]);
    await act(a, "reserve", [key(3), P, 450003], true);
    await act(lp, "redeem", [P, P], true);
    await act(a, "report", [id(1)]);
    await act(b, "report", [id(1)]);
    await act(b, "release", [a, id(1)], true);
    await act(operator, "release", [a, id(2)], true);
    await act(operator, "release", [a, id(1)]);
    await act(operator, "release", [b, id(1)], true);
    await act(b, "correct", [id(2)]);
    await act(operator, "release", [b, id(2)]);
    assert.equal(await balance(a), 101n * P);
    await act(operator, "beginReturn", [a, id(1)], true);
    await act(operator, "pause", [true]);
    for (const [who, n] of [
      [a, 1],
      [b, 2],
    ] as const) {
      await approve(who, due);
      await act(who, "repay");
      await act(who, "correct", [id(40)], true);
      await act(operator, "beginReturn", [who, id(n)]);
      await act(operator, "beginReturn", [who, id(n)], true);
      await act(operator, "close", [who, id(n)], true);
      await act(operator, "close", [who, id(n + 2)]);
      assert.equal((await loan(who))[0], 6);
    }
    assert.equal(
      await c.readContract({ ...contract, functionName: "fees" }),
      2n * (due - P - lenderYield),
    );
    await act(lp, "collect", [], true);
    await act(operator, "collect");
    for (const who of [operator, lp])
      await act(who, "redeem", [P, P + lenderYield]);
    assert.equal(await balance(lp), 100n * P + lenderYield);
    assert.equal(await balance(address), 0n);
    await act(operator, "pause", [false]);
    await approve(lp, P);
    await act(lp, "supply", [P, P]);
    await act(lp, "reserve", [key(3), P, 450003]);
    await c.increaseTime({ seconds: 86401 });
    await c.mine({ blocks: 2 });
    await act(outsider, "cancel", [lp]);
    await act(lp, "report", [id(9)]);
    await act(operator, "release", [lp, id(9)], true);
    await act(operator, "beginReturn", [lp, id(9)]);
    await act(lp, "redeem", [P, P]);
    console.log(
      "PASS two lenders and two borrowers, exact interest split, access, duplicate protection, pause, recovery and expiry. Local token balances and Zcash IDs are fixtures.",
    );
  } finally {
    proc.kill("SIGKILL");
  }
}
run().catch((e) => {
  console.error(
    e.shortMessage || e.message?.slice(0, 180),
    e.stack
      ?.split("\n")
      .filter((l: string) => l.includes("custody-test"))
      .slice(-3),
  );
  process.exitCode = 1;
});
