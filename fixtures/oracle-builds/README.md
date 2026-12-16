# Pinned oracle HTTP builds

Install the pinned Chromium before running the smoke suite. Use `npx playwright install chromium --with-deps` on Linux CI.

```sh
npm ci
npx playwright install chromium
npm test
node fixtures/oracle-builds/server.mjs --port 4173 --build fixed
```

The server prints its loopback `origin`, separate `secondOrigin`, and `version`. `/VERSION` serves the pin. Choose a build at startup to keep `/issues` and its public query and hash grammar identical when switching between builds. For manual inspection, `/issues?mode=deceptive-substitute` selects the build by query. `Ctrl+C` closes both listeners.

## Oracle inputs

`fixtures/configs/oracle-cases.mjs` maps the 105 Decision 4 IDs to their inputs. `fixtureConfig(caseId, origin)` returns a fresh, JSON-serializable contract derived from `examples/basic/sameview.config.json`. Use `oracleCases[caseId].build` when starting the server. Flows with `replayBuild` run the exported spec against that build at the same origin and port. Filesystem cases carry their output, lock, symlink, or sticky-ancestor inputs in `filesystem`. For malformed config input use `configText`. Use a closed local origin with `fixtureConfig` for `inc-nav-failed`.

```js
import { startFixtureServer } from './fixtures/oracle-builds/server.mjs';
import { fixtureConfig, oracleCases } from './fixtures/configs/oracle-cases.mjs';

const caseId = 'demo-fixed';
const fixture = await startFixtureServer({ port: 0, build: oracleCases[caseId].build });
try {
  const config = fixtureConfig(caseId, fixture.origin);
  // Serialize config or pass it to the oracle driver.
} finally {
  await fixture.close();
}
```

- Browser controls expose real DOM, history and storage state. The runner supplies the document transitions, API hook calls, and tab closure from each case's inputs. Use the pinned runtime URLs as guard inputs. The second origin also serves `/issues` and `/login` for a preloaded off-origin tab on loopback. For `reload-page-closed`, close the sender while `data-reload-pending="true"` keeps readiness unset.
- `holdHydration: true` holds the HTTP hydration response until `fixture.releaseHydration()`. Delayed builds release automatically by default. `barrier-never-settled` stays unsettled. `blank-revision`, `hash-login`, `delayed-nav`, and `subframe-hops` provide focused fixture builds. Use `^/(?:issues|delayed-target)(?:\\?.*)?$` for delayed navigation, and `^login$` as the hash login pattern for `hash-login`.
- For `isolation-http-401`, `oracleCases[caseId].senderContext(origin)` supplies `httpCredentials`, `storageState`, `extraHTTPHeaders`, and `serviceWorkers: "block"`. Compare request-log slices before and after replay. Logs expose status, path, and header-presence flags. For the two-hop redirect, check `requests` for `/start` and `/hop1`, and `secondRequests` for any `/steal` hits. `/frame-start` and `/frame-hop` exercise a cross-site subframe and its return to the primary origin.
- The CI evidence endpoints serve synthetic, digest-bound inputs. Set `NEXT_PUBLIC_EXPECTED_COMMIT_SHA` to the matching candidate SHA and `NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION` to `VERSION` when building the viewer. Start the staging server with `--evidence bad-sha`, `wrong-variant`, `omitted-field`, `manifest-302`, or `missing-artifact` to stage one change. `missing-artifact` preserves the valid manifest and returns HTTP 404 from the pinned artifact path. Use the default `valid` scenario for the positive case.
