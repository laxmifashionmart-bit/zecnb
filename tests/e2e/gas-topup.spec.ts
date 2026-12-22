import { test, expect, type Page } from "@playwright/test";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toHex, type Hex } from "viem";
import { pilotMessage } from "../../src/domain/pilot";
import { unlock } from "../../src/storage/vault";
import { CAKE } from "../../src/domain/registry";
import { nativeBNB } from "../../src/domain/gas";

async function mockQuote(page: Page) {
  const requests: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const key = new URL(route.request().url()).pathname.slice(5);
    const send = (json: unknown) => route.fulfill({ json });
    if (key === "health")
      return send({ publicFunding: true, zecBuys: true, funding: true });
    if (key === "asset")
      return send({
        asset: {
          chainId: 56,
          address: CAKE,
          kind: "bep20",
          decimals: 18,
          symbol: "CAKE",
          name: "PancakeSwap",
        },
        allowances: [],
      });
    if (key === "discover") return send([]);
    if (key === "price") return send(null);
    if (key === "borrow" || key === "pilot") {
      const req = route.request().postDataJSON();
      requests.push(req);
      return send({
        route: {
          asset: nativeBNB,
          input: req.amount,
          output: "2010000000000000",
          minimum: "1999950000000000",
          expires: Date.now() + 30000,
          decimals: 18,
        },
      });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  return requests;
}

test("gas deep link requests only an address-free quote, binds BNB and keeps the trade draft", async ({
  page,
}) => {
  const requests = await mockQuote(page);
  await page.goto("/trade?gas=1&source=shielded");
  const input = page.getByLabel("ZEC for gas", { exact: true });
  const order = page.getByLabel("You pay · ZEC");
  await expect(input).toHaveValue("0.0015");
  await order.fill("0.002");
  expect(requests).toHaveLength(0);
  const quote = page.getByRole("button", { name: "Quote BNB for gas" });
  await quote.click();
  const review = page.getByRole("button", { name: "Review BNB top-up" });
  await expect(review).toBeVisible();
  expect(requests).toEqual([{ action: "gas", amount: "150000" }]);
  await input.fill("0.0016");
  await expect(review).toHaveCount(0);
  await quote.click();
  await review.click();
  await expect(page.getByLabel("Minimum BNB to receive")).toHaveValue(
    "0.00199995",
  );
  await expect(page.getByLabel("ZEC to convert")).toHaveValue("0.0016");
  await expect(page.getByLabel("Minimum USDT to receive")).toHaveCount(0);
  await page.getByRole("button", { name: /Edit gas top-up/ }).click();
  await expect(order).toHaveValue("0.002");
  expect(requests).toEqual([
    { action: "gas", amount: "150000" },
    { action: "gas", amount: "160000" },
  ]);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("synthetic Noir-only gas onboarding starts with zero BNB, archives a verified payment and returns to the shielded draft", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(150000);
  const quotes = await mockQuote(page);
  const owner = privateKeyToAccount(generatePrivateKey());
  const address = (seed: number) =>
    createBase58check(sha256).encode(
      Uint8Array.of(28, 184, ...Array(20).fill(seed)),
    );
  const refund = address(2),
    deposit = address(3),
    source = "d".repeat(64);
  const recipient = owner.address;
  const minimum = "1999950000000000",
    amount = "2010000000000000";
  const password = "synthetic-only-passphrase";
  const destination = "0x" + "e".repeat(64);
  let settled = false;
  const messages: Hex[] = [],
    payments: unknown[] = [],
    actions: string[] = [],
    calls: string[] = [];
  await page.exposeFunction(
    "mockGasWallet",
    async (method: string, params: unknown[] = []) => {
      calls.push(method);
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_accounts" || method === "eth_requestAccounts")
        return [recipient];
      if (method === "personal_sign") {
        const raw = params[0] as Hex;
        messages.push(raw);
        return owner.signMessage({ message: { raw } });
      }
      if (
        [
          "zcash_requestAccounts",
          "zcash_getAccounts",
          "zcash_getAddresses",
        ].includes(method)
      )
        return { transparent: refund, shielded: "synthetic" };
      if (method === "zcash_getBalance")
        return {
          transparent: "0",
          shielded: settled ? "0.01849" : "0.02",
          total: settled ? "0.01849" : "0.02",
        };
      if (method === "zcash_getMaxTransfer")
        return { maxAmount: "0.01999", fee: "0.00001" };
      if (method === "zcash_sendTransaction") {
        payments.push(params);
        return source;
      }
      throw Error("Unexpected wallet method");
    },
  );
  await page.addInitScript({
    content: `
  const request=({method,params})=>window.mockGasWallet(method,params||[]);
  window.noirwallet={isNoirWallet:true, version:"2.3.0",ethereum:{request},zcash:{request,on(){},removeListener(){}}};
  `,
  });
  await page.route("**/api/balances", (r) =>
    r.fulfill({
      json: {
        bnb: settled ? amount : "0",
        usdt: "0",
        block: settled ? "35" : "30",
      },
    }),
  );
  await page.route("**/api/pilot", async (r) => {
    const { action, auth, ticket, source: txid } = r.request().postDataJSON();
    actions.push(action);
    expect(auth.terms).toMatchObject({
      recipient,
      refund,
      gasTopUp: true,
      shielded: true,
      amount: "150000",
      feeCap: "10000",
      floor: minimum,
    });
    expect(auth.terms).not.toHaveProperty("buy");
    expect(messages).toEqual([
      toHex(pilotMessage(auth.terms, new URL(baseURL!).origin)),
    ]);
    const pricing = {
      minimum,
      estimate: amount,
      deadline: auth.terms.issued + 3600000,
      expires: Date.now() + 30000,
    };
    const send = (json: unknown) => r.fulfill({ json });
    if (action === "preview") return send({ pricing, dry: { fixture: true } });
    if (action === "prepare")
      return send({
        pricing,
        ticket: {
          ...pricing,
          block: "31",
          deposit,
          reference: "fixture",
          signature: "A".repeat(88),
        },
      });
    if (action === "recheck")
      return send({ unused: true, signature: ticket.signature });
    expect(action).toBe("status");
    expect(txid).toBe(source);
    settled = true;
    return send({
      status: "SUCCESS",
      verified: true,
      source,
      recipient,
      minimum,
      delivered: amount,
      available: amount,
      destination: [destination],
      blocks: ["32"],
    });
  });
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  await page.goto("/trade?source=shielded");
  await button("Connect Noir").click();
  await button("Connect Noir mainnet").click();
  await expect(page.getByText("Noir connected")).toBeVisible();
  await expect(button(/Add BNB for gas/)).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const order = page.getByLabel("You pay · ZEC");
  const gas = page.getByLabel("Gas limit · BNB");
  const target = page.getByLabel("Your minimum · CAKE");
  await order.fill("0.002");
  await gas.fill("0.0001");
  await target.fill("0.3");
  await button("Set expiry in 2 hours").click();
  const expiry = await page
    .getByLabel("Latest trade · local time")
    .inputValue();
  await expect(button("Review ZEC purchase")).toBeDisabled();
  await button("Quote BNB for gas").click();
  await button("Review BNB top-up").click();
  expect(quotes).toEqual([{ action: "gas", amount: "150000" }]);
  expect(messages).toEqual([]);
  await page.getByLabel("Maximum network fee").fill("0.0001");
  await page.getByRole("checkbox", { name: /I control/ }).check();
  await button(/Verify wallet/).click();
  await page.getByLabel(/Local recovery password/).fill(password);
  await button("Prepare single-use deposit").click();
  await expect(button(/Open Noir/)).toBeDisabled();
  expect(payments).toEqual([]);
  await page.getByRole("checkbox", { name: /I accept/ }).check();
  await button(/Open Noir/).click();
  await expect(page.getByText(/Noir returned/)).toBeVisible({ timeout: 25000 });
  await button("Check provider and BSC").click();
  await expect(
    page.getByRole("heading", { name: "BSC delivery verified" }),
  ).toBeVisible();
  await expect(button(/Approve exact/)).toHaveCount(0);
  await button("Archive & return to trade").click();
  await expect(order).toHaveValue("0.002", { timeout: 30000 });
  await expect(gas).toHaveValue("0.0001");
  await expect(target).toHaveValue("0.3");
  await expect(page.getByLabel("Latest trade · local time")).toHaveValue(
    expiry,
  );
  await expect(button("Shielded")).toHaveAttribute("aria-pressed", "true");
  await expect(button(/Get BNB for gas/)).toContainText("0.00201 BNB");
  await expect(button("Review ZEC purchase")).toBeEnabled();
  const storage = await page.evaluate(() => ({ ...localStorage }));
  expect(storage).not.toHaveProperty("zecnb:funding:mainnet:1");
  const archives = Object.keys(storage).filter((k) =>
    k.startsWith("zecnb:completed:1:"),
  );
  expect(archives).toHaveLength(1);
  expect(
    Object.keys(storage).filter((k) =>
      k.startsWith("zecnb:funding:mainnet:1:"),
    ),
  ).toHaveLength(1);
  const encrypted = storage[archives[0]];
  for (const privateValue of [source, recipient, refund, password, deposit])
    expect(encrypted).not.toContain(privateValue);
  expect(JSON.parse(await unlock(encrypted, password))).toMatchObject({
    record: { auth: { terms: { gasTopUp: true, shielded: true } }, source },
    delivery: { amount, hashes: [destination] },
  });
  expect(actions).toEqual(["preview", "prepare", "recheck", "status"]);
  expect(payments).toEqual([
    [{ to: deposit, amount: "0.0015", fundingSource: "shielded" }],
  ]);
  expect(calls).not.toContain("eth_sendTransaction");
});

test("gas onboarding stays read-only when funding is unavailable", async ({
  page,
}) => {
  const pilot: string[] = [];
  await page.route("**/api/**", (route) => {
    const action = new URL(route.request().url()).pathname.slice(5);
    if (action === "pilot") pilot.push(action);
    if (action === "health")
      return route.fulfill({ json: { publicFunding: false, zecBuys: false } });
    if (action === "borrow")
      return route.fulfill({
        json: {
          route: {
            asset: nativeBNB,
            input: "150000",
            output: "2500000000000000",
            minimum: "2200000000000000",
            expires: Date.now() + 30000,
            decimals: 18,
          },
        },
      });
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto("/trade?gas=1");
  await expect(
    page.getByText(/Estimates only. Mainnet funding is unavailable/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Quote BNB for gas" }).click();
  await expect(page.getByText("0.0022 BNB", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review BNB top-up" }),
  ).toHaveCount(0);
  expect(pilot).toEqual([]);
});
