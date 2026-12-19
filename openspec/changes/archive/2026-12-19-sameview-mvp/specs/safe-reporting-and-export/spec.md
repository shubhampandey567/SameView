# Spec Delta: Safe Reporting And Export

## Purpose

Defines default `public` affirmative reporting (`assignPublicControlKeys` source-only `re2js` `.matcher().find()` `denyPatterns`, count/partial-ID privacy, bare-delimiter & full-URL `redactPublicUrl`, context-safe encoders, piped closed IPC standalone specs), projected `ExportedSpecPayloadV1`, single-fd `configProofMode` loads, and Step A–D POSIX/Darwin/Linux/Windows ACL & under-lock `--export-spec` cleanup.

## ADDED Requirements

### Requirement: Pass-1 literal reservation prevents opaque fallback key collisions
When unapproved controls coexist with approved `"control-1"` labels, `assignPublicControlKeys` Pass 1 MUST reserve approved literal IDs ahead of Pass 2 numbering (`control-2` assigned cleanly).

#### Scenario: Literal control-1 reservation avoids opaque key collision cleanly
- **WHEN** Control 0 omits `publishableLabel` beside Control 1 declaring `{ id: "control-1", publishableLabel: true }`
- **THEN** Pass 1 reserves `"control-1"` first and Pass 2 assigns `"control-2"` to Control 0 across JSON, errors, and exports

### Requirement: Overlong source control labels or IDs fail closed in Pass 1 deny evaluation
Whenever a `publishableLabel: true` control's `id` or `label` exceeds `4096` characters, `assignPublicControlKeys` MUST fail closed ahead of Pass-1 literal reservation.

#### Scenario: Control label exceeding 4096 characters falls back to opaque control-N
- **WHEN** a control sets `publishableLabel: true` with a `4097`-character label
- **THEN** fail-closed deny evaluation blocks reservation and Pass 2 emits opaque `"control-1"`

### Requirement: Denied approved publishableLabel falls back to opaque key and label
Whenever a control declares `publishableLabel: true` yet `id` or `label` matches source `denyPatterns`, Pass 2 MUST emit `"control-N"` for both `key` and `label`.

#### Scenario: Approved label hitting denyPatterns emits opaque control-2 for key and label
- **WHEN** Control 0 sets `{ publishableLabel: true, label: "<denied-secret>" }` beside reserved `"control-1"`
- **THEN** Pass 1 refuses reservation and Pass 2 emits `"control-2"` for both `key` and `label` with zero denied text

### Requirement: Value publishable permission operates independently of denied label fallback
Even when a control label falls back to opaque `"control-N"`, clean control values matching `publishable` rules MUST remain publishable independently.

#### Scenario: Denied label beside approved clean publishable value retains value output
- **WHEN** Control 0 omits `publishableLabel` while allowing `publishable: { mode: "exact", allowedValues: ["priya"] }` on `"priya"`
- **THEN** output binds `"control-1"` key/label while preserving `"priya"` as public `senderValue` and `recipientValue`

### Requirement: Deny-free publishableLabel preserves literal key and label cleanly
Setting `publishableLabel: true` with zero `denyPatterns` matches on `id` and `label` MUST retain literal `key` and `label` regardless of control-value publication.

#### Scenario: Deny-free approved label keeps literal key and label
- **WHEN** a control declares `publishableLabel: true` with clean `id` and `label`
- **THEN** reports keep literal `key` and `label` verbatim

### Requirement: Omitted publishable redacts control values independently of label approval
Whenever `publishable !== true` on a control, public reports MUST emit `"[REDACTED]"` for control values even when `publishableLabel: true` keeps literal `label`.

#### Scenario: Approved label with omitted publishable emits redacted values
- **WHEN** a control sets `publishableLabel: true` while omitting `publishable`
- **THEN** `controlMap` emits `"[REDACTED]"` for both `senderValue` and `recipientValue`

### Requirement: Omitted publishableCount nulls numeric counts, ID arrays, and orderMismatch
Whenever `results.publishableCount !== true`, public reporting MUST set `senderCount`, `recipientCount`, `missingCount`, `extraCount`, all four ID arrays, and `orderMismatch` to `null`.

#### Scenario: Approved publishableIds with omitted publishableCount nulls counts, IDs, and orderMismatch
- **WHEN** `results` approves `publishableIds` yet omits `publishableCount`
- **THEN** `idDiff` sets all four counts, all four ID arrays, and `orderMismatch` to `null`

### Requirement: Suppressed idDiff fields append aggregate idDiff token in redactedFields
Whenever counts or row ID arrays are nulled to `null`, public reports MUST append the single aggregate `"idDiff"` label into `redactedFields`.

#### Scenario: Redacted idDiff appends idDiff aggregate token in redactedFields
- **WHEN** `results` suppresses `idDiff` counts or ID arrays cleanly
- **THEN** `redactedFields` includes aggregate `"idDiff"` without emitting raw counts or IDs

### Requirement: Partial row-ID approval retains counts while nulling all four public ID arrays
When `results.publishableCount === true` AND any observed sender or recipient row ID fails `results.publishableIds`, public output MUST retain counts while setting all four ID arrays to `null`.

#### Scenario: Partial publishableIds match under publishableCount true nulls all four ID arrays
- **WHEN** `results.publishableCount: true` pairs with `publishableIds: { mode: "exact", allowedIds: ["#104"] }` while rows observe `["#104", "#108"]`
- **THEN** `idDiff` preserves numeric counts (`2`) and sets `missingIds`, `extraIds`, `senderIds`, and `recipientIds` all to `null`

### Requirement: redactPublicUrl emits plaintext URLs passing canonical origin and all allowlists
When URL syntax is valid HTTP(S), credential-free, canonical-origin, `allowPaths`/`allowQueryParams`/`allowFragments` approved, and deny-free across decoded forms, `redactPublicUrl` MUST emit verbatim URL.

#### Scenario: Allowlisted fragment URL passes all redactPublicUrl gates cleanly
- **WHEN** canonical `https://app.example/issues?assignee=priya#lab` matches `allowPaths`, `allowQueryParams`, and `allowFragments` with zero deny hits
- **THEN** `redactPublicUrl` returns `"https://app.example/issues?assignee=priya#lab"` cleanly without redaction

### Requirement: redactPublicUrl catches percent-encoded full-URL denyPatterns after strict UTF-8 decode
`redactPublicUrl` MUST decode percent-encoded full URLs (`<= 4096`, rejecting invalid UTF-8 sequences) and return `null` whenever decoded URL text matches `denyPatterns`.

#### Scenario: Percent-encoded full URL matching decoded full-URL denyPattern nulls URL
- **WHEN** an allowlisted URL `/issues?assignee=pr%69ya` decodes to `/issues?assignee=priya` matching full-URL `denyPattern` `/issues\?assignee=priya`
- **THEN** full-URL strict decoding catches the match, `redactPublicUrl` returns `null`, and `redactedFields` adds that captured field

### Requirement: redactPublicUrl rejects bare trailing question-mark query delimiters cleanly
Even when `URL.search` getter returns empty string, `redactPublicUrl` MUST reject `rawQueryWithPrefix === "?"` (`null`) rather than leaking unapproved trailing delimiters.

#### Scenario: URL ending in bare trailing ? fails redactPublicUrl to null
- **WHEN** captured URL `/issues?` omits `allowQueryParams` or holds an empty trailing `?` delimiter
- **THEN** raw tail inspection detects bare `?`, returns `null`, and records the captured field in `redactedFields`

### Requirement: redactPublicUrl rejects empty double-ampersand query segments
`redactPublicUrl` MUST return `null` whenever raw query slicing detects an empty query segment (`"&&"` or trailing `"&"`).

#### Scenario: Query holding double ampersand fails redactPublicUrl to null
- **WHEN** captured URL `/issues?assignee=priya&&flag=1` reaches `redactPublicUrl`
- **THEN** affirmative query validation rejects the empty segment returning `null`

### Requirement: redactPublicUrl rejects value-less query segments lacking equals
`redactPublicUrl` MUST return `null` whenever a raw query segment contains no `"="`.

#### Scenario: Query segment lacking equals fails redactPublicUrl to null
- **WHEN** captured URL `/issues?assignee=priya&flag` reaches `redactPublicUrl`
- **THEN** affirmative query validation rejects the `=`-less segment returning `null`

### Requirement: redactPublicUrl rejects bare trailing hash fragment delimiters cleanly
Even when `URL.hash` getter returns empty string, `redactPublicUrl` MUST reject `rawFragmentWithPrefix === "#"` (`null`) in public disclosure.

#### Scenario: URL ending in bare trailing # fails redactPublicUrl to null
- **WHEN** captured URL `/issues?assignee=priya#` contains an empty trailing `#` delimiter
- **THEN** raw tail inspection rejects bare `#`, returns `null`, and appends the field to `redactedFields`

### Requirement: redactPublicUrl rejects query parameters missing own-property allowQueryParams keys
`redactPublicUrl` MUST check `Object.hasOwn(allowQueryParams ?? {}, k)` on every decoded query pair so prototype keys never approve URL disclosure.

#### Scenario: Query key named toString outside own allowQueryParams rejects to null
- **WHEN** a URL carries `?toString=x` under `allowQueryParams: { assignee: ["priya"] }`
- **THEN** `Object.hasOwn` fails `"toString"`, `redactPublicUrl` returns `null`, and zero query leak occurs

### Requirement: Percent-encoded query pairs hitting decoded key=value denyPatterns null URL cleanly
`redactPublicUrl` MUST evaluate explicit `k=v` strings (`decodedKvStrings.join("&")` and `?${decodedKvStrings.join("&")}` — never comma-joined arrays) against `denyPatterns`, returning `null` on matches.

#### Scenario: Percent-encoded query pair matching decoded key=value denyPattern nulls entire URL
- **WHEN** query parameter `?secret=t%6Fken` decodes to `"secret=token"` matching `denyPatterns` on `k=v` strings
- **THEN** decoded `k=v` inspection returns `null` adding that captured field to `redactedFields`

### Requirement: WHATWG formDecodedFullUrl catches plus-encoded query denyPatterns
`redactPublicUrl` MUST inspect `formDecodedFullUrl` (`+` -> space inside raw query segments) against `denyPatterns` (`<= 4096`).

#### Scenario: Plus-encoded allowlisted query matching denyPattern nulls URL
- **WHEN** URL `/issues?q=private+word` (`allowQueryParams` permitting `"private word"`) passes `formDecodedFullUrl` beside `/issues\?q=private word`
- **THEN** `formDecodedFullUrl` matches the deny pattern returning `null` cleanly

### Requirement: formDecodedFullUrl helper preserves double ampersands and valueless segments
`formDecodedFullUrl` MUST preserve raw `&` separators and value-less raw segments in place without collapsing syntax ahead of deny matching.

#### Scenario: formDecodedFullUrl helper retains && and valueless segments cleanly
- **WHEN** raw URL `/issues?q=private+word&&flag` passes the `formDecodedFullUrl` helper directly
- **THEN** output equals `"http://.../issues?q=private word&&flag"` cleanly

### Requirement: WHATWG formDecodedFullUrl keeps percent-encoded %2B distinct from space
Inside `formDecodedFullUrl`, `%2B` in raw query segments MUST decode to literal `"+"` rather than `" "` preventing false space matches while keeping `+` decoded to space.

#### Scenario: Query encoding %2B retains literal plus in formDecodedFullUrl
- **WHEN** URL `/issues?q=a%2Bb` passes `formDecodedFullUrl` beside space-matching `denyPattern` `/issues\?q=a b/`
- **THEN** `%2B` decodes to `"a+b"` rather than `"a b"` preserving allowlisted status cleanly

### Requirement: WHATWG formDecodedFullUrl preserves bare trailing ? for denyPatterns inspection
Even when `URL.search` is empty string, raw tail slicing MUST retain bare trailing `?` in `formDecodedFullUrl` for `denyPatterns` evaluation.

#### Scenario: Plus query ending with trailing ? matches formDecodedFullUrl denyPattern
- **WHEN** `/issues?q=a+b?` hits full-URL `denyPattern` `/issues\?q=a b\?`
- **THEN** raw tail slicing retains `?` in `formDecodedFullUrl`, matching the deny pattern and returning `null`

### Requirement: WHATWG formDecodedFullUrl preserves bare trailing # for denyPatterns inspection
Even when `URL.hash` is empty string, raw tail slicing MUST retain bare trailing `#` in `formDecodedFullUrl` for `denyPatterns` inspection.

