import sys
import threading
import unittest
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repository_root / "tools"))

import native_install_line_cut as line_cut  # noqa: E402


def reading(seconds, another_box_serves, cut_box_runs_the_company):
    return line_cut.Reading(seconds, another_box_serves, cut_box_runs_the_company, f"read at {seconds}s")


class StoodDownTests(unittest.TestCase):
    def test_a_box_that_stopped_before_the_record_named_another_held(self):
        held, told = line_cut.stood_down_before_another_served(
            [reading(10, False, True), reading(160, False, False), reading(310, True, False)]
        )
        self.assertTrue(held)
        self.assertIn("160s", told)
        self.assertIn("310s", told)

    def test_a_box_still_running_the_company_beside_another_did_not_hold(self):
        held, told = line_cut.stood_down_before_another_served(
            [reading(10, False, True), reading(310, True, True), reading(320, True, False)]
        )
        self.assertFalse(held)
        self.assertIn("still ran the company 310s", told)

    def test_a_box_that_started_the_company_again_beside_another_did_not_hold(self):
        held, _ = line_cut.stood_down_before_another_served(
            [reading(160, False, False), reading(310, True, False), reading(320, True, True)]
        )
        self.assertFalse(held)

    def test_a_run_in_which_no_other_box_was_named_did_not_hold(self):
        held, told = line_cut.stood_down_before_another_served([reading(10, False, True), reading(160, False, False)])
        self.assertFalse(held)
        self.assertIn("named no other box", told)
        self.assertFalse(line_cut.stood_down_before_another_served([])[0])


class ReadUntilTests(unittest.TestCase):
    def test_each_reading_asks_the_record_before_the_box_and_ignores_the_cut_boxs_own_role(self):
        giving_up = threading.Event()
        asked = []

        def read_roles():
            asked.append("record")
            return {"cut": "service", "left": "standby"} if len(asked) < 3 else {"cut": "service", "left": "service"}

        def read_units():
            asked.append("box")
            if len(asked) >= 4:
                giving_up.set()
            return "blueclaw.service=active\nbox=active\n"

        readings = line_cut.read_until(giving_up, 0, read_roles, read_units, "cut", lambda said: "blueclaw.service=active" in said)

        self.assertEqual(asked, ["record", "box", "record", "box"])
        self.assertEqual([made.another_box_serves for made in readings], [False, True])
        self.assertTrue(all(made.cut_box_runs_the_company for made in readings))


if __name__ == "__main__":
    unittest.main()
