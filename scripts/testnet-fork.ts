import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { formatEther, getAddress, toHex } from "viem";
import type { Provider } from "../src/adapters/wallet";
import {
  review97,
  submit97,
  receipt97,
  balances97,
} from "../src/adapters/testnet";
async function main() {
  const upstream = "https://bsc-testnet-rpc.publicnode.com";
  const pin =
    BigInt(
      (
        await (
          await fetch(upstream, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              method: "eth_blockNumber",
              params: [],
              id: 1,
            }),
          })
        ).json()
      ).result,
    ) - 5n;
  const port = String(22000 + Math.floor(Math.random() * 8000));
  const anvil = spawn(
    "node_modules/.bin/anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--chain-id",
      "97",
      "--fork-url",
      upstream,
      "--fork-block-number",
      String(pin),
      "--gas-price",
      "1000000000",
      "--no-rate-limit",
      "--no-storage-caching",
      "--timeout",
      "60000",
    ],
    { stdio: "ignore" },
  );
  let id = 0,
    sends = 0;
  const rpc = async (method: string, params: unknown[] = []) => {
    assert.equal(anvil.exitCode, null);
    const data = await (
      await fetch("http://127.0.0.1:" + port, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method, params, id: ++id }),
      })
    ).json();
    if (data.error) throw Error(data.error.message);
    return data.result;
  };
  const owner = getAddress("0x" + randomBytes(20).toString("hex"));
  const p: Provider = {
    request: async ({ method, params }) => {
      if (method === "eth_accounts") return [owner];
      if (method === "eth_sendTransaction") {
        sends++;
        assert.equal((params?.[0] as { chainId: string }).chainId, "0x61");
      }
      return rpc(method, params);
    },
  };
  try {
    for (let i = 0; i < 125; i++) {
      try {
        if (await rpc("anvil_getAutomine")) break;
      } catch {}
      await wait(200);
    }
    assert.equal(BigInt(await rpc("eth_blockNumber")), pin);
    await rpc("anvil_impersonateAccount", [owner]);
    await rpc("anvil_setBalance", [owner, toHex(10n ** 18n)]);
    console.log("Loopback BSC testnet fork only", pin);
    await rpc("anvil_setNextBlockTimestamp", [Math.floor(Date.now() / 1000)]);
    await rpc("anvil_mine", ["0x1"]);
    if (process.env.BROWSER_97 === "1") {
      const { chromium, expect } = await import("@playwright/test");
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
      });
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      page.setDefaultTimeout(30000);
      try {
        const base = "http://127.0.0.1:3197";
        await page.exposeFunction(
          "loopbackTest",
          async (args: Parameters<Provider["request"]>[0]) => {
            assert.equal(new URL(page.url()).origin, base);
            assert.match(
              args.method,
              /^eth_(accounts|requestAccounts|blockNumber|chainId|getBlockByNumber|getBalance|getCode|call|gasPrice|estimateGas|sendTransaction|getTransactionByHash|getTransactionReceipt)$/,
            );
            if (args.method === "eth_requestAccounts") return [owner];
            return p.request(args);
          },
        );
        await page.addInitScript({
          content: `
            window.noirwallet={isNoirWallet:true,ethereum:{request:window.loopbackTest}};
            window.ethereum={request:()=>{throw Error("Unexpected wallet provider")}};
          `,
        });
        page.on("pageerror", (e) => console.log(e.message.slice(0, 130)));
        const click = async (name: string) =>
          page.getByRole("button", { name, exact: true }).click();
        await page.goto(base + "/testnet");
        await click("Connect NoirWallet · BNB Chain");
        const steps = [
          ["test funding", "swap"],
          ["buy", "approve"],
          ["buy", "swap"],
          ["sell", "approve"],
          ["sell", "swap"],
        ];
        for (const [i, [side, action]] of steps.entries()) {
          await rpc("anvil_setNextBlockTimestamp", [
            Math.max(
              Number(
                BigInt(
                  (await rpc("eth_getBlockByNumber", ["latest", false]))
                    .timestamp,
                ),
              ) + 1,
              Math.floor(Date.now() / 1000),
            ),
          ]);
          await rpc("anvil_mine", ["0x1"]);
          await click("Review " + side);
          const confirm = "Confirm " + action + " on testnet";
          await page.getByRole("button", { name: confirm }).waitFor();
          assert(
            await page.evaluate(() => document.body.scrollWidth <= innerWidth),
          );
          if (i === 0) {
            await page.screenshot({
              path: "playwright-report/testnet-review.png",
              fullPage: true,
            });
            await page.setViewportSize({ width: 1440, height: 900 });
          }
          await click(confirm);
          await page.getByRole("button", { name: "Check receipt" }).waitFor();
          assert.equal(sends, i + 1);
          await rpc("anvil_mine", ["0x4"]);
          if (i === 1) {
            await page.reload();
            await click("Connect NoirWallet · BNB Chain");
          }
          await click("Check receipt");
          await expect(page.getByRole("status")).toContainText(
            /confirmed|Confirmed/,
            { timeout: 25000 },
          );
          console.log(side, action, await page.getByRole("status").innerText());
        }
        assert.equal(sends, 5);
        console.log("Browser fork checks passed", await balances97(p, owner));
        return;
      } catch (e) {
        console.log((await page.locator("body").innerText()).slice(-820));
        throw e;
      } finally {
        await browser.close();
      }
    }
    let input = "0.001";
    for (const side of ["Fund", "Buy", "Sell"] as const) {
      await rpc("anvil_mine", [toHex(1)]);
      const act = async () => {
        const plan = await review97(p, owner, side, input, "");
        console.log(side, plan.action, "spend", plan.spend, "min", plan.min);
        if (side === "Fund") {
          await assert.rejects(
            review97(p, owner, side, input, "999999"),
            /Below your minimum/,
          );
          await assert.rejects(
            submit97(
              {
                request: (args) =>
                  args.method === "eth_chainId"
                    ? Promise.resolve("0x38")
                    : p.request(args),
              },
              plan,
              () => assert.fail(),
            ),
            /Testnet/,
          );
          await assert.rejects(
            submit97(p, { ...plan, data: "0x00" }, () => assert.fail()),
            /changed/,
          );
          assert.equal(sends, 0);
        }
        const hash = await submit97(p, plan, () => {});
        await rpc("anvil_mine", ["0x4"]);
        const proof = await receipt97(p, plan, hash);
        console.log(proof);
        assert.equal(proof.status, "confirmed");
        if (plan.action === "swap") input = formatEther(proof.received);
        return plan.action;
      };
      if ((await act()) === "approve") assert.equal(await act(), "swap");
    }
    assert.equal(sends, 5);
    console.log("Verified full test round trip", await balances97(p, owner));
  } finally {
    anvil.kill("SIGKILL");
  }
}
main().catch((e) => {
  console.error(
    e.shortMessage ?? e.message,
    e.stack
      ?.split("\n")
      .filter((x: string) => x.includes(".ts:"))
      .slice(-5),
  );
  process.exitCode = 1;
});
