import { isDeepStrictEqual } from "node:util";
import type { Page } from "playwright";
import { compareIds } from "./compare.js";
import {
  parseShareableContract, type ControlDiff, type FidelityReportV1, type ShareableContract,
} from "./contract.js";
import { invalidContract, toSanitizedOutcomeError, type IncompleteReason } from "./errors.js";
import { DeadlineExpired } from "./deadline.js";
import { modeAContract, phaseDeadline, runSetup, snapshotModeA, validateBrowserSelectors, type Snapshot } from "./modeA.js";
import { PageGuard } from "./pageGuard.js";
import { boundedHttpUrl, compilePolicyRegex, matchesDenyPatterns, matchesPublishableId } from "./regexPolicy.js";
import { replay } from "./replay.js";
import { assertGuardedPage } from "./senderContext.js";
import { getTestingHooks } from "./testing.js";

export function incompleteReport(reasonCode: IncompleteReason): FidelityReportV1 {
  return {
    schemaVersion: "1.0", verdict: "INCOMPLETE", reasonCode, requestedUrl: null, settledUrl: null,
    redactedFields: [], controlDiffs: null, idDiff: null, exportAvailable: false, exportUnavailableReason: "incomplete_run",
  };
}

async function compareReplay(guard: PageGuard, contract: ShareableContract, sender: Snapshot): Promise<FidelityReportV1> {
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
    recipient = await replay(contract, sender.href, controller.signal);
  } finally {
    guard.page.removeListener("close", onClose);
  }
  if (guard.closed()) throw toSanitizedOutcomeError(undefined, "page_closed");
  if (sender.datasetRevision !== recipient.datasetRevision) throw toSanitizedOutcomeError(undefined, "dataset_revision_changed");

  const patterns = (contract.publicSafePolicy.denyPatterns ?? []).map(compilePolicyRegex);
  const denied = (value: string) => matchesDenyPatterns(patterns, value);
  const redactedFields = ["requestedUrl", "settledUrl"];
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
    reasonCode: null, requestedUrl: null, settledUrl: null, controlDiffs, redactedFields,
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

export async function checkShareable(page: Page, input: unknown): Promise<FidelityReportV1> {
  const contract = modeAContract(parseShareableContract(input));
  const setupUrl = boundedHttpUrl(contract.setup.relativeUrl, contract.baseOrigin);
  if (!setupUrl || setupUrl.origin !== contract.baseOrigin) throw invalidContract();
  const deadline = phaseDeadline(contract);
  const guard = await PageGuard.acquire(page, contract, "setup", deadline);
  try {
    await validateBrowserSelectors(guard, contract, deadline);
    await guard.goto(setupUrl.href, deadline);
    const baseline = await snapshotModeA(guard, contract, deadline, { baseline: true });
    guard.runtime(deadline);
    await runSetup(guard, contract, deadline);
    const sender = await snapshotModeA(guard, contract, deadline,
      contract.setup.actions.length ? { previousToken: baseline.token } : {});
    return await compareReplay(guard, contract, sender);
  } catch (error) {
    if (guard.closed(error)) throw toSanitizedOutcomeError(undefined, "page_closed");
    throw toSanitizedOutcomeError(error, error instanceof DeadlineExpired ? "readiness_timeout" : "navigation_failed");
  } finally {
    await guard.release();
  }
}
