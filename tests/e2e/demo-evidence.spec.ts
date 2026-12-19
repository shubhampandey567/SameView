import { test, expect } from "@playwright/test";
import { staticDemoServer } from "../../apps/demo/scripts/serve.mjs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const root = resolve("apps/demo/out");
let origin: string;
const server = staticDemoServer();
test.beforeAll(async () => {
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No address");
  origin = "http://127.0.0.1:" + address.port;
});
test.afterAll(async () => { await new Promise<void>(done => server.close(() => done())); });
test("demo-ci-positive-valid", async ({ page }) => {
  await page.goto(origin);
  await expect(page.getByTestId("evidence-status")).toHaveText("Verified");
  await expect(page.getByTestId("evidence-screenshot")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByTestId("variant-screenshot")).toHaveCount(4);
  for (const image of await page.locator("article img").all()) await expect(image).toHaveAttribute("src", /^blob:/);
});
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`demo-responsive-${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(origin);
    await expect(page.getByTestId("assignee-select")).toBeVisible();
    await expect(page.getByTestId("status-chip")).toBeVisible();
    await expect(page.getByRole("button", { name: "Share link" })).toBeVisible();
    await expect(page.getByTestId("evidence-status")).toHaveText("Verified");
    await expect(page.getByTestId("evidence-screenshot")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
for (const scenario of ["wrong-IDs-in-deceptive-unfiltered", "invalid PNG bytes", "omitted variant key", "screenshotPath", "screenshotSha256", "manifest 302", "3xx", "bad-sha", "missing-artifact", "wrong-variant", "wrong-fixture", "cross-variant-path", "wrong-verdict", "malformed-report-schema", "wrong-parsed-verdict", "screenshot-digest", "report-digest"]) {
  test("demo-ci-" + scenario, async ({ page }) => {
    const variant = "deceptive-unfiltered";
    const reportPath = "/ci-evidence/reports/" + variant + ".json";
    const pngPath = "/ci-evidence/screenshots/" + variant + ".png";
    const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
    const altered = JSON.parse(await readFile(resolve(root, "ci-evidence/reports/deceptive-unfiltered.json"), "utf8"));
    altered.idDiff.recipientIds[0] = "#103";
    altered.idDiff.extraIds[0] = "#103";
    const replacement = scenario === "malformed-report-schema" ? Buffer.from(JSON.stringify({schemaVersion:"1.0",verdict:"MISMATCH"}))
      : scenario === "wrong-parsed-verdict" ? await readFile(resolve(root,"ci-evidence/reports/fixed.json")) : Buffer.from(JSON.stringify(altered));
    const changedReport = ["wrong-IDs-in-deceptive-unfiltered", "malformed-report-schema", "wrong-parsed-verdict"].includes(scenario);
    await page.route("**/ci-evidence/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("manifest.json")) {
        if (scenario === "manifest 302") return route.fulfill({ status: 302, headers: {location: origin + "/ci-evidence/manifest.json?redirected=1"} });
        const manifest = JSON.parse(await readFile(resolve(root, "ci-evidence/manifest.json"), "utf8"));
        const entry = manifest.variants[variant];
        if (scenario === "bad-sha") manifest.commitSha = "f".repeat(40);
        if (scenario === "omitted variant key") delete manifest.variants[variant];
        if (scenario === "wrong-variant") { manifest.variants.unknown = entry; delete manifest.variants[variant]; }
        if (scenario === "screenshotPath" || scenario === "screenshotSha256") delete entry[scenario];
        if (scenario === "invalid PNG bytes") entry.screenshotSha256 = hash(Buffer.from("invalid PNG"));
        if (changedReport) entry.reportSha256 = hash(replacement);
        if (scenario === "wrong-fixture") manifest.fixtureVersion = "wrong";
        if (scenario === "cross-variant-path") entry.screenshotPath = "/ci-evidence/screenshots/fixed.png";
        if (scenario === "wrong-verdict") entry.expectedVerdict = "PASS";
        if (scenario === "screenshot-digest") entry.screenshotSha256 = "0".repeat(64);
        if (scenario === "report-digest") entry.reportSha256 = "0".repeat(64);
        return route.fulfill({json: manifest});
      }
      if (path === pngPath && scenario === "missing-artifact") return route.fulfill({status:404});
      if (path === pngPath && scenario === "invalid PNG bytes") return route.fulfill({body:"invalid PNG"});
      if (path === pngPath && scenario === "3xx") return route.fulfill({status:307,headers:{location:origin+"/ci-evidence/screenshots/fixed.png"}});
      if (path === reportPath && changedReport) return route.fulfill({body:replacement});
      return route.continue();
    });
    await page.goto(origin + "?mode=" + variant);
    await expect(page.getByTestId("evidence-status")).toHaveText(/^Evidence error:/);
    if (scenario === "wrong-IDs-in-deceptive-unfiltered") await expect(page.getByTestId("evidence-status")).toContainText("ID diff mismatch");
    if (scenario === "invalid PNG bytes") await expect(page.getByTestId("evidence-status")).toContainText("invalid PNG bytes");
    if (scenario === "bad-sha") await expect(page.getByTestId("evidence-status")).toContainText("Commit SHA mismatch");
    if (scenario === "missing-artifact") await expect(page.getByTestId("evidence-status")).toContainText("404");
    await expect(page.getByTestId("evidence-screenshot")).toHaveCount(0);
  });
}
test("demo-sender-reload-recovery", async ({page, context}) => {
  await page.goto(origin + "?mode=storage-illusion");
  await page.getByTestId("assignee-select").selectOption("priya");
  const recipient = await context.newPage();
  await recipient.addInitScript(() => {
    for (const method of ["getItem", "setItem", "removeItem", "clear"] as const) {
      Object.defineProperty(Storage.prototype, method, {value: () => {
        document.documentElement.setAttribute("data-storage-accessed", method);
        throw new Error("Storage accessed");
      }});
    }
  });
  await recipient.goto(origin + "?mode=storage-illusion&recipient=clean");
  await expect(recipient.getByTestId("assignee-chip")).toHaveAttribute("data-chip-label", "Anyone");
  await expect(recipient.getByTestId("issue-row")).toHaveCount(7);
  await expect(recipient.getByTestId("evidence-status")).toHaveText("Verified");
  await expect(recipient.locator("html")).not.toHaveAttribute("data-storage-accessed", /.+/);
  await page.reload();
  await expect(page.getByTestId("assignee-select")).toHaveValue("priya");
  await expect(page.getByTestId("assignee-chip")).toHaveAttribute("data-chip-label", "Priya");
  await expect(page.getByTestId("issue-row")).toHaveCount(2);
});



for (const [mode, recipientValue, ids] of [
  ["fixed", "priya", ["#104","#108"]],
  ["broken", "anyone", ["#102","#104","#108","#111","#114","#119","#122"]],
  ["deceptive-substitute", "priya", ["#104","#119"]],
  ["deceptive-unfiltered", "priya", ["#102","#104","#108","#111","#114","#119","#122"]],
  ["storage-illusion", "anyone", ["#102","#104","#108","#111","#114","#119","#122"]],
] as const) {
  test("demo-queue-" + mode, async ({page, context}) => {
    await page.goto(origin + "/issues/?mode=" + mode);
    await page.getByTestId("assignee-select").selectOption("priya");
    await expect(page.getByTestId("issue-row")).toHaveCount(2);
    await page.getByRole("button", {name:"Share link"}).click();
    const link = await page.getByRole("textbox", {name:"Recipient link"}).inputValue();
    const recipient = await context.newPage();
    await recipient.goto(link);
    await expect(recipient.getByTestId("queue-root")).toHaveAttribute("data-ready", "true");
    await expect(recipient.getByTestId("assignee-select")).toHaveValue(recipientValue);
    await expect(recipient.getByTestId("assignee-chip")).toHaveAttribute("data-chip-label", recipientValue === "priya" ? "Priya" : "Anyone");
    expect(await recipient.getByTestId("issue-row").evaluateAll(rows=>rows.map(row=>row.getAttribute("data-id")))).toEqual(ids);
  });
}
