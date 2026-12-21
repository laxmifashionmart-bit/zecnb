import { expect, test } from "@playwright/test";
import { getAddress, toHex, zeroHash } from "viem";
import { initialPurchase, purchaseIntent } from "../../src/domain/buy";
import { approve, bindMarket, type Path } from "../../src/domain/market";
import { pilotTerms, savedSchema } from "../../src/domain/pilot";
import { USDT } from "../../src/domain/registry";
import { zAddress } from "../../src/domain/vault";
import { pilotKey, used } from "../../src/storage/pilot";
import { seal, unlock } from "../../src/storage/vault";

// Old clients saved the approval before the prompt but left it pending on
// NoirWallet's 4200 rejection of the nonce field. There was never a tx hash.
function rejectedApproval() {
  const recipient = getAddress("0x" + "1".repeat(40));
  const target = getAddress("0x" + "2".repeat(40));
  const route: Path = { venue: "V2", path: [USDT, target], fees: [] };
  const now = Date.now(),
    issued = now - 900000;
  const terms = pilotTerms.parse({
    nonce: crypto.randomUUID(),
    issued,
    recipient,
    refund: zAddress(toHex(2, { size: 20 }), "return"),
    amount: "150000",
    floor: "1000000000000000000",
    feeCap: "4000",
    shielded: true,
    buy: {
      target,
      decimals: 6,
      symbol: "IRIS",
      code: zeroHash,
      implementation: zeroHash,
      floor: "1000000",
      slip: 50,
      gasCap: "100000000000000",
      expiry: String(Math.floor(now / 1000) + 3600),
    },
  });
  const ticket = {
    deposit: zAddress(toHex(3, { size: 20 }), "return"),
    reference: "test-only",
    signature: "A".repeat(88),
    minimum: terms.floor,
    estimate: terms.floor,
    block: "100",
    expires: issued + 30000,
    deadline: issued + 3600000,
    binding: "1990000",
  };
  const order = purchaseIntent(terms, ticket.minimum);
  const { to, data } = approve(recipient, route, order.spend);
  const offer = {
    action: "approve",
    order: bindMarket(order).id,
    route,
    quote: "2000000",
    min: ticket.binding,
    deadline: String(Math.floor(now / 1000) - 120),
    block: "111",
    gas: "120000",
    gasPrice: "100000000",
    nonce: 8,
    to,
    data,
  };
  return savedSchema.parse({
    auth: { terms, signature: "0x" + "1".repeat(130) },
    ticket,
    fee: "3000",
    source: "a".repeat(64),
    purchase: { ...initialPurchase(), pending: { offer } },
  });
}

test("recover a legacy NoirWallet 4200 approval only after the pending nonce matches, without broadcasting", async ({
  page,
}) => {
  const record = rejectedApproval();
  const { auth, ticket, source, purchase } = record;
  const { offer } = purchase!.pending!;
  const password = "synthetic-noir-recovery";
  const encrypted = await seal(JSON.stringify(record), password);
  const marker = used(ticket.deposit);
  const nonceReads: unknown[] = [],
    unexpected: string[] = [],
    checks: unknown[] = [];
  let walletNonce = offer.nonce + 1;
  await page.exposeFunction("readNoir", (method: string, params: unknown) => {
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_requestAccounts" || method === "eth_accounts")
      return [auth.terms.recipient];
    if (method === "eth_getTransactionCount") {
      nonceReads.push(params);
      return toHex(walletNonce);
    }
    unexpected.push(method);
    throw Error(method);
  });
  await page.addInitScript({
    content: `const request=({method,params})=>window.readNoir(method,params);
      window.noirwallet={isNoirWallet:true,version:"2.3.0",ethereum:{request},zcash:{request}};`,
  });
  await page.route("**/api/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/health")
      return r.fulfill({ json: { publicFunding: true, zecBuys: true } });
    if (path === "/api/balances")
      return r.fulfill({
        json: { bnb: "1000000000000000", usdt: ticket.minimum, block: "150" },
      });
    if (path === "/api/zec-buy") {
      checks.push(r.request().postDataJSON());
      return r.fulfill({ json: { unused: true, nonce: offer.nonce } });
    }
    unexpected.push(path);
    return r.abort();
  });
  await page.goto("/fund");
  // Seed once. Subsequent reloads must use the app's own updated ciphertext.
  await page.evaluate(
    ({ key, encrypted, marker }) => {
      localStorage.setItem(key, encrypted);
      localStorage.setItem(marker, "1");
    },
    { key: pilotKey, encrypted, marker },
  );
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const resume = async () => {
    await page.reload();
    await page.getByLabel(/Local recovery password/).fill(password);
    await button("Open local record").click();
    await expect(page.getByText(/Zcash txid/)).toContainText(record.source!);
  };
  const box = () => page.evaluate((key) => localStorage.getItem(key), pilotKey);
  const pending = page.getByText(/Pending or unknown/);
  const confirm = page.getByRole("checkbox", {
    name: /NoirWallet rejected the nonce/,
  });
  const check = button("Check rejected approval");
  await resume();
  await expect(pending).toBeVisible();
  await button("Connect BSC").click();
  await button("NoirWallet · BNB Chain").click();
  await expect(check).toBeDisabled();
  await confirm.check();
  await check.click();
  await expect(page.getByText(/Nonce changed/i)).toBeVisible();
  await expect(pending).toBeVisible();
  expect(await box()).toBe(encrypted);
  expect(nonceReads).toHaveLength(1);
  expect(checks).toHaveLength(0);

  // A matching nonce is required both before and after the server reads BSC.
  walletNonce = offer.nonce;
  await confirm.check();
  await check.click();
  await expect(pending).toHaveCount(0, { timeout: 25000 });
  await expect(page.getByText(/Rejected approval cleared/)).toBeVisible();
  expect(nonceReads).toHaveLength(3);
  for (const params of nonceReads)
    expect(params).toEqual([auth.terms.recipient, "pending"]);
  expect(checks).toEqual([
    {
      action: "check-approval",
      auth,
      ticket,
      source,
      offer,
      paid: purchase!.paid,
    },
  ]);
  const recovered = JSON.parse(await unlock((await box())!, password));
  expect(recovered).toEqual({ ...record, purchase: initialPurchase() });
  expect(await page.evaluate((k) => localStorage.getItem(k), marker)).toBe("1");
  await resume();
  await expect(pending).toHaveCount(0);
  await expect(check).toHaveCount(0);
  await expect(button("Check provider and BSC")).toBeEnabled();
  await expect(button("Review next purchase step")).toBeDisabled();
  expect(unexpected).toEqual([]);
});
