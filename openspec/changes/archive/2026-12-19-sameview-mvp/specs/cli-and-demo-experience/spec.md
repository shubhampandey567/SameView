# Spec Delta: CLI And Demo Experience

## Purpose

Defines cold-installed `sameview` and `AsyncLocalStorage`-scoped `sameview/testing` APIs and CLI under `COLD_RUNTIME_PROFILE` (`playwright@1.66.0`, `@playwright/test@1.66.0`, `re2js@2.11.0`, `chromiumSandbox: true`), offline 5-variant `sameview demo` (post-`3.3`), isolated `?recipient=clean` showcase storage, key-bound `/ci-evidence/manifest.json` (`CiEvidenceManifestV1`), contributor skill, and Day 14 onboarding.

## ADDED Requirements

### Requirement: Cold-installed package exposes public sameview runtime APIs
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install MUST export `captureCommitToken`, `cleanupShareableMonitor`, `expectShareable`, and `createGuardedSenderContext` from `sameview`.

#### Scenario: Cold-installed consumer imports public runtime symbols cleanly
- **WHEN** an external project installs packed `sameview` under `COLD_RUNTIME_PROFILE` and imports from `sameview`
- **THEN** all four exported runtime functions resolve with valid callable signatures

### Requirement: Cold-installed package exposes public sameview/testing harness APIs
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install MUST export `withTestingHooks` and `resetTestingHooks` from `sameview/testing`.

#### Scenario: Cold-installed consumer imports testing harness symbols cleanly
- **WHEN** an external project installs packed `sameview` under `COLD_RUNTIME_PROFILE` and imports from `sameview/testing`
- **THEN** both exported test harness functions resolve with valid callable signatures

### Requirement: AsyncLocalStorage withTestingHooks isolates concurrent async scopes
`withTestingHooks` MUST scope hooks and one-shot counters strictly to each enclosing `AsyncLocalStorage` async context.

#### Scenario: Concurrent withTestingHooks runs isolate one-shot counters per async scope
- **WHEN** two concurrent `withTestingHooks` invocations run `captureCommitToken` and `expectShareable` inside the same worker process
- **THEN** each invocation observes strictly its own hooks and one-shot counters without cross-talk

### Requirement: AsyncLocalStorage withTestingHooks clears scope state after normal return
Upon normal return from its callback, `withTestingHooks` MUST clear active scope hooks and counters ahead of subsequent invocations.

#### Scenario: Completed withTestingHooks callback clears hooks ahead of sibling call
- **WHEN** an initial `withTestingHooks` callback finishes normally and returns before a subsequent call starts
- **THEN** the subsequent `withTestingHooks` run observes clean default hooks with zero leftover counters

### Requirement: AsyncLocalStorage withTestingHooks clears scope state on thrown error in finally
Upon a thrown error inside its callback, `withTestingHooks` MUST clear active scope hooks and counters in `finally`.

#### Scenario: Failing withTestingHooks callback clears hooks ahead of sibling call
- **WHEN** an initial `withTestingHooks` callback throws an error and unwinds `finally` before a subsequent call starts
- **THEN** the subsequent `withTestingHooks` run observes clean default hooks with zero leftover counters

### Requirement: resetTestingHooks clears active hooks and counters inside active async scope
Invoking `resetTestingHooks()` MUST immediately clear active hooks and one-shot counters for subsequent operations inside the same active scope.

#### Scenario: In-scope resetTestingHooks disables previously armed hook counters
- **WHEN** a `withTestingHooks` callback calls `resetTestingHooks()` after registering `modeAEvalDelayOnce` before running `expectShareable`
- **THEN** `expectShareable` executes with default timing and zero active testing-hook delay

### Requirement: Nested withTestingHooks call throws synchronously even after resetTestingHooks
Calling `withTestingHooks` nested inside an active `withTestingHooks` callback MUST throw synchronously even after `resetTestingHooks()` runs because outer scope ownership stays active until `finally`.

#### Scenario: Nested withTestingHooks after resetTestingHooks still throws synchronous Error
- **WHEN** an outer `withTestingHooks` callback invokes `resetTestingHooks()` and then calls nested `withTestingHooks` before returning
- **THEN** the nested `withTestingHooks` call throws a synchronous `Error` preserving outer-scope non-nesting

