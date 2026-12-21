import { test, expect } from "@playwright/test";

const sample = (data: unknown) => ({
  name: "receipt.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const trade = sample({
  version: 1,
  mode: "public-bsc",
  purchase: "0x" + "b".repeat(64),
  recipient: "0x" + "1".repeat(40),
  spend: "5",
  floor: "2",
  minimum: "3",
  deadline: "1700000000",
  path: 0,
  received: "4",
});

test("private journals and funding records stay local, including on repeat selection", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/verify", (r) => {
    calls.push(r.request().method());
    return r.abort();
  });
  await page.goto("/verify");
  const input = page.locator("input[type=file]"),
    status = page.getByRole("status");
  const journal = sample({
    scope: "ZECNB custody · mainnet · private journal",
  });
  await input.setInputFiles(journal);
  await expect(status).toContainText("private custody journal");
  await page.getByRole("button", { name: "Clear receipt" }).click();
  await expect(status).toHaveText("");
  await input.setInputFiles(journal);
  await expect(status).toContainText("private custody journal");
  await input.setInputFiles(
    sample({ app: "ZECNB", zecTxid: "a".repeat(64), transactions: [] }),
  );
  await expect(status).toContainText("funding record");
  await input.setInputFiles(sample("a".repeat(16385)));
  await expect(status).toContainText("exceeds");
  await expect(
    page.getByRole("button", { name: "Check public transactions" }),
  ).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("public checks require confirmation and clearing cancels a pending check", async ({
  page,
}) => {
  let count = 0;
  let finish: () => void = () => {};
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/verify", async (r) => {
    count++;
    if (count === 1) await release;
    await r.fulfill({
      json: { result: "Purchase reverted. Gas 1 wei. No verified fill." },
    });
  });
  await page.goto("/verify");
  const input = page.locator("input[type=file]"),
    status = page.getByRole("status");
  const check = page.getByRole("button", { name: "Check public transactions" });
  await input.setInputFiles(trade);
  await expect(status).toContainText("verification is pending");
  expect(count).toBe(0);
  await check.click();
  await expect.poll(() => count).toBe(1);
  await expect(check).toBeDisabled();
  await page.getByRole("button", { name: "Clear receipt" }).click();
  finish();
  await expect(status).toHaveText("");
  await expect(check).toHaveCount(0);
  await input.setInputFiles(trade);
  await check.click();
  await expect(status).toContainText("Purchase reverted");
  await expect(page.getByText("Export public evidence")).toHaveCount(0);
  expect(count).toBe(2);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
