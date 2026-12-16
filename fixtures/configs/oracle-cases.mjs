import { readFileSync } from "node:fs";
import { sentinel, xss } from "../oracle-builds/queue.mjs";

const canonical = JSON.parse(readFileSync(new URL("../../examples/basic/sameview.config.json", import.meta.url), "utf8"));
const testId = (value) => ({ kind: "testId", value });
const control = (id, label, type, locator = id) => ({ id, label, type, locator: testId(locator), exportableSelector: true });
const statusChip = { ...control("statusChip", "Status", "chip", "status-chip"), attribute: "data-status" };
const tags = { ...control("tags", "Tags", "multi"), publishableLabel: true,
  itemLocator: testId("tag-item"), publishable: { mode: "exact", allowedValues: [["urgent", "billing"], ["urgent"]] } };

const clickFilter = (config) => {
  config.controls.push(structuredClone(statusChip));
  config.setup.actions = [{ kind: "click", targetControlId: statusChip.id }];
};
const modeB = (config) => {
  config.readiness.revisionLocator = testId("render-rev");
  config.results.row = { kind: "role", role: "listitem" };
};
const tagged = (config) => {
  config.controls.push(structuredClone(tags));
  config.senderPrecondition.expectedControls.tags = ["urgent", "billing"];
  config.publicSafePolicy.allowQueryParams.tag = ["urgent", "billing"];
};
const secondControl = (config) => config.controls.push(control("control-1", "Status", "text", "extra-control"));
const withoutIds = (config) => { delete config.results.publishableIds; };
const withoutExpectedIds = (config) => { delete config.senderPrecondition.expectedResultIds; };
const privateIds = (config) => { withoutIds(config); withoutExpectedIds(config); };
const noToken = (config) => { delete config.readiness.commitTokenLocator; };
const modeBSiblings = (config) => { tagged(config); modeB(config); };
const clickModeB = (config) => { clickFilter(config); modeB(config); };
const clickReadiness = (config) => { config.readiness.timeoutMs = 750; };
const clickReadinessB = (config) => { clickReadiness(config); modeB(config); };
const endpoint = (path) => (config) => {
  config.setup.relativeUrl = path;
  config.routePattern = `^${path}$|^${path}\\?.*$`;
  config.publicSafePolicy.allowPaths = [path];
};

/** @type {Record<string, { build: string, configure: (config: typeof canonical) => void } & Record<string, unknown>>} */
const catalog = {};
function cases(ids, build = "fixed", configure = () => {}, inputs = {}) {
  for (const id of ids.split(" ")) catalog[id] = Object.freeze({ build, configure, ...inputs });
}