### Requirement: Cold-installed CLI binary executes sameview check returning MISMATCH diffs
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install outside workspace aliasing MUST execute `sameview check` outputting matching verdict and ID diffs on regressions.

#### Scenario: Cold-installed consumer executes sameview check on demo-deceptive-substitute diffs
- **WHEN** an external project installs packed `sameview` under `COLD_RUNTIME_PROFILE` and runs `sameview check demo-deceptive-substitute.json` against `demo-deceptive-substitute`
- **THEN** stdout emits `verdict: "MISMATCH"` with `missingIds: ["#108"]` and `extraIds: ["#119"]`

### Requirement: Cold-installed CLI binary exits 1 on MISMATCH verdicts
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install running `sameview check` MUST exit with code `1` whenever settled verdict is `MISMATCH`.

#### Scenario: Cold-installed sameview check on MISMATCH exits with code 1
- **WHEN** an external consumer runs `sameview check demo-deceptive-substitute.json` against the failing build
- **THEN** CLI exits cleanly with process code `1`

### Requirement: Cold-installed CLI binary executes sameview check returning PASS diffs
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install running `sameview check` MUST report `verdict: "PASS"` with empty diff arrays on valid views.

#### Scenario: Cold-installed consumer executes sameview check on demo-fixed diffs
- **WHEN** an external project installs packed `sameview` under `COLD_RUNTIME_PROFILE` and runs `sameview check demo-fixed.json` against `demo-fixed`
- **THEN** stdout emits `verdict: "PASS"` with `missingIds: []`, `extraIds: []`, and `orderMismatch: false`

### Requirement: Cold-installed CLI binary exits 0 on PASS verdicts
Under `COLD_RUNTIME_PROFILE`, a cold `npm pack` install running `sameview check` MUST exit with code `0` whenever settled verdict is `PASS`.

#### Scenario: Cold-installed sameview check on PASS exits with code 0
- **WHEN** an external consumer runs `sameview check demo-fixed.json` against the fixed build
- **THEN** CLI exits cleanly with process code `0`

### Requirement: Offline sameview demo executes bundled five-variant suite exiting 0 after Stage 3.3
After Stage `3.3` lands reload diagnostics, `sameview demo` MUST execute the five-variant suite under `COLD_RUNTIME_PROFILE` and exit `0` when all five assertions match.

#### Scenario: Bundled five-variant offline demo exits 0 when all variants match
- **WHEN** `sameview demo` runs after Stage `3.3` under `COLD_RUNTIME_PROFILE`
- **THEN** all five fixture checks complete and the CLI exits `0`

### Requirement: Offline demo verifies fixed variant PASS with matching assignee
In `sameview demo`, the `fixed` variant MUST report `PASS` with `assignee` `"priya"` matched identically.

#### Scenario: Offline demo asserts fixed variant PASS assignee
- **WHEN** `sameview demo` runs the bundled `fixed` variant
- **THEN** it verifies `verdict: "PASS"` and `assignee` `"priya"`

### Requirement: Offline demo verifies fixed variant ordered rows without orderMismatch
In `sameview demo`, the `fixed` variant MUST verify `["#104", "#108"]` with empty diff arrays and `orderMismatch: false`.

#### Scenario: Offline demo asserts fixed variant ordered rows
- **WHEN** `sameview demo` runs the bundled `fixed` variant
- **THEN** it verifies `missingIds: []`, `extraIds: []`, and `orderMismatch: false`

### Requirement: Offline demo verifies broken variant assignee mismatch
In `sameview demo`, the `broken` variant MUST verify `assignee` mismatch showing `"priya" -> "anyone"`.

#### Scenario: Offline demo asserts broken variant assignee drift
- **WHEN** `sameview demo` runs the bundled `broken` variant
- **THEN** it verifies `assignee` `senderValue: "priya"` and `recipientValue: "anyone"`

### Requirement: Offline demo verifies broken variant five extra rows
In `sameview demo`, the `broken` variant MUST verify `extraIds: ["#102", "#111", "#114", "#119", "#122"]` with `orderMismatch: false`.

#### Scenario: Offline demo asserts broken variant extraIds diff
- **WHEN** `sameview demo` runs the bundled `broken` variant
- **THEN** it verifies `extraIds: ["#102", "#111", "#114", "#119", "#122"]` and `orderMismatch: false`

