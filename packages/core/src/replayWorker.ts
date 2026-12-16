import { chromium } from "playwright";
import { parseShareableContract } from "./contract.js";
import { toSanitizedOutcomeError } from "./errors.js";
import { modeAContract, phaseDeadline, snapshotModeA, validateBrowserSelectors } from "./modeA.js";
import { PageGuard } from "./pageGuard.js";
import { boundedHttpUrl } from "./regexPolicy.js";
import { encodeReplayFrame, readReplayFrame } from "./replay.js";
import { createGuardedSenderContext } from "./senderContext.js";

async function run() {
  const request = await readReplayFrame(process.stdin) as { contract?: unknown; url?: unknown } | null;
  const contract = modeAContract(parseShareableContract(request?.contract));
  const url = typeof request?.url === "string" ? boundedHttpUrl(request.url) : null;
  if (!url || url.origin !== contract.baseOrigin) throw toSanitizedOutcomeError(undefined, "wrong_route");
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    if (browser.version() !== "160.0.8195.19") throw toSanitizedOutcomeError(undefined);
    const context = await createGuardedSenderContext(browser, {
      ...contract.nonIdentitySettings, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: {},
    });
    const page = await context.newPage();
    const deadline = phaseDeadline(contract);
    const guard = await PageGuard.acquire(page, contract, "runtime", deadline);
    await validateBrowserSelectors(guard, contract, deadline);
    await guard.goto(request!.url as string, deadline);
    return await snapshotModeA(guard, contract, deadline);
  } finally {
    await browser.close();
  }
}

try {
  process.stdout.write(encodeReplayFrame(await run()));
} catch (error) {
  const outcome = toSanitizedOutcomeError(error);
  process.stdout.write(encodeReplayFrame({ reasonCode: "reasonCode" in outcome ? outcome.reasonCode : "navigation_failed" }));
}
