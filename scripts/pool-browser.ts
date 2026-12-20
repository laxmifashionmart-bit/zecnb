// End-to-end on a loopback Anvil only. Neither the extension nor Zcash is live.
import { storageKey } from "../src/adapters/engine";
import { setTimeout as delay } from "node:timers/promises";
import { writeFileSync } from "node:fs";
import { spawn } from "node:child_process";

import { strict as assert } from "node:assert";
import { chromium, expect } from "@playwright/test";
import {
  createPublicClient,
  erc20Abi,
  formatUnits,
  createTestClient,
  http,
  publicActions,
  walletActions,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { bsc } from "viem/chains";
import { USDT } from "../src/domain/registry";
import { zAddress } from "../src/domain/vault";
import { regtest } from "./pool-regtest";
import { compilePool } from "./pool-build";
async function main() {
  const fork = process.env.POOL_FORK === "1";
  const upstream =
    process.env.BSC_FORK_RPC_URL || "https://bsc-dataseed.bnbchain.org";
  const pin = fork
    ? (
        await createPublicClient({
          chain: bsc,
          transport: http(upstream),
        }).getBlock({ blockTag: "finalized" })
      ).number
    : null;
  const evidence: Record<string, unknown> = {
    scope: "LOCAL TEST ONLY · synthetic balances · emulated NoirWallet",
    forkHeight: pin?.toString(),
    nativeChain: process.env.ZCASHD ? "Zcash regtest" : "simulated",
    token: fork ? "BSC USDT on private fork" : "test token",
    bscCalls: [],
  };
  const zc = process.env.ZCASHD ? await regtest() : null;
  let credit:
    Awaited<ReturnType<NonNullable<typeof zc>["deposit"]>> | undefined;
  const url = process.env.POOL_DEV
      ? "http://127.0.0.1:3227"
      : "http://127.0.0.1:3217",
    port = 23700 + Math.floor(Math.random() * 500);
  const anvil = spawn(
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
      ...(pin
        ? [
            "--fork-url",
            upstream,
            "--fork-block-number",
            String(pin),
            "--timeout",
            "60000",
            "--no-storage-caching",
            "--no-rate-limit",
          ]
        : []),
      "--slots-in-an-epoch",
      "1",
    ],
    { stdio: "ignore" },
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(fork ? 45000 : 9000);
  try {
    const { mock, pool } = await compilePool();
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      transport: http("http://127.0.0.1:" + port, { retryCount: 0 }),
      pollingInterval: 50,
    })
      .extend(publicActions)
      .extend(walletActions);
    for (let i = 0; i < 150 && anvil.exitCode === null; i++) {
      try {
        if (await c.getAutomine()) break;
      } catch {}
      await delay(200);
    }
    assert(anvil.exitCode === null && (await c.getAutomine()));
    if (pin) {
      assert.equal(await c.getBlockNumber(), pin);
      console.log("Local fork pinned", pin);
    }
    const [l, b, s1, s2, s3, p1, p2, p3] = await c.getAddresses();
    const U = 10n ** 18n;
    const mined = async (hash: Hex) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          const r = await c.getTransactionReceipt({ hash });
          assert.equal(r.status, "success");
          return r;
        } catch (e) {
          if (
            !(e instanceof Error) ||
            e.name !== "TransactionReceiptNotFoundError"
          )
            throw e;
          await delay(120);
        }
      }
      throw Error("Local receipt timeout for " + hash);
    };
    if (!fork) {
      const tmp = (await mined(await c.deployContract({ ...mock, account: l })))
        .contractAddress!;
      await c.setCode({
        address: USDT,
        bytecode: (await c.getCode({ address: tmp }))!,
      });
    }
    const balance = (owner: Address) =>
      c.readContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [owner],
      });
    const address = (
      await mined(
        await c.deployContract({
          ...pool,
          account: l,
          args: [USDT, [s1, s2, s3], [p1, p2, p3], 500n * U],
        }),
      )
    ).contractAddress!;
    const hash = keccak256((await c.getCode({ address }))!);
    const tx = async (account: Address, fn: string, ...args: unknown[]) => {
      console.log("Local contract", fn);
      return mined(
        await c.writeContract({
          account,
          address: fn === "mint" ? USDT : address,
          abi: fn === "mint" ? mock.abi : pool.abi,
          functionName: fn,
          args,
        }),
      );
    };
    for (const [who, value] of [
      [l, 40n * U],
      [b, U],
    ] as const) {
      if (fork)
        await c.setStorageAt({
          address: USDT,
          index: storageKey(who),
          value: toHex(value, { size: 32 }),
        });
      else await tx(l, "mint", who, value);
      assert.equal(await balance(who), value);
    }
    evidence.poolCodeHash = hash;
    evidence.tokenCodeHash = keccak256((await c.getCode({ address: USDT }))!);
    const script = zc?.script ?? toHex(123, { size: 20 }),
      ret = zc?.ret ?? zAddress(toHex(456, { size: 20 }), "return"),
      funding = "a".repeat(64);
    let actor = l,
      payments = 0,
      sends = 0;
    await page.route("**/api/borrow", (r) =>
      r.fulfill({
        json: { pool: { address, hash, enabled: true }, reference: null },
      }),
    );
    await page.exposeFunction(
      "poolRpc",
      async ({ method, params }: { method: string; params: unknown[] }) => {
        assert.equal(new URL(page.url()).origin, url);
        if (method === "eth_requestAccounts" || method === "eth_accounts")
          return [actor];
        if (
          method === "zcash_getAccounts" ||
          method === "zcash_requestAccounts"
        )
          return { transparent: ret };
        if (method === "zcash_getBalance")
          return { transparent: "0.03", shielded: "0.02" };
        if (method === "zcash_getMaxTransfer")
          return { maxAmount: "0.01998", fee: "0.00002" };
        if (method === "zcash_sendTransaction") {
          assert.deepEqual(params, [
            {
              to: zAddress(script, "vault"),
              amount: "0.01",
              fundingSource: zc ? "transparent" : "shielded",
            },
          ]);
          payments++;
          if (zc) {
            credit = await zc.deposit();
            evidence.deposit = {
              amountZec: "0.01",
              txid: credit.funding,
              output: credit.index,
              confirmations: 24,
            };
            return credit.funding;
          }
          return funding;
        }
        assert.match(
          method,
          /^eth_(chainId|call|getCode|getBalance|getBlockByNumber|gasPrice|estimateGas|sendTransaction|getTransactionReceipt|getTransactionByHash|blockNumber)$/,
        );
        if (method === "eth_sendTransaction") {
          const a = params[0] as { to: string; from: string; value: string };
          assert.equal(a.from.toLowerCase(), actor.toLowerCase());
          assert(
            [USDT.toLowerCase(), address.toLowerCase()].includes(
              a.to.toLowerCase(),
            ),
          );
          assert.equal(a.value, "0x0");
          sends++;
        }
        const result = await c.request({ method, params } as Parameters<
          typeof c.request
        >[0]);
        if (method === "eth_sendTransaction") {
          const r = await mined(result as Hex);
          (evidence.bscCalls as unknown[]).push({
            block: r.blockNumber.toString(),
            owner: actor,
            localHash: result,
          });
        }
        return result;
      },
    );
    await page.addInitScript({
      content:
        'window.noirwallet={isNoirWallet:true,version:"2.2.1",ethereum:{request:window.poolRpc},zcash:{request:window.poolRpc}};window.ethereum={request:()=>{throw Error("unexpected wallet")}}',
    });
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    async function connect() {
      await page.goto(url + (actor === l ? "/stake" : "/borrow"), {
        timeout: 60000,
      });
      await btn("Connect NoirWallet").click();
      await btn("Review supply").waitFor();
    }
    // Mine empty local blocks only. A dropped HTTP response may have mined them
    // already. Never replay a wallet transaction in response to a timeout.
    async function finalize() {
      const tip = await c.getBlockNumber({ cacheTime: 0 });
      for (let i = 0; i < 3; i++) {
        try {
          const current = await c.getBlockNumber({ cacheTime: 0 });
          if (current >= tip + 4n) return;
          await c.mine({ blocks: Number(tip + 4n - current) });
          return;
        } catch (e) {
          if (i === 2) throw e;
          await delay(300);
        }
      }
    }
    async function settle() {
      await page.locator("#positions code").first().waitFor();
      await finalize();
      await btn("Check settlement").click();
      await expect(btn("Check settlement")).toHaveCount(0, {
        timeout: fork ? 30000 : 6000,
      });
    }
    async function step(name: string, amount?: string) {
      console.log("Wallet fixture", name);
      await btn(name).click();
      if (amount) await page.getByLabel(name + " amount").fill(amount);
      await btn("Review " + name.toLowerCase()).click();
      await btn("Confirm in NoirWallet").click();
      await page.locator("#positions code").first().waitFor();
      if (name !== "Post ZEC") await settle();
    }
    await connect();
    await step("Supply", "20");
    await step("Supply", "20");
    actor = b;
    await connect();
    await step("Request vault");
    await tx(s1, "bind", b, script);
    await tx(s2, "bind", b, script);
    await btn("Refresh position").click();
    await btn("Post ZEC").click();
    if (!zc) await btn("shielded").click();
    await step("Post ZEC", "0.01");
    await page.reload();
    await btn("Connect NoirWallet").click();
    await expect(btn("Check settlement")).toBeVisible();
    for (const s of [s1, s2])
      await tx(
        s,
        "credit",
        script,
        "0x" + (credit?.funding ?? funding),
        credit?.index ?? 0,
        1000000n,
      );
    const now = (await c.getBlock()).timestamp;
    for (const p of [p1, p2]) await tx(p, "publish", 600n * 10n ** 8n, now);
    await settle();
    assert.equal(await balance(address), 20n * U);
    const before = await balance(b);
    await step("Borrow", "2");
    assert.equal(await balance(b), before + 2n * U);
    assert.equal(await balance(address), 18n * U);
    evidence.loan = {
      collateralZec: "0.01",
      fixtureUsdtPerZec: 600,
      borrowerBeforeUsdt: formatUnits(before, 18),
      borrowerAfterUsdt: formatUnits(await balance(b), 18),
      poolBeforeUsdt: "20",
      poolAfterUsdt: "18",
    };
    console.log(
      "LOCAL ONLY · 0.01 ZEC credited, +2 USDT to borrower, 18 USDT remaining",
    );
    await delay(1100);
    await step("Pay off");
    await step("Pay off");
    await step("Revoke");
    await step("Return ZEC", "0.01");
    await expect(page.getByText(/Awaiting release/)).toBeVisible();
    assert.equal(payments, 1);
    if (zc) {
      assert(credit);
      await finalize();
      const exit = (await c.readContract({
        address,
        abi: pool.abi,
        functionName: "exits",
        args: [1n],
        blockTag: "finalized",
      })) as [Address, Hex, bigint, Hex];
      assert.equal(exit[0], b);
      assert.equal(zAddress(exit[1], "return"), ret);
      assert.equal(exit[2], 1000000n);
      assert.equal(BigInt(exit[3]), 0n);
      const id = await credit.payout();
      evidence.payout = { amountZec: "0.01", txid: id, confirmations: 24 };
      for (const op of [s1, s3]) await tx(op, "confirmExit", 1n, "0x" + id, 0);
      await btn("Refresh position").click();
      await expect(page.getByText(/Vault reported/)).toBeVisible();
    }
    actor = l;
    await connect();
    await step("Redeem", "20");
    const recovered = await balance(l);
    assert(recovered > 40n * U);
    assert.equal(await balance(address), 0n);
    const remainingDebt = await c.readContract({
      address,
      abi: pool.abi,
      functionName: "debt",
      args: [b],
    });
    assert.equal(remainingDebt, 0n);
    evidence.close = {
      lenderInterestUsdt: formatUnits(recovered - 40n * U, 18),
      debt: "0",
      remainingPoolUsdt: "0",
    };
    if (process.env.POOL_RECORD)
      writeFileSync(
        process.env.POOL_RECORD,
        JSON.stringify(evidence, null, 2) + "\n",
      );
    await expect(
      page.getByText("0 USDT", { exact: true }).first(),
    ).toBeVisible();
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    console.log(
      "PASS · isolated Noir-shaped provider, 390px, lender and borrower, reload, exact approvals, draw, payoff, revoke and exit request",
      sends,
      "BSC calls",
    );
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(0, 1400));
    throw e;
  } finally {
    anvil.kill();
    await browser.close();
    await zc?.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
