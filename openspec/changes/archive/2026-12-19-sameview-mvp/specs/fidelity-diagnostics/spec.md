# Spec Delta: Fidelity Diagnostics

## Purpose

Defines post-redaction discriminated `1.0` JSON (`PassReportV1`, `MismatchReportV1`, `IncompleteReportV1`, discriminated `ReloadDiagnostic`), captured URL provenance, operational `INCOMPLETE` codes, `Network.loadingFailed`-correlated atomic reload diagnostics, complete CLI Outcome Table (incl. `--out`, format exclusion, stdout contract), and sanitized zero-leak errors.

## ADDED Requirements

### Requirement: PassReportV1 omits reloadDiagnostic cleanly
`PassReportV1` MUST omit `reloadDiagnostic` completely (`Object.hasOwn(report, "reloadDiagnostic") === false`).

#### Scenario: Passing demo-fixed report omits reloadDiagnostic property
- **WHEN** `expectShareable` returns `PassReportV1` on `demo-fixed`
- **THEN** `Object.hasOwn(report, "reloadDiagnostic")` evaluates to `false`

### Requirement: IncompleteReportV1 omits reloadDiagnostic cleanly
`IncompleteReportV1` MUST omit `reloadDiagnostic` completely (`Object.hasOwn(report, "reloadDiagnostic") === false`).

#### Scenario: Wrong-route IncompleteReportV1 omits reloadDiagnostic property
- **WHEN** a run terminates with `INCOMPLETE` (`wrong_route`)
- **THEN** the emitted `IncompleteReportV1` has `Object.hasOwn(report, "reloadDiagnostic") === false`

### Requirement: MismatchReportV1 reloadVerdict MISMATCH enforces storageIllusionSuspected false
Inside `MismatchReportV1.reloadDiagnostic`, `reloadVerdict: "MISMATCH"` MUST force `storageIllusionSuspected: false` under strict union typing.

#### Scenario: Failed MISMATCH reload enforces storageIllusionSuspected false
- **WHEN** `diagnoseStorageIllusion` completes replacement evaluation with `reloadVerdict: "MISMATCH"`
- **THEN** `reloadDiagnostic.storageIllusionSuspected` equals `false` strictly

### Requirement: MismatchReportV1 reloadVerdict INCOMPLETE enforces storageIllusionSuspected false
Inside `MismatchReportV1.reloadDiagnostic`, `reloadVerdict: "INCOMPLETE"` MUST force `storageIllusionSuspected: false` cleanly.

#### Scenario: Dataset-drift INCOMPLETE reload enforces storageIllusionSuspected false
- **WHEN** `diagnoseStorageIllusion` classifies `reloadVerdict: "INCOMPLETE"` (`dataset_revision_changed`)
- **THEN** `reloadDiagnostic.storageIllusionSuspected` equals `false` strictly

### Requirement: INCOMPLETE reports lock exportAvailable to false and reason to incomplete_run
Every `IncompleteReportV1` payload MUST lock `exportAvailable: false` and `exportUnavailableReason: "incomplete_run"`, taking priority over all policy unavailability reasons.

#### Scenario: Incomplete run with unallowlisted URL keeps exportUnavailableReason incomplete_run
- **WHEN** a check fails as `INCOMPLETE` (`wrong_route`) alongside an unallowlisted destination URL
- **THEN** `IncompleteReportV1` emits `exportAvailable: false` and `exportUnavailableReason: "incomplete_run"`

### Requirement: Early setup aborts leave rawRequestedUrl null cleanly
Setup and contract aborts occurring ahead of snapshot acceptance MUST leave `rawRequestedUrl` as `null` without flagging `"requestedUrl"`.

#### Scenario: Early setup failure leaves rawRequestedUrl null cleanly
- **WHEN** `expectShareable` fails `action_failed` during sender setup ahead of snapshot acceptance
- **THEN** `rawRequestedUrl` remains `null` cleanly without adding `"requestedUrl"` to `redactedFields`

### Requirement: Sender snapshot acceptance captures rawRequestedUrl ahead of precondition failure
Starting snapshot acceptance / `senderPrecondition` MUST capture non-null `rawRequestedUrl`, redacting `"requestedUrl"` if unallowlisted even when precondition fails.

#### Scenario: Precondition failure captures unallowlisted rawRequestedUrl for redaction
- **WHEN** sender captures unallowlisted `rawRequestedUrl` right before `sender_precondition_failed` aborts replay
- **THEN** `requestedUrl` is redacted to `null` and `"requestedUrl"` appears in `redactedFields`

### Requirement: Aborts ahead of replay keep rawSettledUrl null cleanly
Aborts ahead of isolated recipient settlement MUST keep `rawSettledUrl` as `null` without flagging `"settledUrl"`.

#### Scenario: Precondition failure ahead of replay leaves rawSettledUrl null cleanly
- **WHEN** `expectShareable` rejects `sender_precondition_failed` before launching the isolated recipient subprocess
- **THEN** `rawSettledUrl` stays `null` cleanly

### Requirement: Recipient settlement captures rawSettledUrl across PASS, MISMATCH, and post-settle checks
Settling on a destination inside isolated replay MUST capture `rawSettledUrl` cleanly (redacting `"settledUrl"` when unallowlisted).

#### Scenario: Recipient settlement capturing unallowlisted destination populates settledUrl redaction
- **WHEN** isolated recipient settles on `/issues?secret=1` ahead of `MISMATCH`
- **THEN** `settledUrl` redacts cleanly to `null` with `"settledUrl"` added to `redactedFields`

### Requirement: redactedFields excludes uncaptured null URLs cleanly
Whenever `rawRequestedUrl` or `rawSettledUrl` was never captured (`null`), `redactedFields` MUST omit the corresponding field label.

#### Scenario: Precondition failure with uncaptured rawSettledUrl excludes settledUrl from redactedFields
- **WHEN** sender fails `sender_precondition_failed` with captured `rawRequestedUrl` and uncaptured `rawSettledUrl: null`
- **THEN** `redactedFields` excludes `"settledUrl"` cleanly

### Requirement: redactedFields adds requestedUrl strictly when non-null captured URL fails redactPublicUrl
Whenever non-null `rawRequestedUrl` fails `redactPublicUrl`, public output MUST add `"requestedUrl"` to `redactedFields`.

