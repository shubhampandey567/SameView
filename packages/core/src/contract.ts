
import { z } from "zod";
import { incompleteReasons, invalidContract } from "./errors.js";
import { boundedHttpUrl, compilePolicyRegex, isCanonicalOrigin } from "./regexPolicy.js";
import { parseContract, type ContractOutput } from "./validation.js";

export { rejectExplicitUndefinedOwnKeysDeep } from "./validation.js";

const strict = z.strictObject;
const text = z.string();
const nonblank = text.refine(value => value.trim().length > 0);
const flag = z.boolean().optional();
const strings = z.array(text);
const count = z.int().nonnegative();
const positiveInt = z.int().positive();
const forbidden = z.never().optional();
const version = z.literal("1.0");

function stringRecord<S extends z.ZodType>(value: S) {
  // Entry-based parsing preserves data keys such as "__proto__".
  return z.preprocess(input => {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return input;
    return new Map(Object.entries(input));
  }, z.map(text, value)).transform(entries => Object.fromEntries(entries));
}

const roles = z.enum([
  "alert", "alertdialog", "application", "article", "banner", "blockquote", "button", "caption",
  "cell", "checkbox", "code", "columnheader", "combobox", "complementary", "contentinfo",
  "definition", "deletion", "dialog", "directory", "document", "emphasis", "feed", "figure",
  "form", "generic", "grid", "gridcell", "group", "heading", "img", "insertion", "link",
  "list", "listbox", "listitem", "log", "main", "marquee", "math", "meter", "menu",
  "menubar", "menuitem", "menuitemcheckbox", "menuitemradio", "navigation", "none", "note",
  "option", "paragraph", "presentation", "progressbar", "radio", "radiogroup", "region",
  "row", "rowgroup", "rowheader", "scrollbar", "search", "searchbox", "separator", "slider",
  "spinbutton", "status", "strong", "subscript", "superscript", "switch", "tab", "table",
  "tablist", "tabpanel", "term", "textbox", "time", "timer", "toolbar", "tooltip", "tree",
  "treegrid", "treeitem",
]);
export type PlaywrightAriaRole = z.output<typeof roles>;

const testId = strict({ kind: z.literal("testId"), value: nonblank });
const css = strict({ kind: z.literal("css"), selector: nonblank });
const syncLocator = z.discriminatedUnion("kind", [testId, css]);
const locator = z.discriminatedUnion("kind", [
  syncLocator,
  strict({ kind: z.literal("role"), role: roles, name: text.optional(), exact: flag }),
  strict({ kind: z.literal("label"), value: nonblank, exact: flag }),
]);
export type SyncLocatorDescriptor = ContractOutput<typeof syncLocator>;
export type LocatorDescriptor = ContractOutput<typeof locator>;

const actionKinds = {
  valueFree: z.enum(["click", "check", "uncheck"]),
  scalar: z.enum(["selectOption", "fill"]),
  multiple: z.literal("selectOptions"),
};
const setupAction = z.discriminatedUnion("kind", [
  strict({ kind: actionKinds.valueFree, targetControlId: nonblank, value: forbidden }),
  strict({ kind: actionKinds.scalar, targetControlId: nonblank, value: text }),
  strict({ kind: actionKinds.multiple, targetControlId: nonblank, value: strings }),
]);
const setup = strict({ relativeUrl: nonblank, actions: z.array(setupAction) });
const datasetRevision = strict({ locator: syncLocator, exportableSelector: flag });
const nonIdentitySettings = strict({
  locale: nonblank.optional(),
  timezoneId: nonblank.optional(),
  viewport: strict({ width: positiveInt, height: positiveInt }).optional(),
});
export type SetupAction = ContractOutput<typeof setupAction>;
export type SetupSpec = ContractOutput<typeof setup>;
export type DatasetRevisionSpec = ContractOutput<typeof datasetRevision>;
export type NonIdentitySettings = ContractOutput<typeof nonIdentitySettings>;

