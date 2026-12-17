import { isDeepStrictEqual } from "node:util";
import type { Page } from "playwright";
import {
  parseExpectShareableOptions, parseShareableContract, type ExpectShareableOptions,
  type FidelityReportV1, type IncompleteReportV1, type PassReportV1, type ReloadDiagnostic, type ShareableContract,
} from "./contract.js";
import { attachOutcomeReport, bindExportPayload, invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import { DeadlineExpired } from "./deadline.js";
import { phaseDeadline, runSetup, captureSnapshot, validateBrowserSelectors, type Snapshot } from "./modeA.js";
import { PageGuard } from "./pageGuard.js";
import { boundedHttpUrl } from "./regexPolicy.js";
import { replay } from "./replay.js";
import { assertGuardedPage } from "./senderContext.js";
import { getTestingHooks } from "./testing.js";
import { publicComparison, publicUrls, type UrlProvenance } from "./reporters.js";
import { projectStandalone } from "./exportProjection.js";

export function incompleteReport(reasonCode: IncompleteReason): IncompleteReportV1 {
  return {
    schemaVersion: "1.0", verdict: "INCOMPLETE", reasonCode, requestedUrl: null, settledUrl: null,
    redactedFields: [], controlDiffs: null, idDiff: null, exportAvailable: false, exportUnavailableReason: "incomplete_run",
  };
}

async function compareReplay(guard: PageGuard, contract: ShareableContract, sender: Snapshot,
  provenance: UrlProvenance): Promise<PassReportV1 | Extract<FidelityReportV1, { verdict: "MISMATCH" }>> {
  provenance.rawRequestedUrl = sender.href;
  const { expectedControls, expectedCount, expectedResultIds } = contract.senderPrecondition;
  if (Object.entries(expectedControls ?? {}).some(([id, value]) => !isDeepStrictEqual(sender.controls[id], value)) ||
      (expectedCount !== undefined && expectedCount !== sender.ids.length) ||
      (expectedResultIds && !isDeepStrictEqual(expectedResultIds, sender.ids))) {
    throw toSanitizedOutcomeError(undefined, "sender_precondition_failed");
  }
  await getTestingHooks()?.onBeforeRecipientReplay?.({ acceptedDocId: sender.docId, settledUrl: sender.href });
  if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
  assertGuardedPage(guard.page);
  const controller = new AbortController();
  const onClose = () => controller.abort();
  guard.page.once("close", onClose);
  try {
    const recipient = await replay(contract, sender.href, controller.signal, url => { provenance.rawSettledUrl = url; });
    if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    if (sender.datasetRevision !== recipient.datasetRevision) throw toSanitizedOutcomeError(undefined, "dataset_revision_changed");
    const { availability, payload } = await projectStandalone(contract, sender, recipient, recipient.redirectedDuringReplay,
      url => replay(contract, url, controller.signal, () => {}));
    if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
    const report = publicComparison(contract, sender, recipient, provenance, availability);
    bindExportPayload(report, payload);
    return report;
  } finally {
    guard.page.removeListener("close", onClose);
  }
}

function guardOutcome(guard: PageGuard, error: unknown) {
  const clean = toSanitizedOutcomeError(error, error instanceof DeadlineExpired ? "readiness_timeout" : "navigation_failed");
  return clean === error || !guard.closed(error) ? clean : toSanitizedOutcomeError(undefined, "page_closed");
}

async function withRetirement<T>(guard: PageGuard, contract: ShareableContract,
  run: (provenance: UrlProvenance) => Promise<T>): Promise<T> {
  const provenance: UrlProvenance = { rawRequestedUrl: null, rawSettledUrl: null };
  const sanitized = (error: unknown) => {
    const clean = guardOutcome(guard, error);
    if (clean.verdict === "INCOMPLETE") {
      attachOutcomeReport(clean, { ...incompleteReport(clean.reasonCode), ...publicUrls(contract, provenance) });
    }
    return clean;
  };
  let primary: ReturnType<typeof toSanitizedOutcomeError> | undefined;
  try {
    return await run(provenance);
  } catch (error) {
    primary = sanitized(error);
    throw primary;
  } finally {
    try {
      await guard.release();
    } catch (error) {
      if (!primary) throw sanitized(error);
    }
  }
}

export async function checkShareable(page: Page, input: unknown,
  closeOwnedTarget?: () => Promise<void>): Promise<FidelityReportV1> {
  const contract = parseShareableContract(input);
  const setupUrl = boundedHttpUrl(contract.setup.relativeUrl, contract.baseOrigin);
  if (!setupUrl || setupUrl.origin !== contract.baseOrigin) throw invalidContract();
  const deadline = phaseDeadline(contract);
  const guard = await PageGuard.acquire(page, contract, "setup", deadline, closeOwnedTarget ? { closeOwnedTarget } : {});
  return withRetirement(guard, contract, async provenance => {
    await validateBrowserSelectors(guard, contract, deadline);
    await guard.goto(setupUrl.href, deadline);
    const baseline = await captureSnapshot(guard, contract, deadline, { baseline: true });
    guard.runtime(deadline);
    await runSetup(guard, contract, deadline);
    const sender = await captureSnapshot(guard, contract, deadline,
      contract.setup.actions.length ? { previousToken: baseline.token } : {});
    return compareReplay(guard, contract, sender, provenance);
  });
}

export async function captureCommitToken(page: Page, input: ShareableContract): Promise<string> {
  const contract = parseShareableContract(input);
  const deadline = phaseDeadline(contract);
  const guard = await PageGuard.acquire(page, contract, "runtime", deadline);
  try {
    await validateBrowserSelectors(guard, contract, deadline);
    const snapshot = await captureSnapshot(guard, contract, deadline, { baseline: true });
    guard.retainBaseline(contract, snapshot.token);
    return snapshot.token;
  } catch (error) {
    const primary = guardOutcome(guard, error);
    await guard.release().catch(() => {});
    throw primary;
  }
}

export async function cleanupShareableMonitor(page: Page): Promise<void> {
  await PageGuard.cleanup(page);
}

async function diagnoseStorageIllusion(guard: PageGuard, contract: ShareableContract, sender: Snapshot,
  stamp: ReturnType<PageGuard["stamp"]>): Promise<ReloadDiagnostic> {
  const incomplete = (reloadReason: IncompleteReason): ReloadDiagnostic =>
    ({ reloadVerdict: "INCOMPLETE", reloadReason, storageIllusionSuspected: false });
  const deadline = phaseDeadline(contract);
  try {
    const replacement = await guard.withReload(stamp, sender.href, sender.docId, deadline,
      () => captureSnapshot(guard, contract, deadline));
    if (replacement.datasetRevision !== sender.datasetRevision) return incomplete("dataset_revision_changed");
    return isDeepStrictEqual(sender.controls, replacement.controls) && isDeepStrictEqual(sender.ids, replacement.ids)
      ? { reloadVerdict: "PASS", storageIllusionSuspected: true }
      : { reloadVerdict: "MISMATCH", storageIllusionSuspected: false };
  } catch (error) {
    const clean = toSanitizedOutcomeError(error);
    return incomplete(clean.verdict === "INCOMPLETE" ? clean.reasonCode : "wrong_route");
  }
}

export async function expectShareable(page: Page, input: ShareableContract, opts: ExpectShareableOptions): Promise<PassReportV1> {
  const contract = parseShareableContract(input);
  const options = parseExpectShareableOptions(opts);
  const deadline = phaseDeadline(contract);
  const guard = await PageGuard.acquire(page, contract, "runtime", deadline,
    options.previousCommitToken === undefined ? {} : { previousToken: options.previousCommitToken });
  return withRetirement(guard, contract, async provenance => {
    await validateBrowserSelectors(guard, contract, deadline);
    let acceptedStamp!: ReturnType<PageGuard["stamp"]>;
    const sender = await captureSnapshot(guard, contract, deadline, {
      ...(options.previousCommitToken !== undefined && { previousToken: options.previousCommitToken }),
      onAccepted: stamp => { acceptedStamp = stamp; },
    });
    const report = await compareReplay(guard, contract, sender, provenance);
    if (report.verdict === "MISMATCH") {
      if (options.diagnoseStorageIllusion) report.reloadDiagnostic = await diagnoseStorageIllusion(guard, contract, sender, acceptedStamp);
      const error = toSanitizedOutcomeError({ verdict: "MISMATCH" });
      if (error.verdict === "MISMATCH") attachOutcomeReport(error, report);
      throw error;
    }
    return report;
  });
}
