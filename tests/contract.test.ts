
import { readFileSync } from "node:fs";
import type { Browser } from "playwright";
import { RE2JS } from "re2js";
import { expect, expectTypeOf, it, vi } from "vitest";
import { fixtureConfig } from "../fixtures/configs/oracle-cases.mjs";
import * as core from "../packages/core/src/index.js";
import { getTestingHooks, withTestingHooks } from "../packages/core/src/testing.js";

const example = JSON.parse(readFileSync(new URL("../examples/basic/sameview.config.json", import.meta.url), "utf8"));
const invalid = expect.objectContaining({ verdict: "INCOMPLETE", reasonCode: "invalid_contract" });
const report = {
  schemaVersion: "1.0", verdict: "PASS", reasonCode: null, requestedUrl: null, settledUrl: null,
  redactedFields: [], controlDiffs: [], exportAvailable: true, exportUnavailableReason: null,
  idDiff: {
    matched: true, senderCount: null, recipientCount: null, missingCount: null, extraCount: null,
    missingIds: null, extraIds: null, senderIds: null, recipientIds: null, orderMismatch: null,
  },
};
const mismatch = { ...report, verdict: "MISMATCH" };
const reloadPass = { reloadVerdict: "PASS", storageIllusionSuspected: true };
const incomplete = {
  ...report, verdict: "INCOMPLETE", reasonCode: "invalid_contract", idDiff: null,
  controlDiffs: null, exportAvailable: false, exportUnavailableReason: "incomplete_run",
};
const passIpc = { schemaVersion: "1.0", status: "PASS", expectedCount: 2, actualCount: 2 };

it("accepts the canonical example without adding own keys", () => {
  expect(core.parseShareableContract).toBeTypeOf("function");
  expect(core.parseShareableContract(example)).toStrictEqual(example);
});

it.each([
  ["version", { schemaVersion: "2.0" }],
  ["scheme", { baseOrigin: "ftp://example.test" }],
  ["credentials", { baseOrigin: "https://user:pass@example.test" }],
  ["canonical origin", { baseOrigin: "https://EXAMPLE.test:443/" }],
  ["off-origin setup", { setup: { relativeUrl: "//other.test/", actions: [] } }],
  ["resolved setup length", { setup: { relativeUrl: "/" + "a".repeat(4095), actions: [] } }],
  ["duplicate IDs", { controls: [example.controls[0], example.controls[0]] }],
  ["wrong action type", { setup: { ...example.setup, actions: [{ kind: "check", targetControlId: "assignee" }] } }],
  ["unknown action target", { setup: { ...example.setup, actions: [{ kind: "selectOption", targetControlId: "unknown", value: "priya" }] } }],
  ["wrong action value", { setup: { ...example.setup, actions: [{ kind: "selectOption", targetControlId: "assignee", value: ["priya"] }] } }],
  ["async setup target", { controls: [{ ...example.controls[0], locator: { kind: "role", role: "combobox" } }], readiness: { ...example.readiness, revisionLocator: example.readiness.locator } }],
  ["async result without revision", { results: { ...example.results, row: { kind: "role", role: "row" } } }],
  ["unknown ARIA role", { results: { ...example.results, row: { kind: "role", role: "made-up" } }, readiness: { ...example.readiness, revisionLocator: example.readiness.locator } }],
  ["async dataset revision", { datasetRevision: { locator: { kind: "label", value: "Revision" } } }],
  ["empty expectedControls", { senderPrecondition: { expectedControls: {}, expectedCount: 2 } }],
  ["wrong expected control value", { senderPrecondition: { expectedControls: { assignee: true } } }],
  ["wrong publishable value", { controls: [{ ...example.controls[0], publishable: { mode: "exact", allowedValues: [true] } }] }],
  ["required ID extraction", { results: { container: example.results.container, row: example.results.row } }],
  ["empty marker", { results: { ...example.results, allowEmpty: true } }],
  ["unknown nested key", { nonIdentitySettings: { serviceWorkers: "allow" } }],
  ["nested undefined", { nonIdentitySettings: { viewport: { width: 1, height: undefined } } }],
  ["legacy ignored query string", { publicSafePolicy: { allowPaths: [], benignIgnoredQueryParams: ["a=b"] } }],
  ["non-basename export", { publicSafePolicy: { allowPaths: [], publishableExportBasenames: ["private/out.spec.ts"] } }],
  ["unsafe deny pattern", { publicSafePolicy: { allowPaths: [], denyPatterns: ["(a+)+"] } }],
  ["unsafe ID pattern", { results: { ...example.results, publishableIds: { mode: "pattern", regex: "(a?)*" } } }],
])("rejects invalid contract %s", (_label, patch) => {
  expect(() => core.parseShareableContract({ ...example, ...patch })).toThrow(invalid);
});

