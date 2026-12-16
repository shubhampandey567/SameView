# SameView repository rules

## Architecture
- `packages/core` owns the public library and AsyncLocalStorage-scoped testing entry point.
- `packages/cli` is a thin command-line consumer of core.
- `apps/demo` is the static demonstration app; `fixtures` holds pinned browser truth.
- `examples/basic` is the canonical consumer contract.

## Required workflow
- Implement only the active OpenSpec tasks and mark tasks complete only after implementation and verification.
- Use Superpowers TDD for behavioral code: write a failing test, confirm the failure, implement minimally, then rerun tests.
- Use Ponytail: prefer the smallest complete change; avoid speculative abstractions and dependencies.

## COLD_RUNTIME_PROFILE
Pin Playwright and @playwright/test to 1.66.0 and re2js to 2.11.0. Use TypeScript ES2022 and Node >=20. Browser checks use the bundled Chromium headless shell with `chromium.launch({ headless: true, chromiumSandbox: true })`; provision it with `npx playwright install chromium` (and `--with-deps` on Linux CI).

## Forbidden shortcuts
- Never disable Chromium sandboxing or fall back to `--no-sandbox`.
- Never weaken strict TypeScript, exact optional property checks, or Sentinel artifact suppression.
- Never use workspace aliasing or test doubles as proof of cold consumer behavior.
- Never claim a task complete without running its listed verification.

## Verification
- `npm test`
- `npm run typecheck`
- `openspec validate "sameview-mvp" --strict --json`
- `git status --short --branch`
