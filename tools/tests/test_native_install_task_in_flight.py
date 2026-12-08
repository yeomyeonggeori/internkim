import json
import sys
import unittest
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repository_root / "tools"))

import native_install_task_in_flight as task_in_flight  # noqa: E402

TOKEN = "0123456789abcdef0123456789abcdef"


class RunningTests(unittest.TestCase):
    def test_the_request_runs_only_when_its_newest_task_reads_running(self):
        self.assertTrue(task_in_flight.request_is_running("status=running\n"))
        self.assertFalse(task_in_flight.request_is_running("status=completed\n"))
        self.assertFalse(task_in_flight.request_is_running(""))

    def test_a_scheduled_run_runs_when_any_of_its_tasks_reads_running(self):
        self.assertTrue(task_in_flight.a_scheduled_run_is_running("status=failed,running\n"))
        self.assertFalse(task_in_flight.a_scheduled_run_is_running("status=\n"))
        self.assertFalse(task_in_flight.a_scheduled_run_is_running("status=completed\n"))


class ConversationTests(unittest.TestCase):
    def test_the_request_conversation_is_the_channel_the_ledger_recorded(self):
        self.assertEqual(task_in_flight.request_conversation("conversation=4f1c2a\n"), "4f1c2a")

    def test_an_unread_conversation_is_nothing(self):
        self.assertEqual(task_in_flight.request_conversation("conversation=\n"), "")
        self.assertEqual(task_in_flight.request_conversation(""), "")


class AskingTests(unittest.TestCase):
    def test_the_request_asks_for_the_wait_before_the_file_and_the_reply(self):
        request = task_in_flight.request_for_slow_work(TOKEN)
        self.assertLess(request.index(f"sleep {task_in_flight.SLEEP_SECONDS}"), request.index(TOKEN))
        self.assertNotIn("'", request)
        self.assertNotIn("`", request)

    def test_the_scheduled_run_appends_its_own_token(self):
        self.assertIn(TOKEN, task_in_flight.instruction_for_a_slow_run(TOKEN))

    def test_the_slow_work_finishes_inside_one_shell_call_of_a_host(self):
        template = json.loads((repository_root / "host" / "runtime.template.json").read_text())
        self.assertLess(task_in_flight.SLEEP_SECONDS, template["terminal"]["timeoutSecond"])


class AnsweredOnceTests(unittest.TestCase):
    def test_one_answer_carrying_the_token_holds(self):
        ledger = f"task=t status=completed\nevents=\nanswered: {TOKEN}\nanswered: Confirmed, your message reached me."
        held, told = task_in_flight.answered_once(ledger, TOKEN)
        self.assertTrue(held)
        self.assertIn("1 answers", told)

    def test_two_answers_carrying_the_token_do_not_hold(self):
        ledger = f"answered: {TOKEN}\nanswered: {TOKEN}"
        self.assertFalse(task_in_flight.answered_once(ledger, TOKEN)[0])

    def test_no_answer_and_a_token_outside_an_answer_do_not_hold(self):
        ledger = f"task=t status=running\nreply.sent {TOKEN}"
        held, told = task_in_flight.answered_once(ledger, TOKEN)
        self.assertFalse(held)
        self.assertIn("0 answers", told)


class FinishedTests(unittest.TestCase):
    def test_a_seen_answer_and_a_completed_task_hold(self):
        self.assertTrue(task_in_flight.finished({"body": TOKEN}, "status=completed\n")[0])

    def test_a_completed_task_the_member_never_saw_does_not_hold(self):
        held, told = task_in_flight.finished(None, "status=completed\n")
        self.assertFalse(held)
        self.assertIn("no answer", told)

    def test_a_seen_answer_from_a_task_still_running_does_not_hold(self):
        held, told = task_in_flight.finished({"body": TOKEN}, "status=running\n")
        self.assertFalse(held)
        self.assertIn("ended running", told)


CONVERSATION = "conversation-0"
TAKEN_OVER_AT_MILLISECONDS = 1_000_000


def gap_session(status, message_id="", body=None, sent_at=TAKEN_OVER_AT_MILLISECONDS - 30_000):
    return {
        "conversationID": CONVERSATION,
        "sentAtMilliseconds": sent_at,
        "sent": {"status": status, "messageID": message_id, "body": body},
    }