it("accepts Mode B and structured pairs containing equals signs", () => {
  const contract = {
    ...example,
    readiness: { ...example.readiness, revisionLocator: example.readiness.locator },
    results: { ...example.results, row: { kind: "role", role: "row", exact: false } },
    nonIdentitySettings: { viewport: { width: 800, height: 600 }, timezoneId: "UTC" },
    publicSafePolicy: { allowPaths: [], benignIgnoredQueryParams: [{ name: "a=b", value: "" }], publishableExportBasenames: ["ok.spec.ts"] },
  };
  expect(core.parseShareableContract(contract)).toStrictEqual(contract);
});

it.each([
  "a".repeat(257), "(a)\\1", "(a)\\k<name>", "(?=a)", "(?!a)", "(?<=a)", "(?<!a)",
  "^/issues(?:\\?.*)?$", "(a+|b){2}", "((a{1}))?", "(?i:a+)*", "(a?){0}", "(a+)?", "[",
])("rejects unsafe or malformed regex %s", (source) => {
  expect(() => core.compilePolicyRegex(source)).toThrow(invalid);
});

it.each(["a+?", "a(?)", "[()+*?]+", "\\Q(a+)+\\E", "\\p{Greek}+", "a".repeat(256)])(
  "accepts supported non-nested regex %s", (source) => expect(core.compilePolicyRegex(source)).toBeDefined(),
);

it("matches IDs in full and searches deny patterns by substring with fail-closed bounds", () => {
  const pattern = core.compilePolicyRegex("a+");
  expect(core.matchesPublishableId(pattern, "ba")).toBe(false);
  expect(core.matchesDenyPatterns([pattern], "ba")).toBe(true);
  expect(core.matchesPublishableId(pattern, "a".repeat(4096))).toBe(true);
  expect(core.matchesPublishableId(pattern, "a".repeat(4097))).toBe(false);
  expect(core.matchesDenyPatterns([], "a".repeat(4097))).toBe(true);
});

it("checks URL boundaries before login and applies whole-route and single-hash matching", () => {
  const base = "https://example.test";
  const route = core.compileRoutePolicy(base, "/issues\\?a=1", { hashLoginPattern: "sign-in", hashRoutePattern: "#ready" });
  expect(route(base + "/issues?a=1##ready")).toBeNull();
  expect(route(base + "/issues?a=1#ready")).toBe("wrong_route");
  expect(route(base + "/issues?a=1#")).toBe("wrong_route");
  expect(route(base + "/issues?a=1&b=2##ready")).toBe("wrong_route");
  expect(route(base + "/issues?a=1#pre-sign-in")).toBe("access_required");
  expect(route(base + "/auth/callback")).toBe("access_required");
  expect(route(base + "/authors")).toBe("wrong_route");
  expect(route("https://other.test/auth")).toBe("wrong_route");
  expect(route("https://u:p@example.test/auth")).toBe("wrong_route");
  const login = base + "/auth#";
  expect(route(login.padEnd(4096, "a"))).toBe("access_required");
  expect(route(login.padEnd(4097, "a"))).toBe("wrong_route");
});

it("detects undefined non-enumerable, symbol and array own properties, ignoring inherited keys", () => {
  expect(() => core.rejectExplicitUndefinedOwnKeysDeep(Object.create({ inherited: undefined }))).not.toThrow();
  for (const value of [[undefined], { [Symbol()]: undefined }, Object.defineProperty({}, "hidden", { value: undefined })]) {
    expect(() => core.rejectExplicitUndefinedOwnKeysDeep({ nested: [value] })).toThrow(invalid);
  }
});

