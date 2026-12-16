# Spec Delta: Fidelity Contract

## Purpose

Defines the declarative route-sharing contract: canonical origin, unique control IDs, handle-bound sync setup actions, `re2js@2.11.0` AST bounds, recursive ES2022 own-key validation, unforgeable SW provenance, SSR barriers, unconditional `post-action` `BaselineLease`, `document` observer/`uniqueContextId` fencing, light-DOM descendant scoping, and Mode A/B snapshot precedence.

## ADDED Requirements

### Requirement: Contract schema rejects non-HTTP schemes on baseOrigin pre-navigation
`ShareableContract` validation MUST accept only `http:` and `https:` schemes on `baseOrigin`, rejecting other schemes pre-navigation.

#### Scenario: FTP baseOrigin rejects as invalid_contract with zero requests
- **WHEN** a contract sets `baseOrigin: "ftp://example.test"`
- **THEN** schema validation emits `INCOMPLETE` (`invalid_contract`) with zero setup HTTP requests

### Requirement: Contract schema rejects credentialed baseOrigin pre-navigation
`ShareableContract` validation MUST reject any `baseOrigin` carrying a non-empty `username` or `password` before navigation.

#### Scenario: Credentialed baseOrigin user:pass rejects as invalid_contract with zero requests
- **WHEN** a contract sets `baseOrigin: "https://user:pass@example.test"`
- **THEN** schema validation emits `INCOMPLETE` (`invalid_contract`) with zero setup HTTP requests

### Requirement: Contract schema rejects duplicate controls[].id entries pre-navigation
`ShareableContract` validation MUST enforce uniqueness across every declared `controls[].id`, aborting before navigation on duplicates.

#### Scenario: Duplicate control.id entry rejects as invalid_contract pre-navigation
- **WHEN** a contract declares two control entries both having `id: "assignee"`
- **THEN** schema validation rejects immediately as `INCOMPLETE` (`invalid_contract`) with zero setup requests

### Requirement: Contract schema rejects omitted results.idAttribute pre-navigation
`ShareableContract` validation MUST require explicit `results.idAttribute` (`"data-id"`, `"data-testid"`, or `"text"`), aborting pre-navigation when omitted.

#### Scenario: Omitting results.idAttribute rejects pre-navigation as invalid_contract
- **WHEN** a contract omits `results.idAttribute`
- **THEN** schema validation classifies `INCOMPLETE` (`invalid_contract`) with zero setup HTTP requests

### Requirement: Contract schema rejects vacuous senderPrecondition expectedControls objects
`ShareableContract` validation MUST reject empty `senderPrecondition.expectedControls: {}` as vacuous, failing before navigation.

#### Scenario: Empty expectedControls object rejects as invalid_contract pre-navigation
- **WHEN** a contract supplies `senderPrecondition: { expectedControls: {}, expectedCount: 2 }`
- **THEN** pre-navigation schema validation classifies `INCOMPLETE` (`invalid_contract`)

### Requirement: Setup actions require SyncLocatorDescriptor targets
Every `SetupAction.targetControlId` MUST resolve to a control declaring synchronous `css` or exact `testId`, rejecting `role`/`label` setup targets pre-navigation.

#### Scenario: Setup action referencing role locator target rejects invalid_contract
- **WHEN** `setup.actions` references a control declaring `{ kind: "role", role: "combobox" }`
- **THEN** schema validation emits `INCOMPLETE` (`invalid_contract`) before issuing setup navigation

### Requirement: Setup action kind must match allowed type of target control
Every `SetupAction.kind` MUST match the permitted action discriminant mapping of its target `ControlSpec.type`, failing schema validation otherwise.

#### Scenario: Applying check action kind to select control rejects invalid_contract
- **WHEN** `setup.actions` configures `{ kind: "check", targetControlId: "assignee" }` against a `type: "select"` control
- **THEN** pre-navigation schema validation rejects as `INCOMPLETE` (`invalid_contract`)

### Requirement: SetupAction forbids value property on click actions
`SetupAction` validation MUST forbid `value` on `click` actions (`never`).

#### Scenario: Passing string value to click action rejects as invalid_contract
- **WHEN** `setup.actions` passes `{ kind: "click", targetControlId: "statusChip", value: "open" }`
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: SetupAction forbids value property on check and uncheck actions
`SetupAction` validation MUST forbid `value` on `check` and `uncheck` actions (`never`).

#### Scenario: Passing boolean value to check or uncheck action rejects invalid_contract
- **WHEN** `setup.actions` passes `{ kind: "check", targetControlId: "activeFilter", value: true }` or `{ kind: "uncheck", value: false }`
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: SetupAction requires string value on selectOption actions
`SetupAction` validation MUST require a string `value` payload on `selectOption` actions.

#### Scenario: Passing string array to selectOption rejects as invalid_contract
- **WHEN** `setup.actions` passes `{ kind: "selectOption", targetControlId: "assignee", value: ["priya"] }`
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: SetupAction requires string value on fill actions
`SetupAction` validation MUST require a string `value` payload on `fill` actions.

#### Scenario: Passing non-string value to fill action rejects as invalid_contract
- **WHEN** `setup.actions` passes `{ kind: "fill", targetControlId: "searchInput", value: 42 }`
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: SetupAction requires string array value on selectOptions actions
`SetupAction` validation MUST require a string array `value` payload on `selectOptions` actions.

#### Scenario: Passing scalar string to selectOptions rejects as invalid_contract
- **WHEN** `setup.actions` passes `{ kind: "selectOptions", targetControlId: "tags", value: "urgent" }`
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: Sender precondition control values must match declared control types
Each entry in `senderPrecondition.expectedControls` MUST match the runtime value type of its target `ControlSpec.type`, aborting pre-navigation otherwise.

#### Scenario: Passing string "true" for checkbox precondition rejects invalid_contract
- **WHEN** `senderPrecondition.expectedControls` supplies `"true"` for a `type: "checkbox"` control
- **THEN** schema validation rejects pre-navigation as `INCOMPLETE` (`invalid_contract`)

### Requirement: Setup captures single ElementHandle without re-querying on DOM mutation
Setup MUST resolve and act strictly on one captured `ElementHandle` per action without re-querying selectors mid-interaction.

#### Scenario: Mutating DOM match during setup still acts on captured handle once
- **WHEN** setup resolves a button `ElementHandle` and performs the interaction while another matching node inserts concurrently
- **THEN** SameView acts strictly on the original captured handle without re-querying or failing

### Requirement: Setup rejects ambiguous selector matches cleanly as action_failed
Setup MUST fail deterministically as `action_failed` whenever a setup control selector matches more than one light-DOM element.

#### Scenario: Ambiguous multiple setup targets classify INCOMPLETE action_failed
- **WHEN** a `setup.actions` selector resolves to `2` visible light-DOM elements during setup
- **THEN** setup rejects cleanly as `INCOMPLETE` (`action_failed`)

### Requirement: Setup fill rejects non-text input elements cleanly as action_failed
Setup `fill` actions MUST restrict execution strictly to enabled writable `<textarea>` and supported text/search/email/url/tel/password/number `<input>` elements (`action_failed` otherwise).

#### Scenario: Targeting unsupported <input type="file"> fails action_failed without re-query
- **WHEN** a `fill` setup action resolves a visible `<input type="file">` element
- **THEN** native handle validation aborts cleanly as `INCOMPLETE` (`action_failed`) without falling back

### Requirement: Regex pre-compilation validator rejects patterns exceeding 256 characters
`re2js@2.11.0` AST pre-validation MUST inspect raw pattern strings before compilation and reject any regex exceeding `256` characters as `invalid_contract`.

#### Scenario: Overlong regex exceeding 256 characters fails pre-execution as invalid_contract
- **WHEN** a contract defines a `routePattern` exceeding `256` characters
- **THEN** pre-compilation validation aborts cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: Regex pre-compilation validator rejects patterns containing backreferences
`re2js@2.11.0` AST pre-validation MUST inspect raw pattern strings before compilation and reject backreferences as `invalid_contract`.

#### Scenario: Regex backreference pattern fails pre-execution as invalid_contract
- **WHEN** a contract sets `routePattern` containing a numbered backreference (`(a)\1`)
- **THEN** pre-compilation validation aborts cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: Regex pre-compilation validator rejects lookahead assertions
`re2js@2.11.0` AST pre-validation MUST reject positive and negative lookahead assertions pre-execution as `invalid_contract`.

#### Scenario: Regex lookahead pattern fails pre-execution as invalid_contract
- **WHEN** a contract sets `routePattern` containing a lookahead assertion (`^/issues(?=\\?foo)`)
- **THEN** pre-compilation validation aborts cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: Regex pre-compilation validator rejects lookbehind assertions
`re2js@2.11.0` AST pre-validation MUST reject positive and negative lookbehind assertions pre-execution as `invalid_contract`.

#### Scenario: Regex lookbehind pattern fails pre-execution as invalid_contract
- **WHEN** a contract sets `routePattern` containing a lookbehind assertion (`(?<=/issues)\\?foo`)
- **THEN** pre-compilation validation aborts cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: Regex pre-compilation validator rejects patterns containing nested quantifiers
`re2js@2.11.0` AST pre-validation MUST inspect unsimplified syntax trees before compilation and reject nested quantifiers as `invalid_contract`.

#### Scenario: Nested quantifier pattern fails pre-execution as invalid_contract
- **WHEN** a contract sets `"routePattern": "^/issues(?:\\?.*)?$"`
- **THEN** pre-compilation AST inspection aborts cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: ExpectShareableOptions rejects explicit undefined own keys recursively
`rejectExplicitUndefinedOwnKeysDeep` (`Object.hasOwn`) MUST reject explicit `undefined` own keys on `expectShareable` options pre-execution as `invalid_contract`.

#### Scenario: Explicit previousCommitToken undefined in initial-load rejects invalid_contract
- **WHEN** `expectShareable` receives `{ transitionMode: "initial-load", previousCommitToken: undefined }`
- **THEN** `rejectExplicitUndefinedOwnKeysDeep` throws sanitized `SameViewIncompleteError` (`invalid_contract`)

### Requirement: ShareableContract rejects explicit undefined own keys recursively
`rejectExplicitUndefinedOwnKeysDeep` MUST recursively reject explicit `undefined` own keys inside `ShareableContract` and its nested options before navigation.

#### Scenario: ShareableContract containing nested undefined property rejects invalid_contract
- **WHEN** `expectShareable` receives a contract object carrying `{ nonIdentitySettings: { locale: undefined } }`
- **THEN** recursive own-key check rejects pre-navigation as sanitized `SameViewIncompleteError` (`invalid_contract`)

### Requirement: SameViewTestingHooks rejects explicit undefined own keys
`withTestingHooks` MUST reject explicit `undefined` own keys inside `SameViewTestingHooks` before installing hooks.

#### Scenario: Testing hooks object containing explicit undefined property throws
- **WHEN** `withTestingHooks` is called with `{ faultCleanupOnceInTeardown: undefined }`
- **THEN** recursive own-key check rejects synchronously without mutating hook state

### Requirement: parseFidelityReportV1 rejects explicit undefined own keys
`parseFidelityReportV1` MUST recursively reject explicit `undefined` own keys across report objects before returning parsed reports.

#### Scenario: FidelityReportV1 containing explicit undefined field fails closed
- **WHEN** `parseFidelityReportV1` inspects a report object containing `{ verdict: "PASS", missingIds: undefined }`
- **THEN** strict schema validation rejects the report cleanly

### Requirement: CliCheckOutputV1 validator rejects explicit undefined own keys
`CliCheckOutputV1` schema validation MUST reject explicit `undefined` own keys across output objects cleanly.

#### Scenario: CliCheckOutputV1 carrying explicit undefined property fails closed
- **WHEN** `CliCheckOutputV1` parser inspects `{ verdict: "PASS", cliExportError: undefined }`
- **THEN** closed schema validation rejects the output object cleanly

### Requirement: StandaloneIpcRequestV1 validator rejects explicit undefined own keys
`StandaloneIpcRequestV1` schema validation MUST reject explicit `undefined` own keys before launching child execution.

#### Scenario: StandaloneIpcRequestV1 carrying explicit undefined property fails closed
- **WHEN** standalone child validates a `StandaloneIpcRequestV1` frame containing `{ benignIgnoredQueryParams: undefined }`
- **THEN** closed schema validation rejects the request cleanly

### Requirement: StandaloneIpcResultV1 validator rejects explicit undefined own keys
`StandaloneIpcResultV1` schema validation MUST reject explicit `undefined` own keys returned by standalone child runners.

#### Scenario: StandaloneIpcResultV1 carrying explicit undefined property fails closed
- **WHEN** parent validates a `StandaloneIpcResultV1` object with `{ extraIds: undefined }`
- **THEN** closed schema validation rejects the IPC frame cleanly

### Requirement: CiEvidenceManifestV1 validator rejects explicit undefined own keys
`CiEvidenceManifestV1` schema validation MUST reject explicit `undefined` own keys across manifest and variant entries.

#### Scenario: CiEvidenceManifestV1 carrying explicit undefined property fails closed
- **WHEN** manifest parser inspects JSON with `{ variants: { fixed: { reportJsonPath: undefined } } }`
- **THEN** strict schema validation rejects the payload with zero unverified fields accepted

### Requirement: createGuardedSenderContext rejects nested explicit undefined option keys
`createGuardedSenderContext(browser, options?)` MUST enforce `rejectExplicitUndefinedOwnKeysDeep` across `options` and all nested properties before creating any `BrowserContext`.

#### Scenario: Passing explicit undefined viewport to createGuardedSenderContext rejects invalid_contract
- **WHEN** a caller calls `createGuardedSenderContext(browser, { viewport: undefined })`
- **THEN** `rejectExplicitUndefinedOwnKeysDeep` rejects pre-creation as `INCOMPLETE` (`invalid_contract`)

### Requirement: Readiness barrier holds initial SSR rows until client hydration settles
When initial SSR HTML renders `settledAttribute` non-equal to `equals`, snapshot capture MUST wait until hydration sets `settledAttribute === equals`.

#### Scenario: SSR shell matching expected rows waits behind hydration barrier until settled
- **WHEN** recipient SSR HTML renders `[#104, #108]` with `data-ready="false"` until hydration renders `[#104, #119]` and sets `data-ready="true"`
- **THEN** snapshot capture waits cleanly for `data-ready="true"` and reports hydrated `MISMATCH (1)` instead of SSR `PASS`

### Requirement: Uninstrumented static SPA clicks fail closed on readiness_timeout
An in-document SPA click keeping `settledAttribute === equals` without a declared `commitTokenLocator` or transition cycle MUST fail at deadline as `readiness_timeout`.

#### Scenario: Static readiness attribute on in-document SPA click emits zero observer increments
- **WHEN** a same-document SPA filter click updates rows with no `commitTokenLocator` and keeps `data-ready="true"` unchanged
- **THEN** `MutationObserver` `seq` remains `0` increments and `expectShareable` throws `SameViewIncompleteError` (`readiness_timeout`)

### Requirement: Baseline capture verifies readinessCount === 1
`captureCommitToken` MUST verify unique visible light-DOM readiness matching (`readinessCount === 1`) before establishing a `BaselineLease` (`missing_locator` on zero matches).

#### Scenario: Zero matching readiness elements at baseline fails missing_locator
- **WHEN** `captureCommitToken` observes zero light-DOM nodes matching `readiness.locator`
- **THEN** it throws `SameViewIncompleteError` (`missing_locator`) cleanly via `teardownOwner` without arming a lease

### Requirement: Ambiguous baseline readiness locator rejects ambiguous_locator
`captureCommitToken` MUST reject baseline states matching multiple visible light-DOM nodes for `readiness.locator` as `ambiguous_locator`.

#### Scenario: Two matching readiness elements at baseline fail ambiguous_locator
- **WHEN** `captureCommitToken` observes two visible light-DOM nodes matching `readiness.locator`
- **THEN** it throws `SameViewIncompleteError` (`ambiguous_locator`) cleanly via `teardownOwner` without arming a lease

### Requirement: Baseline capture fails readiness_timeout when settled readiness stays false
`captureCommitToken` MUST require `settledAttribute === equals` within budget ahead of returning a token, failing unsettled `readinessCount === 1` baselines as `readiness_timeout`.

#### Scenario: Unsettled baseline at captureCommitToken fails readiness_timeout
- **WHEN** `captureCommitToken` runs while `readinessCount === 1` and `settledAttribute` stays `"false"` past `timeoutMs`
- **THEN** it throws `SameViewIncompleteError` (`readiness_timeout`) without storing a `BaselineLease`

### Requirement: Baseline readiness timeout cleans monitor state preserving pageLifetimeState
When baseline fails `readiness_timeout`, `retireOwnerSafely` MUST clear `pageMonitorState` cleanly while keeping `pageLifetimeState` reusable.

#### Scenario: Page remains reusable after baseline readiness_timeout cleanup
- **WHEN** initial `captureCommitToken` fails `readiness_timeout` and settles afterwards
- **THEN** a subsequent `captureCommitToken` on the same `Page` succeeds cleanly

