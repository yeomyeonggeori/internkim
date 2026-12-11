import hashlib
import http.server
import importlib.machinery
import importlib.util
import io
import json
import os
import sys
import tarfile
import re
import subprocess
import types
import tempfile
import threading
import time
import unittest
import unittest.mock
import urllib.request
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repository_root / "tools"))

import native_install_families as families  # noqa: E402
import native_install_rig as rig  # noqa: E402


def load_driver():
    loader = importlib.machinery.SourceFileLoader(
        "native_install_driver", str(repository_root / "tools" / "test-native-install")
    )
    specification = importlib.util.spec_from_loader("native_install_driver", loader)
    module = importlib.util.module_from_spec(specification)
    loader.exec_module(module)
    return module


class FreePortTests(unittest.TestCase):
    def test_a_port_is_picked_below_the_range_outgoing_connections_take_theirs_from(self):
        ephemeral_first = int(subprocess.run(
            ["sysctl", "-n", "net.inet.ip.portrange.first"], capture_output=True, text=True, check=True
        ).stdout)
        self.assertLess(rig.free_port(), ephemeral_first)

    def test_a_port_another_listener_holds_on_every_address_is_never_picked(self):
        with rig.socket.socket() as listener:
            listener.bind(("0.0.0.0", 0))
            listener.listen()
            held_port = listener.getsockname()[1]
            with unittest.mock.patch.object(rig, "LISTENING_PORTS", range(held_port, held_port + 1)):
                with self.assertRaises(rig.RigFailure):
                    rig.free_port()


class ContainerStateTests(unittest.TestCase):
    def test_a_guest_that_never_reached_systemd_says_its_bootstrap_was_still_running(self):
        machine = rig.Machine("guest", Path(tempfile.gettempdir()))
        answers = {"cat /proc/1/comm 2>/dev/null": "sh\n"}

        def shell(script):
            return subprocess.CompletedProcess([], 0, answers.get(script, ""), "")

        with unittest.mock.patch.object(machine, "shell", side_effect=shell), \
                unittest.mock.patch.object(machine, "container_state", return_value="running"), \
                unittest.mock.patch.object(machine, "console_tail", return_value="Fedora 44 - Updates 86 KiB/s"):
            with self.assertRaises(rig.RigFailure) as raised:
                machine.wait_until_running(timeout_seconds=0)
        self.assertIn("bootstrap was still running as PID 1 (sh)", str(raised.exception))
        self.assertIn("86 KiB/s", str(raised.exception))

    def test_a_guest_reads_running_from_either_shape_the_container_cli_lists(self):
        for status in ("running", {"state": "running", "networks": []}):
            listed = json.dumps([{"configuration": {"id": "guest"}, "id": "guest", "status": status}])
            answered = RecordedCommands(lambda arguments: (0, listed))
            self.assertEqual(rig.listed_state("container", "guest", answered), "running")
            self.assertEqual(answered.calls, [["container", "ls", "-a", "--format", "json"]])

    def test_a_guest_the_container_cli_does_not_list_has_no_state(self):
        listed = json.dumps([{"configuration": {"id": "another"}, "status": "running"}])
        self.assertIsNone(rig.listed_state("container", "guest", RecordedCommands(lambda arguments: (0, listed))))


class RigVerdictTests(unittest.TestCase):
    def setUp(self):
        self.driver = load_driver()

    def rig_holding(self, *steps):
        judged = self.driver.Rig(unittest.mock.Mock())
        judged.steps = list(steps)
        return judged

    def passed_step(self):
        step = self.driver.Step(1, "passes")
        step.observe("it holds", "the guest", "").record(True, "")
        return step

    def test_a_step_the_run_was_asked_to_leave_out_neither_passes_nor_fails_the_rig(self):
        left_out = self.driver.Step(5, "left out").leave_out("--without-company was passed")
        judged = self.rig_holding(self.passed_step(), left_out)
        self.assertTrue(judged.verdict())
        self.assertIn("    not run: --without-company was passed", judged.report())

    def test_a_blocked_step_still_fails_the_rig(self):
        blocked = self.driver.Step(11, "blocked").block("no model key")
        self.assertFalse(self.rig_holding(self.passed_step(), blocked).verdict())


class RecordedCommands:
    """A command runner that answers from `answer` and keeps every command it was asked to run."""

    def __init__(self, answer):
        self.answer = answer
        self.calls = []

    def __call__(self, arguments):
        self.calls.append(list(arguments))
        exit_code, output = self.answer(arguments)
        return subprocess.CompletedProcess(arguments, exit_code, output, "")


class GuestRuntimeTests(unittest.TestCase):
    def directory(self):
        return Path(self.enterContext(tempfile.TemporaryDirectory()))

    def machine(self, runtime, kernel_image_path=rig.KERNEL_IMAGE_PATH):
        return rig.Machine(
            "guest", self.directory(), kernel_image_path=kernel_image_path, runtime=runtime,
            package_cache_directory=self.directory(), download_cache_directory=self.directory(),
        )

    def created(self, machine):
        with unittest.mock.patch.object(rig, "checked") as ran, unittest.mock.patch.object(rig, "box_lease"):
            machine.create()
        return ran.call_args_list[0].args[0]

    def test_macos_runs_its_guests_under_container_and_linux_under_docker(self):
        self.assertIs(rig.guest_runtime_for("darwin"), rig.CONTAINER_RUNTIME)
        self.assertIs(rig.guest_runtime_for("linux"), rig.DOCKER_RUNTIME)
        with self.assertRaises(SystemExit):
            rig.guest_runtime_for("win32")

    def test_this_host_picks_its_runtime_and_a_machine_takes_its_binary(self):
        self.assertIs(rig.GUEST_RUNTIME, rig.guest_runtime_for(sys.platform))
        self.assertEqual(self.machine(rig.DOCKER_RUNTIME).container_binary, "docker")
        self.assertEqual(self.machine(rig.CONTAINER_RUNTIME).container_binary, "container")

    def test_a_docker_guest_runs_systemd_privileged_in_a_cgroup_namespace_on_the_rigs_network(self):
        created = self.created(self.machine(rig.DOCKER_RUNTIME))
        pairs = list(zip(created, created[1:]))
        self.assertEqual(created[:2], ["docker", "create"])
        self.assertIn("--privileged", created)
        self.assertIn(("--cgroupns", "private"), pairs)
        self.assertIn(("--network", rig.RIG_NETWORK_NAME), pairs)
        self.assertIn(("--stop-signal", "SIGRTMIN+3"), pairs)
        self.assertNotIn("--kernel", created)

    def test_a_container_guest_boots_the_kernel_it_is_given(self):
        kernel = self.directory() / "Image"
        created = self.created(self.machine(rig.CONTAINER_RUNTIME, kernel_image_path=kernel))
        self.assertEqual(created[:2], ["container", "create"])
        self.assertIn(("--kernel", str(kernel)), list(zip(created, created[1:])))
        self.assertNotIn("--privileged", created)

    def test_docker_reads_a_guests_state_from_inspect(self):
        answered = RecordedCommands(lambda arguments: (0, "exited\n"))
        self.assertEqual(rig.inspected_state("docker", "guest", answered), "exited")
        self.assertEqual(answered.calls, [["docker", "inspect", "--format", "{{.State.Status}}", "guest"]])
        self.assertIsNone(rig.inspected_state("docker", "guest", RecordedCommands(lambda arguments: (1, ""))))

    def test_a_cut_power_waits_for_the_state_its_runtime_calls_stopped(self):
        machine = self.machine(rig.DOCKER_RUNTIME)
        states = iter(["running", "exited"])
        with unittest.mock.patch.object(rig, "checked") as ran, \
                unittest.mock.patch.object(machine, "container_state", side_effect=lambda: next(states)), \
                unittest.mock.patch.object(rig.time, "sleep"):
            machine.power_off()
        self.assertEqual(ran.call_args.args[0], ["docker", "kill", "--signal", "KILL", "guest"])

    def test_only_a_container_guest_needs_the_kernel_image(self):
        missing = self.directory() / "no-such-kernel"
        with self.assertRaises(rig.RigFailure):
            rig.preflight_container(self.machine(rig.CONTAINER_RUNTIME, kernel_image_path=missing), RecordedCommands(lambda arguments: (0, "")))
        rig.preflight_docker(self.machine(rig.DOCKER_RUNTIME, kernel_image_path=missing), RecordedCommands(lambda arguments: (0, "")))

    def test_docker_makes_the_rigs_network_when_it_is_missing(self):
        answered = RecordedCommands(lambda arguments: (1 if arguments[2] == "inspect" else 0, ""))
        rig.preflight_docker(self.machine(rig.DOCKER_RUNTIME), answered)
        self.assertIn(["docker", "network", "create", rig.RIG_NETWORK_NAME], answered.calls)

    def test_docker_takes_the_network_another_guest_made_first(self):
        inspections = iter([1, 0])
        answered = RecordedCommands(lambda arguments: (next(inspections) if arguments[2] == "inspect" else 1, ""))
        rig.preflight_docker(self.machine(rig.DOCKER_RUNTIME), answered)

    def test_docker_refuses_when_it_cannot_make_the_network(self):
        with self.assertRaises(rig.RigFailure):
            rig.preflight_docker(self.machine(rig.DOCKER_RUNTIME), RecordedCommands(lambda arguments: (1, "")))

    def test_each_runtime_keeps_its_cache_where_its_host_keeps_caches(self):
        home = Path("/home/someone")
        self.assertEqual(rig.CONTAINER_RUNTIME.cache_directory({}, home), home / "Library" / "Caches")
        self.assertEqual(rig.DOCKER_RUNTIME.cache_directory({}, home), home / ".cache")
        self.assertEqual(rig.DOCKER_RUNTIME.cache_directory({"XDG_CACHE_HOME": "/srv/cache"}, home), Path("/srv/cache"))

    def test_each_runtime_waits_on_its_owner_the_way_its_kernel_can(self):
        self.assertIs(rig.CONTAINER_RUNTIME.wait_until_gone, rig.wait_with_kqueue)
        self.assertIs(rig.DOCKER_RUNTIME.wait_until_gone, rig.wait_with_pidfd)


class GuestPackageCacheTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(unittest.mock.patch.object(rig, "box_lease"))

    def directory(self):
        return Path(self.enterContext(tempfile.TemporaryDirectory()))

    def run_hook(self, verb, kept, archives, lists):
        hook = (
            rig.GUEST_PACKAGE_HOOK.replace(rig.GUEST_PACKAGE_CACHE_PATH, str(kept))
            .replace("/var/cache/apt/archives", str(archives))
            .replace("/var/lib/apt/lists", str(lists))
        )
        subprocess.run(["sh", "-c", hook, "hook", verb], check=True)

    def test_every_guest_mounts_the_one_cache_its_image_and_architecture_share(self):
        cache = self.directory() / "debian"
        machine = rig.Machine("guest", self.directory(), package_cache_directory=cache, download_cache_directory=self.directory() / "downloads")
        with unittest.mock.patch.object(rig, "checked") as ran:
            machine.create()
        created = ran.call_args_list[0].args[0]
        self.assertIn(f"{cache}:{rig.GUEST_PACKAGE_CACHE_PATH}", created)
        self.assertEqual(rig.package_cache_for("debian:trixie-slim"), rig.package_cache_for("debian:trixie-slim"))
        self.assertNotEqual(rig.package_cache_for("debian:trixie-slim"), rig.package_cache_for("ubuntu:24.04"))

    def test_every_guest_may_limit_its_own_link_to_the_store(self):
        machine = rig.Machine("guest", self.directory(), package_cache_directory=self.directory(), download_cache_directory=self.directory())
        with unittest.mock.patch.object(rig, "checked") as ran:
            machine.create()
        created = ran.call_args_list[0].args[0]
        self.assertIn(("--cap-add", "CAP_NET_ADMIN"), list(zip(created, created[1:])))

    def test_every_guest_keeps_what_its_install_step_downloads_where_the_host_keeps_it(self):
        downloads = self.directory() / "downloads"
        machine = rig.Machine("guest", self.directory(), package_cache_directory=self.directory(), download_cache_directory=downloads)
        with unittest.mock.patch.object(rig, "checked") as ran:
            machine.create()
        created = ran.call_args_list[0].args[0]
        self.assertIn(f"{downloads}:{rig.GUEST_DOWNLOAD_CACHE_MOUNT_PATH}", created)
        self.assertIn(rig.GUEST_DOWNLOAD_CACHE_LINK, created[-1])
        self.assertEqual(rig.DOWNLOAD_CACHE_DIRECTORY.parent, rig.PACKAGE_CACHE_ROOT.parent)

    def guest_with_the_download_cache_mounted(self, starts=1):
        machine = rig.Machine("guest", self.directory(), package_cache_directory=self.directory(), download_cache_directory=self.directory() / "downloads")
        with unittest.mock.patch.object(rig, "checked") as ran:
            machine.create()
        arguments = ran.call_args_list[0].args[0]
        mount_point = next(argument for argument in arguments if argument.startswith(f"{machine.download_cache_directory}:")).split(":", 1)[1]
        guest_root = self.directory()
        macs_download_cache = guest_root / mount_point.lstrip("/")
        (macs_download_cache / "uv" / "archive-v0").mkdir(parents=True)
        (macs_download_cache / "uv" / "archive-v0" / "wheel").write_bytes(b"kept")
        self.assertIn(rig.GUEST_DOWNLOAD_CACHE_LINK, arguments[-1])
        for _ in range(starts):
            subprocess.run(["sh", "-c", rig.GUEST_DOWNLOAD_CACHE_LINK.replace("/var/", f"{guest_root}/var/")], check=True)
        return guest_root, macs_download_cache

    def test_removing_the_package_empties_none_of_the_macs_download_cache(self):
        guest_root, macs_download_cache = self.guest_with_the_download_cache_mounted()
        guest_download_cache = guest_root / rig.GUEST_DOWNLOAD_CACHE_PATH.lstrip("/")
        removal = subprocess.run(["rm", "-rf", str(guest_download_cache)], capture_output=True, text=True)
        self.assertEqual(removal.returncode, 0, removal.stderr)
        self.assertFalse(guest_download_cache.exists() or guest_download_cache.is_symlink())
        self.assertEqual((macs_download_cache / "uv" / "archive-v0" / "wheel").read_bytes(), b"kept")

    def test_a_guest_started_again_links_its_download_cache_once(self):
        guest_root, macs_download_cache = self.guest_with_the_download_cache_mounted(starts=2)
        self.assertEqual((guest_root / rig.GUEST_DOWNLOAD_CACHE_PATH.lstrip("/")).resolve(), macs_download_cache.resolve())
        self.assertEqual([path.name for path in macs_download_cache.iterdir()], ["uv"])

    def test_the_download_cache_is_dropped_whole_once_unused_or_past_its_limit(self):
        now = 2_000_000_000

        def downloads(size, age):
            directory = self.directory() / "downloads"
            (directory / "uv" / "archive-v0").mkdir(parents=True)
            (directory / "uv" / "archive-v0" / "wheel").write_bytes(b"x" * size)
            marker = directory / rig.DOWNLOAD_CACHE_USE_MARKER
            marker.touch()
            os.utime(marker, (now - age, now - age))
            return directory

        kept, unused, full = downloads(10, 60), downloads(10, rig.PACKAGE_CACHE_LONGEST_AGE_SECONDS + 1), downloads(200, 60)
        for directory in (kept, unused, full):
            rig.prune_download_cache(directory, now=now, limit_bytes=100)

        self.assertTrue((kept / "uv" / "archive-v0" / "wheel").exists())
        self.assertFalse((unused / "uv").exists() or (full / "uv").exists())
        self.assertEqual((unused / rig.DOWNLOAD_CACHE_USE_MARKER).stat().st_mtime, now)

    def guest_script(self, bootstrap_script):
        machine = rig.Machine(
            "guest", self.directory(), bootstrap_script=bootstrap_script,
            package_cache_directory=self.directory(), download_cache_directory=self.directory(),
        )
        with unittest.mock.patch.object(rig, "checked") as ran:
            machine.create()
        return ran.call_args_list[0].args[0][-1]

    def test_the_hooks_are_in_place_before_the_guest_first_asks_apt_for_anything(self):
        script = self.guest_script(rig.BOOTSTRAP_SCRIPT)
        self.assertLess(script.index(rig.GUEST_PACKAGE_HOOKS_PATH), script.index("apt-get update"))
        self.assertLess(script.index("seed-lists"), script.index("apt-get update"))

    def test_a_dnf_guest_is_seeded_and_keeps_its_cache_before_it_first_asks_dnf_for_anything(self):
        for family in ("fedora", "rhel-10"):
            script = self.guest_script(families.FAMILIES[family].bootstrap)
            first_install = script.index("dnf install")
            self.assertLess(script.index(rig.GUEST_DNF_WRAPPER_PATH), first_install, family)
            self.assertLess(script.index("seed-dnf"), first_install, family)
            self.assertLess(script.index("keepcache=True"), first_install, family)

    def run_dnf_hook(self, verb, kept, guest_caches):
        hook = (
            rig.GUEST_PACKAGE_HOOK.replace(rig.GUEST_PACKAGE_CACHE_PATH, str(kept))
            .replace("/var/cache/$cache", f"{guest_caches}/$cache")
        )
        subprocess.run(["sh", "-c", hook, "hook", verb], check=True)

    def test_a_dnf_guest_takes_the_kept_cache_and_gives_back_what_it_fetched_or_refreshed(self):
        kept, guest = self.directory(), self.directory()
        kept_repository = kept / "libdnf5" / "updates-7608"
        (kept_repository / "packages").mkdir(parents=True)
        (kept_repository / "repodata").mkdir()
        (kept_repository / "packages" / "systemd-259.rpm").write_text("kept systemd")
        (kept_repository / "repodata" / "repomd.xml").write_text("old index")
        os.utime(kept_repository / "repodata" / "repomd.xml", (1_700_000_000, 1_700_000_000))

        self.run_dnf_hook("seed-dnf", kept, guest)
        guest_repository = guest / "libdnf5" / "updates-7608"
        self.assertEqual((guest_repository / "packages" / "systemd-259.rpm").read_text(), "kept systemd")
        self.assertEqual(os.stat(guest_repository / "repodata" / "repomd.xml").st_mtime, 1_700_000_000)

        (guest_repository / "repodata" / "repomd.xml").write_text("new index")
        (guest_repository / "packages" / "curl-8.rpm").write_text("fetched curl")
        self.run_dnf_hook("keep-dnf", kept, guest)

        self.assertEqual((kept_repository / "repodata" / "repomd.xml").read_text(), "new index")
        self.assertEqual((kept_repository / "packages" / "curl-8.rpm").read_text(), "fetched curl")
        self.assertEqual([path.name for path in kept.rglob("*") if ".partial." in path.name], [])

    def test_the_dnf_wrapper_keeps_the_cache_and_answers_with_dnfs_own_status(self):
        directory = self.directory()
        real_dnf, hook, record = directory / "dnf", directory / "hook", directory / "record"
        real_dnf.write_text(f'#!/bin/sh\necho "dnf $*" >> {record}\nexit 7\n')
        hook.write_text(f'#!/bin/sh\necho "hook $*" >> {record}\n')
        for path in (real_dnf, hook):
            path.chmod(0o755)
        wrapper = rig.GUEST_DNF_WRAPPER.replace(rig.GUEST_DNF_PATH, str(real_dnf)).replace(rig.GUEST_PACKAGE_HOOK_PATH, str(hook))

        completed = subprocess.run(["sh", "-c", wrapper, "dnf", "install", "-y", "curl"])

        self.assertEqual(completed.returncode, 7)
        self.assertEqual(record.read_text().splitlines(), ["dnf install -y curl", "hook keep-dnf"])

    def test_dnf_metadata_its_index_no_longer_names_is_dropped(self):
        cache = self.directory()
        repodata = cache / "libdnf5" / "updates-7608" / "repodata"
        repodata.mkdir(parents=True)
        (repodata / "repomd.xml").write_text('<repomd><data type="primary"><location href="repodata/new-primary.xml.zck"/></data></repomd>')
        (repodata / "new-primary.xml.zck").write_text("current")
        (repodata / "old-primary.xml.zck").write_text("replaced")

        rig.prune_package_cache(cache)

        self.assertEqual(sorted(path.name for path in repodata.iterdir()), ["new-primary.xml.zck", "repomd.xml"])

    def test_a_guest_takes_the_packages_it_lacks_and_gives_back_the_ones_it_fetched(self):
        kept, archives, lists = self.directory(), self.directory(), self.directory()
        (kept / "archives").mkdir()
        (kept / "archives" / "curl_8.deb").write_text("kept curl")
        (archives / "curl_8.deb").write_text("the guest's own curl")
        (kept / "archives" / "jq_1.deb").write_text("kept jq")

        self.run_hook("seed", kept, archives, lists)
        (archives / "systemd_257.deb").write_text("fetched systemd")
        os.utime(archives / "systemd_257.deb", (1_700_000_000, 1_700_000_000))
        self.run_hook("keep", kept, archives, lists)

        self.assertEqual((archives / "jq_1.deb").read_text(), "kept jq")
        self.assertEqual((archives / "curl_8.deb").read_text(), "the guest's own curl")
        self.assertEqual((kept / "archives" / "systemd_257.deb").read_text(), "fetched systemd")
        self.assertGreater((kept / "archives" / "systemd_257.deb").stat().st_mtime, time.time() - 60)
        self.assertEqual([path.name for path in (kept / "archives").iterdir() if ".partial." in path.name], [])

    def test_the_lists_keep_their_times_so_apt_still_asks_the_mirror_what_changed(self):
        kept, archives, lists = self.directory(), self.directory(), self.directory()
        index = lists / "deb.debian.org_debian_dists_trixie_InRelease"
        index.write_text("release")
        os.utime(index, (1_700_000_000, 1_700_000_000))
        (lists / "lock").write_text("")

        self.run_hook("keep-lists", kept, archives, lists)
        fresh = self.directory()
        self.run_hook("seed-lists", kept, archives, fresh)

        self.assertEqual(os.stat(fresh / index.name).st_mtime, 1_700_000_000)
        self.assertFalse((kept / "lists" / "lock").exists())

    def test_the_cache_drops_what_is_old_or_past_its_limit_oldest_first(self):
        cache = self.directory()
        (cache / "archives").mkdir()
        now = 2_000_000_000

        def kept(name, size, age):
            path = cache / "archives" / name
            path.write_bytes(b"x" * size)
            os.utime(path, (now - age, now - age))
            return path

        stale = kept("old_1.deb", 10, rig.PACKAGE_CACHE_LONGEST_AGE_SECONDS + 1)
        stray = kept("half.deb.partial.42", 10, rig.PACKAGE_CACHE_STRAY_AGE_SECONDS + 1)
        newest = kept("new_1.deb", 60, 10)
        older = kept("older_1.deb", 60, 20)

        rig.prune_package_cache(cache, now=now, limit_bytes=100)

        self.assertEqual(sorted(path.name for path in (cache / "archives").iterdir()), [newest.name])
        self.assertFalse(stale.exists() or stray.exists() or older.exists())

    def test_dnf_packages_are_bounded_by_the_same_age_and_limit(self):
        cache = self.directory()
        packages = cache / "libdnf5" / "updates-7608" / "packages"
        packages.mkdir(parents=True)
        now = 2_000_000_000

        def kept(name, size, age):
            path = packages / name
            path.write_bytes(b"x" * size)
            os.utime(path, (now - age, now - age))
            return path

        stale = kept("old-1.rpm", 10, rig.PACKAGE_CACHE_LONGEST_AGE_SECONDS + 1)
        newest = kept("new-1.rpm", 60, 10)
        older = kept("older-1.rpm", 60, 20)

        rig.prune_package_cache(cache, now=now, limit_bytes=100)

        self.assertEqual([path.name for path in packages.iterdir()], [newest.name])
        self.assertFalse(stale.exists() or older.exists())


