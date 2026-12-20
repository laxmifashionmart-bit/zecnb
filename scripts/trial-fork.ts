// End-to-end on a loopback Anvil only. Neither the extension nor Zcash is live.
import { storageKey } from "../src/adapters/engine";
import { setTimeout as delay } from "node:timers/promises";

import { spawn } from "node:child_process";

import { strict as assert } from "node:assert";
import { chromium, expect } from "@playwright/test";
import {
  createPublicClient,
  erc20Abi,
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

import { stringToHex, encodeAbiParameters } from "viem";
import {
  wrapped,
  factory,
  omni,
  pair,
  principal,
  due,
} from "../src/domain/trial";
import { trialRpc } from "../src/domain/trial-rpc";
import { trialAbi, runtimeHash } from "../src/domain/trial-code";
async function main() {
  const upstream =
    process.env.BSC_FORK_RPC_URL || "https://bsc-dataseed.bnbchain.org";
  const pin = (
    await createPublicClient({
      chain: bsc,
      transport: http(upstream),
    }).getBlock({ blockTag: "finalized" })
  ).number;
  const url = "http://127.0.0.1:" + (process.env.TRIAL_PORT || "3247"),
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
  page.on("pageerror", (e) => console.error(e.message));
  if (process.env.TRACE_RPC)
    page.on("console", (m) => console.log(m.text().slice(-150)));
  page.setDefaultTimeout(45000);
  try {
    const c = createTestClient({
      chain: bsc,
      mode: "anvil",
      transport: http("http://127.0.0.1:" + port, {
        retryCount: 0,
        timeout: 50000,
      }),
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
    const [l, b] = await c.getAddresses();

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

    const { address } = pair(l, b);
    const ret = zAddress(toHex(456, { size: 20 }), "return"),
      dest = zAddress(toHex(777, { size: 20 }), "return");
    const funding = "a".repeat(64);
    const balance = (owner: Address, address: Address = USDT) =>
      c.readContract({
        address,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [owner],
      });
    const approved = (owner: Address, token: Address) =>
      c.readContract({
        address: token,
        abi: erc20Abi,
        functionName: "allowance",
        args: [owner, address],
      });
    const terms = () =>
      c.readContract({ address, abi: trialAbi, functionName: "terms" });
    const seed = (address: Address, index: Hex, n: bigint) =>
      c.setStorageAt({ address, index, value: toHex(n, { size: 32 }) });
    await seed(USDT, storageKey(l), principal);
    await seed(USDT, storageKey(b), due - principal);
    await c.mine({ blocks: 5 });
    assert.equal(await balance(l), principal);
    const amount = 288300n;
    async function mockMint() {
      const base =
        BigInt(
          keccak256(
            toHex(
              BigInt(keccak256(stringToHex("openzeppelin.storage.ERC20"))) - 1n,
              { size: 32 },
            ),
          ),
        ) & ~255n;
      const slot = keccak256(
        encodeAbiParameters(
          [{ type: "address" }, { type: "uint256" }],
          [b, base],
        ),
      );
      const supply = await c.readContract({
        address: wrapped,
        abi: erc20Abi,
        functionName: "totalSupply",
      });
      await seed(wrapped, slot, amount);
      await seed(wrapped, toHex(base + 2n, { size: 32 }), supply + amount);
      await c.mine({ blocks: 5 });
      assert.equal(await balance(b, wrapped), amount);
    }
    let actor = l,
      payments = 0,
      sends = 0;
    await page.route("**/api/borrow", (r) =>
      r.fulfill({
        json: {
          reference: {
            price: 60000000000,
            venues: ["A", "B"],
            time: Date.now(),
          },
        },
      }),
    );
    await page.route("**/api/trial-bridge", (r) =>
      r.fulfill({
        json: {
          to: dest,
          relay: "1700",
          gas: "22000",
          protocol: "10000",
          depositFee: "10000",
          block: String(pin),
          time: Date.now(),
        },
      }),
    );
    let queue: Promise<unknown> = Promise.resolve();
    // The injected provider deliberately rejects general RPC reads. Both
    // public transports are intercepted and pointed at this disposable fork.
    let walletCalls = 0;
    for (const endpoint of trialRpc)
      await page.route(endpoint + "/**", async (r) => {
        const requests = r.request().postDataJSON();
        const replies = [];
        for (const req of Array.isArray(requests) ? requests : [requests]) {
          assert.match(
            req.method,
            /^eth_(chainId|call|getCode|getBalance|getBlockByNumber|gasPrice|estimateGas|getTransactionReceipt|getTransactionByHash|blockNumber)$/,
          );
          const result = await c.request({
            method: req.method,
            params: req.params,
          } as Parameters<typeof c.request>[0]);
          replies.push({ id: req.id, jsonrpc: "2.0", result });
        }
        await r.fulfill({
          json: Array.isArray(requests) ? replies : replies[0],
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    await page.exposeFunction(
      "poolRpc",
      async ({ method, params }: { method: string; params: unknown[] }) => {
        assert.equal(new URL(page.url()).origin, url);
        walletCalls++;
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
              to: dest,
              amount: "0.003",
              fundingSource: "transparent",
            },
          ]);
          payments++;

          await mockMint();
          return funding;
        }
        assert.match(method, /^eth_(chainId|sendTransaction)$/);
        if (method === "eth_sendTransaction") {
          const a = params[0] as { to: string; from: string; value: string };
          assert.equal(a.from.toLowerCase(), actor.toLowerCase());
          assert(
            [USDT, address, omni, factory, wrapped]
              .map((x) => x.toLowerCase())
              .includes(a.to.toLowerCase()),
          );
          assert.equal(a.value, "0x0");
          sends++;
        }
        if (process.env.TRACE_RPC) console.log(method);
        const rpc = queue.then(() =>
          c
            .request({ method, params } as Parameters<typeof c.request>[0])
            .catch((e) => {
              console.error(method, e.message.slice(0, 340));
              throw e;
            }),
        );
        queue = rpc;
        const result = await rpc;
        if (method === "eth_sendTransaction") {
          const r = await mined(result as Hex);

          console.log("Local BSC gas used", String(r.gasUsed));
          await c.mine({ blocks: 5 });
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
      await page.goto(url + "/trial", { timeout: 60000 });
      await page
        .getByText("Mainnet testing requires", { exact: false })
        .waitFor({ state: "hidden" });
      await page.getByLabel("Lender address").fill(l);
      await page.getByLabel("Borrower address").fill(b);
      if (actor === l) {
        await btn("Check lender without wallet").click();
        await page.getByText("Read only · wallet disconnected").waitFor();
        await expect(page.getByText(address, { exact: true })).toBeVisible();
        assert.equal(walletCalls, 0);
      } else {
        const before = walletCalls;
        await btn("Check borrower without wallet").click();
        const lookup = page.locator(".trialSnapshot");
        await expect(lookup).toContainText("Offer funded");
        await expect(lookup).toContainText("Offer ends");
        await expect(lookup).toContainText("Borrower Omni ZEC");
        await expect(lookup).toContainText("Do not resend");
        await expect(lookup).toContainText(address);
        assert.equal(walletCalls, before);
      }
      await btn("Connect NoirWallet").click();
      await page
        .locator("button:has-text('Switch account'),[role=alert]:not(:empty)")
        .first()
        .waitFor();
      assert.equal(await page.getByRole("alert").first().innerText(), "");
    }
    async function step(name: string) {
      console.log(name);
      await btn("Review " + name).click();
      await page.getByRole("checkbox").check();
      await btn("Confirm in NoirWallet").click();
      await btn("Check settlement").click();
      await expect(btn("Check settlement")).toHaveCount(0, { timeout: 30000 });
      await expect(btn("Refresh finalized balances")).toBeEnabled({
        timeout: 30000,
      });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await connect();
    await step("deploy loan");
    assert.equal(keccak256((await c.getCode({ address }))!), runtimeHash);
    await step("supply usdt");
    assert.equal(await approved(l, USDT), principal);
    await step("supply usdt");
    assert.equal(await approved(l, USDT), 0n);
    assert.equal(await balance(address), principal);
    const funded = await c.snapshot();
    const loan = { address, abi: trialAbi };
    async function callCancel() {
      const hash = await c.writeContract({
        ...loan,
        functionName: "cancel",
        account: l,
      });
      await mined(hash);
    }
    await callCancel();
    assert.equal(await balance(l), principal);
    await c.revert({ id: funded });
    actor = b;
    await connect();
    await step("bridge native zec");
    await step("borrow usdt");
    assert.equal(await approved(b, wrapped), amount);
    await step("borrow usdt");
    assert.equal(await approved(b, wrapped), 0n);
    assert.equal(await balance(b), due);
    assert.equal(await balance(address, wrapped), amount);
    assert.equal((await terms())[2], 2);
    const drawn = await c.snapshot();
    const claim = {
      ...loan,
      functionName: "claimDefault" as const,
      account: l,
    };
    await assert.rejects(c.simulateContract(claim), /revert/i);
    await c.increaseTime({ seconds: 9 * 86400 + 1 });
    await c.mine({ blocks: 1 });
    await mined(await c.writeContract(claim));
    assert.equal(await balance(l, wrapped), amount);
    assert.equal((await terms())[2], 4);
    await c.revert({ id: drawn });
    await step("repay and unlock");
    assert.equal(await approved(b, USDT), due);
    await step("repay and unlock");
    assert.equal(await balance(l), due);
    assert.equal(await balance(b, wrapped), amount);
    assert.equal(await approved(b, USDT), 0n);
    assert.equal((await terms())[2], 3);
    await step("return to zcash");
    assert.equal(await balance(b, wrapped), 0n);
    assert.equal(payments, 1);
    assert.equal(sends, 8);
    console.log(
      "Passed on loopback BSC fork. Simulated NoirWallet and incoming bridge. No real payout.",
    );
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(-1300));
    throw e;
  } finally {
    anvil.kill();
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
