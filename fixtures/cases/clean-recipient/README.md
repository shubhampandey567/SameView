# Clean recipient retains no sender state

This end-to-end fixture checks the observable clean-recipient route on the
pinned queue server. Open the sender-style URL
`/?mode=storage-illusion&recipient=clean` in a fresh browser context. The page
must show the unfiltered seven issue rows, the `Anyone` chip, and must not read
or write sender storage.

Run from the repository root:

```sh
npx playwright test tests/e2e/clean-recipient-fixture.spec.ts
```

The server and expected view are pinned in
`fixtures/oracle-builds/server.mjs` and `fixtures/oracle-builds/queue.mjs`.
This bundle adds a contributor-facing browser assertion without changing the
frozen oracle catalog or SameView runtime.
