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

## Stage 3 — Mode A CLI, hardening, demo, and Mode B
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

## Stage 4 — Export, CI evidence, and release gates
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

## Stage 5 — Demo polish and contributor fixture
- Date: TBD
- SHA: TBD
- Model / effort: TBD
- Escalation triggers: TBD
- Rejected suggestions: TBD
- Verification: TBD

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
