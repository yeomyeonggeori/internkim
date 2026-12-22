#!/usr/bin/env bash
set -euo pipefail

repository="$(cd "$(dirname "$0")/../.." && pwd)"

if [ -z "${LOCAL_PLANE_LOCK_HOLDER:-}" ]; then
  exec "$repository/tools/with-local-plane" "$0" "$@"
fi

. "$repository/web/scripts/local-plane-environment.sh"

if [ "${runsOnThisCheckoutsStack:-0}" -eq 1 ]; then
  (cd "$repository" && supabase db reset)
fi
cd "$repository/web"
bun -e 'await import("../supabase/scripts/local-database-url.ts")'
if [ "${1:-}" = "--run" ]; then
  shift
  exec "$@"
fi
exec bun test "$@"