### Requirement: Offline demo verifies deceptive-substitute matched assignee
In `sameview demo`, `deceptive-substitute` MUST verify all declared controls matched cleanly (`assignee`: `"priya"`).

#### Scenario: Offline demo asserts deceptive-substitute matched assignee control
- **WHEN** `sameview demo` runs the bundled `deceptive-substitute` variant
- **THEN** it verifies `assignee` `matched: true` with `"priya"`

### Requirement: Offline demo verifies deceptive-substitute swapped row diff
In `sameview demo`, `deceptive-substitute` MUST report `MISMATCH` with `missingIds: ["#108"]` and `extraIds: ["#119"]`.

#### Scenario: Offline demo asserts deceptive-substitute swap ID diff
- **WHEN** `sameview demo` runs the bundled `deceptive-substitute` variant
- **THEN** it verifies `missingIds: ["#108"]` and `extraIds: ["#119"]`

### Requirement: Offline demo verifies deceptive-unfiltered matched assignee
In `sameview demo`, `deceptive-unfiltered` MUST verify all declared controls matched (`assignee`: `"priya"`).

#### Scenario: Offline demo asserts deceptive-unfiltered matched assignee
- **WHEN** `sameview demo` runs the bundled `deceptive-unfiltered` variant
- **THEN** it verifies `assignee` `matched: true` with `"priya"`

### Requirement: Offline demo verifies deceptive-unfiltered five extra rows
In `sameview demo`, `deceptive-unfiltered` MUST report `MISMATCH` with `missingIds: []` and five extra rows.

#### Scenario: Offline demo asserts deceptive-unfiltered five-extra row diff
- **WHEN** `sameview demo` runs the bundled `deceptive-unfiltered` variant
- **THEN** it verifies `missingIds: []` and `extraIds: ["#102", "#111", "#114", "#119", "#122"]`

### Requirement: Offline sameview demo omits reloadDiagnostic on non-reload variants
In `sameview demo` after Stage `3.3`, non-reload variants (`fixed`, `broken`, `deceptive-substitute`, `deceptive-unfiltered`) MUST omit `reloadDiagnostic` completely.

#### Scenario: Offline demo omits reloadDiagnostic across non-reload variants
- **WHEN** `sameview demo` inspects output across the four non-reload variants (`fixed`, `broken`, `deceptive-substitute`, `deceptive-unfiltered`)
- **THEN** all four variants omit `reloadDiagnostic` cleanly

### Requirement: Offline sameview demo reports storage-illusion reload diagnosis
In `sameview demo` after Stage `3.3`, the `storage-illusion` variant MUST emit `reloadDiagnostic` reporting `reloadVerdict: "PASS"` and `storageIllusionSuspected: true`.

#### Scenario: Offline demo reports storageIllusionSuspected true on storage-illusion
- **WHEN** `sameview demo` executes the `storage-illusion` variant after Stage `3.3`
- **THEN** `reloadDiagnostic` asserts `reloadVerdict: "PASS"` with `storageIllusionSuspected: true`

### Requirement: Offline sameview demo asserts lowercase raw select values across variants
Across Decision 1 variants, `sameview demo` MUST verify lowercase raw `<select data-testid="assignee-select">` values matching `"priya"` and `"anyone"`.

#### Scenario: Offline demo verifies lowercase raw select values on fixed and broken variants
- **WHEN** `sameview demo` inspects raw `<select data-testid="assignee-select">` values on `fixed` and `broken` recipients
- **THEN** `fixed` asserts `"priya"` and `broken` asserts `"anyone"` cleanly

### Requirement: Offline sameview demo asserts title-case assignee-chip label across variants
Across Decision 1 variants, `sameview demo` MUST verify `[data-testid="assignee-chip"]` `data-chip-label` presentation text matching `"Priya"` and `"Anyone"`.

#### Scenario: Offline demo verifies title-case data-chip-label on fixed and broken variants
- **WHEN** `sameview demo` inspects `[data-testid="assignee-chip"]` `data-chip-label` attributes on `fixed` and `broken` recipients
- **THEN** `fixed` asserts `"Priya"` and `broken` asserts `"Anyone"` cleanly

### Requirement: Direct storage-illusion recipient=clean link renders all seven unfiltered issues
In `apps/demo`, opening `?mode=storage-illusion&recipient=clean` MUST render all seven unfiltered seeded issues (`[#102, #104, #108, #111, #114, #119, #122]`).

