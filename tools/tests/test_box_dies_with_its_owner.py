import os
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
LEASE = TOOLS / "box-dies-with-its-owner"


class BoxDiesWithItsOwnerTests(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.calls = self.directory / "calls"
        self.container = self.directory / "container"
        self.container.write_text(f'#!/bin/sh\necho "$*" >> {self.calls}\n')
        self.container.chmod(0o755)

    def recorded_calls(self):
        return self.calls.read_text().splitlines() if self.calls.exists() else []

    def owner(self):
        process = subprocess.Popen(["sleep", "60"])
        self.addCleanup(process.kill)
        return process

    def lease(self, owner_process_id):
        return subprocess.Popen(
            [sys.executable, str(LEASE), str(owner_process_id), "box-1", str(self.container)],
            start_new_session=True,
        )

    def test_a_box_is_deleted_when_its_owner_is_killed_outright(self):
        owner = self.owner()
        lease = self.lease(owner.pid)
        owner.send_signal(signal.SIGKILL)
        owner.wait()
        self.assertEqual(lease.wait(timeout=10), 0)
        self.assertEqual(self.recorded_calls(), ["delete --force box-1"])

    def test_a_box_whose_owner_is_already_gone_is_deleted_at_once(self):
        owner = subprocess.Popen(["true"])
        owner.wait()
        self.assertEqual(self.lease(owner.pid).wait(timeout=10), 0)
        self.assertEqual(self.recorded_calls(), ["delete --force box-1"])

    def test_a_released_box_outlives_its_owner(self):
        owner = self.owner()
        lease = self.lease(owner.pid)
        time.sleep(0.5)
        lease.terminate()
        lease.wait(timeout=10)
        owner.kill()
        owner.wait()
        self.assertEqual(self.recorded_calls(), [])


class RigMachineLeaseTests(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.calls = self.directory / "calls"
        container = self.directory / "container"
        container.write_text(f'#!/bin/sh\necho "$1 $2 $3" >> {self.calls}\n')
        container.chmod(0o755)
        self.container = container

    def run_an_owner(self, then):
        script = textwrap.dedent(f"""
            import sys, time
            sys.path.insert(0, {str(TOOLS)!r})
            import native_install_rig as rig
            machine = rig.Machine(
                "guest", {str(self.directory)!r}, container_binary={str(self.container)!r},
                package_cache_directory={str(self.directory / "packages")!r},
                download_cache_directory={str(self.directory / "downloads")!r},
            )
            machine.create()
            {then}
        """)
        return subprocess.Popen([sys.executable, "-c", script])

    def wait_for_call(self, wanted, timeout_seconds=10):
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            if self.calls.exists() and wanted in self.calls.read_text():
                return True
            time.sleep(0.1)
        return False

    def test_a_guest_is_deleted_when_the_rig_that_made_it_is_killed(self):
        owner = self.run_an_owner("time.sleep(60)")
        self.assertTrue(self.wait_for_call("start guest"))
        owner.send_signal(signal.SIGKILL)
        owner.wait()
        self.assertTrue(self.wait_for_call("delete --force guest"), self.calls.read_text())

    def test_a_kept_guest_outlives_the_rig_that_made_it(self):
        owner = self.run_an_owner("machine.keep()")
        self.assertEqual(owner.wait(timeout=30), 0)
        time.sleep(1)
        self.assertNotIn("delete", self.calls.read_text())


if __name__ == "__main__":
    unittest.main()