const safePattern = text.refine(source => {
  compilePolicyRegex(source);
  return true;
});
const canonicalOrigin = text.refine(isCanonicalOrigin);
const stringTypes = z.enum(["select", "input", "text"]);
const controlTypes = z.enum(["select", "input", "text", "checkbox", "chip", "multi"]);
const controlValue = z.union([text, z.boolean(), strings]);
const exactString = z.union([z.literal(false), strict({ mode: z.literal("exact"), allowedValues: strings })]);
const exactBoolean = z.union([z.literal(false), strict({ mode: z.literal("exact"), allowedValues: z.array(z.boolean()) })]);
const exactStringArray = z.union([z.literal(false), strict({ mode: z.literal("exact"), allowedValues: z.array(strings) })]);
const publishableIds = z.union([
  z.literal(false),
  strict({ mode: z.literal("exact"), allowedIds: strings }),
  strict({ mode: z.literal("pattern"), regex: safePattern }),
]);
const baseControl = {
  id: nonblank, label: text, locator, exportableSelector: flag, publishableLabel: flag,
};
const control = z.discriminatedUnion("type", [
  strict({ ...baseControl, type: stringTypes, publishable: exactString.optional(), attribute: forbidden, itemLocator: forbidden }),
  strict({ ...baseControl, type: z.literal("checkbox"), publishable: exactBoolean.optional(), attribute: forbidden, itemLocator: forbidden }),
  strict({ ...baseControl, type: z.literal("chip"), publishable: exactString.optional(), attribute: nonblank, itemLocator: forbidden }),
  strict({ ...baseControl, type: z.literal("multi"), publishable: exactStringArray.optional(), attribute: nonblank.optional(), itemLocator: locator }),
]);
export type ControlValue = ContractOutput<typeof controlValue>;
export type ControlSpec = ContractOutput<typeof control>;
export type PublishableStringRule = ContractOutput<typeof exactString>;
export type PublishableBooleanRule = ContractOutput<typeof exactBoolean>;
export type PublishableStringArrayRule = ContractOutput<typeof exactStringArray>;
export type PublishableValueRule = PublishableStringRule | PublishableBooleanRule | PublishableStringArrayRule;
export type PublishableIdRule = ContractOutput<typeof publishableIds>;

const settledAttribute = strict({ name: nonblank, equals: text });
const readiness = strict({
  locator: syncLocator,
  settledAttribute,
  commitTokenLocator: syncLocator.optional(),
  revisionLocator: syncLocator.optional(),
  pendingRevisionPrefix: nonblank.optional(),
  publishablePendingRevision: flag,
  exportableSelector: flag,
  timeoutMs: positiveInt.optional(),
});
const idAttribute = z.enum(["data-id", "data-testid", "text"]);
const results = strict({
  container: locator, row: locator, idAttribute, allowEmpty: flag,
  emptyMarkerLocator: locator.optional(), exportableSelector: flag,
  publishableIds: publishableIds.optional(), publishableCount: flag,
});
const controlValues = stringRecord(controlValue);
const senderPrecondition = strict({
  expectedControls: controlValues.optional(),
  expectedResultIds: strings.optional(),
  expectedCount: count.optional(),
});
const ignoredQueryParams = z.array(strict({ name: text, value: text }));
const basename = /^[A-Za-z0-9._-]+$/;
const publicSafePolicy = strict({
  allowPaths: strings,
  allowQueryParams: stringRecord(strings).optional(),
  allowFragments: strings.optional(),
  denyPatterns: z.array(safePattern).optional(),
  publishableHashGrammar: flag,
  hashLoginPattern: safePattern.optional(),
  hashRoutePattern: safePattern.optional(),
  loginPathnamePattern: safePattern.optional(),
  publishableLoginPattern: flag,
  benignIgnoredQueryParams: ignoredQueryParams.optional(),
  publishableBenignQueryParams: flag,
  publishableExportBasenames: z.array(text.regex(basename)).optional(),
});
export type ReadinessSpec = ContractOutput<typeof readiness>;
export type ResultSpec = ContractOutput<typeof results>;
export type SenderPreconditionSpec = ContractOutput<typeof senderPrecondition>;
export type PublicSafePolicy = ContractOutput<typeof publicSafePolicy>;
export const DEFAULT_BENIGN_IGNORED_QUERY_PARAMS = [{ name: "page", value: "1" }] as const;
export type EffectiveCommitToken =
  | { source: "locator"; count: number; value: string | null }
  | { source: "observer"; value: string };

