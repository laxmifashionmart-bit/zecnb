import { test, expect } from "@playwright/test";
test("loan rehearsal monitors debt, blocks a risky opening and returns collateral only after repayment", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/borrow", async (route) => {
    const req = route.request();
    if (req.method() === "GET")
      return route.fulfill({
        json: {
          time: Date.now(),
          zec: 500,
          usdc: 1,
          liquidity: "9999999999",
          max: 6000,
          liquidation: 6500,
          apy: 0.05,
          minimum: "1000000",
          withdrawal: "1000000",
          fee: "47000",
          relay: false,
        },
      });
    const data = req.postDataJSON();
    calls.push(data.action);
    if (data.action === "position")
      return route.fulfill({
        json: {
          time: Date.now(),
          position: {
            collateral: "100000000",
            debt: "1500000000",
            fees: "0",
            interest: "1",
            inFlight: "0",
            pending: "1",
          },
        },
      });
    expect(Object.keys(data).sort()).toEqual(["action", "amount"]);
    return route.fulfill({
      json: {
        route: {
          asset:
            "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near",
          input:
            data.action === "repayment" ? "15100000000000000000" : data.amount,
          output:
            data.action === "repayment" ? data.amount : "14999900000000000000",
          minimum:
            data.action === "repayment" ? data.amount : "14900000000000000000",
          decimals: 18,
          seconds: 20,
          expires: Date.now() + 30000,
        },
      },
    });
  });
  await page.goto("/borrow");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const open = btn("Rehearse collateral deposit");
  await expect(open).toBeEnabled();
  await page.getByLabel("Borrow USDC", { exact: true }).fill("40");
  await expect(open).toBeDisabled();
  await page.getByLabel("Borrow USDC", { exact: true }).fill("15");
  await page.getByLabel("ZEC price drop").fill("65");
  await expect(
    page.getByText("Liquidation risk", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("ZEC price drop").fill("0");
  await btn("Quote BSC payout").click();
  await expect(page.getByText(/dry quote only/)).toBeVisible();
  await expect(page.getByText(/0.01047 ZEC/)).toBeVisible();
  await expect(
    page.getByText(/Templar relay access is not configured/),
  ).toBeVisible();
  await btn("Quote USDT repayment").click();
  await expect(page.getByText("0.2 more USDT")).toBeVisible();
  await page.getByLabel("Borrow USDC", { exact: true }).fill("14");
  await expect(page.getByText("0.2 more USDT")).toHaveCount(0);
  await page.getByLabel("Borrow USDC", { exact: true }).fill("15");
  await btn("Quote BSC payout").click();
  await expect(page.getByText(/dry quote only/).first()).toBeVisible();
  await open.click();
  await btn("Rehearse borrowing 15 USDC").click();
  await btn("Rehearse conversion to BSC USDT").click();
  await expect(page.getByText("14.9 USDT", { exact: true })).toBeVisible();
  await expect(btn("Rehearse ZEC withdrawal")).toHaveCount(0);
  await page.getByLabel("Adjustment amount").fill("0.02");
  await btn("Add ZEC").click();
  await page.getByLabel("Adjustment amount").fill("1");
  await btn("Repay USDC").click();
  await expect(btn("Rehearse ZEC withdrawal")).toHaveCount(0);
  await btn("Rehearse full repayment").click();
  await btn("Rehearse ZEC withdrawal").click();
  await expect(page.getByText("0.11953 ZEC", { exact: true })).toBeVisible();
  await btn("Reset rehearsal").click();
  await page.getByLabel("NEAR account", { exact: true }).fill("test.near");
  await btn("Check position").click();
  await expect(page.getByText("Recorded debt")).toBeVisible();
  expect(calls).toEqual(["payout", "repayment", "payout", "position"]);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "test.near",
  );
  await btn("Stop monitoring").click();
  await expect(page.getByText("Recorded debt")).toHaveCount(0);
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
