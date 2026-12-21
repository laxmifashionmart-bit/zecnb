import { expect, test } from "@playwright/test";

test("mobile and desktop navigation reach both mainnet roles without a wallet", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".medals img")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".medals img")
        .evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBeGreaterThan(600);
  const nav = page.getByRole("navigation", { name: "Main" });
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  const narrow = await toggle.isVisible();
  const tools = narrow
    ? toggle
    : page.getByRole("button", { name: "More", exact: true });
  await tools.click();
  await expect(nav.getByText("Verify receipt")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await expect(nav.getByText("Verify receipt")).toBeHidden();
  if (narrow) await toggle.click();
  await nav.getByRole("link", { name: "Supply", exact: true }).click();
  await expect(page).toHaveURL(/\/custody\?mode=supply$/);
  await expect(
    page.getByRole("heading", { name: "Supply USDT", level: 1 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Borrow", exact: true }).click();
  await expect(page).toHaveURL(/\/custody$/);
  const draw = page.getByLabel("Borrow USDT", { exact: true });
  await draw.fill("0.25");
  await expect(
    page.getByText("0.250575342465753424 USDT").first(),
  ).toBeVisible();
  await draw.fill("2.01");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "0.01 to 2 USDT",
  );
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("proof rejects malformed IDs and compares a file without uploading it", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" || r.url().includes("/api/")) calls.push(r.url());
  });
  await page.goto("/proof#loan");
  await expect(
    page.getByRole("heading", { name: "Custodial loan" }),
  ).toBeVisible();
  await page.getByLabel("Zcash or BSC transaction ID").fill("not-a-hash");
  await page.getByRole("button", { name: "Match ID" }).click();
  await expect(page.getByText(/64-digit hexadecimal/)).toBeVisible();
  await page.getByLabel("Open evidence JSON, up to 64 KB").setInputFiles({
    name: "ids.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ tx: "a".repeat(64) })),
  });
  await expect(
    page.getByText("No recorded ID matches this input."),
  ).toBeVisible();
  await expect(page.locator('a[href*="bscscan.com/tx/"]')).toHaveCount(0);
  expect(calls).toHaveLength(0);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
