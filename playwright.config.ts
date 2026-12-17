import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { headless: true, launchOptions: { chromiumSandbox: true } },
  projects: [
    { name: "chromium", testIgnore: "**/sentinel.spec.ts", use: { ...devices["Desktop Chrome"] } },
    {
      name: "sentinel",
      testMatch: "**/sentinel.spec.ts",
      use: { ...devices["Desktop Chrome"], trace: "off", screenshot: "off", video: "off" },
    },
  ]
});