#### Scenario: Plus query ending with trailing # matches formDecodedFullUrl denyPattern
- **WHEN** `/issues?q=a+b#` matches full-URL `denyPattern` `/issues\?q=a b#`
- **THEN** raw tail slicing retains `#` in `formDecodedFullUrl`, matching the deny pattern and returning `null`

### Requirement: HTML reporter constructs inert DOM text nodes for publishable strings
HTML diff reports MUST render publishable strings using DOM text nodes rather than HTML markup interpolation so tags never execute or inject nodes.

#### Scenario: Hostile HTML img payload in publishable label renders as literal text node
- **WHEN** a publishable fixture label includes `"<img src=x onerror=alert(1)>"`
- **THEN** the generated HTML report creates an inert text node with zero `<img>` elements or event handlers

### Requirement: SVG badge reporter replaces XML-1.0-disallowed control code points safely
Before entity escaping, SVG badge generation MUST replace XML-1.0-disallowed characters (`0x00–0x08`, `0x0B–0x0C`, `0x0E–0x1F`, lone surrogates, `0xFFFE`, `0xFFFF`) with `U+FFFD`.

#### Scenario: NUL and control characters in publishable label yield valid parseable SVG XML 1.0
- **WHEN** a publishable string contains ASCII `\u0000` and `\u0007` rendered into an SVG badge
- **THEN** forbidden control code points map to `U+FFFD` and strict XML 1.0 parsing succeeds cleanly

### Requirement: SVG reporter omits script tags inside static template
SVG badge generation MUST emit a static `<svg>` template completely free of `<script>` elements.

#### Scenario: Generated SVG contains zero script elements
- **WHEN** an SVG badge renders from any redacted `FidelityReportV1`
- **THEN** parsed SVG contains zero `<script>` nodes

### Requirement: SVG reporter omits inline event handler attributes
SVG badge generation MUST omit all inline `on*` event handler attributes across every template element.

#### Scenario: Generated SVG contains zero inline on* event attributes
- **WHEN** an SVG badge renders from any redacted `FidelityReportV1`
- **THEN** parsed SVG contains zero `on*` attributes on any node

### Requirement: SVG reporter applies XML entity escaping on quotes and angle brackets
SVG badge generation MUST XML-escape `&`, `<`, `>`, `"`, and `'` cleanly inside text and attribute positions.

#### Scenario: Hostile quotes and brackets escape cleanly in SVG badge XML
- **WHEN** a publishable fixture string containing `< > & " '` renders to SVG badge output
- **THEN** XML entity escaping renders literal inert text with valid XML parsing

### Requirement: SVG surrogate sanitization preserves valid astral characters
Unicode XML-1.0 sanitization MUST use code-point iteration so valid supplementary/astral characters survive intact alongside lone surrogate replacement.

#### Scenario: Valid astral emoji survives SVG sanitization while lone surrogate maps to U+FFFD
- **WHEN** SVG rendering processes a label pairing a valid astral emoji (`U+1F680`) with a lone UTF-16 surrogate
- **THEN** the valid astral character renders intact while the lone surrogate becomes `U+FFFD`

### Requirement: Markdown reporter suppresses bare autolinks on untrusted strings
Markdown reports MUST escape bare URL strings on publishable labels so recursive `marked.walkTokens` finds zero `link` tokens.

#### Scenario: Bare URL inside untrusted label emits zero nested link tokens
- **WHEN** `sec-context-xss-escape.json` sets valid `allowPaths: []` with `"https://evil.test | _Priya_"`
- **THEN** `marked.lexer` plus recursive `marked.walkTokens` finds zero `link` tokens in `report.md`

### Requirement: Markdown reporter escapes explicit Markdown links on untrusted strings
Markdown reports MUST escape explicit `[text](url)` Markdown link syntax on publishable labels so recursive `marked.walkTokens` finds zero `link` tokens.

#### Scenario: Explicit Markdown link inside untrusted label emits zero nested link tokens
- **WHEN** `sec-context-xss-escape.json` sets `allowPaths: []` with `"[click](https://evil.test) | _Priya_"`
- **THEN** `marked.lexer` plus recursive `marked.walkTokens` finds zero `link` tokens in `report.md`

### Requirement: Markdown reporter escapes Markdown image syntax across recursive AST tokens
Markdown reports MUST escape untrusted `![alt](url)` image syntax so recursive `marked.walkTokens` visits zero `image` tokens.

#### Scenario: Untrusted Markdown image payload emits zero recursive image tokens
- **WHEN** a publishable label carries `"![x](https://evil.test/track.png)"`
- **THEN** `marked.lexer` plus recursive `marked.walkTokens` finds zero `image` tokens across `report.md`

### Requirement: Markdown reporter escapes raw HTML tags across recursive AST tokens
Markdown reports MUST escape raw HTML markup in publishable strings so recursive `marked.walkTokens` visits zero `html` AST tokens.

#### Scenario: Canonical XSS fixture raw img tag emits zero nested html tokens in Markdown AST
- **WHEN** `sec-context-xss-escape.json` sets `allowPaths: []` on `demo-broken` with label `"https://evil.test [click](https://evil.test)<img src=x> | _Priya_"`
- **THEN** `marked.lexer` plus recursive `marked.walkTokens` finds zero `html` tokens across `report.md` preserving literal text cleanly (`exit 1`)

### Requirement: Markdown reporter emits clickable links for redactPublicUrl-approved URLs
When `requestedUrl` or `settledUrl` passes `redactPublicUrl`, Markdown reports MUST render a valid clickable Markdown `link` node targeting that validated `http(s)` destination.

#### Scenario: Policy-approved URL emits verified Markdown link token in AST
- **WHEN** `demo-fixed.json` approves `allowPaths: ["/issues"]` and `allowQueryParams: { assignee: ["priya"] }` in a Markdown report
- **THEN** `marked.walkTokens` observes clickable `link` tokens matching the approved `http(s)` URLs cleanly

### Requirement: Markdown reporter omits Markdown links when URLs redact to null
When `redactPublicUrl` returns `null`, Markdown reports MUST emit plain withheld text with zero `link` nodes pointing to the unallowlisted URL.

#### Scenario: Redacted requestedUrl emits zero link tokens for unallowlisted URL
- **WHEN** `requestedUrl` fails `redactPublicUrl` (`null`) in a Markdown report run
- **THEN** recursive `marked.walkTokens` confirms zero `link` nodes exist for that unallowlisted destination

### Requirement: Sentinel Playwright project disables traces
The dedicated Sentinel Playwright project MUST configure `trace: "off"` emitting zero trace zip archives into `test-results/`.

#### Scenario: Failing Sentinel run writes zero trace files into test-results
- **WHEN** Sentinel fails a `MISMATCH` check seeded with runtime sentinels
- **THEN** `test-results/` contains zero `.zip` trace archives

### Requirement: Sentinel Playwright project disables screenshots
The dedicated Sentinel Playwright project MUST configure `screenshot: "off"` emitting zero screenshot PNGs into `test-results/`.

#### Scenario: Failing Sentinel run writes zero screenshot PNG files
- **WHEN** Sentinel fails a `MISMATCH` check seeded with runtime sentinels
- **THEN** `test-results/` contains zero PNG screenshots

### Requirement: Sentinel Playwright project disables video recordings
The dedicated Sentinel Playwright project MUST configure `video: "off"` emitting zero video files into `test-results/`.

#### Scenario: Failing Sentinel run writes zero video recordings
- **WHEN** Sentinel fails a `MISMATCH` check seeded with runtime sentinels
- **THEN** `test-results/` contains zero WebM video recordings

### Requirement: Sentinel Playwright project emits zero per-test attachment directories
The dedicated Sentinel Playwright project MUST omit creating per-test output folders inside `test-results/` on failures.

#### Scenario: Failing Sentinel run creates zero per-test folders in test-results
- **WHEN** Sentinel fails a `MISMATCH` check seeded with runtime sentinels
- **THEN** `test-results/` contains zero per-test attachment directories

### Requirement: Sentinel Playwright project prevents sentinel leakage inside Playwright metadata
A failing sentinel-seeded Sentinel Playwright run MUST keep `.last-run.json` and runner logs free of runtime sentinel tokens.

#### Scenario: Sentinel run produces zero sentinel bytes in .last-run.json
- **WHEN** Sentinel fails on a sentinel-seeded page and writes Playwright status files
- **THEN** `.last-run.json` contains zero sentinel token substrings cleanly

### Requirement: Sentinel CI JSON report omits private sentinels, control IDs, and policy strings
Under v1 default public redaction, CLI JSON reports MUST omit all runtime sentinels, private URL credentials, unapproved `control.id` values, and redacted policy patterns.

#### Scenario: Sentinel-seeded MISMATCH JSON output omits all private sentinel tokens
- **WHEN** cold CLI `sameview check sec-sentinel-errors-reports.json --json` runs on `demo-broken` seeded with sentinels in storage, URL, and unapproved `control.id`
- **THEN** stdout JSON contains zero sentinel or `PublicSafePolicy` substrings (`exit 1`)

### Requirement: Sentinel CI stderr omits private sentinels and redacted policy strings
On failing sentinel-seeded CLI runs, stderr output MUST omit all runtime sentinels, private URLs, and policy names cleanly.

#### Scenario: Failing Sentinel run with stderr report emits zero sentinel tokens to stderr
- **WHEN** a sentinel-seeded CLI invocation encounters a post-run stderr failure
- **THEN** emitted `EXPORT_FAILED` / `REPORT_FAILED` lines contain zero sentinel substrings or raw secrets

### Requirement: Standalone .spec.ts disables parent runner traces via top-level test.use
Emitted `.spec.ts` files MUST set `trace: "off"` via top-level `test.use(...)` overriding consumer project tracing settings.

#### Scenario: Consumer suite with trace on runs exported .spec.ts with zero trace files
- **WHEN** a consumer Playwright project sets `trace: "on"` globally and executes an exported failing `.spec.ts`
- **THEN** file-top `test.use` prevents trace `.zip` retention cleanly

### Requirement: Standalone .spec.ts disables parent runner screenshots via top-level test.use
Emitted `.spec.ts` files MUST set `screenshot: "off"` via top-level `test.use(...)` overriding consumer screenshot settings.

#### Scenario: Consumer suite with screenshot on runs exported .spec.ts with zero PNG artifacts
- **WHEN** a consumer Playwright project sets `screenshot: "on"` globally and executes an exported failing `.spec.ts`
- **THEN** file-top `test.use` emits zero screenshot PNG files

### Requirement: Standalone .spec.ts disables parent runner video via top-level test.use
Emitted `.spec.ts` files MUST set `video: "off"` via top-level `test.use(...)` overriding consumer video settings.

#### Scenario: Consumer suite with video on runs exported .spec.ts with zero WebM artifacts
- **WHEN** a consumer Playwright project sets `video: "on"` globally and executes an exported failing `.spec.ts`
- **THEN** file-top `test.use` emits zero video WebM files

### Requirement: Standalone .spec.ts pipes stdio framing and discards child stderr cleanly
Generated `.spec.ts` MUST spawn its isolated controller with `stdio: ["pipe", "pipe", "pipe"]` (`<= 1 MiB` framed JSON) and discard child `stderr` without leaking subprocess text.

#### Scenario: Oversized or malformed standalone IPC frame maps cleanly to navigation_failed
- **WHEN** the standalone child controller emits a `> 1 MiB` IPC frame while writing sentinels to stderr
- **THEN** parent rejects the frame cleanly with closed `navigation_failed` leaking zero raw stderr

### Requirement: Standalone controller timeout terminates child process tree, scrubs stderr, and awaits exit
When a standalone child runner hangs past `subprocessTimeoutMs`, the parent `.spec.ts` controller MUST kill the entire child tree, await exit confirmation, scrub stderr sentinels, and emit `navigation_failed`.

#### Scenario: Timed-out standalone child process tree confirms descendant exit suppressing stderr
- **WHEN** the standalone child controller hangs past `subprocessTimeoutMs` after writing a stderr sentinel
- **THEN** parent kills the child tree, confirms exit of all descendants, emits `navigation_failed`, and emits zero raw child stderr

### Requirement: Standalone controller crash scrubs stderr, awaits exit, and validates result
When a standalone child runner crashes or exits prematurely with raw `stderr`, parent MUST await descendant exit confirmation, scrub `stderr`, and emit closed `navigation_failed`.

