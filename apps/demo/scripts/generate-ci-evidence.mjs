import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { startFixtureServer } from "../../../fixtures/oracle-builds/server.mjs";
import { stageConsumer } from "./stage-consumer.mjs";

const variants = ["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export async function generateEvidence() {
  const commitSha = process.env.NEXT_PUBLIC_EXPECTED_COMMIT_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const fixtureVersion = (await readFile(new URL("../../../fixtures/oracle-builds/VERSION", import.meta.url), "utf8")).trim();
  if (process.env.NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION && process.env.NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION !== fixtureVersion) throw new Error("Fixture version mismatch");
  const { core, chromium } = await stageConsumer();
  const base = JSON.parse(await readFile(new URL("../../../examples/basic/sameview.config.json", import.meta.url), "utf8"));
  const output = new URL("../public/ci-evidence/", import.meta.url);
  await Promise.all(["reports", "screenshots"].map(name => mkdir(new URL(name, output), { recursive: true })));
  const entries = {};
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    if (browser.version() !== "160.0.8195.19") throw new Error("Chromium version mismatch");
    for (const variant of variants) {
      const server = await startFixtureServer({ port: 0, build: variant });
      try {
        const contract = structuredClone(base);
        contract.baseOrigin = server.origin;
        contract.controls.push({ id: "assigneeChip", type: "chip", label: "Assignee chip", publishableLabel: true,
          locator: { kind: "testId", value: "assignee-chip" }, attribute: "data-chip-label",
          publishable: { mode: "exact", allowedValues: ["Priya", "Anyone"] } });
        const context = await core.createGuardedSenderContext(browser);
        try {
          const sender = await context.newPage();
          await sender.goto(server.origin + "/issues");
          const previousCommitToken = await core.captureCommitToken(sender, contract);
          await sender.getByTestId("assignee-select").selectOption("priya");
          let report;
          try {
            report = await core.expectShareable(sender, contract, { previousCommitToken, ...(variant === "storage-illusion" && { diagnoseStorageIllusion: true }) });
          } catch (error) {
            const outcome = core.toSanitizedOutcomeError(error);
            if (outcome.verdict !== "MISMATCH" || !outcome.report) throw outcome;
            report = outcome.report;
          }
          report = core.parseFidelityReportV1(report);
          const expectedVerdict = variant === "fixed" ? "PASS" : "MISMATCH";
          if (report.verdict !== expectedVerdict) throw new Error("Unexpected verdict: " + variant);
          const recipient = await browser.newContext({ serviceWorkers: "block", storageState: { cookies: [], origins: [] } });
          let png;
          try {
            const page = await recipient.newPage();
            await page.goto(sender.url());
            await page.getByTestId("queue-root").waitFor();
            png = await page.screenshot();
          } finally { await recipient.close(); }
          const json = Buffer.from(JSON.stringify(report));
          const reportName = "reports/" + variant + ".json";
          const screenshotName = "screenshots/" + variant + ".png";
          await Promise.all([writeFile(new URL(reportName, output), json), writeFile(new URL(screenshotName, output), png)]);
          entries[variant] = { expectedVerdict, reportJsonPath: "/ci-evidence/" + reportName, reportSha256: sha(json),
            screenshotPath: "/ci-evidence/" + screenshotName, screenshotSha256: sha(png) };
        } finally { await context.close(); }
      } finally { await server.close(); }
    }
  } finally { await browser.close(); }
  const manifest = core.parseCiEvidenceManifestV1({ schemaVersion: "1.0", commitSha, fixtureVersion, variants: entries });
  await writeFile(new URL("manifest.json", output), JSON.stringify(manifest, null, 2));
  return manifest;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await generateEvidence();
