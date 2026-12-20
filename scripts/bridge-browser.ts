// Only use the browser fixture against a disposable, private Anvil + zcashd pair.
import { spawn } from "node:child_process";
import { strict as assert } from "node:assert";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { getAddress, type Hex, type Address } from "viem";
import { bridgeRpc } from "../src/domain/bridge";
export async function testDesk(
  input: string,
  anvil: string,
  lender: Address,
  borrower: Address,
  recipient: string,
  vault: string,
  send: (from: Address, to: Address, data: Hex) => Promise<Hex>,
  deposit: () => Promise<string>,
) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(anvil));
  const port = String(20000 + Math.floor(Math.random() * 1500)),
    url = "http://127.0.0.1:" + port + "/bridge";
  const app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
    { env: { ...process.env, ZECNB_TEST_BRIDGE: input }, stdio: "ignore" },
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  let actor = lender,
    wrongNetwork = true;
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const close = async () => {
    await browser.close();
    app.kill();
  };
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 120));
  });
  await page.route(bridgeRpc + "/**", async (r) => {
    const request = r.request(),
      json = request.postDataJSON();
    for (const call of Array.isArray(json) ? json : [json])
      assert.match(
        call.method,
        /^eth_(getBlockByNumber|chainId|getCode|getTransactionReceipt|call|getTransactionByHash|gasPrice|estimateGas|getBalance|blockNumber)$/,
      );
    const result = await fetch(anvil, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json),
    });
    await r.fulfill({
      json: await result.json(),
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.exposeFunction(
    "testNoir",
    async ({
      method,
      params,
    }: {
      method: string;
      params: Record<string, string>[];
    }): Promise<unknown> => {
      switch (method) {
        case "eth_accounts":
        case "eth_requestAccounts":
          return [actor];
        case "eth_chainId":
          return wrongNetwork ? "0x38" : "0x61";
        case "zcash_requestAccounts":
        case "zcash_getAccounts":
          return { transparent: recipient };
        case "zcash_getBalance":
          return { transparent: "1", accounts: [{ synced: true }] };
        case "zcash_getMaxTransfer":
          assert.equal(params[0].to, vault);
          return { fee: "0.00002", maxAmount: "0.99998" };
        case "zcash_sendTransaction":
          assert.deepEqual(params, [
            { to: vault, amount: "0.003", fundingSource: "transparent" },
          ]);
          return deposit();
        case "eth_sendTransaction": {
          const t = params[0];
          assert.equal(t.chainId, "0x61");
          assert.equal(getAddress(t.from), actor);
          assert.equal(t.value, "0x0");
          return send(actor, getAddress(t.to), t.data as Hex);
        }
        default:
          throw Error("Unexpected method " + method);
      }
    },
  );
  await page.addInitScript({
    content:
      'window.noirwallet={isNoirWallet:true,version:"2.2.1",ethereum:{request:window.testNoir},zcash:{request:window.testNoir}};Object.defineProperty(window,"ethereum",{get(){throw Error("unexpected second wallet")}})',
  });
  const connect = async () => {
    await btn("Connect NoirWallet").click();
    await btn("Switch account").waitFor();
  };
  try {
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await delay(100);
    }
    await page.goto(url);
    await btn("Connect NoirWallet").click();
    await expect(page.locator("main [role=status]")).toContainText(
      "BSC Testnet (97)",
    );
    wrongNetwork = false;
    await connect();
  } catch (e) {
    console.error((await page.locator("main").innerText()).slice(-510), errors);
    await close();
    throw e;
  }
  async function confirm(name: string) {
    await btn("Review " + name).click();
    await page.getByRole("checkbox").check();
    await btn("Confirm in NoirWallet").click();
    await btn("Check settlement").waitFor();
  }
  async function check() {
    await btn("Check settlement").click();
    await expect(btn("Check settlement")).toHaveCount(0);
    await expect(page.locator("main [role=status]")).toContainText(
      "Settlement checked",
    );
  }
  return {
    close,
    confirm,
    check,
    async startDeposit() {
      await btn("Switch account").click();
      actor = borrower;
      await connect();
      await confirm("Deposit test ZEC");
      await page.reload();
      await connect();
      await btn("Check settlement").click();
      await expect(page.locator("main [role=status]")).toContainText(
        "Do not resend",
      );
      await expect(btn("Review Deposit test ZEC")).toHaveCount(0);
    },
    async finish() {
      await btn("Refresh finalized state").click();
      await page.getByText("Payout attested · Repaid").waitFor();
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        390,
      );
      const event = page.waitForEvent("download");
      await btn("Export private journal").click();
      const file = await event;
      const log = JSON.parse(
        (await import("node:fs")).readFileSync(await file.path(), "utf8"),
      );
      assert.equal(log.entries.length, 8);
      assert.equal(log.phase, "Payout attested");
      assert.equal(
        log.entries.filter((e: { status: string }) => e.status === "success")
          .length,
        7,
      );
      assert.deepEqual(errors, []);
      if (process.env.BRIDGE_SCREEN)
        await page.screenshot({
          path: process.env.BRIDGE_SCREEN,
          fullPage: true,
        });
    },
    async debug() {
      console.error(
        (await page.locator("main").innerText()).slice(0, 660),
        errors,
      );
    },
  };
}
