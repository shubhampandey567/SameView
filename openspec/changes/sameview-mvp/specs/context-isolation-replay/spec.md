# Spec Delta: Context Isolation Replay

## Purpose

Defines `COLD_RUNTIME_PROFILE` library-mode subprocess execution (`playwright@1.66.0`, Chromium `160.0.8195.19`, `chromiumSandbox: true`), ordered CDP `Fetch`/`Network`/`Runtime`/`Page` init, unambiguous boundary precedence, exact `RE2JS` route/hash matchers, atomic acceptance sync, and LCS `orderMismatch`.

## ADDED Requirements

### Requirement: Recipient replay subprocess launches sandboxed Chromium omitting httpCredentials
Core recipient and standalone replay MUST launch Chromium `160.0.8195.19` under `COLD_RUNTIME_PROFILE` (`chromium.launch({ headless: true, chromiumSandbox: true })`) inside an isolated Node subprocess omitting caller `httpCredentials`.

#### Scenario: Credentialed worker calls expectShareable against pinned headless HTTP 401 HTML
- **WHEN** a Playwright Test worker obtains its sender page via `createGuardedSenderContext(browser, { httpCredentials })` against HTTP `401 Basic` HTML lacking `results.container`
- **THEN** the subprocess launches sandboxed Chromium omitting credentials (`1` recipient request, zero auth headers, `0` retries) throwing `SameViewIncompleteError` (`missing_route_container`)

### Requirement: Recipient replay subprocess omits caller clientCertificates completely
Inside the isolated subprocess, the recipient `BrowserContext` MUST omit parent worker `clientCertificates` completely.

#### Scenario: Worker holding clientCertificates invokes expectShareable cleanly isolated
- **WHEN** a Playwright Test worker configured with `clientCertificates` triggers anonymous `expectShareable`
- **THEN** the isolated recipient `BrowserContext` launches without client certificates and fails client-certificate endpoints isolation cleanly

### Requirement: Subprocess controllers open piped stdin, stdout, and stderr streams
Core replay, offline `demo`, and standalone controllers MUST spawn children with `stdio: ["pipe", "pipe", "pipe"]` rather than `"ignore"` so bounded requests and results stream cleanly.

#### Scenario: Subprocess controller transmits request frame cleanly over piped stdin
- **WHEN** Core replay or standalone runner spawns its child Chromium controller
- **THEN** child receives the JSON `Request` frame on piped `stdin` and writes its result frame on piped `stdout`

### Requirement: Subprocess controllers reject oversized IPC frames deterministically
Core replay and standalone controllers MUST reject result frames exceeding `1 MiB` cleanly without forwarding unvalidated output.

#### Scenario: Oversized subprocess IPC frame rejects as navigation_failed
- **WHEN** a child subprocess emits a JSON IPC frame exceeding `1 MiB`
- **THEN** the parent controller closes pipes and emits sanitized `navigation_failed`

### Requirement: Subprocess controllers reject truncated IPC frames deterministically
Core replay and standalone controllers MUST reject incomplete or truncated JSON IPC frames deterministically as `navigation_failed`.

#### Scenario: Truncated subprocess IPC frame rejects as navigation_failed
- **WHEN** a child subprocess closes `stdout` mid-JSON frame
- **THEN** the parent controller emits sanitized `navigation_failed`

### Requirement: Core replay child crash scrubs raw stderr and awaits descendant exit
When the Core replay subprocess crashes emitting raw stack traces or URLs on `stderr`, Core MUST kill any surviving descendants, await exit confirmation, scrub `stderr`, and throw `navigation_failed`.

#### Scenario: Crashed Core replay child suppresses all raw stderr and confirms exit
- **WHEN** the Core Chromium replay child exits non-zero printing a stderr sentinel
- **THEN** Core confirms descendant process exit and throws `navigation_failed` with zero raw child stderr output

### Requirement: Core replay child timeout kills entire descendant tree, scrubs stderr, and awaits exit
When Core replay exceeds `subprocessTimeoutMs`, Core MUST kill the entire child process group/tree, await exit confirmation, scrub `stderr`, and throw `navigation_failed`.

#### Scenario: Timed-out Core replay child tree confirms descendant exit suppressing stderr
- **WHEN** the Core replay child hangs past `subprocessTimeoutMs` after writing a stderr sentinel
- **THEN** Core terminates and confirms exit of all descendant processes and throws `navigation_failed` with zero raw child stderr

### Requirement: Offline demo child crash scrubs stderr and awaits descendant exit
When `sameview demo` encounters a child crash, it MUST await descendant exit confirmation, emit zero raw stderr traces, and exit `2`.

#### Scenario: Crashed offline demo child awaits descendant exit and scrubs stderr sentinel
- **WHEN** an offline `sameview demo` child exits non-zero printing a stderr sentinel
- **THEN** `sameview demo` awaits exit of all descendants, suppresses raw child stderr completely, and exits `2`

### Requirement: Offline demo child timeout kills descendant tree and scrubs stderr
When `sameview demo` hits a child timeout, it MUST terminate the descendant tree, await exit confirmation, suppress raw stderr, and exit `2`.

#### Scenario: Timed-out offline demo child kills tree, confirms descendant exit, and scrubs stderr
- **WHEN** an offline `sameview demo` child hangs past timeout after writing a stderr sentinel
- **THEN** `sameview demo` terminates the child tree, confirms exit of all descendants, emits zero raw child stderr, and exits `2`

### Requirement: Recipient replay context isolates localStorage
Inside the isolated subprocess, the recipient `BrowserContext` MUST initialize empty `localStorage` leaving sender `localStorage` keys absent.

#### Scenario: Recipient replay sees zero sender localStorage keys
- **WHEN** a sender context stores `localStorage` keys before invoking `expectShareable`
- **THEN** the isolated recipient starts with `localStorage.length === 0`

### Requirement: Recipient replay context isolates sessionStorage
Inside the isolated subprocess, the recipient `BrowserContext` MUST initialize empty `sessionStorage` leaving sender `sessionStorage` keys absent.

#### Scenario: Recipient replay sees zero sender sessionStorage keys
- **WHEN** a sender context stores `sessionStorage` keys before invoking `expectShareable`
- **THEN** the isolated recipient starts with `sessionStorage.length === 0`

### Requirement: Recipient replay context initializes empty extraHTTPHeaders
Inside the isolated subprocess, the recipient `BrowserContext` MUST initialize `extraHTTPHeaders: {}` omitting parent custom HTTP headers.

#### Scenario: Recipient replay strips parent worker extraHTTPHeaders
- **WHEN** a sender context sets custom `X-Session-Token` via `extraHTTPHeaders` before calling `expectShareable`
- **THEN** the isolated recipient sends HTTP requests with zero `X-Session-Token` header attached

### Requirement: Recipient replay context blocks all Service Workers unconditionally
Inside the isolated subprocess, the recipient `BrowserContext` MUST initialize `serviceWorkers: "block"`.

#### Scenario: Recipient replay blocks service worker script execution
- **WHEN** a target page attempts registering an offline-caching Service Worker on replay
- **THEN** the isolated recipient context blocks Service Worker registration and requests under `serviceWorkers: "block"`

### Requirement: Recipient context mirrors declared locale without identity leakage
When `nonIdentitySettings` specifies `locale`, the isolated recipient context MUST apply that locale while keeping storage and credentials scrubbed.

#### Scenario: Declared locale applies inside scrubbed recipient context
- **WHEN** `nonIdentitySettings` declares `{ locale: "en-IN" }` alongside sender cookies
- **THEN** the isolated recipient renders under `en-IN` with empty sender cookies

### Requirement: Recipient context mirrors declared viewport without identity leakage
When `nonIdentitySettings` specifies `viewport`, the isolated recipient context MUST apply those viewport dimensions inside its scrubbed environment.

#### Scenario: Declared viewport applies inside scrubbed recipient context
- **WHEN** `nonIdentitySettings` declares `{ viewport: { width: 1280, height: 800 } }`
- **THEN** the isolated recipient viewport size matches `1280x800` inside scrubbed isolation

### Requirement: Recipient context mirrors declared timezoneId without identity leakage
When `nonIdentitySettings` specifies `timezoneId`, the isolated recipient context MUST apply that timezone inside its scrubbed environment.

