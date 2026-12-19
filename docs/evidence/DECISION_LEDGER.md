# SameView Decision Ledger

Chronological milestone slots. Keep future stages empty until their work is completed and verified. Record dated SHAs, escalation triggers, rejected suggestions, and verification outcomes as each stage completes.

## Stage 1 — Governance, anchor issue, and ledger
- Date: 2026-12-16
- SHA: `c501ab4f841fe712e705e57cd78b268dedb8461d` (Task 1.1 scaffold)
- Model / effort: `[gpt-6-luna · low]`
- Escalation triggers: none recorded.
- Rejected suggestions: none recorded.
- Verification: `npm install` succeeded; `npm test` passed (1 test); `openspec validate "sameview-mvp" --strict --json` passed (1/1); working tree clean after Task 1.2 commit.

## Stage 2 — Pinned oracle fixtures and demand gate

### Task 2.1 — Pinned fixture builds

- Date: 2026-12-16
- Fixture pin: `1.0.0`, with Git tree `d1222a7b1675591c7caf953dcea0ff3fae44c5ef` for `fixtures/`.
- Model / effort: `[gpt-6.2-sol · medium]`
- Escalation triggers: none recorded.
- Rejected suggestions: none recorded.
- Verification: `npm test` passed all 13 tests across 2 files. The fixture suite checks all 105 catalog entries, pinned Chromium DOM and storage truth, loopback HTTP headers and redirects, staged evidence and PNG decoding, and listener shutdown. `npm run typecheck` and strict OpenSpec validation passed. Standalone server startup served `/VERSION` as `1.0.0`.

### Task 2.2 — External oracle freeze

- Date: 2026-12-16
- Oracle SHA: `c4936cd5d60f46d0a973e44452e5a2c218d574b3` in sibling `../sameview-oracle`, against fixture version `1.0.0`.
- Model / effort: `[gpt-6.2-sol · medium]`
- Verification: `fixture-truth.spec.ts` passed 16/16, with zero failures, skips, or retries, using Playwright `1.66.0` and sandboxed Chromium headless shell `160.0.8195.19`. All 105 unique scaffold cases match the Decision 4 manifest and the pinned fixture input catalog. Candidate drivers and the Day 14 executions are pending.

### Task 2.3 — Day 7 demand and readiness evidence

- Date: 2026-12-16
- Model / effort: `[gpt-6.2-sol · medium]`
- Evidence: The counterbalanced protocol, verified fixture result, and pre-code sample reports are recorded in [the maintainer check](../validation/week1-maintainer-check.md).
- Gate: The external maintainer comparisons and Week 2 PR install commitment remain pending human execution. Task 2.3 remains open.
- Orchestrator authorization: On 2026-12-16 the user deferred the external maintainer trials in Task 2.3 to the human post-build launch checklist and explicitly authorized Stage 3 implementation to proceed immediately, starting with Task 3.1. The pending human evidence remains tracked in the maintainer check.

## Stage 3 — Mode A CLI, hardening, demo, and Mode B

### Task 3.1 — Strict contracts and sanitized errors

- Date: 2026-12-16
- Commit: `feat(stage3): implement strict contracts, re2js policy, and sanitized errors (Task 3.1)`.
- Decision: Proceed under the Task 2.3 deferral recorded above. Validate closed v1 contracts and output schemas from own data properties. Use the existing `re2js@2.11.0` pin with a pre-compilation syntax check and fail-closed input limits. Rebuild foreign errors from closed outcomes before exposing them.
- Fixture compatibility: Rewrote the route expression in the multi-hop scenario config to preserve its accepted paths and queries under the nested-quantifier rule.
- Verification: Observed failing Vitest regressions before implementing the boundaries and fixes. `npm test` passed all 87 tests, including the sandboxed Chromium sender-context check. `npm run typecheck` and `openspec validate "sameview-mvp" --strict --json` passed. Browser-target bundling of the public core entry point passed.

### Task 3.2 — Mode A CLI vertical slice

