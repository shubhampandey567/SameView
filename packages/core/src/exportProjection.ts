import { isDeepStrictEqual } from "node:util";
import {
  DEFAULT_BENIGN_IGNORED_QUERY_PARAMS, parseExportedSpecPayloadV1, type ControlSpec, type ControlValue,
  type ExportedControlSpec, type ExportedSetupAction, type ExportedSpecPayloadV1, type FidelityReportV1, type LocatorDescriptor,
  type PassOrMismatchExportAvailability, type ShareableContract,
} from "./contract.js";
import type { Snapshot } from "./modeA.js";
import { encodeReplayFrame } from "./framedProcess.js";
import { projectReplayUrl, redactPublicUrl } from "./publicUrl.js";
import { boundedHttpUrl, compileRoutePolicy, DEFAULT_LOGIN_PATHNAME_PATTERN } from "./regexPolicy.js";
import { assignPublicControlKeys, denySourceStrings, isPublicControlValue, publicIdRule } from "./reporters.js";

function containsDenied(value: unknown, denied: (value: string) => boolean): boolean {
  if (typeof value === "string") return denied(value);
  if (Array.isArray(value)) return value.some(item => containsDenied(item, denied));
  return value !== null && typeof value === "object" && Object.values(value).some(item => containsDenied(item, denied));
}

function projectControl(control: ControlSpec, key: string, label: string, value: ControlValue): ExportedControlSpec {
  const base = { key, label, locator: control.locator };
  switch (control.type) {
    case "checkbox": return { ...base, type: control.type, expectedValue: value as boolean };
    case "chip": return { ...base, type: control.type, attribute: control.attribute, expectedValue: value as string };
    case "multi": return {
      ...base, type: control.type, itemLocator: control.itemLocator, expectedValue: value as string[],
      ...(control.attribute !== undefined && { attribute: control.attribute }),
    };
    default: return { ...base, type: control.type, expectedValue: value as string };
  }
}

type Eligible = { availability: PassOrMismatchExportAvailability; payload: ExportedSpecPayloadV1 | null };

