# SameView

![CI](https://github.com/shubhampandey567/SameView/actions/workflows/ci.yml/badge.svg)
![Deploy demo to GitHub Pages](https://github.com/shubhampandey567/SameView/actions/workflows/pages.yml/badge.svg)
![CI evidence drift audit](https://github.com/shubhampandey567/SameView/actions/workflows/drift-audit.yml/badge.svg)

SameView checks whether a browser view survives sharing and replay. It includes the `sameview` CLI, a TypeScript library, pinned browser fixtures, and a static evidence demo.

RomM issue [#3324](https://github.com/rommapp/romm/issues/3324) exposed how shareable browser links can silently lose filters or swap equal-count rows. SameView verifies stable record identity and catches defects that `localStorage` can mask.

## Links

- **Live Demo:** [https://shubhampandey567.github.io/SameView/](https://shubhampandey567.github.io/SameView/)
- **Agent Governance:** [`AGENTS.md`](AGENTS.md) · [`docs/evidence/DECISION_LEDGER.md`](docs/evidence/DECISION_LEDGER.md)

## Verification Summary

| Check | Result |
|---|---|
| Unit & integration (`npm test`) | **200** passed, **33** platform-gated skips |
| End-to-end browser (`npx playwright test`) | **74** passed |
| External oracle (`sameview-oracle`) | **105/105** passed (zero retries) |
| Cold-install smoke | **29.748s** |
| Blinded review | **0** blocking defects |
| Release | **`v0.1.0`** tag & GitHub release |
| Drift audit | Scheduled daily CI manifest check |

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

The public GitHub repository ([`shubhampandey567/SameView`](https://github.com/shubhampandey567/SameView)), `v0.1.0` tag, and live GitHub Pages demo are published. Vercel returned an HTTP 402 fair-use block. npm publish, hosted 30x oracle CI (pending `SAMEVIEW_ORACLE_REPOSITORY`), and external maintainer trials remain open.