const actionControlTypes = {
  click: ["chip", "text"],
  check: ["checkbox"],
  uncheck: ["checkbox"],
  selectOption: ["select"],
  selectOptions: ["multi"],
  fill: ["input"],
} satisfies Record<SetupAction["kind"], ControlSpec["type"][]>;

function isSync(descriptor: { kind: LocatorDescriptor["kind"] }): boolean {
  return descriptor.kind === "css" || descriptor.kind === "testId";
}

function hasCompatibleValue(type: ControlSpec["type"], value: ControlValue): boolean {
  if (type === "multi") return Array.isArray(value);
  return typeof value === (type === "checkbox" ? "boolean" : "string");
}

const shareableContract = strict({
  schemaVersion: version, id: nonblank, baseOrigin: canonicalOrigin, routePattern: safePattern,
  publishableRoutePattern: flag, setup, readiness, controls: z.array(control), results,
  senderPrecondition, datasetRevision: datasetRevision.optional(), nonIdentitySettings: nonIdentitySettings.optional(),
  publicSafePolicy,
}).refine(contract => {
  const { baseOrigin, setup, controls, results, readiness, senderPrecondition } = contract;
  if (boundedHttpUrl(setup.relativeUrl, baseOrigin)?.origin !== baseOrigin) return false;
  const controlsById = new Map(controls.map(control => [control.id, control]));
  if (controlsById.size !== controls.length) return false;
  for (const action of setup.actions) {
    const target = controlsById.get(action.targetControlId);
    const allowed: readonly ControlSpec["type"][] = actionControlTypes[action.kind];
    if (!target || !isSync(target.locator) || !allowed.includes(target.type)) return false;
  }

  const locators = [results.container, results.row, results.emptyMarkerLocator];
  for (const control of controls) locators.push(control.locator, control.itemLocator);
  if (!readiness.revisionLocator && locators.some(value => value && !isSync(value))) return false;

  const { expectedControls, expectedCount, expectedResultIds } = senderPrecondition;
  if (expectedControls) {
    const entries = Object.entries(expectedControls);
    if (!entries.length || entries.some(([id, value]) => {
      const target = controlsById.get(id);
      return !target || !hasCompatibleValue(target.type, value);
    })) return false;
  }
  if (expectedControls === undefined && expectedCount === undefined && expectedResultIds === undefined) return false;
  if (results.allowEmpty) return results.emptyMarkerLocator !== undefined;
  return expectedCount !== 0 && expectedResultIds?.length !== 0;
});

const options = strict({
  transitionMode: z.enum(["initial-load", "post-action"]).optional(),
  previousCommitToken: text.trim().min(1).optional(),
  diagnoseStorageIllusion: flag,
  reportMode: z.literal("public").optional(),
}).refine(value => (value.transitionMode === "initial-load") === (value.previousCommitToken === undefined));

export type ShareableContract = ContractOutput<typeof shareableContract>;
export type ExpectShareableOptions = ContractOutput<typeof options>;

export function parseShareableContract(value: unknown): ShareableContract {
  return parseContract(shareableContract, value);
}

export function parseExpectShareableOptions(value: unknown): ExpectShareableOptions {
  return parseContract(options, value);
}


