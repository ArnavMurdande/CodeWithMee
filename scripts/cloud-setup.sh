#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)" != 24 ]]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [[ -s "$NVM_DIR/nvm.sh" ]]; then
    source "$NVM_DIR/nvm.sh"
    nvm install
    nvm alias default 24
  else
    echo "Select Node 24 and npm 11 in the cloud environment." >&2
    exit 1
  fi
fi
npm run install:all
npm run db:generate
npm run db:validate
npm run build:server
