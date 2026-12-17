import { readFileSync } from "node:fs";
import type { FidelityReportV1 } from "./contract.js";
import { getExportedSpecPayload } from "./errors.js";

function jsString(value: string): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, char =>
    "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

export function exportSpec(report: FidelityReportV1): string | null {
  const payload = getExportedSpecPayload(report);
  if (!payload) return null;
  const runtime = readFileSync(new URL("./standalone.cjs.gz", import.meta.url)).toString("base64");
  return `// Requires Node >=20, @playwright/test@1.66.0, playwright@1.66.0, re2js@2.11.0 and koffi@3.5.0.
// Install the bundled Chromium with npx playwright install chromium.
import { test } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

test.use({ trace: "off", screenshot: "off", video: "off" });

const request = JSON.parse(${jsString(JSON.stringify({ schemaVersion: "1.0", payload }))});
const subprocessTimeoutMs = ${Math.min(payload.readiness.timeoutMs * 2 + 10_000, 120_000)};
const runtime = ${jsString(runtime)};

test("shareable view regression", async () => {
  test.setTimeout(subprocessTimeoutMs + 10_000);
  let result: { status: string } = {
    schemaVersion: "1.0", status: "FAIL", reason: "navigation_failed",
    expectedCount: null, actualCount: null, missingIds: null, extraIds: null, controlDiagnostics: [],
  };
  let directory: string | undefined;
  try {
    const anchor = typeof __filename === "string" ? __filename : fileURLToPath(import.meta.url);
    const localRequire = createRequire(anchor);
    const re2Package = join(dirname(dirname(localRequire.resolve("re2js"))), "package.json");
    if (localRequire("@playwright/test/package.json").version !== "1.66.0" ||
        localRequire("playwright/package.json").version !== "1.66.0" ||
        localRequire(re2Package).version !== "2.11.0") throw new Error();
    directory = await mkdtemp(join(tmpdir(), "view-regression-"));
    const file = join(directory, "controller.cjs");
    const bootstrap = 'module.paths = require("node:module").createRequire(' +
      JSON.stringify(anchor) + ').resolve.paths("playwright");\\n';
    await writeFile(file, Buffer.concat([Buffer.from(bootstrap), gunzipSync(Buffer.from(runtime, "base64"))]));
    result = await localRequire(file).runStandalone(file, request, subprocessTimeoutMs);
  } catch {
    // The runner reports only the closed failure above.
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
  // Playwright renders thrown values without generating an error-context attachment.
  if (result.status !== "PASS") throw JSON.stringify(result);
});
`;
}
