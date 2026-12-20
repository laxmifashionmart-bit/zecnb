// Only used by custody-test on loopback. All RPC transactions go to temporary nodes.
import { chromium, expect, type Page } from "@playwright/test";
import { strict as assert } from "node:assert";
import type { Address, Hex } from "viem";
import { parse } from "../src/domain/amount";
import { testHash } from "../src/domain/bridge";
import { zAddress } from "../src/domain/vault";
import { instance } from "../src/domain/custody";
import { regtest } from "./pool-regtest";
export async function browserRun(
  port: number,
  desk: Address,
  borrower: Address,
  send: (account: Address, to: Address, data: Hex) => Promise<Hex>,
) {
  const url = "http://127.0.0.1:3367/custody";
  const z = await regtest();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  let active: Page | undefined;
  try {
    const cust = await z.rpc("getnewaddress"),
      hash = testHash(cust),
      vault = zAddress(hash, "return"),
      pool = instance(desk, hash).pool;
    let deposit = "",
      index = -1,
      returned = "";
    const checkout = async (owner: Address) => {
      const pg = await browser.newPage({
        viewport: { width: owner === desk ? 1280 : 390, height: 844 },
      });
      active = pg;
      pg.setDefaultTimeout(13000);
      pg.on("pageerror", (e) => console.error(e.message));
      await pg.route(
        /^https:\/\/(bsc-dataseed\.bnbchain\.org|bsc-rpc\.publicnode\.com)\//,
        async (route) => {
          const r = route.request();
          const headers = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "content-type",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
          };
          if (r.method() === "OPTIONS")
            return route.fulfill({ headers, status: 204 });
          const data = JSON.parse(r.postData()!);
          const result = await Promise.all(
            [data].flat().map(async (req) => {
              assert.match(
                req.method,
                /^eth_(get|chainId|call|estimateGas|gasPrice)/,
              );
              if (req.method === "eth_gasPrice")
                return { jsonrpc: "2.0", id: req.id, result: "0x2faf080" };
              const response = await fetch("http://127.0.0.1:" + port, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(req),
              });
              return response.json();
            }),
          );
          await route.fulfill({
            headers,
            json: Array.isArray(data) ? result : result[0],
          });
        },
      );
      await pg.route("**/api/borrow", (r) =>
        r.fulfill({
          json: {
            reference: {
              price: 67000000000,
              venues: ["fixture1", "fixture2"],
              time: Date.now(),
            },
          },
        }),
      );
      await pg.route("**/api/custody-proof", async (route) => {
        const id = route.request().postDataJSON().id.slice(2);
        assert(id === deposit || id === returned);
        const t = await z.rpc("getrawtransaction", id, 1);
        const outputs = t.vout.map(
          (o: { valueZat: number; scriptPubKey: { hex: string } }) => ({
            amount: o.valueZat,
            address: zAddress(
              ("0x" + o.scriptPubKey.hex.slice(6, -4)) as Hex,
              "return",
            ),
            script: o.scriptPubKey.hex,
            spent: false,
          }),
        );
        await route.fulfill({
          json: {
            txid: id,
            height: 1,
            time: Math.floor(Date.now() / 1000),
            confirmations: t.confirmations,
            fee: 10000,
            outputs,
          },
        });
      });
      await pg.exposeFunction(
        "evm",
        async ({
          from,
          to,
          data,
        }: {
          from: Address;
          to: Address;
          data: Hex;
        }) => {
          assert.equal(from, owner);
          return send(owner, to, data);
        },
      );
      await pg.exposeFunction(
        "nativeSend",
        async ({ to, amount }: { to: string; amount: string }) => {
          if (owner === borrower) {
            assert.equal(to, vault);
            assert.equal(parse(amount, 8), 852901n);
            assert(!deposit);
            deposit = await z.rpc("sendtoaddress", cust, Number(amount));
            await z.rpc("generate", 24);
            const t = await z.rpc("getrawtransaction", deposit, 1);
            index = t.vout.findIndex(
              (o: { valueZat: number }) => o.valueZat === 852901,
            );
            assert(index >= 0);
            return deposit;
          }
          assert(!returned && deposit && index >= 0);
          assert.equal(to, z.ret);
          assert.equal(parse(amount, 8), 842901n);
          const raw = await z.rpc(
            "createrawtransaction",
            [{ txid: deposit, vout: index }],
            { [z.recipient]: Number(amount) },
          );
          const signed = await z.rpc("signrawtransaction", raw);
          assert(signed.complete);
          returned = await z.rpc("sendrawtransaction", signed.hex);
          await z.rpc("generate", 24);
          return returned;
        },
      );
      await pg.addInitScript({ content: "window.__name = (fn) => fn;" });
      await pg.addInitScript(
        ({ owner, transparent }) => {
          const w = window as unknown as {
            noirwallet: unknown;
            evm: (a: unknown) => unknown;
            nativeSend: (a: unknown) => unknown;
          };
          w.noirwallet = {
            version: "2.2.1",
            isNoirWallet: true,
            ethereum: {
              request: async ({
                method,
                params,
              }: {
                method: string;
                params: unknown[];
              }) => {
                if (method === "eth_chainId") return "0x38";
                if (
                  method === "eth_accounts" ||
                  method === "eth_requestAccounts"
                )
                  return [owner];
                if (method === "eth_sendTransaction") return w.evm(params[0]);
                throw Error(method);
              },
            },
            zcash: {
              request: async ({
                method,
                params,
              }: {
                method: string;
                params: unknown[];
              }) => {
                if (
                  method === "zcash_getAccounts" ||
                  method === "zcash_requestAccounts"
                )
                  return { transparent };
                if (method === "zcash_getBalance")
                  return { transparent: "0.01", accounts: [{ synced: true }] };
                if (method === "zcash_getMaxTransfer")
                  return { maxAmount: "0.0099", fee: "0.0001" };
                if (method === "zcash_sendTransaction")
                  return w.nativeSend(params[0]);
                throw Error(method);
              },
            },
          };
        },
        { owner, transparent: owner === desk ? vault : z.ret },
      );
      await pg.goto(url);
      await pg.waitForLoadState("networkidle");
      const click = async (name: string) => {
        active = pg;
        await pg.getByRole("button", { name, exact: true }).click();
      };
      const act = async (name: string, zec = false) => {
        console.log("Checking", name);
        await click("Review " + name);
        await pg.getByRole("checkbox").check();
        await click("Confirm in NoirWallet");
        if (!zec) {
          await click("Check settlement");
          await expect(pg.locator(".notice")).toContainText(
            "settlement verified",
          );
        } else await expect(pg.locator(".notice")).toContainText("sent once");
        assert(
          await pg.evaluate(() => document.body.scrollWidth <= innerWidth),
        );
      };
      await click("Connect NoirWallet");
      return { pg, click, act };
    };
    const d = await checkout(desk);
    await d.click("Set up as custodian");
    await d.act("Deploy custody pool");
    await d.pg.getByLabel("Participant BSC address").fill(borrower);
    await d.act("Invite wallet");
    await d.click("Supply");
    await d.act("Supply USDT");
    await d.act("Supply USDT");
    const b = await checkout(borrower);
    await b.pg.getByLabel("Verified pool address").fill(pool);
    await b.click("Load existing pool");
    await b.pg.getByLabel("Borrow USDT", { exact: true }).fill("2.01");
    await expect(
      b.pg.getByRole("button", { name: "Review Reserve a loan" }),
    ).toBeDisabled();
    await b.click("Use max · 2 USDT");
    await b.act("Reserve a loan");
    await b.act("Deposit ZEC", true);
    await b.pg.reload();
    await b.pg.waitForLoadState("networkidle");
    await b.click("Connect NoirWallet");
    await expect(b.pg.getByText("Review Deposit ZEC")).toHaveCount(0);
    await b.act("Report ZEC deposit");
    await d.click("Custodian");
    await d.click("Refresh finalized state");
    await d.pg.getByLabel("Borrower queue").selectOption(borrower);
    await d.act("Pay borrower");
    await b.click("Refresh finalized state");
    await b.act("Repay and unlock");
    await b.act("Repay and unlock");
    await d.click("Refresh finalized state");
    await d.act("Authorize ZEC return");
    await d.act("Return ZEC", true);
    await d.act("Confirm ZEC payout");
    await b.click("Refresh finalized state");
    await expect(b.pg.getByText("Closed", { exact: true })).toBeVisible();
    await d.act("Collect spread");
    await d.click("Supply");
    await d.act("Withdraw available USDT");
    assert.equal(await z.rpc("gettxout", deposit, index), null);
    console.log(
      "PASS Noir provider fixture, two browsers, native regtest return after repayment, BSC bytecode on loopback.",
    );
  } catch (e) {
    console.error(
      (
        await active
          ?.locator(".notice")
          .innerText()
          .catch(() => "")
      )?.slice(0, 220),
    );
    throw e;
  } finally {
    await browser.close();
    await z.close();
  }
}
