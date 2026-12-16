#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkShareable, createGuardedSenderContext, incompleteReport, parseShareableContract,
  toSanitizedOutcomeError, type FidelityReportV1 } from "sameview";
import { demo } from "./demo.js";

async function check(path: string): Promise<FidelityReportV1> {
  let input: unknown;
  try {
    input = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return incompleteReport("config_load_failed");
  }
  try {
    const contract = parseShareableContract(input);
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

const [command, path, ...args] = process.argv.slice(2);
const isDemo = command === "demo" && path === undefined;
const report = isDemo ? await demo()
  : command === "check" && path && args.length === 0 ? await check(path) : incompleteReport("invalid_contract");
console.log(JSON.stringify(isDemo ? report : { ...report, cliReportStatus: "none", cliExportStatus: "none" }));
process.exitCode = report.verdict === "PASS" ? 0 : report.verdict === "MISMATCH" ? 1 : 2;