it("validates transition options before normalizing the previous token", () => {
  expect(core.parseExpectShareableOptions({ previousCommitToken: " 7 " }).previousCommitToken).toBe("7");
  expect(core.parseExpectShareableOptions({ transitionMode: "initial-load" })).toStrictEqual({ transitionMode: "initial-load" });
  for (const value of [{}, { previousCommitToken: " " }, { transitionMode: "initial-load", previousCommitToken: undefined }, { previousCommitToken: "7", reportMode: "internal" }]) {
    expect(() => core.parseExpectShareableOptions(value)).toThrow(invalid);
  }
});

it("rejects nested browser options before invoking newContext", async () => {
  const browser = { newContext() { throw new Error("should never run"); } } as unknown as Browser;
  for (const options of [
    { viewport: undefined }, { extraHTTPHeaders: { token: undefined } },
    { httpCredentials: { username: "u", password: "p", origin: undefined } },
    { storageState: { cookies: [{ name: "x", sameSite: undefined }], origins: [] } },
  ]) {
    await expect(core.createGuardedSenderContext(browser, options as never)).rejects.toMatchObject(invalid);
  }
});

it("validates testing hooks before installing them", () => {
  for (const hooks of [{ faultCleanupOnceInTeardown: undefined }, { modeAEvalDelayOnce: { callIndex: 1, delayMs: 0, settleBehavior: undefined } }, { unknown: true }]) {
    expect(() => withTestingHooks(hooks as never, () => { throw new Error("should never run"); })).toThrow(invalid);
  }
  expect(withTestingHooks({ faultRetirementOnceInTeardown: false }, getTestingHooks)).toStrictEqual({ faultRetirementOnceInTeardown: false });
  expect(getTestingHooks()).toBeUndefined();
});

it("accepts all 16 incomplete reason codes", () => {
  for (const reasonCode of [
    "invalid_contract", "readiness_timeout", "unstable_render_revision", "missing_locator", "ambiguous_locator",
    "missing_route_container", "invalid_result_identifiers", "unexpected_empty_results", "sender_precondition_failed",
    "access_required", "wrong_route", "dataset_revision_changed", "navigation_failed", "action_failed", "page_closed", "config_load_failed",
  ]) {
    expect(core.parseFidelityReportV1({ ...incomplete, reasonCode })).toMatchObject({ reasonCode });
  }
});

it("limits reload diagnostics and reasons to their report discriminants", () => {
  expect(core.parseFidelityReportV1(report)).toStrictEqual(report);
  for (const reloadDiagnostic of [reloadPass, { reloadVerdict: "MISMATCH", storageIllusionSuspected: false }, {
    reloadVerdict: "INCOMPLETE", reloadReason: "page_closed", storageIllusionSuspected: false,
  }]) {
    expect(core.parseFidelityReportV1({ ...mismatch, reloadDiagnostic })).toMatchObject({ reloadDiagnostic });
  }
  for (const input of [
    { ...report, reloadDiagnostic: reloadPass }, { ...incomplete, reloadDiagnostic: reloadPass },
    { ...mismatch, reloadDiagnostic: undefined }, { ...mismatch, reloadDiagnostic: { ...reloadPass, reloadReason: undefined } },
    { ...mismatch, reloadDiagnostic: { ...reloadPass, storageIllusionSuspected: false } },
    { ...mismatch, reloadDiagnostic: { reloadVerdict: "MISMATCH", storageIllusionSuspected: true } },
    { ...mismatch, reloadDiagnostic: { reloadVerdict: "INCOMPLETE", storageIllusionSuspected: false } },
    { ...report, idDiff: { ...report.idDiff, orderMismatch: undefined } },
    { ...report, controlDiffs: [{ controlKey: "c", label: "C", type: "checkbox", matched: true, senderValue: "wrong", recipientValue: false }] },
  ]) {
    expect(() => core.parseFidelityReportV1(input)).toThrow(invalid);
  }
});

