import { expect, test } from "@playwright/test";
test("unconfigured bridge exposes only isolated evidence and never requests a wallet", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    for (const k of ["noirwallet", "ethereum"])
      Object.defineProperty(window, k, {
        get() {
          throw Error("unexpected wallet request");
        },
      });
  });
  await page.goto("/bridge");
  await expect(page.getByText("Test deployment required")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Connect NoirWallet" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "6 · Payout" }).click();
  await expect(page.getByText(/Two signatures released/)).toBeVisible();
  const log = await (await page.request.get("/bridge-regtest.json")).json();
  expect(log.scope).toContain("LOCAL ONLY");
  expect(log.events).toHaveLength(14);
  await expect(page.getByText(log.events[11].tx)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
