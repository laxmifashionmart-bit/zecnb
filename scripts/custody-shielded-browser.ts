// Loopback browser integration with Noir-compatible account fixtures, synthetic
// Zcash receipts and an ephemeral EVM chain. No extension or mainnet funds.
import { chromium, expect, type Page } from "@playwright/test";
import { strict as assert } from "node:assert";
import {
  keccak256,
  stringToHex,
  toHex,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  paymentTag,
  recipientTag,
  readLoanFile,
} from "../src/domain/private-loan";
import { parse } from "../src/domain/amount";
import { collateral } from "../src/domain/custody";

import { zAddress } from "../src/domain/vault";

export async function browserRun(
  port: number,
  desk: Address,
  lender: Address,
  borrower: Address,
  hash: Hex,
  pool: Address,
  send: (account: Address, to: Address, data: Hex) => Promise<Hex>,
) {
  const webPort = Number(process.env.CUSTODY_PORT ?? "3367");
  assert(Number.isInteger(webPort) && webPort > 0 && webPort < 65536);
  const origin = "http://127.0.0.1:" + webPort;
  const url = origin + "/custody?privacy=shielded";
  // Public ZIP 316 test vector. Only the stub below ever receives this address.
  const shielded =
    "u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0";
  const password = randomUUID();
  assert.equal(new Set([desk, lender, borrower]).size, 3);
  const price = 67_000_000_000,
    draw = "0.25",
    vault = zAddress(hash, "return"),
    script = "76a914" + hash.slice(2) + "88ac",
    fee = 15000,
    gross = collateral(parse(draw, 18), BigInt(price), 0n);
  assert.equal(gross, 106701);
  const deposit = keccak256(stringToHex("fixture V2 deposit"));
  const payout = keccak256(stringToHex("fixture V2 refund"));
  const privateValues = [shielded, deposit.slice(2), payout.slice(2), password];
  function assertPrivate(value: string) {
    assert(
      privateValues.every(
        (secret) =>
          !value.includes(secret) &&
          !value.includes(stringToHex(secret).slice(2)),
      ),
      "Loan opening leaked to a public payload or persistent journal",
    );
  }
  let funded = false,
    returned = false;
  const errors: string[] = [];
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  let active: Page | undefined;
  try {
    const checkout = async (owner: Address) => {
      const pg = await browser.newPage({
        viewport: { width: owner === desk ? 1280 : 390, height: 844 },
      });
      active = pg;
      pg.setDefaultTimeout(30000);
      pg.on("pageerror", (e) => errors.push(e.name));
      await pg.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin)
          return route.abort();
        return route.continue();
      });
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
          assertPrivate(r.postData()!);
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
              price,
              venues: ["fixture1", "fixture2"],
              time: Date.now(),
            },
          },
        }),
      );
      await pg.route("**/api/custody-proof", async (route) => {
        const data = route.request().postDataJSON();
        const id = data.id.replace(/^0x/, "");
        const paying = id === payout.slice(2);
        assert(paying ? returned : funded && id === deposit.slice(2));
        await route.fulfill({
          json: {
            txid: id,
            height: 123456,
            time: Math.floor(Date.now() / 1000),
            confirmations: 24,
            fee,
            transparentInputs: paying ? 1 : 0,
            shieldedNet: paying ? gross - fee : -(gross + fee),
            inputScripts: paying ? [script] : [],
            outputs: paying
              ? []
              : [{ amount: gross, address: vault, script, spent: returned }],
          },
        });
      });
      await pg.exposeFunction(
        "evm",
        async (request: {
          from: Address;
          to: Address;
          data: Hex;
          value: Hex;
        }) => {
          assert.deepEqual(Object.keys(request).sort(), [
            "data",
            "from",
            "to",
            "value",
          ]);
          assert.equal(request.value, "0x0");
          const { from, to, data } = request;
          assert.equal(from, owner);
          assertPrivate(data);
          return send(owner, to, data);
        },
      );
      await pg.exposeFunction(
        "nativeSend",
        async ({
          to,
          amount,
          fundingSource,
          memo,
        }: {
          to: string;
          amount: string;
          fundingSource: string;
          memo?: string;
        }) => {
          if (owner === borrower) {
            assert(!funded);
            assert.equal(fundingSource, "shielded");
            assert.equal(to, vault);
            assert.equal(parse(amount, 8), BigInt(gross));
            funded = true;
            return deposit.slice(2);
          }
          assert.equal(owner, desk);
          assert(funded && !returned);
          assert.equal(fundingSource, "transparent");
          assert.equal(to, shielded);
          assert(memo && memo.length > 0);
          assert.equal(parse(amount, 8), BigInt(gross - fee));
          returned = true;
          return payout.slice(2);
        },
      );
      await pg.addInitScript({ content: "window.__name = (fn) => fn;" });
      await pg.addInitScript(
        ({ owner, transparent, shielded }) => {
          const w = window as unknown as {
            noirwallet: unknown;
            evm: (a: unknown) => unknown;
            nativeSend: (a: unknown) => unknown;
          };
          w.noirwallet = {
            version: "2.3.0",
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
                  return { transparent, shielded };
                if (method === "zcash_chainId") return "zcash:mainnet";
                if (method === "zcash_getBalance")
                  return {
                    transparent: "0.01",
                    shielded: "0.01",
                    accounts: [
                      {
                        synced: true,
                        addresses: { transparent, shielded },
                        transparent: "0.01",
                        shielded: "0.01",
                      },
                    ],
                  };
                if (method === "zcash_getMaxTransfer")
                  return { maxAmount: "0.0099", fee: "0.00015" };
                if (method === "zcash_sendTransaction")
                  return w.nativeSend(params[0]);
                throw Error(method);
              },
            },
          };
        },
        {
          owner,
          transparent:
            owner === desk
              ? vault
              : zAddress(
                  toHex(owner === lender ? 778 : 777, { size: 20 }),
                  "return",
                ),
          shielded:
            owner === borrower
              ? shielded
              : owner === desk
                ? "u187vrwl4ampyxd5m6aj38n4ndkmj8v6gs97hkt23aps3sn5k89a0gk2smluexgdprcrtm56ezc5c7tjwlrnnl79tjtrxmqd42c5mpyz7g"
                : "u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf",
        },
      );
      await pg.goto(url, { timeout: 90000 });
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
            { timeout: 20000 },
          );
        } else
          await expect(pg.locator(".notice")).toContainText(
            "Save this Zcash ID",
          );
        assertPrivate(
          await pg.evaluate(() =>
            JSON.stringify([localStorage, sessionStorage]),
          ),
        );
        assert(
          await pg.evaluate(() => document.body.scrollWidth <= innerWidth),
        );
      };
      await click("Connect NoirWallet");
      const download = async (name: string) => {
        const file = pg.waitForEvent("download");
        await click(name);
        const result = await file;
        const content = await readFile(await result.path());
        await result.delete();
        assertPrivate(content.toString());
        return content;
      };
      const pass = () =>
        pg.getByLabel("Loan file password", { exact: true }).fill(password);
      const unlock = async (buffer: Buffer) => {
        await pg.locator("input[type=file]").setInputFiles({
          name: "loan.json",
          mimeType: "application/json",
          buffer,
        });
        await pass();
        await click("Unlock loan file");
      };
      return { pg, click, act, pass, unlock, download };
    };
    const d = await checkout(desk);
    await d.click("Set up as custodian");
    await d.act("Deploy custody pool");
    for (const participant of [lender, borrower]) {
      await d.pg.getByLabel("Participant BSC address").fill(participant);
      await d.act("Invite wallet");
    }
    const l = await checkout(lender);
    await l.click("Supply");
    await l.pg.getByLabel("Verified pool address").fill(pool);
    await l.click("Load existing pool");
    await l.click("Use max · 2 USDT");
    await l.act("Supply USDT");
    await l.act("Supply USDT");
    const b = await checkout(borrower);
    await b.pg.getByLabel("Verified pool address").fill(pool);
    await b.click("Load existing pool");
    await expect(
      b.pg.getByRole("button", { name: "Use max · 2 USDT" }),
    ).toBeEnabled();
    await b.pg.getByLabel("Borrow USDT", { exact: true }).fill(draw);
    await b.pass();
    const encrypted = await b.download("Save encrypted loan file");
    const file = await readLoanFile(encrypted.toString(), password, {
      stage: 0,
      recipient: zeroHash,
      pool,
      who: borrower,
    });
    assert.equal(file.recipient, shielded);
    privateValues.push(file.secret.slice(2));
    await b.unlock(encrypted);
    await b.act("Reserve a loan");
    await b.act("Deposit ZEC", true);
    const rawID = (pg: Page) =>
      pg.getByLabel("Zcash transaction ID", { exact: true });
    await rawID(b.pg).fill(deposit.slice(2));
    await b.act("Report ZEC deposit");
    await d.click("Refresh finalized state");
    await d.pg.getByLabel("Borrower queue").selectOption(borrower);
    await d.unlock(encrypted);
    const privateDeposit = () =>
      d.pg
        .getByLabel("Private deposit ID", { exact: true })
        .fill(deposit.slice(2));
    await d.pg
      .getByLabel("Private deposit ID", { exact: true })
      .fill(payout.slice(2));
    await d.click("Review Pay borrower");
    await expect(d.pg.locator(".notice")).toContainText(
      "does not match this loan",
    );
    await expect(d.pg.getByRole("checkbox")).toHaveCount(0);
    await privateDeposit();
    await d.act("Pay borrower");
    await b.click("Refresh finalized state");
    await b.act("Repay and unlock");
    await b.act("Repay and unlock");
    await d.click("Refresh finalized state");
    await privateDeposit();
    await d.act("Authorize ZEC return");
    await privateDeposit();
    await d.act("Return ZEC", true);
    await expect(rawID(d.pg)).toHaveValue(payout.slice(2));
    await d.act("Confirm ZEC payout");
    await b.click("Refresh finalized state");
    await rawID(b.pg).fill(deposit.slice(2));
    await b.click("Review Acknowledge receipt");
    await expect(b.pg.locator(".notice")).toContainText(
      "does not match the custodian",
    );
    await expect(b.pg.getByRole("checkbox")).toHaveCount(0);
    await rawID(b.pg).fill(payout.slice(2));
    await b.act("Acknowledge receipt");
    await expect(b.pg.getByText("Closed", { exact: true })).toBeVisible();
    await d.click("Refresh finalized state");
    await d.act("Collect spread");
    await l.click("Refresh finalized state");
    await l.act("Withdraw available USDT");
    for (const signer of [b, d, l]) {
      const journal = await signer.download("Export private journal");
      assert(JSON.parse(journal.toString()).entries.length > 0);
    }
    assert(funded && returned);
    assert.deepEqual(errors, []);
    return {
      recipient: recipientTag(file),
      deposit: paymentTag(file, "deposit", deposit),
      payout: paymentTag(file, "return", payout),
    };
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
  }
}
