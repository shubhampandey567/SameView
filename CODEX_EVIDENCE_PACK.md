# SameView — Codex Evidence Pack

**Anchor:** RomM issue [#3324](https://github.com/rommapp/romm/issues/3324), the concrete shareable-view fidelity failure that motivated SameView. The project turns that defect into reproducible browser truth, a cold-install regression checker, and a release evidence workflow. This pack summarizes Stages 1–8 from [`docs/evidence/DECISION_LEDGER.md`](docs/evidence/DECISION_LEDGER.md) and `git log --oneline` on `main`.

## Challenge Rubric Alignment

| Judging dimension | Weight | Evidence |
|---|---:|---|
| Lifecycle Coverage & Depth (Understand → Automate) | 30 pts | RomM reproduction → pinned fixture truth → demand gate → CLI/replay → demo/export → 105-case external oracle → release → scheduled drift audit. See stage ledger below. |
| Codex Capability Use & Fit | 25 pts | OpenSpec stages, strict contracts, sandboxed browser work, cold-consumer packaging, blinded review, CI evidence manifest, and scheduled audit; decisions and verification are recorded in the ledger. |
| Model & Reasoning-Effort Discipline | 20 pts | Task-level allocations and deviations below; lightweight tasks use low effort, implementation/review gates use medium, oracle freeze uses high. |
| Working Result & Engineering Craft | 15 pts | TypeScript core/CLI, static five-variant demo, deterministic fixtures, pinned oracle, strict validation, cold install, and tagged `v0.1.0`. |
| Problem Worth Solving & Originality | 10 pts | Detects equal-count but wrong-record views and storage/hydration illusions by comparing stable identities and reload behavior against an external browser oracle. |

## Model & Reasoning-Effort Discipline

| Stage/task | Model | Effort | Rationale / overrides |
|---|---|---|---|
| 1.1–1.2 governance and anchor | `gpt-6-luna` | `low` | Repository scaffold and concise evidence seed. |
| 2.1 pinned fixtures | `gpt-6.2-sol` | `medium` | Deterministic fixture/server implementation. |
| 2.2 external oracle freeze | `gpt-6.2-astra` | `high` | Independent 105-case truth freeze; deliberate higher reasoning for oracle integrity. |
| 2.3 Day 7 demand gate | `gpt-6-luna` | `low` | Protocol/materials are prepared; human trials remain pending. |
| 3.1–3.4 core, CLI, reload, Mode B | `gpt-6.2-sol` | `medium` | Stateful browser lifecycle and failure handling. |
| 4.1–4.2 export and demo | `gpt-6.2-sol` | `medium` | Cross-platform trust boundary, packaging, and evidence viewer. |
| 5.1 candidate oracle and cold install | `gpt-6.2-sol` | `medium` | External gate execution and Linux cold-consumer validation. |
| 5.2 responsive demo | `gpt-6.2-sol` | `medium` | Browser viewport/reload checks. |
| 5.3 contributor fixture | `gpt-6-luna` | `low` | Documentation and deterministic fixture workflow. |
| 6.1 blinded independent review | `gpt-6.2-sol` | `medium` | User-requested reviewer configuration; runtime model/effort was not independently verified. |
| 7.1 release candidate and checklist | `gpt-6.2-sol` | `medium` | Release evidence audit and pending human gate documentation. |
| 8.1 drift audit | `gpt-6.2-sol` | `medium` | Scheduled audit and stale-manifest regression. |
| 8.2 evidence pack and archive | `gpt-6-luna` | `low` | Synthesis of existing evidence; no behavioral implementation. |

## Chronological Commit & Verification Ledger

| Stage | Commit/evidence | Result |
|---|---|---|
| 1 — governance and RomM anchor | `c501ab4` scaffold; `d1c4225` anchor and ledger | Monorepo, pinned runtime rules, and issue `#3324` seed. |
| 2 — fixture/oracle truth | `2aef425`; frozen sibling oracle `../sameview-oracle` SHA `c4936cd5d60f46d0a973e44452e5a2c218d574b3` | Pinned fixture version `1.0.0`; 105 frozen cases. Day 7 human gate is still open. |
| 3 — CLI and browser lifecycle | `83ddcaf`, `6eed209`, `f739194`, `e561c29`, `7891431` | Contracts, replay, comparison, reload diagnostics, offline demo, and revision snapshots; tests/typecheck/strict validation recorded per task in the ledger. |
| 4 — export, CI, demo | `f3adeaf`, `427b91c`, `3319a6d` | Export/report publication and `apps/demo` CI manifest + evidence viewer; static build and local regressions passed. |
| 5 — oracle and contributor workflow | `17a93f7`, `7d99455`, `108235a`; sibling oracle driver SHA `5141e8dc36f633708fa8729059776f4554bebbe7` | Decision 4 passed **105/105**, zero retries. Packed cold-install onboarding completed in **29.748s**. Responsive demo and clean-recipient fixture checks passed. Hosted 30-run matrix remains unexecuted. |
| 6 — blinded review | `90568a6` | Five blinded cases recorded before source confirmation; review tests, typecheck, and strict OpenSpec validation passed. |
| 7 — release | release commit `2b4ffbd` (recorded); current tagged main commit `7a9c15c`; annotated tag `v0.1.0` | Static build, cold tarball staging, and five-variant manifest audit passed locally. No external deployment or publish is claimed. |
| 8 — drift automation and final pack | `d22de87`; Task 8.2 final commit follows | Daily CI manifest drift audit and stale-fixture test (2/2); typecheck and strict OpenSpec validation passed. |

The 29.748-second measurement spans packed tarball staging through a fresh standalone consumer test exit, including the demo and deceptive-substitute CLI mismatch (`MISMATCH`, missing `#108`, extra `#119`). Full commands, environment, caveats, and per-stage verification are in the Decision Ledger.

## Escalation & Rejection Log

- **Task 2.3:** Day 7 maintainer comparison and Week 2 installation commitment were deferred by explicit orchestrator authorization to the post-build human launch checklist; implementation continued. The external human trials remain open.
- **Task 4.1 platform limits:** Windows could not provision the hardened NTFS test volume; Docker Desktop lacked `CONFIG_UNICODE` for casefold ext4; Darwin was unavailable. Supported Linux checks ran in a pinned non-root Playwright container. Windows packed CLI was not claimed as passing because POSIX ancestry checks fail closed there.
- **Task 4.2 / 5.1 hosted gates:** Hosted Linux CI has not run. The oracle repository has no configured remote; the workflow requires `SAMEVIEW_ORACLE_REPOSITORY` and fails if checkout is absent. All 30 hosted repetitions remain pending.
- **Task 6.1 model override:** Requested reviewer configuration was `gpt-6.2-sol · medium`; runtime configuration was not independently verifiable. The five pre-source dispositions and later source confirmation are recorded in the ledger.
- **Task 7.1 release constraints:** Vercel CLI returned HTTP 402 fair-use block. `apps/demo/out` is configured for GitHub Pages at https://shubhampandey567.github.io/SameView/; workflow deployment runs on push to `main` or manual dispatch.
- **Rejected suggestions:** No formal rejected-suggestion entries were recorded in the stage ledger. Technical decisions and alternatives considered are documented with their stages; this pack does not invent rejected proposals.

## Honest Pending External Human Items

- Task 2.3: two maintainer trials, paired diagnosis/correctness/timing evidence, named trial owner, and scheduled Week 2 PR install commitment.
- GitHub: push `main` and `v0.1.0` tag to the configured remote.
- GitHub Pages: push `main` or run the workflow manually to deploy `apps/demo/out`.
- npm: publish the package.
- Hosted CI: execute the configured 30-repetition matrix after the external oracle remote is available.
- Task 4.1: unavailable NTFS, Darwin, and casefold-ext4 platform checks.
- External maintainer PR: install and retain the checker through a follow-up PR.
- Official entrant-brief verification and human launch evidence capture.

## Stage 1–8 Lifecycle

1. **Understand:** Anchor the observed RomM `#3324` record/view mismatch and establish repository governance.
2. **Measure:** Pin browser fixtures and freeze external truth before candidate behavior; prepare the Day 7 maintainer protocol.
3. **Build:** Implement strict contracts, isolated replay, ID/order comparison, reload diagnostics, CLI, and offline demo.
4. **Harden and demonstrate:** Add safe report/export flows, cold packaging, static evidence viewer, and CI manifest checks.
5. **Prove:** Run the independent 105-case oracle on a packed consumer, measure onboarding at 29.748 seconds, and add contributor fixture/reload coverage.
6. **Review:** Perform a blinded five-case independent review and confirm predictions against source.
7. **Release:** Build and audit the tagged `v0.1.0` candidate; leave credentialed publication actions explicit.
8. **Automate:** Schedule manifest drift checks and compile this traceable evidence pack.