#### Scenario: Opening recipient=clean renders all seven unfiltered issues
- **WHEN** a browser navigates directly to `?mode=storage-illusion&recipient=clean` in `apps/demo`
- **THEN** the rendered recipient view displays all seven issues `[#102, #104, #108, #111, #114, #119, #122]`

### Requirement: Direct storage-illusion recipient=clean link performs zero sender localStorage reads
In `apps/demo`, opening `?mode=storage-illusion&recipient=clean` MUST perform zero reads from sender `localStorage`.

#### Scenario: Opening recipient=clean performs zero localStorage.getItem calls
- **WHEN** an instrumented browser intercepts `localStorage.getItem` across direct navigation to `?mode=storage-illusion&recipient=clean`
- **THEN** zero reads occur across page settlement

### Requirement: Direct storage-illusion recipient=clean link performs zero sender localStorage writes
In `apps/demo`, opening `?mode=storage-illusion&recipient=clean` MUST perform zero writes to sender `localStorage`.

#### Scenario: Opening recipient=clean performs zero localStorage.setItem calls
- **WHEN** an instrumented browser intercepts `localStorage.setItem` across direct navigation to `?mode=storage-illusion&recipient=clean`
- **THEN** zero writes occur across page settlement

### Requirement: Original storage-illusion tab reload restores priya select value
In `apps/demo`, reloading the original `storage-illusion` sender tab after opening `?recipient=clean` MUST restore `<select>` value `"priya"`.

#### Scenario: Sender tab reload after recipient=clean restores select value priya
- **WHEN** a user selects `"priya"` under `storage-illusion`, opens `?recipient=clean`, and reloads the original sender tab
- **THEN** `<select data-testid="assignee-select">` reports value `"priya"`

### Requirement: Original storage-illusion tab reload restores Priya chip label
In `apps/demo`, reloading the original `storage-illusion` sender tab after opening `?recipient=clean` MUST restore `[data-testid="assignee-chip"]` `data-chip-label` `"Priya"`.

#### Scenario: Sender tab reload after recipient=clean restores Priya chip label
- **WHEN** a user selects `"priya"` under `storage-illusion`, opens `?recipient=clean`, and reloads the original sender tab
- **THEN** `[data-testid="assignee-chip"]` reports `data-chip-label: "Priya"`

### Requirement: Original storage-illusion tab reload restores two filtered rows
In `apps/demo`, reloading the original `storage-illusion` sender tab after opening `?recipient=clean` MUST restore rows `["#104", "#108"]`.

#### Scenario: Sender tab reload after recipient=clean restores two filtered rows
- **WHEN** a user selects `"priya"` under `storage-illusion`, opens `?recipient=clean`, and reloads the original sender tab
- **THEN** visible rows on the reloaded sender tab equal `["#104", "#108"]`

### Requirement: Protected CI generates manifest before building apps/demo
Protected CI MUST finish candidate tarball checks and write `/ci-evidence/manifest.json` before invoking `next build`.

#### Scenario: Candidate evidence manifest exists before next build runs
- **WHEN** protected CI builds `apps/demo` for a candidate commit SHA
- **THEN** tarball artifact generation and `public/ci-evidence/manifest.json` complete strictly prior to `next build`

### Requirement: Staged CiEvidenceManifestV1 binds commitSha to NEXT_PUBLIC_EXPECTED_COMMIT_SHA
Staged `CiEvidenceManifestV1` MUST record `commitSha` matching `NEXT_PUBLIC_EXPECTED_COMMIT_SHA`.

#### Scenario: Staged CiEvidenceManifestV1 matches candidate NEXT_PUBLIC_EXPECTED_COMMIT_SHA
- **WHEN** staged `public/ci-evidence/manifest.json` is parsed after CI generation
- **THEN** `manifest.commitSha` equals `NEXT_PUBLIC_EXPECTED_COMMIT_SHA`

### Requirement: Staged CiEvidenceManifestV1 binds fixtureVersion to NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION
Staged `CiEvidenceManifestV1` MUST record `fixtureVersion` matching `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`.

#### Scenario: Staged CiEvidenceManifestV1 matches pinned NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION
- **WHEN** staged `public/ci-evidence/manifest.json` is parsed after CI generation
- **THEN** `manifest.fixtureVersion` equals `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`

