#!/usr/bin/env bash
set -euo pipefail
npm run typecheck
npm --workspace apps/demo run build
npm test
npx playwright test tests/e2e/demo-evidence.spec.ts --grep demo-ci-positive-valid
npx playwright test
node "$SAMEVIEW_CONSUMER_DIR/node_modules/@sameview/cli/dist/index.js" demo
node "$SAMEVIEW_CONSUMER_DIR/node_modules/@sameview/cli/dist/demo-fixtures/server.mjs" --port 4173 &
fixture_pid=$!
node apps/demo/scripts/serve.mjs &
demo_pid=$!
trap 'kill "$fixture_pid" "$demo_pid" 2>/dev/null || true' EXIT
for url in http://127.0.0.1:4173/VERSION http://127.0.0.1:4174/ci-evidence/manifest.json; do
  curl --retry 10 --retry-connrefused --retry-delay 1 --fail --silent "$url"
done
export SAMEVIEW_FIXTURE_ORIGIN=http://127.0.0.1:4173
export SAMEVIEW_DEMO_ORIGIN=http://127.0.0.1:4174
export SAMEVIEW_CLI="$SAMEVIEW_CONSUMER_DIR/node_modules/.bin/sameview"
if [[ -f ../sameview-oracle/cli-oracle.spec.ts ]]; then
  (cd ../sameview-oracle && npm run test:oracle -- --retries=0)
else
  echo "::error::External oracle checkout not configured; candidate oracle gate remains pending."
  exit 1
fi