#### Scenario: Declared timezoneId applies inside scrubbed recipient context
- **WHEN** `nonIdentitySettings` declares `{ timezoneId: "Asia/Kolkata" }`
- **THEN** recipient `Intl.DateTimeFormat().resolvedOptions().timeZone` resolves `"Asia/Kolkata"` inside scrubbed isolation

### Requirement: Page-lifetime coreSession buffers early startup navigations ahead of Page.getFrameTree
On live caller `Page`s, persistent `coreSession` MUST register `Page.frameRequestedNavigation` ahead of `Page.enable`, buffering `disposition: "currentTab"` requests in `preFrameTreeBuffer` until `Page.getFrameTree` seeds `mainFrameId`.

#### Scenario: Pre-tree currentTab frameRequestedNavigation replays into pendingStartupNavSeq
- **WHEN** `Page.frameRequestedNavigation` with `disposition: "currentTab"` arrives after `Page.enable` ahead of initial `Page.getFrameTree`
- **THEN** `preFrameTreeBuffer` captures and replays it cleanly into `pendingStartupNavSeq` as soon as `mainFrameId` seeds

### Requirement: Page-lifetime coreSession buffers early frameAttached events ahead of Page.getFrameTree
Persistent `coreSession` MUST register `Page.frameAttached` ahead of calling `Page.enable`, buffering early child frame events in `preFrameTreeBuffer` until `Page.getFrameTree` seeds `mainFrameId`.

#### Scenario: Early frameAttached ahead of Page.getFrameTree replays into knownSubframeIds
- **WHEN** `Page.frameAttached` fires after `Page.enable` before the initial `Page.getFrameTree` response returns
- **THEN** `preFrameTreeBuffer` retains the child frame ID and replays it into `knownSubframeIds` once `Page.getFrameTree` resolves

### Requirement: Persistent OOPIF tracker attaches child CDPSessions on initial scan
On `coreSession` setup, initial remote non-main frames MUST attach and retain active child `CDPSession` entries inside `entry.oopifSessions` (`Page.enable` + `Page.getFrameTree`).

#### Scenario: Pre-existing remote OOPIF attaches and retains child CDPSession on initial scan
- **WHEN** a preloaded caller `Page` already contains a cross-origin remote iframe ahead of `captureCommitToken`
- **THEN** initial `ensureOopifTracked` scan attaches and retains the child `CDPSession` in `entry.oopifSessions` seeding `knownSubframeIds`

### Requirement: Persistent OOPIF tracker attaches child CDPSessions on frameattached
Whenever `frameattached` introduces a remote frame absent from `entry.oopifSessions`, `ensureOopifTracked` MUST attach and retain its active child `CDPSession`.

#### Scenario: Dynamically attached remote OOPIF retains child CDPSession on frameattached
- **WHEN** script inserts a cross-origin remote iframe dynamically during a monitored run
- **THEN** `frameattached` attaches and retains a child `CDPSession` in `entry.oopifSessions` and seeds child frame IDs

### Requirement: Persistent OOPIF tracker attaches child CDPSessions on cross-origin framenavigated
Whenever cross-origin `framenavigated` upgrades an existing same-process iframe lacking an `entry.oopifSessions` handle, `ensureOopifTracked` MUST attach and retain its child `CDPSession`.

#### Scenario: Same-process iframe upgrading cross-origin attaches retained child CDPSession on framenavigated
- **WHEN** an initially same-process iframe navigates cross-origin becoming a remote OOPIF
- **THEN** `framenavigated` attaches and retains a persistent child `CDPSession` in `entry.oopifSessions` and seeds child frame IDs

### Requirement: Persistent OOPIF tracker evicts closed session handles for remote-local-remote reattachment
Attaching a child OOPIF `CDPSession` MUST register `session.once("close")` removing only matching `{ session, epoch }` handles and re-probing if the frame remains attached.

#### Scenario: Frame transitioning remote to local to remote reattaches fresh child CDPSession cleanly
- **WHEN** an OOPIF navigates back same-origin (disposing its first child `CDPSession`) and then navigates cross-origin again
- **THEN** `session.once("close")` evicts the matching `{ session, epoch }` entry so the second cross-origin upgrade attaches a fresh child `CDPSession`

### Requirement: Persistent OOPIF tracker fences async probes against oopifProbeSeq and frameRegistryGen
`ensureOopifTracked` MUST fence async attachment and `Page.getFrameTree` results against both `oopifProbeSeq` and `frameRegistryGen`, discarding superseded or removed-frame completions.

#### Scenario: Nested frame removal during getFrameTree prevents stale frame-tree overwrite
- **WHEN** a nested child OOPIF detaches with `reason: "remove"` while its parent `Page.getFrameTree` is in flight
- **THEN** `frameRegistryGen` fencing discards the stale `getFrameTree` result and keeps the removed frame evicted

### Requirement: Page-lifetime coreSession preserves knownSubframeIds on frameDetached swap
Persistent `coreSession` MUST keep `frameId` in `knownSubframeIds` when `Page.frameDetached` reports `reason === "swap"` across process migrations.

#### Scenario: Out-of-process iframe swap retains child frameId in knownSubframeIds
- **WHEN** a live embedded iframe triggers `Page.frameDetached` with `reason: "swap"` while migrating processes
- **THEN** `knownSubframeIds` retains that subframe ID so subsequent `Document` requests continue without false `wrong_route` aborts

### Requirement: Page-lifetime coreSession installs isolated world init script once per Page
Persistent `coreSession` MUST install `Page.addScriptToEvaluateOnNewDocument` (`worldName: "sameview_internal"`, `runImmediately: true`) strictly once per caller-owned `Page` (`initScriptCount === 1`).

#### Scenario: Repeated checks on one caller Page install isolated init script strictly once
- **WHEN** multiple `expectShareable` or `captureCommitToken` runs execute sequentially on the same caller-owned `Page`
- **THEN** `coreSession` preserves `isolatedInitInstalled` cleanly keeping `initScriptCount` equal to `1`

### Requirement: Page-lifetime coreSession attaches isolated world to preloaded frames cleanly
When attaching to an already-loaded `Page`, persistent `coreSession` MUST invoke `Page.createIsolatedWorld({ frameId: mainFrameId, worldName: "sameview_internal" })` prior to running checks.

#### Scenario: Preloaded Page attach invokes Page.createIsolatedWorld for mainFrameId
- **WHEN** `coreSession` attaches to an already-navigated `Page` ahead of document reload
- **THEN** `Page.createIsolatedWorld` creates the `sameview_internal` execution context targeting `mainFrameId`

### Requirement: Preloaded Page attach verifies ensureIsolatedWorldReady inside isolatedUniqueContextId
Before baseline arming on a preloaded `Page`, persistent `coreSession` MUST confirm isolated closure initialization via `Runtime.evaluate({ uniqueContextId: isolatedUniqueContextId, expression: "ensureIsolatedWorldReady()" })`.

#### Scenario: Preloaded Page attach confirms ensureIsolatedWorldReady cleanly
- **WHEN** `Page.createIsolatedWorld` and `Runtime.enable` bind `isolatedUniqueContextId` on a preloaded `Page`
- **THEN** `Runtime.evaluate("ensureIsolatedWorldReady()")` confirms closure readiness cleanly prior to monitoring

### Requirement: Runtime.executionContextCreated binds isolatedUniqueContextId strictly to mainFrameId
Persistent `coreSession` MUST bind `isolatedUniqueContextId` exclusively when `Runtime.executionContextCreated` reports `name === "sameview_internal"`, `auxData.isDefault === false`, and `auxData.frameId === mainFrameId`, ignoring child subframes.

#### Scenario: Child iframe sameview_internal execution context never overwrites main-frame isolatedUniqueContextId
- **WHEN** an embedded subframe emits `Runtime.executionContextCreated` with `name === "sameview_internal"` and subframe `auxData.frameId`
- **THEN** `coreSession` records it in `liveContexts` without displacing `mainFrameId`'s `isolatedUniqueContextId`

### Requirement: Guarded sender contexts reject page.route registration pre-navigation
`createGuardedSenderContext` child pages MUST wrap `page.route` recording `routeTaintedPages` so downstream Playwright routing aborts pre-navigation as `invalid_contract`.

