import { test, expect } from "@playwright/test";

test("wallet-scoped holdings disappear on hide and account changes", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.request().url().endsWith("/api/balances")
      ? route.fulfill({
          json: {
            bnb: "168310600000000",
            usdt: "17526971846662416",
            allowance: "0",
            time: "1700000000",
            block: "9001",
          },
        })
      : route.fulfill({ status: 503, json: { reason: "Offline" } }),
  );
  await page.addInitScript(() => {
    Object.assign(window, {
      ethereum: {
        on: (e: string, f: () => void) => window.addEventListener(e, f),
        removeListener: (e: string, f: () => void) =>
          window.removeEventListener(e, f),
        request: ({ method }: { method: string }) =>
          method === "eth_chainId" ? "0x38" : ["0x" + "1".repeat(40)],
      },
    });
  });
  await page.goto("/portfolio");
  const amount = page.getByText("0.0001683106", { exact: true });
  await expect(amount).toHaveCount(0);
  await page.getByRole("button", { name: "Connect BSC" }).click();
  await page.getByText("Browser wallet").click();
  await expect(amount).toBeVisible();
  await page.getByText("Check another vault").click();
  await page.getByLabel("Pool contract").fill("bad");
  await page.getByRole("button", { name: "Check vault" }).click();
  await expect(
    page.getByText("Enter a valid pool address on BNB Chain."),
  ).toBeVisible();
  const toggle = page.getByRole("button", { name: "Toggle balances" });
  await toggle.click();
  await expect(amount).toHaveCount(0);
  await expect(page.getByText("Open a saved record")).toHaveCount(0);
  await toggle.click();
  await expect(amount).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("accountsChanged")));
  await expect(amount).toHaveCount(0);
  await expect(page.getByText("Open a saved record")).toHaveCount(0);
});