#### Scenario: Captured unallowlisted requestedUrl appears in redactedFields
- **WHEN** sender accepts `/issues?private=1` outside `allowQueryParams`
- **THEN** JSON `requestedUrl` emits `null` and `redactedFields` includes `"requestedUrl"`

### Requirement: redactedFields adds settledUrl strictly when non-null captured URL fails redactPublicUrl
Whenever non-null `rawSettledUrl` fails `redactPublicUrl`, public output MUST add `"settledUrl"` to `redactedFields`.

#### Scenario: Captured unallowlisted settledUrl appears in redactedFields
- **WHEN** recipient settles on `/issues?private=1` outside `allowQueryParams`
- **THEN** JSON `settledUrl` emits `null` and `redactedFields` includes `"settledUrl"`

### Requirement: Unreachable destination host classifies INCOMPLETE navigation_failed
Navigation transport failures against unreachable host ports or DNS errors MUST classify deterministically as `INCOMPLETE` (`navigation_failed`).

#### Scenario: Unreachable fixture server port emits navigation_failed
- **WHEN** replay targets a closed local port causing browser transport rejection
- **THEN** SameView emits `INCOMPLETE` (`navigation_failed`, CLI exit `2`)

### Requirement: Failing handle-bound setup interaction classifies INCOMPLETE action_failed
Setup failure caused by a missing, disabled, detached, `readOnly`, or unsupported DOM control handle MUST classify deterministically as `INCOMPLETE` (`action_failed`).

#### Scenario: Missing setup selector handle during setup classifies action_failed
- **WHEN** `setup.actions` tries acting on a selector whose light-DOM element is missing during setup
- **THEN** execution classifies `INCOMPLETE` (`action_failed`, CLI exit `2`)

### Requirement: Mid-evaluation tab or browser close classifies INCOMPLETE page_closed
Closing the active `Page` during baseline capture, snapshot waiting, or replay MUST classify deterministically as `INCOMPLETE` (`page_closed`).

#### Scenario: Sender page closed during snapshot wait emits page_closed
- **WHEN** `senderPage` closes mid-wait during `expectShareable`
- **THEN** runner classifies `INCOMPLETE` (`page_closed`, CLI exit `2`)

### Requirement: Missing-leaf CLI config under trusted ancestors emits config_load_failed
CLI invocations receiving an `ENOENT` `<config-path>` leaf inside verified trusted non-symlink/non-reparse ancestor directories MUST classify `INCOMPLETE` (`config_load_failed`).

#### Scenario: Missing config leaf in trusted directory emits config_load_failed
- **WHEN** `sameview check ./missing-config.json --json` hits `ENOENT` under verified trusted ancestors
- **THEN** CLI outputs `INCOMPLETE` (`reasonCode: "config_load_failed"`) leaving `cliExportStatus: "none"` and exiting `2`

### Requirement: Malformed JSON config file passed to CLI emits config_load_failed
CLI invocations parsing invalid JSON syntax from an opened trust-verified config handle MUST emit `INCOMPLETE` (`config_load_failed`).

#### Scenario: Malformed JSON config file passed to sameview check emits config_load_failed
- **WHEN** `sameview check <malformed.json>` parses invalid JSON syntax
- **THEN** CLI outputs `INCOMPLETE` (`reasonCode: "config_load_failed"`) and exits `2`

### Requirement: Unreadable verified regular config handle failing EACCES or EIO emits config_load_failed
When `fd.readFile()` on an already trust-verified regular config handle fails with `EACCES`, `EIO`, `EMFILE`, or `ENFILE`, CLI MUST emit `config_load_failed`.

#### Scenario: Byte-read EIO on trust-verified config handle emits config_load_failed
- **WHEN** `sameview check ./unreadable-bytes.json` passes POSIX/Windows trust checks yet `fd.readFile()` fails with `EIO`
- **THEN** CLI classifies `INCOMPLETE` (`reasonCode: "config_load_failed"`) and exits `2`

### Requirement: Pre-open verified regular config hitting open EACCES or EIO emits config_load_failed
When `open()` on a Stage 1 metadata-verified regular config leaf hits `EACCES` or `EIO` (not `ELOOP`/`ENOTDIR`/`EISDIR`), CLI MUST classify `metadata_unopened` `config_load_failed`.

#### Scenario: Pre-open verified chmod 000 config hitting open EACCES emits config_load_failed
- **WHEN** `sameview check ./chmod000-config.json` passes owner/non-writable metadata preflight yet `open()` fails `EACCES`
- **THEN** CLI records `configOutcome` `config_load_failed` (respecting Stage 3 stale cleanup) and exits `2`

### Requirement: Pre-open verified regular config hitting EMFILE or ENFILE emits config_load_failed
When `open()` on a Stage 1 metadata-verified regular config leaf hits `EMFILE` or `ENFILE`, CLI MUST classify `metadata_unopened` `config_load_failed`.

#### Scenario: Config open failing EMFILE descriptor limit classifies config_load_failed
- **WHEN** `open()` on Stage 1 verified `demo-fixed.json` fails with OS `EMFILE`
- **THEN** CLI emits `INCOMPLETE` (`reasonCode: "config_load_failed"`) and exits `2`

### Requirement: Pre-trigger closed sender tab inside diagnoseStorageIllusion emits nested page_closed
When `senderPage.isClosed()` is already `true` before `diagnoseStorageIllusion` triggers reload, it MUST emit nested `page_closed` keeping primary `MISMATCH (1)`.

#### Scenario: Sender tab closed pre-trigger records nested page_closed ahead of wrong_route
- **WHEN** `senderPage` closes after `MISMATCH` settlement before `diagnoseStorageIllusion` starts reload checks
- **THEN** `reloadDiagnostic` records `{ reloadVerdict: "INCOMPLETE", reloadReason: "page_closed", storageIllusionSuspected: false }` keeping `MISMATCH (1)`

### Requirement: Sender tab closing during Runtime.evaluate inside diagnoseStorageIllusion emits nested page_closed
When `senderPage` closes or throws `isTargetClosedError` while `Runtime.evaluate(window.location.reload())` executes, `diagnoseStorageIllusion` MUST emit nested `page_closed`.

#### Scenario: Tab close rejecting reload Runtime.evaluate classifies nested page_closed
- **WHEN** `senderPage` closes mid-`Runtime.evaluate` reload trigger throwing target-closed
- **THEN** `reloadTabClosed` / `isTargetClosedError` emits nested `page_closed` keeping primary `MISMATCH (1)`

