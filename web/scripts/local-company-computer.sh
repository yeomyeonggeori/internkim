#!/usr/bin/env bash
set -euo pipefail

repository="$(cd "$(dirname "$0")/../.." && pwd)"

if [ -z "${LOCAL_PLANE_LOCK_HOLDER:-}" ]; then
  exec "$repository/tools/with-local-plane" "$0" "$@"
fi

. "$repository/web/scripts/local-plane-environment.sh"
cd "$repository/web"

if [ "$#" -eq 0 ]; then
  exec bun scripts/local-company-computer.ts
fi

bun scripts/local-company-computer.ts &
computer=$!
trap 'kill "$computer" 2>/dev/null || true' EXIT
"$@"
