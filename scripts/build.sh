#!/bin/bash
# @dsh-external/dsh-plugin-workboard build: host (tsc) + client (tsdown).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [ ! -d node_modules ]; then
  echo "=== Installing build dependencies ==="
  pnpm install --ignore-workspace
fi
echo "=== host ===" && pnpm exec tsc -p tsconfig.json
echo "=== client ===" && pnpm exec tsdown
