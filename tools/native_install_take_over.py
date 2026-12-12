"""When a take-over happened, as `tools/test-native-install --boxes` reads it from the guests' journals and the record.

Every guest runs on the runner's own clock, so a journal line's time compares directly with a time the rig
read itself, such as when the power went or when a member's session sent.
"""

import hashlib
import re
import shlex
import struct
import zlib
from dataclasses import dataclass

import native_install_boxes as boxes
from native_install_rig import BOX_UNIT_NAME, DATABASE_DATA_DIRECTORY, DATABASE_USER, MESSENGER_BRIDGE, RELAY_UNIT_NAME, REPOSITORY_ROOT, TAKE_OVER_UNIT_NAME

GATEWAY_HOLD_SOURCE = REPOSITORY_ROOT / "workers" / "connection-gateway" / "src" / "host-arrivals.ts"
GATEWAY_HOLD_DECLARATION = re.compile(r"export const hostHoldMilliseconds = ([0-9_]+);")
MIGRATIONS_DIRECTORY = REPOSITORY_ROOT / "supabase" / "migrations"
LEASE_LAPSE_DEFINITION = re.compile(r"function internal\.company_lease_lapse\(\)[^$]*\$\$\s*select interval '([0-9]+) seconds'")
FIRST_SECONDS_AFTER_THE_RELAY_CONNECTS = 10
MESSENGER_LISTENS = "buzz-relay TCP listening"
GATEWAY_CONNECTED = "gateway connected for company"
CHATD_READY_WITHIN_TEN_SECONDS_COMMAND = (
    "for attempt in $(seq 1 100); do "
    f"curl -sf -o /dev/null --max-time 1 http://127.0.0.1:{MESSENGER_BRIDGE[0]}{MESSENGER_BRIDGE[1]} && {{ echo ready; exit 0; }}; "
    "sleep 0.1; done; echo waiting"
)

LIVE_COPY_PATH = f"{DATABASE_DATA_DIRECTORY}-live"


def live_copy_command(live_path=LIVE_COPY_PATH):
    """A guest script that writes out a live copy as PostgreSQL holds it, with the database programs on the preamble's PATH."""
    return rf"""
live={shlex.quote(live_path)}
echo "== what the box records of its live copy, $live.json"
cat "$live.json" 2>&1; echo
echo "== pg_wal: name, bytes, offset of the first byte that is not zero"
for entry in "$live"/pg_wal/*; do
  [ -f "$entry" ] || continue
  first="$(cmp -l "$entry" /dev/zero 2>/dev/null | head -n 1 | awk '{{ print $1 - 1 }}')"
  printf '%s %s %s\n' "$(basename "$entry")" "$(wc -c < "$entry" | tr -d ' ')" "${{first:-none}}"
done
for history in "$live"/pg_wal/*.history; do
  [ -f "$history" ] || continue
  echo "== $(basename "$history")"; cat "$history"
done
echo "== pg_controldata"
pg_controldata "$live" 2>&1 | grep -E 'cluster state|Latest checkpoint location|REDO location|TimeLineID|Minimum recovery ending|Backup (start|end) location|End-of-backup'
echo "== replay and pg_stat_wal_receiver"
socket="$(ls "$live"/.s.PGSQL.* 2>/dev/null | grep -v '\.lock$' | head -n 1)"
if [ -z "$socket" ]; then echo "the live copy listens on no socket in $live"; exit 0; fi
psql --host "$live" --port "${{socket##*.}}" --username {DATABASE_USER} --dbname postgres --no-psqlrc --tuples-only --no-align --command "\
select 'in recovery ' || pg_is_in_recovery() || ', received ' || coalesce(pg_last_wal_receive_lsn()::text, 'nothing') \
|| ', replayed ' || coalesce(pg_last_wal_replay_lsn()::text, 'nothing') \
|| ', last replayed commit ' || coalesce(pg_last_xact_replay_timestamp()::text, 'none') \
|| ', ' || (select count(*) from pg_stat_wal_receiver) || ' WAL receivers'" 2>&1
"""


