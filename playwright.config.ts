import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
const baseURL = process.env.TEST_URL || "http://localhost:3000";
const chromium = {
  browserName: "chromium" as const,
  launchOptions: {
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined,
  },
};
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90000,
  workers: 2,
  expect: { timeout: 10000 },
  use: { baseURL, reducedMotion: "reduce" },
  projects: [
    {
      name: "desktop",
      use: { ...chromium, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      use: {
        ...chromium,
        isMobile: true,
        hasTouch: true,
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: "webkit",
      use: { browserName: "webkit", viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: process.env.TEST_URL
    ? undefined
    : {
        command: "node_modules/.bin/next start",
        url: baseURL,
        reuseExistingServer: true,
      },
});