- Date: 2026-12-16
- Commit: `feat(stage3): implement Mode A vertical slice, replay CDP lifecycle, LCS compare, and CLI check (Task 3.2)`.
- Decision: Compare the relative order of common IDs by comparing the two shared-ID projections. For unique IDs this is equivalent to testing whether the LCS covers all common IDs. Run anonymous replay in a separate sandboxed Chromium process with bounded IPC and use Koffi for the Win32 Job Object and Linux child subreaper APIs.
- Verification: `npm run typecheck`, `npm test` (111 tests), and both Playwright projects passed on Windows and in a non-root Ubuntu 22.04 Playwright container with sandboxed Chromium. Strict OpenSpec validation passed. The replay crash and invalid-IPC regressions initially found surviving descendants, and the abort regression initially reported `navigation_failed`. The fixes passed those regressions and the timeout cleanup check.
- Cold consumer: Installed the packed core and CLI tarballs in a separate temporary project. `demo-fixed` passed (exit 0), `demo-broken` reported 2 to 7 rows (exit 1), and `demo-deceptive-substitute` reported missing `#108` and extra `#119` at 2 to 2 rows (exit 1).
- Verification limits: Hosted GitHub Actions and macOS were outside the available verification environment. The Linux dependency audit reported existing Vitest development-dependency advisories and found zero production advisories.

### Task 3.3 — Page ownership, guarded reload, and offline demo