const incompleteReason = z.enum(incompleteReasons);
const exportUnavailable = z.enum([
  "incomplete_run", "custom_callback_contract", "credentialed_url",
  "unsafe_origin", "unallowlisted_url", "non_publishable_export_data",
]);
const available = { exportAvailable: z.literal(true), exportUnavailableReason: z.null() };
const unavailable = { exportAvailable: z.literal(false), exportUnavailableReason: exportUnavailable.exclude(["incomplete_run"]) };
const reloadDiagnostic = z.discriminatedUnion("reloadVerdict", [
  strict({ reloadVerdict: z.literal("PASS"), reloadReason: forbidden, storageIllusionSuspected: z.literal(true) }),
  strict({ reloadVerdict: z.literal("MISMATCH"), reloadReason: forbidden, storageIllusionSuspected: z.literal(false) }),
  strict({ reloadVerdict: z.literal("INCOMPLETE"), reloadReason: incompleteReason, storageIllusionSuspected: z.literal(false) }),
]);
const controlDiff = strict({
  controlKey: nonblank, label: text, type: controlTypes, matched: z.boolean(),
  senderValue: controlValue, recipientValue: controlValue,
}).refine(diff => [diff.senderValue, diff.recipientValue].every(
  value => value === "[REDACTED]" || hasCompatibleValue(diff.type, value),
));
const idDiff = strict({
  matched: z.boolean(), senderCount: count.nullable(), recipientCount: count.nullable(),
  missingCount: count.nullable(), extraCount: count.nullable(),
  missingIds: strings.nullable(), extraIds: strings.nullable(), senderIds: strings.nullable(),
  recipientIds: strings.nullable(), orderMismatch: z.boolean().nullable(),
}).refine(diff => {
  const counts = [diff.senderCount, diff.recipientCount, diff.missingCount, diff.extraCount, diff.orderMismatch];
  const ids = [diff.senderIds, diff.recipientIds, diff.missingIds, diff.extraIds];
  if (diff.senderCount === null) return counts.every(value => value === null) && ids.every(value => value === null);
  return counts.every(value => value !== null) && ids.every(value => (value === null) === (diff.senderIds === null));
});
const reportFields = {
  schemaVersion: version, requestedUrl: text.nullable(), settledUrl: text.nullable(),
  redactedFields: strings, controlDiffs: z.array(controlDiff), idDiff,
};
const passFields = { verdict: z.literal("PASS"), reasonCode: z.null(), reloadDiagnostic: forbidden };
const mismatchFields = { verdict: z.literal("MISMATCH"), reasonCode: z.null(), reloadDiagnostic: reloadDiagnostic.optional() };
const exportablePass = strict({ ...reportFields, ...passFields, ...available });
const nonExportablePass = strict({ ...reportFields, ...passFields, ...unavailable });
const exportableMismatch = strict({ ...reportFields, ...mismatchFields, ...available });
const nonExportableMismatch = strict({ ...reportFields, ...mismatchFields, ...unavailable });
const incompleteReport = strict({
  ...reportFields, verdict: z.literal("INCOMPLETE"), reasonCode: incompleteReason, reloadDiagnostic: forbidden,
  controlDiffs: reportFields.controlDiffs.nullable(), idDiff: idDiff.nullable(),
  exportAvailable: z.literal(false), exportUnavailableReason: z.literal("incomplete_run"),
});
const reportVariants = [exportablePass, nonExportablePass, exportableMismatch, nonExportableMismatch, incompleteReport] as const;
const fidelityReport = z.union(reportVariants);

export type ExportUnavailableReason = ContractOutput<typeof exportUnavailable>;
export type PassOrMismatchExportAvailability =
  | { exportAvailable: true; exportUnavailableReason: null }
  | { exportAvailable: false; exportUnavailableReason: Exclude<ExportUnavailableReason, "incomplete_run"> };
export type ReloadDiagnostic = ContractOutput<typeof reloadDiagnostic>;
export type ControlDiff = ContractOutput<typeof controlDiff>;
export type IdDiff = ContractOutput<typeof idDiff>;
export type PassReportV1 = Extract<FidelityReportV1, { verdict: "PASS" }>;
export type MismatchReportV1 = Extract<FidelityReportV1, { verdict: "MISMATCH" }>;
export type IncompleteReportV1 = ContractOutput<typeof incompleteReport>;
export type FidelityReportV1 = ContractOutput<typeof fidelityReport>;

export function parseFidelityReportV1(value: unknown): FidelityReportV1 {
  return parseContract(fidelityReport, value);
}

const cliFailureCode = z.enum(["EXPORT_TARGET_REJECTED", "EXPORT_LOCK_CONFLICT", "EXPORT_WRITE_FAILED", "EXPORT_UNLINK_FAILED"]);
function cliFailure(kind: "export" | "report") {
  return strict({ code: cliFailureCode, target: text }).refine(({ code, target }) =>
    target === "<redacted-" + kind + "-target>" ||
    ((code === "EXPORT_WRITE_FAILED" || code === "EXPORT_UNLINK_FAILED") && basename.test(target)),
  );
}
const exportFailure = cliFailure("export");
const reportFailure = cliFailure("report");
const reportStatus = z.discriminatedUnion("cliReportStatus", [
  strict({ cliReportStatus: z.enum(["none", "written"]), cliReportError: forbidden }),
  strict({ cliReportStatus: z.literal("failed"), cliReportError: reportFailure }),
]);