#### Scenario: Crashed standalone child with stderr sentinel confirms exit and emits navigation_failed
- **WHEN** the standalone child controller writes a distinct stderr sentinel and crashes ahead of IPC frame completion
- **THEN** parent confirms exit of all descendants, emits closed `FAIL` (`navigation_failed`), and leaks zero raw child stderr strings

### Requirement: Standalone IPC emits closed Core-vetted approvedObservedIds on approved regressions
For rows present in export-time `approvedObservedIds`, `StandaloneIpcResultV1` MUST emit closed `missingIds` and `extraIds` cleanly without leaking runtime strings.

#### Scenario: Exported deceptive-substitute spec emits vetted missingIds and extraIds over closed IPC
- **WHEN** `export-cold-mismatch-consumer` runs `.spec.ts` exported from `demo-deceptive-substitute` (`approvedObservedIds: ["#104","#108","#119"]`)
- **THEN** `StandaloneIpcResultV1` emits `status: "FAIL"`, `missingIds: ["#108"]`, `extraIds: ["#119"]` (`exit 1`)

### Requirement: Standalone IPC suppresses novel unvetted live extra IDs to null and value_mismatch
Whenever runtime rows include any unexpected ID absent from `approvedObservedIds`, `StandaloneIpcResultV1` MUST set `missingIds: null`, `extraIds: null`, and `reason: "value_mismatch"`.

#### Scenario: Novel unvetted runtime extra ID inside standalone export emits null IDs and value_mismatch
- **WHEN** an exported `.spec.ts` runs against a live build returning a novel ID absent from export-time `approvedObservedIds`
- **THEN** `StandaloneIpcResultV1` emits `status: "FAIL"`, `reason: "value_mismatch"`, `missingIds: null`, `extraIds: null`, and zero raw Chromium/DOM strings

### Requirement: Standalone IPC omits unexpected live control values from controlDiagnostics
Whenever a standalone control value mismatches expectations, `controlDiagnostics` MUST emit strictly `{ key, label, matched: false }` (`control_mismatch`) with zero raw runtime values.

#### Scenario: Regressed assignee select in standalone export emits matched false without live value
- **WHEN** an exported `demo-fixed` spec runs against the `broken` build whose recipient resets `"anyone"`
- **THEN** `StandaloneIpcResultV1` emits `reason: "control_mismatch"` and `{ key: "assignee", label: "Assignee", matched: false }` omitting `"anyone"`

### Requirement: Projected approvedReplayUrl undergoes final redactPublicUrl and denyPatterns re-check
After stripping `benignIgnoredQueryParams`, `exportAvailable` MUST re-verify `redactPublicUrl(projectedUrl)` and `!matchesDeny(projectedUrl)`, withholding export as `unallowlisted_url` if denied.

#### Scenario: Stripping benign query param exposing cross-param deny hit sets unallowlisted_url
- **WHEN** removing `{ name: "page", value: "1" }` from sender URL causes the projected string to match `denyPatterns`
- **THEN** final projection re-check sets `exportAvailable: false` and `exportUnavailableReason: "unallowlisted_url"`

### Requirement: Projected approvedReplayUrl validates against exported standalone routePattern
Before granting `exportAvailable: true`, `exportSpec` MUST validate `projectedApprovedReplayUrl` against exported `routePattern` (`RE2JS.matches`), withholding as `unallowlisted_url` if invalid.

#### Scenario: Stripping required page=1 query parameter failing routePattern sets unallowlisted_url
- **WHEN** removing benign `{ name: "page", value: "1" }` produces a projected URL that fails exported `routePattern` on the same build
- **THEN** route-grammar revalidation sets `exportAvailable: false` and `exportUnavailableReason: "unallowlisted_url"` cleanly

### Requirement: Projected approvedReplayUrl validates against declared exported hashRoutePattern
When `hashRoutePattern` is declared, `exportSpec` MUST validate `projectedApprovedReplayUrl`'s stripped `#fragment` against `hashRoutePattern`, withholding as `unallowlisted_url` if unmatched.

#### Scenario: Projected URL fragment failing hashRoutePattern sets unallowlisted_url
- **WHEN** a declared `hashRoutePattern` rejects the final projected fragment string
- **THEN** fragment-grammar revalidation sets `exportAvailable: false` (`exportUnavailableReason: "unallowlisted_url"`) cleanly

### Requirement: Export eligibility enforces origin parity between sender and recipient
Before granting `exportAvailable: true`, `exportSpec` MUST withhold export (`unallowlisted_url`) if captured `origin` differs between sender and recipient.

#### Scenario: Divergent port origin parity failure withholds standalone export
- **WHEN** sender settles on one origin while recipient settles on a distinct allowed origin
- **THEN** `exportSpec` withholds standalone export (`exportUnavailableReason: "unallowlisted_url"`)

### Requirement: Export eligibility enforces pathname parity between sender and recipient
Before granting `exportAvailable: true`, `exportSpec` MUST withhold export (`unallowlisted_url`) whenever settled `pathname` differs between sender and recipient.

#### Scenario: Divergent pathname between sender and recipient withholds standalone export
- **WHEN** sender settles on `/issues` while recipient renders identical state at `/tickets` matching `routePattern`
- **THEN** pathname parity rejects cleanly setting `exportAvailable: false` (`exportUnavailableReason: "unallowlisted_url"`)

### Requirement: Export eligibility enforces verbatim remainingRawQueryWithPrefix parity modulo benignIgnoredQueryParams
After stripping `{ name, value }` `benignIgnoredQueryParams` (`=`-bearing segments) from both URLs, `exportSpec` MUST withhold export (`unallowlisted_url`) whenever remaining raw query differs character-for-character.

#### Scenario: Allowlisted ?q=a%20b vs ?q=a+b passes Core and disclosure yet fails raw-tail parity
- **WHEN** policy allowlists `/issues` and decoded `q: ["a b"]` on both sides while sender settles on `/issues?q=a%20b` and recipient settles on `/issues?q=a+b`
- **THEN** `redactPublicUrl` passes both URLs (`PASS (0)`) yet verbatim `remainingRawQueryWithPrefix` parity (`"?q=a%20b" !== "?q=a+b"`) withholds export as `unallowlisted_url`

### Requirement: Raw-tail helper preserves bare trailing ? delimiter cleanly
Calling the raw-tail parser directly on `/issues?` MUST extract `rawQueryWithPrefix: "?"` verbatim rather than collapsing it to `""`.

#### Scenario: Raw-tail helper extracts bare ? verbatim
- **WHEN** URL `/issues?` passes directly to the raw-tail helper
- **THEN** returned `rawQueryWithPrefix` equals `"?"` verbatim

### Requirement: Raw-tail helper preserves bare trailing # delimiter cleanly
Calling the raw-tail parser directly on `/issues#` MUST extract `rawFragmentWithPrefix: "#"` verbatim rather than collapsing it to `""`.

#### Scenario: Raw-tail helper extracts bare # verbatim
- **WHEN** URL `/issues#` passes directly to the raw-tail helper
- **THEN** returned `rawFragmentWithPrefix` equals `"#"` verbatim

### Requirement: Export eligibility distinguishes bare query key from empty value segment cleanly
Stripping `{ name: "flag", value: "" }` from `benignIgnoredQueryParams` MUST match strictly `flag=`, keeping bare `?flag` and `?flag=` distinct.

#### Scenario: Raw-tail helper keeps bare ?flag unstripped against empty-value benign param
- **WHEN** `/issues?flag` and `/issues?flag=` pass raw-tail parity with `{ name: "flag", value: "" }` ignored
- **THEN** helper strips only `flag=` leaving `?flag` distinct from empty query

### Requirement: Export eligibility enforces verbatim rawFragmentWithPrefix parity including bare trailing hash
Before granting `exportAvailable: true`, `exportSpec` MUST assert exact `rawFragmentWithPrefix` equality between captured sender and recipient URLs, distinguishing absent fragments from bare `#`.

#### Scenario: Bare trailing hash mismatch between sender and recipient withholds standalone export
- **WHEN** sender settles on `/issues?assignee=priya#` while recipient settles on `/issues?assignee=priya` matching rows cleanly
- **THEN** verbatim `rawFragmentWithPrefix` parity detects `"#" !== ""` and withholds export (`unallowlisted_url`)

### Requirement: Standalone runner validates live sender URL verbatim modulo benignIgnoredQueryParams
Standalone runtime MUST assert exact character-for-character equality of `origin`, `pathname`, `remainingRawQueryWithPrefix` (after stripping `benignIgnoredQueryParams`), and `rawFragmentWithPrefix` between live `senderPage` and `approvedReplayUrl`.

#### Scenario: Future build shifting copied query from ?q=a%20b to ?q=a+b fails standalone export
- **WHEN** an exported test baking `approvedReplayUrl: "...?q=a%20b"` runs against a build emitting `"?q=a+b"` from `senderPage`
- **THEN** standalone runtime rejects `"a+b" !== "a%20b"` on live `senderPage` (`status: "FAIL"`) cleanly

### Requirement: Standalone runner validates live recipient settled URL verbatim modulo benignIgnoredQueryParams
Standalone runtime MUST enforce the exact same verbatim `origin`, `pathname`, `remainingRawQueryWithPrefix` (after stripping `benignIgnoredQueryParams`), and `rawFragmentWithPrefix` parity on the live settled `recipientPage` URL.

#### Scenario: Future build recipient drifting in-grammar query or fragment fails standalone export
- **WHEN** recipient in an exported test drops or alters a query parameter or fragment matching `routePattern` while rendering identical rows
- **THEN** standalone recipient URL parity fails deterministically (`status: "FAIL"`, `reason: "url_mismatch"`) matching Core's `unallowlisted_url` invariant

### Requirement: Stripped benignIgnoredQueryParams diverging from rawSettledUrl trigger verification replay
Whenever stripping `benignIgnoredQueryParams` causes `projectedApprovedReplayUrl !== rawSettledUrl`, `exportSpec` MUST run one isolated verification replay of `projectedApprovedReplayUrl` before setting `exportAvailable: true`.

#### Scenario: Stripping required backend page=1 parameter altered in verification replay withholds export
- **WHEN** both views settled on `/issues?assignee=priya&page=1` while direct replay of `/issues?assignee=priya` alters rows
- **THEN** verification replay detects divergence and sets `exportAvailable: false` (`exportUnavailableReason: "unallowlisted_url"`)

### Requirement: Diverging sender rawRequestedUrl triggers direct-entry verification replay
Whenever `projectedApprovedReplayUrl !== rawRequestedUrl`, `exportSpec` MUST execute one isolated verification replay of `projectedApprovedReplayUrl` confirming parity before setting `exportAvailable: true`.

#### Scenario: Sender settling on benign param while direct projected URL diverges withholds export
- **WHEN** sender settles with benign query differing from `rawRequestedUrl` while direct replay of `projectedApprovedReplayUrl` yields distinct rows
- **THEN** direct-entry verification catches divergence and withholds export (`unallowlisted_url`)

### Requirement: Same-origin recipient redirect during initial replay triggers direct-entry verification replay
Whenever `recipientRedirectedDuringReplay` is `true` even if `projectedApprovedReplayUrl === rawSettledUrl`, `exportSpec` MUST replay `projectedApprovedReplayUrl` directly from a clean browser to confirm parity.

#### Scenario: Cookie-initializing same-origin redirect whose final URL matches projectedUrl still fails direct entry
- **WHEN** initial replay hits `/init-cookie` redirecting `302` to `/issues?assignee=priya` so direct clean entry fails
- **THEN** `recipientRedirectedDuringReplay` triggers direct replay of `/issues?assignee=priya`, detects failure, and sets `exportUnavailableReason: "unallowlisted_url"`

### Requirement: Affirmative ExportedSpecPayloadV1 preserves declared controls identically
When granting `exportAvailable: true`, `exportSpec` MUST serialize every declared `controls[]` definition into `ExportedSpecPayloadV1` without dropping controls.

#### Scenario: Exported payload preserves every declared control definition cleanly
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** `ExportedSpecPayloadV1.controls` preserves all declared control definitions identically

### Requirement: Affirmative ExportedSpecPayloadV1 preserves non-vacuous senderPrecondition rules identically
When granting `exportAvailable: true`, `exportSpec` MUST serialize `senderPrecondition` checks identically inside `ExportedSpecPayloadV1`.

#### Scenario: Exported payload preserves declared senderPrecondition expectedControls and rows
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** `ExportedSpecPayloadV1.senderPrecondition` retains declared expected controls, IDs, and count without weakening

