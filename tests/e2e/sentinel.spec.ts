import { test, expect } from "sameview/fixture";
import { captureCommitToken, expectShareable, SameViewAssertionError, renderJsonReport } from "sameview";
import { fixtureConfig } from "../../fixtures/configs/oracle-cases.mjs";
import { sentinel } from "../../fixtures/oracle-builds/queue.mjs";
import { startFixtureServer } from "../../fixtures/oracle-builds/server.mjs";

test("private fixture produces a sanitized assertion failure", async ({ page }) => {
  const server = await startFixtureServer({ port: 0, build: "sentinel" });
  try {
    const contract = fixtureConfig("sec-sentinel-errors-reports", server.origin);
    await page.goto(server.origin + "/issues");
    const previousCommitToken = await captureCommitToken(page, contract);
    await page.getByTestId("assignee-select").selectOption("priya");
    const error = await expectShareable(page, contract, { previousCommitToken }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(SameViewAssertionError);
    const failure = error as SameViewAssertionError;
    expect(failure.report).toMatchObject({ verdict: "MISMATCH", requestedUrl: null, settledUrl: null });
    expect(String(failure.stack) + renderJsonReport(failure.report!)).not.toContain(sentinel);

    test.fail(process.env.SAMEVIEW_SENTINEL_FAIL !== "1", "The outer verification inspects a real runner failure.");
    // A string carries the sanitized failure without an Error stack attachment.
    throw String(failure);
  } finally {
    try {
      // Close the page before Playwright can capture an error-context snapshot.
      await page.close();
    } finally {
      await server.close();
    }
  }
});
