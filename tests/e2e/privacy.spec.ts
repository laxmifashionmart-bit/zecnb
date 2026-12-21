import { test, expect } from "@playwright/test";
test("compares disclosure without network lookups and opens the selected pool", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" || req.url().includes("/api/"))
      calls.push(req.url());
  });
  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "Open trade" })).toHaveAttribute(
    "href",
    "/trade?source=shielded",
  );
  const pick = async (name: string) =>
    page.locator("main label").filter({ hasText: name }).click();
  await pick("Evidence");
  await expect(
    page.getByRole("link", { name: "Choose references" }),
  ).toHaveAttribute("href", "/proof#disclose");
  await pick("Borrow");
  await pick("Public V1");
  await expect(
    page.getByRole("link", { name: "Open public loan" }),
  ).toHaveAttribute("href", "/custody");
  await pick("Shielded V2");
  await expect(page.getByText(/salted commitments/)).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole("link", { name: "Open shielded loan" }).click();
  await expect(page.getByText("Shielded V2", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open transparent V1" }),
  ).toHaveAttribute("href", "/custody");
  await expect(
    page.getByRole("button", { name: "Connect NoirWallet" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(calls).toEqual([]);
});