PHASES = (
    ("take", BOX_UNIT_NAME, "this box took the company"),
    ("restore", BOX_UNIT_NAME, "taking the company over from"),
    ("promote", TAKE_OVER_UNIT_NAME, "was promoted in"),
    ("file replay", TAKE_OVER_UNIT_NAME, "entries of the company's file journal"),
    ("services", boxes.MESSENGER_UNIT, "Started"),
    ("messenger listening", boxes.MESSENGER_UNIT, MESSENGER_LISTENS),
    ("chatd ready", RELAY_UNIT_NAME, "chatd takes messages at"),
    ("gateway connected", RELAY_UNIT_NAME, GATEWAY_CONNECTED),
)


def gateway_hold_seconds(source=None):
    """How long the gateway holds a member's call for a box to connect, as host-arrivals.ts declares it."""
    declared = GATEWAY_HOLD_DECLARATION.search(source if source is not None else GATEWAY_HOLD_SOURCE.read_text())
    if not declared:
        raise ValueError(f"{GATEWAY_HOLD_SOURCE} declares no hostHoldMilliseconds")
    return int(declared.group(1).replace("_", "")) / 1000


def lease_lapse_seconds(migrations=None):
    """The lapse the newest migration defining internal.company_lease_lapse() gives a lease."""
    texts = migrations if migrations is not None else [path.read_text() for path in sorted(MIGRATIONS_DIRECTORY.glob("*.sql"))]
    lapses = [int(found.group(1)) for text in texts for found in LEASE_LAPSE_DEFINITION.finditer(text)]
    if not lapses:
        raise ValueError(f"no migration in {MIGRATIONS_DIRECTORY} defines internal.company_lease_lapse()")
    return lapses[-1]


def first_line_command(unit, marker, since):
    """The time of the first line a unit logged since a moment that carries the marker, in seconds since the epoch."""
    return (
        f"journalctl -u {shlex.quote(unit)} --since @{int(since)} --no-pager -o short-unix 2>/dev/null"
        f" | grep -m1 -F -- {shlex.quote(marker)} | cut -d' ' -f1"
    )


def every_line_command(unit, marker, since):
    return (
        f"journalctl -u {shlex.quote(unit)} --since @{int(since)} --no-pager -o short-unix 2>/dev/null"
        f" | grep -F -- {shlex.quote(marker)} | cut -d' ' -f1"
    )


def phases_command(since):
    return "\n".join(
        f"printf '%s\\t%s\\n' {shlex.quote(name)} \"$({first_line_command(unit, marker, since)})\"" for name, unit, marker in PHASES
    )


def gateway_connected_command(company_id, since):
    return every_line_command(RELAY_UNIT_NAME, f"{GATEWAY_CONNECTED} {company_id}", since)


def moments(reading):
    """Every time a journal reading lists, one per line, in seconds since the epoch."""
    found = []
    for line in reading.split():
        try:
            found.append(float(line))
        except ValueError:
            continue
    return found


def phases_read(reading):
    """Each phase's first time in a phases reading, or None for a phase the box never logged."""
    read = {}
    for line in reading.splitlines():
        name, _, moment = line.partition("\t")
        found = moments(moment)
        read[name] = found[0] if found else None
    return {name: read.get(name) for name, _, _ in PHASES}


def timings_told(box_name, occasion, cut_at, lapsed_at, phases):
    """One line saying, in seconds after the cut, when the lease lapsed and each phase of the take-over began."""
    parts = [f"lapse {lapsed_at - cut_at:.1f}" if lapsed_at else "lapse unread"]
    for name, moment in phases.items():
        parts.append(f"{name} {moment - cut_at:.1f}" if moment else f"{name} not logged")
    told = f"take-over timings on {box_name}, in seconds after {occasion}: " + ", ".join(parts)
    connected = phases.get("gateway connected")
    if lapsed_at and connected:
        told += f"; from the lapse to the gateway connected {connected - lapsed_at:.1f}"
    return told