it("keeps public row-count and ID disclosure coherent", () => {
  const counts = { senderCount: 2, recipientCount: 2, missingCount: 0, extraCount: 0, orderMismatch: false };
  const ids = { senderIds: ["#104", "#108"], recipientIds: ["#104", "#108"], missingIds: [], extraIds: [] };
  for (const idDiff of [{ ...report.idDiff, ...counts }, { ...report.idDiff, ...counts, ...ids }]) {
    expect(core.parseFidelityReportV1({ ...report, idDiff })).toMatchObject({ idDiff });
  }
  for (const idDiff of [
    { ...report.idDiff, ...ids },
    { ...report.idDiff, ...counts, missingIds: ["#108"] },
    { ...report.idDiff, ...counts, orderMismatch: null },
  ]) {
    expect(() => core.parseFidelityReportV1({ ...report, idDiff })).toThrow(invalid);
  }
});

it("validates CLI status and error combinations", () => {
  const output = { ...report, cliReportStatus: "none", cliExportStatus: "published" };
  expect(core.parseCliCheckOutputV1(output)).toStrictEqual(output);
  for (const input of [
    { ...output, cliExportError: undefined }, { ...output, cliExportStatus: "withheld" },
    { ...output, cliReportStatus: "failed" },
    { ...output, cliReportStatus: "failed", cliReportError: { code: "EXPORT_WRITE_FAILED", target: undefined } },
    { ...incomplete, cliReportStatus: "none", cliExportStatus: "published" },
  ]) {
    expect(() => core.parseCliCheckOutputV1(input)).toThrow(invalid);
  }
});

it("enforces key-bound CI evidence and nested own keys", () => {
  const variants = Object.fromEntries(["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"].map((key) => [key, {
    expectedVerdict: key === "fixed" ? "PASS" : "MISMATCH",
    reportJsonPath: "/ci-evidence/reports/" + key + ".json",
    screenshotPath: "/ci-evidence/screenshots/" + key + ".png",
    reportSha256: "a".repeat(64), screenshotSha256: "b".repeat(64),
  }]));
  const manifest = { schemaVersion: "1.0", commitSha: "c".repeat(40), fixtureVersion: "1.0.0", variants };
  expect(core.parseCiEvidenceManifestV1(manifest)).toStrictEqual(manifest);
  for (const fixed of [{ ...variants.fixed, reportJsonPath: undefined }, { ...variants.fixed, expectedVerdict: "MISMATCH" }, variants.broken]) {
    expect(() => core.parseCiEvidenceManifestV1({ ...manifest, variants: { ...variants, fixed } })).toThrow(invalid);
  }
});

const payload = {
  schemaVersion: "1.0",
  runtimeDestinationPolicy: {
    baseOrigin: example.baseOrigin, approvedSetupUrl: example.baseOrigin + "/issues",
    approvedReplayUrl: example.baseOrigin + "/issues?assignee=priya", routePattern: example.routePattern,
    benignIgnoredQueryParams: [{ name: "page", value: "1" }], loginPathnamePattern: "(?:^|/)login(?:/|$)",
    hashRoutePattern: null, hashLoginPattern: null,
  },
  setupActions: [{ kind: "selectOption", controlKey: "assignee", locator: example.controls[0].locator, value: "priya" }],
  readiness: {
    locator: example.readiness.locator, settledAttribute: example.readiness.settledAttribute,
    commitTokenLocator: example.readiness.commitTokenLocator, revisionLocator: null, pendingRevisionPrefix: "pending:", timeoutMs: 5000,
  },
  nonIdentitySettings: null,
  controls: [{ key: "assignee", label: "Assignee", type: "select", locator: example.controls[0].locator, expectedValue: "priya" }],
  results: {
    container: example.results.container, row: example.results.row, idAttribute: "data-id",
    allowEmpty: false, emptyMarkerLocator: null, approvedObservedIds: ["#104", "#108", "#119"], publishableCount: true,
  },
  senderPrecondition: example.senderPrecondition,
  datasetRevision: { locator: example.datasetRevision.locator },
  expectedComparison: { controls: { assignee: "priya" }, orderedResultIds: ["#104", "#108"], expectedResultCount: 2 },
};

