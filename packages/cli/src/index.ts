#!/usr/bin/env node
import { chromium } from "playwright";
import { checkShareable, createGuardedSenderContext, incompleteReport,
  toSanitizedOutcomeError, type FidelityReportV1, type ShareableContract } from "sameview";
import { checkCommand } from "./checkCommand.js";
import { demo } from "./demo.js";

async function check(contract: ShareableContract): Promise<FidelityReportV1> {
  try {
    const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
    try {
      if (browser.version() !== "160.0.8195.19") return incompleteReport("navigation_failed");
      const context = await createGuardedSenderContext(browser, contract.nonIdentitySettings);
      return await checkShareable(await context.newPage(), contract, () => context.close());
    } finally {
      await browser.close();
    }
  } catch (error) {
    const outcome = toSanitizedOutcomeError(error);
    return outcome.report ?? incompleteReport("reasonCode" in outcome ? outcome.reasonCode : "navigation_failed");
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === "demo" && args.length === 0) {
  const report = await demo();
  console.log(JSON.stringify(report));
  process.exitCode = report.verdict === "PASS" ? 0 : 2;
} else {
  const result = await checkCommand(command === "check" ? args : [], check);
  process.stdout.write(result.stdout.endsWith("\n") ? result.stdout : result.stdout + "\n");
  for (const line of result.stderr) process.stderr.write(line + "\n");
  process.exitCode = result.exitCode;
}
