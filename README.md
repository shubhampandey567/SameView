# SameView

SameView checks whether a browser view survives sharing and replay. It includes the `sameview` CLI, a TypeScript library, pinned browser fixtures, and a static evidence demo.

## Links

- **Live Demo:** [https://shubhampandey567.github.io/SameView/](https://shubhampandey567.github.io/SameView/)
- **Codex Evidence Pack:** [`CODEX_EVIDENCE_PACK.md`](CODEX_EVIDENCE_PACK.md)
- **Agent Governance:** [`AGENTS.md`](AGENTS.md) · [`docs/evidence/DECISION_LEDGER.md`](docs/evidence/DECISION_LEDGER.md)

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
