// End-to-end on a loopback Anvil only. Neither the extension nor Zcash is live.
import { spawn } from "node:child_process";

import { strict as assert } from "node:assert";
import { chromium, expect } from "@playwright/test";
import {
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
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(9000);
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
    assert(anvil.exitCode === null && (await c.getAutomine()));
    const [l, b, s1, s2, s3, p1, p2, p3] = await c.getAddresses();
    const U = 10n ** 18n;
    const mined = async (hash: Hex) => {
      const r = await c.waitForTransactionReceipt({ hash });
      assert.equal(r.status, "success");
      return r;
    };
    const tmp = (await mined(await c.deployContract({ ...mock, account: l })))
      .contractAddress!;
    await c.setCode({
      address: USDT,
      bytecode: (await c.getCode({ address: tmp }))!,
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
    const tx = async (account: Address, fn: string, ...args: unknown[]) =>
      mined(
        await c.writeContract({
          account,
          address: fn === "mint" ? USDT : address,
          abi: fn === "mint" ? mock.abi : pool.abi,
          functionName: fn,
          args,
        }),
      );
    await tx(l, "mint", l, 40n * U);
    await tx(l, "mint", b, U);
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
        return c.request({ method, params } as Parameters<typeof c.request>[0]);
      },
    );
    await page.addInitScript({
      content:
        'window.noirwallet={isNoirWallet:true,version:"2.2.1",ethereum:{request:window.poolRpc},zcash:{request:window.poolRpc}};window.ethereum={request:()=>{throw Error("unexpected wallet")}}',
    });
    const btn = (name: string) =>
      page.getByRole("button", { name, exact: true });
    async function connect() {
      await page.goto(url + "/borrow", { timeout: 60000 });
      await btn("Connect NoirWallet").click();
      await btn("Review supply").waitFor();
    }
    async function settle() {
      await page.locator("#positions code").first().waitFor();
      await c.mine({ blocks: 4 });
      await btn("Check settlement").click();
      await expect(btn("Check settlement")).toHaveCount(0, { timeout: 6000 });
    }
    async function step(name: string, amount?: string) {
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
    await step("Borrow", "2");
    await step("Pay off");
    await step("Pay off");
    await step("Revoke");
    await step("Return ZEC", "0.01");
    await expect(page.getByText(/Awaiting release/)).toBeVisible();
    assert.equal(payments, 1);
    if (zc) {
      assert(credit);
      await c.mine({ blocks: 4 });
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
      for (const op of [s1, s3]) await tx(op, "confirmExit", 1n, "0x" + id, 0);
      await btn("Refresh position").click();
      await expect(page.getByText(/Vault reported/)).toBeVisible();
    }
    actor = l;
    await connect();
    await step("Redeem", "20");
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