it("closes the standalone payload before accepting a request", () => {
  const request = { schemaVersion: "1.0", payload };
  expect(core.parseStandaloneIpcRequestV1(request)).toStrictEqual(request);
  for (const patch of [
    { benignIgnoredQueryParams: undefined }, { denyPatterns: [] },
    { approvedReplayUrl: example.baseOrigin + "/".padEnd(4097, "a") },
  ]) {
    const value = { ...payload, runtimeDestinationPolicy: { ...payload.runtimeDestinationPolicy, ...patch } };
    expect(() => core.parseExportedSpecPayloadV1(value)).toThrow(invalid);
    expect(() => core.parseStandaloneIpcRequestV1({ ...request, payload: value })).toThrow(invalid);
  }
});

it("accepts closed standalone results and refuses raw values and explicit undefined", () => {
  const fail = {
    schemaVersion: "1.0", status: "FAIL", reason: "id_mismatch", expectedCount: 2, actualCount: 2,
    missingIds: ["#108"], extraIds: ["#119"], controlDiagnostics: [],
  };
  expect(core.parseStandaloneIpcResultV1(passIpc)).toStrictEqual(passIpc);
  expect(core.parseStandaloneIpcResultV1(fail)).toStrictEqual(fail);
  for (const result of [
    { ...passIpc, reason: undefined }, { ...fail, extraIds: undefined },
    { ...passIpc, actualCount: 3 }, { ...fail, reason: "value_mismatch" },
    { ...fail, controlDiagnostics: [{ key: "c", label: "C", matched: false, actualValue: "private" }] },
  ]) {
    expect(() => core.parseStandaloneIpcResultV1(result)).toThrow(invalid);
  }
});

it("preserves only core-branded errors and strips caller details", () => {
  const caller = Object.assign(new Error("private", { cause: "secret" }), {
    sanitizedByCore: true, reasonCode: "missing_locator", stack: "password",
  });
  const clean = core.toSanitizedOutcomeError(caller);
  expect(clean).not.toBe(caller);
  expect(clean).toBeInstanceOf(core.SameViewIncompleteError);
  expect(clean).toMatchObject({ reasonCode: "missing_locator", sanitizedByCore: true });
  expect(clean.cause).toBeUndefined();
  expect(clean.stack).not.toMatch(/private|secret|password/);
  expect(core.toSanitizedOutcomeError(clean)).toBe(clean);
  expect(core.toSanitizedOutcomeError(new Error("credential"))).toMatchObject({ reasonCode: "navigation_failed" });
  const assertion = core.toSanitizedOutcomeError(new core.SameViewAssertionError());
  expect(assertion).toBeInstanceOf(core.SameViewAssertionError);
  expect(assertion.verdict).toBe("MISMATCH");
});

it("models absence and discriminants with exact optional properties", () => {
  expectTypeOf<{ kind: "role"; role: "made-up" }>().not.toExtend<core.LocatorDescriptor>();
  expectTypeOf<{ kind: "role"; role: "button"; exact: undefined }>().not.toExtend<core.LocatorDescriptor>();
  expectTypeOf<{ transitionMode: "initial-load"; previousCommitToken: undefined }>().not.toExtend<core.ExpectShareableOptions>();
  expectTypeOf<{ reloadDiagnostic: undefined }>().not.toMatchObjectType<Pick<core.PassReportV1, "reloadDiagnostic">>();
  expectTypeOf<{ reloadVerdict: "MISMATCH"; storageIllusionSuspected: true }>().not.toExtend<core.ReloadDiagnostic>();
  expectTypeOf<{ kind: "click"; targetControlId: string; value: undefined }>().not.toExtend<core.SetupAction>();
});


it("rejects repetition after a character class whose range ends in a literal bracket", () => {
  expect(() => core.compilePolicyRegex("[A-[:](a+)+[:alpha:]]")).toThrow(invalid);
  expect(core.compilePolicyRegex("[[:x]+")).toBeDefined();
});

