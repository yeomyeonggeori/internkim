"""The box that holds the company loses its power while the agent works, as `tools/test-native-install --boxes` judges it.

Every other power cut of step 15 waits for the agent to come to rest. Here a member has asked for work that
takes minutes and a scheduled run is under way when the power goes, and the member writes again before
another box holds the company. The box that takes it owes the member one answer to the work, an answer or a refusal
to the message sent into the gap, and the scheduled run's effect once.
"""

import concurrent.futures
import json
import shlex
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass

import native_install_boxes as boxes
import native_install_model_stand_in as model_stand_in
import native_install_take_over as take_over
from native_install_rig import REPOSITORY_ROOT, RigFailure

RUNTIME_TEMPLATE_PATH = REPOSITORY_ROOT / "host" / "runtime.template.json"
SHELL_HEADROOM_SECONDS = 30


def shell_call_limit_seconds():
    """How long one shell call may run on a host, as the runtime template every host renders sets it."""
    return json.loads(RUNTIME_TEMPLATE_PATH.read_text())["terminal"]["timeoutSecond"]


SLEEP_SECONDS = shell_call_limit_seconds() - SHELL_HEADROOM_SECONDS
SCHEDULE_DUE_SECONDS = 15
READING_INTERVAL_SECONDS = 5
LONGEST_WAIT_FOR_THE_WORK_IN_FLIGHT_SECONDS = 300
LONGEST_WAIT_FOR_THE_ANSWER_SECONDS = 1800
LONGEST_WAIT_FOR_THE_TASK_TO_END_SECONDS = 300
LONGEST_WAIT_FOR_THE_GAP_ANSWER_SECONDS = 900
LONGEST_WAIT_FOR_THE_SCHEDULED_EFFECT_SECONDS = 900
SETTLE_AFTER_THE_TAKE_OVER_SECONDS = 900
OCCASION = "the power went with a task in flight"

RUNNING_STATUS = "running"
COMPLETED_STATUS = "completed"
ANSWERED_PREFIX = "answered: "
ACKNOWLEDGED = "acknowledged"
REFUSED = "refused"
UNANSWERED = "unanswered"
UNSENT = "unsent"
ACKNOWLEDGED_STATUS = 200
REFUSAL_STATUS_FLOOR = 400
GATEWAY_TIMEOUT_STATUS = 504

SCHEDULED_RUN_STATUS_QUERY = (
    "select 'status=' || coalesce(string_agg(status, ',' order by created_at), '') from task_run "
    f"where origin_conversation_id = '{boxes.SCHEDULE_SESSION_PREFIX}%(schedule)s';"
)
EFFECT_LINES_COMMAND = "printf 'lines=%%s\\n' \"$(grep -rhxF -- %(token)s %(people)s 2>/dev/null | wc -l | tr -d ' ')\""


@dataclass(frozen=True)
class Commands:
    """The rig's own readings, each a guest script built for the box being driven."""

    task_status: Callable[[str], str]
    task_conversation: Callable[[str], str]
    ledger: Callable[[str, str], str]
    stored: Callable[[str], str]
    people_directory: str
    terminal_statuses: tuple


@dataclass(frozen=True)
class InFlight:
    request_running: bool
    scheduled_run_running: bool
    conversation_id: str
    told: str


def reported(reading):
    return dict(line.split("=", 1) for line in reading.splitlines() if "=" in line)


def request_conversation(reading):
    """The request's conversation as the agent's ledger recorded it at launch, or nothing when it was not read."""
    return reported(reading).get("conversation", "").strip()


def request_is_running(reading):
    return reported(reading).get("status") == RUNNING_STATUS


def a_scheduled_run_is_running(reading):
    return RUNNING_STATUS in reported(reading).get("status", "").split(",")


def request_for_slow_work(token):
    return f"First run sleep {SLEEP_SECONDS} in the shell and wait until it finishes. Then: " + boxes.file_request(token)


def instruction_for_a_slow_run(token):
    return (
        f"Run sleep {SLEEP_SECONDS} in the shell and wait until it finishes. Then append one line that is only {token} "
        "to a text file in my own workspace, making the file if it is missing, and tell me in one short message that you did."
    )


def request_for_the_gap_token(token):
    return f"Reply to me with nothing but {token}."


def the_slow_request_played(token):
    """The member's slow work as the stand-in plays it: the shell sleeps, the file whose only line is the token, then the token alone."""
    return model_stand_in.a_file_and_its_token(token, [model_stand_in.shell(f"sleep {SLEEP_SECONDS}")])


def the_slow_scheduled_run_played(token):
    """The scheduled run as the stand-in plays it: the shell sleeps, appends the token's own line, and the run says it did."""
    return model_stand_in.play(
        token,
        ["bash"],
        [
            model_stand_in.shell(f"sleep {SLEEP_SECONDS}"),
            model_stand_in.shell(f"printf '%s\\n' {token} >> rig-scheduled-{token}.txt"),
            model_stand_in.replying("Appended the line."),
        ],
    )


def the_gap_message_played(token):
    return model_stand_in.play(token, [], [model_stand_in.replying(token)])


def replies_carrying(ledger_reading, token):
    """Every answer the messenger holds after the member's request that carries the token."""
    return [line for line in ledger_reading.splitlines() if line.startswith(ANSWERED_PREFIX) and token in line]


def answered_once(ledger_reading, token):
    carrying = replies_carrying(ledger_reading, token)
    return len(carrying) == 1, f"{len(carrying)} answers carry the token:\n" + ("\n".join(carrying) or "none")


def finished(reply, status_reading):
    """Whether the member's own session saw the answer carrying the token and the request's task ended completed."""
    status = reported(status_reading).get("status", "") or "unread"
    is_finished = bool(reply) and status == COMPLETED_STATUS
    seen = "the member's session saw the answer" if reply else "no answer carrying the token reached the member's session"
    return is_finished, f"{seen}; the request's task ended {status}"


def is_an_explicit_refusal(sent):
    """Whether the gateway answered the send with a refusal it explained, which a timeout or an empty answer is not."""
    status = sent.get("status")
    is_refusal_status = isinstance(status, int) and status >= REFUSAL_STATUS_FLOOR and status != GATEWAY_TIMEOUT_STATUS
    return is_refusal_status and bool(sent.get("body"))


def classified_send(session):
    """What the member's session was told when it sent: acknowledged with an id, refused outright, told nothing, or never sent."""
    sent = session.get("sent")
    if not sent:
        return UNSENT, session.get("refused") or "the member's session reported no send"
    told = f"{sent.get('status')} {sent.get('messageID') or 'no message id'} {str(sent.get('body'))[:300]}"
    if not session.get("conversationID"):
        return UNSENT, f"the member's session sent into no conversation: {told}"
    if sent.get("status") == ACKNOWLEDGED_STATUS and sent.get("messageID"):
        return ACKNOWLEDGED, told
    if is_an_explicit_refusal(sent):
        return REFUSED, told
    return UNANSWERED, f"the send was neither refused nor acknowledged, so the member was told nothing: {told}"


def sent_before_the_take_over(session, taken_over_at_milliseconds):
    """Whether the member's send left before a follower was first read holding the company, the only send that exercises the gap."""
    sent_at = session.get("sentAtMilliseconds")
    if not isinstance(sent_at, (int, float)):
        return False, "the member's session reported no time for its send, so the gap was not exercised"
    seconds = abs(taken_over_at_milliseconds - sent_at) / 1000
    if sent_at < taken_over_at_milliseconds:
        return True, f"sent {seconds:.0f}s before a follower was first read holding the company"
    return False, f"sent {seconds:.0f}s after a follower was first read holding the company, so the gap was not exercised"


def answered_by_its_own_answer(ledger_reading, status_reading, token):
    """Whether an answer carrying the gap message's own token followed it and the gap message's task ended completed."""
    carrying = replies_carrying(ledger_reading, token)
    status = reported(status_reading).get("status", "") or "unread"
    is_answered = bool(carrying) and status == COMPLETED_STATUS
    return is_answered, f"{len(carrying)} answers carry the gap message's token; the gap message's task ended {status}"


def kept_and_answered(text, stored_reading, is_answered):
    is_kept = text in stored_reading
    return is_kept and is_answered, f"kept on the box that took over: {is_kept}; answered by its own answer: {is_answered}"


def ran_once(lines_reading):
    lines = reported(lines_reading).get("lines", "")
    count = int(lines) if lines.isdigit() else -1
    return count == 1, f"{count if count >= 0 else 'unreadable'} lines under the people's workspaces are the scheduled run's token"


def an_effect_appeared(lines_reading):
    return reported(lines_reading).get("lines", "0") not in ("", "0")


def not_in_flight(in_flight, which):
    return f"the {which} was never read running before the power went, so nothing was in flight to finish:\n{in_flight.told}"


def the_power_goes_with_a_task_in_flight(rig, step, holder, names, commands):
    """The holder loses its power while a member's slow task and a scheduled run are running; the box that takes the company."""
    taken_over_name, finished_name, answered_once_name, gap_name, ran_once_name = names
    if not holder:
        raise RigFailure("no box holds the company to ask for slow work")
    followers = [machine for machine in rig.box_machines if machine is not holder and machine.created and machine.container_state() == "running"]
    if not followers:
        raise RigFailure(f"no follower runs beside {holder.name} to take the company while work is in flight")
    token = uuid.uuid4().hex
    schedule_token = uuid.uuid4().hex
    gap_token = uuid.uuid4().hex
    gap_message = request_for_the_gap_token(gap_token)
    for played in (the_slow_request_played(token), the_slow_scheduled_run_played(schedule_token), the_gap_message_played(gap_token)):
        rig.model.play(played)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        asked = pool.submit(
            rig.plane.member_session,
            rig.company_id,
            request_for_slow_work(token),
            awaited_reply=token,
            reply_wait_seconds=LONGEST_WAIT_FOR_THE_ANSWER_SECONDS,
        )
        rig.keep_the_journals(f"before the work starts on {holder.name}")
        with rig.driving(holder, rig.files_command):
            schedule_id, in_flight = start_the_work(rig, commands, token, schedule_token, asked)
        keys, since, powered_off = rig.cut_the_power([holder], followers, keeps_the_journals=False)
        cut_since = min(since.values(), default=0)
        gap = pool.submit(sent_into_the_gap, rig, (gap_message, in_flight.conversation_id), powered_off)
        successor = rig.wait_for_a_take_over(step, keys, powered_off, taken_over_name, OCCASION)
        taken_over_at_milliseconds = time.time() * 1000
        taken_over = time.monotonic()
        session = asked.result()
        gap_session, gap_told = gap.result()
    with rig.driving(successor, rig.files_command):
        rig.wait_for_the_take_over_unit()
        observe_the_request(rig, step, commands, token, session, in_flight, (finished_name, answered_once_name))
        gap_told += f"; a follower was read holding the company {taken_over - powered_off:.0f}s after the power went"
        observe_the_gap_message(rig, step, commands, (gap_message, gap_token), (gap_session, gap_told, taken_over_at_milliseconds, in_flight.conversation_id, cut_since), gap_name)
        observe_the_scheduled_run(rig, step, commands, (schedule_id, schedule_token), (in_flight, taken_over), ran_once_name)
    if not all(observation.passed for observation in step.observations if observation.name in names):
        print(f"the model stand-in's leftovers: {json.dumps(rig.model.leftovers())}", flush=True)
        rig.print_the_take_over_evidence("the box that took over", {key: machine for key, machine in keys.items() if machine is successor}, since)
    return successor