class StandInPackageTests(unittest.TestCase):
    def build(self, version="1.2.3", revision="abc123"):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        return rig.build_stand_in_package(directory, version, revision)

    def test_the_package_is_an_ar_archive_dpkg_would_recognise(self):
        package = self.build()
        name, payload = rig.read_archive_member(package, "debian-binary")
        self.assertEqual(name, "debian-binary")
        self.assertEqual(payload, b"2.0\n")
        for member in ("control.tar", "data.tar"):
            found, body = rig.read_archive_member(package, member)
            self.assertTrue(found.startswith(member), member)
            self.assertTrue(body)

    def test_the_package_carries_a_file_where_step_two_looks_for_the_hangul_face(self):
        _, body = rig.read_archive_member(self.build(), "data.tar")
        with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as archive:
            self.assertIn("." + rig.CARRIED_FONT_PATH, archive.getnames())

    def test_the_control_file_carries_the_fields_the_repository_index_needs(self):
        fields = rig.package_fields(self.build(version="9.9.9"))
        self.assertEqual(fields["Package"], "internkim")
        self.assertEqual(fields["Version"], "9.9.9")
        self.assertEqual(fields["Architecture"], "arm64")
        self.assertIn("ca-certificates", fields["Depends"])

    def test_a_continued_description_keeps_the_indentation_a_paragraph_needs(self):
        fields = rig.package_fields(self.build())
        continuation = fields["Description"].splitlines()[1:]
        self.assertTrue(continuation)
        for line in continuation:
            self.assertTrue(line.startswith(" "), repr(line))

    def test_the_data_archive_carries_the_directories_dpkg_unpacks_into(self):
        _, body = rig.read_archive_member(self.build(), "data.tar")
        with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as archive:
            names = {member.name for member in archive.getmembers()}
            directories = {member.name for member in archive.getmembers() if member.isdir()}
        self.assertIn("./usr/lib/internkim/blueclaw-posix-helper", names)
        self.assertIn("./usr/lib/internkim", directories)

    def test_the_helper_keeps_the_setuid_bit_the_permission_boundary_rests_on(self):
        _, body = rig.read_archive_member(self.build(), "data.tar")
        with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as archive:
            helper = archive.getmember("./usr/lib/internkim/blueclaw-posix-helper")
        self.assertEqual(helper.mode, 0o4755)

    def test_two_versions_differ_in_the_revision_their_services_report(self):
        first = self.build(version="1.0.0", revision="oneoneone")
        second = self.build(version="1.0.1", revision="twotwotwo")
        self.assertNotEqual(rig.package_fields(first)["Version"], rig.package_fields(second)["Version"])
        _, body = rig.read_archive_member(second, "data.tar")
        with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as archive:
            server = archive.extractfile("./usr/lib/internkim/health-server").read().decode()
        self.assertIn("twotwotwo", server)
        self.assertNotIn("@REVISION@", server)


class RepositoryPathTests(unittest.TestCase):
    def test_every_tracked_file_the_rig_reads_is_still_where_it_says(self):
        for name, path in repository_paths_the_rig_names():
            if is_ignored_by_git(path):
                continue
            with self.subTest(name=name):
                self.assertTrue(path.exists(), f"{name} names {path.relative_to(repository_root)}, which is gone")


def repository_paths_the_rig_names():
    for name, value in vars(rig).items():
        if isinstance(value, Path) and repository_root in value.parents:
            yield name, value


def is_ignored_by_git(path):
    checked = subprocess.run(["git", "-C", str(repository_root), "check-ignore", "-q", str(path)])
    return checked.returncode == 0


