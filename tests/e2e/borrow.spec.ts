import { test, expect } from "@playwright/test";
test("independent USDT estimates show liquidation and idle lender risk without wallet access", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/borrow", (r) => {
    calls.push(r.request().method());
    return r.fulfill({
      json: {
        pool: null,
        reference: {
          time: Date.now(),
          price: 50000000000,
          venues: ["Kraken", "Coinbase"],
        },
      },
    });
  });
  await page.goto("/borrow");
  await expect(page.getByText(/Live deposits disabled/)).toBeVisible();
  await expect(page.getByText("4.0000 USDT")).toBeVisible();
  await page.getByLabel("Borrow USDT").fill("5");
  await expect(page.getByText(/Over the starting limit/)).toBeVisible();
  await page.getByLabel("ZEC price drop").fill("95");
  await expect(
    page.getByText("Liquidation risk", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Supply estimate" }).click();
  await expect(page.getByText("4.80%")).toBeVisible();
  await page.getByLabel("Pool utilization").fill("0");
  await expect(page.getByText("0.000000 USDT")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Confirm in Noir/ }),
  ).toHaveCount(0);
  expect(calls).toEqual(["GET"]);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("stale prices block new loans and the API rejects submissions", async ({
  page,
  request,
  baseURL,
}) => {
  const result = await request.post("/api/borrow", {
    headers: { Origin: baseURL! },
    data: { action: "submit" },
  });
  expect(result.ok()).toBe(false);
  await page.route("**/api/borrow", (r) =>
    r.fulfill({ json: { time: Date.now() - 120000 } }),
  );
  await page.goto("/borrow");
  await expect(page.getByText(/New plans paused/)).toBeVisible();
  await expect(page.getByText("Rehearse collateral deposit")).toHaveCount(0);
});

test("Noir compatibility check is local and asks for no permissions", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.exposeFunction("observeWallet", (method: string) =>
    calls.push(method),
  );
  await page.addInitScript({
    content: `
 const request=({method})=>window.observeWallet(method)
 window.noirwallet={isNoirWallet:true,version:"2.1.0",zcash:{request},ethereum:{request},multichain:{getTokenList:request}}
 `,
  });
  await page.goto("/fund");
  await page.getByRole("button", { name: "Connect Noir", exact: true }).click();
  await page.getByRole("button", { name: "Check Noir compatibility" }).click();
  await expect(page.getByRole("dialog")).toContainText("EVM detected");
  await expect(page.getByRole("dialog")).toContainText("Token list");
  expect(calls).toEqual([]);
});
