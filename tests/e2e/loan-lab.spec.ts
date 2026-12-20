import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("Stake and borrow on the local EVM without requesting wallet access", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.exposeFunction("recordLoanRequest", (method: string) =>
    calls.push(method),
  );
  await page.addInitScript({
    content:
      "const request=({method})=>window.recordLoanRequest(method);window.noirwallet={isNoirWallet:true,ethereum:{request},zcash:{request}};window.ethereum={request}",
  });
  await page.route("**/api/borrow", (r) =>
    r.fulfill({ json: { pool: null, reference: null } }),
  );
  await page.goto("/stake");
  await expect(page.getByLabel("Supply USDT")).toBeVisible();
  await expect(
    page.getByText("Live deposits disabled", { exact: false }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Run loan demo" }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("USDT loan").fill("4");
  await expect(button("Supply USDT")).toBeDisabled();
  await page.getByLabel("USDT loan").fill("2");
  await button("Supply USDT").click();
  await button("Deposit ZEC").click();
  await button("Borrow USDT").click();
  await expect(page.getByText(/Loan delivered/)).toBeVisible();
  await expect(page.locator(".labBalance")).toHaveText(/3\s*test USDT/);
  await button("Accrue interest").click();
  await button("Repay loan").click();
  await button("Return ZEC").click();
  await button("Withdraw stake").click();
  await expect(page.getByText("Loan closed")).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  const download = page.waitForEvent("download");
  await button("Export simulation").click();
  const data = JSON.parse(
    await readFile(await (await download).path(), "utf-8"),
  );
  expect(data.scope).toContain("SIMULATION ONLY");
  expect(data.history).toHaveLength(7);
  expect(data.history[2]).toMatchObject({
    collateral: "0.01",
    debt: "2",
    cash: "18",
  });
  expect(data.history[6]).toMatchObject({
    collateral: "0",
    debt: "0",
    cash: "0",
  });
  await button("Reset").click();
  await expect(button("Supply USDT")).toBeVisible();
  await page.goto("/verify");
  const upload = page.locator("input[type=file]");
  await expect(upload).toBeEnabled();
  await upload.setInputFiles(await (await download).path());
  await expect(page.getByRole("status")).toContainText(
    "7 contract steps match",
  );
  data.history[2].debt = "0";
  await upload.setInputFiles({
    name: "altered.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(page.getByRole("status")).toContainText("altered");
  expect(calls).toEqual([]);
});
