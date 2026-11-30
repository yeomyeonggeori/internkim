"""A service box that keeps its power and loses its line, as `tools/test-native-install --boxes` judges it.

A building that loses its internet leaves the service box running with nobody able to reach it. The
record lets a standby take the company over once the box has not been seen for the lapse, and the box
itself cannot learn that happened. So it stops the company's services on its own once half the lapse
passes without the record confirming it. The rig drops everything the box sends past its own loopback,
reads the box's units and the record side by side until a standby serves, and gives the line back.
"""

import concurrent.futures
import json
import threading
import time
from dataclasses import dataclass

LINE_RULE_PRIORITY = 100
READING_INTERVAL_SECONDS = 2
LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS = 600

LINE_TOOLS_COMMAND = (
    "command -v ip >/dev/null || { export DEBIAN_FRONTEND=noninteractive; apt-get install -y iproute2 >/dev/null; }\n"
    "command -v ip"
)
CUT_THE_LINE_COMMAND = f"ip rule add priority {LINE_RULE_PRIORITY} blackhole && ip rule show"
RESTORE_THE_LINE_COMMAND = f"ip rule del priority {LINE_RULE_PRIORITY} 2>/dev/null; ip rule show"
STOP_THE_WRITERS_COMMAND = "systemctl stop 'rig-*-writer-*' 2>/dev/null; true"
ROLES_PATH = "/rest/v1/box?select=public_key,role&company_id=eq.%s"


@dataclass(frozen=True)
class Reading:
    seconds_after_the_cut: float
    another_box_serves: bool
    cut_box_runs_the_company: bool
    said: str


def stood_down_before_another_served(readings):
    """Whether no reading found the cut box running the company once the record had named another box.

    Each reading asks the record first and the box second, so a box found running after the record
    named another one ran beside it; the opposite order could not tell that from a box that stopped
    in between.
    """
    served = [reading for reading in readings if reading.another_box_serves]
    if not served:
        return False, f"the record named no other box in {len(readings)} readings, so nothing says which stopped first"
    stopped = next((reading for reading in readings if not reading.cut_box_runs_the_company), None)
    stopped_told = f"{stopped.seconds_after_the_cut:.0f}s" if stopped else "never"
    told = f"the box was first read with no company service {stopped_told} after its line went, and the record first named another box {served[0].seconds_after_the_cut:.0f}s after"
    beside = [reading for reading in served if reading.cut_box_runs_the_company]
    if beside:
        return False, f"{told}\nit still ran the company {beside[0].seconds_after_the_cut:.0f}s after, with another box named:\n{beside[0].said}"
    return True, f"{told}\n{served[0].said}"


def read_until(giving_up, started, read_roles, read_units, cut_key, runs_the_company):
    readings = []
    while not giving_up.is_set():
        roles = read_roles()
        said = read_units()
        readings.append(
            Reading(
                seconds_after_the_cut=time.monotonic() - started,
                another_box_serves=any(role == "service" for key, role in roles.items() if key != cut_key),
                cut_box_runs_the_company=runs_the_company(said),
                said=said.strip(),
            )
        )
        giving_up.wait(READING_INTERVAL_SECONDS)
    return readings


def the_service_box_loses_its_line(rig, step, serving, names, units_command, is_standing_by):
    """The service box keeps its power and loses its line; the box that takes the company over, once the line is back."""
    writers_acknowledged, stood_down, after_the_line_went, line_back = names
    writer = "line-cut"
    standbys = rig.running_standbys(serving)
    rig.start_the_writers(serving, writer)
    rig.observe_the_writers_acknowledged(step, writer, serving, writers_acknowledged)
    serving.checked_shell(LINE_TOOLS_COMMAND)
    keys = {rig.box_key_of(machine): machine for machine in standbys}
    since = {key: int(machine.shell("date +%s").stdout.strip() or 0) for key, machine in keys.items()}
    cut_key = rig.box_key_of(serving)
    giving_up = threading.Event()
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        try:
            cut = serving.checked_shell(CUT_THE_LINE_COMMAND)
            started = time.monotonic()
            print(f"{serving.name} lost its line and kept its power:\n{cut.stdout.strip()}", flush=True)
            reading = pool.submit(
                read_until,
                giving_up,
                started,
                lambda: roles_in_the_record(rig),
                lambda: serving.shell(units_command).stdout,
                cut_key,
                lambda said: not is_standing_by(said),
            )
            successor = rig.observe_what_the_take_over_keeps(step, writer, (keys, since, started), after_the_line_went, "the service box lost its line")
        finally:
            giving_up.set()
            restored = serving.shell(RESTORE_THE_LINE_COMMAND)
            print(f"{serving.name} has its line back (exit {restored.returncode})", flush=True)
            serving.shell(STOP_THE_WRITERS_COMMAND)
        readings = reading.result(timeout=READING_INTERVAL_SECONDS * 30)
    rig.judged_observation(
        step,
        stood_down,
        f"the role the record gives every box of the company and then `systemctl is-active` of the company's units on "
        f"{serving.name}, read every {READING_INTERVAL_SECONDS}s from its line going until a standby held the gateway",
        "a box cut off cannot be told another serves, so only its own units say whether the company ran twice",
        lambda: stood_down_before_another_served(readings),
    )
    rig.folded_observation(
        step,
        line_back,
        f"the role GET /api/company/box lists for {serving.name} once its line is back, and `systemctl is-active` of the company's units on it",
        "a box that serves again the moment it reaches the record runs the company beside the box that took it over",
        lambda scratch: (
            rig.observe_the_role(scratch, serving, "standby", "after its line came back", LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS),
            rig.observe_a_standby(scratch, serving, timeout_seconds=LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS),
        ),
    )
    return successor


def roles_in_the_record(rig):
    status, document = rig.plane.read_record(ROLES_PATH % rig.company_id)
    rows = json.loads(document) if status == 200 and document else []
    return {row["public_key"]: row["role"] for row in rows}