### Requirement: Staged CiEvidenceManifestV1 binds closed 5-variant key set
Staged `CiEvidenceManifestV1.variants` MUST contain strictly the five closed `DemoVariant` keys.

#### Scenario: Staged CiEvidenceManifestV1 defines strictly the five closed variant keys
- **WHEN** keys of `manifest.variants` are enumerated from staged `public/ci-evidence/manifest.json`
- **THEN** keys equal `["fixed", "broken", "deceptive-substitute", "deceptive-unfiltered", "storage-illusion"]`

### Requirement: Staged CiEvidenceManifestV1 binds enclosing-key artifact paths
Each entry in `CiEvidenceManifestV1.variants` MUST bind `reportJsonPath` and `screenshotPath` strictly to its enclosing variant key.

#### Scenario: Staged CiEvidenceManifestV1 entries match variant-key artifact paths
- **WHEN** staged `public/ci-evidence/manifest.json` variant paths are validated
- **THEN** every entry sets `/ci-evidence/reports/<key>.json` and `/ci-evidence/screenshots/<key>.png`

### Requirement: Staged CiEvidenceManifestV1 binds expectedVerdict per variant
Each entry in `CiEvidenceManifestV1.variants` MUST bind `expectedVerdict` matching Decision 1 (`PASS` on `fixed`, `MISMATCH` on the four bug variants).

#### Scenario: Staged CiEvidenceManifestV1 binds expectedVerdict per variant key
- **WHEN** staged `public/ci-evidence/manifest.json` expected verdicts are inspected
- **THEN** `fixed` declares `"PASS"` and the four bug variants declare `"MISMATCH"`

### Requirement: Staged CiEvidenceManifestV1 binds 64-hex SHA-256 digests per artifact
Staged `CiEvidenceManifestV1` MUST record matching 64-hex SHA-256 digests (`reportSha256`, `screenshotSha256`) for every variant artifact.

#### Scenario: Manifest digests match exact staged JSON and PNG artifact bytes
- **WHEN** each staged JSON and PNG file under `public/ci-evidence/` is hashed with SHA-256
- **THEN** every computed digest equals its manifest `reportSha256` or `screenshotSha256` entry

### Requirement: Evidence viewer grants verified badge after positive manifest and artifact checks pass
Under `demo-ci-positive-valid`, the `apps/demo` evidence viewer MUST grant the verified CI badge when manifest, schema, verdict, Decision 1 provenance, and decoded PNG checks succeed.

#### Scenario: Valid positive manifest and candidate artifacts render verified badge in viewer DOM
- **WHEN** the `apps/demo` viewer loads valid candidate `/ci-evidence/manifest.json` alongside verified JSON and PNG bytes
- **THEN** the viewer displays the verified CI Evidence badge in the DOM

### Requirement: Evidence viewer displays all five verified variant summaries
Under `demo-ci-positive-valid`, the `apps/demo` viewer MUST display all five verified report summaries from parsed `FidelityReportV1` JSON.

#### Scenario: Viewer renders all five verified report summaries after validation
- **WHEN** the `apps/demo` viewer completes verification under `demo-ci-positive-valid`
- **THEN** all five verified variant summaries render in the viewer DOM

### Requirement: Evidence viewer decodes verified PNG bytes ahead of verified badge grant
Under `demo-ci-positive-valid`, the `apps/demo` evidence viewer MUST decode verified PNG bytes cleanly before granting the verified badge.

#### Scenario: Viewer decodes verified PNG bytes before badge grant
- **WHEN** the `apps/demo` viewer fetches verified PNG bytes under `demo-ci-positive-valid`
- **THEN** PNG signature and decoding via `createImageBitmap` succeed ahead of verified badge grant

### Requirement: Evidence viewer renders verified screenshots via Blob ObjectURL
Under `demo-ci-positive-valid`, the `apps/demo` evidence viewer MUST render screenshots strictly via `Blob` ObjectURL from the already-verified PNG bytes without refetching `<img>`.

#### Scenario: Viewer renders verified PNG screenshots from Blob ObjectURL without refetches
- **WHEN** decoded PNG screenshots render inside the `apps/demo` viewer
- **THEN** every `<img>` `src` uses a `blob:` ObjectURL with zero secondary network requests

### Requirement: Evidence viewer refuses verified badge on mismatched commitSha
The `apps/demo` viewer MUST refuse the verified CI badge whenever `manifest.commitSha !== NEXT_PUBLIC_EXPECTED_COMMIT_SHA`.

