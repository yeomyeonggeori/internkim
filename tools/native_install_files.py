"""The roots a company host's backup carries, and the files the native-install rig spreads to try the walls between people."""

BACKUP_ROOTS = (
    ("state", "/var/lib/internkim"),
    ("roster", "/var/lib/internkim-roster"),
    ("relay", "/var/lib/internkim-relay"),
    ("configuration", "/etc/internkim"),
    ("administration", "/root/.internkim"),
    ("workspace", "/workspace"),
)

SPREAD_COMMAND = r"""
set -eu
people_root=/workspace/private/people
people=$(ls -1 "$people_root" | head -3)
test "$(printf '%s\n' "$people" | wc -l)" -ge 3
for person in $people; do
  home="$people_root/$person"
  owner=$(stat -c %U "$home")
  runuser -u "$owner" -- sh -c "printf 'private note of %s\n' '$person' > '$home/rig-private-note.txt'"
done
first=$(printf '%s\n' "$people" | head -1)
second=$(printf '%s\n' "$people" | sed -n 2p)
first_home="$people_root/$first"
first_owner=$(stat -c %U "$first_home")
runuser -u "$first_owner" -- sh -c "
  cd '$first_home'
  printf '회의록\n' > '회의록 메모.md'
  printf 'a name with spaces\n' > 'a file with spaces.txt'
  printf 'read by its owner and group\n' > rig-mode-0640.txt
  chmod 0640 rig-mode-0640.txt
  ln -s '회의록 메모.md' rig-link-to-the-minutes
  mkdir rig-empty-directory
"
protected="/workspace/private/protected/$first"
printf '{"source": "rig"}\n' > "$protected/rig-source-of-truth.json"
chown --reference="$protected" "$protected/rig-source-of-truth.json"
chmod 0640 "$protected/rig-source-of-truth.json"
circle=""; outsider=""
for circle_directory in /workspace/circles/*/; do
  candidate=$(basename "$circle_directory")
  for person in $(ls -1 "$people_root"); do
    owner=$(stat -c %U "$people_root/$person")
    if ! id -nG "$owner" | tr ' ' '\n' | grep -qx "bc_circle_$candidate"; then
      circle=$candidate; outsider=$owner; break 2
    fi
  done
done
test -n "$circle"
printf 'what the circle remembers\n' > "/workspace/circles/$circle/rig-circle-memory.md"
chown --reference="/workspace/circles/$circle" "/workspace/circles/$circle/rig-circle-memory.md"
chmod 0640 "/workspace/circles/$circle/rig-circle-memory.md"
printf 'shared with everyone\n' > /workspace/shared/rig-shared-note.txt
chown --reference=/workspace/shared /workspace/shared/rig-shared-note.txt
chmod 0664 /workspace/shared/rig-shared-note.txt
printf 'first=%s\nfirst-owner=%s\nsecond=%s\nsecond-owner=%s\ncircle=%s\noutsider=%s\n' \
  "$first" "$first_owner" "$second" "$(stat -c %U "$people_root/$second")" "$circle" "$outsider"
"""

ACCESS_WALLS_COMMAND = r"""
people_root=/workspace/private/people
attempt() { if runuser -u "$2" -- sh -c "$3" >/dev/null 2>&1; then echo "$1=allowed"; else echo "$1=refused"; fi; }
attempt own-private-file %(first_owner)s "cat $people_root/%(first)s/rig-private-note.txt"
attempt another-persons-private-file %(first_owner)s "cat $people_root/%(second)s/rig-private-note.txt"
attempt circle-directory-by-an-outsider %(outsider)s "ls /workspace/circles/%(circle)s"
attempt circle-memory-by-an-outsider %(outsider)s "cat /workspace/circles/%(circle)s/rig-circle-memory.md"
attempt write-under-protected %(first_owner)s "touch /workspace/private/protected/%(first)s/rig-write-attempt"
test -e "/workspace/private/protected/%(first)s/rig-write-attempt" && echo protected-file-written=yes || echo protected-file-written=no
"""

EXPECTED_ACCESS = {
    "own-private-file": "allowed",
    "another-persons-private-file": "refused",
    "circle-directory-by-an-outsider": "refused",
    "circle-memory-by-an-outsider": "refused",
    "write-under-protected": "refused",
    "protected-file-written": "no",
}

def spread_names(reading):
    return dict(line.split("=", 1) for line in reading.splitlines() if "=" in line)


WALL_NAMES = ("first", "first-owner", "second", "second-owner", "circle", "outsider")


def walls_can_be_tried(spread):
    return all(spread.get(name) for name in WALL_NAMES)


def walls_hold(reading):
    observed = spread_names(reading)
    return all(observed.get(name) == wanted for name, wanted in EXPECTED_ACCESS.items())
