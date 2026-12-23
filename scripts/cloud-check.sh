#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Run each development check even when another one fails. Release policies
# remain in quality.yml and are evaluated separately for pull requests.
status=0
for check in typecheck test:server test:client build openapi:check workflow:check secrets:check; do
  npm run "$check" || status=1
done
exit "$status"