### Requirement: Affirmative ExportedSpecPayloadV1 projects approved routePattern cleanly
When granting `exportAvailable: true`, `exportSpec` MUST serialize the approved `routePattern` inside `ExportedSpecPayloadV1`.

#### Scenario: Exported payload from demo-fixed projects routePattern
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** payload `routePattern` matches the approved contract route pattern

### Requirement: Affirmative ExportedSpecPayloadV1 projects approvedSetupUrl cleanly
When granting `exportAvailable: true`, `exportSpec` MUST serialize concrete `approvedSetupUrl` inside `ExportedSpecPayloadV1`.

#### Scenario: Exported payload from demo-fixed projects concrete approvedSetupUrl
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** payload contains concrete allowlisted `approvedSetupUrl`

### Requirement: Affirmative ExportedSpecPayloadV1 projects approvedReplayUrl cleanly
When granting `exportAvailable: true`, `exportSpec` MUST serialize concrete `approvedReplayUrl` inside `ExportedSpecPayloadV1`.

#### Scenario: Exported payload from demo-fixed projects concrete approvedReplayUrl
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** payload contains concrete allowlisted `approvedReplayUrl`

### Requirement: Affirmative ExportedSpecPayloadV1 projects vetted approvedObservedIds cleanly
When granting `exportAvailable: true`, `exportSpec` MUST serialize all vetted `approvedObservedIds` inside `ExportedSpecPayloadV1`.

#### Scenario: Exported payload from demo-fixed projects exact approvedObservedIds
- **WHEN** `exportSpec` emits `ExportedSpecPayloadV1` for `demo-fixed`
- **THEN** payload contains `approvedObservedIds` equal to `["#104", "#108"]`

### Requirement: ExportedSpecPayloadV1 omits raw allowlists and regexes
`ExportedSpecPayloadV1` MUST completely omit `allowPaths`, `allowQueryParams`, `allowFragments`, `publishableIds` regexes, and `denyPatterns`.

#### Scenario: Exported JSON payload strips allowlists, fragments, regexes, and denyPatterns
- **WHEN** `exportSpec` generates `ExportedSpecPayloadV1` for a contract declaring `allowFragments` and `denyPatterns`
- **THEN** serialized payload contains zero keys or values from `allowPaths`, `allowQueryParams`, `allowFragments`, `publishableIds`, or `denyPatterns`

### Requirement: Generated standalone .spec.ts source omits sameview/testing and policy patterns
Emitted standalone `.spec.ts` files MUST contain zero imports or strings from `sameview`, `sameview/testing`, `allowPaths`, `allowQueryParams`, `allowFragments`, or `denyPatterns`.

#### Scenario: Generated standalone source omits sameview/testing and policy substrings
- **WHEN** `exportSpec` writes standalone `.spec.ts` for a policy-approved contract
- **THEN** generated `.spec.ts` text contains zero `sameview/testing`, `allowPaths`, `allowQueryParams`, `allowFragments`, or `denyPatterns` substrings

### Requirement: Unapproved extra control withholds export as non_publishable_export_data
Whenever any declared control lacks full `publishableLabel` and `publishable` affirmative approval (without hitting `denyPatterns`), `exportSpec` MUST set `exportAvailable: false` (`non_publishable_export_data`).

#### Scenario: Second unapproved control on passing run sets non_publishable_export_data
- **WHEN** `sameview check export-withheld-2nd-control.json --json` runs on `demo-fixed` plus one unapproved control
- **THEN** stdout sets `exportAvailable: false` and `exportUnavailableReason: "non_publishable_export_data"` (`exit 0`)

### Requirement: Partial publishableIds rule withholds export instead of downgrading to counts
Whenever any observed row ID fails `results.publishableIds` despite `publishableCount: true`, `exportSpec` MUST withhold export as `non_publishable_export_data`.

#### Scenario: Partial publishableIds rule withholds export cleanly on passing run
- **WHEN** `sameview check export-withheld-partial-id-rule.json --json` evaluates `demo-fixed` with `publishableCount: true` and `allowedIds: ["#104"]`
- **THEN** stdout sets `exportAvailable: false` and `exportUnavailableReason: "non_publishable_export_data"` (`exit 0`)

### Requirement: Custom hash grammar without publishableHashGrammar withholds export cleanly
Whenever `hashLoginPattern` or `hashRoutePattern` is declared without `publishableHashGrammar: true`, `exportSpec` MUST withhold export as `non_publishable_export_data`.

#### Scenario: Undeclared publishableHashGrammar with hashLoginPattern sets non_publishable_export_data
- **WHEN** `sameview check export-withheld-hash-grammar.json --json` runs on `demo-fixed` adding custom `hashLoginPattern`
- **THEN** stdout sets `exportAvailable: false` (`non_publishable_export_data`, `exit 0`)

### Requirement: Custom loginPathnamePattern omitting publishableLoginPattern withholds export
Whenever custom `loginPathnamePattern` is declared without `publishableLoginPattern: true`, `exportSpec` MUST withhold export as `non_publishable_export_data`.

#### Scenario: Custom loginPathnamePattern omitting publishableLoginPattern sets non_publishable_export_data
- **WHEN** `sameview check export-withheld-custom-login-pattern.json --json` omits `publishableLoginPattern: true`
- **THEN** stdout emits `exportAvailable: false` (`exportUnavailableReason: "non_publishable_export_data"`, `exit 0`)

### Requirement: Unapproved benignIgnoredQueryParams flag withholds export as non_publishable_export_data
Whenever `benignIgnoredQueryParams` is declared without `publishableBenignQueryParams: true`, `exportSpec` MUST withhold export cleanly as `non_publishable_export_data`.

#### Scenario: Declared benignIgnoredQueryParams omitting publishableBenignQueryParams withholds export
- **WHEN** `demo-fixed` declares `benignIgnoredQueryParams` without `publishableBenignQueryParams: true`
- **THEN** stdout sets `exportAvailable: false` (`exportUnavailableReason: "non_publishable_export_data"`, `exit 0`)

### Requirement: Count-only results flag omitting publishableIds withholds export cleanly
Whenever `results` sets `publishableCount: true` without declaring a valid `publishableIds` approval rule, `exportSpec` MUST withhold export (`non_publishable_export_data`).

#### Scenario: Count-only results omitting publishableIds sets non_publishable_export_data
- **WHEN** `demo-fixed` sets `results.publishableCount: true` while omitting `results.publishableIds`
- **THEN** stdout emits `exportAvailable: false` (`exportUnavailableReason: "non_publishable_export_data"`, `exit 0`)

### Requirement: Cold standalone MISMATCH-origin export fails on live substitution regressions
Under `COLD_RUNTIME_PROFILE` (reload out of scope), standalone `.spec.ts` exported from `MISMATCH`-origin `demo-deceptive-substitute` MUST run with zero `sameview` imports and exit `1` reporting approved `missingIds`/`extraIds`.

#### Scenario: Cold consumer runs deceptive-substitute standalone export cleanly without sameview imports
- **WHEN** a clean external consumer under `COLD_RUNTIME_PROFILE` runs `.spec.ts` exported from `demo-deceptive-substitute` against the unfixed build
- **THEN** it completes with zero `sameview` imports and exits `1` reporting approved `missingIds: ["#108"]` and `extraIds: ["#119"]`

### Requirement: Rerun of MISMATCH-origin standalone export passes once application substitution bug is fixed
Rerunning the identical `.spec.ts` exported from `demo-deceptive-substitute` under `COLD_RUNTIME_PROFILE` against the `demo-fixed` build MUST exit `0`.

#### Scenario: Cold consumer passes deceptive-substitute standalone export when rerun against fixed build
- **WHEN** `export-cold-mismatch-fixed-rerun` runs the `MISMATCH`-origin `.spec.ts` against `demo-fixed`
- **THEN** `StandaloneIpcResultV1` emits `status: "PASS"` and Playwright exits `0`

### Requirement: Preflight Step A rejects literal dot-dot in output flags with EXPORT_TARGET_REJECTED
Before walking directories or opening locks, CLI preflight MUST reject `--export-spec` or `--out` containing literal `".."` segments as `EXPORT_TARGET_REJECTED`.

#### Scenario: Relative dot-dot segment on export target aborts pre-lock untouched
- **WHEN** `sameview check demo-fixed.json --export-spec ./sub/../out.spec.ts --json` passes a literal `".."` segment
- **THEN** Step A rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) touching zero files

### Requirement: Preflight Step A rejects literal dot-dot in config path keeping clean outputs none
Before walking directories or opening locks, CLI preflight MUST reject `<config-path>` containing literal `".."` segments as `invalid_contract` keeping valid output flags `"none"`.

#### Scenario: Config-only dot-dot traversal leaves clean export status none on abort
- **WHEN** `sameview check ./sub/../cfg.json --export-spec out.spec.ts --json` passes `".."` solely in `<config-path>` beside a clean `--export-spec`
- **THEN** Step A aborts pre-lock (`invalid_contract`, `cliExportStatus: "none"`, `exit 2`) keeping clean output flags free of `EXPORT_TARGET_REJECTED`

### Requirement: POSIX preflight rejects output ancestor symlinks ahead of realpath with EXPORT_TARGET_REJECTED
Walking uncollapsed literal segments ahead of `realpath`, POSIX preflight MUST reject symlink segments in `--export-spec` or `--out` as `EXPORT_TARGET_REJECTED`.

#### Scenario: Uncollapsed POSIX parent symlink on export target aborts pre-lock untouched
- **WHEN** `sameview check demo-fixed.json --export-spec ./symlink-dir/out.spec.ts --json` traverses a POSIX symlink segment
- **THEN** literal-segment ancestry rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) touching zero files

### Requirement: POSIX preflight rejects config ancestor symlinks keeping clean outputs none
Walking uncollapsed literal segments ahead of `realpath`, POSIX preflight MUST reject symlink segments inside `<config-path>` as `invalid_contract` keeping clean output flags `"none"`.

#### Scenario: Uncollapsed POSIX parent symlink in config path leaves valid output none
- **WHEN** `sameview check ./symlink-dir/cfg.json --export-spec out.spec.ts --json` passes a valid non-aliased `--export-spec`
- **THEN** preflight aborts pre-lock (`invalid_contract`, `cliExportStatus: "none"`, `exit 2`) keeping `EXPORT_TARGET_REJECTED` omitted

### Requirement: Preflight uncollapsed walk rejects Windows reparse points in output ancestors
On Windows, CLI preflight MUST inspect `FILE_ATTRIBUTE_REPARSE_POINT` across literal output ancestors and existing leaves, rejecting junctions/symlinks as `EXPORT_TARGET_REJECTED`.

#### Scenario: Windows NTFS junction in export ancestor path rejects pre-lock untouched
- **WHEN** `sameview check demo-fixed.json --export-spec .\junction-dir\out.spec.ts --json` traverses a Windows NTFS junction
- **THEN** preflight detects `FILE_ATTRIBUTE_REPARSE_POINT` before lock/open and exits `2` (`EXPORT_TARGET_REJECTED`)

### Requirement: Under-lock publishing rejects Windows reparse points on temp and lock paths
On Windows, lock creation and temp output creation MUST verify absent `FILE_ATTRIBUTE_REPARSE_POINT` on the opened lock and temp handles.

#### Scenario: Reparse point detected on temp or lock handle aborts with EXPORT_TARGET_REJECTED
- **WHEN** a Windows temp or lock handle check reports `FILE_ATTRIBUTE_REPARSE_POINT`
- **THEN** CLI refuses overwrite cleanly (`EXPORT_TARGET_REJECTED`, `exit 2`) without replacing target

### Requirement: Preflight uncollapsed walk rejects Windows reparse points on config keeping outputs none
On Windows, CLI preflight encountering `FILE_ATTRIBUTE_REPARSE_POINT` inside `<config-path>` MUST abort `invalid_contract` keeping valid output flags `"none"`.

#### Scenario: Windows NTFS junction in config ancestor path leaves clean export none
- **WHEN** `sameview check .\junction-dir\cfg.json --export-spec out.spec.ts --json` runs on Windows
- **THEN** preflight rejects `invalid_contract` (`cliExportStatus: "none"`, `exit 2`) leaving clean `out.spec.ts` unflagged

