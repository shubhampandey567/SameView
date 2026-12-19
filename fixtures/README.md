# Contributor fidelity fixtures

Add focused, deterministic regression bundles here when a browser-visible case
does not need a change to SameView's runtime. Keep fixture authoring separate
from `packages/core`: a fixture records observable app behavior and a test
asserts it; it must not encode or import SameView implementation details.

## Bundle layout

Give each bundle its own directory under `fixtures/cases/` containing:

- `README.md` with the behavior, reproduction URL, expected browser result,
  and the reason this belongs in the fixture corpus.
- A fixture page or data/config file required to reproduce the behavior.
- A Playwright spec under `tests/e2e/` that starts from the bundle's documented
  entry point and checks user-visible URL, DOM, and storage outcomes.

Reuse the pinned loopback server in `fixtures/oracle-builds/server.mjs` when its
existing page behavior fits. Do not edit `fixtures/configs/oracle-cases.mjs`,
the pinned `fixtures/oracle-builds/VERSION` build, or core code for an additive
contributor case; those belong to the frozen Decision 4 oracle. If the case
needs a new page, keep its server and source inside the bundle so it can evolve
independently.

## Add and verify a case

1. Read this guide and `.agents/skills/add-fidelity-case/SKILL.md`.
2. Pick a short kebab-case directory name. Describe one behavior with a
   deterministic initial state and a clear expected outcome.
3. Add the bundle under `fixtures/cases/<case-name>/`. Include only the
   smallest local page/data needed to reproduce it; avoid external hosts,
   credentials, timestamps, randomness, and network dependencies.
4. Add a browser test that uses the bundled page or a pinned loopback fixture,
   launches the project's bundled Chromium with sandboxing enabled, and checks
   observable facts rather than implementation internals.
5. Run `npx playwright test tests/e2e/<case-name>.spec.ts`, then `npm test` and
   `openspec validate "sameview-mvp" --strict --json` from the repository root.
6. Review `git diff -- packages/core` and confirm it is empty. Record the case
   and verification in `docs/evidence/DECISION_LEDGER.md` when completing its
   OpenSpec task.

See [`cases/clean-recipient/`](cases/clean-recipient/) for a complete example.