class GapSendTests(unittest.TestCase):
    def test_a_send_answered_200_with_an_id_is_acknowledged(self):
        kind, _ = task_in_flight.classified_send(gap_session(200, "abc"))
        self.assertEqual(kind, task_in_flight.ACKNOWLEDGED)

    def test_a_refusal_with_a_body_is_refused(self):
        kind, told = task_in_flight.classified_send(gap_session(503, body={"error": "the company computer is not connected"}))
        self.assertEqual(kind, task_in_flight.REFUSED)
        self.assertIn("not connected", told)

    def test_a_timeout_a_gateway_timeout_or_an_empty_refusal_is_unanswered(self):
        for session in (
            gap_session(0, body={"error": "person.message.send was never answered"}),
            gap_session(504, body={"error": "timed out"}),
            gap_session(503, body=""),
            gap_session(200),
        ):
            kind, told = task_in_flight.classified_send(session)
            self.assertEqual(kind, task_in_flight.UNANSWERED)
            self.assertIn("neither refused nor acknowledged", told)

    def test_a_session_that_never_sent_is_unsent(self):
        kind, told = task_in_flight.classified_send({"refused": "the gateway refused the member socket"})
        self.assertEqual(kind, task_in_flight.UNSENT)
        self.assertIn("refused the member socket", told)

    def test_a_send_into_no_conversation_is_unsent(self):
        session = {**gap_session(503, body={"error": "no such conversation"}), "conversationID": ""}
        self.assertEqual(task_in_flight.classified_send(session)[0], task_in_flight.UNSENT)


class GapTimingTests(unittest.TestCase):
    def test_a_send_before_the_take_over_exercises_the_gap(self):
        self.assertTrue(task_in_flight.sent_before_the_take_over(gap_session(200, "abc"), TAKEN_OVER_AT_MILLISECONDS)[0])

    def test_a_send_at_or_after_the_take_over_does_not(self):
        for sent_at in (TAKEN_OVER_AT_MILLISECONDS, TAKEN_OVER_AT_MILLISECONDS + 5_000):
            held, told = task_in_flight.sent_before_the_take_over(gap_session(200, "abc", sent_at=sent_at), TAKEN_OVER_AT_MILLISECONDS)
            self.assertFalse(held)
            self.assertIn("gap was not exercised", told)

    def test_a_send_with_no_time_does_not(self):
        session = {"conversationID": CONVERSATION, "sent": {"status": 200, "messageID": "abc"}}
        self.assertFalse(task_in_flight.sent_before_the_take_over(session, TAKEN_OVER_AT_MILLISECONDS)[0])


class GapAnsweredTests(unittest.TestCase):
    def test_the_gap_request_asks_for_its_own_token(self):
        self.assertIn(TOKEN, task_in_flight.request_for_the_gap_token(TOKEN))

    def test_its_own_answer_and_a_completed_task_hold(self):
        ledger = f"task=t status=completed\nanswered: {TOKEN}"
        self.assertTrue(task_in_flight.answered_by_its_own_answer(ledger, "status=completed\n", TOKEN)[0])

    def test_another_tasks_answer_does_not_hold(self):
        ledger = "task=t status=completed\nanswered: fedcba9876543210fedcba9876543210\nanswered: Confirmed, your message reached me."
        held, told = task_in_flight.answered_by_its_own_answer(ledger, "status=completed\n", TOKEN)
        self.assertFalse(held)
        self.assertIn("0 answers", told)

    def test_its_own_answer_from_a_task_that_did_not_complete_does_not_hold(self):
        ledger = f"answered: {TOKEN}"
        held, told = task_in_flight.answered_by_its_own_answer(ledger, "status=failed\n", TOKEN)
        self.assertFalse(held)
        self.assertIn("ended failed", told)

    def test_an_acknowledged_message_holds_only_kept_and_answered(self):
        self.assertTrue(task_in_flight.kept_and_answered("hello", "abc hello", True)[0])
        self.assertFalse(task_in_flight.kept_and_answered("hello", "", True)[0])
        self.assertFalse(task_in_flight.kept_and_answered("hello", "abc hello", False)[0])


class RanOnceTests(unittest.TestCase):
    def test_one_line_holds(self):
        self.assertTrue(task_in_flight.ran_once("lines=1\n")[0])

    def test_none_two_or_unreadable_do_not_hold(self):
        self.assertFalse(task_in_flight.ran_once("lines=0\n")[0])
        self.assertFalse(task_in_flight.ran_once("lines=2\n")[0])
        held, told = task_in_flight.ran_once("")
        self.assertFalse(held)
        self.assertIn("unreadable", told)

    def test_an_effect_appeared_once_any_line_is_there(self):
        self.assertTrue(task_in_flight.an_effect_appeared("lines=2\n"))
        self.assertFalse(task_in_flight.an_effect_appeared("lines=0\n"))
        self.assertFalse(task_in_flight.an_effect_appeared(""))


if __name__ == "__main__":
    unittest.main()