#### Scenario: Calling page.route on a guarded sender Page rejects pre-navigation as invalid_contract
- **WHEN** caller registers `page.route("**/*", r => r.continue({ url: "https://evil.test" }))` on a `createGuardedSenderContext` page ahead of `expectShareable`
- **THEN** `expectShareable` detects `routeTaintedPages` pre-navigation and throws `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Guarded sender contexts reject context.route registration pre-navigation
`createGuardedSenderContext` MUST wrap `context.route` recording `routeTaintedContexts` so context-wide routing aborts pre-navigation as `invalid_contract`.

#### Scenario: Calling context.route on a guarded sender context rejects pre-navigation as invalid_contract
- **WHEN** caller registers `context.route("**/*", ...)` on a `createGuardedSenderContext` context ahead of `captureCommitToken`
- **THEN** `captureCommitToken` detects `routeTaintedContexts` pre-navigation and throws `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Guarded sender contexts reject context.routeFromHAR pre-navigation
`createGuardedSenderContext` MUST taint `routeTaintedContexts` when `context.routeFromHAR` is called, rejecting pre-navigation as `invalid_contract`.

#### Scenario: Calling context.routeFromHAR on a guarded context rejects invalid_contract
- **WHEN** caller invokes `context.routeFromHAR(...)` on a `createGuardedSenderContext` context ahead of `expectShareable`
- **THEN** pre-navigation taint checks fail closed with `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Guarded sender pages reject page.routeFromHAR pre-navigation
Wrapped sender pages MUST taint `routeTaintedPages` when `page.routeFromHAR` is called, rejecting pre-navigation as `invalid_contract`.

#### Scenario: Calling page.routeFromHAR on a guarded page rejects invalid_contract
- **WHEN** caller invokes `page.routeFromHAR(...)` on a wrapped sender `Page` ahead of `expectShareable`
- **THEN** pre-navigation taint checks fail closed with `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Persistent fetchSession enables Document-only Fetch interception bypassing subresources
Persistent `fetchSession` MUST configure `Fetch.enable` strictly with `resourceType: "Document"` at `requestStage: "Request"`, never pausing subresource images or XHR traffic.

#### Scenario: Image subresource requests bypass Fetch.requestPaused interception cleanly
- **WHEN** a guarded page loads subresource images alongside valid document hops
- **THEN** `Fetch.requestPaused` triggers strictly for `Document` requests and never pauses subresource images or XHRs

### Requirement: Persistent fetchSession populates docRequestMeta on main-frame Network.requestWillBeSent
Persistent `fetchSession` MUST listen to `Network.requestWillBeSent` on `mainFrameId` (`type === "Document"`) storing `{ loaderId, ownerId, phase }` in `docRequestMeta` cleanly.

#### Scenario: Network.requestWillBeSent on fetchSession stores Document request metadata ahead of settlement
- **WHEN** a guarded main-frame navigation emits `Network.requestWillBeSent` with `type: "Document"`
- **THEN** `fetchSession` stores `{ loaderId, ownerId, phase }` in `docRequestMeta` strictly for guarded `Document` requests

### Requirement: Fetch pause handler aborts missing frameId freezing requestPhase
Inside `Fetch.requestPaused`, handler MUST freeze `requestPhase = activePhase` ahead of any await and latch failure before `Fetch.failRequest({ errorReason: "BlockedByClient" })` whenever `params.frameId` is missing.

#### Scenario: Setup Document request missing frameId freezes setup phase and latches invalid_contract
- **WHEN** `Fetch.requestPaused` receives a `Document` request with missing `params.frameId` during setup phase
- **THEN** handler freezes `"setup"` pre-await, latches `invalid_contract`, and issues `BlockedByClient`

### Requirement: Fetch pause handler aborts Document requests ahead of mainFrameId seeding
Whenever `mainFrameId` is unset when `Fetch.requestPaused` fires on `isGuardedDoc`, handler MUST freeze `requestPhase` pre-await and latch failure before `BlockedByClient`.

#### Scenario: Runtime Document request arriving while mainFrameId is unset latches wrong_route
- **WHEN** `Fetch.requestPaused` runs during runtime while `mainFrameId` is absent
- **THEN** `!hasValidIds` freezes `"replay"`, latches `wrong_route`, and aborts via `BlockedByClient`

### Requirement: Fetch pause handler aborts unregistered subframe Document requests pre-transmission
Inside `Fetch.requestPaused`, when both `params.frameId` and `mainFrameId` exist yet `params.frameId !== mainFrameId` is absent from `knownSubframeIds`, handler MUST latch failure before `BlockedByClient`.

#### Scenario: Unregistered subframe Document hop latches wrong_route ahead of BlockedByClient abort
- **WHEN** `Fetch.requestPaused` intercepts a runtime `Document` request for an unregistered child `frameId`
- **THEN** the handler latches `wrong_route` before issuing `Fetch.failRequest({ requestId, errorReason: "BlockedByClient" })`

### Requirement: Fetch pause handler continues validated canonical main-frame hops cleanly
For main-frame `Document` requests satisfying `http:`/`https:`, empty credentials, `canonicalBaseOrigin`, and length `<= 4096`, `Fetch.requestPaused` MUST call `Fetch.continueRequest` cleanly.

#### Scenario: Canonical multi-hop redirect continues valid hop to completion
- **WHEN** canonical replay `/start` returns `302 /hop1` within `canonicalBaseOrigin` and `/hop1` renders matching state
- **THEN** `Fetch.requestPaused` calls `Fetch.continueRequest` on `/hop1` and evaluation reaches `PASS (0)`

### Requirement: Fetch pause handler aborts credentialed main-frame HTTP hops pre-transmission
When main-frame `Fetch.requestPaused` observes non-empty username or password credentials on an HTTP(S) destination, handler MUST latch `blockedHopReason` synchronously before `BlockedByClient`.

#### Scenario: Guarded main-frame credentialed Document hop aborts pre-transmission
- **WHEN** main-frame navigation redirects to `http://user:pass@127.0.0.1:4173/issues`
- **THEN** `Fetch.requestPaused` latches `wrong_route` ahead of `BlockedByClient` emitting zero requests to that destination

### Requirement: Fetch pause handler aborts disallowed non-HTTP schemes pre-transmission
When main-frame `Fetch.requestPaused` observes any scheme outside `http:` or `https:`, handler MUST latch `blockedHopReason` synchronously before calling `BlockedByClient`.

#### Scenario: Main-frame Fetch hop to non-HTTP file scheme aborts pre-transmission
- **WHEN** runtime main-frame request attempts to navigate to `file:///etc/passwd`
- **THEN** `Fetch.requestPaused` latches `wrong_route` synchronously and aborts via `BlockedByClient`

### Requirement: Fetch pause handler latches blockedHopReason ahead of BlockedByClient on off-origin hops
When main-frame `Fetch.requestPaused` observes an HTTP(S) destination outside `canonicalBaseOrigin`, handler MUST latch `blockedHopReason` synchronously before calling `BlockedByClient`.

#### Scenario: Multi-hop 302 redirect continues canonical hop and aborts off-origin hop pre-transmission
- **WHEN** canonical replay `/start` responds `302 /hop1` followed by `302 ${secondOrigin}/steal` against a controlled local second origin
- **THEN** `/hop1` continues cleanly via `Fetch.continueRequest`, the second-origin hop latches `wrong_route` ahead of `BlockedByClient`, and `secondOrigin` records zero requests

### Requirement: Clean caller Fetch teardown drains coreSession, fetchSession, and renderer barriers
On clean caller `Page`s with zero active loaders or pauses, `teardownOwner` MUST flush `Page.getFrameTree`, `fetchSession` `Network.enable`, and renderer queues cleanly.

#### Scenario: Clean caller teardown flushes IPC barriers ahead of idle transition
- **WHEN** a clean `expectShareable` run finishes on a caller-owned `Page`
- **THEN** `teardownOwner` drains `Page.getFrameTree`, `fetchSession` `Network.enable`, and renderer microtasks cleanly

### Requirement: Clean caller Fetch teardown never calls Fetch.disable on live caller Page
On live caller-owned `Page`s, `teardownOwner` MUST keep `Fetch.enable` active across cleanups rather than calling `Fetch.disable` or detaching `fetchSession`.

#### Scenario: Clean caller teardown keeps Fetch.enable active for subsequent runs
- **WHEN** `teardownOwner` transitions a clean caller-owned `Page` to `"idle_passthrough"`
- **THEN** `Fetch.disable` is never called and `fetchSession` interception stays active

### Requirement: Unexpected coreSession or fetchSession loss vetoes the active caller run
If `coreSession` or `fetchSession` closes unexpectedly while its caller-owned `Page` remains live, SameView MUST invalidate guard readiness and veto the active run.

#### Scenario: Unexpected fetchSession closure vetoes active caller run cleanly
- **WHEN** `fetchSession` disconnects unexpectedly during an active caller-owned `Page` run
- **THEN** the active run throws sanitized `SameViewIncompleteError` (`invalid_contract`)

### Requirement: Unexpected coreSession or fetchSession loss blocks subsequent Page reuse
Whenever `coreSession` or `fetchSession` closes unexpectedly on a live caller `Page`, SameView MUST lock `pageTaintedUnrecoverable = true` preventing later calls on that `Page`.

#### Scenario: Subsequent call after unexpected fetchSession closure rejects invalid_contract
- **WHEN** a caller retries `expectShareable` on a `Page` whose `fetchSession` previously closed unexpectedly
- **THEN** pre-arming validation reads `pageTaintedUnrecoverable: true` and rejects immediately as `invalid_contract`

### Requirement: Clean caller Fetch teardown snapshots unresolved Document IDs into idle_passthrough
Ahead of unlocking caller reuse after clean drains, `teardownOwner` MUST snapshot unresolved in-flight `docRequestMeta` IDs into `retiredDocumentNetworkIds` and `retiredLoaderIds` and enter `"idle_passthrough"`.

#### Scenario: Clean caller teardown snapshots bounded retired sets allowing fresh post-teardown navigation
- **WHEN** `teardownOwner` finishes clean pipe drains without accumulating subresource history
- **THEN** bounded `retiredDocumentNetworkIds`/`retiredLoaderIds` snapshot cleanly ahead of switching to `"idle_passthrough"` for fresh navigations

### Requirement: Attributed idle_passthrough awaits bounded correlation when Network precedes or trails Fetch
When `idle_passthrough` pauses a non-retired `Document` request before `Network.requestWillBeSent` delivers its `loaderId`, handler MUST keep the pause held during a bounded correlation window (`idleAttributionTimeoutMs: 250`) rather than mis-quarantining.

#### Scenario: Post-teardown navigation whose Fetch.requestPaused precedes Network.requestWillBeSent continues cleanly
- **WHEN** a fresh post-teardown navigation triggers `Fetch.requestPaused` ahead of its `Network.requestWillBeSent` delivery on `fetchSession`
- **THEN** bounded `idleAttributionWaiters` receives the non-retired `loaderId` within `250ms` and `Fetch.continueRequest` permits navigation cleanly

### Requirement: Attributed idle_passthrough synchronously quarantines pauses naming retiredDocumentNetworkIds
Whenever `idle_passthrough` sees a guarded pause whose `networkId` appears in `retiredDocumentNetworkIds`, handler MUST latch `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable = true` ahead of awaiting `BlockedByClient`.

#### Scenario: Late paused request naming a retiredDocumentNetworkIds ID locks quarantine pre-await
- **WHEN** a retired-run `Fetch.requestPaused` naming an ID in `retiredDocumentNetworkIds` reaches `idle_passthrough`
- **THEN** handler synchronously locks `"quarantined_abort_guarded"`, sets `pageTaintedUnrecoverable: true`, revokes attribution, and calls `BlockedByClient`

### Requirement: Attributed idle_passthrough quarantines missing networkId pauses pre-await
Whenever `idle_passthrough` sees a guarded pause lacking `params.networkId`, handler MUST latch `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable = true` synchronously before awaiting `BlockedByClient`.

#### Scenario: Guarded pause missing networkId during idle_passthrough locks quarantine pre-await
- **WHEN** a guarded `Fetch.requestPaused` missing `networkId` arrives during `idle_passthrough`
- **THEN** handler locks `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable: true` synchronously before calling `BlockedByClient`

### Requirement: Attributed idle_passthrough quarantines retired-loader pauses pre-await
Whenever `idle_passthrough` attributes a pause to a `loaderId` present in `retiredLoaderIds`, handler MUST latch quarantine and `pageTaintedUnrecoverable = true` synchronously before awaiting `BlockedByClient`.

#### Scenario: Late retired loaderId pause during idle_passthrough locks quarantine pre-await
- **WHEN** `idleAttributionWaiters` resolves a `loaderId` present in `retiredLoaderIds`
- **THEN** handler locks `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable: true` synchronously before issuing `BlockedByClient`

### Requirement: Attributed idle_passthrough quarantines expired current-generation attribution waits
Whenever the `250ms` `idleAttributionWaiters` window expires while `entry.idleGeneration` still matches the pause generation, handler MUST lock `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable = true`.

#### Scenario: Timed-out attribution wait on matching idleGeneration locks page quarantine
- **WHEN** an `idleAttributionWaiters` wait expires before `250ms` while `entry.idleGeneration` matches the pause's generation
- **THEN** handler locks `"quarantined_abort_guarded"` and `pageTaintedUnrecoverable: true` synchronously

### Requirement: Stale idle_passthrough generation expiry never taints a newer admitted run
Whenever `entry.idleGeneration` has already advanced past a pause's generation (e.g. new owner admission), timer expiry MUST remove the waiter cleanly without tainting the new run.

#### Scenario: Stale-generation waiter expiry leaves newer admitted run unpoisoned
- **WHEN** an older `idleAttributionWaiters` timer expires after a new owner admitted and incremented `idleGeneration`
- **THEN** stale expiry exits cleanly leaving `activeFetchMode: "active"` and `pageTaintedUnrecoverable: false` intact

### Requirement: Faulted caller Fetch teardown locks quarantine on teardownSawLatePause
When live caller `teardownOwner` observes `teardownSawLatePause`, it MUST skip `Fetch.disable`, lock `"quarantined_abort_guarded"`, and set `pageTaintedUnrecoverable: true`.

#### Scenario: Late guarded pause during drain_abort_guarded locks caller page quarantine
- **WHEN** a late guarded `Document` pause triggers `teardownSawLatePause: true` during `drain_abort_guarded`
- **THEN** `teardownOwner` skips `Fetch.disable`, locks `"quarantined_abort_guarded"`, and sets `pageTaintedUnrecoverable: true`

### Requirement: Faulted caller Fetch teardown locks quarantine on unfinished loaders or unresolved startup
When live caller `teardownOwner` observes unfinished `pendingMainFrameLoaders` or unresolved `pendingStartupNavSeq`, it MUST lock `"quarantined_abort_guarded"` and set `pageTaintedUnrecoverable: true`.

#### Scenario: Unfinished pendingMainFrameLoaders during drain_abort_guarded locks page quarantine
- **WHEN** a pending cross-document loader remains unfinished in `pendingMainFrameLoaders` during `drain_abort_guarded`
- **THEN** `teardownOwner` skips `Fetch.disable`, locks `"quarantined_abort_guarded"`, and sets `pageTaintedUnrecoverable: true`

### Requirement: SameView-owned target teardown confirms destruction before Fetch release
When tearing down a SameView-owned `Page` or `BrowserContext`, `teardownOwner` MUST close and confirm target destruction before releasing `fetchSession`.

#### Scenario: Owned replay target closes cleanly prior to Fetch teardown
- **WHEN** an isolated SameView-owned replay context finishes after aborting a disallowed main-frame `Document` hop
- **THEN** `teardownOwner` closes and verifies destruction of the owned `BrowserContext` before releasing `fetchSession`

### Requirement: Canceled subframe Document interception never fails valid main-frame transitions
A canceled non-guarded subframe `Document` `continueRequest` rejection MUST NOT latch `fetchErrorReason` or abort a valid main-frame run.

#### Scenario: Canceled subframe Document continueRequest leaves main-frame PASS unaffected
- **WHEN** a subframe `Document` is aborted by page replacement before `Fetch.continueRequest` resolves while the main frame settles validly
- **THEN** the non-guarded subframe `catch` skips latching `fetchErrorReason` and main-frame evaluation completes `PASS (0)`

### Requirement: Unreachable transport failures committing chrome-error classify navigation_failed
When a bounded main-frame navigation fails at transport level committing `chrome-error://`, deferred boundary classification MUST preserve `INCOMPLETE` (`navigation_failed`).

#### Scenario: Unreachable fixture port committing chrome-error preserves navigation_failed
- **WHEN** navigation fails against an unreachable port and `Page.frameNavigated` commits `chrome-error://chromewebdata/` before `page.goto` rejects
- **THEN** deferred classification emits `INCOMPLETE` (`navigation_failed`) instead of `wrong_route`

### Requirement: Latched blockedHopReason outranks chrome-error commits cleanly
If `Fetch.requestPaused` already latched `blockedHopReason`, a subsequent `chrome-error://` main-frame commit MUST preserve `invalid_contract` (setup) or `wrong_route` (runtime).

#### Scenario: Blocked off-origin hop followed by chrome-error commit preserves wrong_route
- **WHEN** runtime navigation blocks an off-origin hop (`blockedHopReason: "wrong_route"`) and Chromium commits `chrome-error://chromewebdata/`
- **THEN** boundary precedence preserves `INCOMPLETE` (`wrong_route`) rather than `navigation_failed`

### Requirement: Latched setup blockedHopReason outranks subsequent setup throws as invalid_contract
If setup `Fetch.requestPaused` already latched `blockedHopReason: "invalid_contract"`, subsequent action or transport throws during setup MUST preserve `invalid_contract`.

#### Scenario: Setup off-origin hop followed by action abort preserves invalid_contract
- **WHEN** a setup click triggers an off-origin `Document` hop aborted as `blockedHopReason: "invalid_contract"` before Playwright's wait throws
- **THEN** boundary precedence preserves `INCOMPLETE` (`invalid_contract`) ahead of `action_failed` or `navigation_failed`

### Requirement: Setup transport Network.loadingFailed latches navigation_failed despite settled click barrier
When an active setup main-frame `Document` request emits non-canceled `Network.loadingFailed` without prior `blockedHopReason` or supersession, `fetchSession` MUST latch `fetchErrorReason: "navigation_failed"`.

#### Scenario: Setup click hitting HTTP connection failure after click settle emits navigation_failed
- **WHEN** a setup link click completes before target load fails non-canceled via `Network.loadingFailed` on active owner `mainFrameId`
- **THEN** `fetchErrorReason` latches `navigation_failed` ahead of orphan `chrome-error://` classification

### Requirement: Runtime transport Network.loadingFailed latches navigation_failed cleanly
When an active runtime/replay main-frame `Document` request emits non-canceled, non-superseded `Network.loadingFailed`, `fetchSession` MUST latch `fetchErrorReason: "navigation_failed"`.

#### Scenario: Runtime replay hitting non-canceled Document Network.loadingFailed emits navigation_failed
- **WHEN** an active replay navigation receives non-canceled `Network.loadingFailed` on the active owner's `mainFrameId`
- **THEN** `fetchSession` consumes `docRequestMeta` and latches `navigation_failed` cleanly

### Requirement: Superseded Network.loadingFailed cancellations retire old loaders without poisoning replacements
When an older main-frame navigation cancels (`canceled: true`) after supersession by a newer loader or committed replacement, `Network.loadingFailed` MUST retire strictly the failed `loaderId` without setting `fetchErrorReason`.

#### Scenario: Cancelled superseded navigation allows replacement load to succeed PASS
- **WHEN** navigation #1 is superseded by navigation #2 and emits `Network.loadingFailed` (`canceled: true`) while navigation #2 settles
- **THEN** `docRequestMeta` retires only loader #1 without setting `fetchErrorReason`, allowing navigation #2 to complete `PASS (0)`

### Requirement: Promotion gate vetoes settled DOM whenever blockedHopReason is set
Even when active DOM remains settled, Node snapshot promotion MUST enforce `blockedHopReason === null` prior to freezing `acceptedSnapshot`.

#### Scenario: Blocked Fetch hop on still-settled DOM aborts wrong_route at promotion gate
- **WHEN** a secondary navigation attempt latches `Fetch.requestPaused` (`blockedHopReason: "wrong_route"`) while prior DOM stays settled
- **THEN** promotion gate detects `blockedHopReason !== null` and throws `SameViewIncompleteError` (`wrong_route`) without freezing `acceptedSnapshot`

### Requirement: Promotion gate vetoes settled DOM whenever pendingSetupActionError is set
Even when active DOM stays settled, Node snapshot promotion MUST verify `pendingSetupActionError === null` ahead of freezing `acceptedSnapshot`.

#### Scenario: Latched setup handle error vetoes settled DOM promotion as action_failed
- **WHEN** a deferred setup action error (`pendingSetupActionError: "action_failed"`) exists when DOM readiness evaluates
- **THEN** promotion gate checks `pendingSetupActionError === null` first and throws `SameViewIncompleteError` (`action_failed`)

### Requirement: Promotion gate vetoes settled DOM whenever loginLatchTriggered is true
Node snapshot promotion MUST enforce boolean `loginLatchTriggered === false` ahead of freezing `acceptedSnapshot`.

#### Scenario: Latched login redirect vetoes promotion ahead of freezing acceptedSnapshot
- **WHEN** `loginLatchTriggered` transitions to `true` before snapshot promotion settles
- **THEN** promotion gate refuses acceptance and throws `SameViewIncompleteError` (`access_required`)

### Requirement: Promotion gate drains pendingFetchDecisions ahead of freezing acceptedSnapshot
Before freezing `acceptedSnapshot`, Node MUST await `flushPendingFetchDecisionsWithinBudget(deadlineMs)` so zero in-flight `Document` decisions stay unresolved.

#### Scenario: Unfinished Fetch decision blocks promotion until resolved within budget
- **WHEN** an in-flight guarded `Document` request decision is still unresolved when browser snapshot predicates turn green
- **THEN** `flushPendingFetchDecisionsWithinBudget` drains `pendingFetchDecisions` completely before allowing or rejecting promotion

### Requirement: Promotion gate maps late guarded Document continueRequest rejection to navigation_failed
When draining `pendingFetchDecisions` at snapshot promotion catches a late rejection from a guarded `Document` `Fetch.continueRequest`, Node MUST classify `navigation_failed`.

#### Scenario: In-flight Fetch.continueRequest rejection caught at promotion gate emits navigation_failed
- **WHEN** an in-flight guarded `Document` `Fetch.continueRequest` rejects during snapshot promotion on an already-committed page
- **THEN** draining `pendingFetchDecisions` catches the rejection, latches `navigation_failed`, and throws `SameViewIncompleteError` (`navigation_failed`)

### Requirement: Promotion gate flushes coreSession Page.getFrameTree asserting loaderId parity
At snapshot promotion, Node MUST flush `coreSession.send("Page.getFrameTree")` (`{ frameTree }`) within budget and veto mismatches against `expectedLoaderId`.

#### Scenario: Committed Blink loader mismatch at Page.getFrameTree vetoes outgoing snapshot
- **WHEN** `Page.getFrameTree` at promotion returns a newer committed `loaderId` differing from `expectedLoaderId` ahead of queued `FrameNavigated`
- **THEN** `frameTree.frame.loaderId !== expectedLoaderId` vetoes the stale bracket cleanly

### Requirement: Promotion gate flushes fetchSession Network.enable barrier ahead of freezing
At snapshot promotion, Node MUST flush bounded `fetchSession.send("Network.enable")` and re-drain `pendingFetchDecisions` ahead of freezing `acceptedSnapshot`.

#### Scenario: Queued fetchSession off-origin hop surfaces via Network.enable flush at promotion
- **WHEN** an off-origin navigation queued a `fetchSession` event just before DOM acceptance completed
- **THEN** `fetchSession.send("Network.enable")` delivers the queued IPC event ahead of promotion vetoing the snapshot as `wrong_route`

### Requirement: Same-document Page.frameStartedNavigating populates pendingSameDocNavIds separately
`Page.frameStartedNavigating` reporting `sameDocument` or `historySameDocument` MUST record inside `entry.pendingSameDocNavIds` rather than cross-document `pendingMainFrameLoaders`.