- Date: 2026-12-16
- Commit: `feat(stage3): add diagnoseStorageIllusion, 5-variant sameview demo, and reload tests (Task 3.3b)`.
- Reload decision: Keep the sender page under the same exclusive owner through the secondary check. Bind the observed reload to one requested navigation, one started navigation, and the first document request for that loader. Check closure and navigation drift before classifying a correlated transport failure. Preserve the primary `MISMATCH` and flag a storage illusion only when the replacement snapshot matches. [Chrome DevTools Page protocol](https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Page.pdl#L1316)
- Offline demo decision: Bundle fixture version `1.0.0` and the canonical contract with the CLI. The authorized five-variant list specifies `order-swap` for the fourth case. Decision 1 lists `deceptive-unfiltered` in that slot. The demo checks the select, chip label, verdict, ordered result IDs, diff and reload field for each case. Only `storage-illusion` enables the reload diagnostic.
- Verification: Observed failing tests before implementing the reload, demo, final frame-tree veto and nested worker process attribution. On Windows, `npm run typecheck`, `npm test` (177 tests), `npx playwright test` (36 tests), and strict OpenSpec validation passed. The two-hop 302 test observed both canonical redirects and zero second-origin requests. Demo crash and timeout tests confirmed nested descendant exit and empty stderr.
- Cold consumer: Installed both packed tarballs offline into a separate temporary consumer and ran `sameview demo` successfully against its bundled fixtures.

### Task 3.4 — Mode B revision snapshots and deadline probes

- Completed 2026-12-17 in `feat(stage3): implement Mode B revisionLocator snapshot loop and deadline probes (Task 3.4)`.
- Sender, replay, baseline, and reload capture share the monotonic deadline and document promotion checks. Mode B brackets Playwright locators with isolated-world revision reads. The terminal probe recomputes locator errors against live readiness and document identity, and a clean unsettled read clears earlier revision instability.
- The first regressions reproduced a readiness error without a valid revision, incorrect terminal probing after revision cardinality changed, and premature result validation on an unchanged token. The readiness-cardinality fixture now adds a second readiness marker while keeping one revision marker.
- `npm run typecheck`, `npm test` (179 tests), `npx playwright test` (92 tests across Chromium and Sentinel), and `openspec validate "sameview-mvp" --strict --json` (1/1) passed on Windows with sandboxed Chromium.

## Stage 4 — Export, CI evidence, and release gates
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

### Task 4.1 — CLI export and report publication

- Date: 2026-12-17
- Decision: Keep the existing core report and verdict contracts. The CLI verifies the literal ancestry before reading config, holds the export lock through the browser check, then writes the optional report under its own lock. The failure envelope uses closed codes and only permits an approved basename on write and unlink faults.
- Native trust: Reuse Koffi for Win32 file and NTFS security metadata, Darwin ACLs, and Linux filesystem flags. Stage 2 reads the already verified config handle. Output files use exclusive creation, private permissions, a durable lock nonce, and handle-to-path identity checks before removal or publication. The trust boundary excludes unprivileged third parties. Same-UID writers and administrators share the trusted identity boundary.
- Test fixtures: Positive CLI tests need a trusted ancestry. On POSIX they default to the working directory. On Windows they use `SAMEVIEW_TRUSTED_TEST_ROOT` on a hardened local NTFS volume whose root and descendants pass the trust profile. Native Win32 handle, ACL, hard-link, and namespace tests also run on the default Windows machine.
- Verification: `npm run typecheck`, `npx playwright test` (47 passed), and `openspec validate "sameview-mvp" --strict --json` passed. `npm test` passed on Windows (198 passed, 33 skipped) and in `mcr.microsoft.com/playwright:v1.66.0-jammy` as a non-root user with sandboxed Chromium (227 passed, 4 skipped). Additional Linux tests passed on an ext4 directory with clear filesystem flags and a ramfs directory with unverified lookup semantics. A separate Linux consumer installed both npm tarballs and completed `--export-spec` and `--markdown --out` with a `PASS` verdict and JSON stdout.
- Verification limits: This session could not create the hardened NTFS volume because Windows denied VHD provisioning. The Docker Desktop kernel rejected mounting casefold-enabled ext4 because it lacks `CONFIG_UNICODE`. Darwin is unavailable in this session. Task 4.1 remains open for these platform checks. The Task 2.3 maintainer trials remain in the post-build launch checklist.

### Task 4.2 — Packed candidate and CI evidence viewer

- Date: 2026-12-19
- Decision: Build the Next.js static issue queue and five-variant evidence viewer. Install both candidate npm tarballs in an external consumer, verify the public API and executable CLI, run the real pinned fixture checks using the packed core, and capture the recipient PNGs in fresh sandboxed Chromium contexts. Generate the manifest before the static build with the candidate SHA, fixture version 1.0.0, and exact artifact SHA-256 hashes.
- Trust boundary: The viewer validates the closed manifest, exact source origin and redirect-free fetches, byte digests, closed reports, Decision 1 controls and ordered ID diffs, reload shape, and PNG signature and decoding before rendering Blob ObjectURLs or granting verified status. Clean recipient links bypass sender storage.
- Verification: The initial positive viewer test failed against the placeholder. `npm run typecheck`, `npm --workspace apps/demo run build`, `npm test` (198 passed, 33 existing platform skips), `npx playwright test` (71 passed, including 24 demo tests), and strict OpenSpec validation all passed locally on Windows.
- CI staging: The candidate workflow packs and installs before entering a loopback-only Linux network namespace with a cleared environment and no deployment credentials. The shared browser-check script builds the static demo, runs the positive viewer gate and regressions, and serves both the installed CLI fixture server and the static demo prior to invoking the external oracle.
- Verification limits: Hosted Linux CI has not run in this session. The local external oracle at c4936cd5d60f46d0a973e44452e5a2c218d574b3 has only frozen case definitions and deliberately failing pending candidate drivers. Its remote is not configured. The workflow accepts the external repository via SAMEVIEW_ORACLE_REPOSITORY and reports the gate pending when it is absent. Day 14 oracle repetitions, external-URL and maintainer-PR execution remain pending. The Task 2.3 maintainer comparisons and scheduled trial commitment remain deferred to the post-build launch checklist by orchestrator authorization.

## Stage 5.1 — Decision 4 candidate oracle and cold-install gate
- Date: 2026-12-19.
- Candidate code SHA: `7d99455fe0f51a75247abdef7c368e1db46adb0a`. External oracle driver SHA: `5141e8dc36f633708fa8729059776f4554bebbe7` (the frozen Decision 4 manifest and fixture truth files retain their Stage 2 content).
- Decision: Run the 105 frozen case IDs across the CLI, guarded sender worker, standalone consumer and built static demo. Use the pinned fixture server and `stageConsumer()` to pack and install both candidate tarballs. Each standalone regression installs its own pinned Playwright, re2js and koffi dependencies. The CLI provides primary check verdicts for the four storage/reload rows, and the packed guarded-page API supplies their live-page reload diagnostics. The off-origin captured-runtime row also uses the packed guarded-page API because the CLI accepts setup URLs. No product API change was required.
- Environment: Docker `mcr.microsoft.com/playwright:v1.66.0-jammy`, Linux, Node v26.15.0, unprivileged `pwuser` (UID 1000), real sandboxed bundled Chromium 160.0.8195.19, Playwright and @playwright/test 1.66.0, re2js 2.11.0, zero retries. Browser execution used a disconnected Docker network with only loopback and cached dependencies. The Linux `cli-untrusted-ancestry-dir` run proved `/tmp` was root-owned (`uid 0`) and mode `1777`, above the private `0700` subdirectory. Windows ACL equivalence was not used for this run.
- Cold install/onboarding smoke: exactly **29,748 ms (29.748 s)** measured from before `stageConsumer()` packing through the separate standalone test exit, including fresh npm package installation, `npx playwright install chromium` (already provisioned in the image, exit 0), `sameview demo` (exit 0), `sameview check config.json --export-spec regression.spec.ts` on the deceptive-substitute fixture (exit 1, `MISMATCH`, missing `#108`, extra `#119`, `cliExportStatus: published`), independent offline installation of the standalone consumer dependencies and fixed-build replay (1 passed, exit 0). This is below 30 minutes. The package cache was preseeded for egress isolation, and the project has no root README, so the specified onboarding sequence was exercised directly against the pinned fixture.
- Verification: `npm --prefix SameView run typecheck` passed on Windows and Linux; `npm test` in the Linux SameView checkout passed **227 tests, 4 platform-specific skips, 8/8 suites** (84.39 s); `npx playwright test` passed **74/74** (33.8 s), including the named positive viewer, malformed report, parsed-verdict and standalone regressions; `npm --prefix sameview-oracle run test:oracle -- --fully-parallel --workers=4 --retries=0` passed **105/105** (1.3 min, zero retries) with fresh staged consumers and independent standalone installs. Strict OpenSpec validation passed 1/1.
- CI: The hosted Ubuntu candidate job has a 30-entry repetition matrix with fail-fast disabled, pinned external driver commit, `npx playwright install chromium --with-deps`, cold tarball staging, static demo build, focused regressions, a packed `sameview demo` smoke, loopback-only browser namespace with cleared credentials and `test:oracle -- --retries=0`. All 30 hosted repetitions are configured and remain unexecuted. The external oracle has no configured remote and must be published with `SAMEVIEW_ORACLE_REPOSITORY` set before the hosted gate can run. Missing checkout fails the job. Task 5.1 is checked for the requested local implementation, verification and configured matrix milestone; hosted matrix evidence remains pending.
- Escalation triggers: The Windows filesystem does not implement the POSIX sticky-ancestry case, so the final full oracle and focused tests were executed in Linux Docker. Initial copied directory modes were group/world writable and triggered legitimate trust rejections; the Linux checkout permissions were corrected before the clean runs. The Task 2.3 external maintainer comparison remains deferred by the recorded orchestrator authorization.
## Stage 5 — Demo polish and contributor fixture
- Date: 2026-12-19
- Task: 5.2 — responsive demo and reload recovery
- Decision: Add Playwright layout checks at 1440x900 and 390x844 for visible queue controls and verified evidence, with no horizontal document overflow. Existing clean-recipient storage guard, viewer error states, and sender reload recovery remain covered.
- Verification: `npx playwright test tests/e2e/demo-evidence.spec.ts` passed (26/26); both viewports had no horizontal overflow. No CSS change was needed.

## Stage 5.3 — Contributor fixture
- Date: 2026-12-19
- Task: 5.3 — contributor fixture workflow
- Model / effort: `[gpt-6-luna · low]`
- Decision: Keep the frozen Decision 4 catalog and pinned HTTP build unchanged. Add a contributor guide and skill, then demonstrate the workflow with a clean-recipient browser fixture bundle using the real pinned loopback server. No files under `packages/core` were changed.
- Escalation triggers: none.
- Rejected suggestions: none.
- Verification: `npx playwright test tests/e2e/clean-recipient-fixture.spec.ts` passed (1/1) in sandboxed Chromium; `npm test` passed (198 passed, 33 skipped); `openspec validate "sameview-mvp" --strict --json` passed (1/1). Commit: Task 5.3 contributor fixture.

## Stage 6 — Blinded independent review

### Task 6.1 — Fresh-context blinded review (2026-12-19)

Reviewer configuration requested by user override: `gpt-6.2-sol · medium` (recorded as requested; runtime model/effort not independently verified). Source-only review restricted to the ten named core/CLI files and active change specs. Dispositions recorded before inspecting fixture/oracle artifacts, history, or demo implementation.

| Opaque case | Blinded disposition |
| --- | --- |
| case-1 | MISMATCH, CLI exit 1. Assignee control has matched=false, senderValue=priya, recipientValue=anyone when approved. idDiff.matched=false for the intended two-to-seven-row expansion; senderCount=2, recipientCount=7, missingCount=0, extraCount=5, missingIds=[], extraIds=[#102, #111, #114, #119, #122], orderMismatch=false if the original two IDs survive in order. Exact ID membership/order is not implied by row count alone. |
| case-2 | MISMATCH (exit 1). Assignee matched=true; idDiff.matched=false, senderCount=2, recipientCount=2, missingCount=1, extraCount=1, senderIds=[#104, #108], recipientIds=[#104, #119], missingIds=[#108], extraIds=[#119], orderMismatch=false (shared #104 preserves order). |
| case-3 | Primary MISMATCH (exit 1). With requested diagnostic, successful bound sender-document reload and unchanged revision, reloadDiagnostic={reloadVerdict: PASS, storageIllusionSuspected: true}. No reloadReason. Recipient replay remains the primary comparison. |
| case-4 | Zero link and html AST tokens. allowPaths=[] suppresses public URLs; report JSON punctuation is numeric-entity encoded. Markdown walks recursive tokens and rejects unexpected links, HTML, or images. |
| case-5 | Required pre-lock disposition: INCOMPLETE/invalid_contract, cliExportStatus=failed, cliExportError.code=EXPORT_TARGET_REJECTED, target=<redacted-export-target>, exit 2. inspectPath walks every ancestor and delegates POSIX metadata validation; Stage 1 rejects before configuration load, lock or browser run. The actual POSIX permission predicate resides outside the blinded file list. |

Evidence: check.ts (preconditions, revision parity, reload isolation); modeA.ts and replay.ts (settled snapshots); reporters.ts (raw-state comparison, disclosure, Markdown token guard); contract.ts and errors.ts (closed schemas/outcomes); checkCommand.ts and pathTrust.ts (preflight/exit mapping). Requirements: context-isolation-replay (control mismatch, shared-ID relative order), fidelity-diagnostics (bound reload and CLI outcomes), safe-reporting-and-export (redaction, AST safety, blanket writable ancestor ban).

Edge findings / escalation:
- Accepted scope qualifications: counts and orderMismatch require publishableCount=true; all four ID arrays require every observed ID approved, otherwise arrays are null. Control values and keys require separate approvals; raw-state matched flags survive redaction. Case 1 assumes the spec-defined two-to-seven expansion; row counts alone cannot identify exact set membership.
- Accepted reload distinction: only expectShareable with diagnoseStorageIllusion enabled reloads the original sender document. A reload of a clean recipient is insufficient to establish this diagnostic.
- Rejected candidate defects: equal counts do not establish row equality; a successful reload cannot upgrade primary mismatch; entity-encoded Markdown labels cannot create approved URL links; a private child does not exempt a writable ancestor under the spec. Escalate a demonstrated deviation in raw comparison, primary verdict, recursive AST safety, or pre-lock path rejection to a regression test and minimal fix before claiming completion.
- Blinded limitation: compareIds, redactPublicUrl and posixMetadata implementations are delegated outside the allowed files; dispositions use their specified contracts and visible call paths.
- **0 blocking defects** established within the blinded scope. No behavioral changes required.
- Reviewed candidate SHA: `17a93f77c073c461973bae9fa0bef34918678d99`.
- Post-disposition source confirmation: compareIds computes set differences and shared relative order; redactPublicUrl rejects every path with an empty allowlist; posixMetadata rejects any group/world-writable entry, including sticky ancestors. All three confirm the blinded predictions.
- Verification: `npm test` passed (198 passed, 33 skipped, 8/8 suites), including the cold standalone export regression; `npm run typecheck` passed; strict OpenSpec validation passed 1/1. No behavioral change triggered another cold-install RC gate. POSIX-only runtime validation remains supported by the recorded Stage 5.1 Linux evidence; this review ran on Windows.

## Stage 7 — Release and maintainer retention
- Date: 2026-12-19
- Task: 7.1 — local release candidate smoke and launch checklist.
- Candidate commit: `2b4ffbd` (`chore(stage7): verify RC smoke, document launch checklist, and prepare v0.1.0 (Task 7.1)`); annotated tag `v0.1.0` points to this release commit.
- Verified locally: `npm --workspace apps/demo run build` produced static `/`, `/_not-found`, and `/issues` pages; `node apps/demo/scripts/stage-consumer.mjs` completed a cold tarball install; `apps/demo/scripts/audit-ci-manifest.mjs` passed for all five variants with fixture `1.0.0` and the current SHA; the checked-in Stage 5.1 Linux cold-install run passed the packed CLI deceptive-substitute case (`MISMATCH`, missing `#108`, extra `#119`) and public-safety checks. The Windows direct packed-CLI rerun returned `INCOMPLETE/invalid_contract` because the CLI's POSIX path-trust checks fail closed on this host; no Windows CLI pass is claimed.
- Release checklist (human execution pending):
  - [x] Local RC build and cold-install tarball staging.
- [x] `v0.1.0` annotated Git tag created on release commit `2b4ffbd`.
  - [ ] Push commit and tag to the configured GitHub remote: `git push origin main --tags`
  - [ ] Deploy the built static site to Vercel Live: `vercel deploy apps/demo/out --prod` (Vercel CLI is not logged in).
  - [ ] Publish the package to npm: `npm publish`.
  - [ ] Install the check on an external maintainer PR and retain it through the next maintainer PR; no external PR retention evidence exists yet.
- External status: Vercel CLI returned HTTP 402 fair-use block. Configure `apps/demo/out` for GitHub Pages at https://shubhampandey567.github.io/SameView/; deployment is via the Pages workflow on push to `main` or manual dispatch. GitHub remote push/release, npm registry publication, and external maintainer PR retention remain pending.
- Escalation triggers: any post-tag source change requires rebuilding evidence and retagging a new release commit; any mismatch in manifest SHA/fixture version or variant digests blocks deployment.
- Rejected suggestions: none.
- Verification: static demo build passed; cold tarball staging passed; evidence auditor passed (`ok: true`, five variants); strict OpenSpec validation passed 1/1. Commit `2b4ffbd` and annotated tag `v0.1.0` created.

## Stage 8 — Scheduled evidence drift check
- Date: 2026-12-19
- Task: 8.1 — scheduled CI manifest drift audit.
- Decision: Add a daily GitHub Actions schedule (06:00 UTC) and manual dispatch for the CI evidence manifest auditor. The post-release Codex Automation schedule is documented as: daily at 06:00 UTC, run `node apps/demo/scripts/audit-ci-manifest.mjs` with expected release commit SHA and fixture version, then report manifest drifts.
- Stale fixture: `stale-manifest-fixture` is constructed in a temporary directory by copying valid generated evidence, then altering commit SHA and the `broken` report digest; the test asserts the exact `broken` variant and expected/actual SHA.
- Verification: `npm run typecheck`, `npx vitest run tests/drift-audit.test.ts` (2 passed), and `openspec validate "sameview-mvp" --strict --json` passed. `git diff --check` passed.

### Task 8.2 — Final evidence pack, cleanup, and archive
- Date: 2026-12-19
- Model / effort: `[gpt-6-luna · low]`
- Decision: Compile `CODEX_EVIDENCE_PACK.md` from this ledger and the complete main-branch commit history. Preserve unresolved human, hosted, and platform gates as pending; mark only Task 8.2 complete.
- Cleanup: Removed `.sameview-rc-consumer/` and `.sameview-rc-work/` with Node `fs.rmSync` as requested.
- Verification: Strict OpenSpec validation and archive recorded in the final evidence pack/commit. Delta specs synced to `openspec/specs/` before archive.
- Pending: Task 2.3 maintainer trials; Task 4.1 unavailable platform checks; GitHub push, Pages workflow deployment, npm publish, and all 30 hosted CI repetitions.
