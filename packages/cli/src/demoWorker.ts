import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { captureCommitToken, createGuardedSenderContext, expectShareable, parseShareableContract,
  toSanitizedOutcomeError, type FidelityReportV1 } from "sameview";
import { encodeReplayFrame, readReplayFrame } from "sameview/worker";
import { demoVariants } from "./demo.js";

const bundled = new URL("./demo-fixtures/", import.meta.url);
const { startFixtureServer } = await import(new URL("server.mjs", bundled).href) as {
  startFixtureServer(options: { port: number; build: string }): Promise<{
    origin: string; version: string; close(): Promise<void>;
  }>;
};

async function run(): Promise<FidelityReportV1[]> {
  const canonical = parseShareableContract(JSON.parse(await readFile(new URL("sameview.config.json", bundled), "utf8")));
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    if (browser.version() !== "160.0.8195.19") throw new Error("Unexpected Chromium version");
    const reports: FidelityReportV1[] = [];
    for (const { id, build } of demoVariants) {
      const server = await startFixtureServer({ port: 0, build });
      try {
        if (server.version !== "1.0.0") throw new Error("Unexpected demo fixture version");
        const contract = structuredClone(canonical);
        contract.baseOrigin = server.origin;
        contract.controls.push({
          id: "assigneeChip", type: "chip", label: "Assignee chip", publishableLabel: true,
          locator: { kind: "testId", value: "assignee-chip" }, attribute: "data-chip-label",
          publishable: { mode: "exact", allowedValues: ["Priya", "Anyone"] },
        });
        const context = await createGuardedSenderContext(browser);
        try {
          const page = await context.newPage();
          await page.goto(server.origin + contract.setup.relativeUrl);
          const previousCommitToken = await captureCommitToken(page, contract);
          await page.getByTestId("assignee-select").selectOption("priya");
          try {
            reports.push(await expectShareable(page, contract, {
              previousCommitToken, ...(id === "storage-illusion" && { diagnoseStorageIllusion: true }),
            }));
          } catch (error) {
            const outcome = toSanitizedOutcomeError(error);
            if (outcome.verdict !== "MISMATCH" || !outcome.report) throw outcome;
            reports.push(outcome.report);
          }
        } finally {
          await context.close();
        }
      } finally {
        await server.close();
      }
    }
    return reports;
  } finally {
    await browser.close();
  }
}

await readReplayFrame(process.stdin);
process.stdout.write(encodeReplayFrame(await run()));