def start_the_work(rig, commands, token, schedule_token, asked):
    """Waits for the member's request to run, asks for the scheduled run, and waits for both to be running."""
    started = time.monotonic()
    deadline = started + LONGEST_WAIT_FOR_THE_WORK_IN_FLIGHT_SECONDS
    schedule_id, creation, conversation_id = "", "", ""
    request_reading, schedule_reading = "", ""
    while time.monotonic() < deadline and not asked.done():
        request_reading = rig.machine.shell(commands.task_status(token)).stdout
        if request_is_running(request_reading) and not conversation_id:
            conversation_id = request_conversation(rig.machine.shell(commands.task_conversation(token)).stdout)
        if request_is_running(request_reading) and not creation:
            schedule_id, creation, _ = rig.ask_for_a_schedule(rig.machine, SCHEDULE_DUE_SECONDS, instruction_for_a_slow_run(schedule_token))
        if schedule_id:
            schedule_reading = rig.machine.shell(rig.in_the_agents_database_as_the_agent(SCHEDULED_RUN_STATUS_QUERY % {"schedule": schedule_id})).stdout
        if creation and not schedule_id:
            break
        if request_is_running(request_reading) and a_scheduled_run_is_running(schedule_reading):
            break
        time.sleep(READING_INTERVAL_SECONDS)
    told = (
        f"read {time.monotonic() - started:.0f}s after asking; the request: {request_reading.strip() or 'unread'}; "
        f"the scheduled run: {schedule_reading.strip() or 'unread'}; the request's conversation: {conversation_id or 'unread'}; asked for: {creation or 'nothing, the request never ran'}"
        + (f"\nthe member's session ended before the work ran: {str(asked.result())[:600]}" if asked.done() else "")
    )
    in_flight = InFlight(request_is_running(request_reading), a_scheduled_run_is_running(schedule_reading), conversation_id, told)
    print(f"work in flight when the power goes: {told}", flush=True)
    return schedule_id, in_flight


def sent_into_the_gap(rig, gap, powered_off):
    gap_message, conversation_id = gap
    if not conversation_id:
        return {}, "not sent, because the request's conversation was not read before the power went"
    sending = time.monotonic()
    session = rig.plane.member_session(rig.company_id, gap_message, conversation_id=conversation_id)
    answered = time.monotonic()
    return session, f"sent {sending - powered_off:.0f}s after the power went, the session answered {answered - powered_off:.0f}s after"


def observe_the_request(rig, step, commands, token, session, in_flight, names):
    finished_name, answered_once_name = names
    message_id = (session.get("sent") or {}).get("messageID") or "no-message"

    def is_finished():
        if not in_flight.request_running:
            return False, not_in_flight(in_flight, "request")
        ended = rig.machine.wait_until(
            commands.task_status(token),
            lambda said: reported(said).get("status") in commands.terminal_statuses,
            timeout_seconds=LONGEST_WAIT_FOR_THE_TASK_TO_END_SECONDS,
        )
        is_held, told = finished(session.get("reply"), ended.stdout)
        reply = str(session.get("reply"))[:400]
        refused = f"\n{session['refused']}" if session.get("refused") else ""
        return is_held, f"asked in {message_id}: {told}\n{reply}{refused}\n{rig.what_the_agent_did_with(token, message_id)}"

    def is_answered_once():
        if not in_flight.request_running:
            return False, not_in_flight(in_flight, "request")
        return answered_once(rig.machine.shell(commands.ledger(token, message_id)).stdout, token)

    rig.judged_observation(
        step,
        finished_name,
        f"the messages the member's own session lists in their direct conversation until one not written by the member carries the token, "
        f"for up to {LONGEST_WAIT_FOR_THE_ANSWER_SECONDS}s from asking, and the status of the request's task in the agent's ledger on the box that took over",
        "a task a member was running when the power went is owed to them; a box that holds the company and drops it answers nobody",
        is_finished,
    )
    rig.judged_observation(
        step,
        answered_once_name,
        "every message the messenger store on the box that took over holds after the member's request, from anyone but the member, that carries the token",
        "a task finished twice, once on each box, tells the member twice and has done its work twice",
        is_answered_once,
    )