### Requirement: Sender tab closing while awaiting reload initiation signals emits nested page_closed
When `senderPage` closes after `Runtime.evaluate` ahead of `frameRequestedNavigation`/`frameStartedNavigating` delivery, `diagnoseStorageIllusion` MUST emit nested `page_closed` instead of `wrong_route`.

#### Scenario: Tab closing between trigger return and initiation confirmation emits page_closed
- **WHEN** `senderPage` closes right after `"triggered"` returns before CDP reload initiation events settle
- **THEN** `reloadTabClosed` / `reloadSawTargetClosed` takes first precedence emitting nested `page_closed` keeping `MISMATCH (1)`

### Requirement: Node pre-trigger drift on open senderPage aborts diagnoseStorageIllusion as wrong_route
While `senderPage` stays open ahead of `window.location.reload()`, Node-side mismatches on `isolatedUniqueContextId`, `acceptedGen`, or `liveMainFrameLoaderId` MUST abort pre-trigger as nested `wrong_route`.

#### Scenario: Node-level loaderId drift ahead of reload trigger aborts as nested wrong_route
- **WHEN** `senderPage` stays open while `liveMainFrameLoaderId` drifted ahead of reload evaluation
- **THEN** Node pre-trigger check aborts before reload with `{ reloadVerdict: "INCOMPLETE", reloadReason: "wrong_route", storageIllusionSuspected: false }`

### Requirement: Isolated-world IIFE pre_trigger_drift aborts diagnoseStorageIllusion as wrong_route
While `senderPage` remains open, isolated-world IIFE detecting `ownerEpoch`, `docId`, or `window.location.href` drift MUST return `"pre_trigger_drift"` without triggering reload emitting nested `wrong_route`.

#### Scenario: Isolated-world IIFE pre_trigger_drift return aborts reload emitting nested wrong_route
- **WHEN** `senderPage` updates `location.href` right before the V8 reload check runs (`"pre_trigger_drift"`)
- **THEN** reload aborts pre-trigger (`reloadVerdict: "INCOMPLETE"`, `reloadReason: "wrong_route"`, `storageIllusionSuspected: false`) keeping `MISMATCH (1)`

### Requirement: Absent Page.frameRequestedNavigation aborts reload as wrong_route
Once V8 IIFE returns `"triggered"`, absent `Page.frameRequestedNavigation` (`reason: "reload"`) on open `senderPage` MUST abort as nested `wrong_route`.

#### Scenario: Triggered reload lacking Page.frameRequestedNavigation fails closed as wrong_route
- **WHEN** IIFE `"triggered"` completes with zero matching `Page.frameRequestedNavigation` (`reason: "reload"`)
- **THEN** `diagnoseStorageIllusion` refuses attribution emitting nested `wrong_route` (`storageIllusionSuspected: false`)

### Requirement: URL-mismatched Page.frameRequestedNavigation aborts reload as wrong_route
Once V8 IIFE returns `"triggered"`, a `Page.frameRequestedNavigation` URL differing from `acceptedSettledUrl` MUST abort as nested `wrong_route`.

#### Scenario: Triggered reload with mismatched Page.frameRequestedNavigation url fails closed as wrong_route
- **WHEN** IIFE `"triggered"` completes while `Page.frameRequestedNavigation` carries a URL differing from `acceptedSettledUrl`
- **THEN** `diagnoseStorageIllusion` refuses attribution emitting nested `wrong_route` (`storageIllusionSuspected: false`) keeping `MISMATCH (1)`

### Requirement: Duplicate reload navigation events abort reload attribution as wrong_route
Whenever open-page reload observes duplicate `frameRequestedNavigation` or `frameStartedNavigating` reload signals, `diagnoseStorageIllusion` MUST abort as nested `wrong_route`.

#### Scenario: Duplicate reload frameRequestedNavigation signals abort reload attribution
- **WHEN** two `Page.frameRequestedNavigation` (`reason: "reload"`) signals arrive beside `"triggered"`
- **THEN** exclusive single-initiator checks fail emitting nested `wrong_route` (`storageIllusionSuspected: false`)

### Requirement: Competing non-reload main-frame navigation starts abort reload attribution as wrong_route
Whenever open-page reload sees a competing non-reload `frameStartedNavigating`, `diagnoseStorageIllusion` MUST reject initiation as nested `wrong_route`.

#### Scenario: Competing non-reload frameStartedNavigating aborts reload attribution as wrong_route
- **WHEN** a competing main-frame navigation (`navigationType: "differentDocument"`) fires beside `"triggered"`
- **THEN** exclusive single-initiator checks fail emitting nested `wrong_route` (`storageIllusionSuspected: false`) keeping `MISMATCH (1)`

### Requirement: Exclusive runner reload binds reloadLoaderId rejecting unbound navigations
Once exclusive single-initiator reload signals confirm on `mainFrameId`, `diagnoseStorageIllusion` MUST set `reloadInitiated: true` and bind immutable `reloadLoaderId`, rejecting unbound navigations cleanly.

#### Scenario: Canceled renderer reload prevents unbound browser navigation from impersonating reload
- **WHEN** `"triggered"` fires alongside a canceled request followed by an unbound browser navigation lacking `navigationType: "reload"`
- **THEN** `reloadLoaderId` rejects impersonation emitting nested `wrong_route` (`storageIllusionSuspected: false`)

### Requirement: Exclusive runner reload replays reloadNetworkBuffer ahead of live fetchSession events
Upon binding `reloadLoaderId`, `diagnoseStorageIllusion` MUST replay pre-bind buffered `reloadNetworkBuffer` entries before live `fetchSession` processing so pre-bind failures resolve `reloadDocumentRequestId`.

#### Scenario: Pre-bind Network.requestWillBeSent in reloadNetworkBuffer resolves reloadDocumentRequestId cleanly
- **WHEN** `Network.requestWillBeSent` on `fetchSession` arrives ahead of CDP `Page.frameStartedNavigating` delivery for `reloadLoaderId`
- **THEN** replaying `reloadNetworkBuffer` binds `reloadDocumentRequestId` enabling accurate `loadingFailed` classification

### Requirement: Bound reloadLoaderId fixes write-once reloadDocumentRequestId across redirects
Once `reloadLoaderId` binds, `diagnoseStorageIllusion` MUST store write-once `reloadDocumentRequestId` matching `event.loaderId === reloadLoaderId && event.type === "Document"`, keeping it across same-`requestId` redirects.

