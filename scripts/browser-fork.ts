import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { setTimeout as wait } from "node:timers/promises";
import { formatUnits, type Address } from "viem";
import { type Intent, type Wire, assertCall, swap } from "../src/domain/market";
import type { Review } from "../src/adapters/engine";
import type { Proof } from "../src/domain/proof";
import { seconds } from "../src/domain/amount";

export async function browserFork(
  rpc: string,
  account: Address,
  refresh: () => Promise<void>,
) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(rpc));
  const port = 32000 + Math.floor(Math.random() * 5000),
    base = "http://127.0.0.1:" + port;
  const app = spawn(
    "node_modules/.bin/next",
    ["start", "-H", "127.0.0.1", "-p", String(port)],
    {
      stdio: "ignore",
      env: {
        ...process.env,
        BSC_RPC_URL: rpc,
        BSC_FALLBACK_RPC_URL: rpc,
        ONECLICK_API_KEY: "",
        ZECNB_ALLOW_DRY: "false",
      },
    },
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const dir = "playwright-report/any";
  mkdirSync(dir, { recursive: true });
  async function capture(name: string) {
    // Mark test-only screenshots without adding a production simulation switch.
    await page.evaluate(() => {
      const notice = document.createElement("div");
      notice.id = "fork-notice";
      notice.style.cssText =
        "text-align:center;background:#ffca32;color:#090a0c;font:12px monospace;padding:5px";
      notice.innerText = "LOCAL FORK · SYNTHETIC FUNDS";
      const host = document.querySelector("dialog[open]") || document.body;
      host.prepend(notice);
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      if (width === 390 && name === "routes")
        await page.getByRole("button", { name: "Chart & routes" }).click();
      await page.waitForTimeout(200);
      await page.screenshot({
        path: dir + "/" + name + "-" + width + ".png",
        fullPage: true,
      });
      if (width === 390 && name === "routes")
        await page.getByRole("button", { name: "Order", exact: true }).click();
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
        "Overflow " + name,
      );
    }
    await page.evaluate(() => document.getElementById("fork-notice")?.remove());
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  let unexpected = 0;
  page.setDefaultTimeout(16000);
  page.on("pageerror", (e) => console.log("browser", e.message.slice(0, 120)));
  page.on("response", (r) => {
    if (!r.ok() && !r.url().includes("history"))
      console.log("http", r.status(), new URL(r.url()).pathname);
  });
  await page.addInitScript({
    content:
      "window.ethereum={request:({method})=>{if(method==='eth_chainId')return '0x38';if(['eth_accounts','eth_requestAccounts'].includes(method))return ['" +
      account +
      "'];throw Error('No wallet writes')}}",
  });
  let queue = Promise.resolve();
  await page.route("**/api/**", async (route) => {
    const key = route.request().url().split("/api/")[1];
    if (["price", "discover", "history", "markets"].includes(key))
      return route.fulfill({
        status: key === "history" ? 503 : 200,
        json: key === "discover" ? [] : null,
      });
    if (
      !["health", "asset", "quote", "review", "balances", "verify"].includes(
        key,
      )
    ) {
      unexpected++;
      return route.abort();
    }
    queue = queue
      .then(async () => {
        await refresh();
        const response = await route.fetch({ timeout: 25000 });
        await route.fulfill({ response });
      })
      .catch(async (e) => {
        console.log("Route error", key, e.name);
        await route.abort().catch(() => undefined);
      });
    return queue;
  });
  async function close() {
    await browser.close();
    app.kill();
  }
  try {
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(base + "/api/health")
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await wait(200);
    }
    assert(app.exitCode === null);
  } catch (e) {
    await close();
    throw e;
  }
  const by = (name: string) => page.getByRole("button", { name, exact: true });
  async function connect() {
    await by("Select token").waitFor();
    await by("Connect BSC").click();
    await page.getByText("Browser wallet").click();
    await by("0x" + account.slice(2, 6) + "…" + account.slice(-4)).waitFor();
  }
  let first = true;
  async function select(target: Address, d: number) {
    await refresh();
    await page.goto(base + "/trade");
    await connect();
    await by("Select token").click();
    if (first) await capture("selector");
    const search = page.getByLabel("Search markets");
    await search.fill(target);
    await by("Import IRIS")
      .waitFor({ timeout: 25000 })
      .catch(async (e) => {
        console.log(await page.locator(".drawer").innerText());
        throw e;
      });
    await expect(
      page.getByRole("dialog", { name: "Select a token" }),
    ).toContainText(d + " decimals");
    if (first) await capture("import");
    await by("Import IRIS").click();
    await expect(page.locator(".ticket")).toContainText(target);
    await page.getByText("Use existing USDT").click();
  }
  async function quote(t: Intent, expected: Review) {
    if (t.side === "buy") await select(t.target, t.decimals);
    else {
      await refresh();
      await page.goto(
        base + "/trade?chain=56&token=" + t.target + "&side=sell",
      );
      await connect();
    }
    const buy = t.side === "buy";
    await page
      .getByLabel(buy ? "Budget · USDT" : "Amount · IRIS")
      .fill(formatUnits(t.spend, buy ? 18 : t.decimals));
    await page
      .getByLabel("Your minimum")
      .fill(formatUnits(t.floor, buy ? t.decimals : 18));
    await page.getByLabel("Gas limit").fill("1");
    await page
      .getByLabel("Latest trade")
      .fill(new Date(Number(t.expiry) * 1000).toISOString().slice(0, 16));
    await expect(page.getByTestId("binding")).toContainText(
      formatUnits(expected.min, buy ? t.decimals : 18),
      { timeout: 25000 },
    );
    if (first) {
      await page.locator("#comparison summary").click();
      await capture("routes");
      await page.getByLabel("Your minimum").fill("900000");
      await expect(page.getByRole("status")).toContainText(
        "Below your minimum",
        { timeout: 15000 },
      );
      await expect(by("Review exact call")).toBeDisabled();
      await capture("skipped");
      await page
        .getByLabel("Your minimum")
        .fill(formatUnits(t.floor, t.decimals));
    }
  }
  async function review(t: Intent, expected: Review) {
    await refresh();
    const refreshed = page.waitForResponse(
      async (r) =>
        r.url().endsWith("/api/quote") &&
        r.ok() &&
        (await r.json()).wallet?.allowance ===
          (expected.action === "swap" ? String(t.spend) : "0"),
    );
    await by("Refresh quote").click();
    await refreshed;
    await page.waitForTimeout(250);
    const button = by("Review exact call");
    await expect(button).toBeEnabled({ timeout: 18000 });
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/review"),
    );
    await button.click();
    const result = await response;
    assert(result.ok(), "Review HTTP " + result.status());
    const v: Wire<Review> = await result.json();
    await expect(page.getByTestId("calldata")).toHaveText(v.call.data);
    assert.equal(v.action, expected.action);
    assert.equal(v.min, String(expected.min));
    const deadline = BigInt(v.deadline);
    assert(
      deadline > seconds(Date.now()) &&
        deadline <= seconds(Date.now()) + 90n &&
        deadline <= t.expiry,
    );
    const call = { ...v.call, value: 0n as const };
    assert.equal(v.call.value, "0");
    assertCall(
      call,
      v.action === "swap"
        ? swap(account, expected.route, t.spend, expected.min, deadline)
        : expected.call,
    );
    console.log("Production preview", t.side, v.action, t.target);
    return { call, deadline };
  }
  async function receipt(p: Proof) {
    await page.goto(base + "/verify");
    await page.locator("input[type=file]").setInputFiles({
      name: "local.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(p)),
    });
    await by("Check public transactions").click();
    await expect(page.getByRole("status")).toContainText("Finalized BSC", {
      timeout: 20000,
    });
    if (first) await capture("success");
    await by("Save public details on this device").click();
    await page.goto(base + "/orders");
    await page.reload();
    await expect(page.getByText(p.purchase, { exact: true })).toBeVisible();
    assert.equal(unexpected, 0);
    first = false;
  }
  async function blocked(token: Address) {
    await select(token, 6);
    await page.getByLabel("Budget · USDT").fill("25");
    await page.getByLabel("Your minimum").fill("1");
    await expect(page.getByRole("status")).toContainText("No supported route", {
      timeout: 20000,
    });
    await expect(by("Review exact call")).toBeDisabled();
    await capture("blocked");
    assert.equal(unexpected, 0);
  }
  return { quote, review, receipt, close, blocked };
}
