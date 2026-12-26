#!/bin/sh
set -eu

if [ -n "${CLOUD_KIM_BOX_IDENTITY:-}" ]; then
  install -d -m 0700 /var/lib/internkim/box
  (umask 077; printf '%s' "$CLOUD_KIM_BOX_IDENTITY" > /var/lib/internkim/box/identity.json)
fi
unset CLOUD_KIM_BOX_IDENTITY

unshare --pid --fork --mount-proc --cgroup --mount \
  sh -c 'umount /sys/fs/cgroup && mount -t cgroup2 cgroup2 /sys/fs/cgroup && exec /sbin/init' &
unshared=$!

halt_systemd() {
  kill -s RTMIN+3 "$(pgrep -P "$unshared" -x systemd || echo "$unshared")"
}
trap halt_systemd TERM INT

while kill -0 "$unshared" 2>/dev/null; do wait "$unshared" || true; done