cases("noop-uncommitted", "sender-uncommitted-noop", clickFilter);
cases("noop-committed-wrong", "noop-committed-wrong", clickFilter);
cases("demo-broken", "broken");
cases("demo-fixed");
cases("demo-deceptive-unfiltered", "deceptive-unfiltered");
cases("demo-deceptive-substitute", "deceptive-substitute");
cases("order-swap", "order-swap");
for (const build of ["storage-local", "storage-session", "reload-dataset-drift", "reload-page-closed"]) {
  cases(build, build, undefined, { options: { diagnoseStorageIllusion: true } });
}
cases("url-benign-page1", "url-benign-page1", (config) => { config.publicSafePolicy.allowQueryParams.page = ["1"]; });
cases("url-repeated-tags", "url-repeated-tags", tagged);
cases("url-fragment", "url-fragment", (config) => { config.publicSafePolicy.allowFragments = ["lab?status=pending"]; });
cases("isolation-http-401", "fixed", endpoint("/isolation-http-401"), {
  senderContext(origin) {
    return { serviceWorkers: "block", httpCredentials: { username: "sender", password: "sameview" },
      extraHTTPHeaders: { "x-sameview-parent": "1" },
      storageState: { cookies: [{ name: "sameview-sender", value: "1", domain: new URL(origin).hostname,
        path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] } };
  },
});
cases("auth-neg-authors", "fixed", endpoint("/authors"));
cases("auth-neg-query-return", "url-query-return", (config) => { config.publicSafePolicy.allowQueryParams.return = ["/login"]; });
cases("auth-neg-off-origin", "fixed", undefined, { runtimeUrl: "https://auth/issues" });
cases("cred-setup-blocked", "fixed", (config) => {
  const url = new URL("/issues", config.baseOrigin);
  url.username = "username";
  url.password = "password";
  config.setup.relativeUrl = url.href;
});
cases("setup-offorigin-blocked", "fixed", (config) => { config.setup.relativeUrl = "//evil.test/issues"; });
cases("sender-post-snapshot-nav-race", "fixed", undefined, {
  hook: "onBeforeRecipientReplay", navigateTo: "/settings", resetTestingHooks: true,
});
cases("redirect-multihop-blocked", "redirect-multihop-blocked", (config) => {
  config.routePattern = "^/(?:issues|start|hop1)(?:$|\\?.*$)";
  config.publicSafePolicy.allowPaths.push("/start", "/hop1");
});
cases("cred-runtime-login-blocked", "fixed", undefined, { runtimeUrl: "https://u:p@auth/login" });
for (const [id, build] of Object.entries({
  "ssr-hydration-wrong-row": "ssr-hydration-wrong-row", "ssr-hydration-to-login": "ssr-hydration-to-login",
  "barrier-delayed-correct": "delayed-correct", "barrier-delayed-wrong": "delayed-wrong",
  "barrier-never-settled": "barrier-never-settled",
})) cases(id, build);
cases("static-spa-timeout", "static-spa-timeout", (config) => { clickFilter(config); noToken(config); });
cases("pending-unset-flag-modeB", "pending-unset", clickModeB);
cases("modeA-pending-unset-flag", "pending-unset", (config) => {
  clickFilter(config);
  config.readiness.revisionLocator = testId("render-rev");
});
const initialLoad = { initialPath: "/issues?assignee=priya", options: { transitionMode: "initial-load" } };
cases("modeB-single-docId-recover", "fixed", modeB, { ...initialLoad, transition: "reload-once" });
cases("modeB-sustained-docId-tear", "fixed", modeB, { ...initialLoad, transition: "reload-each-bracket" });
cases("modeB-stable-then-sustained-tear", "stable-unsettled", modeB, { ...initialLoad, transition: "reload-after-unsettled-bracket" });
cases("modeB-unsettled-then-offorigin", "stable-unsettled", modeB, { ...initialLoad, transition: "second-origin-after-unsettled-bracket" });
cases("modeA-transient-context-recover", "fixed", undefined, { ...initialLoad, transition: "reload-during-evaluation" });
cases("deadline-late-eval-discard", "deadline-late-eval-discard", (config) => { config.readiness.timeoutMs = 250; }, {
  hooks: { modeAEvalDelayOnce: { callIndex: 2, delayMs: 400, settleBehavior: "fulfill" } },
});
cases("light-vs-shadow-modeA", "light-vs-shadow");
cases("light-vs-shadow-modeB", "light-vs-shadow", modeB);
cases("multi-sibling-scope-modeA", "multi-sibling", tagged);
cases("multi-sibling-scope-modeB", "multi-sibling", modeBSiblings);
for (const count of ["zero", "two"]) {
  cases(`readiness-${count}-modeA`, `readiness-${count}`, clickReadiness);
  cases(`readiness-${count}-modeB`, `readiness-${count}`, clickReadinessB);
}
cases("inc-invalid-contract", "fixed", (config) => { config.senderPrecondition.expectedControls = {}; });
cases("inc-sender-precondition", "noop-committed-wrong", clickFilter);
for (const id of [
  "inc-access-required", "inc-wrong-route", "inc-missing-container", "inc-missing-control-locator",
  "inc-missing-dataset-locator", "inc-missing-commit-token", "inc-ambiguous-locator", "inc-readiness-timeout",
  "inc-invalid-ids-duplicate", "inc-invalid-ids-missing-attr", "inc-unexpected-empty", "inc-dataset-drift", "inc-action-failed",
]) cases(id, id);
cases("inc-unstable-revision", "unstable-revision", modeB);
cases("inc-invalid-ids-contradictory-empty", "inc-invalid-ids-contradictory-empty", (config) => {
  config.results.allowEmpty = true;
  config.results.emptyMarkerLocator = testId("empty-marker");
});
cases("inc-nav-failed", "fixed", undefined, { unreachableOrigin: true });
cases("inc-page-closed", "fixed", undefined, { transition: "close-during-evaluation" });
cases("inc-config-load-failed", "fixed", undefined, { configText: "{\n" });
cases("contract-invalid-action-shape", "fixed", (config) => { clickFilter(config); config.setup.actions[0].value = "open"; });
cases("contract-invalid-checkbox-type", "fixed", (config) => {
  config.controls.push(control("archived", "Archived", "checkbox"));
  config.senderPrecondition.expectedControls.archived = "true";
});
cases("export-pass-fixed", "fixed", undefined, { replayBuild: "fixed" });
cases("export-pass-delayed", "delayed-correct", undefined, { replayBuild: "delayed-correct" });
cases("export-cold-mismatch-consumer", "deceptive-substitute", undefined, { replayBuild: "deceptive-substitute" });
cases("export-fail-broken", "fixed", undefined, { replayBuild: "broken" });
cases("export-fail-delayed-wrong", "delayed-correct", undefined, { replayBuild: "delayed-wrong" });
cases("export-fail-uncommitted", "fixed", undefined, { replayBuild: "sender-uncommitted-noop" });
cases("export-fail-repeated-tag", "tags-fixed", tagged, { replayBuild: "url-repeated-tags" });
cases("export-fail-off-origin", "fixed", undefined, { replayBuild: "recipient-off-origin" });
cases("export-withheld-2nd-control", "extra-control", (config) => { secondControl(config); });
cases("export-withheld-ids-precond", "fixed", withoutIds);
cases("export-withheld-hash-grammar", "fixed", (config) => { config.publicSafePolicy.hashLoginPattern = "^login$"; });
cases("export-withheld-partial-id-rule", "fixed", (config) => {
  withoutExpectedIds(config);
  config.results.publishableIds = { mode: "exact", allowedIds: ["#104"] };
});
cases("export-withheld-count-only", "fixed", privateIds);
cases("export-withheld-custom-login-pattern", "fixed", (config) => { config.publicSafePolicy.loginPathnamePattern = "^/login$"; });
cases("export-withheld-custom-benign-query", "fixed", (config) => {
  config.publicSafePolicy.benignIgnoredQueryParams = [{ name: "page", value: "1" }];
});
cases("sec-approved-ids-private-count", "deceptive-substitute", (config) => { delete config.results.publishableCount; });
function collision(config) {
  secondControl(config);
  config.controls[1].publishableLabel = true;
}
cases("sec-public-key-collision", "extra-control", (config) => { collision(config); delete config.controls[0].publishableLabel; });
cases("sec-denied-approved-label", "extra-control", (config) => {
  collision(config);
  config.controls[0].label = "<denied>";
  config.publicSafePolicy.denyPatterns = ["<denied>"];
});
cases("sec-public-label-private-value", "fixed", (config) => { delete config.controls[0].publishable; });
cases("sec-private-label-public-value", "fixed", (config) => { delete config.controls[0].publishableLabel; });
cases("sec-sentinel-errors-reports", "sentinel", (config) => {
  config.controls[0].id = sentinel;
  delete config.controls[0].publishableLabel;
  config.setup.actions[0].targetControlId = sentinel;
  config.senderPrecondition.expectedControls = { [sentinel]: "priya" };
  config.publicSafePolicy.denyPatterns = [sentinel];
});
cases("sec-context-xss-escape", "xss", (config) => {
  secondControl(config);
  config.controls[1].publishable = { mode: "exact", allowedValues: [xss] };
  config.publicSafePolicy.allowPaths = [];
});

const stale = { configPath: "missing-config.json", outputPath: "out.spec.ts", existingOutput: "// stale export\n" };
cases("cli-stale-unlink-bad-config", "fixed", undefined, { filesystem: stale });
cases("cli-stale-unlink-incomplete", "inc-missing-container", undefined, {
  filesystem: { ...stale, configPath: "inc-missing-container.json" },
});
for (const [id, build] of [["cli-withheld-preserve-pass", "fixed"], ["cli-withheld-preserve-mismatch", "broken"]]) {
  cases(id, build, privateIds, { filesystem: { ...stale, configPath: `demo-${build}-private-ids.json` } });
}
cases("cli-export-alias-config", "fixed", undefined, {
  filesystem: { configPath: "demo-fixed.json", outputPath: "demo-fixed.json" },
});
cases("cli-untrusted-ancestry-dir", "fixed", undefined, { filesystem: {
  configPath: "demo-fixed.json", outputPath: "owner-private-0700/raw-target.spec.ts", ancestorMode: 0o1777, ancestorUid: 0,
  privateMode: 0o700, ancestorIsSymlink: false,
} });
cases("cli-dangling-symlink-target", "fixed", undefined, { filesystem: { outputPath: "out.spec.ts", symlinkTarget: "missing.spec.ts" } });
cases("cli-concurrent-export-lock", "fixed", undefined, { filesystem: { ...stale, configPath: "demo-fixed.json", lockPath: "out.spec.ts.sameview.lock" } });
cases("cli-unlink-io-exit-2", "fixed", undefined, { filesystem: { ...stale, outputPath: "out-sentinel.spec.ts", unlinkError: "EACCES" } });
cases("baseline-failed-retry", "baseline-failed-retry", (config) => { noToken(config); config.readiness.timeoutMs = 750; }, { holdHydration: true });
cases("baseline-abandoned-retry", "fixed", noToken, { cleanupShareableMonitor: true });
cases("baseline-forced-cleanup-throw", "fixed", undefined, { hooks: { faultCleanupOnceInTeardown: true } });
cases("demo-recipient-clean-storage", "storage-illusion", undefined, { demoPath: "/?mode=storage-illusion&recipient=clean" });
for (const evidence of ["bad-sha", "wrong-variant", "missing-artifact"]) {
  cases(`demo-ci-${evidence}`, "fixed", undefined, { evidence });
}

export const oracleCases = Object.freeze(catalog);

export function fixtureConfig(caseId, origin = canonical.baseOrigin) {
  if (!Object.hasOwn(oracleCases, caseId)) throw new RangeError(`Unknown oracle case: ${caseId}`);
  const config = structuredClone(canonical);
  config.baseOrigin = origin;
  oracleCases[caseId].configure(config);
  return config;
}
