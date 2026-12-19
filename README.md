# SameView

![CI](https://github.com/shubhampandey567/SameView/actions/workflows/ci.yml/badge.svg)
![Deploy demo to GitHub Pages](https://github.com/shubhampandey567/SameView/actions/workflows/pages.yml/badge.svg)
![CI evidence drift audit](https://github.com/shubhampandey567/SameView/actions/workflows/drift-audit.yml/badge.svg)

SameView checks whether a browser view survives sharing and replay. It includes the `sameview` CLI, a TypeScript library, pinned browser fixtures, and a static evidence demo.

RomM issue [#3324](https://github.com/rommapp/romm/issues/3324) exposed how shareable browser links can silently lose filters or swap equal-count rows. SameView verifies stable record identity and catches defects that `localStorage` can mask.

## Links

- **Live Demo:** [https://shubhampandey567.github.io/SameView/](https://shubhampandey567.github.io/SameView/)
- **Codex Evidence Pack:** [`CODEX_EVIDENCE_PACK.md`](CODEX_EVIDENCE_PACK.md)
- **Agent Governance:** [`AGENTS.md`](AGENTS.md) · [`docs/evidence/DECISION_LEDGER.md`](docs/evidence/DECISION_LEDGER.md)

## Stage 1–8 Lifecycle & Verification

| Stage | Lifecycle | Verified evidence |
|---|---|---|
| 1 | Understand | RomM `#3324` anchor and repository governance |
| 2 | Measure | Pinned fixtures; Decision 4 oracle: **105/105** |
| 3 | Build | **200** active Vitest tests; **33** platform skips |
| 4 | Harden and demonstrate | **74** Playwright E2E checks |
| 5 | Prove | Cold-install smoke: **29.748s** |
| 6 | Review | **0** blocking review defects |
| 7 | Release | **v0.1.0** tag |
| 8 | Automate | Scheduled CI evidence drift audit |

## Quickstart

Requires Node.js 20 or newer.

```sh
npm install
npx playwright install chromium
npm run typecheck
npm test
```

The canonical consumer configuration is [`examples/basic/sameview.config.json`](examples/basic/sameview.config.json). Run a check with `npx sameview check examples/basic/sameview.config.json` after installing the package in a consumer project.

## Published status

The public GitHub repository ([`shubhampandey567/SameView`](https://github.com/shubhampandey567/SameView)), `v0.1.0` tag, and live GitHub Pages demo are published. Vercel returned an HTTP 402 fair-use block. npm publish, hosted 30x oracle CI (pending `SAMEVIEW_ORACLE_REPOSITORY`), and Task 2.3 human maintainer trials remain open.