#### Scenario: Viewer refuses verified badge on stale commitSha
- **WHEN** `cli-oracle` mounts `demo-ci-bad-sha` whose `commitSha` differs from `NEXT_PUBLIC_EXPECTED_COMMIT_SHA`
- **THEN** the viewer keeps the verified CI badge absent cleanly (`runner exit 0`)

### Requirement: Evidence viewer displays commit-SHA mismatch error cleanly
When `manifest.commitSha` mismatches `NEXT_PUBLIC_EXPECTED_COMMIT_SHA`, the `apps/demo` viewer MUST render an explicit commit-SHA mismatch error.

#### Scenario: Viewer displays explicit error on stale commitSha
- **WHEN** `cli-oracle` mounts `demo-ci-bad-sha` whose `commitSha` differs from `NEXT_PUBLIC_EXPECTED_COMMIT_SHA`
- **THEN** the viewer displays an explicit commit-SHA mismatch error (`runner exit 0`)

### Requirement: Evidence viewer refuses verified badge on mismatched fixtureVersion
The `apps/demo` viewer MUST refuse the verified CI badge whenever `manifest.fixtureVersion !== NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`.

#### Scenario: Viewer refuses verified badge on wrong fixtureVersion
- **WHEN** tests mount a manifest whose `fixtureVersion` disagrees with `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`
- **THEN** the viewer keeps the verified CI badge absent cleanly (`runner exit 0`)

### Requirement: Evidence viewer displays fixture-version mismatch error cleanly
When `manifest.fixtureVersion` mismatches `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`, the `apps/demo` viewer MUST render a fixture-version mismatch error.

#### Scenario: Viewer displays explicit error on wrong fixtureVersion
- **WHEN** tests mount a manifest whose `fixtureVersion` disagrees with `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION`
- **THEN** the viewer displays a fixture-version mismatch error (`runner exit 0`)

### Requirement: Evidence viewer fails closed on unrecognized closed variant key in manifest
The `apps/demo` viewer MUST reject `/ci-evidence/manifest.json` whenever `manifest.variants` includes any key outside the five closed `DemoVariant` keys.

#### Scenario: Viewer rejects demo-ci-wrong-variant manifest carrying invalid closed variant key
- **WHEN** `cli-oracle` mounts the `demo-ci-wrong-variant` manifest introducing unrecognized variant key `"unknown-variant"`
- **THEN** the viewer refuses the verified badge cleanly (`runner exit 0`)

### Requirement: Evidence viewer fails closed when any closed variant key is omitted from manifest
The `apps/demo` viewer MUST reject `/ci-evidence/manifest.json` whenever `manifest.variants` omits any of the five closed `DemoVariant` keys.

#### Scenario: Viewer rejects manifest omitting storage-illusion variant key
- **WHEN** focused tests mount a manifest defining only four variant keys while omitting `"storage-illusion"`
- **THEN** the viewer refuses the verified badge cleanly (`runner exit 0`)

### Requirement: Evidence viewer fails closed on tampered variant reportJsonPath bindings
The `apps/demo` viewer MUST reject `/ci-evidence/manifest.json` whenever an enclosing variant key fails `reportJsonPath` binding (`^/ci-evidence/reports/<variant>\.json$`).

#### Scenario: Viewer rejects manifest with cross-variant reportJsonPath binding
- **WHEN** focused tests mount a tampered manifest pointing `broken.reportJsonPath` to `/ci-evidence/reports/fixed.json`
- **THEN** the viewer refuses the verified badge cleanly (`runner exit 0`)

### Requirement: Evidence viewer fails closed on tampered variant screenshotPath bindings
The `apps/demo` viewer MUST reject `/ci-evidence/manifest.json` whenever an enclosing variant key fails `screenshotPath` binding (`^/ci-evidence/screenshots/<variant>\.png$`).

#### Scenario: Viewer rejects manifest with cross-variant screenshotPath binding
- **WHEN** focused tests mount a tampered manifest pointing `broken.screenshotPath` to `/ci-evidence/screenshots/fixed.png`
- **THEN** the viewer refuses the verified badge cleanly (`runner exit 0`)