#### Scenario: Redirected reload keeps initial write-once reloadDocumentRequestId under bound loader
- **WHEN** the document request for `reloadLoaderId` issues an internal canonical redirect reusing `requestId`
- **THEN** write-once `reloadDocumentRequestId` remains pinned cleanly without triggering false drift

### Requirement: Bound reload replacement commit matching sender state sets storageIllusionSuspected true
When the committed document under `mainFrameLoaderId === reloadLoaderId` settles on valid route with unchanged `datasetRevision` and matching sender controls and rows, `reloadDiagnostic` MUST record `{ reloadVerdict: "PASS", storageIllusionSuspected: true }` keeping primary `MISMATCH (1)`.

#### Scenario: Storage illusion sender reload matching sender snapshot sets storageIllusionSuspected true
- **WHEN** `diagnoseStorageIllusion` commits `mainFrameLoaderId === reloadLoaderId` settling on `[#104, #108]` and `"priya"`
- **THEN** primary report stays `MISMATCH (1)` with `reloadDiagnostic: { reloadVerdict: "PASS", storageIllusionSuspected: true }`

### Requirement: Valid settled reload mismatching sender controls records reloadVerdict MISMATCH
When valid committed reload renders identical rows yet differing control values from `acceptedSnapshot`, `reloadDiagnostic` MUST emit `{ reloadVerdict: "MISMATCH", storageIllusionSuspected: false }` keeping `MISMATCH (1)`.

#### Scenario: Replacement reload mismatching control value emits reloadVerdict MISMATCH
- **WHEN** `diagnoseStorageIllusion` settles `mainFrameLoaderId === reloadLoaderId` with control `"anyone"` and rows `[#104, #108]`
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "MISMATCH", storageIllusionSuspected: false }` preserving primary `MISMATCH (1)`

### Requirement: Valid settled reload mismatching ordered sender rows records reloadVerdict MISMATCH
When valid committed reload renders matching controls yet differing visible row IDs or order from `acceptedSnapshot`, `reloadDiagnostic` MUST emit `{ reloadVerdict: "MISMATCH", storageIllusionSuspected: false }`.

#### Scenario: Replacement reload mismatching visible rows emits reloadVerdict MISMATCH
- **WHEN** `diagnoseStorageIllusion` settles `mainFrameLoaderId === reloadLoaderId` with `"priya"` yet renders all 7 rows instead of `[#104, #108]`
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "MISMATCH", storageIllusionSuspected: false }` preserving primary `MISMATCH (1)`

### Requirement: Competing main-frame navigation or foreign loader classifies nested wrong_route
Once `reloadInitiated === true` (and tab remains open), any competing main-frame navigation or replacement commit mismatched from `reloadLoaderId` MUST reject as nested `wrong_route` ahead of `Network.loadingFailed`.

#### Scenario: Competing main-frame navigation with distinct loaderId rejects as nested wrong_route
- **WHEN** a competing main-frame navigation with a distinct `loaderId` takes over after `window.location.reload()` triggers `Network.loadingFailed` on the displaced request
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "INCOMPLETE", reloadReason: "wrong_route", storageIllusionSuspected: false }` keeping primary `MISMATCH (1)`

### Requirement: Initiated reload Fetch off-origin block classifies nested wrong_route without HTML commit
Once `reloadInitiated === true` (and tab remains open), a replacement main-frame `Fetch.requestPaused` off-origin block MUST classify nested `wrong_route` (`storageIllusionSuspected: false`) ahead of transport aborts even before HTML commits.

#### Scenario: Initiated reload intercepted by Fetch blocking off-origin 302 emits nested wrong_route
- **WHEN** `window.location.reload()` starts and hits a `302` off-origin redirect aborted by `Fetch.enable` before HTML commits
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "INCOMPLETE", reloadReason: "wrong_route", storageIllusionSuspected: false }` keeping primary `MISMATCH (1)`

### Requirement: Initiated reload correlated Document Network.loadingFailed classifies nested navigation_failed
Once `reloadInitiated === true` with open page, `blockedHopReason === null`, and zero competing/foreign loader drift, `Network.loadingFailed` on `reloadDocumentRequestId` (`type === "Document"`) MUST classify nested `navigation_failed`, ignoring subresources.

#### Scenario: Correlated Document request failing Network.loadingFailed emits nested navigation_failed
- **WHEN** initiated reload receives `Network.loadingFailed` on tracked `reloadDocumentRequestId` (`type === "Document"`) while subresources also fail
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "INCOMPLETE", reloadReason: "navigation_failed", storageIllusionSuspected: false }` keeping primary `MISMATCH (1)`

### Requirement: Initiated reload datasetRevision drift records nested dataset_revision_changed
Once `reloadInitiated === true`, differing replacement `datasetRevision` MUST record nested `dataset_revision_changed` (`storageIllusionSuspected: false`) preserving primary `MISMATCH (1)`.