#### Scenario: Hash history push clears cleanly without stranding pendingMainFrameLoaders
- **WHEN** a click triggers `Page.frameStartedNavigating` (`navigationType: "sameDocument"`) before `navigatedWithinDocument` finishes
- **THEN** `pendingMainFrameLoaders` remains empty and snapshot promotion proceeds cleanly once hash settles

### Requirement: Document Network.requestWillBeSent promotes sameDocument navigation when cross-document
If `Network.requestWillBeSent` (`type === "Document"`) arrives for a `loaderId` tracked in `pendingSameDocNavIds`, core tracking MUST promote it to `pendingMainFrameLoaders` cleanly.

#### Scenario: Reclassified sameDocument start issuing Document request vetoes promotion cleanly
- **WHEN** a `sameDocument` navigation start emits `Network.requestWillBeSent` (`type: "Document"`) across promotion
- **THEN** `loaderId` promotes into `pendingMainFrameLoaders` vetoing stale outgoing snapshots ahead of commit

### Requirement: Correlated terminal evidence clears only positively correlated entries
`Page.frameStoppedLoading(mainFrameId)` MUST delete from `pendingSameDocNavIds` and `pendingMainFrameLoaders` strictly when positive terminal correlation matches that specific entry, leaving all unmatched entries pending.

#### Scenario: Uncorrelated frameStoppedLoading keeps unmatched loaders and replacement pending
- **WHEN** `frameStoppedLoading(mainFrameId)` fires without positive terminal correlation while a replacement loader exists
- **THEN** every unmatched entry in `pendingMainFrameLoaders` and `pendingSameDocNavIds` remains pending cleanly

### Requirement: Stale delayed stop leaves newer same-document navigation pending
When an older navigation's delayed `frameStoppedLoading(mainFrameId)` arrives after a newer `sameDocument` entry starts, `pendingSameDocNavIds` MUST retain the newer entry pending.

#### Scenario: Delayed frameStoppedLoading from prior navigation leaves newer pendingSameDocNavIds intact
- **WHEN** an older navigation's delayed `frameStoppedLoading` fires right after a newer `sameDocument` navigation inserts into `pendingSameDocNavIds`
- **THEN** correlation rejects the stale stop so the newer `pendingSameDocNavIds` entry stays pending cleanly

### Requirement: Baseline gate vetoes unresolved pendingSameDocNavIds cleanly
During `captureCommitToken`, Node MUST confirm `pendingSameDocNavIds.size === 0` ahead of storing a `BaselineLease`.

#### Scenario: Unresolved pendingSameDocNavIds vetoes captureCommitToken baseline acceptance
- **WHEN** `pendingSameDocNavIds` still holds an unresolved navigation start during `captureCommitToken`
- **THEN** baseline validation withholds `BaselineLease` until correlation completes

### Requirement: Snapshot promotion gate vetoes unresolved pendingSameDocNavIds cleanly
During `expectShareable` snapshot promotion, Node MUST confirm `pendingSameDocNavIds.size === 0` before freezing `acceptedSnapshot`.

#### Scenario: Unresolved pendingSameDocNavIds vetoes premature promotion cleanly
- **WHEN** `pendingSameDocNavIds` still holds an unresolved navigation start awaiting `Document` Network correlation at promotion
- **THEN** the promotion gate keeps the veto active until correlation resolves

### Requirement: Teardown gate refuses idle_passthrough when pendingSameDocNavIds stays non-empty
During caller `Page` `teardownOwner`, unresolved entries remaining in `pendingSameDocNavIds` after pipe drains MUST lock `"quarantined_abort_guarded"` cleanly.

#### Scenario: Unresolved pendingSameDocNavIds at teardown locks page quarantine
- **WHEN** `pendingSameDocNavIds` remains non-empty after IPC flushes in `teardownOwner`
- **THEN** `teardownOwner` locks `"quarantined_abort_guarded"` rather than admitting `"idle_passthrough"`

### Requirement: frameStoppedLoading preserves pendingStartupNavSeq veto cleanly
`Page.frameStoppedLoading(mainFrameId)` MUST never clear `pendingStartupNavSeq` directly; clearing stays restricted to correlated transitions or `tryClearCanceledStartupNav`.

#### Scenario: frameStoppedLoading keeps pendingStartupNavSeq active until confirmed clear
- **WHEN** `Page.frameStoppedLoading(mainFrameId)` fires while `pendingStartupNavSeq` is non-null
- **THEN** `pendingStartupNavSeq` remains set until superseded or cleared via `tryClearCanceledStartupNav`

### Requirement: Promotion gate vetoes snapshot when pendingMainFrameLoaders is non-empty
At snapshot promotion, Node MUST confirm `pendingMainFrameLoaders.size === 0` after IPC flushes before freezing `acceptedSnapshot`.

#### Scenario: In-flight replacement navigation vetoes outgoing snapshot ahead of Page.getFrameTree commit
- **WHEN** a replacement main-frame navigation starts (`Page.frameStartedNavigating`) while `Page.getFrameTree` still reports the outgoing loader
- **THEN** `pendingMainFrameLoaders.size > 0` vetoes promotion rejecting the stale outgoing DOM snapshot

### Requirement: Network.loadingFailed retires only matching failed loaderId cleanly
On superseded navigation failures, `Network.loadingFailed` MUST resolve the mapped `loaderId` from `docRequestMeta` and delete strictly that `loaderId` while preserving newer entries in `pendingMainFrameLoaders`.

#### Scenario: Failed old request never clears newer replacement navigation in pendingMainFrameLoaders
- **WHEN** superseded navigation #1 emits `Network.loadingFailed` (`requestId`) while replacement navigation #2 remains active
- **THEN** `docRequestMeta` retires only loader #1 keeping replacement loader #2 intact inside `pendingMainFrameLoaders`

### Requirement: Promotion gate vetoes requested currentTab startup navigations unless cleared monotonically
`pendingStartupNavSeq` MUST set strictly on `frameRequestedNavigation` with `disposition: "currentTab"` on `mainFrameId`, clearing only on monotonic cross-doc start/commit (`seq > pendingStartupNavSeq`) or the unified idle confirmation flush.

#### Scenario: Requested main-frame navigation lacking loaderId yet vetoes outgoing snapshot freeze
- **WHEN** `Page.frameRequestedNavigation` (`disposition: "currentTab"`) fires on `mainFrameId` while an older loader commits or stops
- **THEN** `pendingStartupNavSeq` remains intact (ignoring `frameStoppedLoading` and `navigatedWithinDocument`) vetoing promotion cleanly

### Requirement: Page.frameClearedScheduledNavigation records candidate clear without resetting pendingStartupNavSeq
When `Page.frameClearedScheduledNavigation` fires on `mainFrameId`, `coreSession` MUST set `startupNavClearCandidate = { reqSeq, clearSeq }` rather than blindly clearing `pendingStartupNavSeq` so Chromium reloads cannot bypass startup tracking.

#### Scenario: Ordinary reload frameClearedScheduledNavigation never bypasses active reload tracking
- **WHEN** an ordinary reload triggers `Page.frameRequestedNavigation` and Blink emits `Page.frameClearedScheduledNavigation` around `StartNavigation()`
- **THEN** `coreSession` keeps `pendingStartupNavSeq` active until monotonic `startSeq` / commit supersession or confirmed idle confirmation verifies zero started loaders

### Requirement: Network-first cross-document delivery maintains promotion veto cleanly
When `Network.requestWillBeSent` (`Document`) arrives ahead of `Page.frameStartedNavigating`, `pendingMainFrameLoaders` MUST hold the unresolved veto cleanly until terminal commit or failure.

#### Scenario: Network Document request arriving before Page.frameStartedNavigating maintains veto
- **WHEN** `Network.requestWillBeSent` (`type: "Document"`) arrives ahead of `Page.frameStartedNavigating` for the next loader
- **THEN** `pendingMainFrameLoaders` holds the unresolved veto immediately without premature snapshot promotion

### Requirement: Page-first sameDocument promotion emits veto on Document request
When `Page.frameStartedNavigating` (`sameDocument`) precedes `Network.requestWillBeSent` (`type: "Document"`), promoting that `loaderId` MUST activate the cross-document veto cleanly.

#### Scenario: Page-first sameDocument navigation emitting Document request activates promotion veto
- **WHEN** `Page.frameStartedNavigating` (`sameDocument`) arrives before its `Network.requestWillBeSent` (`Document`)
- **THEN** promotion transfers the `loaderId` to `pendingMainFrameLoaders` maintaining the veto cleanly

