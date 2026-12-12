import sys
import unittest
import zlib
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repository_root / "tools"))

import native_install_take_over as take_over  # noqa: E402

SENT_AT_MILLISECONDS = 1_000_000_000


class DeclaredTests(unittest.TestCase):
    def test_the_hold_is_read_from_the_gateway_s_own_declaration(self):
        self.assertEqual(take_over.gateway_hold_seconds("export const hostHoldMilliseconds = 15_000;\n"), 15)
        self.assertGreater(take_over.gateway_hold_seconds(), 0)

    def test_a_gateway_that_declares_no_hold_is_refused(self):
        with self.assertRaises(ValueError):
            take_over.gateway_hold_seconds("export const somethingElse = 1;")

    def test_the_newest_migration_that_defines_the_lapse_gives_it(self):
        older = "create function internal.company_lease_lapse()\nreturns interval\nas $$\n  select interval '10 seconds';\n$$;"
        newer = "create or replace function internal.company_lease_lapse()\nreturns interval\nas $$\n  select interval '7 seconds';\n$$;"
        self.assertEqual(take_over.lease_lapse_seconds([older, "select 1;", newer]), 7)
        self.assertGreater(take_over.lease_lapse_seconds(), 0)


class PhaseTests(unittest.TestCase):
    def test_every_phase_is_asked_of_the_journal(self):
        command = take_over.phases_command(1_700_000_000)
        for name, unit, _ in take_over.PHASES:
            self.assertIn(unit, command)
            self.assertIn(name.split()[0], command)
        self.assertIn("--since @1700000000", command)

    def test_a_phase_the_box_never_logged_reads_as_none(self):
        phases = take_over.phases_read("take\t1700000010.250000\npromote\t\n")
        self.assertEqual(phases["take"], 1700000010.25)
        self.assertIsNone(phases["promote"])
        self.assertIsNone(phases["gateway connected"])

    def test_the_timings_count_from_the_cut_and_from_the_lapse(self):
        phases = {name: None for name, _, _ in take_over.PHASES} | {"take": 110.0, "gateway connected": 118.5}
        told = take_over.timings_told("box-b", "the power went", 100.0, 109.5, phases)
        self.assertIn("lapse 9.5", told)
        self.assertIn("take 10.0", told)
        self.assertIn("promote not logged", told)
        self.assertIn("from the lapse to the gateway connected 9.0", told)

    def test_an_unread_lapse_is_said_and_nothing_counts_from_it(self):
        told = take_over.timings_told("box-b", "the power went", 100.0, None, {"gateway connected": 118.5})
        self.assertIn("lapse unread", told)
        self.assertNotIn("from the lapse", told)


class PromoteTests(unittest.TestCase):
    def test_take_overs_that_promoted_within_the_bound_hold(self):
        is_prompt, told = take_over.promotes_promptly([("box-b", "the power went", {"restore": 109.0, "promote": 110.6})])
        self.assertTrue(is_prompt)
        self.assertIn("box-b after the power went: promoted 1.6s after its restore began", told)

    def test_one_take_over_that_waited_past_the_bound_fails_them_all(self):
        timed = [
            ("box-b", "the power went", {"restore": 109.0, "promote": 110.6}),
            ("box-c", "the holder lost its line", {"restore": 113.6, "promote": 113.6 + take_over.boxes.PROMOTE_SECONDS_AFTER_THE_RESTORE + 45}),
        ]
        is_prompt, told = take_over.promotes_promptly(timed)
        self.assertFalse(is_prompt)
        self.assertIn("box-c after the holder lost its line: promoted 55.0s", told)

    def test_a_take_over_that_logged_no_promotion_does_not_hold(self):
        is_prompt, told = take_over.promotes_promptly([("box-b", "the power went", {"restore": 109.0, "promote": None})])
        self.assertFalse(is_prompt)
        self.assertIn("no promotion logged", told)

    def test_no_timed_take_over_does_not_hold(self):
        self.assertFalse(take_over.promotes_promptly([])[0])


class LiveCopyTests(unittest.TestCase):
    def test_the_live_copy_is_read_as_postgresql_holds_it(self):
        for asked in ("pg_wal", ".history", "pg_controldata", "pg_last_wal_replay_lsn()", "pg_stat_wal_receiver", "$live.json", f"live={take_over.LIVE_COPY_PATH}"):
            self.assertIn(asked, take_over.LIVE_COPY_COMMAND)