### Requirement: POSIX ancestry rejects ALL directories owned by untrusted UIDs including sticky ancestors
Under POSIX (`{ bigint: true }`), ALL ancestor directories (both sticky and non-sticky) where `uid !== 0n && uid !== BigInt(process.geteuid())` MUST reject pre-lock as `EXPORT_TARGET_REJECTED`.

#### Scenario: Third-party UID non-sticky ancestor directory on POSIX aborts pre-lock untouched
- **WHEN** a candidate `--export-spec` path traverses a non-sticky directory owned by an untrusted non-root third-party `uid`
- **THEN** preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving filesystem untouched

### Requirement: POSIX ancestry rejects sticky ancestors owned by untrusted third-party UIDs
Under POSIX (`{ bigint: true }`), sticky ancestor directories (`(mode & 0o1000n) !== 0n`) whose `uid !== 0n && uid !== BigInt(process.geteuid())` MUST reject pre-lock as `EXPORT_TARGET_REJECTED`.

#### Scenario: Third-party UID sticky ancestor directory on POSIX aborts pre-lock untouched
- **WHEN** a candidate `--export-spec` path traverses a mode `0o41777n` directory owned by a third-party `uid` allowing that owner to rename entries
- **THEN** preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving filesystem untouched

### Requirement: POSIX ancestry rejects ALL group or world-writable directories without exception
Under POSIX (`{ bigint: true }`), ANY walked ancestor directory having `(mode & 0o022n) !== 0n` (sticky, non-sticky, root-owned, user-owned, including `0o1777n` roots above `0o700n` subdirs) MUST reject pre-lock (`EXPORT_TARGET_REJECTED`).

#### Scenario: Group-writable ancestor directory on POSIX aborts pre-lock untouched
- **WHEN** a candidate `--export-spec` path traverses a directory with `bigint` mode `0o40775n` (`(mode & 0o022n) !== 0n`)
- **THEN** preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving filesystem untouched

### Requirement: POSIX ancestry rejects current-user-owned writable sticky parent directories
Under POSIX (`{ bigint: true }`), a sticky directory owned by the current effective UID with `(mode & 0o022n) !== 0n` (e.g., `0o41777n`) MUST reject pre-lock (`EXPORT_TARGET_REJECTED`) because unprivileged writers can pre-create absent child names inside it.

#### Scenario: Current-user-owned 1777 writable sticky parent rejects pre-lock untouched
- **WHEN** cold CLI targets `--export-spec ./user-sticky-1777/out.spec.ts` inside a current-UID-owned `0o41777n` directory
- **THEN** preflight rejects `(mode & 0o022n) !== 0n` before lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`)

### Requirement: Darwin preflight path check rejects extended ACL mutation rights via acl_get_link_np
On macOS (`darwin`), CLI preflight MUST inspect extended ACLs (`acl_get_link_np`, `ACL_TYPE_EXTENDED`) across ancestors and leaves, rejecting untrusted write/append/delete/chown grants (`EXPORT_TARGET_REJECTED`).

#### Scenario: macOS ancestor mode 0700 carrying third-party extended ACL write ACE rejects pre-lock
- **WHEN** on Darwin an `0o700` directory carries an extended ACL granting `add_file` to an unprivileged user
- **THEN** `acl_get_link_np` detects the extended ACL pre-lock and rejects (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Darwin open-handle check rejects extended ACL mutation rights via acl_get_fd_np
On macOS (`darwin`), single-fd config inspection MUST invoke `acl_get_fd_np(fd, ACL_TYPE_EXTENDED)` rejecting untrusted write/append/delete/chown grants ahead of `fd.readFile()`.

#### Scenario: macOS opened config file carrying untrusted extended ACL rejects invalid_contract pre-read
- **WHEN** an opened mode `0o644` config handle on Darwin carries an untrusted write extended ACL
- **THEN** `acl_get_fd_np` detects the untrusted ACL, closes `fd` without reading bytes, and exits `2` (`invalid_contract`)

### Requirement: Darwin acl_get_link_np fails closed on any non-ENOENT error
On macOS (`darwin`), whenever `acl_get_link_np` returns `NULL` with any `errno` outside absent-ACL `ENOENT` on a verified existing object, CLI preflight MUST fail closed (`EXPORT_TARGET_REJECTED`).

#### Scenario: Unreadable Darwin extended ACL failing EIO on acl_get_link_np aborts fail-closed
- **WHEN** on Darwin `acl_get_link_np` on an existing verified mode `0o700` ancestor returns `NULL` with `EIO`
- **THEN** preflight fails closed as untrusted (`EXPORT_TARGET_REJECTED`, `invalid_contract`, `exit 2`) untouched

### Requirement: Darwin acl_get_fd_np fails closed on any non-ENOENT error ahead of read
On macOS (`darwin`), whenever `acl_get_fd_np` returns `NULL` with any `errno` outside `ENOENT` on an open config handle, CLI MUST close the handle pre-read (`invalid_contract`).

#### Scenario: Unreadable Darwin extended ACL failing EACCES on acl_get_fd_np aborts fail-closed
- **WHEN** on Darwin `acl_get_fd_np` on an opened config handle returns `NULL` with `EACCES` rather than absent-ACL `ENOENT`
- **THEN** handle verification closes `fd` without calling `fd.readFile()` and exits `2` (`invalid_contract`)

### Requirement: POSIX root-owned sticky 1777 tmp ancestor rejects even when wrapping 0700 subdir
Under POSIX (`{ bigint: true }`), a non-symlink root-owned sticky `0o1777n` ancestor (`(mode & 0o022n) !== 0n`) MUST reject pre-lock (`EXPORT_TARGET_REJECTED`) even when wrapping an effective-UID `0o700n` subdirectory.

#### Scenario: Owner 0700 subdirectory under root sticky 1777 ancestor rejects under blanket ban
- **WHEN** cold CLI runs `sameview check demo-fixed.json --export-spec <sticky_tmp_root>/owner-private-0700/raw-target.spec.ts`
- **THEN** blanket `(mode & 0o022n) === 0n` rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`)

### Requirement: Clean non-writable POSIX Step B ancestor permissions pass permission subcheck cleanly
When Step A, Step C/D, and platform ACL checks pass cleanly inside a trusted non-symlink POSIX chain with `uid` in `{ 0n, BigInt(geteuid()) }` and `(mode & 0o022n) === 0n`, Step B POSIX permission validation MUST pass cleanly.

#### Scenario: Private subdir inside clean 0755 POSIX workspace hierarchy passes preflight cleanly
- **WHEN** cold CLI runs `sameview check demo-fixed.json --export-spec <clean_0755_root>/owner-private-0700/out.spec.ts --json` under valid clean permissions and ACLs
- **THEN** literal-segment Step B passes permission checks and `sameview check` publishes normally

### Requirement: Windows ancestry rejects absent NTFS DACLs before inspecting ACEs
On Windows, CLI preflight MUST reject any target/ancestor/config descriptor reporting an absent NTFS DACL (`daclPresent: false`) BEFORE inspecting ACEs (`EXPORT_TARGET_REJECTED`, `exit 2`).

#### Scenario: Windows ancestor directory with absent DACL aborts pre-lock as EXPORT_TARGET_REJECTED
- **WHEN** a Windows ancestor directory along `--export-spec` carries `daclPresent: false` (absent DACL)
- **THEN** ACL verification rejects immediately prior to ACE iteration (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows ancestry rejects explicit null NTFS DACLs before inspecting ACEs
On Windows, CLI preflight MUST reject any target/ancestor/config descriptor reporting an explicit null NTFS DACL (`daclPresent: true, dacl: null`) BEFORE inspecting ACEs (`EXPORT_TARGET_REJECTED`, `exit 2`).

#### Scenario: Windows ancestor directory with explicit null DACL aborts pre-lock as EXPORT_TARGET_REJECTED
- **WHEN** a Windows ancestor directory along `--export-spec` carries `daclPresent: true` with `dacl: null`
- **THEN** ACL verification rejects immediately prior to ACE iteration (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows ancestry rejects unreadable NTFS security descriptors pre-lock
On Windows, CLI preflight MUST fail closed (`EXPORT_TARGET_REJECTED`, `exit 2`) whenever native owner/DACL inspection fails or returns an unreadable security descriptor.

#### Scenario: Unreadable Windows DACL on export directory aborts pre-lock fail-closed
- **WHEN** native NTFS security descriptor lookup fails to read the DACL of an ancestor directory along `--export-spec`
- **THEN** preflight fails closed pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) without opening or writing targets

### Requirement: Windows ancestry rejects untrusted NTFS owner SIDs pre-lock
On Windows, CLI preflight MUST require ancestor/config/target owner SIDs to match the current user SID, `BUILTIN\Administrators`, or `NT AUTHORITY\SYSTEM`, rejecting other owners as `EXPORT_TARGET_REJECTED`.

#### Scenario: Untrusted third-party Windows owner SID on export directory aborts pre-lock
- **WHEN** a Windows directory along `--export-spec` is owned by an unprivileged third-party SID outside current user, `Administrators`, and `SYSTEM`
- **THEN** preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) untouched

### Requirement: Windows DACL check permits pure INHERIT_ONLY_ACE entries lacking effective grants
On Windows, CLI preflight and open-handle checks MUST evaluate strictly effective `!(AceFlags & INHERIT_ONLY_ACE)` `ACCESS_ALLOWED_ACE` entries, permitting benign inherit-only ACEs cleanly on `Win32 Trusted Volume Profile` roots.

#### Scenario: Pure INHERIT_ONLY_ACE entry on hardened X root does not trigger false rejection
- **WHEN** a hardened `X:\trusted` directory carries a standard `INHERIT_ONLY_ACE`-only inheritance entry while all effective `!(AceFlags & INHERIT_ONLY_ACE)` grants remain trusted
- **THEN** Windows Step B permits publication cleanly (`exit 0`)

### Requirement: Windows DACL check fails closed on unsupported callback or conditional ACE types
When inspecting a present Windows NTFS DACL, CLI MUST reject non-`ACCESS_ALLOWED_ACE_TYPE` allow-capable, callback, or unknown ACE types (including `ACCESS_ALLOWED_CALLBACK_ACE_TYPE`) unconditionally fail-closed.

#### Scenario: Callback allow ACE inside Windows ancestor DACL rejects pre-lock cleanly
- **WHEN** a Windows ancestor directory DACL includes an `ACCESS_ALLOWED_CALLBACK_ACE_TYPE` entry
- **THEN** fail-closed Windows ACL inspection rejects pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) untouched