class ReleaseTests(unittest.TestCase):
    def published(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        package = rig.build_stand_in_package(directory / "packages", "1.0.0", "one")
        built = rig.write_release_directory(directory / "built", package)
        release = rig.Release(directory / "served")
        release.publish(built)
        release.serve()
        self.addCleanup(release.stop)
        return release, built

    def fetch(self, release, name):
        with urllib.request.urlopen(f"{release.download_url('127.0.0.1')}/{name}") as answered:
            return answered.read()

    def test_the_package_and_its_checksum_are_served_where_github_serves_the_latest_release(self):
        release, built = self.published()
        name = rig.asset_name(".deb")
        package = self.fetch(release, name)
        self.assertEqual(package, (built / name).read_bytes())
        listed = self.fetch(release, rig.CHECKSUMS_NAME).decode()
        self.assertEqual(listed, f"{hashlib.sha256(package).hexdigest()}  {name}\n")
        self.assertIn(f"/{rig.RELEASE_DOWNLOAD_PATH}", release.download_url("127.0.0.1"))

    def test_the_install_script_is_served_beside_the_release(self):
        release, _ = self.published()
        with urllib.request.urlopen(f"http://127.0.0.1:{release.port}/install.sh") as answered:
            self.assertEqual(answered.read(), rig.INSTALL_SCRIPT_PATH.read_bytes())

    def test_a_replaced_file_is_served_and_putting_it_back_leaves_the_build_untouched(self):
        release, built = self.published()
        name = rig.asset_name(".deb")
        original = (built / name).read_bytes()
        restore = release.replace(name, b"tampered")
        self.assertEqual(self.fetch(release, name), b"tampered")
        self.assertEqual((built / name).read_bytes(), original)
        restore()
        self.assertEqual(self.fetch(release, name), original)

    def test_the_rig_asks_for_the_names_the_build_writes(self):
        source = (rig.REPOSITORY_ROOT / "internal" / "cli" / "release_package.go").read_text()
        suffixes = re.findall(r'^\t\tSuffix:\s+"([^"]+)"', source, re.MULTILINE)
        self.assertEqual(suffixes, [".deb", ".rpm", ".pkg.tar.zst"])
        builder = re.search(
            r'return blueclaw\.CompanyPackageName \+ "-" \+ architecture \+ format\.Suffix', source)
        self.assertIsNotNone(builder, "release_package.go no longer names an asset <package>-<architecture><suffix>")
        self.assertEqual(rig.asset_name(".rpm"), f"{rig.PACKAGE_NAME}-{rig.ARCHITECTURE}.rpm")


class TheBoxIsGivenItsAppBeforeTheLine(unittest.TestCase):
    """A box that starts knowing only the package's homepage announces itself there and is handed a real code."""

    plane_url = "http://192.0.2.1:4321"

    def served_release(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        release = rig.Release(directory / "served")
        release.port = 8000
        return release, directory

    def test_the_install_script_runs_after_the_drop_in_names_the_plane(self):
        release, directory = self.served_release()
        drop_in_directory = directory / "box.service.d"
        self.enterContext(unittest.mock.patch.object(rig, "BOX_DROP_IN_DIRECTORY", str(drop_in_directory)))
        self.enterContext(unittest.mock.patch.object(rig, "BOX_DROP_IN_PATH", str(drop_in_directory / "app-url.conf")))
        fake_commands = directory / "bin"
        fake_commands.mkdir()
        curl = fake_commands / "curl"
        curl.write_text(f"#!/bin/sh\necho 'cat {drop_in_directory / 'app-url.conf'}'\n")
        curl.chmod(0o755)
        ran = subprocess.run(
            ["sh", "-c", release.install_line("192.0.2.1", self.plane_url)],
            capture_output=True, text=True, env={"PATH": f"{fake_commands}:/usr/bin:/bin"},
        )
        self.assertEqual(ran.returncode, 0, ran.stderr)
        self.assertEqual(ran.stdout, rig.box_drop_in(self.plane_url))

    def test_the_drop_in_is_the_one_the_self_hosting_page_gives_an_administrator(self):
        for page in ("self-hosting.mdx", "self-hosting.ko.mdx"):
            text = (repository_root / "docs" / page).read_text()
            self.assertIn(rig.BOX_DROP_IN_PATH, text, page)
            self.assertIn(rig.box_drop_in("https://example.com"), text, page)

    def test_every_guest_the_driver_installs_names_the_plane_the_run_starts(self):
        driver = load_driver()
        installing = driver.Rig(unittest.mock.Mock())
        installing.working_directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        installing.release, _ = self.served_release()
        installing.machine = unittest.mock.Mock(**{"host_gateway.return_value": "192.0.2.1"})
        line = installing.install_line(installing.machine)
        for name, value in (("local_plane_settings", {}), ("local_plane_signing_key", ""), ("seeded_administrator", ("", ""))):
            self.enterContext(unittest.mock.patch.object(rig, name, return_value=value))
        self.enterContext(unittest.mock.patch.object(rig.CompanyPlane, "start"))
        self.enterContext(unittest.mock.patch.object(rig.CompanyPlane, "reach_the_record_from"))
        installing.start_the_plane()
        self.assertIn(rig.box_drop_in(installing.plane.application_url), line)


class RestoreElsewhereTests(unittest.TestCase):
    def test_a_restore_machine_whose_install_fails_says_why_and_never_reaches_the_record(self):
        driver = load_driver()
        options = unittest.mock.Mock(restore_family="debian-13", package_directory=Path("packages"), kernel=None)
        options.name = "rig"
        restoring = driver.Rig(options)
        restoring.working_directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        restoring.archive_path = restoring.working_directory / "company.tar"
        restoring.install_line = lambda machine: "install"
        failed_install = subprocess.CompletedProcess("install", 100, stdout="E: Unable to locate package internkim\n", stderr="")
        guest = unittest.mock.Mock(**{"shell.return_value": failed_install})
        self.enterContext(unittest.mock.patch.object(driver, "Machine", return_value=guest))
        family = unittest.mock.Mock(**{"name": "debian-13", "package_in.return_value": Path("internkim.deb")})
        self.enterContext(unittest.mock.patch.dict(driver.FAMILIES, {"debian-13": family}))
        plane = unittest.mock.Mock()
        step = driver.Step(6, "a backup brings the company back on a fresh debian-13 machine")
        restoring.restore_elsewhere(step, plane)
        plane.reach_the_record_from.assert_not_called()
        self.assertEqual([observation.passed for observation in step.observations], [False])
        self.assertIn("Unable to locate package internkim", step.observations[0].detail)


class MergedUsrTests(unittest.TestCase):
    def setUp(self):
        self.driver = load_driver()

    def test_a_unit_path_is_asked_of_dpkg_under_both_of_its_names(self):
        spellings = self.driver.alternate_spellings("/usr/lib/systemd/system/internkim-admind.service")
        self.assertEqual(
            spellings,
            {
                "/usr/lib/systemd/system/internkim-admind.service",
                "/lib/systemd/system/internkim-admind.service",
            },
        )

    def test_a_path_outside_the_merged_directories_keeps_its_one_name(self):
        self.assertEqual(self.driver.alternate_spellings("/etc/internkim/runtime.json"), {"/etc/internkim/runtime.json"})


class DependencyReadingTests(unittest.TestCase):
    def test_every_name_in_the_packages_own_depends_line_is_read_back(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        package = rig.build_stand_in_package(directory, "1.0.0", "one")
        self.assertEqual(
            rig.dependency_names(rig.package_fields(package)["Depends"]), ["ca-certificates"]
        )

    def test_a_name_bounded_from_both_sides_is_asked_for_once(self):
        self.assertEqual(
            rig.dependency_names("libc6 (>= 2.35), libc6 (<< 3), ca-certificates"),
            ["libc6", "ca-certificates"],
        )

    def test_every_alternative_of_a_clause_is_kept_in_order(self):
        self.assertEqual(
            rig.dependency_alternatives("git, redis-server | valkey-server, jq (>= 1.6)"),
            [["git"], ["redis-server", "valkey-server"], ["jq"]],
        )

    def test_the_first_alternative_with_a_candidate_is_chosen(self):
        policy = {"redis-server": "(none)", "valkey-server": "8.1.1-1", "jq": "1.7"}
        script = "set -o pipefail\napt-cache() { case \"$2\" in " + " ".join(
            f"{name}) echo '  Candidate: {candidate}';;" for name, candidate in policy.items()
        ) + " esac; }\n" + rig.CANDIDATE_CHOICE_COMMAND % "'redis-server|valkey-server' 'jq' 'unknown-a|unknown-b'"
        chosen = subprocess.run(["bash", "-c", script], capture_output=True, text=True).stdout.split()
        self.assertEqual(chosen, ["valkey-server", "jq", "unknown-a"])

    def test_a_versioned_or_alternative_dependency_reduces_to_a_name_apt_can_install(self):
        self.assertEqual(
            rig.dependency_names("libc6 (>= 2.35), chromium | chromium-browser, jq"),
            ["libc6", "chromium", "jq"],
        )

    def test_the_plans_own_dependency_line_survives_the_wrapping_it_is_written_with(self):
        self.assertEqual(
            rig.dependency_names("ca-certificates, curl, git,\n openssl, python3-venv"),
            ["ca-certificates", "curl", "git", "openssl", "python3-venv"],
        )



class AgentPdfReadingTests(unittest.TestCase):
    def test_a_counted_pdf_is_a_file_received(self):
        driver = load_driver()
        self.assertTrue(driver.the_agent_sent_a_pdf("pdfs=1\n"))

    def test_none_counted_or_an_unreadable_store_is_nothing_received(self):
        driver = load_driver()
        self.assertFalse(driver.the_agent_sent_a_pdf("pdfs=0\n"))
        self.assertFalse(driver.the_agent_sent_a_pdf('pdfs=ERROR:relation"events"doesnotexist\n'))

class PdfTurnSettlingTests(unittest.TestCase):
    def setUp(self):
        self.driver = load_driver()

    def test_a_terminal_task_and_an_empty_queue_is_a_finished_turn(self):
        for status in ("completed", "failed", "cancelled"):
            self.assertTrue(self.driver.the_turn_has_settled(f"status={status}\nqueued=0\nkeys=\n"))

    def test_a_running_task_is_not_a_finished_turn(self):
        self.assertFalse(self.driver.the_turn_has_settled("status=running\nqueued=0\nkeys=\n"))

    def test_a_queued_event_is_not_a_finished_turn(self):
        self.assertFalse(self.driver.the_turn_has_settled("status=completed\nqueued=1\nkeys=abc \n"))

    def test_no_task_or_an_unreadable_queue_is_not_a_finished_turn(self):
        self.assertFalse(self.driver.the_turn_has_settled("status=\nqueued=0\n"))
        self.assertFalse(self.driver.the_turn_has_settled("status=completed\nqueued=the relay unit sets no RELAY_STATE_DIR\n"))

    def test_the_queue_command_names_its_keys(self):
        self.assertIn("keys=", self.driver.RELAY_QUEUE_COMMAND)

    def test_every_reading_of_an_answer_stays_in_the_askers_channel(self):
        for command in (self.driver.AGENT_ANSWER_COMMAND, self.driver.AGENT_PDF_COMMAND, self.driver.AGENT_LEDGER_COMMAND):
            self.assertIn("answer.channel_id is not distinct from asked.channel_id", command)


class RosterScopeTests(unittest.TestCase):
    def setUp(self):
        self.driver = load_driver()

    def test_the_roster_is_the_community_the_relay_serves(self):
        command = self.driver.RELAY_ROSTER_COMMAND
        self.assertIn("RELAY_URL=", command)
        self.assertIn("join communities community on community.id = member.community_id", command)
        self.assertIn("lower(community.host) = lower('$host')", command)

    def test_the_evidence_reads_communities_members_and_admind(self):
        command = self.driver.RELAY_MEMBERSHIP_EVIDENCE_COMMAND
        self.assertIn("select id, host, deletion_state from communities", command)
        self.assertIn("select community_id, pubkey, role from relay_members", command)
        self.assertIn("buzz relay membership", command)

    def test_both_commands_format_with_the_names_the_rig_gives_them(self):
        self.driver.RELAY_ROSTER_COMMAND % {"path": "p", "host_path": "h", "pubkey": "k"}
        self.driver.RELAY_MEMBERSHIP_EVIDENCE_COMMAND % {"path": "p", "admind": "a"}


class GuestsLeftBehindTests(unittest.TestCase):
    def guests_after(self, run_the_rig, keep=False):
        driver = load_driver()
        destroyed = []
        machine = unittest.mock.Mock(name="guest")
        machine.destroy.side_effect = lambda: destroyed.append(machine)
        the_rig = unittest.mock.Mock(restored_machine=None, box_machines=[])
        the_rig.every_machine.return_value = [machine]
        arguments = ["test-native-install", *(["--keep"] if keep else [])]
        with (
            unittest.mock.patch.object(driver, "Rig", return_value=the_rig),
            unittest.mock.patch.object(driver, "run_the_rig", side_effect=run_the_rig),
            unittest.mock.patch.object(driver.signal, "signal"),
            unittest.mock.patch("sys.argv", arguments),
            unittest.mock.patch("sys.stdout", io.StringIO()),
        ):
            try:
                driver.main()
            except OSError:
                pass
        return destroyed

    def test_a_failed_rig_destroys_its_guests(self):
        self.assertEqual(len(self.guests_after(lambda rig, options: 1)), 1)

    def test_a_rig_that_dies_on_an_unexpected_error_still_destroys_its_guests(self):
        def disk_full(rig, options):
            raise OSError(28, "No space left on device")

        self.assertEqual(len(self.guests_after(disk_full)), 1)

    def test_keep_leaves_the_guests_up_for_autopsy(self):
        self.assertEqual(self.guests_after(lambda rig, options: 1, keep=True), [])


if __name__ == "__main__":
    unittest.main()


class AddressesTheRigSpellsTests(unittest.TestCase):
    """Every port and path the rig asks at belongs to `internal/runtime/blueclaw`.

    A Go constant and a Python constant that mean the same thing are two copies,
    and the second one is how the rig came to poll 8081 for a relay that answers
    on 3000. These read the canonical ones and fail when they drift.
    """

    def declared_in_go(self, file_name, name):
        source = (rig.REPOSITORY_ROOT / "internal" / "runtime" / "blueclaw" / file_name).read_text()
        match = re.search(rf'^\t{name}\s+=\s*"([^"]+)"', source, re.MULTILINE)
        self.assertIsNotNone(match, f"internal/runtime/blueclaw no longer declares {name}")
        return match.group(1)

    def contract(self, name):
        return self.declared_in_go("blueclaw_contract.go", name)

    def package(self, name):
        return self.declared_in_go("company_host_package.go", name)

    def test_the_messenger_is_asked_where_its_unit_makes_it_answer(self):
        port, path = rig.MESSENGER_READINESS
        self.assertEqual(f"127.0.0.1:{port}", self.contract("BuzzRelayBindAddress"))
        self.assertEqual(path, self.contract("BuzzRelayReadinessPath"))

    def test_the_agent_is_asked_where_its_runtime_makes_it_listen(self):
        port, path = rig.AGENT_HEALTH
        self.assertEqual(f"http://127.0.0.1:{port}", self.contract("BlueclawBaseURL"))
        self.assertEqual(path, self.contract("BlueclawHealthCheckPath"))

    def test_the_revision_is_read_from_the_one_endpoint_that_carries_it(self):
        port, path = rig.REVISION_PROBE
        self.assertEqual(f"127.0.0.1:{port}", self.package("CompanyHostAdmindListenAddress"))
        self.assertEqual(path, self.contract("BlueclawHealthCheckPath"))
        blueclaw_health = (
            rig.REPOSITORY_ROOT / ".dependency" / "blueclaw" / "internal" / "httpserver" / "health_handler.go"
        )
        if blueclaw_health.exists():
            self.assertNotIn(
                "gitRevision",
                blueclaw_health.read_text(),
                "blueclaw's health now carries a revision; the rig can read the agent's own",
            )

    def test_the_conffile_and_the_condition_are_the_paths_the_package_uses(self):
        self.assertEqual(rig.CONFFILE_PATH, self.package("CompanyHostSettingsPath"))
        self.assertEqual(rig.COMPANY_CONDITION_PATH, self.package("CompanyHostEnvironmentPath"))

    def test_a_claimed_box_is_read_once_the_box_daemon_marks_its_install_done(self):
        daemon = (rig.REPOSITORY_ROOT / "internal" / "box" / "daemon.go").read_text()
        marker = re.search(r'^\tcompanyMarkerFileName\s+=\s*"([^"]+)"', daemon, re.MULTILINE)
        self.assertIsNotNone(marker, "internal/box no longer declares companyMarkerFileName")
        self.assertEqual(rig.INSTALLED_COMPANY_MARKER_PATH, self.package("CompanyHostBoxStatePath") + "/" + marker.group(1))

    def test_the_skills_tree_is_where_the_package_delivers_the_skills(self):
        self.assertEqual(rig.SKILLS_PATH, self.package("CompanyPackageLibraryRoot") + "/skills")

    def test_the_messenger_store_is_read_through_the_file_the_install_writes(self):
        self.assertEqual(rig.MESSENGER_DATABASE_PATH, self.package("CompanyHostBuzzDatabasePath"))

    def test_the_box_drop_in_starts_the_command_the_package_ships_with_only_its_app_given(self):
        self.assertEqual(rig.BOX_COMMAND, f"{self.package('CompanyPackageBinaryRoot')}/{self.package('CompanyPackageName')} box")
        declaration = (rig.REPOSITORY_ROOT / "internal" / "runtime" / "blueclaw" / "company_host_box_services.go").read_text()
        self.assertIn('Command:             []string{layout.CommandPath(), "box"}', declaration)
        self.assertEqual(
            rig.box_drop_in("http://192.0.2.1:4321"),
            f"[Service]\nExecStart=\nExecStart={rig.BOX_COMMAND} --app-url http://192.0.2.1:4321\n",
        )

    def test_the_bridge_is_asked_where_its_unit_makes_it_answer(self):
        port, path = rig.MESSENGER_BRIDGE
        self.assertEqual(f"http://127.0.0.1:{port}", self.package("CompanyHostChatdEndpoint"))
        self.assertEqual(path, self.contract("ChatdHealthPath"))


class TheSigningKeyIsTheOneTheStackPublishes(unittest.TestCase):
    """The app's key has to be the private half of what every verifier holds.

    A key derived from the shared secret satisfies nothing that reads a key set,
    which is what kept the host's handshake from opening and step 5 from
    carrying a message. Skipped when no stack is up; there is no local key to
    read without one.
    """

    def signing_key(self):
        try:
            return json.loads(rig.local_plane_signing_key())
        except rig.RigFailure as refusal:
            self.skipTest(str(refusal))

    def test_the_definition_emits_a_private_key_a_token_can_be_signed_with(self):
        key = self.signing_key()
        self.assertEqual(key["kty"], "EC")
        self.assertEqual(key["alg"], "ES256")
        self.assertIn("d", key)

    def local_plane_address(self):
        try:
            return rig.local_plane_settings()["API_URL"]
        except rig.RigFailure as refusal:
            self.skipTest(str(refusal))

    def test_that_key_is_the_one_the_record_publishes(self):
        key = self.signing_key()
        address = self.local_plane_address() + "/auth/v1/.well-known/jwks.json"
        with urllib.request.urlopen(address, timeout=10) as answered:
            published = json.loads(answered.read())
        self.assertIn(key["kid"], [held["kid"] for held in published["keys"]])


class StandInDeclinesTests(unittest.TestCase):
    """The stand-in has to decline to start for the same reason the package does."""

    def units(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        package = rig.build_stand_in_package(directory, "1.0.0", "one")
        _, body = rig.read_archive_member(package, "data.tar")
        with tarfile.open(fileobj=io.BytesIO(body), mode="r:*") as archive:
            return {
                member.name: archive.extractfile(member).read().decode()
                for member in archive.getmembers()
                if member.name.endswith(".service")
            }

    def test_every_stand_in_unit_waits_on_the_file_an_install_writes(self):
        units = self.units()
        self.assertTrue(units)
        for name, contents in units.items():
            self.assertIn(f"ConditionPathExists={rig.COMPANY_CONDITION_PATH}", contents, name)

    def test_the_stand_in_admin_gateway_answers_every_probe_on_its_port(self):
        admind = self.units()["./lib/systemd/system/internkim-admind.service"]
        served = next(
            line.split()[1:] for line in admind.splitlines() if line.startswith("ExecStart=")
        )
        port, _ = rig.ADMIN_GATEWAY_HEALTH
        for probe_port, path in rig.READINESS_PROBES:
            if probe_port == port:
                self.assertIn(path, served[1:], f"the stand-in admind does not answer {path}")

    def test_the_stand_in_ships_the_conffile_the_package_ships(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        package = rig.build_stand_in_package(directory, "1.0.0", "one")
        _, control = rig.read_archive_member(package, "control.tar")
        with tarfile.open(fileobj=io.BytesIO(control), mode="r:*") as archive:
            conffiles = archive.extractfile("./conffiles").read().decode()
        self.assertEqual(conffiles.strip(), rig.CONFFILE_PATH)


class WhatThePackageCarriesHasOneSpelling(unittest.TestCase):
    """The guest is asked about paths and imports that belong to `internal/runtime/blueclaw`."""

    def blueclaw_source(self, file_name):
        return (rig.REPOSITORY_ROOT / "internal" / "runtime" / "blueclaw" / file_name).read_text()

    def declared(self, file_name, name):
        match = re.search(rf'^\s*(?:const\s+)?{name}\s+=\s*"([^"]+)"', self.blueclaw_source(file_name), re.MULTILINE)
        self.assertIsNotNone(match, f"internal/runtime/blueclaw no longer declares {name}")
        return match.group(1)

    def test_the_modules_the_rig_imports_are_the_ones_the_build_checks(self):
        source = self.blueclaw_source("host_python.go")
        declared = re.search(r"const documentModulesTheConversionImports = ((?:\"[^\"]*\"\s*\+?\s*)+)", source)
        self.assertIsNotNone(declared, "documentModulesTheConversionImports is no longer a string literal")
        joined = "".join(re.findall(r'"([^"]*)"', declared.group(1)))
        self.assertEqual(rig.DOCUMENT_MODULES_THE_CONVERSION_IMPORTS, joined)

    def test_the_paths_the_rig_reads_are_the_ones_the_package_installs(self):
        driver = load_driver()
        self.assertEqual(rig.HOST_PYTHON_VERSION, self.declared("host_python.go", "HostPythonVersion"))
        self.assertEqual(rig.GUEST_DOWNLOAD_CACHE_PATH, self.declared("company_host_package.go", "CompanyHostDownloadCachePath"))
        library = self.declared("company_host_package.go", "CompanyPackageLibraryRoot")
        layout = self.blueclaw_source("company_host_layout.go")
        for path in rig.DOCUMENT_ENVIRONMENT_PATHS:
            self.assertTrue(path.startswith(library + "/"), path)
            self.assertIn(f'layout.LibraryRoot + "{path[len(library):]}"', layout)
        self.assertIn('return layout.PythonRoot() + "/bin"', layout)
        self.assertIn('return layout.PythonCommandsPath() + "/python3"', layout)
        self.assertEqual(rig.HOST_PYTHON_PATH, rig.DOCUMENT_ENVIRONMENT_PATHS[0] + "/bin/python3")
        self.assertEqual(driver.CARRIED_FONT_PATH, self.declared("company_host_package.go", "CompanyPackageDocumentFontPath"))

    def test_the_backup_the_rig_reads_is_the_one_the_package_schedules(self):
        self.assertEqual(rig.BACKUP_SERVICE_NAME, self.declared("company_host_package.go", "CompanyHostBackupServiceName"))
        self.assertEqual(rig.SNAPSHOT_SERVICE_NAME, self.declared("company_host_package.go", "CompanyHostSnapshotServiceName"))
        self.assertEqual(rig.BACKUPS_DIRECTORY, self.declared("company_host_package.go", "CompanyHostBackupsPath"))
        self.assertEqual(rig.DATABASE_USER, self.declared("company_host_data_services.go", "CompanyHostDatabaseUser"))
        self.assertEqual(rig.expected_enablement(rig.BACKUP_UNIT_NAME), "static")
        self.assertEqual(rig.expected_enablement(rig.BACKUP_TIMER_NAME), "enabled")

    def test_the_take_over_the_rig_reads_is_the_unit_the_box_starts_when_asked(self):
        self.assertEqual(rig.TAKE_OVER_SERVICE_NAME, self.declared("company_host_box_services.go", "CompanyHostTakeOverServiceName"))
        self.assertEqual(rig.expected_enablement(rig.TAKE_OVER_UNIT_NAME), "static")

    def test_every_unit_the_package_starts_only_when_asked_is_one_the_rig_expects_to_wait(self):
        services = [
            (file_name, body)
            for file_name in ("company_host_box_services.go", "company_host_package.go")
            for body in re.findall(r"CompanyHostService\{\n(.*?)\n\t\}", self.blueclaw_source(file_name), re.DOTALL)
        ]
        asked_for = {
            self.declared(file_name, re.search(r"Name:\s+(\w+),", body).group(1)) + ".service"
            for file_name, body in services
            if re.search(r"StartsOnlyWhenAsked:\s+true", body)
        }
        self.assertIn(rig.TAKE_OVER_UNIT_NAME, asked_for)
        self.assertLessEqual(asked_for, set(rig.STATIC_UNIT_NAMES))
        self.assertEqual(rig.LIVE_DATABASE_SERVICE_NAME, self.declared("company_host_box_services.go", "CompanyHostLiveDatabaseServiceName"))

    def test_every_distribution_the_rig_boots_is_one_the_package_is_promised_to_install_on(self):
        self.assertEqual(sorted(rig.DISTRIBUTIONS), ["debian-13", "ubuntu-22.04", "ubuntu-24.04"])

    def test_the_unit_the_rig_expects_to_be_running_is_the_box(self):
        driver = load_driver()
        self.assertEqual(
            driver.BOX_UNIT_NAME, self.declared("company_host_package.go", "BoxServiceName") + ".service"
        )


import shlex  # noqa: E402

import native_install_agent_update as agent_update  # noqa: E402


class AgentUpdateRigTests(unittest.TestCase):
    def test_the_longest_outage_is_measured_from_the_first_silent_reading_to_the_next_answer(self):
        log = "100.0 up\n101.0 down\n102.0 down\n104.5 up\n105.0 down\n106.0 up\n"
        self.assertEqual(agent_update.downtime_from(log), (3.5, True, 6))

    def test_an_outage_still_open_is_not_reported_as_back(self):
        self.assertEqual(agent_update.downtime_from("1.0 up\n2.0 down\n")[1], False)

    def test_the_promised_downtime_is_the_one_admind_states(self):
        source = (repository_root / "internal" / "admind" / "host_update.go").read_text()
        self.assertIn(f"expectedHostUpdateDowntimeSeconds = {agent_update.promised_downtime_seconds()}", " ".join(source.split()))

    def test_the_paths_the_rig_reads_are_the_ones_the_host_writes(self):
        hostupdate = repository_root / "internal" / "hostupdate"
        self.assertIn('"host-update.json"', (hostupdate / "note.go").read_text())
        self.assertIn('"release-channel"', (hostupdate / "machine.go").read_text())
        self.assertEqual(agent_update.UPDATE_UNIT_NAME, "internkim-host-update.service")

    def test_a_curl_answer_splits_into_its_status_and_document(self):
        self.assertEqual(agent_update.answer_of('{"errorCode":"update_in_progress"}\nstatus=409\n'), ("409", {"errorCode": "update_in_progress"}))
        self.assertEqual(agent_update.answer_of("not json\nstatus=502"), ("502", {}))

    def test_the_admind_call_carries_the_requester_and_the_body_whole(self):
        arguments = shlex.split(agent_update.ask_admind_command("/host/api/update", "member1@example.com", {"input": {}, "note": "it's"}))
        self.assertIn("X-INTERNKIM-REQUESTER-EMAIL: member1@example.com", arguments)
        self.assertEqual(json.loads(arguments[arguments.index("--data") + 1]), {"input": {}, "note": "it's"})
        self.assertEqual(arguments[-1], "http://internkim/host/api/update")

    def test_the_stable_listing_answers_the_release_list(self):
        with tempfile.TemporaryDirectory() as directory:
            agent_update.write_stable_listing(directory, ["v2", "v1"], "2026-10-02T00:00:00Z")
            releases = Path(directory) / "api" / "releases"
            self.assertEqual([release["tag_name"] for release in json.loads((releases / "index.html").read_text())], ["v2", "v1"])

    def test_the_update_units_drop_in_is_named_for_the_unit_the_gateway_starts(self):
        unit = (repository_root / "internal" / "hostupdate" / "unit.go").read_text()
        self.assertIn(f'UnitName = "{agent_update.UPDATE_UNIT_NAME.removesuffix(".service")}"', unit)
        self.assertIn(f"/{agent_update.UPDATE_UNIT_NAME}.d/", agent_update.UPDATE_UNIT_DROP_IN_PATH)


from unittest import mock  # noqa: E402

rig_driver = load_driver()


class SilentMachine:
    def shell(self, script, **keywords):
        return subprocess.CompletedProcess(script, 0, stdout="", stderr="")


class RecordingRig:
    """Stands in for the rig's machine-driving methods and records which release each judgment lands on."""

    observe_the_upgraded_host_answers = rig_driver.Rig.observe_the_upgraded_host_answers

    def __init__(self, releases):
        self.machine = SilentMachine()
        self.installed = releases[0]
        self.steps = []
        self.plane = None
        self.judged = []

    def step(self, number, name):
        step = rig_driver.Step(number, name)
        self.steps.append(step)
        return step

    def start_the_plane(self):
        self.plane = "plane"

    def run_step_three(self, step, releases):
        self.installed = releases[-1]

    def run_step_ten(self, step, releases, plane):
        self.installed = releases[-1]

    def observe_the_member_round_trip(self, step, plane, is_watching_for_typing=False):
        if is_watching_for_typing:
            self.judged.append(("typing", self.installed))

    def observe_the_agent_sends_a_pdf(self, step, plane):
        self.judged.append(("pdf", self.installed))

    def observe_a_message_that_arrives_before_the_roster(self, step, plane):
        self.judged.append(("before the roster", self.installed))

    def observe_the_messenger_paths(self, step, plane):
        self.judged.append(("messenger", self.installed))

    def __getattr__(self, name):
        return lambda *arguments, **keywords: None


class WhatTheRigJudgesIsTheReleaseUnderTest(unittest.TestCase):
    JUDGMENTS = ["typing", "pdf", "before the roster", "messenger"]

    def judged_in(self, releases, is_an_agent_update=False):
        options = type(
            "Options",
            (),
            {
                "stand_in": False,
                "without_company": False,
                "agent_update": is_an_agent_update,
                "restore_family": "fedora",
            },
        )()
        recording = RecordingRig(releases)
        with mock.patch.object(rig_driver, "rig_model_key", lambda: "a real key"), \
                mock.patch.object(rig_driver, "observe_a_real_conversion", lambda machine, step: None):
            rig_driver.run_every_step(recording, options, releases, baseline=None)
        return recording.judged

    def test_a_single_release_is_judged_on_what_it_does(self):
        self.assertEqual(self.judged_in(["release"]), [(name, "release") for name in self.JUDGMENTS])

    def test_an_upgrade_judges_the_release_it_moves_to_and_not_the_one_it_moves_from(self):
        self.assertEqual(self.judged_in(["older", "newer"]), [(name, "newer") for name in self.JUDGMENTS])

    def test_an_agent_update_judges_the_release_it_moves_to(self):
        self.assertEqual(self.judged_in(["older", "newer"], is_an_agent_update=True), [("pdf", "newer"), ("before the roster", "newer"), ("messenger", "newer")])


class ArchivedModeTests(unittest.TestCase):
    def archive_holding(self, directory, name, mode):
        inner_path = Path(directory) / "files.tar"
        with tarfile.open(inner_path, "w") as inner:
            member = tarfile.TarInfo(name)
            member.mode = mode
            inner.addfile(member, io.BytesIO(b""))
        archive_path = Path(directory) / "backup.tar"
        with tarfile.open(archive_path, "w") as archive:
            archive.add(inner_path, arcname="files.tar")
        return archive_path

    def test_the_mode_is_read_from_the_files_member_under_the_workspace_role(self):
        with tempfile.TemporaryDirectory() as directory:
            archive_path = self.archive_holding(directory, "workspace/private/people/a/rig-backup.md", 0o640)
            self.assertEqual(rig_driver.archived_mode(archive_path, "/workspace/private/people/a/rig-backup.md"), "640")

    def test_a_file_the_backup_did_not_carry_is_absent(self):
        with tempfile.TemporaryDirectory() as directory:
            archive_path = self.archive_holding(directory, "workspace/other.md", 0o600)
            self.assertEqual(rig_driver.archived_mode(archive_path, "/workspace/private/people/a/rig-backup.md"), "absent")


class ReleaseVersionOfTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = Path(tempfile.mkdtemp())
        cls.addClassCleanup(lambda: __import__("shutil").rmtree(directory, ignore_errors=True))
        binary = directory / "internkim"
        subprocess.run(["go", "build", "-o", str(binary), "./cmd/internkim"], cwd=repository_root, check=True)
        original = rig.INTERNKIM_PATH
        rig.INTERNKIM_PATH = binary
        cls.addClassCleanup(lambda: setattr(rig, "INTERNKIM_PATH", original))

    def test_a_package_version_is_read_without_its_epoch(self):
        for package_version, release_version in [
            ("1:0.0.1", "0.0.1"),
            ("1:0.0.2", "0.0.2"),
            ("1:0.0.1+194", "0.0.1+194"),
            ("2026.10.01.090507", "2026.10.01.090507"),
        ]:
            with self.subTest(package_version=package_version):
                self.assertEqual(rig.release_version_of(package_version), release_version)

    def test_a_version_that_is_not_one_stops_the_rig(self):
        with self.assertRaises(rig.RigFailure):
            rig.release_version_of("0.0.0+standin1")


import native_install_messenger as messenger  # noqa: E402


class MessengerRigTests(unittest.TestCase):
    def declared_in_package(self, name):
        source = (repository_root / "internal" / "runtime" / "blueclaw" / "company_host_package.go").read_text()
        match = re.search(rf'^\t{name}\s+=\s*"([^"]+)"', source, re.MULTILINE)
        self.assertIsNotNone(match, f"company_host_package.go no longer declares {name}")
        return match.group(1)

    def test_the_guest_is_asked_at_the_addresses_and_paths_the_package_declares(self):
        self.assertEqual(messenger.CHATD_ENDPOINT, self.declared_in_package("CompanyHostChatdEndpoint"))
        self.assertEqual(messenger.IDENTITY_SEED_PATH, self.declared_in_package("CompanyHostIdentitySeedPath"))
        self.assertEqual(messenger.AGENT_DATABASE_PATH, rig.COMPANY_CONDITION_PATH)
        self.assertEqual(messenger.ADMIND_SOCKET_PATH, agent_update.ADMIND_SOCKET_PATH)
        identity = (repository_root / "internal" / "buzzidentity" / "identity.go").read_text()
        self.assertIn(f'AgentSubject = "{messenger.AGENT_IDENTITY_NAME}"', identity)
        self.assertEqual(messenger.AGENT_UNIT_NAME, load_driver().AGENT_UNIT_NAME)

    def test_a_persons_key_is_their_lowercased_address_under_the_seed(self):
        expected = hashlib.sha256(b"seed|secret|member1@example.com").hexdigest()
        self.assertEqual(messenger.buzz_secret("seed", "  Member1@Example.com "), expected)

    def test_the_policy_path_is_the_one_the_agents_unit_passes(self):
        shown = "{ path=/usr/bin/blueclaw ; argv[]=/usr/bin/blueclaw -listen 127.0.0.1:8080 -policy /run/internkim/policy.json -x y ; ignore_errors=no }"
        self.assertEqual(messenger.policy_path_of(shown), "/run/internkim/policy.json")
        self.assertEqual(messenger.policy_path_of("argv[]=/usr/bin/blueclaw"), "")

    def test_a_person_without_an_address_is_not_a_person_the_messenger_can_reach(self):
        policy = {"people": [{"personID": "a", "emails": ["a@example.com", "b@example.com"]}, {"personID": "c", "emails": []}, {"personID": "d"}]}
        self.assertEqual(messenger.people_of(policy), [{"personID": "a", "email": "a@example.com"}])

    def test_a_marker_is_found_wherever_a_message_keeps_its_text(self):
        document = {"messages": [{"id": "1", "content": {"body": "hello"}}, {"id": "2", "parts": ["x", "rig marker 42"]}]}
        self.assertTrue(messenger.holds_text(document, "marker 42"))
        self.assertFalse(messenger.holds_text(document, "marker 43"))

    def test_only_a_read_that_failed_is_a_failed_read(self):
        bodies = [
            json.dumps({"tool": "read", "failure": {"code": "not_found"}}),
            json.dumps({"tool": "read", "failure": {"code": "invalid_input"}}),
            json.dumps({"tool": "read", "output": {"content": "ok"}}),
            json.dumps({"tool": "write", "failure": {"code": "not_found"}}),
            "not json",
        ]
        self.assertEqual(len(messenger.reads_that_failed(bodies)), 2)

    def test_a_message_id_is_checked_before_it_reaches_a_query(self):
        self.assertTrue(messenger.is_a_hex_identifier("0123abcdef0123abcdef"))
        self.assertFalse(messenger.is_a_hex_identifier("1'; drop table task_run; --"))
        self.assertFalse(messenger.is_a_hex_identifier(""))

    def test_the_picture_is_a_png_and_the_word_is_not_in_what_the_agent_is_asked(self):
        picture = Path(load_driver().MESSENGER_PICTURE_SOURCE)
        self.assertTrue(picture.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertNotIn(messenger.WORD_THE_PICTURE_CARRIES.lower(), messenger.PICTURE_QUESTION.lower())

    def test_every_action_the_rig_asks_the_guest_for_exists(self):
        callers = ("test-native-install", "native_install_rig.py", "e2e_tasks.py")
        sources = "".join((repository_root / "tools" / name).read_text() for name in callers)
        asked = set(re.findall(r'(?:messenger|self)\.(?:ask|wait_for)\(\s*"(\w+)"', sources))
        self.assertTrue(asked)
        self.assertLessEqual(asked, set(messenger.ACTIONS))

    def test_the_picture_is_served_whole_for_chatd_to_fetch(self):
        server = messenger.serving_once(b"\x89PNG-bytes", "image/png")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/picture", timeout=5) as response:
                self.assertEqual(response.read(), b"\x89PNG-bytes")
                self.assertEqual(response.headers["Content-Type"], "image/png")
        finally:
            server.shutdown()


class PlaneStandIn(http.server.BaseHTTPRequestHandler):
    members = []
    seen = []

    def do_GET(self):
        self.seen.append(("GET", self.path))
        body = json.dumps([{"id": member} for member in self.members]).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_DELETE(self):
        self.seen.append(("DELETE", self.path))
        self.send_response(204)
        self.end_headers()

    def log_message(self, *arguments):
        pass


class MessengerCredentialsLeftOnThePlaneTests(unittest.TestCase):
    def forget_on_a_plane_holding(self, members):
        PlaneStandIn.members = members
        PlaneStandIn.seen = []
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), PlaneStandIn)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        plane = object.__new__(rig.CompanyPlane)
        plane.settings = {"API_URL": f"http://127.0.0.1:{server.server_port}", "SECRET_KEY": "service"}
        try:
            plane.forget_the_messenger_credentials("company-1")
        finally:
            server.shutdown()
        return PlaneStandIn.seen

    def test_every_member_of_the_rig_company_loses_the_key_an_earlier_guest_recorded(self):
        seen = self.forget_on_a_plane_holding(["member-a", "member-b"])

        kind = rig.messenger_credential_kind()
        self.assertEqual(seen[0], ("GET", "/rest/v1/member?select=id&company_id=eq.company-1"))
        self.assertEqual(seen[1], ("DELETE", f"/rest/v1/credential?kind=eq.{kind}&member_id=in.(member-a,member-b)"))

    def test_a_company_with_no_members_deletes_nothing(self):
        seen = self.forget_on_a_plane_holding([])

        self.assertEqual([method for method, _ in seen], ["GET"])


class BoxesLeftOnThePlaneTests(unittest.TestCase):
    def test_every_box_and_key_seal_of_the_rig_company_is_taken_back(self):
        PlaneStandIn.members = []
        PlaneStandIn.seen = []
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), PlaneStandIn)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        plane = object.__new__(rig.CompanyPlane)
        plane.settings = {"API_URL": f"http://127.0.0.1:{server.server_port}", "SECRET_KEY": "service"}
        try:
            plane.forget_the_company_boxes("company-1")
        finally:
            server.shutdown()

        self.assertEqual(
            PlaneStandIn.seen,
            [("DELETE", "/rest/v1/box?company_id=eq.company-1"), ("DELETE", "/rest/v1/company_key_seal?company_id=eq.company-1")],
        )


class UnprivilegedPostTests(unittest.TestCase):
    refused = (
        "identity=bc_person_sample token-staged=yes reads-token=no chatd-post=401 blueclaw-approve=401 "
        "admind-approve=401 admind-signing-secret=401 relay-inbound=401 service-post=200"
    )

    def test_every_door_refusing_a_staged_token_it_cannot_read_passes(self):
        self.assertTrue(load_driver().an_unprivileged_post_was_refused(self.refused))

    def test_a_host_with_no_staged_token_proves_nothing(self):
        reading = self.refused.replace("token-staged=yes", "token-staged=no")
        self.assertFalse(load_driver().an_unprivileged_post_was_refused(reading))


class ShippedFileVerificationTests(unittest.TestCase):
    def test_an_edited_configuration_file_is_the_administrators(self):
        verification = "??5?????? c /etc/internkim/company-host.env\n"
        self.assertEqual(load_driver().shipped_files_dpkg_found_changed(verification), [])

    def test_a_changed_or_missing_shipped_file_is_reported(self):
        verification = (
            "??5?????? c /etc/internkim/company-host.env\n"
            "??5??????   /opt/internkim/skills/office/SKILL.md\n"
            "missing     /opt/internkim/skills/office/scripts/office\n"
        )
        self.assertEqual(
            load_driver().shipped_files_dpkg_found_changed(verification),
            ["??5??????   /opt/internkim/skills/office/SKILL.md", "missing     /opt/internkim/skills/office/scripts/office"],
        )


class StandInStorage(http.server.ThreadingHTTPServer):
    def __init__(self, stored):
        super().__init__(("127.0.0.1", 0), StandInStorageHandler)
        self.stored = set(stored)
        self.removal_batches = []


class StandInStorageHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *arguments):
        return

    def read_body(self):
        return json.loads(self.rfile.read(int(self.headers["Content-Length"])))

    def answer(self, document):
        payload = json.dumps(document).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        asked = self.read_body()
        prefix = asked["prefix"]
        children = {}
        for path in sorted(self.server.stored):
            if not path.startswith(prefix):
                continue
            name, separator, _ = path[len(prefix):].partition("/")
            children[name] = None if separator else path
        listed = [
            {"name": name, "id": None, "created_at": None} if path is None else {"name": name, "id": path, "created_at": "2026-11-24T08:05:01.393Z"}
            for name, path in sorted(children.items())
        ]
        self.answer(listed[asked["offset"]:asked["offset"] + asked["limit"]])

    def do_DELETE(self):
        prefixes = self.read_body()["prefixes"]
        self.server.removal_batches.append(prefixes)
        self.server.stored -= set(prefixes)
        self.answer([{"name": path} for path in prefixes])


class CompanyBackupRemovalTests(unittest.TestCase):
    company_id = "00000000-0000-4000-8000-000000000001"
    other_company_id = "00000000-0000-4000-8000-000000000002"

    def plane_over(self, stored):
        storage = StandInStorage(stored)
        threading.Thread(target=storage.serve_forever, daemon=True).start()
        self.addCleanup(storage.shutdown)
        plane = rig.CompanyPlane.__new__(rig.CompanyPlane)
        plane.settings = {"API_URL": f"http://127.0.0.1:{storage.server_port}", "SECRET_KEY": "stand-in-secret"}
        return plane, storage

    def test_every_object_the_company_kept_is_removed_and_another_companys_stays(self):
        kept = [
            f"{self.company_id}/snapshots/internkim-snapshot-20261117T100019Z.json",
            f"{self.company_id}/chunks/chunk-one",
            f"{self.company_id}/file-journal/00000000000000000001",
            f"{self.company_id}/wal/7709082510051636331/000000010000000000000003",
        ]
        another = f"{self.other_company_id}/snapshots/internkim-snapshot-20261117T100019Z.json"
        plane, storage = self.plane_over(kept + [another])

        plane.forget_the_company_backups(self.company_id)

        self.assertEqual(storage.stored, {another})

    def test_a_company_with_more_objects_than_one_listing_holds_is_removed_whole(self):
        kept = [f"{self.company_id}/chunks/chunk-{index:03d}" for index in range(7)]
        plane, storage = self.plane_over(kept)

        with unittest.mock.patch.object(rig, "BACKUP_LISTING_PAGE", 2), unittest.mock.patch.object(rig, "BACKUP_REMOVAL_BATCH", 3):
            plane.forget_the_company_backups(self.company_id)

        self.assertEqual(storage.stored, set())
        self.assertEqual([len(batch) for batch in storage.removal_batches], [3, 3, 1])

    def test_a_company_that_kept_nothing_asks_for_no_removal(self):
        plane, storage = self.plane_over([])

        plane.forget_the_company_backups(self.company_id)

        self.assertEqual(storage.removal_batches, [])

    def test_the_bucket_is_the_one_the_boxes_keep_their_backups_in(self):
        source = (repository_root / "internal" / "offsite" / "store.go").read_text()
        self.assertIn(f'const Bucket = "{rig.BACKUP_BUCKET}"', source)


class CompanyFilesTests(unittest.TestCase):
    row = "entry\tworkspace\tprivate/people/p1/note.txt\tf\t6\t600\tbc_person_a\tbc_person_a\t100003\t100003\t\n"
    digest = "digest\tworkspace\t/workspace\tabc123  /workspace/private/people/p1/note.txt\n"

    def manifest(self, reading):
        import native_install_files
        return native_install_files.manifest_of(reading)

    def test_a_manifest_carries_the_digest_of_a_file_under_its_relative_path(self):
        entry = self.manifest(self.row + self.digest)[("workspace", "private/people/p1/note.txt")]
        self.assertEqual((entry["owner"], entry["mode"], entry["digest"], entry["uid"]), ("bc_person_a", "600", "abc123", "100003"))

    def test_the_same_files_under_new_numbers_do_not_differ(self):
        import native_install_files
        before = self.manifest(self.row + self.digest)
        after = self.manifest(self.row.replace("100003", "100014") + self.digest)
        comparison = native_install_files.compare(before, before, after)
        renumbered, is_consistent = native_install_files.renumbered_names(before, after)
        self.assertEqual(comparison.differences, [])
        self.assertTrue(is_consistent)
        self.assertEqual(renumbered, ["group bc_person_a: 100003 -> 100014", "user bc_person_a: 100003 -> 100014"])

    def test_another_owner_name_differs(self):
        import native_install_files
        before = self.manifest(self.row + self.digest)
        after = self.manifest(self.row.replace("\tbc_person_a\tbc_person_a", "\troot\troot") + self.digest)
        self.assertEqual(len(native_install_files.compare(before, before, after).differences), 1)

    def test_a_missing_or_extra_or_changed_file_differs(self):
        import native_install_files
        before = self.manifest(self.row + self.digest)
        changed = self.manifest(self.row + self.digest.replace("abc123", "def456"))
        self.assertEqual(native_install_files.compare(before, before, {}).differences[0].split()[0], "missing")
        self.assertEqual(native_install_files.compare({}, {}, before).differences[0].split()[0], "extra")
        self.assertEqual(native_install_files.compare(before, before, changed).differences[0].split()[0], "differs")

    def test_a_file_changed_after_the_backup_may_arrive_as_either(self):
        import native_install_files
        at_backup = self.manifest(self.row + self.digest)
        before_dark = self.manifest(self.row + self.digest.replace("abc123", "def456"))
        comparison = native_install_files.compare(at_backup, before_dark, at_backup)
        self.assertEqual((comparison.differences, comparison.changed_after_the_backup), ([], 1))
        self.assertEqual(native_install_files.compare(at_backup, before_dark, before_dark).differences, [])

    def test_only_a_named_subtree_is_exempt(self):
        import native_install_files
        identity = self.manifest("entry\tstate\tbox/identity.json\tf\t6\t600\troot\troot\t0\t0\t\n")
        lookalike = self.manifest("entry\tstate\tboxes/identity.json\tf\t6\t600\troot\troot\t0\t0\t\n")
        self.assertEqual(native_install_files.compare(identity, identity, {}).differences, [])
        self.assertEqual(len(native_install_files.compare(lookalike, lookalike, {}).differences), 1)

    def test_the_skill_index_is_compared_by_mode_and_owner_and_not_by_content(self):
        import native_install_files
        row = "entry\tworkspace\t.blueclaw/skill-index.json\tf\t253745\t644\tblueclaw\tblueclaw\t996\t996\t\n"
        digest = "digest\tworkspace\t/workspace\tabc123  /workspace/.blueclaw/skill-index.json\n"
        served = self.manifest(row + digest)
        rewritten = self.manifest(row.replace("253745", "31027") + digest.replace("abc123", "def456"))
        self.assertEqual(native_install_files.compare(served, served, rewritten).differences, [])
        for changed in (row.replace("\t644\t", "\t600\t"), row.replace("\tblueclaw\tblueclaw\t", "\troot\troot\t")):
            self.assertEqual(len(native_install_files.compare(served, served, self.manifest(changed + digest)).differences), 1)

    def test_the_walls_hold_only_when_every_attempt_answers_as_expected(self):
        import native_install_files
        holding = "\n".join(f"{name}={wanted}" for name, wanted in native_install_files.EXPECTED_ACCESS.items())
        self.assertTrue(native_install_files.walls_hold(holding))
        self.assertFalse(native_install_files.walls_hold(holding.replace("another-persons-private-file=refused", "another-persons-private-file=allowed")))

    def test_the_backup_roots_are_the_ones_a_backup_carries(self):
        import native_install_files
        backup = (repository_root / "internal" / "companyhost" / "backup.go").read_text()
        layout = "".join(
            (repository_root / "internal" / "runtime" / "blueclaw" / name).read_text()
            for name in ("company_host_package.go", "blueclaw_contract.go", "relay_service.go", "company_host_layout.go")
        )
        for role, path in native_install_files.BACKUP_ROOTS:
            self.assertIn(f'= "{role}"', backup)
            self.assertTrue(f'"{path}"' in backup + layout or f'"{path.removeprefix("/var/lib/")}"' in layout, path)


class ReleasedPackagesTests(unittest.TestCase):
    def options(self):
        return types.SimpleNamespace(
            release_tag=None, older_release_tag=None, package_directory="given", older_package_directory=None
        )

    def scripted(self):
        calls = []

        def run(arguments):
            calls.append(arguments)
            directory = Path(arguments[arguments.index("--dir") + 1])
            directory.mkdir(parents=True, exist_ok=True)
            assets = [arguments[index + 1] for index, argument in enumerate(arguments) if argument == "--pattern"][:-1]
            for asset in assets:
                (directory / asset).write_bytes(b"package")
            (directory / "SHA256SUMS").write_text("".join(f"{hashlib.sha256(b'package').hexdigest()}  {asset}\n" for asset in assets))
            return ""

        run.calls = calls
        return run

    def test_a_package_directory_stays_when_no_release_tag_is_given(self):
        options = self.options()
        run = self.scripted()
        load_driver().use_released_packages(options, Path(tempfile.gettempdir()), run)
        self.assertEqual((options.package_directory, options.older_package_directory, run.calls), ("given", None, []))

    def test_release_tags_replace_both_package_directories_with_verified_downloads(self):
        options = self.options()
        options.release_tag = "v0.0.2"
        options.older_release_tag = "v0.0.1"
        run = self.scripted()
        with tempfile.TemporaryDirectory() as parent:
            load_driver().use_released_packages(options, Path(parent), run)
            self.assertEqual(options.package_directory, str(Path(parent) / "internkim-v0.0.2"))
            self.assertEqual(options.older_package_directory, str(Path(parent) / "internkim-v0.0.1"))
            self.assertTrue((Path(options.package_directory) / rig.asset_name(".rpm")).is_file())
            self.assertFalse((Path(options.older_package_directory) / rig.asset_name(".rpm")).exists())

    def test_the_older_release_tag_alone_leaves_the_package_directory(self):
        options = self.options()
        options.older_release_tag = "v0.0.1"
        with tempfile.TemporaryDirectory() as parent:
            load_driver().use_released_packages(options, Path(parent), self.scripted())
        self.assertEqual(options.package_directory, "given")
