#!/usr/bin/env bash
set -euo pipefail

# Network namespace is shared by every candidate browser, consumer and fixture.
# Only loopback exists; no default route, host networking or deployment credentials.
sudo unshare --net bash -c '
  set -euo pipefail
  ip link set lo up
  exec setpriv --reuid="$1" --regid="$2" --init-groups env -i     HOME="$3" PATH="$4" CI=true NEXT_TELEMETRY_DISABLED=1 npm_config_offline=true     SAMEVIEW_CONSUMER_DIR="$5" SAMEVIEW_STAGED_CONSUMER=1     NEXT_PUBLIC_EXPECTED_COMMIT_SHA="$6" NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION="$7"     bash .github/scripts/candidate-checks.sh
' bash "$(id -u)" "$(id -g)" "$HOME" "$PATH" "$SAMEVIEW_CONSUMER_DIR"   "$NEXT_PUBLIC_EXPECTED_COMMIT_SHA" "$NEXT_PUBLIC_EXPECTED_FIXTURE_VERSION"
