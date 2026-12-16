import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { headless: true, launchOptions: { chromiumSandbox: true } },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "sentinel", use: { ...devices["Desktop Chrome"], trace: "off", screenshot: "off", video: "off" } }
  ]
});