it("rejects unsimplified quantified groups before calling RE2JS.compile", () => {
  const compile = vi.spyOn(RE2JS, "compile");
  try {
    expect(() => core.compilePolicyRegex("(a{1}){1}")).toThrow(invalid);
    expect(compile).not.toHaveBeenCalled();
  } finally {
    compile.mockRestore();
  }
});

it("uses RE2 full matching even for an empty regex input", () => {
  expect(core.matchesPublishableId(core.compilePolicyRegex("^$"), "")).toBe(true);
});

it("validates own optional route-policy keys before compiling", () => {
  expect(() => core.compileRoutePolicy("https://example.test", "/", { hashLoginPattern: undefined } as never)).toThrow(invalid);
});

it("keeps CLI lock errors closed to the documented phase and redacted target", () => {
  const failure = { code: "EXPORT_LOCK_CONFLICT", target: "<redacted-export-target>" };
  const output = { ...incomplete, cliExportStatus: "failed", cliExportError: failure, cliReportStatus: "none" };
  expect(core.parseCliCheckOutputV1(output)).toStrictEqual(output);
  expect(() => core.parseCliCheckOutputV1({ ...output, cliReportStatus: "written" })).toThrow(invalid);
  expect(() => core.parseCliCheckOutputV1({ ...output, cliExportError: { ...failure, target: "secret" } })).toThrow(invalid);
});

it("keeps the closed ARIA role union equal to the pinned Playwright API", () => {
  expectTypeOf<core.PlaywrightAriaRole>().toEqualTypeOf<Parameters<import("playwright").Page["getByRole"]>[0]>();
});

it("keeps the multi-hop fixture eligible for runtime redirect guarding", () => {
  const origin = "http://localhost:4173";
  const contract = core.parseShareableContract(fixtureConfig("redirect-multihop-blocked", origin));
  const route = core.compileRoutePolicy(origin, contract.routePattern, contract.publicSafePolicy);
  for (const path of ["/issues", "/start", "/hop1"]) {
    expect(route(origin + path)).toBeNull();
    expect(route(origin + path + "?a=1")).toBeNull();
  }
  expect(route(origin + "/hop12")).toBe("wrong_route");
});

it("maps unreadable thrown objects to a sanitized operational error", () => {
  const { proxy, revoke } = Proxy.revocable(new Error("private"), {});
  revoke();
  expect(core.toSanitizedOutcomeError(proxy)).toMatchObject({
    verdict: "INCOMPLETE", reasonCode: "navigation_failed", sanitizedByCore: true,
  });
});

it("requires standalone results to supply their own declared data fields", () => {
  expect(() => core.parseStandaloneIpcResultV1(Object.create(passIpc))).toThrow(invalid);
  for (const key of [Symbol("extra"), "hidden"]) {
    const result = Object.defineProperty({ ...passIpc }, key, { value: true });
    expect(() => core.parseStandaloneIpcResultV1(result)).toThrow(invalid);
  }
});

it("preserves and validates dynamic record keys without changing prototypes", () => {
  const allowQueryParams = { ["__proto__"]: ["safe"] };
  const publicSafePolicy = { ...example.publicSafePolicy, allowQueryParams };
  const contract = core.parseShareableContract({ ...example, publicSafePolicy });
  expect(contract.publicSafePolicy.allowQueryParams).toStrictEqual(allowQueryParams);
  expect(() => core.parseShareableContract({
    ...example, senderPrecondition: { expectedControls: { assignee: "priya", ["__proto__"]: 42 } },
  })).toThrow(invalid);
  expect(() => core.parseStandaloneIpcResultV1({ ...passIpc, ["__proto__"]: {} })).toThrow(invalid);
});

it("rejects accessor properties before validation and browser context creation", async () => {
  const result = { ...passIpc, get actualCount() { return 2; } };
  expect(() => core.parseStandaloneIpcResultV1(result)).toThrow(invalid);
  const browser = { newContext() { throw new Error("should never run"); } } as unknown as Browser;
  await expect(core.createGuardedSenderContext(browser, {
    get viewport() { return { width: 800, height: 600 }; },
  })).rejects.toMatchObject(invalid);
});
