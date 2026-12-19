import { test, expect } from "@playwright/test";
import { CAKE, USDT } from "../../src/domain/registry";
import { getAddress, zeroHash } from "viem";
const a = getAddress("0x" + "2".repeat(40)),
  b = getAddress("0x" + "3".repeat(40));
test("search, contract import, stale quote isolation and no write requests", async ({
  page,
}) => {
  let calls = 0,
    release = () => {};
  const pending = new Promise<void>((r) => {
    release = r;
  });
  const listing = (address: string) => ({
    address,
    symbol: "IRIS",
    name: address === a ? "Blue iris" : "Gold iris",
    source: "test",
    asOf: Date.now(),
  });
  const asset = (address: string) => ({
    ...listing(address),
    chainId: 56,
    decimals: address === a ? 6 : 9,
    metadataBlock: "10",
    implementation: zeroHash,
    code: zeroHash,
    kind: "bep20",
  });
  await page.route("**/api/**", async (r) => {
    const name = r.request().url().split("/api/")[1];
    const p = r.request().postDataJSON() ?? {};
    if (name === "health") return r.fulfill({ json: { funding: false } });
    if (name === "asset")
      return r.fulfill({ json: { asset: asset(p.token), allowances: [] } });
    if (name === "history") return r.fulfill({ status: 503 });
    if (name === "price") return r.fulfill({ json: null });
    if (name === "discover")
      return r.fulfill({
        json: [a, b]
          .map(listing)
          .filter((t) => t.name.toLowerCase().includes(p.query.toLowerCase())),
      });
    if (name === "quote") {
      if (p.token === a) await pending;
      const best = {
        venue: "V2",
        path: [USDT, p.token],
        fees: [],
        q: "777000000",
        gasUnits: "300000",
        liquid: true,
        impact: "12",
        pools: [],
      };
      return r.fulfill({
        json: {
          asset: asset(p.token),
          side: p.side,
          spend: p.spend,
          state: "eligible",
          min: "773115000",
          best,
          routes: [best],
          simulation: {},
          time: String(Math.floor(Date.now() / 1000)),
          gas: "1",
        },
      });
    }
    calls++;
    return r.abort();
  });
  await page.goto("/trade?chain=1&token=" + CAKE);
  await expect(page.getByText(/Invalid BSC contract/)).toBeVisible();
  const open = () => page.getByRole("button", { name: "Select token" }).click();
  await open();
  const search = page.getByLabel("Search markets");
  await search.fill("iris");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("IRIS", { exact: true })).toHaveCount(2);
  await search.fill("Blue iris");
  await expect(dialog.getByText("IRIS", { exact: true })).toHaveCount(1);
  await dialog.getByText("Blue iris").click();
  await expect(dialog).toContainText(a);
  await dialog.getByRole("button", { name: "Import IRIS" }).click();
  const started = page.waitForRequest((r) => r.url().endsWith("/api/quote"));
  await page.getByLabel("Budget · USDT").fill("25");
  await started;
  await open();
  await search.fill(b);
  await expect(dialog).toContainText("9 decimals");
  await dialog.getByRole("button", { name: "Import IRIS" }).click();
  release();
  await expect(page.locator(".ticket")).toContainText(b);
  await expect(page.getByTestId("net")).toHaveText("— IRIS");
  await expect(page.getByLabel("Budget · USDT")).toHaveValue("");
  await expect(page).toHaveURL("/trade?chain=56&token=" + b);
  await page.reload();
  await expect(page.locator(".ticket")).toContainText(b);
  await open();
  await dialog.getByRole("button", { name: "Remove IRIS" }).first().click();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(calls).toBe(0);
});
test("no-key market simulations stay offline through refresh", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) requests.push(r.url());
  });
  await page.goto("/demo#markets");
  await page.getByText("Market replay", { exact: true }).waitFor();
  await page
    .getByLabel("Simulation", { exact: true })
    .selectOption("Price drop");
  await page.getByText("Simulate review funding").click();
  await page.reload();
  await page.getByText("Check arrival").click();
  await expect(
    page.getByText("Purchase skipped", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Simulation", { exact: true })
    .selectOption("Unavailable market");
  await expect(page.getByText(/Funding blocked/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("interrupted candle feed shows dated price samples without volume", async ({
  page,
}) => {
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/**", (r) => {
    if (r.request().url().endsWith("/api/history"))
      return r.fulfill({
        json: {
          kind: "samples",
          address: CAKE,
          source: "DefiLlama",
          period: "hour",
          gaps: 0,
          bars: [
            { time: now - 3600, close: 2 },
            { time: now - 1, close: 3 },
          ],
        },
      });
    if (r.request().url().endsWith("/api/price"))
      return r.fulfill({ json: null });
    return r.fulfill({ status: 503 });
  });
  await page.goto("/trade");
  const tab = page.getByRole("button", { name: "Chart & routes" });
  if ((page.viewportSize()?.width ?? 0) <= 810) await tab.click();
  await expect(page.getByText("USD samples · No volume")).toBeVisible();
  await expect(page.getByText(/DefiLlama/)).toBeVisible();
  await expect(page.locator(".plot canvas").first()).toBeAttached();
  await expect(page.getByText("Volume · USD")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
