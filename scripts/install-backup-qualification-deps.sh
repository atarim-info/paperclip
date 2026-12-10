#!/usr/bin/env bash
set -euo pipefail

# The bot owns committed locks. PR manifests may temporarily lead the lock;
# resolve only in this CI checkout and keep all lifecycle scripts disabled.
if pnpm install --frozen-lockfile --ignore-scripts; then
  exit 0
fi
pnpm install --resolution-only --ignore-scripts --no-frozen-lockfile
pnpm install --frozen-lockfile --ignore-scripts
