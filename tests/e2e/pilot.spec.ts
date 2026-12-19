import { test, expect } from "@playwright/test";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

const t = (b: number) =>
  createBase58check(sha256).encode(
    Uint8Array.of(28, 184, ...new Array(20).fill(b)),
  );
test("mainnet funding rejects invalid wallet proof and never submits on connection", async ({
  page,
  request,
  baseURL,
}) => {
  const result = await request.post("/api/pilot", {
    headers: { Origin: baseURL! },
    data: {
      action: "preview",
      auth: {
        terms: {
          nonce: crypto.randomUUID(),
          issued: Date.now(),
          amount: "100000",
          feeCap: "1000",
          floor: "10",
          recipient: "0x" + "1".repeat(40),
          refund: t(4),
        },
        signature: "0x" + "1".repeat(130),
      },
    },
  });
  expect(result.ok()).toBe(false);
  // Never expose a password field before hydration and the storage check.
  const shell = await request.get("/fund");
  expect(shell.ok()).toBe(true);
  expect(await shell.text()).not.toContain('type="password"');
  await page.route("**/api/health", (r) =>
    r.fulfill({ json: { publicFunding: false } }),
  );
  await page.goto("/fund");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "route is locked",
  );
  await expect(
    page.getByRole("button", { name: /Verify wallet/ }),
  ).toBeDisabled();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});

for (const shielded of [false, true])
  test(
    "synthetic pilot only prompts after two reviews and recovers without sending again · " +
      (shielded ? "Noir V2 shielded" : "legacy transparent"),
    async ({ page }) => {
      const log: string[] = [],
        payments: unknown[] = [];
      const refund = t(3),
        deposit = t(4),
        evm = "0x" + "1".repeat(40),
        source = "d".repeat(64);
      const password = "local-test-only-passphrase";
      await page.exposeFunction(
        "recordTest",
        (method: string, args: unknown[]) => {
          log.push(method);
          if (method === "zcash_sendTransaction") payments.push(args);
        },
      );
      await page.addInitScript({
        content: `
 const request=async({method,params})=>{
 await window.recordTest(method,params||[]);
 if(method==="eth_chainId")return "0x38";
 if(method==="eth_requestAccounts"||method==="eth_accounts")return "${evm}".split(",");
 if(method==="personal_sign")return "0x"+"1".repeat(130);
 if(["zcash_requestAccounts","zcash_getAccounts","zcash_getAddresses"].includes(method))return {transparent:"${refund}",shielded:"synthetic"};
 if(method==="zcash_getBalance")return {transparent:"0.03",shielded:"${shielded ? "0.02" : "0"}",total:"0.03"};
 if(method==="zcash_getMaxTransfer")return {maxAmount:"0.02999",fee:"0.00001"};
 if(method==="zcash_sendTransaction")return "${source}";
 throw Error("Unexpected method");
 };
 window.ethereum={request};window.noirwallet={isNoirWallet:true,${shielded ? 'version:"2.1.0",ethereum:{request},' : ""}zcash:{request,on(){},removeListener(){}}};
 `,
      });
      const actions: string[] = [];
      await page.route("**/api/**", async (r) => {
        const path = new URL(r.request().url()).pathname;
        if (path === "/api/health")
          return r.fulfill({ json: { publicFunding: true } });
        if (path === "/api/balances")
          return r.fulfill({ json: { bnb: "0", usdt: "0", block: "1" } });
        if (path !== "/api/pilot") return r.abort();
        const { action, auth, ticket } = r.request().postDataJSON();
        expect(Object.keys(auth).sort()).toEqual(["signature", "terms"]);
        expect(auth.terms.recipient).toBe(evm);
        expect(auth.terms.refund).toBe(refund);
        expect(!!auth.terms.shielded).toBe(shielded);
        actions.push(action);
        const pricing = {
          minimum: auth.terms.floor,
          estimate: auth.terms.floor,
          deadline: auth.terms.issued + 3600000,
          expires: Date.now() + 30000,
        };
        if (action === "preview")
          return r.fulfill({ json: { pricing, dry: { fixture: true } } });
        if (action === "prepare")
          return r.fulfill({
            json: {
              pricing,
              ticket: {
                ...pricing,
                block: "123",
                reference: "test",
                deposit,
                signature: "A".repeat(88),
              },
            },
          });
        if (action === "recheck")
          return r.fulfill({
            json: { unused: true, signature: ticket.signature },
          });
        return r.fulfill({ json: { status: "PROCESSING", verified: false } });
      });
      const click = async (name: string | RegExp) =>
        page
          .getByRole("button", { name, exact: typeof name === "string" })
          .click();
      await page.goto("/fund");
      await expect(
        page.getByRole("heading", { name: "1. Connect your accounts" }),
      ).toBeVisible();
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      await expect(
        page.getByText(/Private pilot|invitation file|registered operator/i),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /Verify wallet/ }),
      ).toBeDisabled();
      await click("Connect Noir");
      await click("Connect Noir mainnet");
      await expect(page.getByText("Noir connected")).toBeVisible();
      if (!shielded) {
        await click("Connect BSC");
        await click("Browser wallet");
      } else {
        await expect(
          page.getByRole("button", { name: "Shielded", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        expect(log).toContain("eth_requestAccounts");
      }
      await page.getByLabel("ZEC to convert").fill("0.001");
      await page.getByLabel("Maximum network fee").fill("0.0001");
      await page.getByLabel("Minimum USDT").fill("0.1");
      await expect(
        page.getByRole("button", { name: /Verify wallet/ }),
      ).toBeDisabled();
      expect(actions).toEqual([]);
      expect(log).not.toContain("personal_sign");
      await page.getByRole("checkbox", { name: /I control/ }).check();
      await click(/Verify wallet/);
      await page.getByLabel(/Local recovery password/).fill(password);
      await click("Prepare single-use deposit");
      await expect(page.getByText(/Total estimated debit/)).toContainText(
        "0.00101 ZEC",
      );
      expect(payments).toHaveLength(0);
      await expect(
        page.getByRole("button", { name: /Open Noir/ }),
      ).toBeDisabled();
      await page.getByRole("checkbox", { name: /I accept/ }).check();
      await click(/Open Noir/);
      await expect(page.getByText(/Noir returned/)).toBeVisible({
        timeout: 25000,
      });
      expect(payments).toEqual([
        [
          {
            to: deposit,
            amount: "0.001",
            fundingSource: shielded ? "shielded" : "transparent",
          },
        ],
      ]);
      expect(
        await page.evaluate(() => JSON.stringify(localStorage)),
      ).not.toContain(refund);
      await page.reload();
      await page.getByLabel(/Local recovery password/).fill(password);
      await expect(
        page.getByRole("button", { name: "Open local record" }),
      ).toBeEnabled();
      await click("Open local record");
      await expect(page.getByText(/Zcash txid/)).toContainText(source, {
        timeout: 25000,
      });
      await click("Check provider and BSC");
      await expect(page.getByText(/Delivery unverified/)).toBeVisible();
      expect(payments).toHaveLength(1);
      expect(log).not.toContain("eth_sendTransaction");
      expect(actions).toEqual(["preview", "prepare", "recheck", "status"]);
    },
  );