def promotes_promptly(take_overs):
    """Whether every timed take-over promoted its live copy within the bound after its restore began, told one take-over a line."""
    if not take_overs:
        return False, "no take-over was timed"
    lines, is_prompt = [], True
    for box_name, occasion, phases in take_overs:
        restore, promote = phases.get("restore"), phases.get("promote")
        if restore is None or promote is None:
            is_prompt = False
            lines.append(f"{box_name} after {occasion}: {'no restore' if restore is None else 'no promotion'} logged")
            continue
        seconds = promote - restore
        is_prompt = is_prompt and seconds <= boxes.PROMOTE_SECONDS_AFTER_THE_RESTORE
        lines.append(f"{box_name} after {occasion}: promoted {seconds:.1f}s after its restore began")
    return is_prompt, "\n".join(lines)


def refusal_is_owed(sent_at_milliseconds, connected_at, hold_seconds):
    """Whether refusing a send was right: no box's relay reached the gateway within the hold after the send left."""
    if not isinstance(sent_at_milliseconds, (int, float)):
        return False, "the member's session reported no time for its send, so its refusal cannot be held to the gateway's hold"
    sent_at = sent_at_milliseconds / 1000
    within = [moment for moment in connected_at if sent_at <= moment <= sent_at + hold_seconds]
    if within:
        return False, (
            f"refused, though a box's relay reached the gateway {within[0] - sent_at:.1f}s after the send, "
            f"inside the {hold_seconds:.0f}s the gateway holds a call"
        )
    later = [moment - sent_at for moment in connected_at if moment > sent_at]
    first = f"{min(later):.1f}s after the send" if later else "at no moment the journals read"
    return True, f"refused, and no box's relay reached the gateway within the {hold_seconds:.0f}s hold; the first did {first}"


def sent_at_the_seam(sent_at_milliseconds, connected_at, hold_seconds):
    """Whether a send reached the gateway while it held calls for the box taking over, or in the first seconds after that box connected."""
    if not isinstance(sent_at_milliseconds, (int, float)):
        return False, "the member's session reported no time for its send"
    if connected_at is None:
        return False, "the box that took over logged no gateway connection"
    lead = connected_at - sent_at_milliseconds / 1000
    if 0 <= lead <= hold_seconds:
        return True, f"sent {lead:.1f}s before the relay connected, so the gateway held it and released it to the box"
    if -FIRST_SECONDS_AFTER_THE_RELAY_CONNECTS <= lead < 0:
        return True, f"sent {-lead:.1f}s after the relay connected"
    if lead > hold_seconds:
        return False, f"sent {lead:.1f}s before the relay connected, longer than the {hold_seconds:.0f}s the gateway holds a call"
    return False, f"sent {-lead:.1f}s after the relay connected, later than the first {FIRST_SECONDS_AFTER_THE_RELAY_CONNECTS}s the seam covers"


def runs_once(runs_reading):
    """Whether the agent ran a message exactly once, read as runs=<count>."""
    told = dict(line.split("=", 1) for line in runs_reading.splitlines() if "=" in line).get("runs", "").strip()
    count = int(told) if told.isdigit() else -1
    return count == 1, f"{count if count >= 0 else 'unreadable'} runs carry the token"


def kept_once(carrying_reading):
    """Whether the messenger holds exactly one message carrying a file, read as carrying=<count>."""
    told = dict(line.split("=", 1) for line in carrying_reading.splitlines() if "=" in line).get("carrying", "").strip()
    count = int(told) if told.isdigit() else -1
    return count == 1, f"{count if count >= 0 else 'unreadable'} messages in the messenger carry the file"


def a_picture_of_its_own(token):
    """A one-row PNG whose pixels are the token, so no other file the rig sends has its digest."""

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    colors = token.encode()
    width = -(-len(colors) // 3)
    header = struct.pack(">IIBBBBB", width, 1, 8, 2, 0, 0, 0)
    pixels = zlib.compress(b"\x00" + colors.ljust(width * 3, b"\x00"))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


def picture_digest(token):
    return hashlib.sha256(a_picture_of_its_own(token)).hexdigest()


def is_chatd_ready(reading):
    return reading.strip().endswith("ready")


@dataclass(frozen=True)
class SeamSent:
    """What a member's session said when it sent at the seam, and on which box chatd answered ready first."""

    box_name: str
    session: dict
    told: str


def file_name_of(occasion):
    return re.sub(r"[^a-z0-9]+", "-", occasion.lower()).strip("-")
