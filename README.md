# SameView

SameView checks whether a browser view survives sharing and replay. It includes the `sameview` CLI, a TypeScript library, pinned browser fixtures, and a static evidence demo.

## Quickstart

Requires Node.js 20 or newer.

```sh
npm install
npx playwright install chromium
npm run typecheck
npm test
```

The canonical consumer configuration is [`examples/basic/sameview.config.json`](examples/basic/sameview.config.json). Run a check with `npx sameview check examples/basic/sameview.config.json` after installing the package in a consumer project.

## Release candidate status

Local static build, cold-install tarball smoke, pinned fixture evidence, and the annotated `v0.1.0` tag are verified. The GitHub push, live Vercel deployment, npm publication, and external maintainer PR retention remain pending human execution. Vercel CLI is not logged in.

```sh
git push origin main --tags
vercel deploy apps/demo/out --prod
npm publish
```

See [`docs/evidence/DECISION_LEDGER.md`](docs/evidence/DECISION_LEDGER.md) for verification details and the external launch checklist.
