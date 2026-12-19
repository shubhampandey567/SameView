---
name: add-fidelity-case
description: Add a deterministic browser fidelity regression bundle under fixtures without changing packages/core.
---

# Add a fidelity case

Use this skill when a contributor needs to add one browser-observable
regression case to the SameView fixture corpus. The case should need only
fixture data, a local page/server, and browser assertions. If the behavior
cannot be represented without changing `packages/core`, stop and describe the
missing runtime capability instead of changing core as part of fixture work.

## Procedure

1. Read `fixtures/README.md`, the active OpenSpec task, and nearby fixture/test
   examples. Check `git status --short` so existing edits are preserved.
2. Define one reproducible behavior: initial URL/state, user action (if any),
   and the expected visible URL, DOM, or storage result. Prefer reusing
   `fixtures/oracle-builds/server.mjs` if its pinned behavior already matches.
3. Create `fixtures/cases/<kebab-case-name>/README.md` describing the
   scenario, launch command, expected result, and any deliberate limitations.
   Put case-specific static page/data alongside it. Keep the bundle local,
   deterministic, credential-free, and independent of external services.
4. Add a Playwright spec in `tests/e2e/<kebab-case-name>.spec.ts`. Exercise the
   documented entry point in Chromium with the repository configuration
   (`chromiumSandbox: true`). Assert only browser-visible behavior. Do not
   assert SameView internals or introduce test doubles for the behavior under
   test.
5. Run the focused spec, `npm test`, and
   `openspec validate "sameview-mvp" --strict --json`. Fix failures within
   the fixture bundle or its test.
6. Inspect `git diff -- packages/core`; it must be empty. Report the files
   added, exact commands and outcomes, and any reason the fixture needs a
   follow-up runtime task.

## Boundaries

- Additive cases live under `fixtures/cases/`; do not mutate the frozen
  Decision 4 catalog or pinned oracle build for an unrelated contribution.
- Never edit `packages/core` to make a fixture pass. A runtime defect belongs
  in its own implementation task with its own regression.
- Do not mark an OpenSpec task complete until the listed implementation and
  verification have passed.