class ChatdTests(unittest.TestCase):
    def test_chatd_is_ready_only_when_the_guest_loop_said_so(self):
        self.assertTrue(take_over.is_chatd_ready("ready\n"))
        self.assertFalse(take_over.is_chatd_ready("waiting\n"))
        self.assertFalse(take_over.is_chatd_ready(""))

    def test_the_restore_starts_where_the_box_daemon_logs_it(self):
        self.assertIn(("restore", take_over.BOX_UNIT_NAME, "taking the company over from"), take_over.PHASES)


class RefusalTests(unittest.TestCase):
    def test_a_refusal_holds_when_no_box_connected_within_the_hold(self):
        is_owed, told = take_over.refusal_is_owed(SENT_AT_MILLISECONDS, [1_000_000 + 21.0], 15)
        self.assertTrue(is_owed)
        self.assertIn("21.0s after the send", told)

    def test_a_refusal_does_not_hold_when_a_box_connected_within_the_hold(self):
        is_owed, told = take_over.refusal_is_owed(SENT_AT_MILLISECONDS, [1_000_000 + 14.0], 15)
        self.assertFalse(is_owed)
        self.assertIn("14.0s after the send", told)

    def test_a_connection_before_the_send_is_not_one_the_send_waited_for(self):
        self.assertTrue(take_over.refusal_is_owed(SENT_AT_MILLISECONDS, [1_000_000 - 3.0], 15)[0])

    def test_a_send_with_no_time_does_not_hold(self):
        self.assertFalse(take_over.refusal_is_owed(None, [], 15)[0])


class SeamTests(unittest.TestCase):
    def test_a_send_the_gateway_held_for_the_box_is_at_the_seam(self):
        is_at_the_seam, told = take_over.sent_at_the_seam(SENT_AT_MILLISECONDS, 1_000_000 + 2.5, 15)
        self.assertTrue(is_at_the_seam)
        self.assertIn("held it", told)

    def test_a_send_in_the_first_seconds_after_the_box_connected_is_at_the_seam(self):
        self.assertTrue(take_over.sent_at_the_seam(SENT_AT_MILLISECONDS, 1_000_000 - 4.0, 15)[0])

    def test_a_send_long_before_or_after_the_connection_is_not(self):
        self.assertFalse(take_over.sent_at_the_seam(SENT_AT_MILLISECONDS, 1_000_000 + 20.0, 15)[0])
        self.assertFalse(take_over.sent_at_the_seam(SENT_AT_MILLISECONDS, 1_000_000 - 30.0, 15)[0])

    def test_a_box_that_never_connected_leaves_no_seam(self):
        self.assertFalse(take_over.sent_at_the_seam(SENT_AT_MILLISECONDS, None, 15)[0])

    def test_one_run_and_one_kept_message_hold_and_any_other_count_does_not(self):
        self.assertTrue(take_over.runs_once("runs=1\n")[0])
        self.assertFalse(take_over.runs_once("runs=2\n")[0])
        self.assertFalse(take_over.runs_once("runs=ERROR\n")[0])
        self.assertTrue(take_over.kept_once("carrying=1\n")[0])
        self.assertFalse(take_over.kept_once("carrying=0\n")[0])


class PictureTests(unittest.TestCase):
    def test_each_token_makes_a_png_of_its_own(self):
        picture = take_over.a_picture_of_its_own("one")
        self.assertTrue(picture.startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertNotEqual(take_over.picture_digest("one"), take_over.picture_digest("two"))

    def test_it_holds_only_chunks_no_sender_strips(self):
        picture = take_over.a_picture_of_its_own("0123456789abcdef0123456789abcdef")
        offset, kinds = 8, []
        while offset < len(picture):
            length = int.from_bytes(picture[offset : offset + 4], "big")
            kinds.append(picture[offset + 4 : offset + 8])
            offset += 12 + length
        self.assertEqual(kinds, [b"IHDR", b"IDAT", b"IEND"])

    def test_every_chunk_carries_the_checksum_a_decoder_checks(self):
        picture = take_over.a_picture_of_its_own("one")
        offset = 8
        while offset < len(picture):
            length = int.from_bytes(picture[offset : offset + 4], "big")
            kind_and_data = picture[offset + 4 : offset + 8 + length]
            checksum = int.from_bytes(picture[offset + 8 + length : offset + 12 + length], "big")
            self.assertEqual(zlib.crc32(kind_and_data) & 0xFFFFFFFF, checksum)
            offset += 12 + length


class JournalTests(unittest.TestCase):
    def test_an_occasion_names_a_file(self):
        self.assertEqual(take_over.file_name_of("before the power goes on box-a, box-b"), "before-the-power-goes-on-box-a-box-b")


if __name__ == "__main__":
    unittest.main()