### Requirement: Evidence viewer fails closed on variant expectedVerdict disagreement
The `apps/demo` viewer MUST reject `/ci-evidence/manifest.json` whenever an enclosing variant entry declares an `expectedVerdict` forbidden for that closed variant key.

#### Scenario: Viewer rejects manifest binding variant broken to expectedVerdict PASS
- **WHEN** focused tests mount a manifest declaring `broken.expectedVerdict: "PASS"`
- **THEN** the viewer refuses the verified badge cleanly (`runner exit 0`)

### Requirement: Evidence viewer aborts HTTP redirect on manifest fetch via redirect error mode
Fetching `/ci-evidence/manifest.json` MUST use `{ redirect: "error", cache: "no-store" }` so HTTP `3xx` redirects abort ahead of manifest parsing.

#### Scenario: Viewer rejects HTTP 302 manifest redirect before parsing body
- **WHEN** `/ci-evidence/manifest.json` responds HTTP `302` during viewer initialization
- **THEN** `fetch(..., { redirect: "error" })` aborts the redirect and renders an explicit fetch failure

### Requirement: Evidence viewer aborts HTTP redirect on artifact fetch via redirect error mode
Fetching any referenced report or screenshot artifact MUST use `{ redirect: "error", cache: "no-store" }` so HTTP `3xx` redirects abort before loading artifact bytes.

#### Scenario: Viewer rejects HTTP 302 artifact redirect before loading body
- **WHEN** an evidence artifact endpoint responds HTTP `302` during viewer verification
- **THEN** `fetch(..., { redirect: "error" })` aborts the redirect and displays an explicit fetch failure

### Requirement: Evidence viewer fails closed on WebCrypto SHA-256 report JSON byte mismatch
The `apps/demo` viewer MUST recompute WebCrypto SHA-256 over fetched report JSON bytes and fail closed on any digest mismatch.

#### Scenario: Viewer rejects corrupted report JSON bytes mismatching manifest reportSha256
- **WHEN** fetched `/ci-evidence/reports/fixed.json` differs by one byte from manifest `reportSha256`
- **THEN** the viewer refuses verified rendering and displays an explicit SHA-256 mismatch error

### Requirement: Evidence viewer fails closed on WebCrypto SHA-256 screenshot PNG byte mismatch
The `apps/demo` viewer MUST recompute WebCrypto SHA-256 over fetched screenshot PNG bytes and fail closed on any digest mismatch.

#### Scenario: Viewer rejects corrupted PNG screenshot bytes mismatching manifest screenshotSha256
- **WHEN** fetched `/ci-evidence/screenshots/fixed.png` differs by one byte from manifest `screenshotSha256`
- **THEN** the viewer refuses verified rendering and renders an explicit screenshot SHA-256 error

### Requirement: Evidence viewer fails closed on digest-valid malformed FidelityReportV1 JSON
The `apps/demo` viewer MUST reject any fetched report failing full closed `parseFidelityReportV1` schema validation even when paths and SHA-256 byte digests match.

#### Scenario: Viewer rejects digest-valid JSON missing mandatory FidelityReportV1 fields
- **WHEN** `malformed-report-schema` serves `{ "schemaVersion": "1.0", "verdict": "MISMATCH" }` with valid matching SHA-256 digest
- **THEN** `parseFidelityReportV1` fails closed before rendering and displays a schema-validation error

### Requirement: Evidence viewer fails closed when SHA-256-verified report verdict disagrees with variant key
The `apps/demo` viewer MUST reject valid parsed reports whose `verdict` disagrees with `entry.expectedVerdict` even when schema and SHA-256 byte digests match.

#### Scenario: Viewer rejects valid full JSON report whose parsed verdict disagrees
- **WHEN** `wrong-parsed-verdict` serves a complete valid `"PASS"` report with matching SHA-256 under `"deceptive-substitute"` (`expectedVerdict: "MISMATCH"`)
- **THEN** the viewer refuses the verified badge and displays a parsed-verdict mismatch error

### Requirement: verifyVariantReport accepts valid storage-illusion signature
`verifyVariantReport` MUST accept `storage-illusion` reports carrying `"priya"` -> `"anyone"` (`matched: false`), five extra rows, and `reloadVerdict: "PASS"`.

#### Scenario: Viewer grants verified badge on valid storage-illusion Decision 1 report
- **WHEN** `demo-ci-positive-valid` validates `storage-illusion` carrying `"priya" -> "anyone"` (`matched: false`), 5 extras, and `reloadVerdict: "PASS"`
- **THEN** `verifyVariantReport("storage-illusion", parsedReport)` succeeds cleanly

