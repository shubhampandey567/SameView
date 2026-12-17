import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { compareIds } from "./compare.js";
import {
  parseShareableContract, parseStandaloneIpcRequestV1, parseStandaloneIpcResultV1,
  type ExportedSpecPayloadV1, type StandaloneFailReason, type StandaloneIpcResultV1,
} from "./contract.js";
import { toSanitizedOutcomeError } from "./errors.js";
import { encodeReplayFrame, readReplayFrame, runFramedProcess } from "./framedProcess.js";
import { captureSnapshot, phaseDeadline, runSetup, validateBrowserSelectors } from "./modeA.js";
import { PageGuard } from "./pageGuard.js";
import { projectReplayUrl } from "./publicUrl.js";
import { boundedHttpUrl, compileRoutePolicy } from "./regexPolicy.js";
import { superviseWorker } from "./processSupervisor.js";
import { createGuardedSenderContext } from "./senderContext.js";

type Failed = Extract<StandaloneIpcResultV1, { status: "FAIL" }>;

const fail = (reason: StandaloneFailReason, details: Partial<Omit<Failed, "schemaVersion" | "status" | "reason">> = {}):
  Failed => ({
  schemaVersion: "1.0", status: "FAIL", reason, expectedCount: null, actualCount: null,
  missingIds: null, extraIds: null, controlDiagnostics: [], ...details,
});

export async function runStandalone(file: string, input: unknown, timeoutMs: number, signal?: AbortSignal): Promise<StandaloneIpcResultV1> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  process.prependListener("SIGINT", abort);
  process.prependListener("SIGTERM", abort);
  try {
    const request = parseStandaloneIpcRequestV1(input);
    const value = await runFramedProcess([file, "supervise"], encodeReplayFrame(request), timeoutMs, controller.signal, true);
    const result = parseStandaloneIpcResultV1(value);
    const { controls, expectedComparison, results } = request.payload;
    if (result.expectedCount !== null && result.expectedCount !== expectedComparison.expectedResultCount) {
      return fail("navigation_failed");
    }
    if (result.status === "FAIL") {
      const approved = new Set(results.approvedObservedIds);
      const expected = new Set(expectedComparison.orderedResultIds);
      const labels = new Map(controls.map(control => [control.key, control.label]));
      if (result.missingIds?.some(id => !approved.has(id) || !expected.has(id)) ||
          result.extraIds?.some(id => !approved.has(id) || expected.has(id)) ||
          result.controlDiagnostics.some(({ key, label, matched }) => labels.get(key) !== label || matched)) {
        return fail("navigation_failed");
      }
    }
    return result;
  } catch {
    return fail("navigation_failed");
  } finally {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
    signal?.removeEventListener("abort", abort);
  }
}