#### Scenario: Reload observing v2 datasetRevision after sender v1 emits nested dataset_revision_changed
- **WHEN** replacement document during `diagnoseStorageIllusion` reads `datasetRevision` `"v2"` after sender `"v1"`
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "INCOMPLETE", reloadReason: "dataset_revision_changed", storageIllusionSuspected: false }` keeping primary `MISMATCH (1)`

### Requirement: Initiated reload tab closure takes first precedence ahead of transport errors
When `senderPage` closes (`page.isClosed()`, `reloadTabClosed`, or `isTargetClosedError`) while initiated reload hits pending transport failures, `page_closed` MUST outrank `navigation_failed` keeping primary `MISMATCH (1)`.

#### Scenario: Closing sender tab ahead of failing Document transport emits nested page_closed
- **WHEN** `senderPage` closes mid-reload right before the displaced `Document` request emits `Network.loadingFailed`
- **THEN** `reloadDiagnostic` emits `{ reloadVerdict: "INCOMPLETE", reloadReason: "page_closed", storageIllusionSuspected: false }` ahead of `navigation_failed`

### Requirement: CLI --out flag writes formatted bytes while preserving CliCheckOutputV1 JSON stdout
CLI output flags (`--json`, `--markdown`, `--svg`) MUST be mutually exclusive; omitting format defaults JSON, while passing `--out <path>` beside `--markdown` or `--svg` writes formatted bytes to `--out` and prints `CliCheckOutputV1` JSON to stdout.

#### Scenario: CLI with --markdown --out writes Markdown file while stdout emits CliCheckOutputV1
- **WHEN** `sameview check demo-fixed.json --markdown --out report.md` runs in a trusted directory
- **THEN** `report.md` receives sanitized Markdown and stdout emits valid `CliCheckOutputV1` JSON (`cliReportStatus: "written"`, `exit 0`)

### Requirement: Conflicting CLI format flags abort pre-lock as invalid_contract keeping outputs none
Supplying more than one mutually exclusive format flag (`--json`, `--markdown`, `--svg`) MUST abort pre-lock as `INCOMPLETE` (`invalid_contract`) leaving `--export-spec` and `--out` `"none"` (`exit 2`).

#### Scenario: Passing both --json and --markdown rejects invalid_contract pre-lock
- **WHEN** cold CLI receives `sameview check demo-fixed.json --json --markdown --export-spec out.spec.ts`
- **THEN** CLI rejects pre-lock (`invalid_contract`, `cliExportStatus: "none"`, `cliReportStatus: "none"`, `exit 2`) leaving filesystem untouched

### Requirement: Report-only CLI run bypasses Stage 3 export lock and runs Stage 6 --out cleanly
When `--export-spec` is omitted while `--out` is supplied, CLI MUST bypass Stage 3/5 keeping `cliExportStatus: "none"` and publish report bytes under Stage 6 `--out` lock cleanly.

#### Scenario: Report-only --markdown --out run succeeds with cliExportStatus none
- **WHEN** `sameview check demo-fixed.json --markdown --out report.md` completes `PASS` without `--export-spec`
- **THEN** stdout emits `verdict: "PASS"`, `cliExportStatus: "none"`, `cliReportStatus: "written"` cleanly exiting `0`

### Requirement: Pre-run Stage 2 config failure skips Stage 6 --out leaving cliReportStatus none
When Stage 2 config loading fails (`missing_leaf`, `load_failed`, or `contract_invalid`), CLI MUST skip Stage 6 `--out` execution leaving `cliReportStatus: "none"` cleanly.

#### Scenario: Missing config leaf beside clean --out leaves cliReportStatus none untouched
- **WHEN** `sameview check ./missing-config.json --out existing-report.md --json` fails `ENOENT` at Stage 2
- **THEN** `existing-report.md` stays untouched with `cliReportStatus: "none"`, `reasonCode: "config_load_failed"`, and `exit 2`

### Requirement: CliCheckOutputV1 sets cliExportStatus withheld strictly after Stage 3 or 5 export completion
`CliCheckOutputV1` MUST emit `cliExportStatus: "withheld"` strictly when `--export-spec` completed Stage 3/5 owned stale-target disposition and unlock with `exportAvailable: false`.

#### Scenario: Withheld MISMATCH export sets cliExportStatus withheld after clean stale unlink
- **WHEN** `sameview check demo-broken.json --export-spec out.spec.ts --json` completes `MISMATCH` on `exportAvailable: false` and cleans stale `out.spec.ts`
- **THEN** stdout sets `cliExportStatus: "withheld"` and CLI exits `1`

### Requirement: Stage 5 export faults forbid cliExportStatus published even on PASS runs
Whenever Stage 5 export target shift or write/unlink error interrupts `--export-spec`, `CliCheckOutputV1` MUST set `cliExportStatus: "failed"` rather than `"published"`.

#### Scenario: Stage 5 rename failure after PASS forbids cliExportStatus published
- **WHEN** `--export-spec out.spec.ts` fails atomic `rename` with `EIO` following a `PASS` check
- **THEN** stdout preserves `verdict: "PASS"` while setting `cliExportStatus: "failed"` (`EXPORT_WRITE_FAILED`, `exit 2`)

### Requirement: Pre-run export lock-open OS faults preserve Stage 2 preRunReasonCode and exit 2
When Stage 3 `--export-spec` lock acquisition fails with `EACCES`, `EROFS`, `EIO`, `EMFILE`, `ENFILE`, `ENOSPC`, or `EDQUOT`, CLI MUST emit `INCOMPLETE` preserving `configOutcome.preRunReasonCode`, set `EXPORT_WRITE_FAILED`, and exit `2`.

#### Scenario: Pre-run export lock-open EACCES emits invalid_contract preserving clean cliReportStatus none
- **WHEN** acquiring Stage 3 `--export-spec.sameview.lock` hits OS `EACCES` on valid `demo-fixed.json` (`--out report.md` skipped pre-run)
- **THEN** stdout sets `verdict: "INCOMPLETE"`, `reasonCode: "invalid_contract"`, `cliExportStatus: "failed"`, `cliReportStatus: "none"`, stderr writes `EXPORT_FAILED`, and CLI exits `2`

### Requirement: Stage 6 report lock-open OS faults preserve verdict and cliExportStatus none while exiting 2
When Stage 6 `--out` lock acquisition fails (`EACCES`, `EROFS`, `EIO`, `EMFILE`, `ENFILE`, `ENOSPC`, `EDQUOT`) in a report-only run (`cliExportStatus: "none"`), CLI MUST preserve completed `verdict` and `"none"` while failing report (`exit 2`).

#### Scenario: Report-only Stage 6 lock-open EACCES preserves PASS and cliExportStatus none
- **WHEN** `sameview check demo-fixed.json --markdown --out report.md` hits `EACCES` acquiring `report.md.sameview.lock`
- **THEN** stdout preserves `verdict: "PASS"` and `cliExportStatus: "none"`, sets `cliReportStatus: "failed"` (`EXPORT_WRITE_FAILED`), emits `REPORT_FAILED`, and exits `2`

### Requirement: Stage 6 report write OS faults preserve withheld export status cleanly exiting 2
When Stage 6 `--out` fails after `--export-spec` finished `"withheld"`, CLI MUST preserve `verdict` and `cliExportStatus: "withheld"` while failing report (`exit 2`).

#### Scenario: Stage 6 report lock EACCES after withheld export preserves cliExportStatus withheld
- **WHEN** `--export-spec out.spec.ts` finishes `"withheld"` on `PASS` and Stage 6 `--out` hits `ENOSPC`
- **THEN** stdout preserves `verdict: "PASS"` and `cliExportStatus: "withheld"`, sets `cliReportStatus: "failed"`, emits `REPORT_FAILED`, and exits `2`

### Requirement: Stage 6 report write OS faults preserve failed export status alongside REPORT_FAILED
When Stage 6 `--out` fails after Stage 5 `--export-spec` already failed (`cliExportStatus: "failed"`), CLI MUST preserve both error fields cleanly while exiting `2`.

#### Scenario: Stage 5 export EIO plus Stage 6 report EACCES preserves both failure records
- **WHEN** `--export-spec` fails Stage 5 write (`EIO`) and Stage 6 `--out` also fails `EACCES`
- **THEN** stdout keeps Stage 4 `verdict`, sets `cliExportStatus: "failed"` and `cliReportStatus: "failed"`, emits `EXPORT_FAILED` then `REPORT_FAILED`, and exits `2`

### Requirement: Completed export temp write fault preserves verdict and forces exit 2
When Stage 5 `--export-spec` temp write fails after clean temp unlink, CLI MUST preserve completed verdict/`reasonCode`, set `cliExportStatus: "failed"` (`EXPORT_WRITE_FAILED`), emit `EXPORT_FAILED`, and exit `2`.

#### Scenario: Export temp write ENOSPC with clean temp cleanup preserves completed verdict and exits 2
- **WHEN** writing temporary file for `out.spec.ts` after `PASS` hits `ENOSPC` and cleans up cleanly
- **THEN** stdout keeps `verdict: "PASS"`, sets `cliExportError: { code: "EXPORT_WRITE_FAILED" }`, writes `EXPORT_FAILED`, and exits `2`

### Requirement: Completed export atomic rename fault preserves verdict and forces exit 2
When Stage 5 `--export-spec` atomic `rename` fails after `fd.sync()`, CLI MUST clean up temp cleanly, preserve verdict/`reasonCode`, set `cliExportError: { code: "EXPORT_WRITE_FAILED" }`, and exit `2`.

#### Scenario: Export rename EIO with clean temp cleanup preserves completed verdict and exits 2
- **WHEN** publishing `out.spec.ts` after a completed `PASS` hits `EIO` during atomic `rename` and unlinks the temp file cleanly
- **THEN** stdout keeps `verdict: "PASS"`, sets `cliExportError: { code: "EXPORT_WRITE_FAILED" }`, writes single-line `EXPORT_FAILED`, and exits `2`

### Requirement: Unlink failure populates cliExportError.code EXPORT_UNLINK_FAILED preserving reasonCode
When stale-target cleanup or unlock `unlink` fails, CLI MUST set `cliExportError.code` to `EXPORT_UNLINK_FAILED` while preserving `reasonCode` and exiting `2`.

#### Scenario: Simulated EACCES on stale target unlink sets EXPORT_UNLINK_FAILED preserving config_load_failed
- **WHEN** existing `out-sentinel.spec.ts` encounters `EACCES` during stale-target `unlink` under `ENOENT` missing config
- **THEN** stdout emits `reasonCode: "config_load_failed"`, `cliExportError.code: "EXPORT_UNLINK_FAILED"`, and CLI exits `2`

### Requirement: Unlink failure emits exact failed-unlink stderr detail string
Whenever `EXPORT_UNLINK_FAILED` occurs, stderr MUST emit single-line `detail="failed unlink path may remain on disk"`.

#### Scenario: Stale target unlink EACCES emits exact stderr detail string
- **WHEN** `EXPORT_UNLINK_FAILED` triggers on an unapproved export target
- **THEN** stderr emits `EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="<redacted-export-target>" detail="failed unlink path may remain on disk"`

### Requirement: Post-lock rejection encountering lock unlock failure promotes EXPORT_UNLINK_FAILED
When post-lock validation fails (`invalid_contract`) AND unlocking SameView's own `.sameview.lock` fails on `unlink`, `EXPORT_UNLINK_FAILED` MUST win precedence (`target: toSafeCliTarget(...)`) and CLI MUST exit `2`.

#### Scenario: Post-lock shift followed by lock unlink EACCES reports EXPORT_UNLINK_FAILED
- **WHEN** `<canonTarget>` shifts `{ dev, ino }` before lock acquisition under an unapproved basename and subsequent own-lock `unlink` fails `EACCES`
- **THEN** stdout emits `verdict: "INCOMPLETE"`, `reasonCode: "invalid_contract"`, `cliExportError: { code: "EXPORT_UNLINK_FAILED", target: "<redacted-export-target>" }`, stderr emits the warning line, and CLI exits `2`

### Requirement: CLI pairwise alias rejects Windows OS-equivalent --export-spec and --out paths
On Windows, whenever `--out` or `${out}.sameview.lock` matches `--export-spec` or `${exportSpec}.sameview.lock` via `CompareStringOrdinal`, trimmed dots/spaces, or `8.3` short-name rules, preflight MUST reject BOTH arguments (`EXPORT_TARGET_REJECTED`).

#### Scenario: Absent OS-equivalent Windows paths --export-spec Result.ts and --out result.ts reject both arguments
- **WHEN** on Windows both `Result.ts` and `result.ts` are absent inside a trusted directory under `sameview check demo-fixed.json --export-spec Result.ts --markdown --out result.ts`
- **THEN** preflight rejects BOTH pre-lock (`EXPORT_TARGET_REJECTED`, `cliExportStatus: "failed"`, `cliReportStatus: "failed"`, `EXPORT_FAILED`, `REPORT_FAILED`, `exit 2`)

### Requirement: CLI pairwise alias rejects Darwin APFS NFC and NFD output collisions
On Darwin, whenever `--out` or `${out}.sameview.lock` collides with `--export-spec` or `${exportSpec}.sameview.lock` under APFS NFC/NFD normalization or case-folding, preflight MUST reject BOTH arguments (`EXPORT_TARGET_REJECTED`).

#### Scenario: Absent Darwin APFS NFD and NFC equivalent --export-spec and --out reject both arguments
- **WHEN** on Darwin `--export-spec` and `--out` use NFD versus NFC equivalent filenames inside the same trusted directory
- **THEN** preflight detects parent identity plus Unicode normalization equivalence pre-lock and rejects BOTH (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Post-publication --out write fault preserves published export and exits 2
When `--out <report-path>` passes preflight yet fails during Stage 6 write or rename after `--export-spec` published, CLI MUST keep completed `verdict` and `cliExportStatus: "published"`, set `cliReportStatus: "failed"`, emit `REPORT_FAILED`, and exit `2`.

#### Scenario: Post-publication --out write fault preserves published export and exits 2
- **WHEN** `sameview check demo-fixed.json --export-spec out.spec.ts --markdown --out readonly/report.md` publishes `out.spec.ts` and hits a Stage 6 write fault
- **THEN** `CliCheckOutputV1` keeps `verdict: "PASS"` and `cliExportStatus: "published"`, sets `cliReportStatus: "failed"` (`EXPORT_WRITE_FAILED`), writes `REPORT_FAILED` on stderr, and exits `2`

### Requirement: Post-run --out under-lock identity shift emits EXPORT_TARGET_REJECTED preserving export
When `--out <report-path>` shifts `{ dev, ino }`, `nlink`, or ACL before report lock validation, CLI MUST preserve completed `verdict` and `cliExportStatus`, leave shifted target untouched, set `cliReportError`, emit `REPORT_FAILED`, and exit `2`.

#### Scenario: Shifted report file under held report lock preserves published PASS export and exits 2
- **WHEN** another writer replaces `report.md` before `report.md.sameview.lock` validates baseline following a published `out.spec.ts` export
- **THEN** stdout keeps `verdict: "PASS"` and `cliExportStatus: "published"`, sets `cliReportStatus: "failed"` (`EXPORT_TARGET_REJECTED`), leaves `report.md` untouched, emits `REPORT_FAILED`, and exits `2`

### Requirement: Stage 5 export target shift preserves completed verdict and runs Stage 6 --out cleanly
When Stage 5 pre-rename or pre-unlink `lockedTargetBaseline` detects `--export-spec` shift, CLI MUST preserve completed Stage 4 `verdict`, remove own temp/lock cleanly, set `cliExportStatus: "failed"` (`EXPORT_TARGET_REJECTED`), write valid Stage 6 `--out`, and exit `2`.

#### Scenario: Stage 5 pre-rename export target shift preserves verdict and still writes Stage 6 --out
- **WHEN** `out.spec.ts` shifts `{ dev, ino }` immediately before Stage 5 atomic `rename` after `PASS` alongside clean `--out report.md`
- **THEN** CLI leaves shifted `out.spec.ts` untouched, preserves `verdict: "PASS"`, sets `cliExportStatus: "failed"`, writes `report.md` (`cliReportStatus: "written"`), and exits `2`

### Requirement: Report-only --out lock conflict preserves completed verdict and cliExportStatus exiting 2
When Stage 6 `--out.sameview.lock` hits `EEXIST` contention after a completed check, CLI MUST preserve completed `verdict` and exact Stage 5 `cliExportStatus`, set `cliReportStatus: "failed"` (`EXPORT_LOCK_CONFLICT`, `"<redacted-report-target>"`), emit single-line `REPORT_FAILED`, and exit `2`.

#### Scenario: Held report lock preserves published PASS export while failing cliReportStatus with exit 2
- **WHEN** `sameview check demo-fixed.json --export-spec out.spec.ts --markdown --out report.md` publishes `out.spec.ts` and hits existing `report.md.sameview.lock`
- **THEN** stdout keeps `verdict: "PASS"` and `cliExportStatus: "published"`, sets `cliReportStatus: "failed"` (`EXPORT_LOCK_CONFLICT`), emits `REPORT_FAILED` on stderr, and exits `2`

### Requirement: Simultaneous export and report failures populate cliExportError independently
When both `--export-spec` and `--out` fail in Stage 5/6, stdout JSON MUST populate `cliExportError` with the export failure code cleanly.

#### Scenario: Simultaneous export unlink error and report write fault populate cliExportError
- **WHEN** `--export-spec` hits `EXPORT_UNLINK_FAILED` alongside a Stage 6 `--out` fault
- **THEN** stdout JSON sets `cliExportError.code` cleanly to `"EXPORT_UNLINK_FAILED"`

### Requirement: Simultaneous export and report failures populate cliReportError independently
When both `--export-spec` and `--out` fail in Stage 5/6, stdout JSON MUST populate `cliReportError` with the report failure code cleanly.

#### Scenario: Simultaneous export unlink error and report write fault populate cliReportError
- **WHEN** `--export-spec` fails alongside a Stage 6 `--out` `EXPORT_WRITE_FAILED` fault
- **THEN** stdout JSON sets `cliReportError.code` cleanly to `"EXPORT_WRITE_FAILED"`

### Requirement: Simultaneous export and report failures emit ordered aggregated single stderr lines
When both `--export-spec` and `--out` fail (even with multiple cleanup unlink faults on one flag), stderr MUST emit strictly ONE `EXPORT_FAILED` line ahead of ONE `REPORT_FAILED` line.

#### Scenario: Multiple export unlink faults alongside report write fault emit exact 2 ordered stderr lines
- **WHEN** `--export-spec` hits BOTH temp unlink `EACCES` and own-lock unlink `EACCES` alongside `--out` Stage 6 write failure
- **THEN** stderr emits strictly two ordered lines: `EXPORT_FAILED code=EXPORT_UNLINK_FAILED target="<redacted-export-target>" detail="failed unlink path may remain on disk"` first, then `REPORT_FAILED` second

### Requirement: EXPORT_TARGET_REJECTED always redacts export targets even when publishableExportBasenames approves
Even after `PublicSafePolicy` loads cleanly in Stage 2 approving a basename, under-lock or Stage 5 `--export-spec` `EXPORT_TARGET_REJECTED` MUST emit strictly `"<redacted-export-target>"`.

#### Scenario: Policy-loaded Stage 5 export target shift still redacts to redacted-export-target
- **WHEN** valid loaded `demo-fixed.json` approves `"out.spec.ts"` in `publishableExportBasenames` yet `out.spec.ts` shifts pre-rename
- **THEN** stdout emits `EXPORT_TARGET_REJECTED` with strictly `"<redacted-export-target>"` alongside single-line `EXPORT_FAILED` (`exit 2`)

### Requirement: EXPORT_TARGET_REJECTED always redacts report targets cleanly
Whenever `--out` fails validation with `EXPORT_TARGET_REJECTED`, JSON `cliReportError.target` and stderr MUST emit strictly `"<redacted-report-target>"`.

#### Scenario: Rejected report path emits redacted-report-target across JSON and stderr
- **WHEN** valid `demo-fixed.json` (`publishableExportBasenames: ["report.md"]`) targets untrusted/hard-linked `--out report.md`
- **THEN** stdout `cliReportError.target` and stderr `REPORT_FAILED` emit strictly `"<redacted-report-target>"` (`exit 2`)

### Requirement: EXPORT_LOCK_CONFLICT always redacts export targets unconditionally
Even when `PublicSafePolicy` approves the basename, `--export-spec` `EXPORT_LOCK_CONFLICT` MUST emit strictly `"<redacted-export-target>"` across JSON and stderr.

#### Scenario: Export lock conflict on valid config approving out.spec.ts still redacts target
- **WHEN** a second concurrent CLI run hits an active `.sameview.lock` on valid config approving `"out.spec.ts"`
- **THEN** stdout emits `EXPORT_LOCK_CONFLICT` with strictly `"<redacted-export-target>"` alongside single-line `EXPORT_FAILED` (`exit 2`)

### Requirement: EXPORT_LOCK_CONFLICT always redacts report targets unconditionally
Even when `PublicSafePolicy` approves the report basename, Stage 6 `--out` `EXPORT_LOCK_CONFLICT` MUST emit strictly `"<redacted-report-target>"` across JSON and stderr.

#### Scenario: Report lock conflict on valid config approving report.md still redacts target
- **WHEN** Stage 6 `--out report.md` encounters existing `report.md.sameview.lock` despite `"report.md"` inside `publishableExportBasenames`
- **THEN** stdout emits `cliReportError` with strictly `"<redacted-report-target>"` alongside single-line `REPORT_FAILED` (`exit 2`)

### Requirement: Write errors redact export targets absent from publishableExportBasenames
For `EXPORT_WRITE_FAILED`, JSON and stderr MUST emit `"<redacted-export-target>"` whenever `publishableExportBasenames` omits or denies the target basename.

#### Scenario: Export write fault on non-allowlisted basename emits redacted target
- **WHEN** publishing `secret-out.spec.ts` hits `EACCES` while `publishableExportBasenames` omits `"secret-out.spec.ts"`
- **THEN** `cliExportError.target` and stderr emit `"<redacted-export-target>"` and CLI exits `2`

### Requirement: Unlink errors redact export targets absent from publishableExportBasenames
For `EXPORT_UNLINK_FAILED`, JSON and stderr MUST emit `"<redacted-export-target>"` whenever `publishableExportBasenames` omits or denies the target basename.

#### Scenario: Export unlink fault on non-allowlisted basename emits redacted target
- **WHEN** unlinking `out-sentinel.spec.ts` hits `EACCES` while `publishableExportBasenames` omits `"out-sentinel.spec.ts"`
- **THEN** `cliExportError.target` and stderr emit `"<redacted-export-target>"` alongside `detail="failed unlink path may remain on disk"` and CLI exits `2`

### Requirement: Programmatic expectShareable throws SameViewAssertionError on MISMATCH
`expectShareable` MUST reject settled fidelity mismatches cleanly by throwing sanitized `SameViewAssertionError`.

#### Scenario: Programmatic MISMATCH throws SameViewAssertionError inside caller worker
- **WHEN** `expectShareable` completes on `deceptive-substitute` inside a Playwright Test worker
- **THEN** it throws `SameViewAssertionError` (`verdict === "MISMATCH"`) cleanly

### Requirement: Programmatic MISMATCH runs teardownOwner cleanly leaving page reusable
When `expectShareable` throws `SameViewAssertionError` (`MISMATCH`), `teardownOwner` MUST retire the owner epoch cleanly so subsequent runs on that caller `Page` succeed.

#### Scenario: Caller Page remains reusable after expectShareable throws MISMATCH
- **WHEN** initial `expectShareable` throws `SameViewAssertionError` on `deceptive-substitute`, then caller navigates to `demo-fixed` and re-runs
- **THEN** `teardownOwner` transitions cleanly to `"idle_passthrough"` and the next run returns `PassReportV1`

### Requirement: captureCommitToken throws SameViewIncompleteError on baseline failure
`captureCommitToken` MUST clean up via `retireOwnerSafely` and throw sanitized `SameViewIncompleteError` on invalid inputs or failed baselines.

#### Scenario: captureCommitToken on un-vended context throws SameViewIncompleteError invalid_contract
- **WHEN** caller invokes `captureCommitToken` on a raw `browser.newContext()` `Page` lacking `createGuardedSenderContext`
- **THEN** `captureCommitToken` throws `SameViewIncompleteError` (`reasonCode: "invalid_contract"`) cleanly

### Requirement: expectShareable and cleanupShareableMonitor throw SameViewIncompleteError on operational failure
`expectShareable` and `cleanupShareableMonitor` MUST tear down cleanly and throw sanitized `SameViewIncompleteError` on contract or runtime incomplete errors.

#### Scenario: Missing BaselineLease in post-action expectShareable throws SameViewIncompleteError
- **WHEN** caller invokes `expectShareable` in `post-action` mode without prior `captureCommitToken`
- **THEN** `expectShareable` throws `SameViewIncompleteError` (`reasonCode: "invalid_contract"`) cleanly

### Requirement: Programmatic API calls return control to Playwright worker catch blocks without process.exit
`captureCommitToken`, `expectShareable`, and `cleanupShareableMonitor` MUST never invoke `process.exit()`, letting caller Playwright Test `try/catch` blocks handle rejections.

#### Scenario: Both captureCommitToken and expectShareable return control to caller catch blocks
- **WHEN** `captureCommitToken` and `expectShareable` fail inside an in-process Playwright Test worker
- **THEN** caller `try/catch` blocks receive the thrown exceptions cleanly without terminating the worker process

### Requirement: Programmatic error messages redact unallowlisted sentinels under v1 public defaults
Caught `SameViewAssertionError` and `SameViewIncompleteError` `.message` strings MUST format strictly after public redaction omitting unallowlisted sentinels and credentials.

#### Scenario: Failing expectShareable error.message omits runtime sentinels and credentials
- **WHEN** `expectShareable` throws on a sentinel-seeded failing page
- **THEN** caught `error.message` contains zero unallowlisted sentinels or private URL credentials

### Requirement: Programmatic error cause and stack omit raw sentinels and unredacted fields
Caught `SameViewAssertionError` and `SameViewIncompleteError` `.cause` payloads and `.stack` strings MUST omit unallowlisted sentinels and private URL credentials cleanly.

#### Scenario: Failing expectShareable error.cause exposes only redacted public report summary
- **WHEN** `expectShareable` throws `SameViewAssertionError` on a sentinel-seeded failing page
- **THEN** inspected `error.cause` contains zero unallowlisted sentinels, raw secrets, or unapproved control IDs