### Requirement: Baseline capture rejects missing commitTokenLocator cardinality cleanly
When `commitTokenLocator` is declared, `captureCommitToken` MUST verify at least one matching visible light-DOM element (`count === 1`), rejecting missing elements as `missing_locator`.

#### Scenario: Zero baseline commitTokenLocator elements return missing_locator
- **WHEN** `captureCommitToken` resolves declared `commitTokenLocator` matching `0` elements
- **THEN** it throws sanitized `SameViewIncompleteError` (`missing_locator`) cleanly via `teardownOwner`

### Requirement: Baseline capture requires nonblank trimmed commitTokenLocator text
When declared `commitTokenLocator` matches `count === 1` element during baseline capture, `captureCommitToken` MUST require non-whitespace trimmed text, rejecting blank tokens as `missing_locator`.

#### Scenario: Whitespace-only baseline commitTokenLocator returns missing_locator
- **WHEN** `captureCommitToken` resolves `commitTokenLocator` `count === 1` containing strictly `"   "`
- **THEN** it throws sanitized `SameViewIncompleteError` (`missing_locator`) cleanly via `teardownOwner`

### Requirement: Baseline capture rejects ambiguous commitTokenLocator cardinality cleanly
When declared `commitTokenLocator` matches multiple visible light-DOM elements (`count > 1`) during baseline capture, `captureCommitToken` MUST fail cleanly as `ambiguous_locator`.

#### Scenario: Duplicate baseline commitTokenLocator elements return ambiguous_locator
- **WHEN** `captureCommitToken` resolves declared `commitTokenLocator` matching `count === 2` light-DOM elements
- **THEN** it cleans up via `teardownOwner` and throws `SameViewIncompleteError` (`ambiguous_locator`)

### Requirement: captureCommitToken requires unforgeable guardedSenderContexts provenance
`captureCommitToken` MUST verify `guardedSenderContexts.has(page.context())`, failing closed pre-navigation as `invalid_contract` on any externally created `BrowserContext`.

#### Scenario: Raw browser.newContext page rejects captureCommitToken as invalid_contract
- **WHEN** a caller passes a page from `browser.newContext()` with zero active workers into `captureCommitToken`
- **THEN** provenance verification throws sanitized `SameViewIncompleteError` (`invalid_contract`) pre-navigation

### Requirement: expectShareable requires unforgeable guardedSenderContexts provenance
`expectShareable` MUST verify `guardedSenderContexts.has(page.context())`, failing closed pre-navigation as `invalid_contract` on any externally created `BrowserContext`.

#### Scenario: Raw browser.newContext page rejects expectShareable as invalid_contract
- **WHEN** a caller passes a page from `browser.newContext()` with zero active workers into `expectShareable`
- **THEN** provenance verification throws sanitized `SameViewIncompleteError` (`invalid_contract`) pre-navigation

### Requirement: Sender verification rejects already-active Service Workers in context
`captureCommitToken` and `expectShareable` MUST inspect `page.context().serviceWorkers().length === 0` ahead of execution, failing closed as `invalid_contract` if non-empty.

#### Scenario: Existing active Service Worker on sender context aborts invalid_contract
- **WHEN** `page.context().serviceWorkers()` contains an active worker when `expectShareable` starts
- **THEN** provenance checks throw `SameViewIncompleteError` (`invalid_contract`) pre-navigation

### Requirement: Sender verification rejects mid-check Service Worker registration via CDP
`captureCommitToken` and `expectShareable` MUST monitor CDP `ServiceWorker.enable`, rejecting immediately as `invalid_contract` whenever `workerRegistrationUpdated` registers a worker.

