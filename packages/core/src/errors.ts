
import type { ExportedSpecPayloadV1, FidelityReportV1, IncompleteReportV1, MismatchReportV1 } from "./contract.js";

export const incompleteReasons = [
  "invalid_contract",
  "readiness_timeout",
  "unstable_render_revision",
  "missing_locator",
  "ambiguous_locator",
  "missing_route_container",
  "invalid_result_identifiers",
  "unexpected_empty_results",
  "sender_precondition_failed",
  "access_required",
  "wrong_route",
  "dataset_revision_changed",
  "navigation_failed",
  "action_failed",
  "page_closed",
  "config_load_failed",
] as const;

export type IncompleteReason = (typeof incompleteReasons)[number];

const reasonCodes: ReadonlySet<unknown> = new Set(incompleteReasons);
const sanitizedByCore = new WeakSet<object>();
const incompleteReports = new WeakMap<SameViewIncompleteError, IncompleteReportV1>();
const mismatchReports = new WeakMap<SameViewAssertionError, MismatchReportV1>();
const exportPayloads = new WeakMap<FidelityReportV1, ExportedSpecPayloadV1>();

export function bindExportPayload(report: FidelityReportV1, payload: ExportedSpecPayloadV1 | null): void {
  if (payload) exportPayloads.set(report, payload);
}

export function getExportedSpecPayload(report: FidelityReportV1): ExportedSpecPayloadV1 | null {
  return structuredClone(exportPayloads.get(report) ?? null);
}

export class SameViewIncompleteError extends Error {
  readonly verdict = "INCOMPLETE";
  readonly reasonCode: IncompleteReason;

  constructor(reasonCode: IncompleteReason) {
    const safeReason = reasonCodes.has(reasonCode) ? reasonCode : "invalid_contract";
    super("SameView could not complete the check (" + safeReason + ").");
    this.name = "SameViewIncompleteError";
    this.reasonCode = safeReason;
  }

  get report(): IncompleteReportV1 | undefined { return structuredClone(incompleteReports.get(this)); }

  get sanitizedByCore(): boolean {
    return sanitizedByCore.has(this);
  }
}

export function attachOutcomeReport(error: SameViewIncompleteError, report: IncompleteReportV1): void;
export function attachOutcomeReport(error: SameViewAssertionError, report: MismatchReportV1): void;
export function attachOutcomeReport(error: SameViewIncompleteError | SameViewAssertionError,
  report: IncompleteReportV1 | MismatchReportV1): void {
  if (!sanitizedByCore.has(error)) return;
  if (error.verdict === "INCOMPLETE" && report.verdict === "INCOMPLETE" && !incompleteReports.has(error)) {
    incompleteReports.set(error, report);
  }
  if (error.verdict === "MISMATCH" && report.verdict === "MISMATCH" && !mismatchReports.has(error)) {
    mismatchReports.set(error, report);
  }
}

export class SameViewAssertionError extends Error {
  readonly verdict = "MISMATCH";

  constructor() {
    super("SameView found a fidelity mismatch.");
    this.name = "SameViewAssertionError";
  }

  get report(): MismatchReportV1 | undefined {
    const report = mismatchReports.get(this);
    if (!report) return undefined;
    const clone = structuredClone(report);
    bindExportPayload(clone, exportPayloads.get(report) ?? null);
    return clone;
  }

  get sanitizedByCore(): boolean {
    return sanitizedByCore.has(this);
  }
}

export function toSanitizedOutcomeError(
  error: unknown,
  fallback: IncompleteReason = "navigation_failed",
): SameViewAssertionError | SameViewIncompleteError {
  if (typeof error === "object" && error !== null && sanitizedByCore.has(error)) {
    return error as SameViewAssertionError | SameViewIncompleteError;
  }

  // Read only own data descriptors. A caller's getters and string conversions must not run.
  let reason: unknown;
  let verdict: unknown;
  try {
    if (error !== null && typeof error === "object") {
      reason = Object.getOwnPropertyDescriptor(error, "reasonCode")?.value;
      verdict = Object.getOwnPropertyDescriptor(error, "verdict")?.value;
    }
  } catch {
    // An unreadable foreign error is an operational failure.
  }
  const clean = verdict === "MISMATCH"
    ? new SameViewAssertionError()
    : new SameViewIncompleteError(reasonCodes.has(reason) ? reason as IncompleteReason : fallback);
  clean.stack = clean.name + ": " + clean.message;
  sanitizedByCore.add(clean);
  return Object.freeze(clean);
}

export function invalidContract(): SameViewIncompleteError {
  return toSanitizedOutcomeError(undefined, "invalid_contract") as SameViewIncompleteError;
}