export type CliFailureCode = ContractOutput<typeof cliFailureCode>;
export type CliReportOutcome = ContractOutput<typeof reportStatus>;
export type CliExportOutcome =
  | { exportAvailable: true; cliExportStatus: "none" | "published"; cliExportError?: never }
  | { exportAvailable: false; cliExportStatus: "none" | "withheld"; cliExportError?: never }
  | { cliExportStatus: "failed"; cliExportError: ContractOutput<typeof exportFailure> };
export type CliCheckOutputV1 = FidelityReportV1 & CliReportOutcome & CliExportOutcome;

const cliFields = {
  cliReportStatus: z.enum(["none", "written", "failed"]), cliReportError: reportFailure.optional(),
  cliExportStatus: z.enum(["none", "published", "withheld", "failed"]), cliExportError: exportFailure.optional(),
};
const cliCheckOutput = z.union(reportVariants.map(report => report.extend(cliFields))).transform(report => {
  const { cliReportStatus, cliReportError, cliExportStatus, cliExportError } = report;
  if ((cliReportStatus === "failed") !== (cliReportError !== undefined) ||
      (cliExportStatus === "failed") !== (cliExportError !== undefined) ||
      (cliExportStatus === "published" && !report.exportAvailable) ||
      (cliExportStatus === "withheld" && report.exportAvailable) ||
      (cliExportError?.code === "EXPORT_LOCK_CONFLICT" &&
        (report.verdict !== "INCOMPLETE" || cliReportStatus !== "none" ||
          (report.reasonCode !== "invalid_contract" && report.reasonCode !== "config_load_failed"))) ||
      (report.reasonCode === "config_load_failed" && cliReportStatus !== "none")) throw invalidContract();
  return report as CliCheckOutputV1;
});

export function parseCliCheckOutputV1(value: unknown): CliCheckOutputV1 {
  return parseContract(cliCheckOutput, value);
}

export type DemoVariantKey = "fixed" | "broken" | "deceptive-substitute" | "deceptive-unfiltered" | "storage-illusion";
const sha256 = text.regex(/^[a-f0-9]{64}$/);
function ciEntry<K extends DemoVariantKey>(key: K) {
  return strict({
    expectedVerdict: z.literal((key === "fixed" ? "PASS" : "MISMATCH") as K extends "fixed" ? "PASS" : "MISMATCH"),
    reportJsonPath: z.templateLiteral(["/ci-evidence/reports/", z.literal(key), ".json"]),
    reportSha256: sha256,
    screenshotPath: z.templateLiteral(["/ci-evidence/screenshots/", z.literal(key), ".png"]),
    screenshotSha256: sha256,
  });
}
export type CiEvidenceVariantEntryV1<K extends DemoVariantKey> = ContractOutput<ReturnType<typeof ciEntry<K>>>;

const ciEvidenceManifest = strict({
  schemaVersion: version, commitSha: text.regex(/^[a-f0-9]{40}$/), fixtureVersion: nonblank,
  variants: strict({
    fixed: ciEntry("fixed"), broken: ciEntry("broken"),
    "deceptive-substitute": ciEntry("deceptive-substitute"),
    "deceptive-unfiltered": ciEntry("deceptive-unfiltered"),
    "storage-illusion": ciEntry("storage-illusion"),
  }),
});
export type CiEvidenceManifestV1 = ContractOutput<typeof ciEvidenceManifest>;

export function parseCiEvidenceManifestV1(value: unknown): CiEvidenceManifestV1 {
  return parseContract(ciEvidenceManifest, value);
}