### Requirement: Non-superseded uncommitted Document cancellation classifies terminal failure cleanly
When `Network.loadingFailed` (`canceled: true`) occurs on the active non-superseded document without a newer replacement loader, SameView MUST latch `navigation_failed` (`wrong_route` on uncommitted navigation) cleanly.

#### Scenario: Uncommitted current Document cancellation with zero replacement fails cleanly
- **WHEN** an active `Document` load cancels without any superseding replacement loader in `pendingMainFrameLoaders`
- **THEN** `loadingFailed` latches terminal failure rather than leaving a prior settled DOM eligible for promotion

### Requirement: tryClearCanceledStartupNav clears canceled startup navigation identically across lifecycle sites
When `startupNavClearCandidate?.reqSeq === pendingStartupNavSeq`, `!overlappingStartupNavRequested`, and `pendingMainFrameLoaders.size === 0`, `tryClearCanceledStartupNav` MUST flush barriers and clear `pendingStartupNavSeq = null` only when `navEventSeq` and `loaderId` stay unchanged.

#### Scenario: Canceled scheduled navigation resets pendingStartupNavSeq in teardown keeping page clean
- **WHEN** a canceled scheduled navigation leaves `startupNavClearCandidate` matching `pendingStartupNavSeq` with unchanged `Page.getFrameTree` `loaderId` during teardown
- **THEN** `tryClearCanceledStartupNav` clears `pendingStartupNavSeq` cleanly permitting `"idle_passthrough"` reuse

### Requirement: Overlapping frameRequestedNavigation invalidates older clear candidates
When an older `frameClearedScheduledNavigation` arrives alongside a newer `pendingStartupNavSeq`, `overlappingStartupNavRequested` MUST block clearing until a correlated terminal transition resolves.

#### Scenario: Older frameClearedScheduledNavigation never clears newer pendingStartupNavSeq
- **WHEN** a second `Page.frameRequestedNavigation` (`currentTab`) overlaps an earlier request whose `frameClearedScheduledNavigation` arrives late
- **THEN** `overlappingStartupNavRequested` preserves `pendingStartupNavSeq` vetoing premature promotion

### Requirement: Committed runtime HTTP URL exceeding 4096 characters emits wrong_route cleanly
When a settled main-frame HTTP(S) document URL including fragment (`url + urlFragment`) exceeds `4096` characters, `wrong_route` MUST classify ahead of `loginPathnamePattern` checks and waits.

#### Scenario: Committed runtime URL exceeding 4096 characters emits wrong_route immediately
- **WHEN** a runtime HTTP document commits with `url + urlFragment` exceeding `4096` characters on `/login?...`
- **THEN** length checks emit `INCOMPLETE` (`wrong_route`) ahead of `loginLatchTriggered`, readiness waits, and secondary errors

### Requirement: Committed runtime HTTP URL outside canonicalBaseOrigin emits wrong_route cleanly
When a settled main-frame HTTP(S) document commits on an origin differing from `canonicalBaseOrigin`, `wrong_route` MUST classify ahead of login patterns and readiness waits.

#### Scenario: Committed runtime off-origin HTTP URL emits wrong_route ahead of waits
- **WHEN** a runtime HTTP document commits on `https://evil.test/login` outside `canonicalBaseOrigin`
- **THEN** canonical origin validation emits `INCOMPLETE` (`wrong_route`) ahead of `loginLatchTriggered` and locator checks

### Requirement: Unblocked committed non-HTTP runtime documents classify wrong_route
When runtime, replay, reload, or standalone navigation commits cleanly to `about:`, `data:`, `blob:`, or `file:` without prior blocked hop or transport failure, boundary validation MUST emit `INCOMPLETE` (`wrong_route`).

#### Scenario: Clean runtime commit to data document classifies wrong_route
- **WHEN** runtime main-frame navigation commits cleanly to `data:text/html,ok` without prior blocked hop or transport throw
- **THEN** boundary classification emits `INCOMPLETE` (`wrong_route`)

### Requirement: Unblocked committed non-HTTP setup documents classify invalid_contract
When setup navigation commits cleanly to `about:`, `data:`, `blob:`, or `file:` without a prior transport or `action_failed` error, setup validation MUST emit `INCOMPLETE` (`invalid_contract`).

#### Scenario: Setup navigation committing data document classifies invalid_contract
- **WHEN** setup navigation commits to `data:text/html,ok` without prior transport failure
- **THEN** setup validation emits `INCOMPLETE` (`invalid_contract`) matching setup boundary policy

### Requirement: Resolved setup URLs exceeding 4096 characters reject invalid_contract pre-navigation
Any raw or resolved `setup.relativeUrl` or `approvedSetupUrl` exceeding `4096` characters MUST fail pre-navigation URL validation as `invalid_contract` with zero HTTP requests sent.

#### Scenario: Setup relativeUrl exceeding 4096 characters aborts pre-navigation
- **WHEN** a contract supplies `setup.relativeUrl` exceeding `4096` characters
- **THEN** pre-navigation URL validation emits `INCOMPLETE` (`invalid_contract`) with zero setup HTTP requests

### Requirement: Paused guarded setup Document requests exceeding 4096 characters abort pre-transmission
Any guarded paused setup `Document` request exceeding `4096` characters (`url + urlFragment`) MUST latch `invalid_contract` and call `Fetch.failRequest` before host transmission.

#### Scenario: Setup redirect exceeding 4096 characters aborts at Fetch pre-transmission
- **WHEN** a setup redirect target exceeds `4096` characters on a guarded `Document` pause
- **THEN** `Fetch.requestPaused` latches `invalid_contract` ahead of `BlockedByClient` with zero host requests sent

### Requirement: Main-frame runtime Fetch hops exceeding 4096 characters block before login latches
Any guarded `mainFrameId` runtime `Fetch.requestPaused` `Document` hop exceeding `4096` characters (`url + urlFragment`) MUST latch `wrong_route` and abort pre-transmission ahead of `loginPathnamePattern` checks.

#### Scenario: Intercepted main-frame /login hop exceeding 4096 characters fails wrong_route pre-transmission
- **WHEN** runtime main-frame navigation requests `/login?...` longer than `4096` characters
- **THEN** `Fetch.requestPaused` latches `wrong_route` ahead of login matching with `loginLatchTriggered === false`

### Requirement: Unregistered or missing-frame paused runtime requests exceeding 4096 abort before login latches
Any paused runtime `Document` hop on an unregistered or missing frame exceeding `4096` characters MUST fail pre-transmission as `wrong_route` with `loginLatchTriggered === false`.

#### Scenario: Unregistered-frame paused runtime request exceeding 4096 characters fails wrong_route
- **WHEN** an unregistered frame requests a `/login?...` `Document` hop exceeding `4096` characters
- **THEN** guarded validation aborts pre-transmission latching `wrong_route` (`loginLatchTriggered === false`)

### Requirement: Over-limit registered subframe Document hops continue cleanly without failing main frame
When `Fetch.requestPaused` pauses a registered subframe `Document` request (`params.frameId !== mainFrameId && knownSubframeIds.has(params.frameId)`) exceeding `4096` characters, it MUST continue cleanly via `Fetch.continueRequest`.

#### Scenario: Over-limit registered iframe Document request continues cleanly to PASS
- **WHEN** a canonical view embeds a registered `iframe` (`knownSubframeIds`) whose `Document` request URL exceeds `4096` characters while main-frame controls and rows settle cleanly
- **THEN** `Fetch.requestPaused` verifies `knownSubframeIds.has(params.frameId)`, issues `Fetch.continueRequest`, and evaluation completes `PASS (0)`

### Requirement: RE2JS loginPathnamePattern matches canonical login pathnames cleanly
Within `baseOrigin`, `loginPathnamePattern` MUST execute `RE2JS.compile(pattern).matcher(pathname).find()` strictly on `url.pathname`, matching canonical login paths as `access_required`.

#### Scenario: Canonical /auth/callback pathname triggers DEFAULT_LOGIN_PATHNAME_PATTERN cleanly
- **WHEN** navigation resolves to canonical `/auth/callback` within `baseOrigin`
- **THEN** `loginPathnamePattern.matcher("/auth/callback").find()` matches true triggering `INCOMPLETE` (`access_required`)