def observe_the_gap_message(rig, step, commands, gap, sending, name):
    gap_message, gap_token = gap
    session, told, taken_over_at_milliseconds, conversation_id, cut_since = sending

    def judge():
        if not conversation_id:
            return False, f"the request's conversation could not be read before the power went, so no message was sent into the gap\n{told}"
        kind, sent = classified_send(session)
        if kind == REFUSED:
            connected_at = rig.gateway_connections_since(cut_since)
            is_owed, owed = take_over.refusal_is_owed(session.get("sentAtMilliseconds"), connected_at, take_over.gateway_hold_seconds())
            return is_owed, f"refused at send: {sent}\n{owed}\n{told}"
        if kind == UNANSWERED:
            return False, f"{sent}\n{told}"
        if kind == UNSENT:
            return False, f"the member's session never reached the send, so neither a refusal nor a kept message can be told: {sent}\n{told}"
        in_the_gap, timing = sent_before_the_take_over(session, taken_over_at_milliseconds)
        if not in_the_gap:
            return False, f"acknowledged at send: {sent}\n{timing}\n{told}"
        message_id = session["sent"]["messageID"]
        stored = rig.machine.shell(commands.stored(message_id)).stdout
        ended = rig.machine.wait_until(
            commands.task_status(gap_token),
            lambda said: reported(said).get("status") in commands.terminal_statuses,
            timeout_seconds=LONGEST_WAIT_FOR_THE_GAP_ANSWER_SECONDS,
        )
        ledger = rig.machine.shell(commands.ledger(gap_token, message_id)).stdout
        is_answered, answered = answered_by_its_own_answer(ledger, ended.stdout, gap_token)
        is_held, judged = kept_and_answered(gap_message, stored, is_answered)
        return is_held, f"acknowledged at send: {sent}\n{timing}\n{told}\n{judged}; {answered}\n{ledger.strip()[-600:]}"

    rig.judged_observation(
        step,
        name,
        "what the member's session was told when it sent a message asking for a token of its own just after the power went, into the request's "
        "conversation as the agent's ledger on the holder recorded it at launch, the time it sent "
        "beside the time a follower was first read holding the company, and when it was refused, every time a box's relay journal says it reached the "
        "gateway since the power went; when it was acknowledged before that, the row the messenger store on the box "
        "that took over holds for it, the status of its task in the agent's ledger there once it ends, within "
        f"{LONGEST_WAIT_FOR_THE_GAP_ANSWER_SECONDS}s, and every message after it from anyone but the member that carries its token",
        "a message acknowledged to the member and then neither kept nor answered is one the company lost without telling anyone, "
        "and one refused while a box connected within the gateway's hold is one the gateway should have handed over",
        judge,
    )


def observe_the_scheduled_run(rig, step, commands, schedule, when, name):
    schedule_id, token = schedule
    in_flight, taken_over = when
    lines_command = EFFECT_LINES_COMMAND % {"token": shlex.quote(token), "people": shlex.quote(commands.people_directory)}

    def judge():
        if not in_flight.scheduled_run_running:
            return False, not_in_flight(in_flight, "scheduled run")
        rig.machine.wait_until(lines_command, an_effect_appeared, timeout_seconds=LONGEST_WAIT_FOR_THE_SCHEDULED_EFFECT_SECONDS)
        time.sleep(max(0.0, taken_over + SETTLE_AFTER_THE_TAKE_OVER_SECONDS - time.monotonic()))
        is_held, told = ran_once(rig.machine.shell(lines_command).stdout)
        runs = rig.machine.shell(rig.in_the_agents_database_as_the_agent(boxes.SCHEDULE_RUN_QUERY % {"schedule": schedule_id})).stdout.strip()
        statuses = rig.machine.shell(rig.in_the_agents_database_as_the_agent(SCHEDULED_RUN_STATUS_QUERY % {"schedule": schedule_id})).stdout.strip()
        return is_held, f"{told}, read {SETTLE_AFTER_THE_TAKE_OVER_SECONDS}s after the take-over\n{runs[-400:]}\n{statuses[-400:]}"

    rig.judged_observation(
        step,
        name,
        f"the lines under the people's workspaces on the box that took over that are the scheduled run's token, read once one appears and again "
        f"{SETTLE_AFTER_THE_TAKE_OVER_SECONDS}s after the take-over, beside the task runs the schedule launched",
        "a run carried across and launched again does its work twice; the line it appends is the work, whatever its task rows say",
        judge,
    )
