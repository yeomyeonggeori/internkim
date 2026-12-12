"""A holder that keeps its power and loses its line, as `tools/test-native-install --boxes` judges it.

A building that loses its internet leaves the holder running with nobody able to reach it. The
record lets a follower take the company over once the box has not been seen for the lapse, and the box
itself cannot learn that happened. So it stops the company's services on its own once half the lapse
passes without the record confirming it. The rig drops everything the box sends past its own loopback,
reads the box's units and the record side by side until a follower holds the company, and gives the line back.
"""

import concurrent.futures
import threading
import time
from dataclasses import dataclass

LINE_RULE_PRIORITY = 100
READING_INTERVAL_SECONDS = 2
LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS = 600

LINE_TOOLS_COMMAND = "command -v ip"
CUT_THE_LINE_COMMAND = f"ip rule add priority {LINE_RULE_PRIORITY} blackhole && ip rule show"
RESTORE_THE_LINE_COMMAND = f"ip rule del priority {LINE_RULE_PRIORITY} 2>/dev/null; ip rule show"
STOP_THE_WRITERS_COMMAND = "systemctl stop 'rig-*-writer-*' 2>/dev/null; true"


@dataclass(frozen=True)
class Reading:
    seconds_after_the_cut: float
    another_box_holds: bool
    cut_box_runs_the_company: bool
    said: str


def stood_down_before_another_held(readings):
    """Whether no reading found the cut box running the company once the record had named another box.

    Each reading asks the record first and the box second, so a box found running after the record
    named another one ran beside it; the opposite order could not tell that from a box that stopped
    in between.
    """
    another_holding = [reading for reading in readings if reading.another_box_holds]
    if not another_holding:
        return False, f"the record named no other box in {len(readings)} readings, so nothing says which stopped first"
    stopped = next((reading for reading in readings if not reading.cut_box_runs_the_company), None)
    stopped_told = f"{stopped.seconds_after_the_cut:.0f}s" if stopped else "never"
    told = f"the box was first read with no company service {stopped_told} after its line went, and the record first named another box {another_holding[0].seconds_after_the_cut:.0f}s after"
    beside = [reading for reading in another_holding if reading.cut_box_runs_the_company]
    if beside:
        return False, f"{told}\nit still ran the company {beside[0].seconds_after_the_cut:.0f}s after, with another box named:\n{beside[0].said}"
    return True, f"{told}\n{another_holding[0].said}"


def read_until(giving_up, started, read_the_holder, read_units, cut_key, runs_the_company):
    readings = []
    while not giving_up.is_set():
        holder = read_the_holder()
        said = read_units()
        readings.append(
            Reading(
                seconds_after_the_cut=time.monotonic() - started,
                another_box_holds=holder is not None and holder != cut_key,
                cut_box_runs_the_company=runs_the_company(said),
                said=said.strip(),
            )
        )
        giving_up.wait(READING_INTERVAL_SECONDS)
    return readings


def the_holder_loses_its_line(rig, step, holder, names, units_command, is_following):
    """The holder keeps its power and loses its line; the box that takes the company over, once the line is back."""
    writers_acknowledged, stood_down, after_the_line_went, line_back = names
    writer = "line-cut"
    followers = rig.running_followers(holder)
    rig.start_the_writers(holder, writer)
    rig.observe_the_writers_acknowledged(step, writer, holder, writers_acknowledged)
    holder.checked_shell(LINE_TOOLS_COMMAND)
    rig.keep_the_live_copies(f"before {holder.name} loses its line")
    keys = {rig.box_key_of(machine): machine for machine in followers}
    since = {key: int(machine.shell("date +%s").stdout.strip() or 0) for key, machine in keys.items()}
    cut_key = rig.box_key_of(holder)
    giving_up = threading.Event()
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        try:
            cut = holder.checked_shell(CUT_THE_LINE_COMMAND)
            started = time.monotonic()
            print(f"{holder.name} lost its line and kept its power:\n{cut.stdout.strip()}", flush=True)
            reading = pool.submit(
                read_until,
                giving_up,
                started,
                rig.holder_in_the_record,
                lambda: holder.shell(units_command).stdout,
                cut_key,
                lambda said: not is_following(said),
            )
            successor = rig.observe_what_the_take_over_keeps(step, writer, (keys, since, started), after_the_line_went, "the holder lost its line")
        finally:
            giving_up.set()
            restored = holder.shell(RESTORE_THE_LINE_COMMAND)
            print(f"{holder.name} has its line back (exit {restored.returncode})", flush=True)
            holder.shell(STOP_THE_WRITERS_COMMAND)
        readings = reading.result(timeout=READING_INTERVAL_SECONDS * 30)
    rig.judged_observation(
        step,
        stood_down,
        f"the box the company's lease names and then `systemctl is-active` of the company's units on "
        f"{holder.name}, read every {READING_INTERVAL_SECONDS}s from its line going until a follower held the gateway",
        "a box cut off cannot be told another holds the company, so only its own units say whether the company ran twice",
        lambda: stood_down_before_another_held(readings),
    )
    rig.folded_observation(
        step,
        line_back,
        f"whether the lease in the record names {holder.name} once its line is back, and `systemctl is-active` of the company's units on it",
        "a box that holds the company again the moment it reaches the record runs the company beside the box that took it over",
        lambda scratch: (
            rig.observe_whether_it_holds(scratch, holder, False, "after its line came back", LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS),
            rig.observe_a_follower(scratch, holder, timeout_seconds=LONGEST_WAIT_FOR_THE_LINE_BACK_SECONDS),
        ),
    )
    return successor