### Requirement: verifyVariantReport rejects wrong-variant MISMATCH report with mismatched controls
`verifyVariantReport` MUST reject SHA-256-valid `MISMATCH` reports whose control diffs disagree with the target variant.

#### Scenario: Viewer rejects broken control drift staged under deceptive-substitute
- **WHEN** `broken` report JSON with mismatched `assignee` (`"priya" -> "anyone"`) is staged with valid SHA-256 under `deceptive-substitute`
- **THEN** `verifyVariantReport` rejects the control diff mismatch cleanly without granting the badge

### Requirement: verifyVariantReport rejects wrong-IDs payload under deceptive-unfiltered
`verifyVariantReport` MUST verify pinned Decision 1 IDs on `deceptive-unfiltered` (`missingIds: []`, `extraIds: ["#102","#111","#114","#119","#122"]`).

#### Scenario: Viewer rejects wrong-IDs MISMATCH payload staged under deceptive-unfiltered
- **WHEN** a digest-valid `MISMATCH` report under `deceptive-unfiltered` alters `extraIds` to distinct IDs
- **THEN** `verifyVariantReport` rejects the ID mismatch and refuses the verified badge cleanly

### Requirement: Evidence viewer rejects digest-valid non-PNG screenshot bytes
When a fetched screenshot matches manifest `screenshotSha256` yet fails PNG signature/decoding, the `apps/demo` viewer MUST refuse the verified badge.

#### Scenario: Viewer rejects digest-valid corrupt PNG bytes cleanly
- **WHEN** server serves non-PNG bytes whose SHA-256 matches `screenshotSha256` under `fixed`
- **THEN** PNG decoding fails cleanly and the viewer refuses the verified badge

### Requirement: verifyVariantReport pins Decision 1 substitute IDs against swapped same-count reports
`verifyVariantReport` MUST verify pinned Decision 1 `missingIds` (`["#108"]`) and `extraIds` (`["#119"]`) on `deceptive-substitute` so unrelated single-row swaps fail closed.

#### Scenario: Viewer rejects deceptive-substitute payload carrying non-Decision-1 substitute IDs
- **WHEN** a tampered same-count substitute report carries `missingIds: ["#102"]` and `extraIds: ["#111"]` with valid SHA-256 under `deceptive-substitute`
- **THEN** `verifyVariantReport` detects non-Decision-1 row IDs and refuses the verified badge cleanly

### Requirement: verifyVariantReport requires PASS reloadDiagnostic strictly on storage-illusion
`verifyVariantReport` MUST require `reloadDiagnostic?.reloadVerdict === "PASS"` and `storageIllusionSuspected === true` on `storage-illusion`, rejecting omitted reload payloads.

#### Scenario: Viewer rejects non-reload MISMATCH report staged under storage-illusion
- **WHEN** `deceptive-unfiltered` report JSON lacking `reloadDiagnostic` is staged with valid SHA-256 under `storage-illusion`
- **THEN** `verifyVariantReport` detects absent `PASS` `reloadDiagnostic` and refuses the verified badge cleanly

### Requirement: Evidence viewer fails closed on HTTP 404 artifacts under intact valid manifest
Under an unchanged valid `/ci-evidence/manifest.json`, the `apps/demo` viewer MUST fail verification cleanly when a referenced artifact responds HTTP `404`.

#### Scenario: Viewer rejects HTTP 404 screenshot under intact manifest paths
- **WHEN** the server keeps valid `/ci-evidence/manifest.json` unchanged and responds `404` for `/ci-evidence/screenshots/deceptive-substitute.png`
- **THEN** the viewer refuses verified status and renders an explicit missing-artifact `404` error (`runner exit 0`)

### Requirement: Contributors add fixture bundles via add-fidelity-case skill without editing core code
Contributors MUST be able to author and verify new fixture corpus regression bundles strictly using `.agents/skills/add-fidelity-case` without modifying `packages/core`.

#### Scenario: Contributor adds fixture bundle cleanly without touching packages/core
- **WHEN** a contributor adds a new fixture regression case following `.agents/skills/add-fidelity-case`
- **THEN** fixture checks pass with zero modifications under `packages/core`
