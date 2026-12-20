import { test, expect } from "@playwright/test";
test("check the small mainnet loan without requesting wallet access", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "noirwallet", {
      get() {
        throw Error("Unexpected wallet access");
      },
    }),
  );
  const requests: unknown[] = [];
  await page.route("**/api/borrow", (r) =>
    r.fulfill({
      json: {
        reference: {
          time: Date.now(),
          price: 60000000000,
          venues: ["Coinbase", "Kraken"],
        },
      },
    }),
  );
  await page.route("**/api/trial-bridge", (r) => {
    requests.push(r.request().postDataJSON());
    return requests.length === 1
      ? r.fulfill({
          json: {
            incoming: "288300",
            returned: "256300",
            block: "123456",
            time: Date.now(),
          },
        })
      : r.fulfill({ status: 503, json: {} });
  });
  await page.goto("/trial");
  const check = page.getByRole("button", { name: "Check route and fees" });
  await check.click();
  await expect(page.getByText("0.002563 native ZEC")).toBeVisible();
  await expect(page.getByText("0.002883 wrapped ZEC")).toBeVisible();
  await expect(page.getByText(/Delivery is unverified/)).toBeVisible();
  await check.click();
  await expect(page.getByText(/Stop before funding/)).toBeVisible();
  await expect(page.getByText("0.002563 native ZEC")).toHaveCount(0);
  expect(requests).toEqual([{ action: "check" }, { action: "check" }]);
  await page.getByLabel("Lender address").fill("0x" + "1".repeat(40));
  await page.getByLabel("Borrower address").fill("0x" + "2".repeat(40));
  await expect(
    page.getByRole("button", { name: "Connect NoirWallet" }),
  ).toBeEnabled();
});
