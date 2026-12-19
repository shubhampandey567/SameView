# Design: SameView — Shareable-URL & View-Fidelity Regression Checker

## Context

**Inherited `COLD_RUNTIME_PROFILE`:** `"playwright": "1.66.0"`, `"@playwright/test": "1.66.0"`, `"re2js": "2.11.0"`, TypeScript `ES2022` / Node `>=20`, bundled Chromium `160.0.8195.19` headless shell launched with **`chromium.launch({ headless: true, chromiumSandbox: true })`** (OS sandbox explicitly enabled — failing closed rather than falling back to `--no-sandbox`!), provisioned by `npx playwright install chromium` (`npx playwright install chromium --with-deps` on Linux CI); all external-URL / maintainer-PR / Day 14 browser jobs (matrix runs, named regressions, cold-install smoke tests, and onboarding runs) additionally execute inside isolated unprivileged containers/ephemeral CI runners with runner-level egress isolation (allowing only approved test endpoints and controlled fixture origins, injecting zero deployment credentials). All cold consumer, CLI, standalone, and oracle browser checks inherit `COLD_RUNTIME_PROFILE`.

See `proposal.md` for motivation and `specs/` for behavioral contracts. SameView is a greenfield TypeScript monorepo (`sameview` published from `packages/core` + CLI binary; `COLD_RUNTIME_PROFILE`):
- `packages/core`: Single source of truth for discriminated Zod contract validation, Mode A (`Runtime.evaluate({ uniqueContextId: isolatedUniqueContextId })` inside `worldName: "sameview_internal"`) / Mode B (`revisionLocator` + `docId` pre/post tuple equality under one runner `performance.now()` monotonic clock with synchronous post-await deadline checks) snapshot capture, isolated library-mode Chromium subprocess replay, common-subsequence comparator, CDP-guarded reload diagnostics, post-redaction discriminated `FidelityReportV1` / sanitized errors / context-safe formatters, `createGuardedSenderContext` / Playwright fixture provenance, and closed `ExportedSpecPayloadV1` exporter (`exportSpec()`). Also exports `AsyncLocalStorage`-scoped `sameview/testing` (`SameViewTestingHooks`, `withTestingHooks`, `resetTestingHooks`; omitted from standalone exports).
- `packages/cli`: Thin CLI wrapper (`sameview demo`, `sameview check <config-path>`) enforcing uncollapsed literal-segment (zero symlinks) POSIX (`uid === 0n || uid === BigInt(process.geteuid())` & blanket `(mode & 0o022n) === 0n` + Darwin extended ACL failing closed on non-`ENOENT`) & Windows native `FILE_ATTRIBUTE_REPARSE_POINT`/effective NTFS DACL checks on ancestors, config, and both `--export-spec` and `--out` report targets, `nlink === 1n` (`{ bigint: true }` on POSIX; lossless Win32 `FileIdInfo`/`GetFinalPathNameByHandleW` on Windows), platform-explicit single-handle config load (POSIX `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` leaf owner/write check; Windows pre/post handle ACL + `GetFinalPathNameByHandleW`), under-lock `bigint` `{ dev, ino, nlink === 1n }` / native File ID revalidation (`<canonTarget>.sameview.lock`), platform-explicit temp permissions (`0o600` on POSIX, native owner-only security descriptor on Windows), wrapping output in `CliCheckOutputV1`, and mapping results to exit codes `0`/`1`/`2`.
- `apps/demo`: Static Next.js showcase deployed to Vercel (5-variant seeded 7-issue demo + key-bound `/ci-evidence/manifest.json` (`CiEvidenceManifestV1`) viewer built before Day 14 with `NEXT_PUBLIC_EXPECTED_COMMIT_SHA` fixed to candidate Git SHA and `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION` fixed to pinned `fixtures/oracle-builds/VERSION`; protected candidate CI builds `npm pack` tarball + stages evidence + builds `next build`, verifies positive closed 5-variant provenance + `redirect: "error"` same-origin SHA-256 artifact byte-digest download + full closed `FidelityReportV1` schema & `verdict === expectedVerdict` FIRST, and mounts single-mutation negative manifests + withheld 404 artifact on the SAME candidate build ahead of `../sameview-oracle/`).
- **External Frozen Oracle (`../sameview-oracle/` pinned commit, fetched cleanly in CI):** Separate repository/checkout outside workspace module resolution importing zero `@sameview/*` packages and executing under `COLD_RUNTIME_PROFILE` against BOTH the **cold-installed `npm pack` consumer tarball** (including public API calls from a credentialed `createGuardedSenderContext` Playwright Test fixture worker) AND the **CI-built/locally served static `apps/demo` + staged manifests on the SAME candidate SHA**, split into `fixture-truth.spec.ts` (observable browser facts before Stage 3 coding) and `cli-oracle.spec.ts` (every atomic `caseId` in Decision 4's 105-row Oracle Manifest).

## Goals / Non-Goals

**Goals:**
- Unify `captureCommitToken()`, `cleanupShareableMonitor()`, `expectShareable()`, `sameview` CLI, and `exportSpec()` inside `packages/core` with typed `SameViewIncompleteError` / `SameViewAssertionError` sanitized failure surfaces.
- Enforce strict `PASS (0)`, `MISMATCH (1)`, and `INCOMPLETE (2)` across all 16 explicit `reasonCode` values (12 contract/browser + 4 operational), applying `public` default closed affirmative redaction identically across outputs AND thrown errors (`Expectation`/CLI Outcome Table).
- Guarantee primary `MISMATCH (1)` immutability during CDP-guarded `try/catch` reload diagnostics.
- Verify release readiness via Days 8–9 Mode A vertical slice -> green CI, pinned oracle (`npm pack` cold-install consumer under `COLD_RUNTIME_PROFILE`: `playwright@1.66.0` + `@playwright/test@1.66.0` + `re2js@2.11.0`, `chromiumSandbox: true`), functional Week 2 demo manifest viewer, and full 30-rep execution per atomic `caseId` in Decision 4's 105-row Oracle Manifest.

**Non-Goals (v1):**
- Multi-browser (`Firefox`, `WebKit`), closed/open Shadow DOM piercing, static-marker SPA auto-heuristics (fail closed as `readiness_timeout`), Back/Forward history, route/control auto-discovery, framework router adapters, live mutable dataset reconciliation, and hosted Playwright crawling inside Vercel.

## Decisions

### Decision 1: Frozen Seed, Sample JSON Contract & Discriminated Interfaces (`packages/core/src/contract.ts`)

**Frozen Demo Seed (exact IDs, raw control values vs presentation chip & Pinned 5-Variant Offline `sameview demo` Table):** Seven seeded issues `[#102, #104, #108, #111, #114, #119, #122]` under labeled public seed `"Public Demo Workspace · Seed v1"`. Sender renders raw `<select data-testid="assignee-select">` value `"priya"` paired with presentation chip `[data-testid="assignee-chip"]` (`data-chip-label="Priya"`), yielding `[#104, #108]` (count `2`); `"anyone"` (`data-chip-label="Anyone"`) keeps all 7 rows `[#102, #104, #108, #111, #114, #119, #122]`. Both `sameview demo` (post-`3.3`, with one pinned `diagnoseStorageIllusion` setting per variant) and `fixture-truth.spec.ts` assert the `[data-testid="assignee-chip"]` `data-chip-label` attribute alongside raw `<select>` value. In `apps/demo`, pasted `?mode=storage-illusion&recipient=clean` links stay isolated inside the demo simulation (zero sender-storage reads/writes; original-tab reload restores `"priya"` + `"Priya"` + `[#104, #108]`):

| Variant | Recipient Select / Chip (`data-chip-label`) | Recipient IDs (Count) | `missingIds` / `extraIds` | `orderMismatch` | `diagnoseStorageIllusion` | Primary Verdict | Reload Field (`reloadDiagnostic`) |
|---|---|---|---|---|---|---|---|
| `fixed` | `"priya"` / `"Priya"` | `[#104, #108]` (`2`) | `[]` / `[]` | `false` | `false` | `PASS` (`0`) | Omitted cleanly (`Object.hasOwn === false`) |
| `broken` | `"anyone"` / `"Anyone"` | All 7 (`7`) | `[]` / `["#102","#111","#114","#119","#122"]` | `false` | `false` | `MISMATCH` (`1`) | Omitted cleanly (`Object.hasOwn === false`) |
| `deceptive-substitute` | `"priya"` / `"Priya"` | `[#104, #119]` (`2`) | `["#108"]` / `["#119"]` | `false` | `false` | `MISMATCH` (`1`) | Omitted cleanly (`Object.hasOwn === false`) |
| `deceptive-unfiltered` | `"priya"` / `"Priya"` | All 7 (`7`) | `[]` / `["#102","#111","#114","#119","#122"]` | `false` | `false` | `MISMATCH` (`1`) | Omitted cleanly (`Object.hasOwn === false`) |
| `storage-illusion` | `"anyone"` / `"Anyone"` | All 7 (`7`) | `[]` / `["#102","#111","#114","#119","#122"]` | `false` | `true` | `MISMATCH` (`1`) | `{ reloadVerdict: "PASS", storageIllusionSuspected: true }` (no `reloadReason`) |

**Valid Canonical Reference Contract (`examples/basic/sameview.config.json`):**
```json
{
  "schemaVersion": "1.0",
  "id": "issues-assignee-filter",
  "baseOrigin": "http://127.0.0.1:4173",
  "routePattern": "^/issues$|^/issues\\?.*$",
  "publishableRoutePattern": true,
  "setup": {
    "relativeUrl": "/issues",
    "actions": [
      { "kind": "selectOption", "targetControlId": "assignee", "value": "priya" }
    ]
  },
  "readiness": {
    "locator": { "kind": "testId", "value": "queue-root" },
    "settledAttribute": { "name": "data-ready", "equals": "true" },
    "commitTokenLocator": { "kind": "testId", "value": "commit-token" },
    "exportableSelector": true,
    "timeoutMs": 5000
  },
  "controls": [
    {
      "id": "assignee",
      "label": "Assignee",
      "publishableLabel": true,
      "type": "select",
      "locator": { "kind": "testId", "value": "assignee-select" },
      "exportableSelector": true,
      "publishable": { "mode": "exact", "allowedValues": ["priya", "anyone"] }
    }
  ],
  "results": {
    "container": { "kind": "testId", "value": "issue-list" },
    "row": { "kind": "testId", "value": "issue-row" },
    "idAttribute": "data-id",
    "exportableSelector": true,
    "allowEmpty": false,
    "publishableIds": { "mode": "pattern", "regex": "^#[0-9]{1,6}$" },
    "publishableCount": true
  },
  "senderPrecondition": {
    "expectedControls": { "assignee": "priya" },
    "expectedResultIds": ["#104", "#108"],
    "expectedCount": 2
  },
  "datasetRevision": { "locator": { "kind": "testId", "value": "dataset-rev" }, "exportableSelector": true },
  "publicSafePolicy": {
    "allowPaths": ["/issues"],
    "allowQueryParams": { "assignee": ["priya"], "mode": ["fixed", "broken"] },
    "allowFragments": ["results"]
  }
}
```

```ts
export type PlaywrightAriaRole =
  | "alert" | "alertdialog" | "application" | "article" | "banner" | "blockquote" | "button" | "caption"
  | "cell" | "checkbox" | "code" | "columnheader" | "combobox" | "complementary" | "contentinfo"
  | "definition" | "deletion" | "dialog" | "directory" | "document" | "emphasis" | "feed" | "figure"
  | "form" | "generic" | "grid" | "gridcell" | "group" | "heading" | "img" | "insertion" | "link"
  | "list" | "listbox" | "listitem" | "log" | "main" | "marquee" | "math" | "meter" | "menu"
  | "menubar" | "menuitem" | "menuitemcheckbox" | "menuitemradio" | "navigation" | "none" | "note"
  | "option" | "paragraph" | "presentation" | "progressbar" | "radio" | "radiogroup" | "region"
  | "row" | "rowgroup" | "rowheader" | "scrollbar" | "search" | "searchbox" | "separator" | "slider"
  | "spinbutton" | "status" | "strong" | "subscript" | "superscript" | "switch" | "tab" | "table"
  | "tablist" | "tabpanel" | "term" | "textbox" | "time" | "timer" | "toolbar" | "tooltip" | "tree"
  | "treegrid" | "treeitem"; // Closed union matching Playwright Locator AriaRole in types.d.ts

export type SyncLocatorDescriptor =
  | { kind: "testId"; value: string } // strictly light-DOM exact `[data-testid]` (`el.getRootNode() === document && el.getAttribute("data-testid") === value`)
  | { kind: "css"; selector: string }; // standard native CSS selector pre-validated in browser (`document.querySelectorAll`, zero Playwright `:has-text`/`>>` extensions)

export type LocatorDescriptor =
  | SyncLocatorDescriptor // ONLY sync kinds may be referenced by `setup.actions[].targetControlId`!
  | { kind: "role"; role: PlaywrightAriaRole; name?: string; exact?: boolean } // Mode B only (`revisionLocator` required); invalid as setup target
  | { kind: "label"; value: string; exact?: boolean }; // Mode B only (`revisionLocator` required); invalid as setup target

export interface SetupSpec {
  relativeUrl: string;
  actions: SetupAction[];
}

export interface DatasetRevisionSpec {
  locator: SyncLocatorDescriptor;
  exportableSelector?: boolean;
}

export interface NonIdentitySettings {
  locale?: string;
  timezoneId?: string;
  viewport?: { width: number; height: number };
}

export interface ShareableContract {
  schemaVersion: "1.0";
  id: string;
  baseOrigin: string;
  routePattern: string;
  publishableRoutePattern?: boolean;
  setup: SetupSpec;
  readiness: ReadinessSpec;
  controls: ControlSpec[];
  results: ResultSpec;
  senderPrecondition: SenderPreconditionSpec;
  datasetRevision?: DatasetRevisionSpec;
  nonIdentitySettings?: NonIdentitySettings;
  publicSafePolicy: PublicSafePolicy;
}

export type SetupAction =
  | { kind: "click" | "check" | "uncheck"; targetControlId: string; value?: never }
  | { kind: "selectOption" | "fill"; targetControlId: string; value: string }
  | { kind: "selectOptions"; targetControlId: string; value: string[] };

export type ControlValue = string | boolean | string[];

export type PublishableStringRule =
  | false
  | { mode: "exact"; allowedValues: string[] };

export type PublishableBooleanRule =
  | false
  | { mode: "exact"; allowedValues: boolean[] };

export type PublishableStringArrayRule =
  | false
  | { mode: "exact"; allowedValues: string[][] };

export type PublishableValueRule =
  | PublishableStringRule
  | PublishableBooleanRule
  | PublishableStringArrayRule;

export type PublishableIdRule =
  | false
  | { mode: "exact"; allowedIds: string[] }
  | { mode: "pattern"; regex: string };

interface BaseControlSpec {
  id: string; // internal identifier; never exposed raw in public mode unless publishableLabel === true
  label: string;
  locator: LocatorDescriptor;
  /** Affirmative approval covering root `locator` AND any nested `chip.attribute` / `multi.itemLocator` / `multi.attribute` */
  exportableSelector?: boolean;
  /** Independent affirmative approval for human key/label ONLY (unapproved uses collision-free opaque `"control-N"` via assignPublicControlKeys) */
  publishableLabel?: boolean;
}

export type ControlSpec =
  | (BaseControlSpec & {
      type: "select" | "input" | "text";
      publishable?: PublishableStringRule;
      attribute?: never;
      itemLocator?: never;
    })
  | (BaseControlSpec & {
      type: "checkbox";
      publishable?: PublishableBooleanRule;
      attribute?: never;
      itemLocator?: never;
    })
  | (BaseControlSpec & {
      type: "chip";
      attribute: string;
      publishable?: PublishableStringRule;
      itemLocator?: never;
    })
  | (BaseControlSpec & {
      type: "multi";
      itemLocator: LocatorDescriptor;
      attribute?: string;
      publishable?: PublishableStringArrayRule;
    }); // items scoped strictly beneath control root
// Shared `tsconfig.base.json` sets `"target": "ES2022"`, `"lib": ["ES2022", "DOM", "DOM.Iterable"]`, `"exactOptionalPropertyTypes": true` (Node `>=20` for `Object.hasOwn`).
// Runtime parser enforces recursive `rejectExplicitUndefinedOwnKeysDeep` (`Object.hasOwn` walking ALL nested objects/arrays at every public boundary: `ShareableContract`, `ExpectShareableOptions`, `createGuardedSenderContext(..., options)` incl. nested `viewport`/`extraHTTPHeaders`/`httpCredentials`/`storageState`, `SameViewTestingHooks`, `FidelityReportV1`/`ReloadDiagnostic`/diffs, `CliCheckOutputV1`, `ExportedSpecPayloadV1`, `CiEvidenceManifestV1`, and `StandaloneIpcRequestV1`/`StandaloneIpcResultV1`) + `z.strictObject` + `.superRefine`:
// (1) Every `controls[].id` MUST be unique (`invalid_contract` on duplicate control IDs); every `SetupAction.targetControlId` MUST resolve to a control whose `locator` is `SyncLocatorDescriptor` (`css` | `testId` — asynchronous `role`/`label` setup targets fail immediately as `invalid_contract`), matching native control type (`check`/`uncheck` -> `checkbox`, `click` -> `"chip" | "text"`, `selectOption` -> `"select"`, `selectOptions` -> `"multi"`, `fill` -> `"input"`);
// (2) Setup captures the EXACT validated `ElementHandle` once (`count === 1`, `el.getRootNode() === document && isVisibleLightDom(el)`), verifies native tag/state on THAT handle, and executes directly via that same `ElementHandle` (`handle.click()`, `handle.setChecked()`, `handle.selectOption()`, `handle.fill()`, catching detach/invalid as `action_failed` — NEVER re-querying a second locator!): `click` requires enabled clickable `HTMLElement`; `check`/`uncheck` requires enabled `<input type="checkbox">`; `selectOption` requires enabled `<select>` (`!multiple`) with matching `<option value>`; `selectOptions` requires enabled `<select multiple>` with all `<option value>` items; `fill` requires enabled `!readOnly` `<textarea>` or `<input>` whose lowercased `type` is in `["", "text", "search", "email", "url", "tel", "password", "number"]` (rejecting non-finite `value` when `type === "number"`);
// (3) Every `senderPrecondition.expectedControls[id]` MUST match the referenced control's specialized value type (`boolean` / `string[]` / `string`).

export interface ReadinessSpec {
  /** Synchronous light-DOM css/testId locator resolving uniquely (`count === 1`) */
  locator: SyncLocatorDescriptor;
  /** Must stay non-equals in initial SSR HTML until client hydration, route, controls, and rows commit */
  settledAttribute: { name: string; equals: string };
  /** Optional changing nonblank sync locator (any changing DOM token or status/count element) */
  commitTokenLocator?: SyncLocatorDescriptor;
  /**
   * Required when ANY control or result locator uses `role`/`label`.
   * Producer contract: must mark pending (`pendingRevisionPrefix`, default "pending:") BEFORE the first DOM mutation
   * and publish a fresh committed non-reused token + `settledAttribute === equals` AFTER the last mutation affecting
   * controls, rows, emptyMarker, URL, element replacement, visibility, or `datasetRevision`.
   */
  revisionLocator?: SyncLocatorDescriptor;
  pendingRevisionPrefix?: string; // default "pending:"
  publishablePendingRevision?: boolean; // required if custom pendingRevisionPrefix is exported
  exportableSelector?: boolean;
  timeoutMs?: number; // default 5000
}

/** Unified runtime commit token across Mode A and Mode B */
export type EffectiveCommitToken =
  | { source: "locator"; count: number; value: string | null }
  | { source: "observer"; value: string }; // `"obs:<docId>:<seq>"`; closure state inside isolated world (`worldName: "sameview_internal"`) stamped cleanly across ALL modes

export interface ExpectShareableOptions {
  /** Required in "post-action" (default); MUST be omitted in "initial-load" */
  previousCommitToken?: string;
  transitionMode?: "post-action" | "initial-load";
  diagnoseStorageIllusion?: boolean;
  reportMode?: "public"; // v1 emits strictly affirmative public-safe redacted output and errors
}

export interface ResultSpec {
  container: LocatorDescriptor;
  /** Light-DOM visible rows scoped strictly inside `results.container` (`el.getRootNode() === document`) */
  row: LocatorDescriptor;
  /** Required explicit single extraction strategy (no silent fallback chain) */
  idAttribute: "data-id" | "data-testid" | "text";
  allowEmpty?: boolean;
  /** Required whenever allowEmpty is true; MUST resolve unique & visible strictly inside `results.container` */
  emptyMarkerLocator?: LocatorDescriptor;
  exportableSelector?: boolean;
  /** Affirmative approval required for emitting literal IDs (omitted === false; never fails open) */
  publishableIds?: PublishableIdRule;
  /** Affirmative approval required for emitting ANY row count OR count-bearing array in public reports */
  publishableCount?: boolean;
}

export interface SenderPreconditionSpec {
  /** Conjunction: all supplied fields must hold; supplying empty `expectedControls: {}` is ALWAYS invalid_contract */
  expectedControls?: Record<string, ControlValue>;
  expectedResultIds?: string[];
  expectedCount?: number; // non-negative integer; if 0 or [], results.allowEmpty must be true
}

export const DEFAULT_LOGIN_PATHNAME_PATTERN = "(?:^|/)(?:login|signin|sign-in|auth)(?:/|$)";
export const DEFAULT_BENIGN_IGNORED_QUERY_PARAMS = [{ name: "page", value: "1" }] as const;

export interface PublicSafePolicy {
  allowPaths: string[];
  allowQueryParams?: Record<string, string[]>;
  allowFragments?: string[];
  denyPatterns?: string[]; // RE2 linear-time regexes (max 256 chars, zero backreferences/lookarounds/nested quantifiers)
  publishableHashGrammar?: boolean;
  hashLoginPattern?: string;     // RE2 linear-time regex, max 256 chars
  hashRoutePattern?: string;     // RE2 linear-time regex, max 256 chars
  loginPathnamePattern?: string; // RE2 linear-time regex, max 256 chars; defaults to DEFAULT_LOGIN_PATHNAME_PATTERN
  publishableLoginPattern?: boolean;
  benignIgnoredQueryParams?: Array<{ name: string; value: string }>; // structured pairs (zero `=` parse ambiguity)
  publishableBenignQueryParams?: boolean;
  publishableExportBasenames?: string[]; // exact filenames (`^[A-Za-z0-9._-]+$`); omitted -> "<redacted-export-target>"
}

export type CliFailureCode =
  | "EXPORT_TARGET_REJECTED"
  | "EXPORT_LOCK_CONFLICT"
  | "EXPORT_WRITE_FAILED"
  | "EXPORT_UNLINK_FAILED";

export type CliReportOutcome =
  | { cliReportStatus: "none" | "written"; cliReportError?: never }
  | { cliReportStatus: "failed"; cliReportError: { code: CliFailureCode; target: string } };

export type CliExportOutcome =
  | { exportAvailable: true; cliExportStatus: "none" | "published"; cliExportError?: never }
  | { exportAvailable: false; cliExportStatus: "none" | "withheld"; cliExportError?: never }
  | { cliExportStatus: "failed"; cliExportError: { code: CliFailureCode; target: string } };

export type CliCheckOutputV1 = (
  | (Exclude<FidelityReportV1, IncompleteReportV1> & CliExportOutcome)
  | (IncompleteReportV1 & (
      | { exportAvailable: false; cliExportStatus: "none" | "withheld"; cliExportError?: never }
      | { exportAvailable: false; cliExportStatus: "failed"; cliExportError: { code: CliFailureCode; target: string } }
    ))
) & CliReportOutcome;
  // Runtime rejectExplicitUndefinedOwnKeysDeep + superRefine enforce exact Outcome Table coherence (`cliExportError`/`cliReportError` strictly optional-never when not failed; `withheld` iff `--export-spec` was requested, `!exportAvailable`, AND execution reached Stage 3/5 `--export-spec` lock acquisition and completed owned stale-export disposition and unlock cleanly, keeping `none` on Stage 1/2 pre-lock aborts and decoupling post-run Stage 6 `--out` faults which force exit `2`).

export type IncompleteReason =
  | "invalid_contract"
  | "readiness_timeout"
  | "unstable_render_revision"
  | "missing_locator"
  | "ambiguous_locator"
  | "missing_route_container"
  | "invalid_result_identifiers"
  | "unexpected_empty_results"
  | "sender_precondition_failed"
  | "access_required"
  | "wrong_route"
  | "dataset_revision_changed"
  | "navigation_failed"
  | "action_failed"
  | "page_closed"
  | "config_load_failed";

export type ExportUnavailableReason =
  | "incomplete_run"
  | "custom_callback_contract"
  | "credentialed_url"
  | "unsafe_origin"
  | "unallowlisted_url"
  | "non_publishable_export_data";
```

**Public Helper Signatures, Persistent Page-Lifetime State, Exclusive BaselineLease & `sameview/testing` (`sameview` + `sameview/testing`):**
- **Unforgeable Sender Context Provenance (`createGuardedSenderContext`, Route Taint Guards, & Exported `sameviewTest` Fixture):**
  - Export `createGuardedSenderContext(browser: Browser, options?: BrowserContextOptions): Promise<BrowserContext>` (enforcing recursive `rejectExplicitUndefinedOwnKeysDeep(options)` FIRST!) which unconditionally forces `{ ...options, serviceWorkers: "block" }` when calling `browser.newContext`, registers the created `BrowserContext` in private `WeakSet<BrowserContext>` `guardedSenderContexts`, AND wraps both `context.route`/`context.routeFromHAR` and every existing or future `page.route`/`page.routeFromHAR` (via `context.on("page", ...)` + wrapped `context.newPage()`) to taint `WeakSet`s **`routeTaintedContexts`** / **`routeTaintedPages`** and reject caller routing hooks (alongside an exported Playwright Test fixture helper vending contexts strictly through `createGuardedSenderContext` — ZERO reliance on mutable client `_options`!).
  - Whenever `captureCommitToken` or `expectShareable` receives a caller `Page`, enforce BEFORE any navigation: (1) **`guardedSenderContexts.has(page.context()) === true`** (failing closed immediately as `INCOMPLETE` `invalid_contract` on any external `BrowserContext` lacking in-process factory provenance, even when `serviceWorkers()` is empty!); (2) `page.context().serviceWorkers().length === 0` + attach CDP `ServiceWorker.enable` (`ServiceWorker.workerRegistrationUpdated`/`workerVersionUpdated` rejecting immediately as `invalid_contract` on any active/registering SW); AND (3) **`!routeTaintedContexts.has(page.context()) && !routeTaintedPages.has(page)`** (failing closed as `invalid_contract` before navigation whenever a caller Playwright `route`/`routeFromHAR` was registered!).
- **Persistent `pageLifetimeState: WeakMap<Page, PageLifetimeEntry>` vs Owner-Scoped `pageMonitorState`:**
  - `pageLifetimeState` lives for the entire `Page` GC lifetime holding `{ coreSession: CDPSession | null; fetchSession: CDPSession | null; isolatedInitInstalled: boolean; isolatedInitPromise: Promise<void> | null; mutexTail: Promise<void>; nextEpoch: number; activeDocByUniqueContext: Map<string, string>; liveContexts: Map<string, { frameId: string; isDefault: boolean; name: string }>; knownSubframeIds: Set<string>; oopifSessions: Map<string, { session: CDPSession; epoch: number }>; oopifProbeSeq: Map<string, number>; frameRegistryGen: number; docRequestMeta: Map<string, { loaderId: string; ownerId: symbol; phase: ActivePhase; startSeq: number; superseded?: boolean }>; retiredDocumentNetworkIds: Set<string>; retiredLoaderIds: Map<string, number>; postTeardownNetworkToLoaderId: Map<string, string>; idleGeneration: number; idleAttributionWaiters: Map<string, { generation: number; resolve: (loaderId: string) => void }>; pendingMainFrameLoaders: Map<string, { seq: number; url: string }>; pendingSameDocNavIds: Map<string, { seq: number; url: string }>; pendingStartupNavSeq: number | null; overlappingStartupNavRequested: boolean; startupNavClearCandidate: { reqSeq: number; clearSeq: number } | null; navEventSeq: number; preFrameTreeBuffer: PreFrameTreeNavEvent[]; cdpInitPhase: "uninitialized" | "core_attached" | "fetch_attached" | "ready"; guardLost: boolean; disposingPartialSession: boolean; activeFetchMode: "active" | "drain_abort_guarded" | "idle_passthrough" | "quarantined_abort_guarded"; activeFetchOwner: RunOwner | null; teardownSawLatePause: boolean; pageTaintedUnrecoverable: boolean }` initialized with **`nextEpoch: 1`** (strictly above isolated-world sentinel `0`) and rejecting further runs if `pageTaintedUnrecoverable === true`. Tracking strictly guarded/document requests (`docRequestMeta`, evicted on `loadingFinished`/`loadingFailed`) and retaining `retiredLoaderIds` tombstones ONLY while unresolved work refers to them (pruned on attributable terminal loader completions and reset cleanly across all ledgers on `page.close`) keeps per-`Page` memory strictly bounded with zero unbounded accumulation. On **live caller-owned `Page`s**, persistent **`coreSession`** and persistent **`fetchSession`** (NEVER detached by `teardownOwner` and **NEVER calling `Fetch.disable` during a live caller `Page`**, eliminating Chromium `160` `FetchHandler` disable/detach resume-on-detach races at `devtools_url_loader_interceptor.cc#L1234`!) stay attached for the `Page` lifetime (with intentional pre-interception disposal flagged via `disposingPartialSession = true` so expected closes do not trigger unexpected-loss quarantine, while unexpected `coreSession` or `fetchSession` closure/detach while caller `Page` is live latches `entry.guardLost = true`, sets `pageTaintedUnrecoverable = true` (`quarantined_abort_guarded`), and vetoes success/reuse): `coreSession` owns nav/frame-registry/runtime/SW listeners attached BEFORE `Page.enable`, `ServiceWorker.enable`, `Page.enable`, and once-per-`Page` `Page.addScriptToEvaluateOnNewDocument({ source, worldName: "sameview_internal", runImmediately: true })` (`initScriptCount === 1`), while already-loaded pre-registration docs attach cleanly via `Page.createIsolatedWorld({ frameId: mainFrameId, worldName: "sameview_internal", grantUniveralAccess: false })` + idempotent `ensureIsolatedWorldReady()`; remote OOPIFs attach and RETAIN persistent child `CDPSession`s in **`entry.oopifSessions`** (`Page.enable` + `Page.getFrameTree` + nested `frameAttached`/`frameDetached`) via `ensureOopifTracked(frame)` on init, `page.on("frameattached")`, AND `page.on("framenavigated")` — binding `session.once("close", ...)` to evict ONLY a matching `{ session, epoch }` entry and immediately re-probe if `frame` remains attached on remote->local->remote upgrades, AND fencing async `newCDPSession`/`Page.getFrameTree` completions against BOTH `oopifProbeSeq` AND `entry.frameRegistryGen` so removed/nested frames detach immediately without stale overwrites! `fetchSession` owns persistent `Network.enable` + `Fetch.enable` (`Document` requests only), requiring `cdpInitPhase === "ready"` before monitored caller actions begin. On **SameView-owned targets** (`runReplay`, `CLI`, standalone child targets), `teardownOwner` closes and confirms destruction of the owned target BEFORE releasing Fetch interception.
  - **`acquirePageMutex(page, deadlineMs)` With Mutually Exclusive Grant/Cancellation:** Waiters enqueue onto `entry.mutexTail` under a mutually exclusive **`ticket = { state: "pending" as "pending" | "granted" | "cancelled" }`** raced against `raceWithDeadline(waitPromise, deadlineMs)`: timeout flips `ticket.state = "cancelled"` **ONLY IF** `ticket.state === "pending"`; the queued callback flips `ticket.state = "granted"` **ONLY IF** `ticket.state === "pending"` (else immediately releasing). If `performance.now() >= deadlineMs` rejects in the awaiting caller AFTER `ticket.state === "granted"` already occurred cleanly before timeout callback, the caller branch IMMEDIATELY releases the granted ticket before throwing `SameViewIncompleteError("readiness_timeout")` without allocating an owner! Upon non-cancelled in-budget grant, create `RunOwner` (`{ id: Symbol(), epoch: entry.nextEpoch++, touchedUniqueContextIds: new Set<string>(), pendingFetchDecisions: new Set(), activeUniqueContextId: null, retired: false }`).
- **Exclusive `BaselineLease` Binding (All `post-action` Calls), Outer Retirement Guard & Gapless `liveGuard` Transfer:**
  - `BaselineLease` stored in `pageMonitorState` contains `{ leaseId, owner: RunOwner, ownerEpoch, docId, capturedToken, tokenSource: "locator" | "observer", contractDigest: string, touchedUniqueContextIds: Set<string>, liveGuard: ActiveCdpGuard, actionWindowLatches }` (`contractDigest` = SHA-256 over canonicalized `ShareableContract`, retaining `lease.owner` with its live `touchedUniqueContextIds` and `pendingFetchDecisions`).
  - **Unified `tryClearCanceledStartupNav` Helper (Used Identically by Baseline, Snapshot Promotion, AND Teardown):** Whenever `entry.pendingStartupNavSeq !== null && !entry.overlappingStartupNavRequested && entry.startupNavClearCandidate?.reqSeq === entry.pendingStartupNavSeq && entry.pendingMainFrameLoaders.size === 0`, capture `const baselineNavSeq = entry.navEventSeq;`, flush bounded renderer `rAF + setTimeout(0)` + `coreSession.send("Page.getFrameTree")` (`{ frameTree }`) + `fetchSession.send("Network.enable")` within remaining budget, and clear `entry.pendingStartupNavSeq = null; entry.startupNavClearCandidate = null;` **STRICTLY iff `entry.navEventSeq === baselineNavSeq && !entry.overlappingStartupNavRequested && entry.pendingMainFrameLoaders.size === 0 && frameTree.frame.loaderId === liveMainFrameLoaderId && !entry.teardownSawLatePause`** (any overlapping `frameRequestedNavigation` or ambiguous clear invalidates clear eligibility until a correlated terminal transition)!
  - `captureCommitToken(page, contract): Promise<string>`: Checks canonical/RE2/CSS/setup contracts and acquires mutex cleanly via `acquirePageMutex(page, deadlineMs)`. Wrap the ENTIRE mutex-held region in a release-only **`let retirementArmed = false; try { ... } finally { if (!retirementArmed) releaseMutex(); }`** BEFORE read-only pre-arming checks (reject overlapping **`BaselineLease`** -> `invalid_contract` keeping existing lease untouched; verify `guardedSenderContexts`, `!routeTaintedContexts && !routeTaintedPages`, `serviceWorkers().length === 0`, `!pageTaintedUnrecoverable`) so any pre-arming throw releases the mutex cleanly without stranding subsequent runs! Immediately upon admission: arm owner (`entry.activeFetchMode = "active"; entry.activeFetchOwner = owner; entry.idleGeneration++; entry.postTeardownNetworkToLoaderId.clear(); retirementArmed = true;`) and wrap **ALL subsequent deadline-bounded CDP initialization (`cdpInitPhase` tracking assigning `"core_attached"` upon `coreSession` acquisition and `"fetch_attached"` BEFORE sending `Fetch.enable` so any timeout/failure after `Fetch.enable` could have taken effect is treated as unproven interception rather than safe reset!), `ensureDocumentIdentity`, `ensureMonitorArmed`, and baseline waits** in ONE outer **`try { ... } catch (err) { const primaryError = toSanitizedOutcomeError(err); await retireOwnerSafely(page, owner); throw primaryError; }`** (`toSanitizedOutcomeError` preserves exact object identity ONLY for internally minted/marked `sanitizedByCore` errors, rebuilding external/caller/hook `Error` instances from closed reason codes & redacted fields with raw message/`cause`/`stack` stripped!). Inside `try`: initialize persistent `coreSession` / `fetchSession` within deadline if needed (disposing late grants; recording `cdpInitPhase = "ready"` only after interception is confirmed; `ServiceWorker.enable`, `Page.enable`, once-per-`Page` `Page.addScriptToEvaluateOnNewDocument({ source: isolatedWorldScript, worldName: "sameview_internal", runImmediately: true })`, `Page.getFrameTree` + `page.frames()` `ensureOopifTracked(frame)`, `Page.createIsolatedWorld` + `Runtime.enable` + idempotent `ensureIsolatedWorldReady()`, `isolatedUniqueContextId`), record `owner.touchedUniqueContextIds.add(isolatedUniqueContextId)` BEFORE `ensureDocumentIdentity(isolatedUniqueContextId, priorDocId, owner.epoch)`, arm `ensureMonitorArmed` **ONLY when `commitTokenLocator` is omitted**, run `tryClearCanceledStartupNav`, and validate baseline inside budget (`readinessCount === 1` -> else `missing_locator`/`ambiguous_locator`; **`settledAttribute === equals`** -> else `readiness_timeout`; nonblank trimmed `commitTokenLocator` when declared -> else `missing_locator`/`ambiguous_locator`; zero unresolved main-frame navigations (`entry.pendingMainFrameLoaders.size === 0 && entry.pendingSameDocNavIds.size === 0 && entry.pendingStartupNavSeq === null`), drained `pendingFetchDecisions`, zero `blockedHopReason`/`fetchErrorReason`/`loginLatchTriggered`/`pageClosed`). On success: stores exclusive `BaselineLease` retaining `owner`, releases the mutex cleanly keeping CDP listeners & observer armed, and returns `capturedToken`.
  - **`cleanupShareableMonitor(page): Promise<void>` & Internal `retireOwnerSafely(page, owner)`:** Public `cleanupShareableMonitor` acquires `pageLifetimeState` mutex to consume any active `BaselineLease`, adopt `lease.owner` into `teardownOwner(page, ownerToRetire)`, and clear owner/lease state in `pageMonitorState` (`owner.retired = true; liveGuard.active = false; runToken++;` pre-disconnect + awaiting `owner.pendingFetchDecisions` drain + setting explicit retirement floor **`const retireFloor = owner.epoch + 1`** and iterating **EVERY still-live context ID in `owner.touchedUniqueContextIds` (`entry.liveContexts.has(ctxId)`)** executing synchronous isolated-world IIFE fenced by exact `ctxId` and `retireFloor` **independent of `liveMainFrameLoaderId`** bumping `state.ownerEpoch = Math.max(state.ownerEpoch, retireFloor)` returning `{ docId: state.docId, ownerEpoch: state.ownerEpoch }` under `teardownTimeoutMs: 1000`, updating `activeDocByUniqueContext` & `nextEpoch = Math.max(nextEpoch, res.ownerEpoch + 1)` while tracking `retirementSucceeded: boolean`, with `faultRetirementOnceInTeardown` simulating retirement failure here -> `retirementSucceeded = false`). For Fetch teardown cleanup: **SameView-owned targets** close and confirm destruction BEFORE releasing Fetch interception; **live caller `Page`s** first check **`if (entry.guardLost)` -> immediately lock `"quarantined_abort_guarded"` + `pageTaintedUnrecoverable = true` returning `{ ok: false, reasonCode: "invalid_contract" }` ahead of any reset check**; next branch on **`entry.cdpInitPhase !== "ready"`**: if initialization failed **before Fetch interception was installed** (`cdpInitPhase === "uninitialized"` or `"core_attached"`), skip CDP IPC flushes cleanly, flag `entry.disposingPartialSession = true`, dispose partial sessions/listeners, reset `cdpInitPhase = "uninitialized"`, clear `disposingPartialSession = false`, and unlock cleanly for retry WITHOUT quarantining (`{ ok: true, cleanupWarning? }` if cleanup faulted); ONLY when `cdpInitPhase === "ready"` (or `"fetch_attached"` where interception may have been installed), switch `entry.activeFetchMode = "drain_abort_guarded"; entry.idleGeneration++;` (synchronously settling & clearing any prior generation's `idleAttributionWaiters` cleanly), execute bounded `coreSession.send("Page.getFrameTree")` + `fetchSession.send("Network.enable")` IPC pipe flush, run **`tryClearCanceledStartupNav`**, drain microtasks, verify **`!entry.pageTaintedUnrecoverable && retirementSucceeded && owner.pendingFetchDecisions.size === 0 && entry.pendingMainFrameLoaders.size === 0 && entry.pendingSameDocNavIds.size === 0 && entry.pendingStartupNavSeq === null && !entry.teardownSawLatePause && blockedHopReason === null && fetchErrorReason === null && allPausedCancelsConfirmed`**, snapshot strictly unresolved/in-flight `docRequestMeta` request IDs and active `pendingMainFrameLoaders` into bounded **`entry.retiredDocumentNetworkIds`** and **`entry.retiredLoaderIds`** (evicted as `Network.loadingFinished`/`loadingFailed` and loader completions occur; NOT pinning already-finished `liveMainFrameLoaderId` forever!), and ONLY THEN transition **`entry.activeFetchMode = "idle_passthrough"; entry.idleGeneration++;` WITHOUT calling `Fetch.disable` or detaching `fetchSession`**! Separately represent **recoverable `faultCleanupOnceInTeardown`** cleanly *after* proven epoch retirement & `"idle_passthrough"` transition as **`{ ok: true, cleanupWarning: ... }`** (non-fatal to page reuse on `baseline-forced-cleanup-throw`, throwing ONLY sanitized outcome on the faulted call while leaving `pageTaintedUnrecoverable = false`), whereas unproven retirement, guard loss, `faultRetirementOnceInTeardown`, or `"fetch_attached"` partial failure locks **`entry.activeFetchMode = "quarantined_abort_guarded"`** + **`entry.pageTaintedUnrecoverable = true`** returning `{ ok: false, reasonCode: "page_closed" | "invalid_contract" }`! **`retireOwnerSafely(page, owner)`** catches internal teardown exceptions, ALWAYS releases the `pageLifetimeState` mutex, and never throws over caller primary errors!
  - **`expectShareable(page, contract, opts): Promise<PassReportV1>`:** Validates `rejectExplicitUndefinedOwnKeysDeep(contract, opts)` + `normalizedPrev`, then acquires mutex via `acquirePageMutex(page, deadlineMs)`. Wrap in release-only **`let retirementArmed = false; try { ... } finally { if (!retirementArmed) releaseMutex(); }`** BEFORE synchronous read-only pre-arming checks: in `initial-load`, check FIRST if a `BaselineLease` is still active on `page` -> throw sanitized **`SameViewIncompleteError("invalid_contract")` directly WITHOUT altering `activeFetchOwner`, `activeFetchMode`, or stranding the mutex**; in `post-action`, **UNCONDITIONALLY REQUIRE an active `BaselineLease`** matching `lease.tokenSource`, `lease.contractDigest`, and `normalizedPrev` (rejecting as `invalid_contract`); verify `guardedSenderContexts`, `!routeTaintedContexts && !routeTaintedPages`, `serviceWorkers().length === 0`, and `!pageTaintedUnrecoverable`.
    - For admitted call (BOTH `initial-load` and valid-lease `post-action`): in `post-action`, consume `BaselineLease` transferring `lease.owner` (its `touchedUniqueContextIds`, `pendingFetchDecisions`, `liveGuard`, `actionWindowLatches`) atomically; set `entry.activeFetchMode = "active"; entry.activeFetchOwner = owner; entry.idleGeneration++; settleAndClearIdleWaiters(entry); entry.postTeardownNetworkToLoaderId.clear(); retirementArmed = true;` (and similarly settle & clear `idleAttributionWaiters` on `captureCommitToken` admission and on every `activeFetchMode` transition!); then wrap **ALL deadline-bounded CDP initialization (`cdpInitPhase` on `initial-load`), `ensureDocumentIdentity`, `ensureMonitorArmed`, snapshot capture, and replay inside ONE outer `try { report = await runAdmittedCheck(...); } catch (err) { primaryError = toSanitizedOutcomeError(err); } finally { retire = await retireOwnerSafely(page, owner); }`** (`toSanitizedOutcomeError` preserves exact object identity ONLY for internally minted `sanitizedByCore` errors, rebuilding external/hook errors without raw message/`cause`/`stack`!). After `finally`: `if (primaryError) throw primaryError; if (!retire.ok) throw toSanitizedIncompleteError({ reasonCode: retire.reasonCode }); if (retire.cleanupWarning) throw retire.cleanupWarning; return report!;` — NEVER calling `process.exit()`!
- **Synchronized `AsyncLocalStorage`-Scoped Test Harness (`sameview/testing`, omitted from standalone exports):**
  ```ts
  export interface SameViewTestingHooks {
    onBeforeRecipientReplay?: (ctx: { acceptedDocId: string; settledUrl: string }) => Promise<void>;
    modeAEvalDelayOnce?: { callIndex: number; delayMs: number; settleBehavior: "fulfill" | "reject" };
    faultCleanupOnceInTeardown?: boolean;     // recoverable teardown cleanup fault after clean epoch retirement & passthrough (retry passes)
    faultRetirementOnceInTeardown?: boolean;  // fails live-context retirement -> quarantined page + !retire.ok
  }
  // Scoped strictly to the enclosing async invocation via Node AsyncLocalStorage (`{ scopeDepth: 1, hooks, counters }`).
  // resetTestingHooks() clears strictly `{ hooks: null, counters }` INSIDE the active scope while preserving `inScope: true` until the outer `withTestingHooks` exits `finally`:
  // calling `withTestingHooks` nested inside an active `withTestingHooks` callback ALWAYS throws Error synchronously even after `resetTestingHooks()`!
  export function withTestingHooks<T>(hooks: SameViewTestingHooks, fn: () => Promise<T>): Promise<T>;
  export function resetTestingHooks(): void; // clears active hooks/counters without unlocking outer nesting guard
  ```

---

### Decision 2: Unified Pattern Grammar, CDP Pre-Hop Guard & Coherent Snapshot Loop

1. **Contract, Pinned `re2js@2.11.0`, Pre-Compilation AST Checker & Over-Limit Precedence (`invalid_contract`):**
   - Pin ONE linear-time regex runtime cleanly across Core, CLI, AND standalone `.spec.ts`: **`"re2js": "2.11.0"`** paired with a single-pass unsimplified recursive-descent pattern AST inspector (`packages/core/src/regexPolicy.ts`, mirrored identically in standalone exports) checking raw pattern source BEFORE compilation: max `256` chars, zero backreferences, zero lookarounds, zero **nested quantifiers** (`(?:...)?` wrapping `.*` etc.) -> invalid patterns fail pre-execution as `invalid_contract (2)`.
   - **Fail-Closed Runtime Input Bound (`maxInputChars = 4096` evaluated BEFORE login/hash/route latches!):**
     - **Fragment-Aware Inputs at Every Phase (`<= 4096`):** Enforce `url.length <= 4096` on raw/resolved `setup.relativeUrl`/`approvedSetupUrl`/`replayUrl` pre-check, **guarded (`main-frame` or unresolved/unregistered-frame) CDP `Fetch.requestPaused` `Document` requests** (`const fullReqUrl = request.url + (request.urlFragment ?? "");`), CDP `Page.frameNavigated` (`event.frame.url + (event.frame.urlFragment ?? "")`), CDP `Page.navigatedWithinDocument` (`event.url`), and browser `window.location.href` **FIRST** BEFORE `loginPathnamePattern`/`hashLoginPattern`/`routePattern`! (Known registered subframes in `knownSubframeIds` continue cleanly on `Fetch.requestPaused` even over `4096`.) An over-limit setup target fails pre-navigation as `invalid_contract (2)`; an over-limit runtime URL fails immediately as **`wrong_route (2)`** WITHOUT triggering `loginLatchTriggered`!
     - **`publishableIds.regex`:** **`RE2JS.compile(regex).matches(rowId)`** (full-string match; any non-empty `rowId > 4096` chars returns `false` cleanly).
     - **`denyPatterns`:** **`RE2JS.compile(pattern).matcher(candidate).find()`** (substring search; any source-derived or runtime string `> 4096` chars returns **`denied = true`** fail-closed).
   - **Pinned Library-Mode Subprocess, Chromium OS Sandbox & HTTP 401 Behavior:**
     - Pin `COLD_RUNTIME_PROFILE` (**bundled Chromium `160.0.8195.19` headless shell launched with `chromium.launch({ headless: true, chromiumSandbox: true })`** under `playwright@1.66.0` / `@playwright/test@1.66.0` / `re2js@2.11.0`, `npx playwright install chromium` + `--with-deps` on Linux CI; external-URL / maintainer-PR / Day 14 browser jobs (matrix runs, named regressions, cold-install smoke tests, and onboarding runs) also use isolated ephemeral containers/CI runners with OS sandbox AND runner-level egress isolation allowing only approved test endpoints and controlled fixture origins, injecting zero deployment credentials into browser jobs, failing closed if sandbox cannot engage).
     - Because `@playwright/test` worker `use` options inherit into in-process `newContext()` calls, SameView's anonymous recipient replay AND standalone exported `.spec.ts` runner controller execute inside a **dedicated Node library-mode `playwright` subprocess** (`import { chromium } from "playwright"` outside Playwright Test fixtures), omitting `httpCredentials` & `clientCertificates` completely while calling `createGuardedSenderContext`-equivalent `{ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: {}, serviceWorkers: "block", ...explicitNonIdentitySettings }`.
     - Guarded sender contexts (CLI, standalone `.spec.ts`, AND caller Playwright Test workers including `isolation-http-401`) MUST pass our unforgeable check: **`guardedSenderContexts.has(page.context())`** (created strictly via exported `createGuardedSenderContext` or SameView's Playwright Test fixture forcing `serviceWorkers: "block"`), **`!routeTaintedContexts.has(page.context()) && !routeTaintedPages.has(page)`**, PLUS `context.serviceWorkers().length === 0` + CDP `ServiceWorker.enable` listener — failing closed BEFORE navigation as `invalid_contract` otherwise!
     - On pinned headless shell (`headless: true, chromiumSandbox: true`) against a settled HTTP `401 WWW-Authenticate: Basic` HTML response (`settledAttribute === "true"`) lacking `results.container`, recipient records **0 retries / 0 auth headers** -> `missing_route_container` (`SameViewIncompleteError`); if alternate Chromium launch flags abort `401` at transport level (`net::ERR_HTTP_RESPONSE_CODE_FAILURE`), map cleanly to `navigation_failed (2)`.
   - **Strict Pre-Check, Ordered CDP Init, `Fetch.requestPaused`, & Unambiguous Boundary Precedence:**
     - Validate initial `setup.relativeUrl`, `approvedSetupUrl`, and `replayUrl` (`<= 4096`) cleanly via `URL` BEFORE issuing `page.goto(...)` (zero requests for non-HTTP(S), `javascript:`, credentials, or off-origin!).
     - Exact ordered CDP attach BEFORE setup, baseline/sender actions, replay, reload, or standalone navigation:
       1. **Page-lifetime `coreSession`** (created once on `Page`, NEVER closed on live caller `Page`s by `teardownOwner`): register `Page.frameAttached`, `Page.frameDetached`, `Page.frameStartedNavigating`, `Page.frameNavigated`, `Page.navigatedWithinDocument`, `Page.frameStartedLoading`, `Page.frameStoppedLoading`, `Page.frameRequestedNavigation`, `Page.frameClearedScheduledNavigation`, `Runtime.executionContextCreated`, `Runtime.executionContextDestroyed`, `Runtime.executionContextsCleared`, and `ServiceWorker.workerRegistrationUpdated`/`workerVersionUpdated` listeners PLUS Playwright `page.on("frameattached", frame => ensureOopifTracked(frame))` AND `page.on("framenavigated", frame => ensureOopifTracked(frame))` **BEFORE** calling `Page.enable`, buffering pre-`mainFrameId` startup/frame-attach events in `entry.preFrameTreeBuffer` and maintaining live frame registry (`entry.knownSubframeIds` + retained `entry.oopifSessions`) and main-frame transitions on `entry.pendingMainFrameLoaders` / `entry.pendingSameDocNavIds` / `entry.pendingStartupNavSeq` / `entry.startupNavClearCandidate` + `entry.liveContexts`:
          - *Startup / Frame Registry / Same-Doc vs Cross-Doc Start:* Before `mainFrameId` is known, enqueue into `preFrameTreeBuffer` (replayed immediately once `Page.getFrameTree` seeds `mainFrameId` and child `knownSubframeIds`). `Page.frameAttached` increments `entry.frameRegistryGen++` and adds child `frameId` to `knownSubframeIds`; **`Page.frameDetached` increments `entry.frameRegistryGen++`, deletes `frameId` from `knownSubframeIds`, invalidates `oopifProbeSeq`, and detaches/deletes any child session in `entry.oopifSessions` ONLY when `params.reason === "remove"`** (retaining logical child OOPIF identity across `reason === "swap"`, while `session.once("close", ...)` evicts ONLY matching `{ session, epoch }` entries whenever Playwright disposes a remote target on remote->local transitions AND immediately triggers a retry probe if `frame` remains attached on remote->local->remote upgrades!); for any non-main frame lacking a live `entry.oopifSessions` entry (on init, `frameattached`, AND `framenavigated`), `ensureOopifTracked(frame)` stamps `const seq = (oopifProbeSeq.get(frameId) ?? 0) + 1; const regGen = entry.frameRegistryGen;`, invokes public `page.context().newCDPSession(frame)` inside `raceWithDeadline(..., deadlineMs)` (catching same-process errors cleanly and disposing late completions), checks live `frame` attachment + `oopifProbeSeq === seq` + `entry.frameRegistryGen === regGen` across ALL async awaits (detaching and discarding on `remove`, supersession, or registry mutation!), retains `{ session, epoch }` inside `entry.oopifSessions`, registers nested `Page.frameAttached`/`Page.frameDetached`, and runs `Page.enable` + `Page.getFrameTree`! **`Page.frameRequestedNavigation` records `if (entry.pendingStartupNavSeq !== null) entry.overlappingStartupNavRequested = true;` when a prior startup request is still active, and sets `const reqSeq = ++navEventSeq; entry.pendingStartupNavSeq = reqSeq; entry.startupNavClearCandidate = null;` ONLY when `params.frameId === mainFrameId && params.disposition === "currentTab"`**; `Page.frameClearedScheduledNavigation` (`params.frameId === mainFrameId`) records `if (entry.pendingStartupNavSeq !== null && !entry.overlappingStartupNavRequested) entry.startupNavClearCandidate = { reqSeq: entry.pendingStartupNavSeq, clearSeq: ++navEventSeq }` **WITHOUT** clearing `pendingStartupNavSeq` blindly (handled solely by monotonic supersession OR `tryClearCanceledStartupNav`!); **`Page.frameStartedNavigating(frameId === mainFrameId)`** branches cleanly by `params.navigationType`: **same-document (`"sameDocument"` / `"historySameDocument"`)** records into **`entry.pendingSameDocNavIds`** (unless `Network.requestWillBeSent(Document)` for `loaderId` already arrived, in which case it promotes directly into `pendingMainFrameLoaders`!), whereas **cross-document** reuses any existing sequence if `entry.pendingMainFrameLoaders` already holds `loaderId` from Network-first arrival (`const startSeq = entry.pendingMainFrameLoaders.get(loaderId)?.seq ?? ++navEventSeq;`), inserts `{ seq: startSeq, url: params.url }` into `entry.pendingMainFrameLoaders`, and calls **`resetStartupNavIfSuperseded(entry, startSeq)`** (`if (entry.pendingStartupNavSeq !== null && seq > entry.pendingStartupNavSeq) { entry.pendingStartupNavSeq = null; entry.overlappingStartupNavRequested = false; entry.startupNavClearCandidate = null; }`).
          - *Supersession & Same-Doc / Network-First Promotion:* Reconcile `Page` and `Network` evidence in EITHER order: if `Network.requestWillBeSent(frameId === mainFrameId && type === "Document")` arrives first before `Page.frameStartedNavigating`, record unresolved `{ seq: startSeq, loaderId }` (`startSeq = ++navEventSeq`) in `pendingMainFrameLoaders` AND call **`resetStartupNavIfSuperseded(entry, startSeq)`**; if `Network.requestWillBeSent(type === "Document")` arrives later for a `loaderId` in `pendingSameDocNavIds`, immediately promote `pendingEntry = { seq, url }` into `pendingMainFrameLoaders` AND call **`resetStartupNavIfSuperseded(entry, pendingEntry.seq)`**.
          - *Commit / Document Abort / Same-Doc / Correlated Stop:* `Page.frameNavigated(frameId === mainFrameId)` updates `liveMainFrameUrl` (`url + (urlFragment ?? "")`) and `liveMainFrameLoaderId`, looks up `committedEntry = pendingMainFrameLoaders.get(committedLoaderId) ?? pendingSameDocNavIds.get(committedLoaderId)`, deletes committed + superseded entries with `seq <= (committedEntry?.seq ?? 0)` across both maps (marking any remaining open `docRequestMeta` entries with **`meta.loaderId !== committedLoaderId && meta.startSeq < (committedEntry?.seq ?? 0)`** as `meta.superseded = true` so late post-commit `Network.loadingFailed` events still see proven supersession without suppressing the current loader's own cancellation, and pruning finished `retiredLoaderIds`), and calls **`if (committedEntry !== undefined) resetStartupNavIfSuperseded(entry, committedEntry.seq);`** (NEVER cleared by `navigatedWithinDocument` or `frameStoppedLoading`!); on `fetchSession`, **`Network.requestWillBeSent`** ignores subresources completely (`params.frameId === mainFrameId && params.type === "Document"` ONLY!) and: (a) in `"active"`, populates `docRequestMeta.set(params.requestId, { loaderId: params.loaderId, ownerId: activeOwner.id, phase: activePhase, startSeq: matchedSeq ?? ++navEventSeq })` (calling `resetStartupNavIfSuperseded` identically on `pendingSameDocNavIds` promotion or Network-first creation!), AND resolves any waiting current-generation `idleAttributionWaiters` entry for `params.requestId`; (b) in `"idle_passthrough"` (when `!retiredLoaderIds.has(params.loaderId)`), populates `postTeardownNetworkToLoaderId.set(params.requestId, params.loaderId)` and resolves any matching current-generation `idleAttributionWaiters` entry for `params.requestId`! **`Network.loadingFinished`** deletes `params.requestId` from `docRequestMeta`, `postTeardownNetworkToLoaderId`, and `retiredDocumentNetworkIds`, and prunes finished `retiredLoaderIds`; **`Network.loadingFailed`** reads `const meta = docRequestMeta.get(params.requestId)` and deletes `params.requestId` from `docRequestMeta`, `postTeardownNetworkToLoaderId`, and `retiredDocumentNetworkIds`, reads `const pendingEntry = meta ? pendingMainFrameLoaders.get(meta.loaderId) : undefined`, deletes `meta.loaderId` from `pendingMainFrameLoaders` and prunes `retiredLoaderIds`, checks `const wasSuperseded = Boolean(meta?.superseded || (pendingEntry && [...pendingMainFrameLoaders.values()].some(e => e.seq > pendingEntry.seq)) || (meta?.loaderId !== undefined && liveMainFrameLoaderId !== meta.loaderId && committedAfter(meta.startSeq)))`, and when `entry.activeFetchMode === "active" && meta && entry.activeFetchOwner?.id === meta.ownerId && blockedHopReason === null`: suppresses transport latch **STRICTLY iff `params.canceled === true && wasSuperseded`**, classifies uncommitted current cancellation (`params.canceled === true && !wasSuperseded`) explicitly as `fetchErrorReason ??= "navigation_failed"` (or `wrong_route` on uncommitted navigation/Playwright nav cancel), and latches `fetchErrorReason ??= "navigation_failed"` on all non-canceled failures (mirroring the same attribution when the Playwright setup navigation promise rejects!); `Page.navigatedWithinDocument(mainFrameId)` clears matching/prior `pendingSameDocNavIds` and updates `liveMainFrameUrl`; `Page.frameStoppedLoading(mainFrameId)` clears ONLY entries positively correlated to that completed terminal stop, leaving EVERY unmatched/uncorrelated entry in `pendingMainFrameLoaders` and `pendingSameDocNavIds` pending! `Runtime.executionContextCreated`/`Destroyed`/`Cleared` maintain `entry.liveContexts`, binding **`isolatedUniqueContextId` STRICTLY when `name === "sameview_internal" && auxData?.isDefault === false && auxData?.frameId === mainFrameId`**!
       2. Send on `coreSession` within run `deadlineMs` (setting `entry.cdpInitPhase = "core_attached"` immediately upon acquiring `coreSession`!): `ServiceWorker.enable`, `Page.enable`, once-per-`Page` **`Page.addScriptToEvaluateOnNewDocument({ source: isolatedWorldScript, worldName: "sameview_internal", runImmediately: true })`** (`initScriptCount === 1`), `Page.getFrameTree` -> seed `mainFrameId`, same-process `knownSubframeIds`, replay `preFrameTreeBuffer`, await initial `page.frames().filter(f => f !== page.mainFrame())` `ensureOopifTracked(frame)` retaining persistent `entry.oopifSessions` and seeding nested `knownSubframeIds`, and seed fragment-full `liveMainFrameUrl` + `liveMainFrameLoaderId` (failing closed if missing), `Page.createIsolatedWorld({ frameId: mainFrameId, worldName: "sameview_internal", grantUniveralAccess: false })` on already-loaded frames, `Runtime.enable` (seeding **`isolatedUniqueContextId: string`** strictly for `name === "sameview_internal" && auxData?.isDefault === false && auxData?.frameId === mainFrameId`!), and idempotent **`Runtime.evaluate({ uniqueContextId: isolatedUniqueContextId, expression: "ensureIsolatedWorldReady()" })`** confirming helper closure readiness on preloaded pages;
       3. **Persistent page-lifetime `fetchSession`** (created once on `Page` within `deadlineMs` alongside `coreSession`; kept enabled across caller reuse without `Fetch.disable` or detach!): attach `Network.requestWillBeSent` (Strictly `frameId === mainFrameId && type === "Document"` -> `docRequestMeta`, `postTeardownNetworkToLoaderId`/`idleAttributionWaiters`, + unified capped `appendReloadNetworkBuffer(event)` `<= 64` for both `Network.requestWillBeSent` and correlated main-frame `Document` `Network.loadingFailed`, failing closed on the 65th eligible event!), `Network.loadingFinished`, `Network.loadingFailed`, and `Fetch.requestPaused` listeners dispatching via `entry.activeFetchMode` / `entry.activeFetchOwner`, then `await raceWithDeadline(fetchSession.send("Network.enable"), deadlineMs)`; set **`entry.cdpInitPhase = "fetch_attached"` BEFORE invoking `Fetch.enable`**, then **`await raceWithDeadline(fetchSession.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }] }), deadlineMs)`** (`Document` requests ONLY — zero pausing of subresource images/XHR!), setting `entry.cdpInitPhase = "ready"` ONLY after Fetch interception confirmation!
     - Track EVERY `Fetch.requestPaused` `Document` invocation in `owner.pendingFetchDecisions` when `activeFetchMode === "active"` (or mark `entry.teardownSawLatePause = true` on guarded requests during `drain_abort_guarded`, cleared in `finally`; freezing **`const requestPhase = activePhase`**, **`const pauseGen = entry.idleGeneration`**, **`const hasValidIds = Boolean(params.frameId && mainFrameId)`**, **`const isKnownSubframe = Boolean(hasValidIds && params.frameId !== mainFrameId && entry.knownSubframeIds.has(params.frameId))`**, and **`const isGuardedDoc = !isKnownSubframe`** synchronously at handler entry BEFORE any `await`!):
       - ALWAYS pass `{ requestId: params.requestId }`.
       - Inside `try`:
         - First check retired-request/loader guards: whenever `Boolean(params.networkId && entry.retiredDocumentNetworkIds.has(params.networkId))`, lock quarantine synchronously and call `BlockedByClient`; when `entry.retiredLoaderIds.size > 0` during `"active"`, resolve `loaderId` (`docRequestMeta.get(params.networkId)?.loaderId` or bounded `idleAttributionWaiters` wait scoped to `pauseGen` within `idleAttributionTimeoutMs: 250`) BEFORE continuing — iff `loaderId` resolves cleanly, `entry.idleGeneration === pauseGen`, `entry.activeFetchMode === "active"`, and `!entry.retiredLoaderIds.has(loaderId)` may continuation proceed (else lock quarantine synchronously & call `BlockedByClient`)!
         - If `entry.activeFetchMode === "idle_passthrough"`: allow verified `isKnownSubframe` cleanly; for `isGuardedDoc`:
           1. If `!params.networkId || entry.retiredDocumentNetworkIds.has(params.networkId)`: **SYNCHRONOUSLY BEFORE awaiting**, lock **`entry.activeFetchMode = "quarantined_abort_guarded"; entry.pageTaintedUnrecoverable = true; entry.postTeardownNetworkToLoaderId.clear();`**, cancel any generation waiters cleanly, then attempt `await fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })`;
           2. Otherwise resolve post-teardown `loaderId` (`postTeardownNetworkToLoaderId.get(params.networkId)` or await one generation-bound wait on `idleAttributionWaiters` `{ generation: pauseGen, resolve }` + `fetchSession.send("Network.enable")` up to `idleAttributionTimeoutMs: 250`, removing the waiter on settlement, timeout, owner transition, and page close!): iff `loaderId` resolves cleanly AND `entry.idleGeneration === pauseGen` AND `!entry.retiredLoaderIds.has(loaderId)` AND `entry.activeFetchMode === "idle_passthrough"`, call `await fetchSession.send("Fetch.continueRequest", { requestId: params.requestId })`; otherwise **SYNCHRONOUSLY BEFORE awaiting**, set **`entry.activeFetchMode = "quarantined_abort_guarded"; entry.pageTaintedUnrecoverable = true; entry.postTeardownNetworkToLoaderId.clear();`** (ONLY if `entry.idleGeneration === pauseGen` — stale generation waiters never quarantine a newly admitted run!), revoke attribution, and call `await fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })`!
         - Else if `entry.activeFetchMode === "quarantined_abort_guarded"` OR `entry.activeFetchMode === "drain_abort_guarded"`: if `entry.activeFetchMode === "drain_abort_guarded" && isGuardedDoc` mark `entry.teardownSawLatePause = true`; fail `isGuardedDoc` via `await fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })`, and allow verified `isKnownSubframe` via `Fetch.continueRequest`.
         - Else if `!hasValidIds || (!isKnownSubframe && params.frameId !== mainFrameId)` (missing/unresolved/unregistered `frameId` or missing `mainFrameId`, guarding explicit `!params.frameId || !mainFrameId` before any equality check!): latch `blockedHopReason ??= (requestPhase === "setup" ? "invalid_contract" : "wrong_route")`, then call `await fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })`.
         - Else if `params.frameId === mainFrameId`: construct `fullReqUrl = params.request.url + (params.request.urlFragment ?? "")`; verify `http:`/`https:`, empty `username`/`password`, `url.origin === canonicalBaseOrigin`, and `fullReqUrl.length <= 4096`. On violation, synchronously latch `blockedHopReason ??= (requestPhase === "setup" ? "invalid_contract" : "wrong_route")` **BEFORE** calling `await fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })` (zero rejected requests hit any disallowed host!); **for valid main-frame `Document` hops (`/hop1`, etc.), call `await fetchSession.send("Fetch.continueRequest", { requestId: params.requestId })`**!
         - Else (`isKnownSubframe === true`, registered child frame in `knownSubframeIds`): unconditionally call `await fetchSession.send("Fetch.continueRequest", { requestId: params.requestId })` EVEN when the subframe URL exceeds `4096` characters or targets an external origin (top-level replay URL remains unaffected; note the CDP guard enforces main-frame navigation control, while runner-level egress isolation governs network reachability in untrusted jobs!).
       - In `catch` (UNCONDITIONAL on ANY validation or CDP send rejection when `isGuardedDoc === true`, even *after* URL validation succeeded; benign canceled `isKnownSubframe` `continueRequest` drops do NOT falsely abort main frame!): if `entry.activeFetchMode === "idle_passthrough"`, SYNCHRONOUSLY set **`entry.activeFetchMode = "quarantined_abort_guarded"; entry.pageTaintedUnrecoverable = true; entry.postTeardownNetworkToLoaderId.clear();`** (NEVER clearing quarantine or taint!); else latch `fetchErrorReason ??= (blockedHopReason ?? "navigation_failed")`; **await `fetchSession.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" })` tracking cancellation confirmation (`cancelConfirmed`)**! At `teardownOwner`, **SameView-owned targets close and confirm destruction BEFORE releasing Fetch interception**, and live caller `Page`s NEVER call `Fetch.disable` or detach `fetchSession` (entering attributed `"idle_passthrough"` strictly after verified pause-free/nav-free CDP barrier drain, or locking `"quarantined_abort_guarded"` + `pageTaintedUnrecoverable = true`)!
     - **Unambiguous URL / Handle-Action / Transport / Chrome-Error Boundary Priority (`about:`, `data:`, `blob:`, `file:` — excluding non-committing `javascript:` script URLs):**
       - When `Page.frameNavigated` sees `frameUrl.startsWith("chrome-error://")`, record `sawChromeErrorCommit = true` and invalidate snapshots, **deferring classification** until the enclosing `page.goto`, setup action, or reload completes/rejects.
       - Strictly ordered evaluation once checked/settled (AND checked synchronously at the start of every success promotion gate after draining `pendingFetchDecisions` so blocked hops or failed Fetch decisions can NEVER be bypassed by a still-valid DOM!):
         1. Pre-navigation contract URL violation (`setup.relativeUrl` / `baseOrigin` `> 4096`, credentials, non-HTTP(S), off-origin) -> **`invalid_contract`**;
         2. **`blockedHopReason` (`Fetch.requestPaused` disallowed hop, over-limit `fullReqUrl`, or unresolved frame)** -> **`invalid_contract` (setup)** or **`wrong_route` (runtime/replay/reload/standalone)**;
         3. **Handle-bound setup failure (`pendingSetupActionError === "action_failed"`)** on loaded setup page OR failed setup `ElementHandle` -> **`action_failed`**;
         4. **Committed `http(s)://` URL boundary failure (`> 4096` or off-origin `url.origin !== canonicalBaseOrigin` on a committed main frame)** -> **`wrong_route` (runtime/replay/reload/standalone)** or **`invalid_contract` (setup)** ahead of subsequent waits and login latches;
         5. **Transport / Fetch-catch failure (`fetchErrorReason`, `navigation_failed`)** -> **`navigation_failed`** in BOTH setup and runtime/replay unconditionally whenever latched (never `invalid_contract` on reachable-origin transport errors like unreachable local ports or DNS/connection failures!), regardless of whether an earlier non-error document was already committed!;
         6. **Unblocked committed non-HTTP(S) (`about:`, `data:`, `blob:`, `file:`) or orphan `chrome-error://`** -> **`invalid_contract` (setup)** or **`wrong_route` (runtime/replay/reload/standalone)**.
   - Normalized `previousCommitToken` validation:
     ```ts
     const mode = opts.transitionMode ?? "post-action"; // all objects pre-checked via rejectExplicitUndefinedOwnKeys!
     let normalizedPrev: string | undefined;
     if (mode === "initial-load") {
       if (Object.hasOwn(opts, "previousCommitToken")) throw incomplete("invalid_contract");
     } else {
       if (typeof opts.previousCommitToken !== "string") throw incomplete("invalid_contract");
       normalizedPrev = opts.previousCommitToken.trim();
       if (normalizedPrev === "") throw incomplete("invalid_contract");
     }
     ```
2. **Exact `re2js@2.11.0` Matching Semantics, Observer Commit Rule, Document-Bound Epoch Fencing & Separate `teardownTimeoutMs`:**
   - **Exact `re2js@2.11.0` Matchers (Core, CLI & Standalone Exports):** Strip ONE leading `#` from `url.hash` cleanly (`const hashBody = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;`) and check strictly AFTER bounded URL (`<= 4096`), empty credentials, and canonical `baseOrigin`:
     - `routePattern`: **`RE2JS.compile(routePattern).matches(url.pathname + url.search)`** (full-string match).
     - `loginPathnamePattern`: **`RE2JS.compile(loginPathnamePattern).matcher(url.pathname).find()`** (substring search; e.g. matches `/auth/` inside `/auth/callback`, misses `/authors`).
     - `hashRoutePattern`: requires `hashBody !== ""` AND **`RE2JS.compile(hashRoutePattern).matches(hashBody)`** (full-string match).
     - `hashLoginPattern`: when `hashBody !== ""`, checks **`RE2JS.compile(hashLoginPattern).matcher(hashBody).find()`** (substring search).
   - **Isolated-World Context Identity & Document-Bound Epoch Fencing (`isolatedUniqueContextId`, `worldName: "sameview_internal"`, `expectedDocId`, `expectedEpoch >= 1`):**
     - `pageLifetimeState.coreSession` installs CDP `Page.addScriptToEvaluateOnNewDocument({ source, worldName: "sameview_internal", runImmediately: true })` **strictly once per `Page`** (plus `Page.createIsolatedWorld` + idempotent `ensureIsolatedWorldReady()` for preloaded docs), keeping `docId`, `docSeq = 0`, `ownerEpoch = 0`, passive `pendingSeq`, `observedElements` WeakMap, and controller slots strictly inside an **isolated-world lexical closure inaccessible to page JS (`window.*` completely untouched!)**.
     - All active snapshot-arming AND probing CDP commands target **`coreSession.send("Runtime.evaluate", { uniqueContextId: targetUniqueContextId, awaitPromise: false, returnByValue: true })`** (`worldName: "sameview_internal"`, NEVER exposed main world and NEVER recycled integer `contextId`!) after verifying `liveMainFrameLoaderId === expectedLoaderId`:
       1. **`ensureDocumentIdentity` (bootstrap / same-doc retry / adopt):** Record `owner.touchedUniqueContextIds.add(targetUniqueContextId)` BEFORE invoke. Wrapped in an IIFE `(() => { ... })()`, validates **`const canStamp = (!state.ownerEpoch && expectedDocId === null) || (state.docId === expectedDocId && state.ownerEpoch < minEpoch); if (!canStamp) return { stamped: false, docId: state.docId, ownerEpoch: state.ownerEpoch };`** **BEFORE mutating `state.docId` or `state.ownerEpoch`**, and only when `canStamp === true` sets `state.docId ??= freshDocId; state.ownerEpoch = minEpoch;` returning `{ stamped: true, docId: state.docId, ownerEpoch: state.ownerEpoch }` (`activeDocByUniqueContext` supplies `expectedDocId` on same-document retries so abandoned/failed baseline retries adopt cleanly while failing preconditions perform zero field mutations!).
       2. **`ensureMonitorArmed` (subsequent controller setup):** Records `owner.touchedUniqueContextIds.add(targetUniqueContextId)` BEFORE invoke, and checks at line 1 inside isolated closure BEFORE ANY mutation: `if (state.docId !== expectedDocId || state.ownerEpoch !== expectedEpoch) return false;`.
       3. **Synchronous Isolated-World Retirement & All-Context Reconciliation Before Mutex Release (`teardownOwner`):** Under `teardownTimeoutMs: 1000`, `teardownOwner` sets explicit retirement floor **`const retireFloor = owner.epoch + 1`** (strictly exceeding `owner.epoch`!) and iterates EVERY still-live context ID (`entry.liveContexts.has(ctxId)`) in `owner.touchedUniqueContextIds`, invoking synchronous CDP IIFE `coreSession.send("Runtime.evaluate", { uniqueContextId: ctxId, awaitPromise: false, returnByValue: true })` fenced strictly by **exact recorded `ctxId` and `retireFloor` (INDEPENDENT of current `liveMainFrameLoaderId`, so outgoing or pre-navigation abandoned contexts whose loader shifted still retire cleanly!)** bumping `state.ownerEpoch = Math.max(state.ownerEpoch, retireFloor)` AND **returning `{ docId: state.docId, ownerEpoch: state.ownerEpoch }`** BEFORE Fetch teardown cleanup and BEFORE releasing `pageLifetimeState` mutex; Node asserts `res.ownerEpoch >= retireFloor` (and checks `!hooks?.faultRetirementOnceInTeardown`), updates `activeDocByUniqueContext` for every reconciled `docId`, and advances `entry.nextEpoch = Math.max(entry.nextEpoch, res.ownerEpoch + 1)` cleanly so late discarded initializers never strand healthy pages! If retirement/reconciliation fails on ANY live touched context (including `faultRetirementOnceInTeardown: true`, or any still-live context failing to bump epoch), `entry.pageTaintedUnrecoverable = true` blocks subsequent retries (`invalid_contract`) and `retireOwnerSafely` returns `{ ok: false, reasonCode }` without overwriting prior thrown primary errors (`faultCleanupOnceInTeardown` injects a recoverable cleanup fault strictly after successful epoch retirement & clean `idle_passthrough` transition without tainting the page!). Snapshot reads execute cleanly inside `isolatedUniqueContextId` side-effect-free.
   - **Exact `document`-Root MutationObserver Algorithm (`commitTokenLocator` omitted vs explicit):**
     - When `commitTokenLocator` IS declared: baseline & snapshot checks require **`count === 1` (`0` -> `missing_locator`, `>1` -> `ambiguous_locator`), visible in light DOM, `textContent.trim() !== ""`**, AND baseline requires `settledAttribute === equals` inside budget (at deadline: `0`/blank -> `missing_locator`, `>1` -> `ambiguous_locator`, `readinessCount === 1 && !settled` -> `readiness_timeout`).
     - When `commitTokenLocator` is OMITTED: baseline waits within `timeoutMs` for `readinessCount === 1 && settledAttribute === equals` (same deadline classification: `0` -> `missing_locator`, `>1` -> `ambiguous_locator`, settled-false -> `readiness_timeout`!). `ensureMonitorArmed` attaches ONE `MutationObserver` directly on **`document`** inside the isolated world (surviving `document.documentElement` replacements!) with **`{ subtree: true, childList: true, attributes: true, attributeOldValue: true }`** (NO `attributeFilter`, so brand-new inserted nodes that subsequently gain their matching `data-testid` or selector attributes in a later batch are ALWAYS observed cleanly!), tracking `observedElements = new WeakMap<Element, { lastSettledMatches: boolean }>()` + baseline `initializedElement`:
       1. Missing/Shadow node (`currentEl === null`): **leave `observedElements` identity intact (NO deletion!)**, `+0` to `seq`.
       2. **Brand-new matching `Element` instance (`!observedElements.has(currentEl)`):** detects readiness, parent, ancestor, root-child replacement, OR deferred-attribute node attachment (`currentEl` gaining matching `[data-testid]`/`selector` after insertion)! Stores `{ lastSettledMatches: nextMatch }` cleanly in `observedElements`, preserves monotonic `{ docId, seq }`, and increments `seq++` IFF `nextMatch === true`.
       3. **Previously seen `Element` instance (`observedElements.has(currentEl)` — including multi-batch same-node detach/reattach moves & unrelated row updates!):** scans ONLY attribute records where `record.type === "attributes" && record.target === currentEl && record.attributeName === attrName`; zero matching `settledAttribute` records -> **`+0` (`seq` unchanged even across multi-tick detach->reattach same-node moves and `static-spa-timeout` clicks!)**; if `settledAttribute` records toggled through non-equals (`!prevState.lastSettledMatches` or intermediate `!== equals`) and finish with `nextMatch === true`, increment `seq++`; update `observedElements.set(currentEl, { lastSettledMatches: nextMatch })`.
3. **Runner Monotonic Clock (`raceWithDeadline` + Post-Await Check), Tab Closure Tracking, Pre-Validated CSS / Exact `testId`, & Handle-Bound Setup Actions:**
   - Attach `let pageClosed = page.isClosed(); let sawTargetClosedError = false;` (`page.on("close", ...)` + tracking on isolated replay target cleanly in `finally`), catching `isTargetClosedError(err)` on EVERY async await (`Runtime.evaluate`, `Page.getFrameTree`, locator calls, deadline probes, and replay awaits) -> `sawTargetClosedError = true`.
   - Compute `deadlineMs = startMs + timeoutMs`; BOTH inside `raceWithDeadline(promise, deadlineMs)` immediately on settle AND inside the final snapshot promotion gate, assert closure check FIRST (or `performance.now() < deadlineMs`, deterministically discarding any overdue non-closed promise regardless of Node timer callback ordering, `.catch(() => {})` on losing awaits, zero tear flags/mutations on timeout).
   - Both snapshots AND **setup actions** pre-validate CSS selectors in browser, match exact `[data-testid]` (`el.getAttribute("data-testid") === value`), exclude Shadow DOM clones, enforce strict descendant containment (`el !== scopeRoot && scopeRoot.contains(el)`) for `results.row`, `results.emptyMarkerLocator`, and `multi.itemLocator`, and **capture + invoke ONE `ElementHandle`** per setup action cleanly without re-querying!
4. **Authoritative Document Generation, `bootstrapNavigationPending`, Mode B Tuple, & Terminal Precedence:**
   - Listen to CDP **`Page.frameNavigated`** reconstructing full URL including fragment (`liveMainFrameUrl = event.frame.url + (event.frame.urlFragment ?? "")`) and `liveMainFrameLoaderId` separately from **`Page.navigatedWithinDocument`** (updates `liveMainFrameUrl` only).
   - Distinguish **`bootstrapNavigationPending: boolean`** (`false` when caller owns preloaded `senderPage`; set `true` solely around SameView's own initial `page.goto(url)` for `setup`/isolated `replay`/standalone and cleared on that bootstrap `Page.frameNavigated` or `finally`) from **unexpected replacement `Page.frameNavigated` events** (`sawDocTearOrRevisionMismatch = true`, invalidates `confirmedTerminalLocatorReject = null`, resets `lastCurrentDocStableSnapshot = null`, and clears `sawPendingRevisionOnCurrentDoc = false`)! Initial bootstrap advances `mainFrameDocGeneration++`, records `liveMainFrameLoaderId`, and resets `genToDocId` without setting `sawDocTearOrRevisionMismatch`.
   - **`confirmedTerminalLocatorReject`** and **`retainedFallbackCandidate`** store `{ reasonCode: "missing_route_container" | "missing_locator" | "ambiguous_locator"; gen: number; docId: string; revisionText: string | null; baselinePendingSeq: number; failingTarget: { field: "readiness" | "container" | "control" | "commitToken" | "datasetRevision" | "revisionLocator"; descriptor: LocatorDescriptor; expectedPredicate: "count_eq_1" | "nonblank_text" | "container_present"; recordedCount: number } } | null` (alongside passive isolated-world revision-locator `pending:` mutation tracker `pendingSeq`), clearing immediately on ANY `gen` change, `docId` shift, `pending:` observation, or superseding non-pending nonblank `revisionText`!
   - **Mode B Full `pre` / `post` Equality Tuple & Atomic Browser Acceptance Turn (`Mode A` or `Mode B post`):** Mode B reads `pre` (`{ epoch, docId, href, revisionCount, revisionText, settledMatches, readinessCount }`, where `const preValidRev = pre.revisionCount === 1 && pre.revisionText !== null && pre.revisionText.trim() !== "" && !isPendingRevision(pre.revisionText)`):
     - Strictly when `pre.readinessCount === 1 && pre.settledMatches === true && preValidRev === true`: resolve async `role`/`label` locators (deferring transient locator errors/shifts while `performance.now() < deadlineMs`), then run atomic `post` isolated-world evaluate checking ALL browser acceptance predicates AND **Mode B full tuple equality `pre.epoch === post.epoch && pre.docId === post.docId && pre.href === post.href && pre.revisionCount === 1 && post.revisionCount === 1 && pre.revisionText === post.revisionText && post.revisionText !== null && post.revisionText.trim() !== "" && !isPendingRevision(post.revisionText) && pre.settledMatches === true && post.settledMatches === true && pre.readinessCount === 1 && post.readinessCount === 1`**;
     - When `pre.readinessCount !== 1 && preValidRev === true`: run `post` verifying `epoch`, `docId`, `href`, `revisionCount === 1`, `revisionText === pre.revisionText && post.revisionText !== null && post.revisionText.trim() !== "" && !isPendingRevision(post.revisionText)`, and `post.readinessCount === pre.readinessCount`, promoting **`confirmedTerminalLocatorReject`** (`failingTarget: { field: "readiness", descriptor: contract.readiness.locator, expectedPredicate: "count_eq_1", recordedCount: post.readinessCount }`) cleanly;
     - When `pre.readinessCount === 1 && pre.settledMatches === true && (pre.revisionCount !== 1 || pre.revisionText === null || pre.revisionText.trim() === "")` (AND NOT `isPendingRevision`): treat as provisional inside budget (`performance.now() < deadlineMs`) without resolving async locators, and run matching `post` verifying unchanged `epoch`, `docId`, `href`, **`post.readinessCount === 1 && post.settledMatches === true`**, `revisionCount === pre.revisionCount`, and `revisionText === pre.revisionText`, promoting `confirmedTerminalLocatorReject` (`failingTarget: { field: "revisionLocator", descriptor: contract.readiness.revisionLocator!, expectedPredicate: "nonblank_text", recordedCount: pre.revisionCount }`) so absent/blank/ambiguous `revisionLocator` classifies `missing_locator`/`ambiguous_locator` cleanly ONLY when `readinessCount === 1 && settledMatches === true` (both at `post` AND on the Step 4 terminal probe)!
     - **Node Success-Path Promotion Gate (Browser Snapshot Turn + Delivered/Drained CDP Node Veto ahead of `acceptedSnapshot` freeze!):** FIRST check `pageClosed || page.isClosed() || sawTargetClosedError` (`page_closed`), THEN **`await flushPendingFetchDecisionsWithinBudget(deadlineMs)`**, run **`tryClearCanceledStartupNav`**, flush **`const { frameTree } = await raceWithDeadline(coreSession.send("Page.getFrameTree"), deadlineMs)`** AND **`await raceWithDeadline(fetchSession.send("Network.enable"), deadlineMs)`** + **`await flushPendingFetchDecisionsWithinBudget(deadlineMs)`**, re-check closure, and synchronously assert **`performance.now() < deadlineMs && !pageClosed && !page.isClosed() && !sawTargetClosedError && entry.pendingMainFrameLoaders.size === 0 && entry.pendingSameDocNavIds.size === 0 && entry.pendingStartupNavSeq === null && owner.pendingFetchDecisions.size === 0 && blockedHopReason === null && fetchErrorReason === null && pendingSetupActionError === null && loginLatchTriggered === false && mainFrameDocGeneration === iterGen && genToDocId.get(iterGen) === post.docId && frameTree.frame.loaderId === expectedLoaderId && (frameTree.frame.url + (frameTree.frame.urlFragment ?? "")) === post.href && liveMainFrameUrl === post.href`** + length/URL/token checks before freezing **`acceptedSnapshot = snap`** and capturing **`rawRequestedUrl = acceptedSnapshot.settledUrl`** (`acceptedGen = iterGen`, `acceptedLoaderId = liveMainFrameLoaderId`, `acceptedUniqueContextId`)!
   - **Deadline / Terminal Precedence:**
     0. Runtime target/tab closure (`pageClosed || page.isClosed() || replayPageClosed || sawTargetClosedError`) ahead of non-contract deadline/locator fallbacks (keeping Step 1a pre-nav contract rejection before opening pages!) -> **`page_closed`**
     1. Unambiguous URL/Fetch/Handle/Transport boundary priority (`blockedHopReason` > `pendingSetupActionError` > committed `>4096`/off-origin `wrong_route`/`invalid_contract` > `fetchErrorReason`/`navigation_failed` > unblocked non-HTTP(S)/orphan `chrome-error://`)
     2. Eligible canonical `loginLatchTriggered` OR bounded live canonical login/hash-login match -> `access_required`
     3. Bounded live non-login `routePattern`/`hashRoutePattern` fail -> `wrong_route`
     4. Valid `confirmedTerminalLocatorReject` OR retained-fallback endpoint cardinality/nonblank error: BEFORE emitting ANY locator error (`missing_locator`/`ambiguous_locator`/`missing_route_container`), execute ONE bounded (`min(remainingTeardownMs, 200)`) deadline probe inside `try { ... } catch (err) { if (isTargetClosedError(err)) sawTargetClosedError = true; } finally { ... }` via `coreSession.send("Runtime.evaluate", { uniqueContextId: isolatedUniqueContextId, awaitPromise: false })` verifying **live `{ docId, href, revisionText, pendingSeq === baselinePendingSeq }`** AND evaluating the cached **`failingTarget`** predicate live (sync count + optional nonblank text inside isolated world for `css`/`testId` / `revisionLocator`; unchanged isolated identity + bounded revision-fenced `pre === post` Playwright count + optional nonblank check with post-check `{ mainFrameDocGeneration, liveMainFrameLoaderId, isolatedUniqueContextId, liveMainFrameUrl }` verification for Mode B `role`/`label`), **recording any newly observed instability (`sawPendingRevisionOnCurrentDoc = true` immediately whenever `isPendingRevision(liveRevisionText)` or `livePendingSeq !== baselinePendingSeq`; `sawDocTearOrRevisionMismatch = true` whenever `docId` or `href` shifted outside `bootstrapNavigationPending`) and storing tentative `probeOutcome` (`null` if probe timed out, rejected, or observed instability/shift)**:
        - **UNCONDITIONALLY after the probe returns, times out, OR rejects**, re-run boundary precedence Steps 0–3 (`page_closed`, `blockedHopReason`, `pendingSetupActionError`, committed `>4096`/off-origin, `fetchErrorReason`, `loginLatchTriggered`, canonical `routePattern`, and live `{ gen, docId, loaderId, uniqueContextId, url }` shift) FIRST BEFORE applying any probe outcome!
        - Only when Steps 0–3 do NOT trigger: if the probe succeeded cleanly on unchanged non-pending live identity (`!sawPendingRevisionOnCurrentDoc` for the probe read), dispatch strictly by `failingTarget.expectedPredicate`:
          - `"container_present"`: live `count === 0` -> `missing_route_container`, `count > 1` -> `ambiguous_locator`, `count === 1` -> recovers (`unstable_render_revision` or falls through to `readiness_timeout`, zero text check on containers);
          - `"count_eq_1"`: cardinality ONLY — live `count === 0` -> `missing_locator`, `count > 1` -> `ambiguous_locator`, `count === 1` -> recovers cleanly even with empty element text;
          - `"nonblank_text"` (`commitTokenLocator` / `datasetRevision.locator` / `revisionLocator`): live `count === 0` OR (`count === 1 && trimmedText.length === 0`) -> `missing_locator`, `count > 1` -> `ambiguous_locator`, `count === 1 && trimmedText.length > 0` -> recovers cleanly;
        - Otherwise (if the probe observed `pending:`/`docId` shift, timed out, or rejected without matching Steps 0–3), invalidate stale `confirmedTerminalLocatorReject` and fall through cleanly to Steps 5–7 (`unstable_render_revision` when `sawPendingRevisionOnCurrentDoc || sawDocTearOrRevisionMismatch` holds -> else `readiness_timeout`) rather than emitting unverified cached codes!
     5. Sustained `sawPendingRevisionOnCurrentDoc === true || sawDocTearOrRevisionMismatch === true` persisting past the latest clean non-pending, un-torn current-doc evaluation (each subsequent non-pending, un-torn current-doc read clears those flags unless a live `"pending:"` state or tear recurs before/at deadline!) -> `unstable_render_revision`
     6. Retained `lastCurrentDocStableSnapshot` (with `settledMatches === true`, matching live `{ gen, docId, href, revisionText }`, verified live endpoint cardinality/nonblank, and unchanged `commitToken` -> **`readiness_timeout`** before IDs/precondition) -> otherwise falls through cleanly to step 7!
     7. Clean deadline expiry (`barrier-never-settled`, `deadline-late-eval-discard`, unsettled reads) -> **`readiness_timeout`**!
5. **Sender Precondition, Anonymous Subprocess Replay & Context-Bound Atomic Reload:**
   - Assert non-vacuous `senderPrecondition` on candidate `acceptedSnapshot` (`rawRequestedUrl` already captured; failed `senderPrecondition` leaves `rawSettledUrl: null` excluded from `redactedFields`!). Also enforce `datasetRevision` rules (`count === 0` or whitespace-blank `count === 1` -> `missing_locator`; `count > 1` -> `ambiguous_locator`; sender !== recipient -> `dataset_revision_changed`).
   - Launch isolated **library-mode Playwright subprocess (`COLD_RUNTIME_PROFILE` with `chromiumSandbox: true`)** with piped `stdio: ["pipe", "pipe", "pipe"]`, bounded JSON IPC request & result frames (`<= 1 MiB`), drained/discarded `stderr`, and bounded `subprocessTimeoutMs` with OS-enforced descendant containment & exit confirmation (`killAndAwaitChildTree(runId, childHandle)`: **Windows** assigns child controller to a Win32 Job Object (`CreateJobObjectW` + `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` + `TerminateJobObject` + `QueryInformationJobObject` awaiting zero active processes); **Linux** uses `prctl(PR_SET_CHILD_SUBREAPER, 1)` + inherited `SAMEVIEW_CHILD_RUN_ID` env marker polling `/proc` until all marked descendants exit after `SIGKILL`; **macOS** calls `process.kill(-pid, "SIGKILL")` AND iterates EVERY live enumerated PID matching `SAMEVIEW_CHILD_RUN_ID` calling `process.kill(markedPid, "SIGKILL")` (looping until zero live `SAMEVIEW_CHILD_RUN_ID` PIDs remain)) on **ALL abnormal terminations (timeout, abort, crash, premature exit, or invalid IPC)** BEFORE mapping cleanly to sanitized `navigation_failed` or `page_closed` without leaking raw child output!), omitting `httpCredentials`/`clientCertificates`, attaching ordered CDP guards, recording `recipientRedirectedDuringReplay = (mainFrameDocRequestCount > 1 || sawMainFrameRedirect)`, capturing `rawSettledUrl` upon recipient settlement, and replaying frozen `acceptedSnapshot.settledUrl` verbatim.
   - **Context-Bound Atomic Reload (`diagnoseStorageIllusion`):** **`diagnoseStorageIllusion` assumes exclusive SameView ownership of `senderPage` across the reload check** (`pageLifetimeState` mutex; zero concurrent user/external scripts driving `senderPage`). Explicitly note CDP `Page.pdl#L1316` provides NO per-call token tying JS `window.location.reload()` directly to a `loaderId` if an independent external controller races on the same URL simultaneously, so SameView enforces observed single-initiator exclusivity. **FIRST attach `let reloadTabClosed = senderPage.isClosed(); let reloadSawTargetClosed = false; const onReloadClose = () => { reloadTabClosed = true; }; senderPage.on("close", onReloadClose);` (removed in `finally`) BEFORE ANY pre-trigger check or CDP call**, catching `isTargetClosedError(err)` -> `reloadSawTargetClosed = true` across EVERY pre-trigger, `Runtime.evaluate`, wait, and post-initiation CDP/snapshot call so **`senderPage.isClosed() || reloadTabClosed || reloadSawTargetClosed` ALWAYS wins FIRST precedence (`page_closed`) at EVERY stage!** If still open, verify `isolatedUniqueContextId === acceptedUniqueContextId && mainFrameDocGeneration === acceptedGen && liveMainFrameLoaderId === acceptedLoaderId` (pre-call mismatch on open page aborts BEFORE calling reload as pre-trigger `wrong_route`), verify `entry.pendingMainFrameLoaders.size === 0 && entry.pendingSameDocNavIds.size === 0 && entry.pendingStartupNavSeq === null`, arm reload CDP capture + unified capped **`appendReloadNetworkBuffer`** (`<= 64` total main-frame `Document` `requestWillBeSent` + correlated `loadingFailed` events ahead of `Runtime.evaluate`, failing closed on 65th eligible event!) alongside `Page.frameStartedNavigating`, `Page.frameRequestedNavigation`, `Page.frameStartedLoading`, `Page.frameNavigated`, `Fetch.requestPaused`, initialize `reloadLoaderId = null; reloadDocumentRequestId = null; reloadCommittedLoaderId = null; reloadDriftReason = null;`, and execute IIFE inside `acceptedUniqueContextId` (`coreSession.send("Runtime.evaluate", { uniqueContextId: acceptedUniqueContextId, awaitPromise: false, returnByValue: true, expression: "(() => { if (state.ownerEpoch !== ... || state.docId !== ... || window.location.href !== ...) return 'pre_trigger_drift'; window.location.reload(); return 'triggered'; })()" })`):
     - **Observed Single-Initiator Exclusivity & Loader-Bound Reload Attribution (`Page.frameStartedNavigating` -> `reloadLoaderId`):** Whenever `senderPage.isClosed() || reloadTabClosed || reloadSawTargetClosed` holds pre-trigger, mid-evaluation, or while awaiting initiation signals, classify `{ reloadVerdict: "INCOMPLETE", reloadReason: "page_closed", storageIllusionSuspected: false }` FIRST; else classify open-page pre-call drift OR V8 IIFE `"pre_trigger_drift"` as `{ reloadVerdict: "INCOMPLETE", reloadReason: "wrong_route", storageIllusionSuspected: false }`. Once V8 IIFE returns `"triggered"`, confirm exclusive reload initiation strictly under SameView page ownership when ALL hold: **exact `1` `Page.frameRequestedNavigation` (`frameId === mainFrameId && reason === "reload" && url === acceptedSettledUrl`)**, **exact `1` `Page.frameStartedNavigating` (`frameId === mainFrameId && url === acceptedSettledUrl && navigationType === "reload"`)**, AND **ZERO competing main-frame navigation starts/requests (`other loaderId`, `reason !== "reload"`, `navigationType !== "reload"`, or duplicate reload events)** — binding **`reloadLoaderId = event.loaderId`** strictly once and setting `reloadInitiated = true` (check `reloadTabClosed || reloadSawTargetClosed || senderPage.isClosed()` -> `page_closed` FIRST before failing closed as `wrong_route` whenever initiation is missing/duplicated or competing navigation occurs). Immediately upon binding `reloadLoaderId`, **replay `reloadNetworkBuffer`** before processing live `fetchSession` events so pre-bind `Network.requestWillBeSent` entries matching `event.loaderId === reloadLoaderId && event.type === "Document"` bind **`reloadDocumentRequestId`** cleanly!
     - **Strict Reload Failure Precedence:** Once `reloadInitiated === true`: (1) sender tab/target closure (`senderPage.isClosed() || reloadTabClosed || reloadSawTargetClosed`) while reload is pending/unresolved -> **`page_closed`** (`storageIllusionSuspected: false`); (2) disallowed `Fetch.requestPaused` main-frame/unresolved hop (`blockedHopReason === "wrong_route"`), competing main-frame navigation/unbound distinct loader, OR replacement commit whose `liveMainFrameLoaderId !== reloadLoaderId` -> **`wrong_route`** (`storageIllusionSuspected: false`, taking precedence over `BlockedByClient` transport errors and over original reload failures when another loader took over); (3) correlated `Network.loadingFailed` matching **`event.requestId === reloadDocumentRequestId && event.type === "Document"`** (when zero tab close, zero `Fetch` block, and zero competing/foreign loader drift occurred — whether or not `chrome-error://` committed!) -> **`navigation_failed`** (`storageIllusionSuspected: false`); (4) canceled/uncommitted reload without correlated `Document` `loadingFailed` -> **`wrong_route`**; (5) valid `liveMainFrameLoaderId === reloadLoaderId` commit checks auth redirects (`access_required`), `404`/missing container/readiness/route errors (`wrong_route`/`missing_route_container`/`readiness_timeout`), tab closure (`page_closed`), or `datasetRevision` drift (`dataset_revision_changed`), then compares settled replacement controls and ordered visible row IDs against `acceptedSnapshot` — recording **`{ reloadVerdict: "PASS", storageIllusionSuspected: true }` ONLY when matched**, OR **`{ reloadVerdict: "MISMATCH", storageIllusionSuspected: false }`** when controls or ordered rows differ on the valid reload commit, ALWAYS preserving primary `MISMATCH (1)`!

---

### Decision 3: Discriminated `FidelityReportV1`, Mixed-Approval Count Nulling & Closed `ExportedSpecPayloadV1`

```ts
export interface ControlDiff {
  controlKey: string; // immutable key allocated by two-pass assignPublicControlKeys
  label: string;      // passed literal iff publishableLabel && !deny(id) && !deny(label), else equals controlKey
  type: ControlSpec["type"];
  matched: boolean;
  senderValue: ControlValue | "[REDACTED]";
  recipientValue: ControlValue | "[REDACTED]";
}

export interface IdDiff {
  matched: boolean;
  senderCount: number | null;
  recipientCount: number | null;
  missingCount: number | null;
  extraCount: number | null;
  missingIds: string[] | null;
  extraIds: string[] | null;
  senderIds: string[] | null;
  recipientIds: string[] | null;
  orderMismatch: boolean | null; // null whenever results.publishableCount !== true (prevents revealing >= 2 common IDs!)
}

export type ReloadDiagnostic =
  | {
      reloadVerdict: "PASS";
      reloadReason?: never;
      storageIllusionSuspected: true;
    }
  | {
      reloadVerdict: "MISMATCH";
      reloadReason?: never;
      storageIllusionSuspected: false;
    }
  | {
      reloadVerdict: "INCOMPLETE";
      reloadReason: IncompleteReason;
      storageIllusionSuspected: false;
    };

export type PassOrMismatchExportAvailability =
  | { exportAvailable: true; exportUnavailableReason: null }
  | {
      exportAvailable: false;
      exportUnavailableReason: Exclude<ExportUnavailableReason, "incomplete_run">;
    };

export type PassReportV1 = {
  schemaVersion: "1.0";
  verdict: "PASS";
  reasonCode: null;
  requestedUrl: string | null;
  settledUrl: string | null;
  redactedFields: string[];
  controlDiffs: ControlDiff[];
  idDiff: IdDiff;
  reloadDiagnostic?: never; // omitted cleanly on PASS (`Object.hasOwn` fails explicit null/undefined)
} & PassOrMismatchExportAvailability;

export type MismatchReportV1 = {
  schemaVersion: "1.0";
  verdict: "MISMATCH";
  reasonCode: null;
  requestedUrl: string | null;
  settledUrl: string | null;
  redactedFields: string[];
  controlDiffs: ControlDiff[];
  idDiff: IdDiff;
  reloadDiagnostic?: ReloadDiagnostic; // optional property ONLY on MISMATCH (never explicitly undefined)
} & PassOrMismatchExportAvailability;

export type IncompleteReportV1 = {
  schemaVersion: "1.0";
  verdict: "INCOMPLETE";
  reasonCode: IncompleteReason;
  requestedUrl: string | null;
  settledUrl: string | null;
  redactedFields: string[];
  controlDiffs: ControlDiff[] | null;
  idDiff: IdDiff | null;
  reloadDiagnostic?: never;
  exportAvailable: false;
  exportUnavailableReason: "incomplete_run";
};

export type FidelityReportV1 = PassReportV1 | MismatchReportV1 | IncompleteReportV1;
```

- **Priority when multiple export unavailability reasons apply:** `incomplete_run` > `custom_callback_contract` > `credentialed_url` > `unsafe_origin` > `unallowlisted_url` > `non_publishable_export_data`.
- **Comparator `orderMismatch` Semantics & Three Explicit URL Rules (`redactPublicUrl` vs `approvedReplayUrl` vs Verbatim Replay):**
  - **`orderMismatch` Definition (Common-Subsequence Relative Order):** Let `sharedSender` be elements of `senderIds` present in `recipientIds`, and `sharedRecipient` be elements of `recipientIds` present in `senderIds`. `orderMismatch` is **`true` IFF `LCS(sharedSender, sharedRecipient) < sharedSender.length`** (relatives order of surviving common IDs changed), and **`false` IFF all surviving common IDs stay in identical relative order** — independent of additions/removals or equal/unequal row counts (`[#104, #108] -> [#104, #119]` shares `[#104]` so `orderMismatch: false`; `[#104, #108, #111] -> [#111, #104, #122]` swaps `[#104, #111]` to `[#111, #104]` so `orderMismatch: true`).
  - **Capture Provenance:** `rawRequestedUrl` is captured strictly when sender snapshot acceptance / `senderPrecondition` evaluation begins (`acceptedSnapshot.settledUrl` / candidate settled URL); failures BEFORE sender acceptance (contract, setup, baseline, `config_load_failed`) keep `rawRequestedUrl = null` (uncaptured `null` stays OUT of `redactedFields`). `rawSettledUrl` is captured strictly upon recipient navigation/destination settlement; failures BEFORE recipient replay begins (sender setup/baseline/`sender_precondition_failed`) keep `rawSettledUrl = null` (excluded from `redactedFields`). Only non-null captured URLs pass through `redactPublicUrl`, adding `"requestedUrl"` / `"settledUrl"` to `redactedFields` iff `redactPublicUrl` rejects that captured URL.
  1. **Verbatim Private Replay URL:** `acceptedSnapshot.settledUrl` is retained raw in-memory ONLY (exact duplicate query pairs, percent-encoding, and `#fragment`). Core verdict route rule: BOTH sender & recipient MUST satisfy canonical credential-free `baseOrigin` + `routePattern` + optional `hashRoutePattern` and match settled controls/`datasetRevision`/ordered rows (allowing benign query variations matching `routePattern` in Core checks when controls, `datasetRevision`, & ordered rows still match identically, while public `exportAvailable` additionally enforces query/hash equivalence modulo `benignIgnoredQueryParams`).
  2. **Fail-Closed Public URL Disclosure (`redactPublicUrl`), Bare Delimiter Rejection & Raw / Percent- / Form-Decoded `denyPatterns`:** Emits plaintext URL ONLY if ALL components, non-empty syntax invariants, AND raw, percent-decoded, AND **WHATWG form-decoded** full-URL representations pass (`<= 4096` chars on raw AND every decoded form; strictly valid UTF-8 percent-decoding): `(url.protocol === "http:" || url.protocol === "https:")`, empty `username` & `password`, `url.href.startsWith(url.origin + url.pathname)`, compute **`rawSuffix = url.href.slice((url.origin + url.pathname).length)`, `hashIdx = rawSuffix.indexOf("#")`, `rawQueryWithPrefix = hashIdx === -1 ? rawSuffix : rawSuffix.slice(0, hashIdx)`, `rawFragmentWithPrefix = hashIdx === -1 ? "" : rawSuffix.slice(hashIdx)`**, **affirmatively reject empty/delimiter-only raw query/fragment forms (`rawQueryWithPrefix === "?"`, any empty raw query segment `""` such as `"&&"` or trailing `"&"`, any raw query segment lacking `"="`, OR `rawFragmentWithPrefix === "#"`!)** (keeping private replay and raw-tail export parity separate from public disclosure!), **`!matchesDeny(url.href)` AND `!matchesDeny(decodedFullUrl)` AND `!matchesDeny(formDecodedFullUrl)`** (`decodedFullUrl` = `decodeURIComponentStrict(url.href)`; **`formDecodedFullUrl`** = `url.origin + decodedPathname + (rawQueryWithPrefix.startsWith("?") ? "?" + rawQueryWithPrefix.slice(1).split("&").map(seg => { const eq = seg.indexOf("="); return eq === -1 ? decodeFormComponentStrict(seg) : `${decodeFormComponentStrict(seg.slice(0, eq))}=${decodeFormComponentStrict(seg.slice(eq + 1))}`; }).join("&") : "") + (rawFragmentWithPrefix.startsWith("#") ? "#" + decodeURIComponentStrict(rawFragmentWithPrefix.slice(1)) : "")` turning `+` -> `" "` strictly inside query keys/values while keeping `%2B` literal `+`!), `!matchesDeny(url.origin)`, `url.origin === canonicalBaseOrigin`, `pathname` is in `allowPaths` AND `!matchesDeny(pathname)` AND `!matchesDeny(decodedPathname)`, EVERY `(k, v)` pair returned by `url.searchParams.entries()` passes `Object.hasOwn(allowQueryParams ?? {}, k)` + `allowQueryParams[k].includes(v)` AND `!matchesDeny(k) && !matchesDeny(v) && !matchesDeny(`${k}=${v}`)`, joined decoded query strings **`const decodedKvStrings = [...url.searchParams.entries()].map(([k, v]) => `${k}=${v}`); !matchesDeny(decodedKvStrings.join("&")) && !matchesDeny(`?${decodedKvStrings.join("&")}`)`** (formatting explicit `k=v` strings so pairs never coerce with commas!), AND any non-empty `#fragment` body (`url.hash.slice(1)`) is in `allowFragments` AND `!matchesDeny(fragmentBody)` AND `!matchesDeny(decodedFragmentBody)`. **Any bare `?`/`#`, empty/`=`-free query segment, rejected component, malformed decoding, over-4096 length, or raw/percent-decoded/form-decoded deny match nulls that captured URL (`null`) and adds `"requestedUrl"`/`"settledUrl"` to `redactedFields`!**
  3. **Export Eligibility, Raw-Tail URL Parity, Stripped-URL Verification Replay, & Standalone Grammar Validation (`approvedReplayUrl`):** On `PASS` / `MISMATCH`, public `exportAvailable` FIRST verifies `redactPublicUrl` against **BOTH** captured `rawRequestedUrl` (sender) AND captured `rawSettledUrl` (recipient). Next, strip declared `{ name, value }` `benignIgnoredQueryParams` cleanly from the raw tail of BOTH URLs (`rawSuffix = url.href.slice((url.origin + url.pathname).length)`, matching strictly raw query segments containing `=` whose decoded `(k, v)` equals `{ name, value }` so bare `?flag` never collides with `{ name: "flag", value: "" }`, while preserving exact surviving raw delimiter `?` and segments `remainingRawQueryWithPrefix` and `rawFragmentWithPrefix`!), and **assert exact character-for-character equality of `origin`, `pathname`, `remainingRawQueryWithPrefix`, AND `rawFragmentWithPrefix` between projected sender `projectedApprovedReplayUrl` and projected recipient `projectedRecipientUrl`** (so BOTH `?flag` vs `?flag=` AND `?q=a%20b` vs `?q=a+b` differ!). Next, **re-validate ALL of: `redactPublicUrl(projectedApprovedReplayUrl) !== null`, `!matchesDeny(projectedApprovedReplayUrl)`, canonical `RE2JS.compile(routePattern).matches(projected.pathname + projected.search)`, AND declared `hashRoutePattern`**. Finally, **whenever `projectedApprovedReplayUrl !== rawRequestedUrl || projectedApprovedReplayUrl !== rawSettledUrl || recipientRedirectedDuringReplay === true`** (covering BOTH benign-param stripping AND any same-origin redirect during initial replay that landed on `projectedApprovedReplayUrl` after setting cookies/state!), execute ONE isolated direct-entry verification replay against `projectedApprovedReplayUrl` confirming identical destination URL raw-tail parity AND route/`datasetRevision`/controls/row-ID parity (`PASS` snapshot parity or identical `MISMATCH` controls/IDs) BEFORE granting `exportAvailable: true` — failing closed as **`exportUnavailableReason: "unallowlisted_url"`** if raw-tail parity fails, stripped grammar fails, or direct-entry verification replay diverges! Standalone runtime enforces exact `origin`, `routePattern`, `hashRoutePattern`, `pathname`, **`remainingRawQueryWithPrefix` character-for-character parity**, and exact `rawFragmentWithPrefix` on **BOTH** `senderPage` AND anonymous `recipientPage` settled URLs!
- **Unified Closed Affirmative Redaction-First Pipeline (Strict Public Redaction Across v1):**
  - **No fail-open omissions:** Omitted `publishable*` flags behave strictly as `false`.
  - **Two-Pass Deny-First Public Key Allocation (`assignPublicControlKeys`), Independent Value Redaction & Literal Exemptions:**
    - **Pass 1:** Evaluate `publishableLabel === true` AND `!matchesDeny(control.id) && !matchesDeny(control.label)` (fail-closed if length `> 4096`); ONLY unique controls passing BOTH reserve exact `control.id` into `claimedPublicIds`.
    - **Pass 2:** In declaration order, EVERY unapproved OR label-denied control receives lowest unused `control-${n}` not in `claimedPublicIds`, setting BOTH `key` AND `label` in `controlMap` to `control-${n}`. **Label visibility (`publishableLabel && !deny(id) && !deny(label)`) and control-value visibility (`publishable && !deny(val)`) remain strictly independent axes** (so approved label + omitted `publishable` emits literal `key`/`label` + `"[REDACTED]"` value; denied label + approved clean value emits opaque `control-N` `key`/`label` while still evaluating `publishable && !deny(val)` cleanly!).
    - **Deny Scope Separation:** ALL source-derived & runtime strings (including exported patterns/URLs/basenames) MUST pass `re2js` `denyPatterns`; **fixed schema enums & synthetic fallbacks (`"control-N"`, `"[REDACTED]"`, `"<redacted-export-target>"`, `"idDiff"`, `CliFailureCode`) are exempt from `denyPatterns`**.
  - **Count & Partial-ID Privacy Boundary:**
    - When `results.publishableCount !== true`: nulls ALL counts, ALL four ID arrays (`missingIds`, `extraIds`, `senderIds`, `recipientIds`), AND `orderMismatch` (`null`), emitting aggregate `"idDiff"` in `redactedFields`.
    - When `results.publishableCount === true` AND `results.publishableIds` is only partially approved (e.g., ANY observed sender or recipient row ID fails `publishableIds`): retains approved counts (`senderCount`/`recipientCount`/`missingCount`/`extraCount`/`orderMismatch`) while setting **ALL four ID arrays (`missingIds`, `extraIds`, `senderIds`, `recipientIds`) to `null`** and emitting aggregate `"idDiff"` in `redactedFields`! (Zero unapproved/partial literal IDs leaked!).
  - Thrown errors, CLI stderr, JSON, DOM text-node HTML, XML SVG (replacing XML-1.0-disallowed Unicode code points and lone UTF-16 surrogates via code-point iteration without corrupting valid astral/supplementary pairs -> `U+FFFD` BEFORE XML entity escaping!), parser-verified Markdown (`marked.walkTokens` checking nested inline/block tokens, escaping untrusted Markdown image syntax alongside links/HTML so `image`/`link`/`html` token counts equal `0`!), HTTP(S) links, and attachments format strictly from the redacted report; Core sentinel Playwright project sets `trace: "off"`, `screenshot: "off"`, `video: "off"`, emitting zero recording/attachment files or per-test subdirs into `test-results/` (while asserting Playwright's `.last-run.json` contains zero sentinel tokens).
- **Closed Nested `ExportedSpecPayloadV1`, Standalone `re2` Contract & Authoritative Outcome / Trusted-FS Rules (`packages/core/src/exportSpec.ts`):**
  ```ts
  export type ExportedSetupAction =
    | {
        kind: "click" | "check" | "uncheck";
        controlKey: string;            // from assignPublicControlKeys(controls)
        locator: SyncLocatorDescriptor; // ONLY css/testId allowed; target control MUST have exportableSelector === true
        value?: never;
      }
    | {
        kind: "selectOption" | "fill";
        controlKey: string;
        locator: SyncLocatorDescriptor;
        value: string;                 // exact-matched against target select/input control.publishable.allowedValues
      }
    | {
        kind: "selectOptions";
        controlKey: string;
        locator: SyncLocatorDescriptor;
        value: string[];               // exact-matched against target multi control.publishable.allowedValues
      };

  export type ExportedControlSpec =
    | {
        key: string;              // from controlMap (`assignPublicControlKeys(controls)`)
        label: string;            // ALWAYS `controlMap.get(control.id).label` (opaque key when unapproved OR denied!)
        type: "select" | "input" | "text";
        locator: LocatorDescriptor; // requires exportableSelector === true (SyncLocatorDescriptor if targeted by setup action)
        expectedValue: string;    // from accepted senderSnapshot; requires control.publishable exact match
        attribute?: never;
        itemLocator?: never;
      }
    | {
        key: string;
        label: string;            // from controlMap (denies label leaks automatically!)
        type: "checkbox";
        locator: LocatorDescriptor;
        expectedValue: boolean;   // from accepted senderSnapshot; requires control.publishable exact boolean match
        attribute?: never;
        itemLocator?: never;
      }
    | {
        key: string;
        label: string;            // from controlMap
        type: "chip";
        locator: LocatorDescriptor;
        attribute: string;
        expectedValue: string;
        itemLocator?: never;
      }
    | {
        key: string;
        label: string;            // from controlMap
        type: "multi";
        locator: LocatorDescriptor;
        itemLocator: LocatorDescriptor;
        attribute?: string;
        expectedValue: string[];
      };

  export interface ExportedSpecPayloadV1 {
    schemaVersion: "1.0";
    runtimeDestinationPolicy: {
      baseOrigin: string;
      approvedSetupUrl: string;   // strictly the validated canonical setup URL passing redactPublicUrl + denyPatterns (zero policy allowPath/allowQuery bags!)
      approvedReplayUrl: string;  // strictly the projected approved filtered sender settledUrl (zero policy allowlists or denyPatterns serialized!)
      routePattern: string; // requires publishableRoutePattern === true + !deny
      benignIgnoredQueryParams: Array<{ name: string; value: string }>; // fixed DEFAULT or publishableBenignQueryParams + !deny
      loginPathnamePattern: string;       // fixed DEFAULT or publishableLoginPattern + !deny
      hashLoginPattern: string | null;    // strictly if declared AND publishableHashGrammar === true + !deny
      hashRoutePattern: string | null;    // strictly if declared AND publishableHashGrammar === true + !deny
    };
    setupActions: ExportedSetupAction[];
    readiness: {
      locator: SyncLocatorDescriptor;
      settledAttribute: { name: string; equals: string };
      commitTokenLocator: SyncLocatorDescriptor | null;
      revisionLocator: SyncLocatorDescriptor | null;
      pendingRevisionPrefix: string;
      timeoutMs: number;
    };
    nonIdentitySettings: {
      locale?: string;
      timezoneId?: string;
      viewport?: { width: number; height: number };
    } | null; // applied cleanly inside the standalone library-mode Chromium subprocesses!
    controls: ExportedControlSpec[];
    results: {
      container: LocatorDescriptor;
      row: LocatorDescriptor;
      idAttribute: "data-id" | "data-testid" | "text";
      allowEmpty: boolean;
      emptyMarkerLocator: LocatorDescriptor | null;
      approvedObservedIds: string[]; // Closed set of export-time observed sender+recipient IDs verified against publishableIds + !denyPatterns (zero regexes or denyPatterns leaked!)
      publishableCount: true;
    };
    senderPrecondition: {
      expectedControls: Record<string, ControlValue> | null;
      expectedResultIds: string[] | null;
      expectedCount: number | null;
    };
    datasetRevision: { locator: SyncLocatorDescriptor } | null;
    expectedComparison: {
      controls: Record<string, ControlValue>;
      orderedResultIds: string[];             // NON-NULLABLE, from accepted senderSnapshot (even on MISMATCH!)
      expectedResultCount: number;
    };
  }

  export type StandaloneFailReason =
    | IncompleteReason
    | "url_mismatch"
    | "control_mismatch"
    | "id_mismatch"
    | "order_mismatch"
    | "value_mismatch";

  export interface StandaloneControlDiagnostic {
    key: string;    // from ExportedControlSpec.key
    label: string;  // from ExportedControlSpec.label
    matched: boolean; // zero live unexpected control values cross IPC!
  }

  export interface StandaloneIpcRequestV1 {
    schemaVersion: "1.0";
    payload: ExportedSpecPayloadV1;
  }

  export type StandaloneIpcResultV1 =
    | {
        schemaVersion: "1.0";
        status: "PASS";
        reason?: never;
        expectedCount: number;
        actualCount: number;
      }
    | {
        schemaVersion: "1.0";
        status: "FAIL";
        reason: StandaloneFailReason;
        expectedCount: number | null;
        actualCount: number | null;
        missingIds: string[] | null; // strictly subset of expectedComparison.orderedResultIds (`null` when suppressed)
        extraIds: string[] | null;   // populated ONLY when ALL unexpected observed IDs are in `payload.results.approvedObservedIds` (else `null` + `reason: "value_mismatch"`!)
        controlDiagnostics: StandaloneControlDiagnostic[];
      };
  ```
  - **Equivalence Boundary, Standalone Recording Isolation, Closed IPC & Cold Runtime Contract:**
    - Projected-only emission: `exportSpec` validates EVERY affirmative flag + source-derived `denyPatterns` on `ShareableContract` FIRST (`> 4096` rejected as denied), projecting ONLY the concrete setup/replay destination entries (`approvedSetupUrl`, `approvedReplayUrl`, `benignIgnoredQueryParams`, `results.approvedObservedIds`, approved route patterns) — **NEVER serializing `allowPaths`, `allowQueryParams`, `allowFragments`, `denyPatterns`, or `sameview/testing`**!
    - **Recording-Free Standalone Execution (`test.use`, Piped Subprocess Isolation, & Closed `StandaloneIpcResultV1`):** Emitted `.spec.ts` declares **`test.use({ trace: "off", screenshot: "off", video: "off" })`** at file top AND spawns **ONE isolated Node library-mode `playwright@1.66.0` child runner controller** (`stdio: ["pipe", "pipe", "pipe"]`, bounded JSON IPC request & result frames `<= 1 MiB`, drained/discarded `stderr`, bounded `subprocessTimeoutMs` with the same OS-enforced descendant containment & exit confirmation (`killAndAwaitChildTree`: Win32 Job Object / Linux subreaper + `SAMEVIEW_CHILD_RUN_ID` `/proc` verification / macOS calling `process.kill(-pid, "SIGKILL")` AND iterating EVERY live enumerated PID matching `SAMEVIEW_CHILD_RUN_ID` calling `process.kill(markedPid, "SIGKILL")` in a loop until zero live `SAMEVIEW_CHILD_RUN_ID` PIDs remain) on **ALL abnormal terminations (timeout, abort, crash, premature exit, or invalid IPC)** ahead of result mapping, ZERO `sameview` imports, under `COLD_RUNTIME_PROFILE` with `chromiumSandbox: true`) accepting **`StandaloneIpcRequestV1`**. Child `stderr` and raw uncaught/subprocess errors never cross unscrubbed to parent test output: premature exit, crash, truncated/invalid/oversized IPC frame, timeout, or parent cancellation maps deterministically to `{ schemaVersion: "1.0", status: "FAIL", reason: "navigation_failed", expectedCount: null, actualCount: null, missingIds: null, extraIds: null, controlDiagnostics: [] }` (zero raw stdout/stderr/Chromium text!). Parent ALSO validates the returned bounded `StandaloneIpcResultV1` against its closed runtime schema AND ties returned IDs/control diagnostics back to the original `StandaloneIpcRequestV1` (`controlDiagnostics` keys/labels and `missingIds`/`extraIds` within `approvedObservedIds`) before presentation! Inside that isolated controller ONLY: fresh sender browser & anonymous recipient browser compare **BOTH** live runtime sender URL AND live recipient settled URL against `approvedReplayUrl` (verbatim `origin`, `pathname`, `remainingRawQueryWithPrefix` modulo `benignIgnoredQueryParams`, and `rawFragmentWithPrefix`) AND live `datasetRevision` privately without leaking raw URLs, `datasetRevision`, control values, or Chromium strings across IPC (`StandaloneIpcResultV1`, validated with `rejectExplicitUndefinedOwnKeysDeep`)! For `export-cold-mismatch-consumer`, `#119` was vetted by Core at export time inside `approvedObservedIds` (`["#104", "#108", "#119"]`), so `StandaloneIpcResultV1` cleanly emits closed approved `missingIds: ["#108"]`, `extraIds: ["#119"]` while `fixture-truth.spec.ts` directly verifies rendered DOM IDs; **control mismatches emit strictly `{ key, label, matched: false }` (`control_mismatch`) with ZERO raw values, and ANY novel unexpected live ID absent from `approvedObservedIds` forces `missingIds: null`, `extraIds: null`, `reason: "value_mismatch"`** with zero raw leaks!
    - **Regression Definition (`PASS` vs `MISMATCH`-origin, no reload):** `expectedComparison` snapshots **`acceptedSnapshot`** even on `MISMATCH` (`demo-deceptive-substitute`, etc.): running on an unfixed app exits `1` as a live zero-leak regression check, turning green (`PASS` `0`) once fixed. **`diagnoseStorageIllusion` reload is strictly Core/CLI and OUT OF SCOPE in standalone `.spec.ts` files.**
  - **Raw-Segment Literal Ancestry (POSIX + Windows Native Reparse/ACL), Single-FD Config Read, Under-Lock Identity Revalidation (`{ bigint: true }` on POSIX / Native `FileIdInfo` on Windows), `--out` Report Safety, & Complete CLI Outcome Table:**
    1. **Strict 4-Step Uncollapsed Preflight Order (`Step A -> Step D`), Platform Identity Primitives, & Filename Equivalence:**
       - **Platform File Identity Primitives:** On **POSIX**, every `lstat`/`stat`/`fd.stat` identity call passes `{ bigint: true }` comparing pure `bigint` fields (`nlink === 1n`, `dev: bigint`, `ino: bigint`, `uid === 0n || uid === BigInt(process.geteuid())`, `(mode & 0o022n) === 0n` — NEVER mixing `bigint` and `Number`!). On **Windows**, a lightweight native N-API/Win32 helper inspects open handles (`FILE_FLAG_OPEN_REPARSE_POINT` preflight handles + opened config/lock/temp handles) calling **`GetFileInformationByHandleEx(..., FileIdInfo)`** (`VolumeSerialNumber` + lossless 16-byte **`FILE_ID_128`**) + **`FileStandardInfo` (`NumberOfLinks`)** (falling back cleanly on legacy volumes without `FileIdInfo` to **`GetFileInformationByHandle` / `BY_HANDLE_FILE_INFORMATION`** 64-bit `FileIndex` + volume serial + `nNumberOfLinks`) plus **`GetFinalPathNameByHandleW`**, comparing lossless `{ volumeSerial, fileId128Or64, links: 1n }` tuples cleanly without relying on Node `fd.stat().ino`!
       - **Strict Linear CLI Pipeline (`Stage 1 -> Stage 6`) & Unified Config Trust (`Stage 1 -> Stage 2`):**
         - *Stage 1 / Step A (CLI Flag Mutual Exclusion, Ordinary-Namespace Validation, Normalization & Reserved Suffixes):* Validate mutually exclusive format flags (`--json`, `--markdown`, `--svg`: at most one accepted; invalid/conflicting flags abort pre-lock as `invalid_contract`, `cliExportStatus: "none"`, `cliReportStatus: "none"`, `exit 2`). Reject any raw CLI path argument (`<config-path>`, `--export-spec`, `--out`) containing literal `".."` or control/`<>\"|?*` characters; on **POSIX**, treat `/` as separator and classify relative paths vs `/` roots cleanly; on **Windows**, accept `/` and `\` uniformly, validate **ordinary directory-entry namespace** FIRST by rejecting device/extended-length prefixes (`\\.\`, `\\?\`, `\??\`), UNC shares (`\\server\...`), drive-relative paths (`^[A-Za-z]:(?![\\/])`), **NTFS Alternate Data Streams** (`:` anywhere outside single leading `^[A-Za-z]:`), and trailing directory slashes (`""` leaf), classify whether the raw path is **rooted** (`^[A-Za-z]:[\\/]`) vs **relative**, reject reserved DOS device basenames (`CON`, `CONIN$`, `CONOUT$`, `PRN`, `AUX`, `NUL`, `COM1..9`, `COM¹..³` (`\u00b9`/`\u00b2`/`\u00b3`), `LPT1..9`, `LPT¹..³`, with or without extensions); across segments, reject any `".."` or final leaf `"."` (`rawLeaf === "."`), preserve non-final relative `seg === "."` directory segments untouched, strip Win32 trailing `.` and `' '` (`replace(/[. ]+$/u, "")`) on every non-`"."` segment BEFORE re-checking empty segments, DOS names, `".."`, and case-insensitive `.sameview.lock` / `.tmp` suffixes on `--export-spec` or `--out` (`EXPORT_TARGET_REJECTED`).
         - *Stage 1 / Step B (Uncollapsed Literal Ancestry & Leaf Verification):* Walk **ONLY raw CLI arg segments from filesystem root down when rooted/absolute, OR walk `process.cwd()` literal segments FIRST followed by raw arg segments ONLY when relative — NEVER validating an unrelated untrusted CWD when an absolute CLI path resides cleanly on a trusted volume/root — BEFORE `realpath`**:
           - **POSIX (Linux + Darwin):** Reject EVERY symlink segment before resolution; enforce **`uid === 0n || uid === BigInt(process.geteuid())`** AND blanket **`(lstat.mode & 0o022n) === 0n`** across **ALL POSIX ancestors (sticky AND non-sticky, root-owned AND user-owned — banning root `0o1777n` AND user `0o41777n` sticky ancestors completely, even above private `0o700n` subdirs!)**; on **macOS (`process.platform === "darwin"`)**, ALSO inspect BSD extended ACLs via **`acl_get_link_np(..., ACL_TYPE_EXTENDED)`** across every ancestor and leaf, **permitting `NULL` ONLY when `errno === ENOENT` (no ACL on verified existing file/dir) and failing closed immediately on ANY non-`ENOENT` error**, rejecting any ACL granting write, append, add-file/subdir, delete, delete-child, write-attr/extattr/security, or change-owner rights to any untrusted non-root/non-euid principal (`EXPORT_TARGET_REJECTED`); inspect `lstat(canonTarget, { bigint: true })` permitting ONLY missing `ENOENT` in trusted dir OR regular `nlink === 1n` files passing trusted owner, `(mode & 0o022n) === 0n`, and (on Darwin) extended-ACL check (enforced across `<config-path>`, existing regular `--export-spec`, AND existing regular `--out` leaves preflight & under lock!); reject symlinks, dirs/`!isFile()`, `nlink !== 1n`, untrusted existing leaves, or `EACCES`/`ELOOP`.
           - **Windows (`Win32 Trusted Volume Profile`):** Inspect native **`FILE_ATTRIBUTE_REPARSE_POINT` (`0x0400`)** across every walked ancestor, target, temp, and lock path, AND enforce the uniform **Windows NTFS trust predicate** identically across every ancestor, `<config-path>`, AND existing regular `--export-spec`/`--out` leaves (preflight AND open handles under held lock!): (1) reject absent DACLs (`daclPresent: false`), explicit null DACLs (`daclPresent: true, dacl: null`), OR unreadable DACLs BEFORE inspecting ACEs; (2) require trusted owner SID (current user SID, `BUILTIN\Administrators`, or `NT AUTHORITY\SYSTEM`); (3) inspect EVERY ACE — **fail closed UNCONDITIONALLY on ANY non-standard allow-capable/callback/unknown ACE type (`ACCESS_ALLOWED_CALLBACK_ACE_TYPE`, `ACCESS_ALLOWED_CALLBACK_OBJECT_ACE_TYPE`, `ACCESS_ALLOWED_OBJECT_ACE_TYPE`, etc.) unless harmless non-granting standard deny/audit ACE**; (4) on standard `ACCESS_ALLOWED_ACE_TYPE`, evaluate **strictly effective entries active on the object itself (`!(AceFlags & INHERIT_ONLY_ACE)`)** (permitting pure `INHERIT_ONLY_ACE` entries cleanly!), forbidding ANY untrusted SID holding `FILE_WRITE_DATA`, `FILE_APPEND_DATA`, `FILE_WRITE_EA`, `FILE_WRITE_ATTRIBUTES`, **`FILE_DELETE_CHILD` (`0x0040`)**, `DELETE`, `WRITE_DAC`, `WRITE_OWNER`, `GENERIC_WRITE`, `GENERIC_ALL`, or `MAXIMUM_ALLOWED`! Positive Win32 CI/dev runs provision a hardened NTFS **`Win32 Trusted Volume Profile`** (`X:\` granting `SYSTEM`, `Administrators`, current user SID only from root down), while default `F:\` (`Authenticated Users:(M)`) and `C:\` (`Authenticated Users:(AD)`) are covered as separate negative controls.
         - *Stage 1 / Step C & D (Sibling Lock Path Generation & Pairwise Cross-Platform Alias Rejection):* Derive `${exportSpec}.sameview.lock` and `${outReport}.sameview.lock` from normalized parents/leaves for provided args, then reject ANY pairwise collision across `{ <canonConfig>, --export-spec, --out, exportLock, outLock }` using existing native identity (`bigint` `{ dev, ino }` on POSIX / lossless native FileId on Windows) OR same verified parent + **OS-native filename equivalence (Windows `GetFinalPathNameByHandleW` on existing paths + `CompareStringOrdinal` ignore-case + Win32 trailing dot/space trimming + rejecting absent `~\d+` 8.3 short-name aliases and unprovable non-ASCII sibling leaves; Darwin APFS ALWAYS enforces NFC/NFD normalization-equivalence across siblings even on case-sensitive APFS volumes alongside case-folding whenever `_PC_CASE_SENSITIVE` is false or unavailable; Linux `ioctl(parentFd, FS_IOC_GETFLAGS)` checking `FS_CASEFOLD_FL` (`0x40000000`) paired with `statfs` verifying a known byte-sensitive filesystem (`ext4`/`xfs`/`btrfs`/`tmpfs`) — ONLY when BOTH filesystem type is verified byte-sensitive AND `(flags & FS_CASEFOLD_FL) === 0` is parent dir treated as byte-sensitive; whenever `(flags & FS_CASEFOLD_FL) !== 0`, `ENOTTY`/ioctl fails, OR filesystem type is unverified/unsupported, apply ASCII + Unicode NFC/NFD case-folding across absent sibling leaves AND reject unprovable colliding/non-ASCII absent sibling leaves pre-lock as `EXPORT_TARGET_REJECTED`)**!
         - **Stage 1 Rejection Disposition:** Any Stage 1 trust/namespace/alias/suffix/`nlink`/`missing-config-ancestor`/non-regular-config failure aborts BEFORE opening config or acquiring locks (`verdict: "INCOMPLETE"`, `reasonCode: "invalid_contract"`, `exit 2`): assign `EXPORT_TARGET_REJECTED` (`"failed"`, strictly redacted `"<redacted-export-target>"` / `"<redacted-report-target>"`) ONLY to the specific failing/aliased output flag(s) (`cliExportStatus: "failed"` + `EXPORT_FAILED` if `--export-spec` failed or collided with `--out`; `cliExportStatus: "none"` on isolated `--out` or config-only failures; `cliReportStatus: "failed"` + `REPORT_FAILED` if `--out` failed or collided, else `"none"`). ONLY a Stage-1-verified `<canonConfig>` advances to Stage 2!
         - **Stage 2 (Pre-Lock Single-FD `<canonConfig>` Classification, Proof Modes, Read & Schema Parse):**
           - Closed discriminant `ConfigOutcome` always defines **`preRunReasonCode`** AND explicit **`configProofMode`**:
             - Clean `ENOENT` leaf under trusted ancestors (at preflight OR if `open()` hits post-preflight `ENOENT` disappearance!) -> `{ kind: "missing_leaf", configProofMode: "missing_leaf", preRunReasonCode: "config_load_failed" }` (no handle held; permits Stage 3 stale export cleanup!)
             - Metadata-trusted `<canonConfig>` opened ONCE (POSIX `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`; Windows `"r"`), unconditionally closing `fd` inside `try/finally`: if `open()` rejects with `ELOOP`/`ENOTDIR`/`EISDIR` -> immediate **`invalid_contract`** abort (`cliExportStatus: "none"`, `cliReportStatus: "none"`, `exit 2`); if `open()` rejects `ENOENT` -> `missing_leaf` above; if `open()` rejects `EACCES`/`EIO`/`EMFILE`/`ENFILE` -> `{ kind: "load_failed", configProofMode: "metadata_unopened", configFileId: stage1PreflightId, preRunReasonCode: "config_load_failed" }`; once open, verify `fd.stat({ bigint: true })` (+ Darwin `acl_get_fd_np(..., ACL_TYPE_EXTENDED)` failing closed on any `NULL` except `errno === ENOENT`) / Win32 handle effective ACL + `FileIdInfo`/`GetFinalPathNameByHandleW` (`!isFile()`, `nlink !== 1n`, untrusted UID/ACL/`0o022n`, or alias shift -> close without reading bytes and abort **`invalid_contract`**, keeping unacquired export untouched!). On valid handle, call `fd.readFile()` (`EACCES`/`EIO`/`EMFILE`/`ENFILE` or JSON parse fault -> `{ kind: "load_failed", configProofMode: "opened_handle", openedMeta, preRunReasonCode: "config_load_failed" }`; schema/contract violation -> `{ kind: "contract_invalid", configProofMode: "opened_handle", openedMeta, preRunReasonCode: "invalid_contract" }`; else `{ kind: "valid", configProofMode: "opened_handle", openedMeta, preRunReasonCode: "invalid_contract", contract }`).
         - **Stage 3 (`--export-spec` Lock Acquisition if Requested; Bypass cleanly to Stage 4 -> Stage 6 when `--export-spec` Omitted!):**
           - **If `--export-spec` IS NOT requested (report-only `--out` or stdout-only):** On `configOutcome.kind !== "valid"`, abort immediately WITHOUT touching `--out` (`verdict: "INCOMPLETE"`, `reasonCode: configOutcome.preRunReasonCode`, `cliExportStatus: "none"`, `cliReportStatus: "none"`, `exit 2`); on `configOutcome.kind === "valid"`, skip Stage 3/5 directly to Stage 4 -> Stage 6 (`--out` if requested)!
           - **If `--export-spec` IS requested:** Acquire `<exportSpec>.sameview.lock`: `EEXIST` -> `cliExportStatus: "failed"`, `cliExportError: { code: "EXPORT_LOCK_CONFLICT", target: "<redacted-export-target>" }`, `cliReportStatus: "none"`, `verdict: "INCOMPLETE"`, `reasonCode: configOutcome.preRunReasonCode`, `EXPORT_FAILED`, `exit 2`; `EACCES`/`EROFS`/`EIO`/`EMFILE`/`ENFILE`/`ENOSPC`/`EDQUOT` -> `verdict: "INCOMPLETE"`, `reasonCode: configOutcome.preRunReasonCode`, `cliExportStatus: "failed"` (`EXPORT_WRITE_FAILED`, `target: toSafeCliTarget(...)`), `EXPORT_FAILED`, `exit 2`.
           - Under held `<exportSpec>.sameview.lock`, re-verify ancestry, `<canonConfig>` strictly by **`configOutcome.configProofMode`** (`opened_handle`: re-stat/re-open confirming `openedMeta` lossless identity & handle trust; `metadata_unopened`: re-run Stage 1 non-symlink/non-reparse metadata trust check expecting no open handle AND require `underLockFileId === configOutcome.configFileId` BEFORE stale-export disposition (on mismatch, release own lock, abort `invalid_contract`, and leave stale export untouched!); `missing_leaf`: re-confirm trusted ancestry + still `ENOENT` via `lstat`/Win32!), AND `<exportSpec>` `lockedTargetBaseline` (shift/alias/`nlink !== 1n`/bad ACL -> release own lock cleanly and emit `invalid_contract` + `EXPORT_TARGET_REJECTED` (`"<redacted-export-target>"`), or `EXPORT_UNLINK_FAILED` on unlock fault). If `configOutcome.kind !== "valid"`, unlink any verified stale regular `<exportSpec>` (re-checking `lockedTargetBaseline` right before `unlink`), release own lock cleanly, emit `INCOMPLETE` (`configOutcome.preRunReasonCode`), **`cliExportStatus: "withheld"`** (`cliReportStatus: "none"`, skipping Stage 6 `--out`), `exit 2`.
           - On `configOutcome.kind === "valid"`: execute Stage 4 browser run -> **Stage 5** (if `--export-spec` requested: re-verify `lockedTargetBaseline` on `--export-spec` right before atomic `rename` OR withheld stale-target `unlink`, emitting `EXPORT_TARGET_REJECTED` `"<redacted-export-target>"` + clean temp removal + preserve Stage 4 `verdict`/`reasonCode` & continue to Stage 6 `--out` + `exit 2`; or `EACCES`/`EROFS`/`EIO`/`EMFILE`/`ENFILE`/`ENOSPC`/`EDQUOT` -> `EXPORT_WRITE_FAILED` / `EXPORT_UNLINK_FAILED`, releasing own export lock) -> **Stage 6** post-run `--out` lock (covers `cliExportStatus` `"none"`, `"withheld"`, `"published"`, and `"failed"`; `EEXIST` `EXPORT_LOCK_CONFLICT` `"<redacted-report-target>"` / `EACCES`-`EROFS`-`EIO`-`EMFILE`-`ENFILE`-`ENOSPC`-`EDQUOT` `EXPORT_WRITE_FAILED` / under-lock shift `EXPORT_TARGET_REJECTED` `"<redacted-report-target>"` / `EXPORT_UNLINK_FAILED`, preserving completed Stage 4 `verdict` + exact Stage 5 `cliExportStatus` while forcing `exit 2`)!
    2. **Platform-Explicit Single-FD Config Load, Lock Acquisition, Under-Lock Revalidation, & Trust Assumption Boundary:**
       - **Platform-Explicit Single-FD Config Load:**
         - **POSIX (Linux + Darwin):** Open `<canonConfig>` ONCE via **`fs.promises.open(canonConfig, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)`** (preventing FIFO hangs; closed unconditionally in `finally`!), inspect `fd.stat({ bigint: true })` (`isFile()`, `nlink === 1n`, `uid === 0n || uid === BigInt(process.geteuid())`, `(mode & 0o022n) === 0n`, `bigint` `{ dev, ino }`, non-alias) PLUS (on Darwin) **`acl_get_fd_np(fd, ACL_TYPE_EXTENDED)`** (permitting `NULL` ONLY when `errno === ENOENT`, failing closed on any other lookup failure and rejecting untrusted write/delete/chown ACEs), closing cleanly before reading if invalid (`invalid_contract`), else read bytes strictly via `fd.readFile()` (`open()` `ENOENT` -> `missing_leaf`; `open()` `EACCES`/`EIO`/`EMFILE`/`ENFILE` -> `metadata_unopened` `config_load_failed`; `fd.readFile()` `EACCES`/`EIO`/`EMFILE`/`ENFILE` -> `opened_handle` `config_load_failed`).
         - **Windows:** Open `<canonConfig>` ONCE via `fs.promises.open(canonConfig, "r")` (closed unconditionally in `finally`), re-verify `fd.stat({ bigint: true }).isFile()`, **`GetFileInformationByHandleEx(..., FileIdInfo)` + `FileStandardInfo` (`NumberOfLinks === 1n`) (or legacy `BY_HANDLE_FILE_INFORMATION` 64-bit fallback)**, **`GetFinalPathNameByHandleW`**, `!FILE_ATTRIBUTE_REPARSE_POINT`, and exact present non-null effective (`!(AceFlags & INHERIT_ONLY_ACE)` + unsupported-ACE fail-closed) handle owner/DACL predicate on that handle BEFORE `fd.readFile()` (`open()` `ENOENT` -> `missing_leaf`; `open()` `EACCES`/`EIO`/`EMFILE`/`ENFILE` -> `metadata_unopened` `config_load_failed`; `fd.readFile()` `EACCES`/`EIO`/`EMFILE`/`ENFILE` -> `opened_handle` `config_load_failed`).
       - **Lock Creation With Nonce, Platform-Explicit Temp Creation & Under-Lock Revalidation:** Claim `<canonTarget>.sameview.lock` with write permission to store and verify the lock nonce (`O_CREAT | O_EXCL | O_RDWR | O_NOFOLLOW` mode `0o600` on POSIX -> check `fd.stat({ bigint: true })` + Darwin ACL + `write`/`fsync` nonce; Windows `CreateFileW` `CREATE_NEW` + `GENERIC_READ | GENERIC_WRITE` + owner-only present non-null DACL security descriptor + write/`FlushFileBuffers` nonce + native FileId check). **Immediately UNDER held lock**, re-run trusted ancestry, re-check config by `configProofMode` (`opened_handle`: verify `openedMeta` lossless identity & handle trust; `metadata_unopened`: re-run Stage 1 non-symlink/non-reparse metadata check expecting no open handle AND verifying under-lock file identity `=== configOutcome.configFileId` BEFORE any stale-export disposition (if mismatched, abort `invalid_contract` leaving stale exports untouched!); `missing_leaf`), and re-verify `<canonTarget>` baseline (`lockedTargetBaseline` including existing regular leaf `(mode & 0o022n) === 0n` & Darwin ACLs / Windows present non-null effective DACL & lossless FileId / `bigint` `{ dev, ino, nlink: 1n }`): if exclusive lock creation succeeds and nonce write/`fsync` fails, verify the still-open exclusive-create lock handle against the lock path BEFORE cleanup unlink (if handle-to-path identity cannot be proved or cleanup unlink fails, return `EXPORT_UNLINK_FAILED` without unlinking an unverified file)! if `<canonTarget>` shifted identity, gained `nlink !== 1n`, changed type, or failed leaf permissions -> mark `EXPORT_TARGET_REJECTED`, release ONLY our own lock (verifying own lock `bigint` `{ dev, ino }` / native FileId + written nonce; foreign target untouched), and exit `2`! On writes (`--export-spec` OR `--out`): create unique temp (**POSIX `0o600`** verified via `fd.stat({ bigint: true })` + empty Darwin untrusted ACLs; **Windows native owner-only security descriptor / explicit present non-null NTFS DACL**), `fd.sync()`, verify temp path vs open handle lossless identity + `!reparse`/owner-only ACL, re-verify `canonTarget` matches `lockedTargetBaseline` BEFORE `rename` (or BEFORE unlinking verified pre-existing regular target on withheld/`INCOMPLETE`, emitting Stage 5/6 `EXPORT_TARGET_REJECTED` if shifted at that final check!), track `ownerPerformedTargetTransition`, and unlock `<canonTarget>.sameview.lock` verifying own lock identity + nonce token!
       - **Explicit Trust & Concurrency Boundary:** Standard Node `fs` lacks kernel `openat`/`unlinkat(dirfd)`/`renameat2` directory-fd syscalls. POSIX mode/ownership checks (Linux/POSIX.1e modes + Darwin `acl_get_link_np`/`acl_get_fd_np` extended ACLs: `uid === 0n || uid === BigInt(process.geteuid())` AND `(mode & 0o022n) === 0n` across ALL walked ancestors including root-owned and user-owned sticky directories) and Windows present non-null effective owner/DACL checks exclude **unprivileged third-party users** (not same-UID processes running under the trusted owner identity itself), while cooperative `<canonTarget>.sameview.lock` synchronizes concurrent SameView CLI writers; post-lock identity checks detect shifts between preflight and lock acquisition assuming no privileged or same-UID external writer races inside trusted owner directories.
    3. **Execution Order, `stdout` vs `--out` Format Bytes, `toSafeCliTarget`, `--out` Report Writes, & Complete Authoritative CLI Outcome Table:**
       - **`stdout` & `--out` Bytes Contract:** `--json`, `--markdown`, and `--svg` are mutually exclusive; omitting all three defaults to JSON. Whenever **`--out <report-path>` IS passed** (with `--json` default, `--markdown`, OR `--svg`), `--out` writes the selected formatted bytes (`JSON`, sanitized UTF-8 Markdown, or valid XML 1.0 UTF-8 SVG) cleanly in Stage 6 AND **`stdout` ALWAYS emits `CliCheckOutputV1` JSON** cleanly (`exit 0`/`1`/`2`); when **`--out` is OMITTED**, `stdout` emits formatted UTF-8 `CliCheckOutputV1` JSON (default / `--json`), sanitized UTF-8 Markdown (`--markdown`), or XML 1.0 SVG (`--svg`)!
       - `toSafeCliTarget`: applies ONLY to `EXPORT_WRITE_FAILED` and `EXPORT_UNLINK_FAILED`, emitting `path.basename(canonTarget)` iff `PublicSafePolicy` loaded cleanly in Stage 2 (`configOutcome.kind === "valid"`), `publishableExportBasenames` contains exact basename (`^[A-Za-z0-9._-]+$`), AND `!matchesDeny(basename)`; **`EXPORT_TARGET_REJECTED` and `EXPORT_LOCK_CONFLICT` ALWAYS redact unconditionally to `"<redacted-export-target>"` / `"<redacted-report-target>"`** (and pre-load Stage 1/2 `EXPORT_TARGET_REJECTED` has zero dependency on unloaded config)!
       - **Deterministic Single-Line Stderr Envelopes (At Most ONE Aggregated Line Per Failed Flag):** `--export-spec` failures emit ONE single-line `EXPORT_FAILED code=<CliFailureCode> target="<redacted-or-approved>" detail="<summary>"`; `--out` failures emit ONE single-line **`REPORT_FAILED code=<CliFailureCode> target="<redacted-or-approved>" detail="<summary>"`** (using exact `detail="failed unlink path may remain on disk"` once per failed flag cleanly for BOTH single and multiple unlink faults — e.g., when temp unlink and lock unlink both fail on `--export-spec`, emit ONE `EXPORT_FAILED` line with `detail="failed unlink path may remain on disk"`, ordered `EXPORT_FAILED` before `REPORT_FAILED` when both flags fail!).
       - **Independent `--out <report-path>` Tracking & Pairwise Alias Rule:** When `--out` collides with **`--export-spec`** (including generated `.sameview.lock` and OS-native equivalent absent leaves like `Result.ts` vs `result.ts`), **BOTH** colliding arguments reject at Stage 1 preflight with `EXPORT_TARGET_REJECTED` (`cliExportStatus: "failed"`, `cliReportStatus: "failed"`, both `EXPORT_FAILED` & `REPORT_FAILED` on stderr, `exit 2`). An **isolated** `--out` preflight rejection (untrusted `--out` dir/leaf, `nlink !== 1n`, `--out` aliasing `<config-path>` without involving `--export-spec`) aborts pre-run with `INCOMPLETE invalid_contract`, **`cliExportStatus: "none"`** (no `cliExportError`), `cliReportStatus: "failed"`, `REPORT_FAILED`, `exit 2`! For valid preflight `--out` paths, `--out` runs in Stage 6 under matching sibling lock (`.sameview.lock`/`.tmp`) + platform-explicit temp+rename + under-lock leaf ACL checks AFTER Stage 4 verdict and Stage 5 `--export-spec` disposition (`"none"`, `"withheld"`, `"published"`, or `"failed"`), populating `cliReportStatus` / `cliReportError` **independently of `cliExportStatus`/`cliExportError`** and forcing `exit 2` on failure!

       | CLI Scenario & Exact Owned-Path Disposition | `verdict` | `reasonCode` | `cliExportStatus` | `cliExportError` | `cliReportStatus` / `cliReportError` | `stderr` | Exit |
       |---|---|---|---|---|---|---|---|
       | Clean run (`--export-spec` published iff `--export-spec` passed + `exportAvailable: true` + clean Stage 5; withheld iff `--export-spec` passed + `!exportAvailable` + clean Stage 3/5 stale unlink/unlock; optional `--out` written/none) | `"PASS"` / `"MISMATCH"` / `"INCOMPLETE"` | `null` / matched code | `"none"` / `"published"` / `"withheld"` | Omitted (`cliExportError?: never`) | `"none"` or `"written"` (no `cliReportError`) | Empty | `0` / `1` / `2` |
       | Stage 1 preflight (`".."` / conflicting format flags / Windows ADS-device-UNC-DOS-console-superscript-drive-rel / untrusted-ancestry-or-leaf / writable `1777` sticky dir / Darwin untrusted or non-`ENOENT` ACL / reparse / absent-or-null-or-unreadable-or-effective-untrusted-or-callback Windows ACL / `nlink !== 1n` / missing-config-ancestor / suffix after Windows trim / alias incl. Linux `FS_CASEFOLD_FL` & pairwise `--export-spec`+`--out` collision) OR Stage 2 config handle trust fault | `"INCOMPLETE"` | `"invalid_contract"` | `"failed"` (iff `--export-spec` rejected or pairwise `--export-spec`+`--out` alias) or `"none"` (isolated `--out` / config-only / format-flag failure) | `{ code: "EXPORT_TARGET_REJECTED", target: "<redacted-export-target>" }` (iff export rejected/aliased; else omitted) | `"failed"` / `{ code: "EXPORT_TARGET_REJECTED", target: "<redacted-report-target>" }` (iff `--out` rejected/aliased; else `"none"`) | `EXPORT_FAILED ...` and/or `REPORT_FAILED ...` (1 line per rejected output flag) | `2` |
       | Stage 6 post-run `--out` post-lock identity or ACL shift (`EXPORT_TARGET_REJECTED`) / lock-open or write OS fault (`EACCES`/`EROFS`/`EIO`/`EMFILE`/`ENFILE`/`ENOSPC`/`EDQUOT` -> `EXPORT_WRITE_FAILED`) / `--out` lock conflict (`EEXIST` -> `EXPORT_LOCK_CONFLICT`) / `--out` unlink failure (`EXPORT_UNLINK_FAILED` winning unlock precedence; preserving Stage 5 `cliExportStatus`: `"none"`/`"withheld"`/`"published"`/`"failed"`) | Preserves completed `verdict` (`PASS`/`MISMATCH`/`INCOMPLETE`) | Preserved code / `null` | Preserved (`"none"`/`"published"`/`"withheld"`/`"failed"`) | Preserved (or omitted) | `"failed"` / `{ code, target }` (`EXPORT_TARGET_REJECTED` & `EXPORT_LOCK_CONFLICT` always `"<redacted-report-target>"`; `EXPORT_WRITE_FAILED`/`EXPORT_UNLINK_FAILED` use `toSafeCliTarget`) | `REPORT_FAILED ...` (plus `EXPORT_FAILED ...` ahead of it if export also failed) | `2` |
       | Stage 3 under-lock (`--export-spec` or `configProofMode`) OR **Stage 5 pre-rename / pre-unlink `lockedTargetBaseline` shift** (`--export-spec` identity/alias/`nlink !== 1n`/ACL shift) where temp cleans & own lock releases cleanly (foreign target untouched) | Stage 3: `"INCOMPLETE"` / Stage 5: preserves completed Stage 4 `verdict` (`PASS`/`MISMATCH`/`INCOMPLETE`) | Stage 3: `"invalid_contract"` / Stage 5: preserved Stage 4 `reasonCode` | `"failed"` | `{ code: "EXPORT_TARGET_REJECTED", target: "<redacted-export-target>" }` | Stage 3: `"none"` / Stage 5: runs Stage 6 `--out` (`"none"`/`"written"`/`"failed"`) | `EXPORT_FAILED ...` (+ `REPORT_FAILED ...` if Stage 6 `--out` also failed) | `2` |
       | Any Stage 3/5/6 `--export-spec`/`--out` owned `unlink` failure on target, temp, or own `.sameview.lock` (`EXPORT_UNLINK_FAILED` wins precedence over `EXPORT_TARGET_REJECTED` & `EXPORT_WRITE_FAILED`; **failed unlink path may remain on disk**) | Stage 5/6: preserves Stage 4 `verdict`/`reasonCode`; Stage 3: `"invalid_contract"` if under-lock validation failed ahead of unlock fault, else `configOutcome.preRunReasonCode` | Preserved precedence code / `null` | `"failed"` (if export faulted) or preserved | `{ code: "EXPORT_UNLINK_FAILED", target: toSafeCliTarget }` (if export faulted) | Matches `--out` (`"none"`/`"written"`/`"failed"` with `EXPORT_UNLINK_FAILED`) | `EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="<toSafeCliTarget>" detail="failed unlink path may remain on disk"` and/or `REPORT_FAILED code=EXPORT_UNLINK_FAILED target="<toSafeCliTarget>" detail="failed unlink path may remain on disk"` (max 1 line per failed flag) | `2` |
       | Stage 3 `--export-spec` lock conflict (`EEXIST` acquiring export lock; active lock & existing target untouched) | `"INCOMPLETE"` | `configOutcome.preRunReasonCode` (`"invalid_contract"` on Stage 2 valid/schema-bad config; `"config_load_failed"` on `ENOENT` leaf / malformed / unreadable config) | `"failed"` | `{ code: "EXPORT_LOCK_CONFLICT", target: "<redacted-export-target>" }` | `"none"` (aborted pre-run) | Single-line `EXPORT_FAILED ...` | `2` |
       | Stage 3 pre-run `--export-spec` lock-open OS fault (`EACCES`/`EROFS`/`EIO`/`EMFILE`/`ENFILE`/`ENOSPC`/`EDQUOT`) OR Stage 5 completed export write/rename fault (`EACCES`/`EROFS`/`EIO`/`EMFILE`/`ENFILE`/`ENOSPC`/`EDQUOT`) with clean cleanup | Stage 3: `"INCOMPLETE"` / Stage 5: preserves completed `verdict` | Stage 3: `configOutcome.preRunReasonCode` (`"invalid_contract"` or `"config_load_failed"`) / Stage 5: preserved verdict `reasonCode` | `"failed"` | `{ code: "EXPORT_WRITE_FAILED", target: toSafeCliTarget }` | Stage 3: `"none"` / Stage 5: runs Stage 6 `--out` (`"none"`/`"written"`/`"failed"`) | `EXPORT_FAILED ...` (+ `REPORT_FAILED ...` if Stage 6 `--out` also failed) | `2` |

---

### Decision 4: Closed Demo CI Evidence Manifest & Frozen Oracle Manifest (105 Case IDs; 30 Clean `retries: 0` Runs per ID; Single Asserted Terminal Outcome per Row)

**Key-Bound CI Evidence Manifest Schema (`public/ci-evidence/manifest.json` -> `CiEvidenceManifestV1`):**
```ts
export type DemoVariantKey = "fixed" | "broken" | "deceptive-substitute" | "deceptive-unfiltered" | "storage-illusion";

export interface CiEvidenceVariantEntryV1<K extends DemoVariantKey> {
  expectedVerdict: K extends "fixed" ? "PASS" : "MISMATCH"; // strictly bound per enclosing key!
  reportJsonPath: `/ci-evidence/reports/${K}.json`;         // strictly bound to enclosing key K
  reportSha256: string;                                     // lowercase 64-hex SHA-256 of exact bytes
  screenshotPath: `/ci-evidence/screenshots/${K}.png`;      // strictly bound to enclosing key K
  screenshotSha256: string;
}

export interface CiEvidenceManifestV1 {
  schemaVersion: "1.0";
  commitSha: string;          // equals NEXT_PUBLIC_EXPECTED_COMMIT_SHA
  fixtureVersion: string;     // equals NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION
  variants: { [K in DemoVariantKey]: CiEvidenceVariantEntryV1<K> }; // closed key-bound schema (`z.strictObject`)
}
```
- **CI Producer Order, Same-Origin Redirect-Free Validation, Exact Byte Rendering, Structural Variant Provenance & Trust Boundary:** Protected CI runs the 5 demo fixtures against the candidate tarball -> computes exact artifact SHA-256 byte digests -> writes `/ci-evidence/manifest.json` (`CiEvidenceManifestV1` checked via `rejectExplicitUndefinedOwnKeysDeep`) + copies artifacts into `apps/demo/public/ci-evidence/` -> runs `next build` with pinned `NEXT_PUBLIC_EXPECTED_COMMIT_SHA` & `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`. Viewer fetches `/ci-evidence/manifest.json` and every artifact (JSON + PNG) strictly with **`fetch(url, { redirect: "error", cache: "no-store" })`** enforcing **`response.ok && response.redirected === false && new URL(response.url).origin === location.origin`**, validates enclosing key-bound paths (`reportJsonPath` & `screenshotPath`) + `expectedVerdict` + exact 5-key closure, computes WebCrypto SHA-256 over fetched exact JSON & PNG bytes, validates the **FULL closed `FidelityReportV1` schema (`parseFidelityReportV1` via `rejectExplicitUndefinedOwnKeysDeep` + `z.strictObject` + `.superRefine`)**, asserts **`parsedReport.verdict === variantEntry.expectedVerdict`**, enforces **`verifyVariantReport(variantKey, parsedReport)`** against Decision 1's exact pinned public assignee values, ordered ID arrays, diff arrays, counts, `orderMismatch`, and `reloadDiagnostic` shape (`fixed`: `PASS`, `assignee` `sender === "priya" && recipient === "priya"`, `senderIds: ["#104","#108"]`, `recipientIds: ["#104","#108"]`, `missingIds: []`, `extraIds: []`, `orderMismatch: false`, `!reloadDiagnostic`; `broken`: `MISMATCH`, `assignee` `sender === "priya" && recipient === "anyone"`, `senderIds: ["#104","#108"]`, `recipientIds: ["#102","#104","#108","#111","#114","#119","#122"]`, `missingIds: []`, `extraIds: ["#102","#111","#114","#119","#122"]`, `orderMismatch: false`, `!reloadDiagnostic`; `deceptive-substitute`: `MISMATCH`, `assignee` `matched: true` (`"priya"`), `senderIds: ["#104","#108"]`, `recipientIds: ["#104","#119"]`, `missingIds: ["#108"]`, `extraIds: ["#119"]`, `orderMismatch: false`, `!reloadDiagnostic`; `deceptive-unfiltered`: `MISMATCH`, `assignee` `matched: true` (`"priya"`), `senderIds: ["#104","#108"]`, `recipientIds: ["#102","#104","#108","#111","#114","#119","#122"]`, `missingIds: []`, `extraIds: ["#102","#111","#114","#119","#122"]`, `orderMismatch: false`, `!reloadDiagnostic`; `storage-illusion`: `MISMATCH`, `assignee` `sender === "priya" && recipient === "anyone"` (`matched: false`), `senderIds: ["#104","#108"]`, `recipientIds: ["#102","#104","#108","#111","#114","#119","#122"]`, `missingIds: []`, `extraIds: ["#102","#111","#114","#119","#122"]`, `orderMismatch: false`, `reloadDiagnostic?.reloadVerdict === "PASS" && reloadDiagnostic.storageIllusionSuspected === true`), AND decodes the **SHA-256-verified PNG bytes** cleanly (verifying PNG signature/decoding via `createImageBitmap` BEFORE granting the verified badge) and renders via **`Blob` ObjectURL** (never asynchronously refetching `<img>`!), running positive verification FIRST (`demo-ci-positive-valid` Gate prerequisite) and mounting single-mutation negative manifests + withheld `404` artifact + missing-key / tampered-screenshot / wrong-IDs-in-`deceptive-unfiltered` / invalid-PNG-bytes / manifest-redirect / `wrong-variant-same-verdict-payload` checks ahead of `../sameview-oracle/`. Trust boundary: because CI publishes static assets separately from client bundle env vars (enabling negative manifest tests against the built candidate), the verified badge certifies exact byte-digest, closed-schema, and pinned Decision 1 structural consistency against the origin's deployed `/ci-evidence/manifest.json` (protecting against stale-build, single-artifact, path-swap, or partial corruption while relying on protected CI hosting for manifest deployment integrity).

Decision 4 defines the **exact single-input/single-outcome Oracle Manifest** (`COLD_RUNTIME_PROFILE` inherited across every browser-backed case unless stated explicitly) partitioned cleanly between cold-installed `npm pack` consumer CLI/public-API/`sameview/testing`/standalone-`.spec.ts` checks and the CI-built/served `apps/demo` target on the SAME candidate commit SHA inside `cli-oracle.spec.ts`, required at **30 clean CI runs (`retries: 0`) per atomic `caseId`** before closing the Day 14 gate (postponing any mandatory `caseId` keeps the gate pending):

| Case ID | Input / Pinned Scenario | Exact Expected Outcome & Key Assertion |
|---|---|---|
| `noop-uncommitted` | Dead filter click keeps baseline `"7"` | `INCOMPLETE` (`readiness_timeout`, exit `2`) |
| `noop-committed-wrong` | Click commits `"7" -> "8"`, 7 unfiltered rows | `INCOMPLETE` (`sender_precondition_failed`, exit `2`) |
| `demo-broken` | Cold CLI `sameview check demo-broken.json` on pinned `broken` fixture (`select` drops `"priya"`->`"anyone"`, chip `"Anyone"`, 7 rows) | CLI `verdict:"MISMATCH"`, `assignee` (`sender:"priya"`, `recipient:"anyone"`), `count:2->7`, `extraIds:["#102","#111","#114","#119","#122"]`, `orderMismatch:false`, CLI exits `1` (offline `sameview demo` suite verified in focused regression) |
| `demo-fixed` | Cold CLI `sameview check demo-fixed.json` on pinned `fixed` fixture (`select` restores `"priya"`, chip `"Priya"`, `[#104, #108]`) | CLI `verdict:"PASS"`, `missingIds:[]`, `extraIds:[]`, `orderMismatch:false`, CLI exits `0` |
| `demo-deceptive-unfiltered` | Fresh open shows `"priya"` (chip `"Priya"`) + 7 rows | `MISMATCH` (exit `1`): `assignee` matched (`"priya"`), `count: 2->7`, `extraIds:["#102","#111","#114","#119","#122"]` |
| `demo-deceptive-substitute` | Fresh open shows `"priya"` (chip `"Priya"`) + `[#104, #119]` | `MISMATCH` (exit `1`): `count: 2->2`, `missingIds:["#108"]`, `extraIds:["#119"]`, `orderMismatch:false` |
| `order-swap` | `[#104, #108] -> [#108, #104]` (`assignee: "priya"`, unchanged count `2`) | `MISMATCH` (`1`, `missingIds:[]`, `extraIds:[]`, `orderMismatch:true`; 3-row mixed LCS invariance checked in `3.2` Vitest) |
| `storage-local` | `localStorage`-only unmodified-URL replay | Fresh `MISMATCH` (`1`), Reload `PASS` (`storageIllusionSuspected:true`) |
| `storage-session` | `sessionStorage`-only unmodified-URL replay | Fresh `MISMATCH` (`1`), Reload `PASS` (`storageIllusionSuspected:true`) |
| `reload-dataset-drift` | Post-mismatch reload hits changed `datasetRevision` | Primary `MISMATCH` (exit `1`) + `reloadVerdict:"INCOMPLETE"`, `reloadReason:"dataset_revision_changed"` |
| `reload-page-closed` | Post-mismatch reload closes tab mid-reload | Primary `MISMATCH` (exit `1`) + `reloadVerdict:"INCOMPLETE"`, `reloadReason:"page_closed"` |
| `url-benign-page1` | Cold CLI `sameview check url-benign-page1.json --json` on pinned `demo-fixed` contract with sender `?assignee=priya&page=1` vs recipient `/issues?assignee=priya` | `verdict:"PASS"` (exit `0`) with matched `priya` & `[#104, #108]` |
| `url-repeated-tags` | `?tag=urgent&tag=billing` drops `tags` to `["urgent"]`, rows `[#104,#108]` identical | `MISMATCH` (`1`, `tags` `multi` diff) |
| `url-fragment` | Approved contract (`allowPaths:["/issues"]`, `allowQueryParams:{assignee:["priya"]}`, `allowFragments:["lab?status=pending"]`) replays `#lab?status=pending` | `PASS` (exit `0`) with verbatim `#lab?status=pending` preserved in BOTH browser `page.url()` AND public JSON `requestedUrl`/`settledUrl` |
| `isolation-http-401` | Cold-installed public API (`captureCommitToken` + `expectShareable` inside Playwright Test worker obtaining `page` via `createGuardedSenderContext(browser, { storageState, extraHTTPHeaders, httpCredentials })` enforcing `serviceWorkers: "block"`) under `COLD_RUNTIME_PROFILE` targeting `HTTP 401 Basic` settled body lacking `results.container` (sender gets `200`) | Server counts strictly `1` recipient request with zero `Authorization`/`Cookie`/parent headers & zero retries; `expectShareable` throws sanitized `SameViewIncompleteError` (`reasonCode:"missing_route_container"`); Playwright test catches & asserts PASS (`runner exit 0`) |
| `auth-neg-authors` | Canonical `/authors` route | `PASS` (`0`), never `access_required` |
| `auth-neg-query-return` | Canonical `/issues?return=/login` | `PASS` (`0`), never `access_required` |
| `auth-neg-off-origin` | Non-canonical `https://auth/issues` | `INCOMPLETE` (`wrong_route`, exit `2`), never `access_required` |
| `cred-setup-blocked` | `setup.relativeUrl` contains `username:password` | `INCOMPLETE` (`invalid_contract`, exit `2`), 0 server requests |
| `setup-offorigin-blocked` | `setup.relativeUrl` resolves off-origin via `"//evil.test/issues"` | `INCOMPLETE` (`invalid_contract`, exit `2`), 0 setup server requests |
| `sender-post-snapshot-nav-race` | Cold-installed public API + `withTestingHooks({ onBeforeRecipientReplay })` navigates `senderPage` off-route right after `acceptedSnapshot` locks on `demo-fixed` | Library-mode subprocess replays frozen `acceptedSnapshot.settledUrl` (`?assignee=priya`) -> returns `PassReportV1` (`verdict:"PASS"`, `settledUrl` & `[#104,#108]` matched), `resetTestingHooks` runs cleanly (`runner exit 0`) |
| `redirect-multihop-blocked` | Cold CLI `sameview check redirect-multihop.json`: canonical replay `/start` returns `302 /hop1` -> `302 ${secondOrigin}/steal` against a controlled local instrumented second-origin HTTP server while CDP `Fetch` intercepts main-frame hops | Canonical server counts request to `/hop1` and **controlled `secondOrigin` server records `0` TCP requests to `/steal`** -> JSON `verdict:"INCOMPLETE"`, `reasonCode:"wrong_route"`, exit `2` |
| `cred-runtime-login-blocked` | Captured runtime `https://u:p@.../login` | `INCOMPLETE` (`wrong_route`, exit `2`) before `access_required` & 0 recipient requests |
| `ssr-hydration-wrong-row` | Initial SSR matches `[#104,#108]` before hydration swaps rows | `MISMATCH` (`1`) |
| `ssr-hydration-to-login` | Initial SSR matches `[#104,#108]` before hydration redirects to `/login` | `INCOMPLETE` (`access_required`, exit `2`) |
| `barrier-delayed-correct` | Held hydration barrier releases to valid `[#104, #108]` | `PASS` (`0`) |
| `barrier-delayed-wrong` | Held hydration barrier releases to wrong `[#104, #119]` | `MISMATCH` (`1`) |
| `barrier-never-settled` | Held barrier never clears `settledAttribute` within budget | `INCOMPLETE` (`readiness_timeout`, exit `2`) |
| `static-spa-timeout` | Uninstrumented static `data-ready="true"` click, no `commitTokenLocator` | `INCOMPLETE` (`readiness_timeout`, exit `2`) |
| `pending-unset-flag-modeB` | Mode B `pending:` revision + unsettled `settledAttribute` + unchanged token | `INCOMPLETE` (`unstable_render_revision`, exit `2`) |
| `modeA-pending-unset-flag` | Mode A declared `revisionLocator` stays `pending:` + unsettled `settledAttribute` + stuck token | `INCOMPLETE` (`unstable_render_revision`, exit `2`) rather than `readiness_timeout` |
| `modeB-single-docId-recover` | Mode B single same-URL reload mid-bracket shifts `docId` once, then stabilizes on valid committed revision | Retries cleanly inside budget -> `PASS` (`0`) |
| `modeB-sustained-docId-tear` | Mode B sustained same-URL reloads mid-bracket reuse revision `"r1"` & token `"7"` through deadline | Retries cleanly -> `INCOMPLETE` (`unstable_render_revision`, exit `2`) |
| `modeB-stable-then-sustained-tear` | Mode B captures stable unsettled bracket on doc1, then hits continuous `pre`/`post` `docId` shifts until deadline | Invalidates obsolete snapshot on `pre.docId` shift -> `INCOMPLETE` (`unstable_render_revision`, exit `2`), never stale `readiness_timeout` |
| `modeB-unsettled-then-offorigin` | Mode B captures stable unsettled read on `/issues`, then navigates off-origin alongside continuous tears | Live current main-frame URL wins -> `INCOMPLETE` (`wrong_route`, exit `2`), never stale `readiness_timeout` |
| `modeA-transient-context-recover` | Mode A isolated-world `Runtime.evaluate({ uniqueContextId: isolatedUniqueContextId })` throws execution-context-destroyed during transition within remaining budget | Catches transient throw, discards partial state, retries -> `PASS` (`0`) |
| `deadline-late-eval-discard` | Cold-installed public API (`COLD_RUNTIME_PROFILE`) on pinned `readiness.timeoutMs: 250` unsettled fixture with scoped `withTestingHooks({ modeAEvalDelayOnce: { callIndex: 2, delayMs: 400, settleBehavior: "fulfill" } })` (`performance.now() >= deadlineMs` post-await discard enforced) | Winning `raceWithDeadline` + synchronous `performance.now() < deadlineMs` guard discard late evaluate without setting `sawDocTearOrRevisionMismatch` -> throws `SameViewIncompleteError` (`reasonCode:"readiness_timeout"`); scoped store cleans in `finally` (`runner exit 0`; late-reject checked in focused `3.4` test) |
| `light-vs-shadow-modeA` | Cold CLI `sameview check light-vs-shadow-modeA.json`: Mode A contract on fixture with 1 light match + 1 visible Shadow DOM clone | Counts strictly `1` light element (zero Shadow DOM strict/count error) -> `PASS` (`0`) |
| `light-vs-shadow-modeB` | Cold CLI `sameview check light-vs-shadow-modeB.json`: Mode B contract on fixture with 1 light match + 1 visible Shadow DOM clone | Counts strictly `1` light element (zero Shadow DOM strict/count error) -> `PASS` (`0`) |
| `multi-sibling-scope-modeA` | Cold CLI `sameview check multi-sibling-modeA.json`: Mode A sibling `multi` control with identical `itemLocator` selector | Reads strictly own descendant `controlRoot` items (`["urgent","billing"]`) -> `PASS` (`0`) |
| `multi-sibling-scope-modeB` | Cold CLI `sameview check multi-sibling-modeB.json`: Mode B sibling `multi` control with identical `itemLocator` selector | Reads strictly own descendant `controlRoot` items (`["urgent","billing"]`) -> `PASS` (`0`) |
| `readiness-zero-modeA` | Mode A `readiness.locator` count `0` + stuck unchanged token | `INCOMPLETE` (`missing_locator`, exit `2`) before `readiness_timeout` |
| `readiness-zero-modeB` | Mode B `readiness.locator` count `0` + stuck unchanged token | `INCOMPLETE` (`missing_locator`, exit `2`) before `readiness_timeout` |
| `readiness-two-modeA` | Mode A `readiness.locator` count `2` + stuck unchanged token | `INCOMPLETE` (`ambiguous_locator`, exit `2`) before `readiness_timeout` |
| `readiness-two-modeB` | Mode B `readiness.locator` count `2` + stuck unchanged token | `INCOMPLETE` (`ambiguous_locator`, exit `2`) before `readiness_timeout` |
| `inc-invalid-contract` | Vacuous `{ expectedControls: {} }` alongside `expectedCount: 2` | `INCOMPLETE` (`invalid_contract`, exit `2`) |
| `inc-sender-precondition` | Committed 7 unfiltered rows failing `expectedResultIds` | `INCOMPLETE` (`sender_precondition_failed`, exit `2`) |
| `inc-access-required` | Canonical redirect to markerless `/login` | `INCOMPLETE` (`access_required`, exit `2`) |
| `inc-wrong-route` | Redirect to unrelated public `/settings` | `INCOMPLETE` (`wrong_route`, exit `2`) |
| `inc-missing-container` | Settled `/issues` route lacking `results.container` | `INCOMPLETE` (`missing_route_container`, exit `2`) |
| `inc-missing-control-locator` | Declared control locator matches `0` light-DOM elements | `INCOMPLETE` (`missing_locator`, exit `2`) |
| `inc-missing-dataset-locator` | Declared `datasetRevision.locator` matches `0` light-DOM elements on settled sender | `INCOMPLETE` (`missing_locator`, exit `2`) |
| `inc-missing-commit-token` | Settled post-action view missing declared `commitTokenLocator` | `INCOMPLETE` (`missing_locator`, exit `2`) |
| `inc-ambiguous-locator` | Two visible elements matching declared control | `INCOMPLETE` (`ambiguous_locator`, exit `2`) |
| `inc-unstable-revision` | Continuously mutating Mode B revision past deadline | `INCOMPLETE` (`unstable_render_revision`, exit `2`) |
| `inc-readiness-timeout` | `readinessCount === 1`, unsettled past deadline | `INCOMPLETE` (`readiness_timeout`, exit `2`) |
| `inc-invalid-ids-duplicate` | Duplicate visible row IDs under declared `idAttribute` | `INCOMPLETE` (`invalid_result_identifiers`, exit `2`) |
| `inc-invalid-ids-missing-attr` | Visible row omitting declared `data-id` attribute | `INCOMPLETE` (`invalid_result_identifiers`, exit `2`), never falls back to row text |
| `inc-invalid-ids-contradictory-empty` | Visible rows alongside visible container-scoped `emptyMarkerLocator` | `INCOMPLETE` (`invalid_result_identifiers`, exit `2`) |
| `inc-unexpected-empty` | Zero visible rows without `allowEmpty + emptyMarkerLocator` | `INCOMPLETE` (`unexpected_empty_results`, exit `2`) |
| `inc-dataset-drift` | Sender `v1` vs recipient `v2` `datasetRevision` | `INCOMPLETE` (`dataset_revision_changed`, exit `2`) |
| `inc-nav-failed` | Unreachable fixture server port | `INCOMPLETE` (`navigation_failed`, exit `2`) |
| `inc-action-failed` | Setup selector action target missing during setup | `INCOMPLETE` (`action_failed`, exit `2`) |
| `inc-page-closed` | Sender page closes mid-evaluation | `INCOMPLETE` (`page_closed`, exit `2`) |
| `inc-config-load-failed` | Malformed JSON config file passed to CLI | `INCOMPLETE` (`config_load_failed`, exit `2`) |
| `contract-invalid-action-shape` | `setup.actions` passes `{ kind: "click", targetControlId: "statusChip", value: "open" }` (valid `"chip"` control given forbidden `value`) | `INCOMPLETE` (`invalid_contract`, exit `2`) |
| `contract-invalid-checkbox-type` | `checkbox` `expectedControls` supplied string `"true"` | `INCOMPLETE` (`invalid_contract`, exit `2`) |
| `export-pass-fixed` | Export standalone `.spec.ts` from `demo-fixed`, run against pinned `fixed` build under `COLD_RUNTIME_PROFILE` | `npx playwright test` exits `0` (`PASS`; fresh sender & recipient match `expectedComparison` & `datasetRevision`) |
| `export-pass-delayed` | Export standalone `.spec.ts` from `barrier-delayed-correct`, run against `delayed-correct` build under `COLD_RUNTIME_PROFILE` | `npx playwright test` exits `0` (`PASS` after release barrier settles) |
| `export-cold-mismatch-consumer` | Export standalone `.spec.ts` from `MISMATCH`-origin `demo-deceptive-substitute`, run in clean external project under `COLD_RUNTIME_PROFILE` (zero `sameview` imports) against unfixed `deceptive-substitute` build | Generated spec exits `1` emitting closed `StandaloneIpcResultV1` (`missingIds: ["#108"]`, `extraIds: ["#119"]`) with zero raw Chromium/Playwright error or storage leaks (fixed-build rerun in focused `4.1` test) |
| `export-fail-broken` | Export standalone `.spec.ts` from `demo-fixed`, run against pinned `broken` build under `COLD_RUNTIME_PROFILE` | Fails recipient equality (`priya` expected; closed `StandaloneIpcResultV1`; zero raw actual leak), `npx playwright test` exits `1` |
| `export-fail-delayed-wrong` | Export standalone `.spec.ts` from `barrier-delayed-correct`, run against `delayed-wrong` build under `COLD_RUNTIME_PROFILE` | Settles barrier, then fails ID equality (`["#104","#108"]` expected; closed `StandaloneIpcResultV1`), `npx playwright test` exits `1` |
| `export-fail-uncommitted` | Export standalone `.spec.ts` from `demo-fixed`, run against `sender-uncommitted-noop` build under `COLD_RUNTIME_PROFILE` | Sender click keeps commit token `"7"` stuck -> fails readiness transition (`readiness_timeout`), `npx playwright test` exits `1` |
| `export-fail-repeated-tag` | Export standalone `.spec.ts` from `tags-fixed` (`["urgent","billing"]`), run against repeated-tag loss build under `COLD_RUNTIME_PROFILE` | Fails `tags` `multi` equality check (`StandaloneIpcResultV1` `matched: false`), `npx playwright test` exits `1` |
| `export-fail-off-origin` | Export standalone `.spec.ts` from `demo-fixed`, run against `recipient-off-origin` (`https://evil.test/issues`) build under `COLD_RUNTIME_PROFILE` | CDP `Fetch` / replay destination guard blocks off-origin redirect (`wrong_route`), `npx playwright test` exits `1` |
| `export-withheld-2nd-control` | Cold CLI `sameview check export-withheld-2nd-control.json --json` on modified `demo-fixed` adding 2nd unapproved control | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`, never drops 2nd control), exit `0` |
| `export-withheld-ids-precond` | Cold CLI `sameview check export-withheld-ids-precond.json --json` on `demo-fixed` with `expectedResultIds`, omitted `publishableIds`, & `publishableCount: true` | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`, never downgrades to count), exit `0` |
| `export-withheld-hash-grammar` | Cold CLI `sameview check export-withheld-hash-grammar.json --json` on `demo-fixed` adding `hashLoginPattern` without `publishableHashGrammar: true` | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`), exit `0` |
| `export-withheld-partial-id-rule` | Cold CLI `sameview check export-withheld-partial-id-rule.json --json` on `demo-fixed` with `{ mode: "exact", allowedIds: ["#104"] }`, `publishableCount: true`, no `expectedResultIds` | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`, per-ID rule blocks partial match), exit `0` |
| `export-withheld-count-only` | Cold CLI `sameview check export-withheld-count-only.json --json` on `demo-fixed` with `publishableCount: true` & omitted `publishableIds` (no `expectedResultIds`) | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`, refuses count-only export), exit `0` |
| `export-withheld-custom-login-pattern` | Cold CLI `sameview check export-withheld-custom-login-pattern.json --json` on `demo-fixed` with custom `loginPathnamePattern` omitting `publishableLoginPattern: true` | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`), exit `0` |
| `export-withheld-custom-benign-query` | Cold CLI `sameview check export-withheld-custom-benign-query.json --json` on `demo-fixed` with custom `benignIgnoredQueryParams` omitting `publishableBenignQueryParams: true` | Stdout JSON `exportAvailable: false` (`non_publishable_export_data`), exit `0` |
| `sec-approved-ids-private-count` | Cold CLI `sameview check sec-approved-ids-private-count.json --json` on `demo-deceptive-substitute` omitting `publishableCount` | Stdout JSON nulls counts, 4 ID arrays, AND `orderMismatch`, adding `"idDiff"` to `redactedFields`, exit `1` |
| `sec-public-key-collision` | Cold CLI `sameview check sec-public-key-collision.json --json` on 2-control contract (Control 0 unapproved; Control 1 `{ id: "control-1", publishableLabel: true }`) | Stdout JSON `controlDiffs[0].controlKey === "control-2"`, `controlDiffs[1].controlKey === "control-1"`, exit `0` |
| `sec-denied-approved-label` | Cold CLI `sameview check sec-denied-approved-label.json --json` on 2-control contract (Control 0 `{ publishableLabel: true, label: "<denied>" }`; Control 1 `id: "control-1", publishableLabel: true`) | Stdout JSON `controlDiffs[0].controlKey === "control-2"`, `controlDiffs[0].label === "control-2"`, zero denied substring, exit `0` |
| `sec-public-label-private-value` | Cold CLI `sameview check sec-public-label-private-value.json --json` on `demo-fixed` with `publishableLabel: true` + omitted `publishable` + approved `results` | Stdout JSON retains `"Assignee"` label, emits `"[REDACTED]"` values, keeps approved IDs/counts, exit `0` |
| `sec-private-label-public-value` | Cold CLI `sameview check sec-private-label-public-value.json --json` on `demo-fixed` with omitted `publishableLabel` + approved `publishable` (`"priya"`) + approved `results` | Stdout JSON assigns `"control-1"` key/label, emits `"priya"`, keeps approved IDs/counts, exit `0` |
| `sec-sentinel-errors-reports` | Cold CLI `sameview check sec-sentinel-errors-reports.json --json` on `demo-broken` seeded with sentinel in `localStorage`/URL/unapproved `control.id` | Stdout JSON contains zero sentinel/credential/`control.id`/`policy` substrings (`exit 1`; Sentinel `test-results` & Markdown/SVG/HTML/stderr checked in `4.1`) |
| `sec-context-xss-escape` | Cold CLI `sameview check sec-context-xss-escape.json --markdown --out <dir>/report.md` setting `allowPaths: []` (valid empty allowlist withholding report URLs to plain text) on `demo-broken` with publishable XSS payload (`"https://evil.test [click](https://evil.test)<img src=x> \| _Priya_"`) | Recursive Markdown AST walk (`marked.lexer` + `marked.walkTokens`) yields `0` `link` and `0` `html` tokens across every nested token preserving literal payload (`exit 1`; policy URL links & HTML/SVG/`.spec.ts` checked separately in `4.1`) |
| `cli-stale-unlink-bad-config` | Existing regular file `out.spec.ts` + cold positional CLI `sameview check ./missing-config.json --export-spec out.spec.ts --json` failing `ENOENT` | Missing-config preflight acquires sibling lock, owner unlinks `out.spec.ts` & releases lock cleanly, emits `config_load_failed`, exits `2` |
| `cli-stale-unlink-incomplete` | Existing regular file `out.spec.ts` + cold CLI `sameview check inc-missing-container.json --export-spec out.spec.ts --json` | Unlinks verified `out.spec.ts`, keeps temp/lock absent, emits `cliExportStatus: "withheld", reasonCode: "missing_route_container"`, exits `2` |
| `cli-withheld-preserve-pass` | Existing regular file `out.spec.ts` + cold CLI `sameview check demo-fixed-private-ids.json --export-spec out.spec.ts --json` | Unlinks verified `out.spec.ts`, emits `cliExportStatus: "withheld"`, preserves exit `0` |
| `cli-withheld-preserve-mismatch` | Existing regular file `out.spec.ts` + cold CLI `sameview check demo-broken-private-ids.json --export-spec out.spec.ts --json` | Unlinks verified `out.spec.ts`, emits `cliExportStatus: "withheld"`, preserves exit `1` |
| `cli-export-alias-config` | `--export-spec` resolving to `<config-path>` before lock/ownership | Exits `2`; JSON `verdict:"INCOMPLETE", reasonCode:"invalid_contract", cliExportStatus:"failed", cliExportError:{code:"EXPORT_TARGET_REJECTED",target:"<redacted-export-target>"}`; single-line stderr; `<config-path>` untouched |
| `cli-untrusted-ancestry-dir` | Cold CLI `sameview check demo-fixed.json --export-spec <sticky_tmp_root>/owner-private-0700/raw-target.spec.ts` through a non-symlink root-owned sticky `1777` tmp directory above an owned `0700` subdir | Aborts pre-lock (`exit 2`); JSON `reasonCode:"invalid_contract"`, `EXPORT_TARGET_REJECTED`, target `"<redacted-export-target>"`, single-line stderr, zero files touched (direct `1777` child/user-symlink/user-`41777`/group-writable/Darwin-ACL/Linux-casefold & Windows ACL regressions covered in focused `4.1` suite) |
| `cli-dangling-symlink-target` | Cold CLI `sameview check demo-fixed.json --export-spec <dangling-symlink>` targeting a dangling symlink outside trusted absence (`ENOENT` target absent check) | Aborts pre-lock (`exit 2`); JSON `reasonCode:"invalid_contract"`, `EXPORT_TARGET_REJECTED`, target `"<redacted-export-target>"`, single-line stderr, dangling link untouched |
| `cli-concurrent-export-lock` | Valid pinned `demo-fixed` config + second concurrent cold CLI `sameview check demo-fixed.json --export-spec out.spec.ts --json` hitting held exclusive lock | Exits `2`; `verdict:"INCOMPLETE", reasonCode:"invalid_contract", cliExportStatus:"failed", cliExportError:{code:"EXPORT_LOCK_CONFLICT",target:"<redacted-export-target>"}`, active lock & target untouched |
| `cli-unlink-io-exit-2` | Existing `out-sentinel.spec.ts` under `ENOENT` missing config with external `NODE_OPTIONS` `fs.promises.unlink` `EACCES` fault hook | Exits `2`; stdout JSON asserts `verdict:"INCOMPLETE", reasonCode:"config_load_failed", cliExportStatus:"failed", cliExportError:{code:"EXPORT_UNLINK_FAILED",target:"<redacted-export-target>"}`; stderr asserts exact single line `EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="<redacted-export-target>" detail="failed unlink path may remain on disk"` |
| `baseline-failed-retry` | Retry `captureCommitToken` + `expectShareable` on pre-conditioned `Page` whose initial unsettled `captureCommitToken` already failed (`readiness_timeout`) and tore down `pageMonitorState` | Retry completes with `PassReportV1` (`verdict:"PASS"`, `isolatedInitInstalled` script count `=== 1`; first-call throw asserted in `3.3` focused test; oracle test exits `0`) |
| `baseline-abandoned-retry` | Retry valid `captureCommitToken` + `expectShareable` on pre-conditioned same doc after prior `BaselineLease` was consumed cleanly by `cleanupShareableMonitor(page)` | Retry completes with `PassReportV1` (`verdict:"PASS"`, `ensureMonitorArmed` active observer count `=== 1`; prior cleanup checked in `3.3` focused test; oracle test exits `0`) |
| `baseline-forced-cleanup-throw` | Retry valid `captureCommitToken` + `expectShareable` on same doc after prior run hit recoverable `faultCleanupOnceInTeardown: true` and `teardownOwner` retired old epoch cleanly | Retry completes with `PassReportV1` (`verdict:"PASS"`; first-call forced cleanup throw checked in `3.3` focused test, `faultRetirementOnceInTeardown` checked separately; oracle test exits `0`) |
| `demo-recipient-clean-storage` | Built/served `apps/demo` navigating directly to `?mode=storage-illusion&recipient=clean` | Clean-recipient page renders all 7 unfiltered issues performing `0` sender-storage reads or writes (`runner exit 0`; sender-tab reload checked in `5.2`) |
| `demo-ci-bad-sha` | Built/served `apps/demo` (`NEXT_PUBLIC_EXPECTED_COMMIT_SHA` & `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`) serves single-mutation manifest with mismatched `commitSha` | Viewer renders stale-SHA mismatch error & rejects manifest; Playwright oracle asserts rejection (`runner exit 0`; positive check runs ahead in `4.2` Gate) |
| `demo-ci-wrong-variant` | Built/served `apps/demo` (`NEXT_PUBLIC_EXPECTED_COMMIT_SHA` & `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`) serves single-mutation manifest with invalid closed variant key | Viewer renders variant-map mismatch error & rejects manifest; Playwright oracle asserts rejection (`runner exit 0`) |
| `demo-ci-missing-artifact` | Built/served `apps/demo` (`NEXT_PUBLIC_EXPECTED_COMMIT_SHA` & `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`) keeps valid `/ci-evidence/manifest.json` unchanged while test server withholds `/ci-evidence/screenshots/deceptive-substitute.png` returning `404` | Viewer fails fetched artifact verification, refuses healthy badge, & renders explicit missing-artifact `404` error; Playwright oracle asserts rejection (`runner exit 0`) |

Total atomic Oracle Manifest cases enumerated: **105 unique `caseId` entries** (zero bundled subcases!).

## Migration / Release Plan

1. **Week 1 (Stages 1 & 2):** Anchor RomM `#3324` + empty Stage 1–8 ledger slots (Stage 1); build pinned oracle fixtures BEFORE freezing `../sameview-oracle/` & pass `fixture-truth.spec.ts`; run Day 7 paired maintainer timing checks contrasting stock evidence vs pre-code SameView-format sample report generated from pinned browser truth under counterbalanced order + lock PR install owner (**stop before Task `3.1` on miss**).
2. **Week 2 (Stages 3, 4 & Day 14 Gate):** Land Days 8–9 Mode A -> library-mode isolated replay -> comparator -> **minimal `sameview check` CLI ONLY** (`demo-fixed`, `demo-broken`, `demo-deceptive-substitute`) -> minimal green CI FIRST (`Tasks 3.1`–`3.2`) before `3.3` monitor/doc-gen/guarded-reload hardening & full 5-variant offline `sameview demo`, `3.4` Mode B, `4.1` affirmative export, and `4.2` staged viewer CI; fix `NEXT_PUBLIC_EXPECTED_COMMIT_SHA` to candidate Git SHA AND `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION` to pinned `fixtures/oracle-builds/VERSION`, generate `/ci-evidence/manifest.json` (`CiEvidenceManifestV1`), verify positive closed 5-variant manifest + `redirect: "error"` same-origin SHA-256 artifact byte-digest download + **full closed `parseFidelityReportV1` schema + `report.verdict === entry.expectedVerdict`** FIRST (`demo-ci-positive-valid`), and mount single-mutation negative manifests + withheld `404` artifact + cold-installed `npm pack` consumer before running `../sameview-oracle/cli-oracle.spec.ts`; execute full **30-rep enumerated Decision 4 Oracle Manifest (105 atomic single-input/single-outcome cases)** + named focused regressions + cold-install smoke tests + isolated-container clean-room `≤30`-min onboarding timed from first `npm install` by Day 14 (with every Day 14 browser job running under `COLD_RUNTIME_PROFILE` with `chromiumSandbox: true` AND runner-level egress isolation allowing only approved endpoints/controlled fixtures and injecting zero deployment credentials; any missing mandatory `caseId` or viewer check leaves gate pending).
3. **Week 3 (Stage 5 Finish):** Polish `apps/demo` responsive UI (`1440x900`/`390x844`) and add second contributor fixture bundle via `add-fidelity-case`.
4. **Week 4 (Stages 6, 7 & 8):** Conduct blinded `gpt-6.2-astra` review using **sanitized source + behavioral specs + opaque `case-1..N`** keeping fixture paths, URLs, variant names, git history, and Decision 4 answers sealed **until frozen disposition for every opaque case** (Stage 6); rerun cold-install RC smoke gates, deploy Vercel Live URL bound to release SHA, log maintainer PR retention (or honest awaiting note), and tag npm/GitHub release (Stage 7); prove scheduled Codex Automation on a labeled stale manifest and compile `CODEX_EVIDENCE_PACK.md` (Stage 8).