async function run(payload: ExportedSpecPayloadV1): Promise<StandaloneIpcResultV1> {
  const { runtimeDestinationPolicy: destination, readiness, senderPrecondition, expectedComparison } = payload;
  const policy = {
    loginPathnamePattern: destination.loginPathnamePattern,
    ...(destination.hashLoginPattern !== null && { hashLoginPattern: destination.hashLoginPattern }),
    ...(destination.hashRoutePattern !== null && { hashRoutePattern: destination.hashRoutePattern }),
  };
  const route = compileRoutePolicy(destination.baseOrigin, destination.routePattern, policy);
  const matchesUrl = (raw: string) => {
    const url = boundedHttpUrl(raw);
    if (!url || url.href !== raw || route(raw)) return false;
    try {
      return projectReplayUrl(url, destination.benignIgnoredQueryParams) === destination.approvedReplayUrl;
    } catch {
      return false;
    }
  };
  const contract = parseShareableContract({
    schemaVersion: "1.0", id: "standalone", baseOrigin: destination.baseOrigin, routePattern: destination.routePattern,
    setup: {
      relativeUrl: destination.approvedSetupUrl,
      actions: payload.setupActions.map(({ controlKey, locator: _locator, ...action }) => ({ ...action, targetControlId: controlKey })),
    },
    readiness: {
      locator: readiness.locator, settledAttribute: readiness.settledAttribute,
      pendingRevisionPrefix: readiness.pendingRevisionPrefix, timeoutMs: readiness.timeoutMs,
      ...(readiness.commitTokenLocator && { commitTokenLocator: readiness.commitTokenLocator }),
      ...(readiness.revisionLocator && { revisionLocator: readiness.revisionLocator }),
    },
    controls: payload.controls.map(({ key, expectedValue: _value, ...control }) => ({ ...control, id: key })),
    results: {
      container: payload.results.container, row: payload.results.row, idAttribute: payload.results.idAttribute,
      allowEmpty: payload.results.allowEmpty,
      ...(payload.results.emptyMarkerLocator && { emptyMarkerLocator: payload.results.emptyMarkerLocator }),
    },
    senderPrecondition: {
      ...(senderPrecondition.expectedControls && { expectedControls: senderPrecondition.expectedControls }),
      ...(senderPrecondition.expectedResultIds && { expectedResultIds: senderPrecondition.expectedResultIds }),
      ...(senderPrecondition.expectedCount !== null && { expectedCount: senderPrecondition.expectedCount }),
    },
    ...(payload.datasetRevision && { datasetRevision: payload.datasetRevision }),
    ...(payload.nonIdentitySettings && { nonIdentitySettings: payload.nonIdentitySettings }),
    publicSafePolicy: { allowPaths: [], ...policy },
  });

  const setupTargets = new Map(payload.controls.map(control => [control.key, control.locator]));
  if (payload.setupActions.some(action => !isDeepStrictEqual(action.locator, setupTargets.get(action.controlKey))) ||
      !matchesUrl(destination.approvedReplayUrl)) return fail("navigation_failed");

  const snapshot = async (sender: boolean) => {
    const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
    try {
      if (browser.version() !== "160.0.8195.19") throw toSanitizedOutcomeError(undefined);
      const context = await createGuardedSenderContext(browser, contract.nonIdentitySettings);
      const page = await context.newPage();
      const deadline = phaseDeadline(contract);
      const guard = await PageGuard.acquire(page, contract, sender ? "setup" : "runtime", deadline,
        { closeOwnedTarget: () => context.close() });
      try {
        await validateBrowserSelectors(guard, contract, deadline);
        await guard.goto(sender ? destination.approvedSetupUrl : destination.approvedReplayUrl, deadline);
        if (!sender) return await captureSnapshot(guard, contract, deadline);
        const baseline = await captureSnapshot(guard, contract, deadline, { baseline: true });
        guard.runtime(deadline);
        await runSetup(guard, contract, deadline);
        return await captureSnapshot(guard, contract, deadline,
          contract.setup.actions.length ? { previousToken: baseline.token } : {});
      } finally {
        await guard.release();
      }
    } finally {
      await browser.close();
    }
  };

  const sender = await snapshot(true);
  if (!matchesUrl(sender.href)) return fail("url_mismatch");
  const recipient = await snapshot(false);
  if (!matchesUrl(recipient.href)) return fail("url_mismatch");
  if (sender.datasetRevision !== recipient.datasetRevision) return fail("dataset_revision_changed");

  const counts = { expectedCount: expectedComparison.expectedResultCount, actualCount: recipient.ids.length };
  const approvedIds = new Set(payload.results.approvedObservedIds);
  if ([...sender.ids, ...recipient.ids].some(id => !approvedIds.has(id))) return fail("value_mismatch", counts);
  if (Object.entries(senderPrecondition.expectedControls ?? {}).some(([key, value]) => !isDeepStrictEqual(sender.controls[key], value)) ||
      (senderPrecondition.expectedCount !== null && senderPrecondition.expectedCount !== sender.ids.length) ||
      (senderPrecondition.expectedResultIds !== null && !isDeepStrictEqual(sender.ids, senderPrecondition.expectedResultIds))) {
    return fail("sender_precondition_failed");
  }
  const controlDiagnostics = payload.controls.flatMap(({ key, label, expectedValue }) =>
    isDeepStrictEqual(sender.controls[key], expectedValue) && isDeepStrictEqual(recipient.controls[key], expectedValue)
      ? [] : [{ key, label, matched: false }]);
  const expectedIds = expectedComparison.orderedResultIds;
  const senderDiff = compareIds(expectedIds, sender.ids);
  const diff = compareIds(expectedIds, recipient.ids);
  const { missingIds, extraIds, orderMismatch } = diff.matched ? senderDiff : diff;
  if (controlDiagnostics.length) return fail("control_mismatch", { ...counts, missingIds, extraIds, controlDiagnostics });
  if (missingIds.length || extraIds.length) return fail("id_mismatch", { ...counts, missingIds, extraIds });
  if (orderMismatch) return fail("order_mismatch", { ...counts, missingIds, extraIds });
  return { schemaVersion: "1.0", status: "PASS", ...counts };
}

async function runChild(): Promise<void> {
  const request = parseStandaloneIpcRequestV1(await readReplayFrame(process.stdin));
  const result = await run(request.payload).catch(error => {
    const outcome = toSanitizedOutcomeError(error);
    return fail(outcome.verdict === "INCOMPLETE" ? outcome.reasonCode : "navigation_failed");
  });
  process.stdout.write(encodeReplayFrame(parseStandaloneIpcResultV1(result)));
}

if (require.main === module) {
  const action = process.argv[2];
  const work = action === "supervise" ? superviseWorker([__filename, "run"], true) : action === "run" ? runChild() : null;
  void work?.then(code => { process.exitCode = code ?? 0; }, () => { process.exitCode = 1; });
}
