import { isDeepStrictEqual } from "node:util";
import type { Page } from "playwright";
import { compareIds } from "./compare.js";
import {
  parseExpectShareableOptions, parseShareableContract, type ControlDiff, type ExpectShareableOptions,
  type FidelityReportV1, type IncompleteReportV1, type PassReportV1, type ReloadDiagnostic, type ShareableContract,
} from "./contract.js";
import { attachOutcomeReport, invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import { DeadlineExpired } from "./deadline.js";
import { phaseDeadline, runSetup, captureSnapshot, validateBrowserSelectors, type Snapshot } from "./modeA.js";
import { PageGuard } from "./pageGuard.js";
import { boundedHttpUrl, compilePolicyRegex, matchesDenyPatterns, matchesPublishableId } from "./regexPolicy.js";
import { replay } from "./replay.js";
import { assertGuardedPage } from "./senderContext.js";
import { getTestingHooks } from "./testing.js";
import { redactPublicUrl } from "./publicUrl.js";

type UrlProvenance = { rawRequestedUrl: string | null; rawSettledUrl: string | null };

function publicUrls(contract: ShareableContract, provenance: UrlProvenance) {
  const patterns = (contract.publicSafePolicy.denyPatterns ?? []).map(compilePolicyRegex);
  const denied = (value: string) => matchesDenyPatterns(patterns, value);
  const { rawRequestedUrl, rawSettledUrl } = provenance;
  const disclose = (raw: string | null) => raw === null
    ? null : redactPublicUrl(raw, contract.baseOrigin, contract.publicSafePolicy, denied);
  const requestedUrl = disclose(rawRequestedUrl);
  const settledUrl = disclose(rawSettledUrl);
  const redactedFields: string[] = [];
  if (rawRequestedUrl !== null && requestedUrl === null) redactedFields.push("requestedUrl");
  if (rawSettledUrl !== null && settledUrl === null) redactedFields.push("settledUrl");
  return { requestedUrl, settledUrl, redactedFields };
}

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
  let recipient: Snapshot;
  try {
    recipient = await replay(contract, sender.href, controller.signal, url => { provenance.rawSettledUrl = url; });
  } finally {
    guard.page.removeListener("close", onClose);
  }
  if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
  if (sender.datasetRevision !== recipient.datasetRevision) throw toSanitizedOutcomeError(undefined, "dataset_revision_changed");

  const patterns = (contract.publicSafePolicy.denyPatterns ?? []).map(compilePolicyRegex);
  const denied = (value: string) => matchesDenyPatterns(patterns, value);
  const { requestedUrl, settledUrl, redactedFields } = publicUrls(contract, provenance);
  const controlDiffs: ControlDiff[] = contract.controls.map((control, index) => {
    const senderValue = sender.controls[control.id]!;
    const recipientValue = recipient.controls[control.id]!;
    const rule = control.publishable;
    const approved = (value: typeof senderValue) => Boolean(rule &&
      rule.allowedValues.some(allowed => isDeepStrictEqual(allowed, value)) &&
      (Array.isArray(value) ? value.every(item => !denied(item)) : !denied(String(value))));
    const controlKey = "control-" + (index + 1);
    const label = control.publishableLabel && !denied(control.label) ? control.label : "[REDACTED]";
    if (label === "[REDACTED]" || !approved(senderValue) || !approved(recipientValue)) redactedFields.push(controlKey);
    return {
      controlKey, type: control.type, label, matched: isDeepStrictEqual(senderValue, recipientValue),
      senderValue: approved(senderValue) ? senderValue : "[REDACTED]",
      recipientValue: approved(recipientValue) ? recipientValue : "[REDACTED]",
    };
  });
  const diff = compareIds(sender.ids, recipient.ids);
  const rule = contract.results.publishableIds;
  const idPattern = rule && rule.mode === "pattern" ? compilePolicyRegex(rule.regex) : null;
  const counts = contract.results.publishableCount === true;
  const ids = counts && [...sender.ids, ...recipient.ids].every(id => !denied(id) && rule &&
    (rule.mode === "exact" ? rule.allowedIds.includes(id) : matchesPublishableId(idPattern!, id)));
  if (!counts || !ids) redactedFields.push("idDiff");
  return {
    schemaVersion: "1.0", verdict: diff.matched && controlDiffs.every(control => control.matched) ? "PASS" : "MISMATCH",
    reasonCode: null, requestedUrl, settledUrl, controlDiffs, redactedFields,
    exportAvailable: false, exportUnavailableReason: "non_publishable_export_data",
    idDiff: {
      matched: diff.matched, senderCount: counts ? diff.senderCount : null, recipientCount: counts ? diff.recipientCount : null,
      missingCount: counts ? diff.missingCount : null, extraCount: counts ? diff.extraCount : null,
      missingIds: ids ? diff.missingIds : null, extraIds: ids ? diff.extraIds : null,
      senderIds: ids ? diff.senderIds : null, recipientIds: ids ? diff.recipientIds : null,
      orderMismatch: counts ? diff.orderMismatch : null,
    },
  };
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
