import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("hero controls, keyboard, contrast and reduced motion", async ({
  page: p,
}, info) => {
  await p.goto("/");
  await p.getByRole("slider").press("Home");
  await expect(p.getByRole("status")).toContainText("Swap skipped");
  await p.getByRole("slider").press("End");
  await expect(p.getByRole("status")).toContainText("Minimum met");
  await p.getByLabel("Increase minimum").click();
  await expect(p.getByText("47.10 CAKE")).toBeVisible();
  expect(
    await p
      .locator(".trail i")
      .evaluate((e) => getComputedStyle(e).animationName),
  ).toBe("none");
  await p.reload();
  await p.evaluate(() => document.fonts.ready.then(() => true));
  await p.evaluate(() => window.scrollTo(0, 0));
  if (info.project.name !== "webkit")
    await p.screenshot({
      path: "docs/evidence/" + info.project.name + "-home.png",
    });
  const a = await new AxeBuilder({ page: p })
    .withRules(["color-contrast", "button-name", "link-name", "label"])
    .analyze();
  expect(a.violations.map((x) => x.id)).toEqual([]);
});
test("no wallet and unavailable quotes", async ({ page: p }) => {
  await p.route("**/api/**", (route) =>
    route.fulfill({ status: 503, body: "{}" }),
  );
  await p.goto("/trade");
  await p.getByRole("button", { name: "Connect BSC" }).click();
  await expect(p.getByText(/No EVM wallet/)).toBeVisible();
  await p.getByText("Close", { exact: true }).click();
  await p.getByLabel("Budget · USDT").fill("67");
  await p.getByLabel("Your minimum · CAKE").fill("47");
  await expect(p.getByRole("status")).toContainText("unavailable");
  await expect(p.getByText("Preview funding")).toBeDisabled();
  expect(await p.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(
    true,
  );
});
test("BSC account switch invalidates session", async ({ page: p }) => {
  await p.route("**/api/**", (route) =>
    route.fulfill({ status: 503, body: "{}" }),
  );
  await p.addInitScript(() => {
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
  await p.goto("/portfolio");
  await p.getByRole("button", { name: "Connect BSC" }).click();
  await p.getByText("Browser wallet").click();
  await p.getByText("0x1111…1111").waitFor();
  await p.evaluate(() => window.dispatchEvent(new Event("accountsChanged")));
  await expect(p.getByText(/Wallet connection changed/)).toBeVisible();
  await expect(p.getByRole("button", { name: "Connect BSC" })).toBeVisible();
});
test("private orders, hostile inputs and receipt verification", async ({
  page: p,
  browser,
  baseURL,
}) => {
  await p.goto("/demo");
  await p.getByText("Set your terms").waitFor();
  await p.getByRole("button", { name: "Review funding" }).click();
  await p.goto("/orders");
  await p.getByText("View receipt").click();
  const link = p.url();
  await expect(p.getByText("Order receipt")).toBeVisible();
  const other = await browser.newPage();
  await other.goto(link);
  await expect(other.getByText(/No matching local/)).toBeVisible();
  await other.close();
  await p.goto(baseURL + "/verify");
  await p
    .locator("input")
    .setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        '{"mode":"public-bsc","purchase":"javascript:alert(1)"}',
      ),
    });
  await expect(p.getByRole("status")).toContainText("Invalid");
});
test("server gates and CSP", async ({ request, baseURL }) => {
  const r = await request.get("/");
  expect(r.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(r.headers()["referrer-policy"]).toBe("no-referrer");
  const post = (path: string, data: unknown, origin = baseURL!) =>
    request.post("/api/" + path, {
      headers: { Origin: origin },
      data: data as object,
    });
  for (const path of [
    "funding/prepare",
    "funding/send",
    "return",
    "approve",
    "purchase",
  ])
    expect((await post(path, { enabled: true })).status()).toBe(403);
  expect(
    (
      await post("quote", {
        url: "http://invalid",
        method: "eth_sendTransaction",
      })
    ).ok(),
  ).toBe(false);
  expect(
    (await post("quote", { spend: "1" }, "https://cross.invalid")).status(),
  ).toBe(403);
  expect((await post("verify", { x: "x".repeat(17000) })).ok()).toBe(false);
  expect((await request.get("/api/quote?spend=123")).ok()).toBe(false);
  expect((await request.get("/docs/ZECNB-Master-Prompt.md")).status()).toBe(
    404,
  );
});
