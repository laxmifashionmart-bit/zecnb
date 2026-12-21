import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("local reference export has no preselected IDs, metadata or remote calls", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() === "POST" ||
      r.url().includes("/api/") ||
      r.url().includes("injected.invalid")
    )
      calls.push(r.url());
  });
  await page.goto("/proof#disclose");
  const panel = page.locator("#disclose");
  const id = "0x" + "c".repeat(64);
  await panel
    .getByLabel("Open private receipt or custody journal")
    .setInputFiles({
      name: "private.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          mode: "public-bsc",
          version: 2,
          chain: 56,
          purchase: id,
          approval: "0x" + "b".repeat(64),
          recipient: "private",
          url: "https://injected.invalid",
        }),
      ),
    });
  const download = panel.getByRole("button", { name: "Download selected IDs" });
  await expect(panel.getByRole("checkbox")).toHaveCount(2);
  await expect(download).toBeDisabled();
  await panel.getByRole("checkbox", { name: /BSC · Swap/ }).check();
  const preview = panel.locator("pre");
  const expected = {
    format: "zecnb-transaction-references",
    version: 1,
    references: [{ chain: "BSC", id }],
  };
  expect(JSON.parse(await preview.innerText())).toEqual(expected);
  const pending = page.waitForEvent("download");
  await download.click();
  const file = await pending;
  expect(JSON.parse(await readFile(await file.path(), "utf8"))).toEqual(
    expected,
  );
  await panel.getByLabel("Transaction network").selectOption("Zcash");
  await panel.getByLabel("Transaction ID to add").fill("d".repeat(64));
  await panel.getByRole("button", { name: "Add ID" }).click();
  await expect(panel.getByRole("checkbox")).toHaveCount(3);
  await expect(download).toBeDisabled();
  await expect(preview).toHaveCount(0);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await panel.getByRole("button", { name: "Clear all" }).click();
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  expect(calls).toEqual([]);
});