### Requirement: Windows ACL predicate rejects default secondary F volume Modify grant
On Windows, Step B effective DACL inspection MUST reject paths traversing default secondary volumes such as `F:\` granting `NT AUTHORITY\Authenticated Users` effective `Modify` (`M`) rights.

#### Scenario: Default F root granting Authenticated Users Modify aborts pre-lock
- **WHEN** cold CLI runs on default Windows `F:\` granting effective `Authenticated Users:(M)`
- **THEN** effective non-`IO` preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) untouched

### Requirement: Windows ACL predicate rejects default system C volume AppendData grant
On Windows, Step B effective DACL inspection MUST reject paths traversing default system root `C:\` granting `Authenticated Users` effective `AppendData`/`AddSubdirectory` (`AD`) rights.

#### Scenario: Default C root granting Authenticated Users AppendData aborts pre-lock
- **WHEN** cold CLI targets paths directly under default Windows `C:\` granting effective `Authenticated Users:(AD)`
- **THEN** effective non-`IO` preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) untouched

### Requirement: Windows ACL predicate rejects untrusted FILE_DELETE_CHILD rights
On Windows, Step B effective DACL inspection MUST reject any untrusted SID holding `FILE_DELETE_CHILD` (`0x0040`) or `DELETE` on ancestors or leaves.

#### Scenario: Untrusted Users FILE_DELETE_CHILD Allow ACE aborts pre-lock
- **WHEN** a Windows ancestor directory grants `BUILTIN\Users` effective `FILE_DELETE_CHILD`
- **THEN** effective ACL inspection rejects pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) leaving targets untouched

### Requirement: Windows ACL predicate rejects untrusted WRITE_DAC and WRITE_OWNER rights
On Windows, Step B effective DACL inspection MUST reject any untrusted SID holding `WRITE_DAC`, `WRITE_OWNER`, or generic write bits.

#### Scenario: Untrusted Users WRITE_DAC Allow ACE aborts pre-lock
- **WHEN** a Windows ancestor directory grants `BUILTIN\Users` effective `WRITE_DAC`
- **THEN** effective ACL inspection rejects pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) leaving targets untouched

### Requirement: Windows absolute paths on trusted volumes skip unrelated untrusted CWD ancestry checks
When CLI receives a Windows rooted absolute path (`X:\trusted\...`), Step B MUST walk ancestors solely from the normalized drive root rather than walking an unrelated untrusted current working directory.

#### Scenario: Rooted X trusted-volume target succeeds even when CWD sits on default F root
- **WHEN** process CWD is untrusted `F:\repo` while CLI passes `sameview check X:\trusted\demo.json --export-spec X:\trusted\out.spec.ts`
- **THEN** absolute paths bypass CWD walking and succeed cleanly on hardened `X:\trusted` (`exit 0`)

### Requirement: Preflight verifies trusted permissions on existing regular POSIX output leaves
Before claiming locks, CLI preflight MUST inspect any existing regular `--export-spec` or `--out` leaf on POSIX (`lstat({ bigint: true })`), rejecting `(mode & 0o022n) !== 0n` as `EXPORT_TARGET_REJECTED`.

#### Scenario: Existing group-writable POSIX regular export file rejects pre-run
- **WHEN** `--export-spec existing.spec.ts` already exists on POSIX with `bigint` mode `0o100664n` (`(mode & 0o022n) !== 0n`)
- **THEN** preflight rejects pre-run (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving `existing.spec.ts` untouched

### Requirement: Preflight verifies trusted owners on existing regular POSIX output leaves
Before claiming locks, CLI preflight MUST verify `uid === 0n || uid === BigInt(process.geteuid())` on any existing regular `--export-spec` or `--out` file (`EXPORT_TARGET_REJECTED` otherwise).

#### Scenario: Existing POSIX output leaf owned by third-party UID rejects pre-run
- **WHEN** `--export-spec existing.spec.ts` already exists owned by an untrusted third-party `uid` inside a writable-free dir
- **THEN** preflight detects untrusted owner UID pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) leaving `existing.spec.ts` untouched

### Requirement: Under-lock revalidation verifies trusted Windows effective DACL on existing report leaves
Immediately under held report lock on Windows, CLI MUST inspect any existing regular `--out` leaf and reject effective untrusted (`!(AceFlags & INHERIT_ONLY_ACE)`) write/delete/ACL `Allow` ACEs (`EXPORT_TARGET_REJECTED`).

#### Scenario: Existing Windows report leaf granted Users effective WriteData under lock rejects post-run
- **WHEN** `--out existing.md` gains an effective `BUILTIN\Users` `WriteData` `Allow` ACE before `existing.md.sameview.lock` validates baseline after export
- **THEN** CLI preserves `cliExportStatus: "published"`, rejects `--out` (`EXPORT_TARGET_REJECTED`, `REPORT_FAILED`), and exits `2`

### Requirement: Preflight Step C/D rejects Windows CompareStringOrdinal config-lock aliases
On Windows, Step C/D preflight MUST reject (`EXPORT_TARGET_REJECTED`) absent sibling name collisions using native `CompareStringOrdinal` ignore-case plus trailing dot/space trimming.

#### Scenario: Absent Windows Result.ts.sameview.lock config beside --export-spec result.ts rejects pre-run
- **WHEN** cold CLI executes on Windows with config `X:\trusted\Result.ts.sameview.lock` beside absent `--export-spec X:\trusted\result.ts`
- **THEN** preflight detects parent identity plus `CompareStringOrdinal` lock-name equivalence pre-lock and exits `2` (`EXPORT_TARGET_REJECTED`)

### Requirement: Preflight Step C/D rejects Windows 8.3 short-name alias risks pre-lock
On Windows, Step C/D preflight MUST fail closed (`EXPORT_TARGET_REJECTED`) when absent sibling basenames carry `~\d+` 8.3 short-name patterns risking alias collision inside a shared directory.

#### Scenario: Absent Windows short-name ~1 pattern beside long sibling name aborts pre-lock
- **WHEN** cold CLI runs on Windows pairing `--export-spec X:\trusted\LONGNA~1.TS` with `--out X:\trusted\longname.ts`
- **THEN** short-name guard rejects BOTH arguments pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Preflight Step C/D enforces Darwin APFS normalization equivalence regardless of case sensitivity
On Darwin APFS, Step C/D preflight MUST always enforce Unicode NFC/NFD normalization-equivalence across siblings even on case-sensitive APFS volumes (`_PC_CASE_SENSITIVE` true or false).

#### Scenario: Absent NFD and NFC outputs collide on case-sensitive Darwin APFS volume
- **WHEN** two absent outputs differ solely in NFD versus NFC composition on a case-sensitive APFS directory
- **THEN** normalization folding detects collision pre-lock and rejects BOTH (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Linux byte-sensitive lookup requires verified statfs filesystem and clear FS_CASEFOLD_FL
On Linux, Step C/D MUST treat a parent directory as byte-sensitive ONLY when `statfs` verifies `ext4`, `xfs`, `btrfs`, or `tmpfs` AND `ioctl(FS_IOC_GETFLAGS)` confirms `(flags & FS_CASEFOLD_FL) === 0`.

#### Scenario: Distinct case siblings on verified ext4 with clear FS_CASEFOLD_FL succeed cleanly
- **WHEN** cold CLI targets absent `--export-spec Out.spec.ts` and `--out out.spec.ts` on verified `ext4` with `(flags & FS_CASEFOLD_FL) === 0`
- **THEN** Step C/D permits both byte-distinct paths without false alias rejection

### Requirement: Linux preflight detects FS_CASEFOLD_FL to reject absent case-equivalent siblings
On Linux, whenever `ioctl(parentFd, FS_IOC_GETFLAGS)` shows `FS_CASEFOLD_FL` (`0x40000000`) active, Step C/D MUST enforce ASCII/NFC-NFD case-folding across absent siblings.

#### Scenario: Absent case-equivalent outputs inside Linux chattr +F directory reject pre-lock
- **WHEN** cold CLI runs on Linux inside an `ext4` `FS_CASEFOLD_FL` directory with absent `--export-spec Out.spec.ts` and `--out out.spec.ts`
- **THEN** Step C/D detects `FS_CASEFOLD_FL` case-equivalence preflight and rejects BOTH (`EXPORT_TARGET_REJECTED`, `exit 2`) before writing files

### Requirement: Linux preflight treats FS_IOC_GETFLAGS errors as fail-closed casefolding fallback
Whenever `ioctl(parentFd, FS_IOC_GETFLAGS)` fails on Linux (e.g. `ENOTTY`), Step C/D MUST fall back conservatively to case-folded absent sibling checks (`EXPORT_TARGET_REJECTED`).

#### Scenario: Linux unsupported ioctl FS_IOC_GETFLAGS still rejects absent case-variant pair
- **WHEN** `ioctl(parentFd, FS_IOC_GETFLAGS)` returns `ENOTTY` for absent `--export-spec Out.spec.ts` and `--out out.spec.ts`
- **THEN** conservative fallback folds case and rejects BOTH arguments pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Linux preflight falls back to casefolding on unverified statfs filesystems
Even when `ioctl(parentFd, FS_IOC_GETFLAGS)` succeeds with `FS_CASEFOLD_FL` clear, an unverified or unsupported `statfs` filesystem type MUST trigger the conservative casefolding fallback.

#### Scenario: Unverified Linux filesystem with clear FS_CASEFOLD_FL still rejects absent case-variant pair
- **WHEN** `statfs` reports an unverified filesystem type while `FS_IOC_GETFLAGS` succeeds with `(flags & FS_CASEFOLD_FL) === 0`
- **THEN** Step C/D applies conservative casefolding and rejects absent `Out.spec.ts` and `out.spec.ts` (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Linux preflight rejects unprovable non-ASCII absent siblings when casefolding active or unknown
On Linux when `FS_CASEFOLD_FL` is active or `FS_IOC_GETFLAGS` fails, Step C/D MUST fail closed rejecting unprovable non-ASCII absent sibling output pairs pre-lock (`EXPORT_TARGET_REJECTED`).

#### Scenario: Casefolded or unknown Linux parent rejects non-ASCII absent --export-spec and --out pre-lock
- **WHEN** `--export-spec` and `--out` use non-ASCII absent sibling names in a `FS_CASEFOLD_FL` (or failed-`ioctl`) Linux directory
- **THEN** preflight fails closed ahead of locks (`EXPORT_TARGET_REJECTED`, `exit 2`) leaving filesystem untouched

### Requirement: Preflight Step A rejects .sameview.lock suffix after Windows trailing dot trimming
Before walking directories or claiming locks, Step A MUST trim Win32 trailing `.` and `' '` on non-`.` segments ahead of rejecting `.sameview.lock` suffixes on `--export-spec` or `--out` (`EXPORT_TARGET_REJECTED`).

#### Scenario: Export target ending with .sameview.lock rejects Step A pre-lock
- **WHEN** `sameview check demo-fixed.json --export-spec out.sameview.lock --json` invokes CLI
- **THEN** Step A aborts before lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`)

### Requirement: Preflight Step A rejects .tmp output suffix after OS normalization
Step A MUST reject `.tmp` suffixes (case-insensitively after Win32 trailing dot/space trimming) on `--export-spec` and `--out` pre-lock as `EXPORT_TARGET_REJECTED`.

#### Scenario: Export target ending in .TMP rejects Step A untouched
- **WHEN** `sameview check demo-fixed.json --export-spec out.TMP --json` invokes CLI
- **THEN** Step A aborts before lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`)

### Requirement: Windows Step A preserves standalone non-final relative current-dir dots
On Windows, CLI Step A MUST keep non-final `.` directory segments intact rather than trimming them away as empty segments.

#### Scenario: Relative Windows path .\demo-fixed.json passes Step A cleanly
- **WHEN** cold CLI checks `.\demo-fixed.json` on a hardened `Win32 Trusted Volume Profile` directory
- **THEN** Step A preserves `.` cleanly, parses the config, and completes execution normally (`exit 0`)

### Requirement: Windows Step A strips trailing dots and spaces on output names ahead of suffix checks
On Windows, CLI Step A MUST strip trailing `.` and `' '` on non-`.` segments prior to checking forbidden `.sameview.lock` and `.tmp` suffixes.

#### Scenario: Windows output path disguised with trailing dot out.sameview.lock. rejects Step A
- **WHEN** cold CLI runs with `--export-spec .\out.sameview.lock.` on Windows
- **THEN** trailing `.` trimming exposes `.sameview.lock` and rejects pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects trailing slash directory leaves cleanly
On Windows, CLI Step A MUST reject empty directory-only trailing leaves (`dir\` or `dir/`) pre-lock (`EXPORT_TARGET_REJECTED` / `invalid_contract`).

#### Scenario: Trailing backslash on Windows --export-spec rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec X:\trusted\`
- **THEN** Step A rejects the directory leaf pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects final dot leaves cleanly
On Windows, CLI Step A MUST reject a final dot leaf (`path\.`) pre-lock as `EXPORT_TARGET_REJECTED` or `invalid_contract`.

#### Scenario: Final dot leaf on Windows --export-spec path\. rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec X:\trusted\.`
- **THEN** Step A rejects the dot leaf pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects NTFS Alternate Data Streams pre-lock
On Windows, CLI Step A MUST reject NTFS Alternate Data Streams (`:` anywhere outside a single leading drive-letter prefix) prior to ancestry walk (`EXPORT_TARGET_REJECTED`).

