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
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

## Stage 7 — Release and maintainer retention
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

## Stage 8 — Scheduled evidence drift check
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD
