import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import native_install_model_stand_in as model_stand_in  # noqa: E402
import native_install_task_in_flight as task_in_flight  # noqa: E402


class PlayContractTests(unittest.TestCase):
    """The stand-in's own tests judge how it answers a play; this judges only that it takes the plays the rig writes."""

    def test_the_stand_in_takes_every_play_the_rig_writes_and_refuses_one_it_cannot_read(self):
        token = uuid.uuid4().hex
        with tempfile.TemporaryDirectory() as directory:
            stand_in = model_stand_in.ModelStandIn(model_stand_in.build(Path(directory)), Path(directory) / "stand-in.log", "127.0.0.1")
            self.addCleanup(stand_in.stop)
            for played in (
                model_stand_in.a_file_and_its_token(token),
                task_in_flight.the_slow_request_played(token),
                task_in_flight.the_slow_scheduled_run_played(token),
                task_in_flight.the_gap_message_played(token),
            ):
                stand_in.play(played)
            with self.assertRaises(model_stand_in.RigFailure):
                stand_in.play({"key": token, "actions": [{"toolName": "reply"}]})


class SettingsTests(unittest.TestCase):
    def pointed(self, settings):
        with patch.object(model_stand_in, "CONFFILE_PATH", str(settings)):
            script = model_stand_in.settings_pointing_at("http://192.0.2.1:4242/v1")
        subprocess.run(["sh", "-eu", "-c", script], check=True)
        return settings.read_text()

    def test_pointing_a_box_replaces_the_endpoint_it_named_and_keeps_the_rest(self):
        with tempfile.TemporaryDirectory() as directory:
            settings = Path(directory) / "company-host.env"
            settings.write_text("KEEP=1\nMODEL_ENDPOINT=http://old/v1\n")
            self.assertEqual(self.pointed(settings), "KEEP=1\nMODEL_ENDPOINT=http://192.0.2.1:4242/v1\n")

    def test_pointing_a_box_with_no_settings_yet_writes_them(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(self.pointed(Path(directory) / "company-host.env"), "MODEL_ENDPOINT=http://192.0.2.1:4242/v1\n")


if __name__ == "__main__":
    unittest.main()
