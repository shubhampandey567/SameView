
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

export class SameViewIncompleteError extends Error {
  readonly verdict = "INCOMPLETE";
  readonly reasonCode: IncompleteReason;

  constructor(reasonCode: IncompleteReason) {
    const safeReason = reasonCodes.has(reasonCode) ? reasonCode : "invalid_contract";
    super("SameView could not complete the check (" + safeReason + ").");
    this.name = "SameViewIncompleteError";
    this.reasonCode = safeReason;
  }

  get sanitizedByCore(): boolean {
    return sanitizedByCore.has(this);
  }
}

export class SameViewAssertionError extends Error {
  readonly verdict = "MISMATCH";

  constructor() {
    super("SameView found a fidelity mismatch.");
    this.name = "SameViewAssertionError";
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