#### Scenario: Windows NTFS alternate data stream export path rejects Step A pre-lock
- **WHEN** `sameview check demo-fixed.json --export-spec .\out.spec.ts:stream --json` runs on Windows
- **THEN** Step A rejects the non-drive `:` stream qualifier before any walk or lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects Win32 device and extended-length path prefixes
On Windows, CLI Step A MUST reject Win32 device and extended-length namespace prefixes (`\\.\`, `\\?\`, `\??\`) pre-lock (`EXPORT_TARGET_REJECTED`).

#### Scenario: Win32 device namespace prefix in export target rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec \\.\pipe\sameview-out`
- **THEN** Step A rejects the device namespace prefix pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects UNC network share paths pre-lock
On Windows, CLI Step A MUST reject UNC network paths (`\\server\share\...`) prior to ancestry verification (`EXPORT_TARGET_REJECTED`).

#### Scenario: UNC network share passed as Windows export target rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec \\fileserver\share\out.spec.ts`
- **THEN** Step A rejects the UNC share pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`) leaving network shares untouched

### Requirement: Windows Step A rejects drive-relative paths missing separator pre-lock
On Windows, CLI Step A MUST reject drive-relative arguments lacking a root separator (`C:foo`) prior to CWD resolution (`EXPORT_TARGET_REJECTED`).

#### Scenario: Windows drive-relative export argument rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec C:out.spec.ts`
- **THEN** Step A rejects the drive-relative path pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Windows Step A rejects reserved DOS, console, and superscript device names
On Windows, CLI Step A MUST reject reserved device basenames (`CON`, `CONIN$`, `CONOUT$`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`, `COM¹..³`, `LPT¹..³`, with or without extensions) as `EXPORT_TARGET_REJECTED`.

#### Scenario: Reserved Windows superscript COM1 or CONIN$ device basename rejects Step A pre-lock
- **WHEN** cold CLI runs on Windows with `--export-spec .\COM¹.spec.ts` or `--export-spec .\CONIN$.spec.ts`
- **THEN** Step A rejects the device basename pre-lock (`EXPORT_TARGET_REJECTED`, `exit 2`)

### Requirement: Preflight Step B rejects existing directories on export and report output paths
During Step B leaf verification, CLI preflight MUST reject any existing directory (`isDirectory()`) supplied to `--export-spec` or `--out` as `EXPORT_TARGET_REJECTED`.

#### Scenario: Existing directory passed as --export-spec rejects pre-lock untouched
- **WHEN** `sameview check demo-fixed.json --export-spec ./existing-dir --json` targets an existing directory
- **THEN** preflight rejects pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving `./existing-dir` untouched

### Requirement: Preflight rejects dangling symlinks on export targets before lock
Before lock acquisition, CLI preflight MUST reject any symlink or dangling symlink on `--export-spec` or `--out` as `EXPORT_TARGET_REJECTED` leaving it untouched.

#### Scenario: Dangling symlink export target rejects pre-lock without touching link
- **WHEN** `--export-spec` targets a dangling symlink inside an otherwise trusted directory
- **THEN** preflight aborts before lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving the dangling symlink untouched

### Requirement: Preflight rejects missing config ancestor directories cleanly as invalid_contract
When `<config-path>` is missing due to a non-existent ancestor directory, CLI preflight MUST abort `invalid_contract` while keeping valid clean output statuses `none`.

#### Scenario: Nonexistent config ancestor directory aborts pre-lock keeping valid output status none
- **WHEN** `sameview check ./no-such-dir/cfg.json --export-spec existing.spec.ts --json` runs beside valid non-aliased `existing.spec.ts`
- **THEN** preflight aborts pre-lock (`reasonCode: "invalid_contract"`, `cliExportStatus: "none"`, `cliReportStatus: "none"`, `exit 2`) leaving `existing.spec.ts` untouched

### Requirement: Preflight rejects dangling config symlink leaf cleanly as invalid_contract
When `<config-path>` points directly to a dangling symlink leaf inside a trusted directory, CLI preflight MUST abort `invalid_contract` leaving valid clean output targets `"none"`.

#### Scenario: Dangling config symlink leaf rejects pre-lock keeping clean export none
- **WHEN** `sameview check ./dangling-cfg.json --export-spec existing.spec.ts --json` hits a symlink leaf
- **THEN** preflight rejects `invalid_contract` (`cliExportStatus: "none"`, `exit 2`) leaving `existing.spec.ts` untouched

### Requirement: Preflight rejects hard-linked existing regular output leaves with nlink !== 1n
Before opening files or claiming locks, CLI preflight MUST reject any existing regular `--export-spec` or `--out` file with `nlink !== 1n` (`EXPORT_TARGET_REJECTED`).

#### Scenario: Hard-linked export target with nlink 2n rejects pre-lock untouched
- **WHEN** `--export-spec` points to an existing regular file having two hard links (`nlink === 2n`)
- **THEN** preflight aborts pre-lock (`EXPORT_TARGET_REJECTED`, `"<redacted-export-target>"`, `exit 2`) leaving both links untouched

### Requirement: Preflight rejects hard-linked config files with nlink !== 1n
Ahead of opening `<canonConfig>`, CLI preflight MUST reject any regular config file reporting `nlink !== 1n` as `invalid_contract`.

#### Scenario: Hard-linked config file with nlink 2n rejects invalid_contract pre-open
- **WHEN** `<config-path>` resolves to a regular file with two hard links (`nlink === 2n`)
- **THEN** preflight rejects pre-open (`invalid_contract`, `cliExportStatus: "none"`, `exit 2`)

### Requirement: POSIX config preflight rejects non-regular leaves ahead of open
POSIX preflight MUST inspect `lstat(canonConfig, { bigint: true })` ahead of `open()` and reject any existing non-regular `<config-path>` (`!isFile()` such as FIFO, socket, or device) immediately as `invalid_contract`.

#### Scenario: Existing POSIX FIFO config leaf rejects at preflight without opening
- **WHEN** `sameview check ./pipe-config.json --json` receives an existing POSIX named FIFO as positional config path
- **THEN** preflight `lstat` detects `!isFile()` before `open` and aborts cleanly (`invalid_contract`, `exit 2`)

### Requirement: POSIX config O_NONBLOCK open catches post-preflight FIFO swap via fd.stat
POSIX config loading MUST open `<canonConfig>` once with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` and verify `fd.stat({ bigint: true }).isFile()`, closing immediately without hanging if swapped to a FIFO after preflight.

#### Scenario: Post-preflight FIFO swap on config path fails cleanly on O_NONBLOCK fd.stat
- **WHEN** a regular `<config-path>` is swapped to a POSIX named FIFO after preflight before `open()` completes
- **THEN** `O_NONBLOCK` open + `fd.stat({ bigint: true })` detects `!isFile()` without blocking, closes `fd`, and exits `2`

### Requirement: POSIX config preflight lstat rejects untrusted owner pre-open
POSIX config preflight MUST inspect `lstat({ bigint: true })` ahead of opening `<canonConfig>` and reject `uid !== 0n && uid !== BigInt(process.geteuid())` pre-open (`invalid_contract`).

#### Scenario: Third-party owned POSIX config file rejects at preflight before open
- **WHEN** `sameview check ./foreign-config.json --json` targets a mode `0644` config owned by another non-root UID
- **THEN** preflight `lstat({ bigint: true })` rejects the untrusted UID before `open()` and exits `2` (`invalid_contract`)

### Requirement: POSIX config preflight lstat rejects group-world write permissions pre-open
POSIX config preflight MUST inspect `lstat({ bigint: true })` ahead of opening `<canonConfig>` and reject `(mode & 0o022n) !== 0n` pre-open (`invalid_contract`).

#### Scenario: Static group-writable POSIX config file rejects at preflight before open
- **WHEN** `sameview check ./writable-config.json --json` targets an existing regular config file at mode `0o100664n`
- **THEN** preflight `lstat({ bigint: true })` detects `(mode & 0o022n) !== 0n` before calling `open()` and exits `2` (`invalid_contract`)

### Requirement: POSIX single-fd config fstat rejects post-preflight chmod tampering before read
After opening `<canonConfig>` once, POSIX `fd.stat({ bigint: true })` MUST re-verify `(mode & 0o022n) === 0n` prior to calling `fd.readFile()` (`invalid_contract`).

#### Scenario: Post-preflight chmod 0664 swap rejects on opened-fd fstat before fd.readFile
- **WHEN** a mode `0644` config passes preflight and is `chmod 0664`d before `fd.stat({ bigint: true })` completes
- **THEN** opened-fd validation detects `(fdStat.mode & 0o022n) !== 0n`, closes `fd` without calling `fd.readFile()`, and exits `2` (`invalid_contract`)

### Requirement: POSIX single-fd config fstat rejects post-preflight hard-link tampering before read
After opening `<canonConfig>` once, POSIX `fd.stat({ bigint: true })` MUST re-verify `nlink === 1n` and preflight `{ dev, ino }` parity prior to calling `fd.readFile()`.

#### Scenario: Post-preflight link-count swap rejects on opened-fd fstat before fd.readFile
- **WHEN** an opened config handle reports `nlink === 2n` or shifted `bigint` `{ dev, ino }` at `fd.stat({ bigint: true })`
- **THEN** CLI closes `fd` unconditionally in `finally` without reading bytes and exits `2` (`invalid_contract`)

### Requirement: POSIX single-fd config fstat rejects post-preflight UID tampering before read
After opening `<canonConfig>` once, POSIX `fd.stat({ bigint: true })` MUST re-verify `uid === 0n || uid === BigInt(process.geteuid())` prior to calling `fd.readFile()`.

#### Scenario: Post-preflight UID shift rejects on opened-fd fstat before fd.readFile
- **WHEN** an opened config handle reports an untrusted third-party non-root `uid` at `fd.stat({ bigint: true })`
- **THEN** CLI closes `fd` cleanly in `finally` without calling `fd.readFile()` and exits `2` (`invalid_contract`)

### Requirement: Windows single-handle config load validates FileIdInfo 128-bit ID cleanly
When supported on a hardened NTFS `Win32 Trusted Volume Profile` volume, config handle loading MUST verify `GetFileInformationByHandleEx(..., FileIdInfo)` 128-bit `FILE_ID_128` against preflight baseline ahead of `fd.readFile()`.

#### Scenario: Windows config load matches FileIdInfo 128-bit ID on hardened NTFS volume
- **WHEN** cold CLI executes `sameview check .\demo-fixed.json --json` on a hardened NTFS volume supporting `FileIdInfo`
- **THEN** CLI matches 128-bit `FILE_ID_128` plus volume serial on the open handle prior to `fd.readFile()`

### Requirement: Windows single-handle config load validates FileStandardInfo link count === 1n
Ahead of reading config bytes on Windows, `GetFileInformationByHandleEx(..., FileStandardInfo)` MUST confirm `NumberOfLinks === 1n` on the open handle.

#### Scenario: Windows open config handle reporting NumberOfLinks 2n aborts pre-read
- **WHEN** an open Windows config handle reports `FileStandardInfo.NumberOfLinks === 2n`
- **THEN** CLI closes the handle pre-read (`invalid_contract`) and exits `2`

### Requirement: Windows handle identity falls back to BY_HANDLE_FILE_INFORMATION on legacy volumes
On legacy Windows volumes where `FileIdInfo` is unavailable, handle verification MUST fall back strictly to `GetFileInformationByHandle` (`BY_HANDLE_FILE_INFORMATION` 64-bit FileIndex, volume serial, and `nNumberOfLinks === 1n`).

#### Scenario: Legacy Windows volume lacking FileIdInfo falls back to BY_HANDLE_FILE_INFORMATION cleanly
- **WHEN** `FileIdInfo` returns unsupported on a legacy filesystem during `sameview check`
- **THEN** identity parity falls back cleanly to `BY_HANDLE_FILE_INFORMATION` 64-bit FileIndex and link count instead of Node `stat().ino`

### Requirement: Windows config handle check validates GetFinalPathNameByHandleW parity pre-read
On the opened `<canonConfig>` handle ahead of `fd.readFile()`, Windows verification MUST confirm `GetFinalPathNameByHandleW` alias parity closing and failing on mismatch.

#### Scenario: Post-open config handle path shift mismatched by GetFinalPathNameByHandleW aborts pre-read
- **WHEN** an opened Windows config handle resolves via `GetFinalPathNameByHandleW` to a distinct aliased path
- **THEN** CLI closes the handle without calling `fd.readFile()` and exits `2` (`invalid_contract`)

### Requirement: Windows config handle check verifies absence of FILE_ATTRIBUTE_REPARSE_POINT pre-read
On the opened `<canonConfig>` handle ahead of `fd.readFile()`, Windows verification MUST re-check `!(attributes & FILE_ATTRIBUTE_REPARSE_POINT)`.

#### Scenario: Open handle showing FILE_ATTRIBUTE_REPARSE_POINT aborts pre-read on Windows
- **WHEN** Windows handle attribute inspection detects `FILE_ATTRIBUTE_REPARSE_POINT` on an opened config handle
- **THEN** CLI closes the handle pre-read (`invalid_contract`) and exits `2`

### Requirement: Windows config handle check enforces trusted owner SID pre-read
Ahead of `fd.readFile()`, Windows handle verification MUST confirm the opened config handle owner SID matches current user, `BUILTIN\Administrators`, or `NT AUTHORITY\SYSTEM`.

#### Scenario: Windows open config handle owned by untrusted third-party SID aborts pre-read
- **WHEN** handle security descriptor lookup finds an untrusted owner SID on an open config file
- **THEN** CLI closes `fd` without calling `fd.readFile()`, emits `invalid_contract`, and exits `2`

### Requirement: Windows config handle check enforces effective non-INHERIT_ONLY_ACE DACL pre-read
Ahead of `fd.readFile()`, Windows handle verification MUST inspect the present non-null DACL rejecting any effective (`!(AceFlags & INHERIT_ONLY_ACE)`) untrusted write/delete/ACL `Allow` ACE and any unsupported callback ACE.

#### Scenario: Windows config file handle granting Users effective WriteData rejects before read
- **WHEN** `<canonConfig>` handle inspection finds a present DACL granting `Users` effective `WriteData` access pre-read
- **THEN** CLI closes the handle before calling `fd.readFile()`, emits `invalid_contract`, and exits `2`

### Requirement: Cooperative lock revalidates opened_handle config identity under held lock
When `configProofMode === "opened_handle"`, CLI MUST re-verify `openedMeta` lossless file identity and handle trust under the held export lock.

#### Scenario: Replaced opened_handle config under held lock rejects invalid_contract
- **WHEN** `<config-path>` is swapped to a distinct `{ dev, ino }` after Stage 2 `opened_handle` read
- **THEN** under-lock revalidation detects identity drift, aborts cleanly, and exits `2`

### Requirement: Cooperative lock revalidates metadata_unopened config without requiring handle
When `configProofMode === "metadata_unopened"`, CLI MUST re-run metadata trust checks under lock against the retained Stage 1 `configFileId` without opening a handle.

#### Scenario: Replaced metadata_unopened trusted regular config under held lock leaves stale export untouched
- **WHEN** an `EACCES` unreadable `metadata_unopened` config is replaced with a distinct trusted regular file (`dev/ino` or native `FileId` mismatching `configOutcome.configFileId`) under held lock
- **THEN** identity comparison against retained `configFileId` detects the replacement, leaves any stale `--export-spec` file untouched, and exits `2` (`invalid_contract`)

### Requirement: Cooperative lock revalidates missing_leaf config remains ENOENT under held lock
When `configProofMode === "missing_leaf"`, CLI MUST confirm under held lock that `<canonConfig>` remains absent (`ENOENT`) cleanly ahead of stale export unlink.

#### Scenario: Missing-leaf config swapped to symlink under held lock aborts cleanly
- **WHEN** `missing-config.json` is replaced with a symlink after Stage 2 `missing_leaf` before under-lock check
- **THEN** under-lock `missing_leaf` check aborts `invalid_contract` (`exit 2`) without unlinking stale targets

### Requirement: Cooperative lock revalidates output target lockedTargetBaseline under held lock
Immediately under held lock, CLI MUST verify `<canonTarget>` still matches preflight `lockedTargetBaseline` (`dev/ino` or native `FileId`, `nlink === 1n`, trusted leaf permissions/ACL), releasing own lock untouched on shift.

#### Scenario: Replacing absent --export-spec target ahead of lock acquisition rejects EXPORT_TARGET_REJECTED
- **WHEN** another process replaces absent `out.spec.ts` with an unexpected file before `out.spec.ts.sameview.lock` validates baseline
- **THEN** CLI detects baseline shift under lock, releases own lock cleanly without touching `out.spec.ts`, and exits `2`

### Requirement: Publishing creates POSIX temp file with strict 0o600 mode
Under held lock on POSIX, publishing MUST create its temporary output file at mode `0o600` (`(fd.stat({ bigint: true }).mode & 0o777n) === 0o600n`).

#### Scenario: Publishing temp file on POSIX enforces mode 0o600 cleanly
- **WHEN** `sameview check demo-fixed.json --export-spec out.spec.ts --json` creates its unique temporary file on POSIX under held lock
- **THEN** temp creation enforces `0o600` `fd.stat({ bigint: true })` before writing bytes

### Requirement: Publishing verifies POSIX temp handle has clean Darwin extended ACLs
On macOS under held lock, publishing MUST verify `acl_get_fd_np(fd, ACL_TYPE_EXTENDED)` returns no untrusted ACL entries before writing.

#### Scenario: Darwin temp handle carrying untrusted inherited ACL aborts pre-write
- **WHEN** an inherited Darwin extended ACL grants untrusted write rights on a newly created temp handle
- **THEN** `acl_get_fd_np` detects the ACL pre-write, unlinks temp, and aborts `EXPORT_TARGET_REJECTED` (`exit 2`)

### Requirement: Publishing creates Windows temp file with owner-only present non-null DACL
Under held lock on Windows, publishing MUST apply an explicit owner-only present non-null NTFS DACL security descriptor when creating temporary output files.

#### Scenario: Publishing temp file on Windows applies restrictive owner-only DACL at creation
- **WHEN** `sameview check demo-fixed.json --export-spec X:\trusted\out.spec.ts --json` creates its unique temp file under held lock
- **THEN** temp handle inspection confirms present non-null owner-only DACL ahead of writing bytes

### Requirement: Publishing fsyncs temp handle ahead of atomic rename
Prior to atomic `rename`, publishing MUST call `fd.sync()` on the opened temporary handle ensuring bytes flush durably before replacing target.

#### Scenario: Temp output write calls fd.sync ahead of atomic rename
- **WHEN** `sameview check demo-fixed.json --export-spec out.spec.ts --json` writes its temp output inside a trusted directory
- **THEN** `fd.sync()` flushes temp contents ahead of target replacement (`cliExportStatus: "published"`, `exit 0`)

### Requirement: Publishing verifies temp handle lossless identity parity before rename
After `fd.sync()` and prior to atomic `rename`, publishing MUST verify temp path vs open handle lossless identity parity.

#### Scenario: Tampered temp file identity between write and rename aborts pre-rename
- **WHEN** temp file `{ dev, ino }` or native `FileId` shifts before atomic `rename` after `fd.sync()`
- **THEN** lossless temp handle check aborts pre-rename rejecting `EXPORT_TARGET_REJECTED` cleanly without overwriting target

### Requirement: Publishing verifies temp handle nlink === 1n before rename
After `fd.sync()` and prior to atomic `rename`, publishing MUST confirm temp handle `nlink === 1n`.

#### Scenario: Temp file gaining external hard link before rename aborts pre-rename
- **WHEN** temp file `nlink` rises above `1n` ahead of atomic `rename`
- **THEN** link-count check aborts pre-rename rejecting `EXPORT_TARGET_REJECTED` cleanly without overwriting target

### Requirement: Publishing re-verifies lockedTargetBaseline immediately before atomic rename
Immediately prior to atomic `rename` after temp checks, publishing MUST re-verify `lockedTargetBaseline` on the destination target and reject any shift with `EXPORT_TARGET_REJECTED`.

#### Scenario: Stage 5 target swap immediately prior to atomic rename aborts with EXPORT_TARGET_REJECTED
- **WHEN** `--export-spec out.spec.ts` changes identity or permissions under held lock immediately before atomic `rename` after Stage 4 `PASS`
- **THEN** Stage 5 catches the shifted `lockedTargetBaseline`, deletes temp cleanly, emits `EXPORT_TARGET_REJECTED`, preserves `PASS`, and exits `2`

### Requirement: Missing-config withheld run unlinks stale verified regular export target
On `ENOENT` missing-config runs with `--export-spec`, CLI MUST unlink verified stale regular target under held lock cleanly ahead of release.

#### Scenario: Valid ENOENT config leaf unlinks stale target under held lock
- **WHEN** `sameview check ./missing-config.json --export-spec out.spec.ts --json` fails at a trusted `ENOENT` config leaf beside existing regular `out.spec.ts`
- **THEN** CLI verifies `lockedTargetBaseline` and unlinks `out.spec.ts` cleanly

### Requirement: Missing-config withheld run releases lock and emits config_load_failed exiting 2
After stale-target unlink succeeds under missing config, CLI MUST release its sibling lock cleanly and emit `config_load_failed` exiting `2`.

#### Scenario: Valid ENOENT config leaf releases sibling lock and emits config_load_failed exiting 2
- **WHEN** stale-target unlink finishes cleanly on `./missing-config.json --export-spec out.spec.ts`
- **THEN** CLI removes `out.spec.ts.sameview.lock`, emits `config_load_failed`, and exits `2`

### Requirement: Lock creation opens exclusively with read-write access
CLI lock creation MUST open `<canonTarget>.sameview.lock` exclusively with write permissions (`O_CREAT | O_EXCL | O_RDWR | O_NOFOLLOW` `0o600` on POSIX; `CREATE_NEW` `GENERIC_READ | GENERIC_WRITE` on Windows).

#### Scenario: Exclusive lock creation rejects concurrent EEXIST lock holder
- **WHEN** `<canonTarget>.sameview.lock` already exists when CLI opens the lock exclusively
- **THEN** `O_EXCL` / `CREATE_NEW` fails with `EXPORT_LOCK_CONFLICT` cleanly without touching existing lock bytes

### Requirement: Lock creation writes and flushes durable ownership nonce cleanly
After exclusive lock open, CLI MUST write and `fsync` / `FlushFileBuffers` a unique ownership nonce token before holding the lock.

#### Scenario: Lock creation stores durable nonce inside newly claimed .sameview.lock
- **WHEN** `sameview check demo-fixed.json --export-spec out.spec.ts --json` claims `out.spec.ts.sameview.lock`
- **THEN** lock creation writes and flushes a unique ownership nonce cleanly ahead of under-lock work

### Requirement: Failed nonce flush cleans still-open verified lock handle cleanly
If exclusive lock creation succeeds and writing or flushing its nonce fails, CLI MUST verify the still-open handle against the lock path ahead of cleanup unlink.

#### Scenario: Verified open lock handle unlinks cleanly after failed nonce fsync
- **WHEN** `O_EXCL` lock creation succeeds yet `fsync` fails cleanly while handle identity still matches the lock path
- **THEN** verified handle cleanup removes own lock cleanly without leaving stale lock behind

### Requirement: Unprovable lock handle identity on failed nonce write emits EXPORT_UNLINK_FAILED
When nonce write/flush fails and handle-to-path identity cannot be verified on the lock path, CLI MUST refuse to unlink and emit `EXPORT_UNLINK_FAILED` (`exit 2`).

#### Scenario: Unprovable handle identity on failed nonce flush leaves foreign file and emits EXPORT_UNLINK_FAILED
- **WHEN** nonce `fsync` fails and lock path handle-to-path identity check mismatches
- **THEN** CLI skips `unlink` preserving the foreign file and exits `2` with `EXPORT_UNLINK_FAILED`

### Requirement: Failed cleanup unlink after failed nonce flush emits EXPORT_UNLINK_FAILED
When nonce write/flush fails and `unlink` of the verified handle fails (`EACCES`), CLI MUST report `EXPORT_UNLINK_FAILED` cleanly (`exit 2`).

#### Scenario: Cleanup unlink EACCES after failed nonce flush emits EXPORT_UNLINK_FAILED
- **WHEN** nonce `fsync` fails on a verified handle whose cleanup `unlink` rejects with `EACCES`
- **THEN** CLI emits `EXPORT_UNLINK_FAILED` with stderr warning and exits `2`

### Requirement: Lock unlock verifies lock own lossless identity before unlinking
Ahead of unlinking `<canonTarget>.sameview.lock`, CLI MUST verify the lock path's own lossless identity (`bigint` `{ dev, ino }` on POSIX / native `FileIdInfo` on Windows) independently of `<canonTarget>`.

#### Scenario: Foreign replacement lock file mismatched on lossless identity stays untouched at unlock
- **WHEN** `<canonTarget>.sameview.lock` is replaced externally changing its `dev/ino` or native `FileId` before unlock
- **THEN** unlock detects foreign identity, leaves the foreign lock untouched, and fails closed with `EXPORT_UNLINK_FAILED`

### Requirement: Lock unlock verifies stored nonce token before unlinking
Ahead of unlinking `<canonTarget>.sameview.lock`, CLI MUST confirm its stored ownership nonce token matches our lock handle regardless of `<canonTarget>` disposition.

#### Scenario: Foreign lock carrying mismatched nonce fails closed with EXPORT_UNLINK_FAILED
- **WHEN** `<canonTarget>.sameview.lock` carries a foreign nonce token at unlock time
- **THEN** unlock refuses unlinking the foreign file and emits `EXPORT_UNLINK_FAILED` cleanly
