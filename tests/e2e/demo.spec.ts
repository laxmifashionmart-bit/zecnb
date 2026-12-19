import { test, expect, type Page } from "@playwright/test";
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
async function pause(p: Page) {
  await expect(p.getByRole("button", { name: "Pause" })).toBeVisible();
  await click(p, "Pause");
}
for (const scenario of ["Limit met", "Market drops", "Drops after approval"]) {
  test(scenario, async ({ page: p, baseURL }, info) => {
    const leaks: string[] = [];
    await p.addInitScript(() => {
      Object.defineProperty(window, "ethereum", {
        get: () => {
          console.error("wallet accessed");
          throw Error();
        },
      });
      window.addEventListener("eip6963:requestProvider", () =>
        console.error("wallet accessed"),
      );
    });
    p.on("console", (m) => {
      if (m.text() === "wallet accessed") leaks.push("wallet");
    });
    p.on("request", (r) => {
      if (!r.url().startsWith(baseURL + "/") || r.url().includes("/api/"))
        leaks.push(r.url());
    });
    await p.goto("/demo");
    await p.getByText("Set your terms").waitFor();
    await pause(p);
    await p.getByLabel("Scenario").selectOption(scenario);
    await click(p, "Review funding");
    await click(p, "Cancel");
    await click(p, "Review funding");
    await click(p, "Simulate funding");
    const next = async () => {
      await p.getByText("Next step").waitFor();
      await p.reload();
      await p.getByText("Next step").waitFor();
      await expect(
        p.getByRole("button", { name: "Play", exact: true }),
      ).toBeVisible();
      await click(p, "Next step");
    };
    await next();
    // Both pending phases display "Next step". Wait for the state committed
    // under the replay lock before reloading or we can replay the first phase.
    await expect(
      p.getByRole("heading", { name: "Verifying arrival", exact: true }),
    ).toBeVisible();
    await next();
    if (scenario !== "Market drops") {
      await click(p, "Approve 67 USDT");
      await next();
    }
    if (scenario === "Limit met") {
      await click(p, "Review purchase");
      await click(p, "Cancel");
      await click(p, "Review purchase");
      await click(p, "Simulate purchase");
      await next();
      await expect(p.getByText("Purchase complete")).toBeVisible();
    } else {
      await expect(p.getByText("Swap skipped")).toBeVisible();
      await expect(p.getByText("46.99 CAKE")).toBeVisible();
      await expect(p.getByText("67.00 USDT")).toHaveCount(2);
      await expect(
        p.getByText("Purchase requests").locator(".."),
      ).toContainText("0");
    }
    await p.evaluate(() => scrollTo(0, 0));
    expect(
      await p.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
    if (info.project.name !== "webkit")
      await p.screenshot({
        path:
          "docs/evidence/" +
          info.project.name +
          "-" +
          scenario.replaceAll(" ", "-") +
          ".png",
      });
    await click(p, "View receipt");
    const file = p.waitForEvent("download");
    await click(p, "Export redacted receipt");
    const data = JSON.parse(
      await (await file).createReadStream().then(async (s) => {
        let str = "";
        for await (const c of s) str += c;
        return str;
      }),
    );
    expect(data.requests).toBe(scenario === "Limit met" ? 1 : 0);
    expect(JSON.stringify(data)).not.toMatch(
      /0x|address|txid|digest|created|recipient/i,
    );
    expect(leaks).toEqual([]);
  });
}
test("two tabs, unknown status, offline", async ({ page: p, context }) => {
  await p.goto("/demo");
  await p.getByText("Set your terms").waitFor();
  await p.getByLabel("Scenario").selectOption("Unknown status");
  await click(p, "Review funding");
  const other = await context.newPage();
  await other.goto("/demo");
  await other.getByText("Simulate funding").waitFor();
  await context.setOffline(true);
  await click(p, "Simulate funding");
  await expect(other.getByText("Tracking ZEC")).toBeVisible();
  await click(p, "Check again");
  await expect(p.getByText(/Provider status unknown/)).toBeVisible();
});