#### Scenario: Registering Service Worker during sender check aborts invalid_contract via CDP
- **WHEN** CDP `ServiceWorker.workerRegistrationUpdated` observes a new worker registering during `expectShareable`
- **THEN** provenance protection rejects with `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Timed-out queued mutex acquisition transitions strictly from pending to cancelled
When `acquirePageMutex` initializes `ticket.state = "pending"` (`"pending" | "granted" | "cancelled"`), both timeout cancellation and queued grant MUST transition strictly from `"pending"`.

#### Scenario: Queued mutex timeout transitions strictly from pending to cancelled freeing slot
- **WHEN** Run A holds mutex past Run B's short `timeoutMs`, then finishes before Run C invokes `expectShareable`
- **THEN** Run B transitions `"pending" -> "cancelled"` so Run C acquires `"pending" -> "granted"` returning `PassReportV1`

### Requirement: Post-deadline granted mutex ticket releases immediately before throwing
When `acquirePageMutex` transitions `ticket.state` from `"pending"` to `"granted"` right as `performance.now() >= deadlineMs` fires in the caller, the caller MUST release that grant before throwing.

#### Scenario: Grant delivered at or past deadlineMs releases mutex cleanly before throwing
- **WHEN** a mutex grant arrives immediately before the post-await `performance.now() < deadlineMs` check fails in Run B
- **THEN** Run B releases its granted ticket before throwing `readiness_timeout` allowing Run C to acquire immediately

### Requirement: Admitted initial-load run covers initialization through replay in outer finally retirement
When `expectShareable` admits an `initial-load` call with no active lease, an outer `try/catch/finally` MUST span CDP init, `ensureDocumentIdentity`, snapshot, and replay retiring `owner` unconditionally on exit.

#### Scenario: Failed CDP initialization inside first admitted initial-load retires cleanly for retry
- **WHEN** an initial admitted `initial-load` check faults during `ensureDocumentIdentity` on a guarded `Page`, then caller retries cleanly
- **THEN** outer `finally` executes `retireOwnerSafely` unlocking the mutex so the second admitted check returns `PassReportV1`

### Requirement: Sequential admitted initial-load calls complete cleanly on same caller Page
Sequential valid `initial-load` `expectShareable` calls on the same caller `Page` MUST complete document identity, return `PassReportV1`, and release mutex cleanly in `finally`.

#### Scenario: Sequential admitted initial-load checks return PassReportV1 on one Page
- **WHEN** a caller invokes two sequential `expectShareable(page, contract, { transitionMode: "initial-load" })` checks on one guarded `Page`
- **THEN** both complete initialization, replay, and clean `retireOwnerSafely` returning `PassReportV1`

### Requirement: Rejected overlapping initial-load leaves outstanding BaselineLease undisturbed
When `expectShareable` in `initial-load` mode sees an active `BaselineLease` on `page`, it MUST throw `SameViewIncompleteError` (`invalid_contract`) before altering `activeFetchOwner`, `activeFetchMode`, or calling `teardownOwner`.

#### Scenario: Overlapping initial-load call preserves live BaselineLease for subsequent post-action check
- **WHEN** caller holds an active `BaselineLease`, calls conflicting `expectShareable(..., { transitionMode: "initial-load" })`, catches `invalid_contract`, then executes the real action and calls `post-action`
- **THEN** the live `BaselineLease` remains intact and the valid `post-action` run completes cleanly

### Requirement: Primary MISMATCH SameViewAssertionError preserves identity over teardown retirement fault
When replay throws `SameViewAssertionError` (`MISMATCH`) and `retireOwnerSafely` fails retirement (`faultRetirementOnceInTeardown`), outer `finally` MUST rethrow the exact `SameViewAssertionError` instance verbatim.

#### Scenario: Primary MISMATCH preserves SameViewAssertionError when retirement faults
- **WHEN** `expectShareable` catches `SameViewAssertionError` (`MISMATCH`) while `withTestingHooks({ faultRetirementOnceInTeardown: true })` fails epoch retirement
- **THEN** `expectShareable` rethrows the exact `SameViewAssertionError` instance verbatim

### Requirement: Failed retirement quarantines page blocking reuse
When `faultRetirementOnceInTeardown` causes `retireOwnerSafely` to fail, cleanup MUST lock `pageTaintedUnrecoverable` (`quarantined_abort_guarded`) blocking subsequent runs.

#### Scenario: Failed retirement quarantines page against subsequent calls
- **WHEN** `retireOwnerSafely` fails under `faultRetirementOnceInTeardown: true`
- **THEN** any subsequent `expectShareable` on that `Page` fails immediately as `invalid_contract`

### Requirement: Failed retirement still unlocks pageLifetimeState mutex cleanly
When `retireOwnerSafely` fails epoch retirement, outer `finally` MUST still release the `pageLifetimeState` mutex cleanly without hanging callers.

#### Scenario: Subsequent call after failed retirement acquires mutex immediately to read quarantine
- **WHEN** `retireOwnerSafely` finishes failing under `faultRetirementOnceInTeardown: true`
- **THEN** a subsequent `expectShareable` enters the mutex without `readiness_timeout` and fails `invalid_contract`

### Requirement: Primary INCOMPLETE SameViewIncompleteError preserves identity over teardown fault
When baseline or replay throws `SameViewIncompleteError` and cleanup hits `faultRetirementOnceInTeardown`, outer cleanup MUST rethrow the exact original `SameViewIncompleteError` instance verbatim.

#### Scenario: Primary INCOMPLETE preserves original reasonCode when retirement faults
- **WHEN** `captureCommitToken` catches `SameViewIncompleteError` (`missing_locator`) while `withTestingHooks({ faultRetirementOnceInTeardown: true })` fails retirement
- **THEN** `captureCommitToken` rethrows the exact `missing_locator` `SameViewIncompleteError` verbatim

### Requirement: Unretired primary success converts to SameViewIncompleteError
When replay finishes without error yet `retireOwnerSafely` reports `{ ok: false }` (`faultRetirementOnceInTeardown`), `expectShareable` MUST throw sanitized `SameViewIncompleteError` instead of returning `PassReportV1`.

#### Scenario: Failed retirement on passing replay converts PassReportV1 to SameViewIncompleteError
- **WHEN** `expectShareable` completes passing replay while `withTestingHooks({ faultRetirementOnceInTeardown: true })` fails live-context epoch retirement
- **THEN** `expectShareable` throws sanitized `SameViewIncompleteError` instead of returning `PassReportV1`

### Requirement: Baseline capture stores exclusive BaselineLease for post-action handoff
Successful `captureCommitToken` MUST store `BaselineLease` binding `{ owner, capturedToken, contractDigest, touchedUniqueContextIds, liveGuard }` in `pageMonitorState`.

#### Scenario: Post-action run after valid captureCommitToken transfers active BaselineLease
- **WHEN** `captureCommitToken` captures `"7"`, action shifts `"8"`, and `expectShareable` runs with `previousCommitToken: "7"`
- **THEN** `expectShareable` consumes the armed `BaselineLease` atomically and returns `PassReportV1`

### Requirement: Baseline capture unlocks mutex cleanly on success
After storing `BaselineLease`, `captureCommitToken` MUST release the `pageLifetimeState` mutex cleanly while leaving the observer and guard armed.

#### Scenario: Cleanup or second call acquires mutex immediately after captureCommitToken succeeds
- **WHEN** `captureCommitToken` returns a commit token and caller immediately invokes `cleanupShareableMonitor`
- **THEN** `cleanupShareableMonitor` acquires the mutex without waiting for any timeout

### Requirement: Overlapping second captureCommitToken call rejects while preserving active lease
Calling `captureCommitToken(page, contract)` while a `BaselineLease` is already armed MUST fail as `invalid_contract` ahead of altering or tearing down the active lease.

#### Scenario: Overlapping second captureCommitToken rejects without tearing down first lease
- **WHEN** caller invokes `captureCommitToken` twice without intervening `expectShareable` or `cleanupShareableMonitor`
- **THEN** the second call throws `invalid_contract` while the original `BaselineLease` completes a valid subsequent `post-action` check

### Requirement: Post-action expectShareable requires active BaselineLease even with commitTokenLocator
In `post-action`, `expectShareable` MUST reject missing `BaselineLease` calls pre-wait as `INCOMPLETE` (`invalid_contract`) across both observer and `commitTokenLocator` contracts.

#### Scenario: Explicit commitTokenLocator post-action call lacking BaselineLease rejects invalid_contract
- **WHEN** caller invokes `expectShareable(page, contract, { transitionMode: "post-action", previousCommitToken: "7" })` without calling `captureCommitToken` first
- **THEN** `expectShareable` rejects pre-wait as `INCOMPLETE` (`invalid_contract`)

### Requirement: Post-action expectShareable verifies contractDigest parity with armed BaselineLease
In `post-action`, `expectShareable` MUST reject contracts whose `contractDigest` disagrees with the armed `BaselineLease` pre-wait as `invalid_contract`.

#### Scenario: Post-action contract swap mismatching BaselineLease digest rejects invalid_contract
- **WHEN** caller captures baseline under Contract A then calls `expectShareable` in `post-action` passing modified Contract B
- **THEN** digest verification fails pre-wait as `INCOMPLETE` (`invalid_contract`)

### Requirement: Post-action expectShareable verifies previousCommitToken parity with armed BaselineLease
In `post-action`, `expectShareable` MUST reject trimmed `previousCommitToken` values differing from `lease.capturedToken` as `invalid_contract`.

#### Scenario: Forged previousCommitToken mismatching BaselineLease token rejects invalid_contract
- **WHEN** `captureCommitToken` returns `"7"` yet `post-action` passes `previousCommitToken: "999"`
- **THEN** token parity check rejects cleanly as `INCOMPLETE` (`invalid_contract`)

### Requirement: Post-action expectShareable transfers liveGuard latches atomically inside mutex
When consuming a valid `BaselineLease`, `post-action` MUST transfer `owner`, `touchedUniqueContextIds`, `pendingFetchDecisions`, and `actionWindowLatches` atomically inside the mutex lock.

#### Scenario: Action-window disallowed hop latched during BaselineLease vetoes post-action replay
- **WHEN** between `captureCommitToken` and `expectShareable`, an off-origin navigation pauses in the transferred `liveGuard` window
- **THEN** atomic `BaselineLease` handoff preserves `blockedHopReason` cleanly failing `post-action` as `wrong_route`

### Requirement: Non-reentrant teardownOwner bumps epoch past retired owner floor before mutex unlock
`teardownOwner` MUST execute under `teardownTimeoutMs: 1000`, setting retirement floor `retireFloor = owner.epoch + 1` and bumping isolated-world `state.ownerEpoch >= retireFloor` strictly ahead of Fetch cleanup and `pageLifetimeState` mutex unlock.

#### Scenario: Stale expectedEpoch fails after teardownOwner enforces owner.epoch + 1 floor
- **WHEN** `captureCommitToken` runs under `epoch: 1` and `teardownOwner` completes cleanup before releasing the mutex
- **THEN** `state.ownerEpoch` advances to `>= 2` so any stale `expectedEpoch: 1` `ensureMonitorArmed` rejects immediately with zero mutation

### Requirement: Recoverable cleanup fault leaves caller-owned Page reusable after clean retirement
When `faultCleanupOnceInTeardown` triggers after clean epoch retirement and `"idle_passthrough"` during an `expectShareable` or `cleanupShareableMonitor` call, the next run MUST pass.

#### Scenario: Valid baseline and expectShareable retry pass after faultCleanupOnceInTeardown in cleanupShareableMonitor
- **WHEN** `cleanupShareableMonitor` hits `faultCleanupOnceInTeardown: true` after retiring the active owner cleanly, and caller then runs `captureCommitToken` plus `expectShareable`
- **THEN** `pageTaintedUnrecoverable` stays `false` and the retry returns `PassReportV1`

### Requirement: Recoverable cleanup fault preserves one-shot coreSession initScriptCount
Recoverable `faultCleanupOnceInTeardown` failures MUST NOT duplicate `Page.addScriptToEvaluateOnNewDocument` when reusing the live caller `Page`.

#### Scenario: Retry after recoverable cleanup fault keeps initScriptCount equal to 1
- **WHEN** `captureCommitToken` plus `expectShareable` succeeds following `faultCleanupOnceInTeardown: true`
- **THEN** `coreSession` retains `initScriptCount === 1` cleanly without re-registering scripts

### Requirement: Caller-owned Page teardown preserves activeDocByUniqueContext for same-doc reuse
On live caller-owned `Page`s, `teardownOwner` MUST persist `activeDocByUniqueContext` across cleanups so subsequent runs on the same DOM adopt `expectedDocId` seamlessly.

#### Scenario: Pre-conditioned retry after abandoned lease adopts prior docId cleanly
- **WHEN** `captureCommitToken` establishes `docId` on a `Page` and is released cleanly via `cleanupShareableMonitor` before retry
- **THEN** the next check retrieves the stored `docId` from `activeDocByUniqueContext` and completes `PassReportV1`

### Requirement: Bounded teardownOwner retires every live touched context independently of current loaderId
During `teardownOwner`, retirement MUST iterate every distinct still-live context ID in `owner.touchedUniqueContextIds` fenced by `(ctxId, owner.epoch + 1)` independently of `liveMainFrameLoaderId`, advancing `ownerEpoch`.

#### Scenario: Concurrent replacement context retires both outgoing and incoming epochs cleanly
- **WHEN** `owner.touchedUniqueContextIds` spans an outgoing live context whose `liveMainFrameLoaderId` already changed and a replacement context whose initializer reply was discarded in Node
- **THEN** `teardownOwner` retires both contexts to `>= owner.epoch + 1` before mutex unlock

### Requirement: Bounded teardownOwner reconciles retired docIds into activeDocByUniqueContext
When `teardownOwner` retires touched contexts, it MUST reconcile every returned `docId` into `activeDocByUniqueContext` ahead of subsequent runs.

#### Scenario: Discarded replacement context docId reconciles into activeDocByUniqueContext on teardown
- **WHEN** `teardownOwner` retires a live replacement context whose initial reply was discarded in Node
- **THEN** `activeDocByUniqueContext` stores that context's `docId` enabling clean reuse without document loss

### Requirement: ensureDocumentIdentity validates preconditions strictly before mutating docId or ownerEpoch
Inside `worldName: "sameview_internal"`, `ensureDocumentIdentity` MUST evaluate `(!state.ownerEpoch && expectedDocId === null) || (state.docId === expectedDocId && state.ownerEpoch < minEpoch)` before assigning `state.docId` or `state.ownerEpoch`.

#### Scenario: Failing initializer precondition leaves isolated state.docId unmutated
- **WHEN** an obsolete `ensureDocumentIdentity` call invokes on an already-stamped document failing the epoch/doc precondition
- **THEN** isolated closure returns `{ stamped: false }` with both `state.docId` and `state.ownerEpoch` unchanged

### Requirement: Public cleanupShareableMonitor acquires mutex and retires active BaselineLease
Calling `cleanupShareableMonitor(page)` MUST acquire the `pageLifetimeState` mutex and adopt and retire any active `BaselineLease` owner cleanly ahead of unlock.

#### Scenario: Cancelled action calling cleanupShareableMonitor consumes pending lease cleanly
- **WHEN** caller holds an active `BaselineLease`, aborts the action, and awaits `cleanupShareableMonitor(page)`
- **THEN** `cleanupShareableMonitor` retires `lease.owner` cleanly releasing the `BaselineLease`

### Requirement: New captureCommitToken succeeds immediately after cleanupShareableMonitor retires lease
After `cleanupShareableMonitor(page)` retires an abandoned `BaselineLease` and releases the mutex, a fresh `captureCommitToken` on the same `Page` MUST acquire and pass cleanly.

#### Scenario: Fresh captureCommitToken succeeds after cleanupShareableMonitor retires prior lease
- **WHEN** caller abandons a lease via `cleanupShareableMonitor(page)` and then invokes `captureCommitToken`
- **THEN** `captureCommitToken` acquires the mutex without `invalid_contract` and stores a new `BaselineLease`

### Requirement: Repeated cleanup-and-retry arms strictly one active observer callback per document
After `cleanupShareableMonitor` retires an abandoned lease, starting a new baseline check on the same document MUST maintain strictly one active isolated-world observer instance.

#### Scenario: Retry after cleanupShareableMonitor arms strictly single observer callback
- **WHEN** caller abandons a lease via `cleanupShareableMonitor(page)` and runs a fresh valid `captureCommitToken` plus `expectShareable`
- **THEN** `ensureMonitorArmed` runs with active observer count strictly equal to `1` returning `PassReportV1`

### Requirement: Document-root isolated observer omits attributeFilter catching late selector attributes
Attached directly on `document` inside `worldName: "sameview_internal"`, `ensureMonitorArmed` MUST omit `attributeFilter` so brand-new inserted nodes gaining matching attributes in later mutation batches still increment `seq`.

#### Scenario: Inserted settled node gaining declared data-testid in later batch increments seq cleanly
- **WHEN** an inserted wrapper contains a child already carrying `data-ready="true"` that receives `data-testid="queue-root"` in a subsequent mutation batch
- **THEN** observation without `attributeFilter` detects the new matching element in `document` and increments `seq` by `1`

### Requirement: Same-node multi-batch detach and reattach emits zero seq increments
Using `observedElements` `WeakMap<Element>` identity inside `ensureMonitorArmed`, moving the exact same `Element` instance across detach and reattach batches without a `settledAttribute` transition MUST keep `seq` unchanged (`+0`).

#### Scenario: Same-node detach and reattach across two mutation batches emits zero increments
- **WHEN** an already-settled `readinessEl` detaches in batch 1 and reattaches unchanged as the same `Element` instance in batch 2
- **THEN** `observedElements.has(el)` keeps `seq` unchanged (`+0`) rather than crediting a move as a commit

### Requirement: Replacement readiness element settling at equals increments seq under document root
When wrapper or `documentElement` replacement creates a new settled `Element` absent from `observedElements`, `ensureMonitorArmed` under `document` MUST increment `seq` by `1`.

#### Scenario: Higher-ancestor replacement settling at equals increments monotonic seq cleanly
- **WHEN** a wrapper ancestor of `readinessEl` is replaced with a fresh `Element` settling at `data-ready="true"`
- **THEN** `!observedElements.has(newEl)` records it cleanly under `document` observation and increments `seq` by `1`

### Requirement: Document-root observer preserves docId continuity across parent element replacement
Even across `document.documentElement` replacement within the same live `isolatedUniqueContextId`, `ensureMonitorArmed` MUST preserve `{ docId, seq }` closure continuity rather than resetting `seq` to `0`.

#### Scenario: documentElement swap retains docId continuity with monotonic seq bump
- **WHEN** an SPA swaps `document.documentElement` leaving isolated `docId` intact and mounts a fresh settled readiness node
- **THEN** `{ docId, seq }` keeps identical `docId` and increments `seq` cleanly by `1`

### Requirement: Isolated-world bookkeeping ignores main-world window property overwrites cleanly
Epoch, document identity, and observer slots MUST reside inside an isolated lexical closure in `worldName: "sameview_internal"` immune to main-world `window.*` overwrites.

#### Scenario: Page JS overwriting window properties fails to alter SameView snapshot reads
- **WHEN** main-world page JavaScript overwrites arbitrary `window` fields and globals during an active baseline
- **THEN** isolated `worldName: "sameview_internal"` closure reads genuine state completely unaffected returning `PassReportV1`

### Requirement: Isolated-world mutating commands reject stale ownerEpoch commands cleanly
Executing `ensureMonitorArmed` or `ensureDocumentIdentity` inside `worldName: "sameview_internal"` MUST abort with zero state change whenever caller `expectedEpoch` lags `state.ownerEpoch`.

#### Scenario: Obsolete expectedEpoch CDP evaluate returns false without mutating observer
- **WHEN** an obsolete `expectedEpoch: 1` `ensureMonitorArmed` call executes after `teardownOwner` retired `state.ownerEpoch` to `2`
- **THEN** the isolated guard returns `false` leaving observer hooks and `seq` untouched

### Requirement: Normalized previousCommitToken blocks matching settled tokens until transition
Under `post-action`, `expectShareable` MUST trim `previousCommitToken` and block settled reads matching that normalized string until a new token or deadline.

#### Scenario: Whitespace-padded previousCommitToken blocks unchanged DOM token until advance
- **WHEN** `expectShareable` receives `previousCommitToken: " 7 "` while DOM reads `"7"` before committing `"8"`
- **THEN** `"7"` remains blocked cleanly while `"8"` completes acceptance

### Requirement: Light-DOM row and container filter excludes Shadow DOM clones
Result `container` and `row` locators MUST keep strictly elements where `el.getRootNode() === document` in both Mode A and Mode B.

#### Scenario: Visible Shadow DOM row clone alongside single light row produces count 1
- **WHEN** a fixture contains `1` light-DOM match and `1` visible Shadow DOM clone matching `[data-testid="issue-row"]`
- **THEN** Mode A and Mode B count strictly `1` light row with zero ambiguity error

### Requirement: Light-DOM control and readiness filter excludes Shadow DOM clones
Setup, `readiness`, `control`, `commitToken`, `revisionLocator`, `datasetRevision`, and `emptyMarkerLocator` locators MUST exclude elements inside Shadow roots (`el.getRootNode() !== document`).

#### Scenario: Visible Shadow DOM control clone alongside light select reads light control cleanly
- **WHEN** a fixture renders a hidden-clone `<select>` inside an open Shadow root sharing `[data-testid="assignee-select"]` with the real light-DOM control
- **THEN** SameView reads strictly the light-DOM select value cleanly without ambiguity

### Requirement: Core descendant containment isolates multi.itemLocator inside own controlRoot
In Core snapshots, `multi.itemLocator` MUST filter matches strictly by `el !== controlRoot && controlRoot.contains(el)`.

#### Scenario: Sibling multi controls sharing item CSS selector remain isolated in Core
- **WHEN** two sibling `multi` controls use identical item CSS selectors inside separate `controlRoot` elements during `expectShareable`
- **THEN** each Core control snapshot reads strictly its own descendant items

### Requirement: Standalone descendant containment isolates multi.itemLocator inside own controlRoot
In standalone exported specs, `multi.itemLocator` MUST filter matches strictly by `el !== controlRoot && controlRoot.contains(el)`.

#### Scenario: Sibling multi controls sharing item CSS selector remain isolated in standalone replay
- **WHEN** an exported standalone spec checks two sibling `multi` controls sharing identical item CSS selectors inside separate `controlRoot` elements
- **THEN** the standalone runner compares strictly each control's own descendant items

### Requirement: Descendant containment isolates results.row inside results.container
`results.row` MUST filter matches strictly by `el !== resultsContainer && resultsContainer.contains(el)`.

#### Scenario: Out-of-container matching row element is ignored cleanly by results.row
- **WHEN** an unrelated sidebar widget outside `results.container` matches the `results.row` selector
- **THEN** descendant scoping ignores the sidebar widget and compares strictly container-owned rows

### Requirement: Descendant containment isolates results.emptyMarkerLocator inside results.container
`results.emptyMarkerLocator` MUST filter matches strictly by `el !== resultsContainer && resultsContainer.contains(el)`.

#### Scenario: Out-of-container empty badge never satisfies allowEmpty emptyMarkerLocator
- **WHEN** a zero-row view renders `results.emptyMarkerLocator` outside `results.container` rather than inside it
- **THEN** container scoping ignores the external element and classifies `unexpected_empty_results`

### Requirement: Endpoint locator validation precedes senderPrecondition
`validateSnapshotAndRoute` MUST validate endpoint locators (`missing_locator`) ahead of `senderPrecondition` checks.

#### Scenario: Missing control locator emits missing_locator ahead of failing senderPrecondition
- **WHEN** a `count === 0` control locator appears on a document whose `senderPrecondition` would fail
- **THEN** zero-count control validation emits `INCOMPLETE` (`missing_locator`) ahead of `sender_precondition_failed`

### Requirement: Legitimate empty typed control values pass snapshot validation
When a single matched control legitimately evaluates to `false`, `""`, or `[]`, snapshot validation MUST accept those empty values cleanly without treating them as missing.

#### Scenario: Checkbox false, empty text input, and empty multi array validate without missing_locator
- **WHEN** a settled valid snapshot contains a checkbox `false`, an empty text `<input>` `""`, and an empty `multi` selection `[]`
- **THEN** `validateSnapshotAndRoute` preserves all three empty control values and proceeds cleanly to replay

### Requirement: Mode B zero readiness cardinality emits missing_locator ahead of readiness_timeout
When `readiness.locator` matches `0` light-DOM nodes on a non-pending current document with stuck commit tokens in Mode B, it MUST classify `missing_locator` ahead of `readiness_timeout`.

#### Scenario: Mode B readiness count zero with unchanged commit token emits missing_locator
- **WHEN** Mode B observes `readiness.locator` count `0` on non-pending revision `"r1"` while commit token remains `"7"`
- **THEN** Mode B records terminal reject cleanly and emits `INCOMPLETE` (`missing_locator`) instead of `readiness_timeout`

### Requirement: Mode B multiple readiness cardinality emits ambiguous_locator ahead of readiness_timeout
When `readiness.locator` matches `> 1` light-DOM nodes on a non-pending current document with stuck commit tokens in Mode B, it MUST classify `ambiguous_locator` ahead of `readiness_timeout`.

#### Scenario: Mode B readiness count two with unchanged commit token emits ambiguous_locator
- **WHEN** Mode B observes `readiness.locator` count `2` on non-pending revision `"r1"` while commit token remains `"7"`
- **THEN** Mode B promotes `confirmedTerminalLocatorReject` cleanly and emits `INCOMPLETE` (`ambiguous_locator`) instead of `readiness_timeout`

### Requirement: Mode A zero readiness cardinality emits missing_locator ahead of readiness_timeout
When `readiness.locator` matches `0` light-DOM nodes in Mode A alongside stuck commit tokens, deadline classification MUST emit `missing_locator` ahead of `readiness_timeout`.

#### Scenario: Mode A readiness count zero with stuck commit token emits missing_locator
- **WHEN** Mode A observes `readiness.locator` count `0` on the current document while commit token remains `"7"`
- **THEN** Mode A classifies `INCOMPLETE` (`missing_locator`) ahead of `readiness_timeout`

### Requirement: Mode A multiple readiness cardinality emits ambiguous_locator ahead of readiness_timeout
When `readiness.locator` matches `> 1` light-DOM nodes in Mode A alongside stuck commit tokens, deadline classification MUST emit `ambiguous_locator` ahead of `readiness_timeout`.

#### Scenario: Mode A readiness count two with stuck commit token emits ambiguous_locator
- **WHEN** Mode A observes `readiness.locator` count `2` on the current document while commit token remains `"7"`
- **THEN** Mode A classifies `INCOMPLETE` (`ambiguous_locator`) ahead of `readiness_timeout`

### Requirement: Missing declared idAttribute rejects invalid_result_identifiers without text fallback
Row ID extraction MUST read strictly `results.idAttribute` and fail as `invalid_result_identifiers` if any visible row lacks it.

#### Scenario: Visible row omitting declared data-id attribute aborts without row text fallback
- **WHEN** a visible row contains text `"#104"` yet omits the declared `data-id` attribute
- **THEN** validation fails as `INCOMPLETE` (`invalid_result_identifiers`) before `senderPrecondition`

### Requirement: Duplicate visible row IDs reject invalid_result_identifiers
Row extraction MUST reject duplicate non-empty IDs under `results.idAttribute` as `INCOMPLETE` (`invalid_result_identifiers`).

#### Scenario: Two visible rows sharing ID #104 abort as invalid_result_identifiers
- **WHEN** two visible rows both yield `"#104"` under declared `idAttribute`
- **THEN** snapshot validation classifies `INCOMPLETE` (`invalid_result_identifiers`)

### Requirement: Coexisting visible rows and visible emptyMarkerLocator reject invalid_result_identifiers
Snapshot validation MUST reject a view displaying both visible rows and a visible container-scoped `emptyMarkerLocator` as `invalid_result_identifiers`.

#### Scenario: Visible row alongside visible emptyMarkerLocator rejects invalid_result_identifiers
- **WHEN** a settled container renders `[#104]` while `emptyMarkerLocator` is also visible inside that container
- **THEN** validation classifies `INCOMPLETE` (`invalid_result_identifiers`)

### Requirement: Zero visible rows with allowEmpty false fail unexpected_empty_results
When zero visible rows appear inside a settled `results.container` under `allowEmpty: false`, validation MUST fail deterministically as `unexpected_empty_results`.

#### Scenario: Zero rows on container with allowEmpty false emits unexpected_empty_results
- **WHEN** settled `results.container` contains zero visible rows while `allowEmpty` is `false`
- **THEN** validation classifies `INCOMPLETE` (`unexpected_empty_results`)

### Requirement: Zero visible rows with missing allowEmpty marker fail unexpected_empty_results
When `allowEmpty: true` finds zero visible rows inside `results.container` yet container-scoped `emptyMarkerLocator` is absent, validation MUST fail as `unexpected_empty_results`.

#### Scenario: Zero rows under allowEmpty true lacking visible emptyMarkerLocator emits unexpected_empty_results
- **WHEN** settled `results.container` renders zero rows under `allowEmpty: true` without any visible `emptyMarkerLocator` inside it
- **THEN** validation classifies `INCOMPLETE` (`unexpected_empty_results`)

### Requirement: Mode B enforces strict nonblank pre and post tuple equality before promoting reads
For `readinessCount === 1`, `settledMatches === true`, and `revisionCount === 1`, Mode B MUST verify trimmed nonblank `revisionText` plus `pre === post` tuple equality (`epoch`, `docId`, `href`, `revisionCount`, `revisionText`, `settledMatches`, `readinessCount`) ahead of acceptance.

#### Scenario: Single mid-bracket docId shift in Mode B discards provisional error and retries to PASS
- **WHEN** a same-URL document reload shifts `docId` between `pre` and `post` during async locator resolution, then stabilizes cleanly
- **THEN** tuple inequality discards the provisional bracket and retries inside budget to `PASS (0)`

### Requirement: Mode B classifies zero-count contract.readiness.revisionLocator at deadline as missing_locator
When `contract.readiness.revisionLocator` matches `count === 0` elements on settled Mode B readiness, Mode B MUST promote `failingTarget` (`field: "revisionLocator"`, `expectedPredicate: "nonblank_text"`, `recordedCount: 0`) failing as `missing_locator`.

#### Scenario: Absent Mode B revisionLocator fails deadline as missing_locator
- **WHEN** a Mode B page commits `settledAttribute` and `readinessCount === 1` while `contract.readiness.revisionLocator` matches `0` elements until deadline
- **THEN** Mode B rejects as `INCOMPLETE` (`missing_locator`) cleanly

### Requirement: Mode B classifies persistently blank contract.readiness.revisionLocator as missing_locator
When `contract.readiness.revisionLocator` matches `count === 1` element whose trimmed text remains empty or whitespace past `timeoutMs`, Mode B MUST classify `missing_locator` (`expectedPredicate: "nonblank_text"`).

#### Scenario: Consistently blank Mode B revisionLocator fails deadline as missing_locator
- **WHEN** a Mode B page commits `settledAttribute` and `readinessCount === 1` while `contract.readiness.revisionLocator` contains whitespace `"   "` until `timeoutMs`
- **THEN** Mode B never promotes a blank tuple and emits `INCOMPLETE` (`missing_locator`) at deadline

### Requirement: Mode B classifies ambiguous contract.readiness.revisionLocator as ambiguous_locator
When `contract.readiness.revisionLocator` matches `count > 1` elements on settled Mode B readiness past deadline, Mode B MUST classify `ambiguous_locator`.

#### Scenario: Duplicate Mode B revisionLocator matches emit ambiguous_locator at deadline
- **WHEN** `contract.readiness.revisionLocator` resolves to `2` visible light-DOM elements through `timeoutMs`
- **THEN** Mode B fails with `INCOMPLETE` (`ambiguous_locator`) cleanly

### Requirement: Mode B post-bracket revision pending or shift discards read and recovers cleanly
When `pre` reads a valid non-pending revision before DOM mutates `post` to `"pending:"` or blank mid-bracket and then recovers cleanly, Mode B MUST discard the provisional read and retry to `PASS (0)`.

#### Scenario: Mid-bracket revision mutation recovering later yields Mode B PASS
- **WHEN** Mode B sees valid `pre` revision `"r1"`, shifts to `"pending:r2"` before `post` completes, and stabilizes on `"r2"` inside budget
- **THEN** `pre !== post` discards the provisional bracket and retries cleanly to `PASS (0)`

### Requirement: Deadline probe invalidates stale locator error when unobserved pending revision appears
Before emitting a cached locator reject, the bounded V8 deadline probe MUST inspect live `{ docId, href, revisionText, pendingSeq }`, setting `sawPendingRevisionOnCurrentDoc = true` and discarding stale locator rejects whenever `pending:` shifted unobserved.

#### Scenario: Unobserved pending:r2 clears cached missing_locator and emits unstable_render_revision
- **WHEN** revision `"r1"` records `confirmedTerminalLocatorReject` (`missing_locator`) and DOM enters `"pending:r2"` before a stalled read expires at deadline
- **THEN** the bounded V8 probe observes `"pending:r2"`, sets `sawPendingRevisionOnCurrentDoc: true`, discards stale reject, and classifies `unstable_render_revision`

### Requirement: Deadline probe treats count_eq_1 recovery on empty-text readiness node as valid
When evaluating cached `failingTarget` under `expectedPredicate: "count_eq_1"`, the bounded probe MUST recover cardinality (`readiness` count `1`) without rejecting empty element text (`readiness_timeout` rather than `missing_locator`).

#### Scenario: Recovered empty-text Mode A readiness count clears stale missing_locator cleanly
- **WHEN** Mode A records `missing_locator` on `failingTarget` (`expectedPredicate: "count_eq_1"`), live empty-text readiness node recovers to `count === 1` (unsettled), and deadline fires
- **THEN** the bounded probe sees `expectedPredicate === "count_eq_1"` with `count === 1`, invalidates `missing_locator`, and classifies `INCOMPLETE` (`readiness_timeout`) rather than demanding nonblank text

### Requirement: Deadline probe enforces nonblank text checks on commitToken, datasetRevision, and revisionLocator
When evaluating `failingTarget` (`commitToken`, `datasetRevision`, or `revisionLocator`) under `expectedPredicate: "nonblank_text"`, the bounded probe MUST reject empty trimmed `count === 1` text cleanly as `missing_locator`.

#### Scenario: Recovered whitespace-only revision or datasetRevision element emits missing_locator
- **WHEN** a deadline probe evaluates `expectedPredicate: "nonblank_text"` finding `count === 1` with `"   "` text
- **THEN** nonblank validation emits `INCOMPLETE` (`missing_locator`) ahead of `readiness_timeout`

### Requirement: Deadline probe maps missing container_present count to missing_route_container
When evaluating `failingTarget` under `expectedPredicate: "container_present"`, the bounded probe MUST emit `missing_route_container` whenever live `count === 0`.

#### Scenario: Container probe observing missing route container emits missing_route_container
- **WHEN** Mode A deadline probe evaluates `failingTarget` (`field: "container"`, `expectedPredicate: "container_present"`) and finds `count === 0`
- **THEN** live terminal recomputation preserves `INCOMPLETE` (`missing_route_container`)

### Requirement: Deadline probe maps multiple container_present count to ambiguous_locator
When evaluating `failingTarget` under `expectedPredicate: "container_present"`, the bounded probe MUST emit `ambiguous_locator` whenever live `count > 1`.

#### Scenario: Container probe observing two containers emits ambiguous_locator
- **WHEN** Mode A deadline probe evaluates `failingTarget` (`field: "container"`, `expectedPredicate: "container_present"`) and finds `count === 2`
- **THEN** live terminal recomputation promotes `INCOMPLETE` (`ambiguous_locator`)

### Requirement: Deadline probe recomputes terminal reason from live failingTarget count
When the bounded deadline probe finds `failingTarget` still failing cardinality on an unchanged document, it MUST recompute the live terminal code from live `count` before rechecking boundary precedence.

#### Scenario: Mode A locator count shifting from zero to two emits live ambiguous_locator
- **WHEN** Mode A caches `missing_locator` at `readinessCount === 0` and the live DOM changes to `readinessCount === 2` before the deadline probe runs
- **THEN** the probe recomputes the terminal code from live count `2` and emits `INCOMPLETE` (`ambiguous_locator`) instead of stale `missing_locator` or `readiness_timeout`

### Requirement: Mode B deadline probe checks isolated identity plus revision-fenced role or label parity
For Mode B `role`/`label` `failingTarget` descriptors, the bounded deadline probe MUST confirm unchanged isolated identity alongside revision-fenced `pre === post` count and predicate parity before computing the live terminal reason.

#### Scenario: Mode B role locator recovers cleanly inside revision-fenced deadline probe
- **WHEN** Mode B caches `missing_locator` on a `role` control locator whose DOM recovers `count === 1` under unchanged revision ahead of deadline expiry
- **THEN** the revision-fenced `pre === post` Mode B probe observes live recovery cleanly before boundary precedence recheck

### Requirement: Snapshot terminal precedence classifies runtime page or target closure first
Whenever a snapshot wait, CDP await, promotion gate, or deadline probe observes `page.isClosed()` or `isTargetClosedError(err)` ahead of non-contract terminals, runner MUST emit `page_closed`.

#### Scenario: Closed sender page failing deadline probe CDP call classifies page_closed
- **WHEN** `senderPage` closes mid-probe causing `Runtime.evaluate` to throw a target-closed error
- **THEN** `sawTargetClosedError` enforces Step `0` `page_closed` ahead of `unstable_render_revision` and `readiness_timeout`

### Requirement: Post-probe boundary check applies Steps 1-3 transport and Fetch errors over locator codes
Immediately after ANY Mode A or Mode B deadline probe returns, Node MUST re-evaluate Steps 1–3 (`blockedHopReason`, `fetchErrorReason`, `loginLatchTriggered`, route checks) ahead of emitting locator outcomes.

#### Scenario: Mid-probe Fetch hop block takes precedence over Mode B live missing_locator
- **WHEN** a Mode B deadline locator probe returns live count `0` while `Fetch.requestPaused` latches `blockedHopReason: "wrong_route"`
- **THEN** post-probe boundary re-evaluation overrides the locator error cleanly and emits `INCOMPLETE` (`wrong_route`)

### Requirement: Post-probe check detects live main-frame gen or loaderId shifts over stale locator errors
Whenever post-probe Node verification detects a shifted `mainFrameDocGeneration`, `docId`, `loaderId`, or `liveMainFrameUrl` outside the probed document, stale locator outcomes MUST clear as tears.

#### Scenario: Live frame loaderId advance arriving during returned Mode A probe invalidates stale locator error
- **WHEN** `mainFrameDocGeneration` and `loaderId` advance concurrently with a returning Mode A deadline probe
- **THEN** Node detects live generation shift cleanly without emitting a stale cached locator code

### Requirement: Timed-out deadline probe re-runs boundary precedence before timeout fallback
Whenever a bounded deadline locator probe exceeds its budget, Node MUST re-evaluate boundary precedence Steps 0–3 inside `finally` ahead of timeout fallback.

#### Scenario: Timed-out Mode A deadline probe yields to loginLatchTriggered as access_required
- **WHEN** a Mode A bounded deadline probe times out after `loginLatchTriggered` latches true
- **THEN** `finally` boundary re-evaluation outranks timeout fallback and emits `INCOMPLETE` (`access_required`)

### Requirement: Rejected deadline probe re-runs boundary precedence cleanly inside finally
Whenever a bounded deadline locator probe rejects with an execution error, Node MUST re-evaluate boundary precedence Steps 0–3 inside `finally` ahead of tear fallback.

#### Scenario: Rejected Mode B probe yields to off-origin runtime URL as wrong_route
- **WHEN** a replacement navigation rejects an in-flight Mode B deadline probe while committing off-origin `https://evil.test/`
- **THEN** `finally` boundary re-evaluation catches the off-origin URL and emits `INCOMPLETE` (`wrong_route`)

### Requirement: Mode A post-await monotonic clock deterministically discards overdue reads as readiness_timeout
Mode A `raceWithDeadline` and promotion checks MUST verify `performance.now() < deadlineMs` synchronously upon await settlement discarding overdue reads without setting tear flags.

#### Scenario: Mode A overdue modeAEvalDelayOnce fulfills past deadline without setting tear flags
- **WHEN** Mode A read #1 sees settled `false` on `timeoutMs: 250` and `modeAEvalDelayOnce` (`delayMs: 400`, `"fulfill"`) resolves overdue
- **THEN** synchronous `performance.now() < deadlineMs` discards the overdue read throwing `SameViewIncompleteError` (`readiness_timeout`)

### Requirement: Mode B post-await monotonic clock deterministically discards overdue reads as readiness_timeout
Mode B `raceWithDeadline` and promotion checks MUST verify `performance.now() < deadlineMs` synchronously upon await settlement discarding overdue async awaits cleanly.

#### Scenario: Mode B overdue evaluate past deadline emits readiness_timeout cleanly
- **WHEN** Mode B settles past `deadlineMs` during an overdue async evaluate or locator wait without pending/tear history
- **THEN** synchronous `performance.now() < deadlineMs` discards the overdue result emitting `INCOMPLETE` (`readiness_timeout`)

### Requirement: Sustained pending revision markers persisting at deadline classify unstable_render_revision
When `revisionLocator` stays `"pending:"` past deadline without a superseding clean non-pending read, expiration MUST classify `INCOMPLETE` (`unstable_render_revision`).

#### Scenario: Mode B stuck on pending: past deadline returns unstable_render_revision
- **WHEN** Mode B `revisionLocator` remains `"pending:wait"` while `commitTokenLocator` stays stuck until deadline
- **THEN** deadline classification returns `INCOMPLETE` (`unstable_render_revision`) instead of `readiness_timeout`

### Requirement: Sustained document replacement tears un-cleared by stable reads classify unstable_render_revision
Repeated `docId` mismatches persisting past any earlier clean current-doc read through deadline MUST classify `unstable_render_revision`.

#### Scenario: Continuous post-stable Mode B docId tears classify unstable_render_revision
- **WHEN** Mode B captures an initial unsettled snapshot on `doc1`, then hits continuous `pre !== post` `docId` tears with no newer stable bracket through deadline
- **THEN** deadline classification clears the stale snapshot and emits `INCOMPLETE` (`unstable_render_revision`)

### Requirement: Transient early document tears cleared by later stable unsettled read classify readiness_timeout
When an early `docId` shift clears before a newer stable non-pending unsettled read persisting unchanged to deadline, evaluation MUST classify `readiness_timeout`.

#### Scenario: Early docId shift cleared by later stable unsettled read emits readiness_timeout
- **WHEN** Mode B experiences one early `docId` shift then stabilizes on an unsettled current-doc bracket unchanged until deadline
- **THEN** the later clean non-pending read clears prior tear flags and classifies `INCOMPLETE` (`readiness_timeout`)

### Requirement: Transient early pending marker cleared by later stable unsettled read classifies readiness_timeout
When an early `"pending:"` revision resolves into a clean non-pending unsettled bracket persisting unchanged until deadline, evaluation MUST classify `readiness_timeout`.

#### Scenario: Early transient pending:r1 recovering to stable unsettled r2 emits readiness_timeout
- **WHEN** Mode B observes `"pending:r1"` early and settles on clean non-pending unsettled `"r2"` until `timeoutMs`
- **THEN** the later non-pending unsettled read clears `sawPendingRevisionOnCurrentDoc` classifying `INCOMPLETE` (`readiness_timeout`)

### Requirement: Bootstrap navigation flag exempts initial page.goto from tear detection
SameView's initial `page.goto` MUST run under `bootstrapNavigationPending: true` so the initial load commits cleanly without setting `sawDocTearOrRevisionMismatch`.

#### Scenario: Initial page.goto advancing mainFrameDocGeneration keeps sawDocTear false
- **WHEN** SameView issues initial `page.goto` for isolated replay and `Page.frameNavigated` commits the first document
- **THEN** `mainFrameDocGeneration` advances cleanly with `sawDocTearOrRevisionMismatch === false`

### Requirement: Declared datasetRevision checks sender and recipient nonblank parity
When `datasetRevision` is declared, differing non-empty sender versus recipient values MUST abort comparison as `INCOMPLETE` (`dataset_revision_changed`).

#### Scenario: Mismatched sender v1 versus recipient v2 datasetRevision aborts as dataset_revision_changed
- **WHEN** sender reads `datasetRevision` `"v1"` and anonymous recipient reads `"v2"` on matching routes and rows
- **THEN** comparison classifies `INCOMPLETE` (`dataset_revision_changed`) rather than `PASS`

### Requirement: Missing zero-count declared datasetRevision classifies missing_locator
When `datasetRevision` is declared and `datasetRevision.locator` matches `0` light-DOM elements on a settled view, validation MUST abort as `INCOMPLETE` (`missing_locator`).

#### Scenario: Zero matching elements for declared datasetRevision emits missing_locator
- **WHEN** a settled sender page omits any visible element matching `datasetRevision.locator`
- **THEN** validation aborts pre-replay as `INCOMPLETE` (`missing_locator`)

### Requirement: Whitespace-blank single declared datasetRevision classifies missing_locator
When `datasetRevision.locator` matches `1` light-DOM element whose trimmed text is empty (`""`), validation MUST abort as `INCOMPLETE` (`missing_locator`).

#### Scenario: Uniquely matched whitespace-only datasetRevision emits missing_locator
- **WHEN** `datasetRevision.locator` resolves to `1` visible element containing `"   "` on a settled view
- **THEN** validation aborts cleanly with `INCOMPLETE` (`missing_locator`)

### Requirement: Ambiguous declared datasetRevision matching multiple elements classifies ambiguous_locator
When `datasetRevision.locator` matches more than one light-DOM element on a settled view, validation MUST abort as `INCOMPLETE` (`ambiguous_locator`).

#### Scenario: Two elements matching datasetRevision.locator emit ambiguous_locator
- **WHEN** `datasetRevision.locator` matches `2` visible light-DOM elements on a settled view
- **THEN** validation aborts cleanly with `INCOMPLETE` (`ambiguous_locator`)

### Requirement: Post-action missing commitTokenLocator emits missing_locator on settled destination
When `previousCommitToken` is supplied and a settled destination satisfies `readinessCount === 1` while matching zero `commitTokenLocator` nodes, validation MUST emit `missing_locator`.

#### Scenario: Settled destination with count zero commitTokenLocator fails missing_locator
- **WHEN** `previousCommitToken` is `"7"` and settled post-action view has `readinessCount === 1` and `commitTokenLocator` count `0`
- **THEN** validation emits `INCOMPLETE` (`missing_locator`) instead of `readiness_timeout`