export async function projectStandalone(contract: ShareableContract, sender: Snapshot, recipient: Snapshot,
  recipientRedirected: boolean, verifyReplay: (url: string) => Promise<Snapshot>): Promise<Eligible> {
  const unavailable = (reason: Exclude<FidelityReportV1["exportUnavailableReason"], null | "incomplete_run">): Eligible =>
    ({ availability: { exportAvailable: false, exportUnavailableReason: reason }, payload: null });
  const denied = denySourceStrings(contract);
  const deniesLocator = (locator: LocatorDescriptor | undefined) => {
    if (!locator) return false;
    if (locator.kind === "css") return denied(locator.selector);
    if (locator.kind === "role") return locator.name !== undefined && denied(locator.name);
    return denied(locator.value);
  };
  const { baseOrigin, publicSafePolicy: policy, readiness, results, senderPrecondition } = contract;
  const setupUrl = new URL(contract.setup.relativeUrl, baseOrigin);
  const senderUrl = new URL(sender.href);
  const recipientUrl = new URL(recipient.href);
  const urls = [setupUrl, senderUrl, recipientUrl];
  if (urls.some(url => url.username || url.password)) return unavailable("credentialed_url");
  if (urls.some(url => url.origin !== baseOrigin || !boundedHttpUrl(url.href))) return unavailable("unsafe_origin");
  const approved = (raw: string) => redactPublicUrl(raw, baseOrigin, policy, denied) !== null;
  if (!urls.every(url => approved(url.href))) return unavailable("unallowlisted_url");

  const ignored = policy.benignIgnoredQueryParams ?? DEFAULT_BENIGN_IGNORED_QUERY_PARAMS;
  const projected = projectReplayUrl(senderUrl, ignored);
  const route = compileRoutePolicy(baseOrigin, contract.routePattern, policy);
  if (projected !== projectReplayUrl(recipientUrl, ignored) || !approved(projected) || route(projected)) {
    return unavailable("unallowlisted_url");
  }
  if (recipientRedirected || projected !== sender.href || projected !== recipient.href) {
    try {
      const direct = await verifyReplay(projected);
      if (route(direct.href) || projectReplayUrl(new URL(direct.href), ignored) !== projected ||
          direct.datasetRevision !== recipient.datasetRevision ||
          !isDeepStrictEqual(direct.controls, recipient.controls) || !isDeepStrictEqual(direct.ids, recipient.ids)) {
        return unavailable("unallowlisted_url");
      }
    } catch {
      return unavailable("unallowlisted_url");
    }
  }

  const privateData = () => unavailable("non_publishable_export_data");
  const approveCustom = (source: string | undefined, flag: boolean | undefined) =>
    source === undefined || (flag === true && !denied(source));
  if (!contract.publishableRoutePattern || denied(contract.routePattern) ||
      !approveCustom(policy.loginPathnamePattern, policy.publishableLoginPattern) ||
      !approveCustom(policy.hashLoginPattern, policy.publishableHashGrammar) ||
      !approveCustom(policy.hashRoutePattern, policy.publishableHashGrammar) ||
      (policy.benignIgnoredQueryParams && (!policy.publishableBenignQueryParams || containsDenied(ignored, denied))) ||
      !approveCustom(readiness.pendingRevisionPrefix, readiness.publishablePendingRevision) ||
      !readiness.exportableSelector || !results.exportableSelector || !results.publishableCount ||
      (contract.datasetRevision && !contract.datasetRevision.exportableSelector) ||
      [readiness.locator, readiness.commitTokenLocator, readiness.revisionLocator, results.container, results.row,
        results.emptyMarkerLocator, contract.datasetRevision?.locator].some(deniesLocator) ||
      containsDenied([readiness.settledAttribute, contract.nonIdentitySettings], denied)) {
    return privateData();
  }

  const expectedIds = senderPrecondition.expectedResultIds;
  const approvedObservedIds = [...new Set([...sender.ids, ...recipient.ids])];
  const approvedId = publicIdRule(contract, denied);
  if (!results.publishableIds || !approvedObservedIds.every(approvedId) || expectedIds?.some(id => !approvedId(id))) {
    return privateData();
  }
  const keys = assignPublicControlKeys(contract.controls, denied);
  const controls: ExportedControlSpec[] = [];
  const expectedControls: [string, ControlValue][] = [];
  for (const control of contract.controls) {
    const { key, label } = keys.get(control.id)!;
    const value = sender.controls[control.id]!;
    const declared = senderPrecondition.expectedControls?.[control.id];
    if (!control.publishableLabel || !control.exportableSelector || deniesLocator(control.locator) ||
        deniesLocator(control.itemLocator) || (control.attribute !== undefined && denied(control.attribute)) ||
        !isPublicControlValue(control, value, denied) ||
        (declared !== undefined && !isPublicControlValue(control, declared, denied))) return privateData();
    controls.push(projectControl(control, key, label, value));
    if (declared !== undefined) expectedControls.push([key, declared]);
  }

  const setupActions: ExportedSetupAction[] = [];
  const controlsById = new Map(contract.controls.map(control => [control.id, control]));
  for (const action of contract.setup.actions) {
    const control = controlsById.get(action.targetControlId)!;
    const { locator } = control;
    if (locator.kind !== "css" && locator.kind !== "testId") return privateData();
    const target = { controlKey: keys.get(control.id)!.key, locator };
    switch (action.kind) {
      case "click": case "check": case "uncheck":
        setupActions.push({ ...target, kind: action.kind });
        break;
      case "fill": case "selectOption": case "selectOptions":
        if (!isPublicControlValue(control, action.value, denied)) return privateData();
        if (action.kind === "selectOptions") setupActions.push({ ...target, kind: action.kind, value: action.value });
        else setupActions.push({ ...target, kind: action.kind, value: action.value });
    }
  }

  const payload = parseExportedSpecPayloadV1({
    schemaVersion: "1.0",
    runtimeDestinationPolicy: {
      baseOrigin, approvedSetupUrl: setupUrl.href, approvedReplayUrl: projected, routePattern: contract.routePattern,
      benignIgnoredQueryParams: ignored, loginPathnamePattern: policy.loginPathnamePattern ?? DEFAULT_LOGIN_PATHNAME_PATTERN,
      hashLoginPattern: policy.hashLoginPattern ?? null, hashRoutePattern: policy.hashRoutePattern ?? null,
    },
    setupActions,
    readiness: {
      locator: readiness.locator, settledAttribute: readiness.settledAttribute,
      commitTokenLocator: readiness.commitTokenLocator ?? null, revisionLocator: readiness.revisionLocator ?? null,
      pendingRevisionPrefix: readiness.pendingRevisionPrefix ?? "pending:", timeoutMs: readiness.timeoutMs ?? 5_000,
    },
    nonIdentitySettings: contract.nonIdentitySettings ?? null,
    controls,
    results: {
      container: results.container, row: results.row, idAttribute: results.idAttribute, allowEmpty: results.allowEmpty === true,
      emptyMarkerLocator: results.emptyMarkerLocator ?? null, approvedObservedIds, publishableCount: true,
    },
    senderPrecondition: {
      expectedControls: senderPrecondition.expectedControls ? Object.fromEntries(expectedControls) : null,
      expectedResultIds: expectedIds ?? null, expectedCount: senderPrecondition.expectedCount ?? null,
    },
    datasetRevision: contract.datasetRevision ? { locator: contract.datasetRevision.locator } : null,
    expectedComparison: {
      controls: Object.fromEntries(controls.map(control => [control.key, control.expectedValue])),
      orderedResultIds: sender.ids, expectedResultCount: sender.ids.length,
    },
  });
  try {
    encodeReplayFrame({ schemaVersion: "1.0", payload });
  } catch {
    return privateData();
  }
  return { availability: { exportAvailable: true, exportUnavailableReason: null }, payload };
}