const projectedTarget = { controlKey: nonblank, locator: syncLocator };
const exportedAction = z.discriminatedUnion("kind", [
  strict({ ...projectedTarget, kind: actionKinds.valueFree, value: forbidden }),
  strict({ ...projectedTarget, kind: actionKinds.scalar, value: text }),
  strict({ ...projectedTarget, kind: actionKinds.multiple, value: strings }),
]);
const exportedControlFields = { key: nonblank, label: text, locator };
const exportedControl = z.discriminatedUnion("type", [
  strict({ ...exportedControlFields, type: stringTypes, expectedValue: text, attribute: forbidden, itemLocator: forbidden }),
  strict({ ...exportedControlFields, type: z.literal("checkbox"), expectedValue: z.boolean(), attribute: forbidden, itemLocator: forbidden }),
  strict({ ...exportedControlFields, type: z.literal("chip"), expectedValue: text, attribute: nonblank, itemLocator: forbidden }),
  strict({ ...exportedControlFields, type: z.literal("multi"), expectedValue: strings, attribute: nonblank.optional(), itemLocator: locator }),
]);
const destinationPolicy = strict({
  baseOrigin: canonicalOrigin, approvedSetupUrl: nonblank, approvedReplayUrl: nonblank,
  routePattern: safePattern, benignIgnoredQueryParams: ignoredQueryParams, loginPathnamePattern: safePattern,
  hashLoginPattern: safePattern.nullable(), hashRoutePattern: safePattern.nullable(),
}).refine(policy => [policy.approvedSetupUrl, policy.approvedReplayUrl].every(
  raw => boundedHttpUrl(raw)?.origin === policy.baseOrigin,
));
const exportedPayload = strict({
  schemaVersion: version, runtimeDestinationPolicy: destinationPolicy, setupActions: z.array(exportedAction),
  readiness: strict({
    locator: syncLocator, settledAttribute, commitTokenLocator: syncLocator.nullable(),
    revisionLocator: syncLocator.nullable(), pendingRevisionPrefix: nonblank, timeoutMs: positiveInt,
  }),
  nonIdentitySettings: nonIdentitySettings.nullable(),
  controls: z.array(exportedControl),
  results: strict({
    container: locator, row: locator, idAttribute, allowEmpty: z.boolean(), emptyMarkerLocator: locator.nullable(),
    approvedObservedIds: strings, publishableCount: z.literal(true),
  }),
  senderPrecondition: strict({
    expectedControls: controlValues.nullable(), expectedResultIds: strings.nullable(), expectedCount: count.nullable(),
  }),
  datasetRevision: strict({ locator: syncLocator }).nullable(),
  expectedComparison: strict({ controls: controlValues, orderedResultIds: strings, expectedResultCount: count }),
});
const standaloneRequest = strict({ schemaVersion: version, payload: exportedPayload });
const standaloneFailReason = z.enum([
  ...incompleteReasons, "url_mismatch", "control_mismatch", "id_mismatch", "order_mismatch", "value_mismatch",
]);
const standaloneControlDiagnostic = strict({ key: nonblank, label: text, matched: z.boolean() });
const standaloneResult = z.discriminatedUnion("status", [
  strict({ schemaVersion: version, status: z.literal("PASS"), reason: forbidden, expectedCount: count, actualCount: count }),
  strict({
    schemaVersion: version, status: z.literal("FAIL"), reason: standaloneFailReason,
    expectedCount: count.nullable(), actualCount: count.nullable(), missingIds: strings.nullable(),
    extraIds: strings.nullable(), controlDiagnostics: z.array(standaloneControlDiagnostic),
  }),
]).refine(result => {
  if (result.status === "PASS") return result.expectedCount === result.actualCount;
  return result.reason !== "value_mismatch" || (result.missingIds === null && result.extraIds === null);
});

export type ExportedSetupAction = ContractOutput<typeof exportedAction>;
export type ExportedControlSpec = ContractOutput<typeof exportedControl>;
export type ExportedSpecPayloadV1 = ContractOutput<typeof exportedPayload>;
export type StandaloneIpcRequestV1 = ContractOutput<typeof standaloneRequest>;
export type StandaloneFailReason = ContractOutput<typeof standaloneFailReason>;
export type StandaloneControlDiagnostic = ContractOutput<typeof standaloneControlDiagnostic>;
export type StandaloneIpcResultV1 = ContractOutput<typeof standaloneResult>;
export type ResultV1 = StandaloneIpcResultV1;

export function parseExportedSpecPayloadV1(value: unknown): ExportedSpecPayloadV1 {
  return parseContract(exportedPayload, value);
}

export function parseStandaloneIpcRequestV1(value: unknown): StandaloneIpcRequestV1 {
  return parseContract(standaloneRequest, value);
}

export function parseStandaloneIpcResultV1(value: unknown): StandaloneIpcResultV1 {
  return parseContract(standaloneResult, value);
}
