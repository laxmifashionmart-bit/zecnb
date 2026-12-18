import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
const base = process.env.TEST_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message.slice(0, 350)));
  await p.goto(base + "/trade");
  await p.getByLabel("Budget · USDT").fill("67");
  await p.getByLabel("Your minimum · CAKE").fill("47");
  await p.locator(".plot canvas").first().waitFor({ timeout: 30000 });
  await p
    .getByText(/PancakeSwap · block [0-9]+/)
    .first()
    .waitFor({ timeout: 30000 });
  await p.waitForTimeout(500);
  assert.equal(
    await p.getByRole("button", { name: "Preview funding" }).isEnabled(),
    false,
  );
  console.log(
    await p
      .getByText(/PancakeSwap · block [0-9]+/)
      .first()
      .innerText(),
  );
  console.log(await p.locator(".center .split").allInnerTexts());
  console.log("Client errors", errors);
  assert.deepEqual(errors, []);
  await p.screenshot({
    path: "docs/evidence/desktop-trade.png",
    fullPage: true,
  });
  await p.setViewportSize({ width: 390, height: 844 });
  assert(await p.evaluate(() => innerWidth >= document.body.scrollWidth));
  await p.screenshot({ path: "docs/evidence/mobile-trade.png" });
  await p.goto(base + "/markets");
  await p.getByRole("button", { name: "Recent" }).click();
  await p.getByRole("button", { name: "Favorite CAKE" }).click();
  await p.getByRole("button", { name: "Favorites", exact: true }).click();
  assert.equal(await p.locator(".tokenRow").count(), 1);
  await p.getByRole("searchbox").fill("0xinvalid");
  await p.getByText(/nonzero 20-byte/).waitFor();
  console.log("Favorite and contract filter OK");
} finally {
  await browser.close();
}