### Requirement: RE2JS loginPathnamePattern ignores benign non-login pathnames sharing substrings
Because `loginPathnamePattern` inspects strictly pathname segments matching login tokens, benign routes such as `/authors` MUST pass cleanly.

#### Scenario: Canonical /authors route passes without triggering DEFAULT_LOGIN_PATHNAME_PATTERN
- **WHEN** a shared view settles cleanly on canonical `/authors` with matching controls and rows
- **THEN** `loginPathnamePattern.matcher("/authors").find()` returns `false` and verdict is `PASS (0)`

### Requirement: RE2JS routePattern performs full-string match on canonical pathname plus search
Within `baseOrigin`, `routePattern` MUST execute `RE2JS.compile(routePattern).matches(pathname + search)` cleanly allowing benign query values like `?return=/login`.

#### Scenario: Canonical /issues with return=/login query passes routePattern check
- **WHEN** a shared view settles cleanly on canonical `/issues?return=/login` matching `routePattern`
- **THEN** `loginPathnamePattern` evaluates pathname `/issues` (`false`), `routePattern.matches(...)` succeeds, and verdict is `PASS (0)`

### Requirement: Off-origin hosts fail canonical origin validation before login pattern checks
Any HTTP(S) URL outside canonical `baseOrigin` (even containing `/auth/`) MUST fail immediately as `wrong_route` rather than `access_required`.

#### Scenario: Off-origin https://auth/issues host returns wrong_route
- **WHEN** navigation resolves to `https://auth/issues` when `baseOrigin` is `http://127.0.0.1:4173`
- **THEN** canonical origin check aborts ahead of login matching, returning `INCOMPLETE` (`wrong_route`)

### Requirement: RE2JS hashRoutePattern strips one leading # for full-string fragment route match
When `hashRoutePattern` is declared, URL validation MUST strip strictly one leading `#` from `url.hash` and execute `RE2JS.compile(hashRoutePattern).matches(hashBody)`.

#### Scenario: Stripping leading # passes hashRoutePattern full match on fragment payload
- **WHEN** settled URL includes `#lab?status=pending` under `hashRoutePattern: "^lab\\?status=pending$"`
- **THEN** stripping the leading `#` produces `"lab?status=pending"`, passing `matches`

### Requirement: RE2JS hashLoginPattern strips one leading # for substring fragment login latch
When `hashLoginPattern` is declared on a non-empty fragment, URL validation MUST strip one leading `#` and execute `RE2JS.compile(hashLoginPattern).matcher(hashBody).find()` latching `access_required`.

#### Scenario: Stripping leading # matches hashLoginPattern triggering access_required
- **WHEN** client routing lands on canonical `/issues#/auth/login` matching `hashLoginPattern`
- **THEN** stripping leading `#` produces `"/auth/login"`, matching `find()` and emitting `INCOMPLETE` (`access_required`)

### Requirement: Continuous main-frame listener latches hydration login redirects as access_required
Whenever an eligible bounded canonical main-frame navigation matches `loginPathnamePattern`, the runner MUST latch `loginLatchTriggered` and emit `access_required` ahead of `readiness_timeout`.

#### Scenario: Client hydration redirect to markerless /login triggers access_required
- **WHEN** initial render redirects during hydration to markerless `/login`
- **THEN** the latched navigation emits `INCOMPLETE` (`access_required`) before timeout

### Requirement: Atomic final-turn acceptance freezes settledUrl verbatim against post-acceptance navigation
Once browser predicates, Node generation/docId/URL checks, and `performance.now() < deadlineMs` pass, SameView MUST freeze `acceptedSnapshot.settledUrl` verbatim so subsequent sender navigation does not affect replay.

#### Scenario: Post-acceptance navigation race replays frozen settledUrl verbatim
- **WHEN** `withTestingHooks({ onBeforeRecipientReplay })` navigates `senderPage` off-route immediately after `acceptedSnapshot` locks on `demo-fixed`
- **THEN** anonymous replay loads frozen `acceptedSnapshot.settledUrl` matching `?assignee=priya` and `[#104, #108]` (`PASS (0)`)

### Requirement: CDP Page.frameNavigated reconstructs fragment URLs verbatim across replay and reports
Main-frame tracking MUST reconstruct `event.frame.url + (event.frame.urlFragment ?? "")` so Node acceptance verification and anonymous replay preserve approved `#fragments` verbatim.

#### Scenario: Settled URL fragment ?assignee=priya#lab?status=pending survives replay intact
- **WHEN** settled sender URL contains `?assignee=priya#lab?status=pending` under approved `allowFragments`
- **THEN** reconstructed CDP URL matches `window.location.href` and anonymous replay retains `#lab?status=pending` (`PASS (0)`)

### Requirement: Promotion gate discards stale snapshot when mainFrameDocGeneration or loaderId advances
If a delivered `Page.frameNavigated` or `Page.getFrameTree` round-trip advances `mainFrameDocGeneration` or `loaderId` ahead of Node promotion, Node MUST discard the stale candidate bracket cleanly.

#### Scenario: Replacement Page.frameNavigated loaderId advances invalidating outgoing Mode A read
- **WHEN** a replacement document commits (`mainFrameDocGeneration` and `loaderId` advance) as Mode A `Runtime.evaluate` settles
- **THEN** `loaderId` mismatch at Node veto discards the outgoing snapshot cleanly

### Requirement: Promotion gate discards stale snapshot when liveMainFrameUrl shifts off snapshot href
If `liveMainFrameUrl` or `frameTree.frame.url + urlFragment` shifts away from `post.href` (even within a same-document route update), Node MUST discard the stale candidate bracket cleanly.

#### Scenario: Hash route shift ahead of Node promotion vetoes stale snapshot href mismatch
- **WHEN** same-document navigation shifts `liveMainFrameUrl` away from `post.href` immediately before promotion checks complete
- **THEN** URL parity check discards the stale snapshot cleanly without freezing `acceptedSnapshot`

### Requirement: Benign routePattern query variation passes when controls and ordered rows match
Comparator MUST emit `PASS (0)` when both views pass origin/`routePattern`/`hashRoutePattern`/`datasetRevision` checks and share identical control values and ordered visible row IDs even with benign query omission.

#### Scenario: Omitted benign page=1 query parameter passes with matching controls and rows
- **WHEN** sender settles on `?assignee=priya&page=1` and recipient settles on `?assignee=priya` with identical `"priya"` and `[#104, #108]`
- **THEN** comparator emits `PASS (0)` cleanly

### Requirement: Repeated query parameter drop on multi control emits control MISMATCH
Comparator MUST emit `MISMATCH (1)` with exact control diff when a `multi` control loses one repeated query value in the recipient despite identical rendered row IDs.

#### Scenario: Repeated tags query dropping billing emits multi control MISMATCH
- **WHEN** `?tag=urgent&tag=billing` drops recipient `tags` control from `["urgent", "billing"]` to `["urgent"]` while both views render `[#104, #108]`
- **THEN** comparator emits `MISMATCH (1)` reporting the `tags` multi-control diff

### Requirement: Single control value regression on matching rows emits control MISMATCH
Comparator MUST emit `MISMATCH (1)` with exact single-control diff when a single control value diverges between sender and recipient despite identical rendered row IDs.

#### Scenario: Single assignee select regression with unchanged row IDs emits control MISMATCH
- **WHEN** sender `assignee` selects `"priya"` while recipient resets `"anyone"` with matching `[#104, #108]` rows
- **THEN** comparator emits `MISMATCH (1)` reporting the single `assignee` control diff

### Requirement: Disjoint ID substitution preserving surviving order emits orderMismatch false
Comparator MUST set `orderMismatch: false` when every shared surviving common ID between `senderIds` and `recipientIds` preserves its relative sequence (`LCS(sharedSender, sharedRecipient) === sharedSender.length`).

#### Scenario: Swap of #108 for #119 preserving #104 emits orderMismatch false
- **WHEN** sender renders `[#104, #108]` and recipient renders `[#104, #119]` with matching `"priya"` control
- **THEN** comparator reports `MISMATCH (1)` with `missingIds: ["#108"]`, `extraIds: ["#119"]`, and `orderMismatch: false`
