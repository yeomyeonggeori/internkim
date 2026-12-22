import contextlib
import importlib.machinery
import importlib.util
import io
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]

NEW_TAG = "v0.0.2"
PREVIOUS_TAG = "v0.0.1"
HOST_TAG = "v0.0.1+194"
HOST_ONLY_TAG = "v0.0.2+3"


NEXT_VERSIONS = {"patch": "0.0.2", "minor": "0.1.0", "major": "1.0.0"}


def rigs_run(tag, identifier, created="2026-12-10T10:00:00Z"):
    return {"databaseId": identifier, "headBranch": tag, "createdAt": created, "url": f"https://example.com/runs/{identifier}"}


def package_line(tag):
    return "1:" + tag.lstrip("v") + "\n"


HEALTHY_UNITS = (
    "internkim-admind.service active success\nblueclaw.service active success\n"
    "chatd.service active success\nbuzz-relay.service active success\ninternkim-box.service inactive success\n"
)


def load_script():
    loader = importlib.machinery.SourceFileLoader("ship_host_script", str(repository_root / "tools" / "ship-host"))
    specification = importlib.util.spec_from_loader("ship_host_script", loader)
    module = importlib.util.module_from_spec(specification)
    loader.exec_module(module)
    return module


ship_host = load_script()


class ScriptedCommands:
    def __init__(self, host_answers=None, failing=(), unanswered_once=(), web_build='{"version":"2000000"}'):
        self.calls = []
        self.unanswered_once = list(unanswered_once)
        self.rigs_conclusion = "success"
        self.web_build = web_build
        self.host_answers = {
            "dpkg --print-architecture": "arm64\n",
            "dpkg-query": [package_line(HOST_TAG), package_line(NEW_TAG)],
            "systemctl list-unit-files": HEALTHY_UNITS,
            "systemctl show -p NRestarts": "0\n",
            **(host_answers or {}),
        }
        self.failing = failing
        self.sent = []
        self.rigs_runs = []

    def send(self, local_path, remote_path):
        self.calls.append(["send", str(local_path), remote_path])
        self.sent.append((Path(local_path).read_bytes(), remote_path))

    def __call__(self, arguments, log_path=None):
        self.calls.append(arguments)
        for marker in self.failing:
            if marker in " ".join(arguments):
                raise ship_host.CommandFailure(f"{marker} failed")
        for marker in self.unanswered_once:
            if marker in " ".join(arguments):
                self.unanswered_once.remove(marker)
                raise ship_host.CommandFailure("error connecting to api.github.com")
        return self.answer(arguments)

    def answer(self, arguments):
        line = " ".join(arguments)
        if arguments[:3] == ["gh", "release", "view"]:
            return PREVIOUS_TAG + "\n"
        if arguments[1:3] == ["release", "version"]:
            return self.read_version(arguments)
        if arguments[:2] == ["git", "rev-parse"]:
            return "0123456789abcdef\n"
        if arguments[:2] == ["git", "log"]:
            return "1000\n"
        if arguments[0] == "curl":
            return self.web_build
        if "--channel testing" in line:
            return f"released {NEW_TAG} on testing: https://example.com\n"
        if arguments[:3] == ["gh", "run", "list"]:
            return json.dumps(self.rigs_runs)
        if arguments[:3] == ["gh", "workflow", "run"]:
            self.rigs_runs.append(rigs_run(NEW_TAG, 1))
            return ""
        if arguments[:3] == ["gh", "run", "view"] and "--json" in arguments:
            return json.dumps({"status": "completed", "conclusion": self.rigs_conclusion})
        if arguments[:3] == ["gh", "run", "view"]:
            return "\n".join(f"log line {number}" for number in range(300)) + "\n"
        if arguments[1:3] == ["release", "packages"]:
            return self.write_package(arguments)
        if "ssh" in arguments:
            return self.host_answer(arguments[-1])
        return ""

    def read_version(self, arguments):
        if "--of" in arguments:
            return arguments[-1].split(":")[-1].lstrip("v") + "\n"
        if "--bump" in arguments:
            return NEXT_VERSIONS[arguments[arguments.index("--bump") + 1]] + "\n"
        return HOST_ONLY_TAG.lstrip("v") + "\n"

    def write_package(self, arguments):
        directory = Path(arguments[arguments.index("--out") + 1])
        directory.mkdir(parents=True, exist_ok=True)
        architecture = arguments[arguments.index("--architecture") + 1]
        (directory / f"internkim-{architecture}.deb").write_bytes(b"built here")
        return ""

    def host_answer(self, script):
        for marker, answer in self.host_answers.items():
            if marker in script:
                return "SSH: operator@host\n" + self.next_answer(answer)
        return "SSH: operator@host\n"

    def next_answer(self, answer):
        if isinstance(answer, str):
            return answer
        return answer.pop(0) if len(answer) > 1 else answer[0]

    def matching(self, text):
        return [index for index, call in enumerate(self.calls) if text in " ".join(call)]


def host_only_commands(host_answers=None, failing=()):
    answers = {"dpkg-query": [package_line(HOST_TAG), package_line(HOST_ONLY_TAG)], **(host_answers or {})}
    return ScriptedCommands(answers, failing)


def shipment_with(commands, options=None, directory="."):
    options = options or FULL_RELEASE
    return ship_host.Shipment(options=options, run=commands, sleep=lambda seconds: None, directory=Path(directory), send=commands.send)


HOST_ONLY = ship_host.Options(skip_host=False, is_plan=False, is_host_only=True)
FULL_RELEASE = ship_host.Options(skip_host=False, is_plan=False)


def ship_quietly(shipment):
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        ship_host.ship(shipment)
    return output.getvalue()


class ArgumentTest(unittest.TestCase):
    def refused(self, arguments):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            ship_host.parse_arguments(arguments)

    def test_a_deploy_that_names_neither_our_host_nor_a_release_is_refused(self):
        self.refused([])
        self.refused(["--skip-host"])
        self.refused(["--plan"])
        self.refused(["--minor"])

    def test_a_release_raises_patch_unless_told_otherwise(self):
        self.assertEqual(ship_host.parse_arguments(["--release"]), FULL_RELEASE)
        self.assertEqual(ship_host.parse_arguments(["--release", "--minor"]).bump, "minor")
        self.assertEqual(ship_host.parse_arguments(["--release", "--major"]).bump, "major")

    def test_skip_host_and_plan(self):
        options = ship_host.parse_arguments(["--release", "--skip-host", "--plan"])
        self.assertEqual(options, ship_host.Options(skip_host=True, is_plan=True))

    def test_host_only(self):
        self.assertEqual(ship_host.parse_arguments(["--host-only"]), HOST_ONLY)

    def test_a_number_is_never_typed(self):
        self.refused(["--host-only", "--version", "0.0.2"])
        self.refused(["--release", "--version", "0.0.2"])

    def test_host_only_never_changes_the_number(self):
        self.refused(["--host-only", "--minor"])
        self.refused(["--host-only", "--major"])

    def test_one_bump_and_one_mode(self):
        self.refused(["--release", "--minor", "--major"])
        self.refused(["--host-only", "--release"])

    def test_host_only_and_skip_host_are_one_or_the_other(self):
        self.refused(["--host-only", "--skip-host"])

    def test_nothing_else_is_accepted(self):
        self.refused(["--channel", "stable"])


class TagTest(unittest.TestCase):
    def test_tag_is_read_from_what_release_host_prints(self):
        output = f"building\nreleased {NEW_TAG} on testing: https://github.com/example/releases/tag/{NEW_TAG}\n"
        self.assertEqual(ship_host.tag_from_release_output(output, NEW_TAG), NEW_TAG)

    def test_output_without_a_tag_stops_the_run(self):
        with self.assertRaises(ship_host.ShipFailure):
            ship_host.tag_from_release_output(f"promoted {NEW_TAG} from testing to stable\n", NEW_TAG)

    def test_a_release_of_another_tag_stops_the_run(self):
        with self.assertRaises(ship_host.ShipFailure):
            ship_host.tag_from_release_output(f"released {PREVIOUS_TAG} on testing: https://example.com\n", NEW_TAG)

    def test_the_bump_the_person_chose_is_asked_of_release_host(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        cut = commands.calls[commands.matching("--channel testing")[0]]
        self.assertEqual(cut[cut.index("--bump") + 1], "patch")

    def test_the_next_tag_is_read_after_the_tags_are_fetched_and_internkim_is_built(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        self.assertLess(commands.matching("fetch --quiet --tags")[0], commands.matching("release version --bump")[0])
        self.assertLess(commands.matching("make build")[0], commands.matching("release version --bump")[0])


class PlanTest(unittest.TestCase):
    def test_plan_names_the_tags_and_changes_nothing(self):
        commands = ScriptedCommands()
        options = ship_host.Options(skip_host=False, is_plan=True)
        output = ship_quietly(shipment_with(commands, options))
        self.assertIn(NEW_TAG, output)
        self.assertIn(PREVIOUS_TAG, output)
        self.assertEqual(len([line for line in output.splitlines() if line[:1].isdigit()]), 6)
        self.assertEqual(
            [call[1:3] for call in commands.calls], [["release", "view"], ["fetch", "--quiet"], ["release", "version"]]
        )

    def test_a_minor_plan_names_the_minor_tag(self):
        options = ship_host.Options(skip_host=False, is_plan=True, bump="minor")
        self.assertIn("tag       v0.1.0", ship_quietly(shipment_with(ScriptedCommands(), options)))

    def test_a_host_only_plan_names_the_latest_release_and_the_commits_since_it(self):
        options = ship_host.Options(skip_host=False, is_plan=True, is_host_only=True)
        commands = host_only_commands()
        self.assertIn(f"tag       {HOST_ONLY_TAG}", ship_quietly(shipment_with(commands, options)))
        self.assertFalse(commands.matching("--bump"))

    def test_skip_host_plans_neither_our_host_nor_stable(self):
        options = ship_host.Options(skip_host=True, is_plan=True)
        output = ship_quietly(shipment_with(ScriptedCommands(), options))
        self.assertNotIn("our own host", output)
        self.assertNotIn("stable", output.split("\n", 2)[2])
        self.assertEqual(len([line for line in output.splitlines() if line[:1].isdigit()]), 3)

    def test_the_plan_runs_the_release_on_our_host_before_promoting_it(self):
        options = ship_host.Options(skip_host=False, is_plan=True)
        output = ship_quietly(shipment_with(ScriptedCommands(), options))
        steps = [line for line in output.splitlines() if line[:1].isdigit()]
        self.assertIn(f"upgrade our own host to {NEW_TAG} while it is on testing", steps[-2])
        self.assertEqual(steps[-1], f"6. promote {NEW_TAG} to stable")


class OrderTest(unittest.TestCase):
    def test_previous_stable_is_read_before_anything_is_promoted(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        self.assertLess(commands.matching("gh release view")[0], commands.matching("--channel stable")[0])

    def test_steps_run_in_order(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        positions = [
            commands.matching("make build")[0],
            commands.matching("release-tree")[0],
            commands.matching("--channel testing")[0],
            commands.matching("gh workflow run")[0],
            commands.matching("gh run watch")[0],
            commands.matching("install.sh")[0],
            commands.matching("NRestarts")[-1],
            commands.matching("--channel stable")[0],
        ]
        self.assertEqual(positions, sorted(positions))

    def test_skip_host_leaves_the_release_on_testing(self):
        commands = ScriptedCommands()
        options = ship_host.Options(skip_host=True, is_plan=False)
        with tempfile.TemporaryDirectory() as directory:
            output = ship_quietly(shipment_with(commands, options, directory))
        self.assertTrue(commands.matching("gh run watch"))
        self.assertFalse(commands.matching("--channel stable"))
        self.assertFalse(commands.matching("@host"))
        self.assertIn(f"released {NEW_TAG} on testing; stable stays {PREVIOUS_TAG}", output)

    def test_a_tree_that_is_not_origin_main_cuts_nothing(self):
        commands = ScriptedCommands()
        original = commands.answer
        commands.answer = lambda arguments: "other\n" if arguments[:3] == ["git", "rev-parse", "origin/main"] else original(arguments)
        with self.assertRaises(ship_host.ShipFailure):
            ship_quietly(shipment_with(commands))
        self.assertFalse(commands.matching("--channel testing"))

    def ship_with_rigs(self, commands):
        with tempfile.TemporaryDirectory() as directory:
            return ship_quietly(shipment_with(commands, directory=directory))

    def test_a_tag_with_no_run_dispatches_one_with_the_stable_tag_the_host_runs(self):
        commands = ScriptedCommands()
        self.ship_with_rigs(commands)
        dispatch = commands.calls[commands.matching("gh workflow run")[0]]
        self.assertEqual(dispatch, ["gh", "workflow", "run", "rigs.yml", "--ref", NEW_TAG, "-f", f"tag={NEW_TAG}", "-f", f"previous={PREVIOUS_TAG}"])
        self.assertEqual(commands.calls[commands.matching("gh run watch")[0]], ["gh", "run", "watch", "1"])

    def test_a_green_run_for_the_tag_is_reused_and_nothing_is_dispatched(self):
        commands = ScriptedCommands()
        commands.rigs_runs = [rigs_run(NEW_TAG, 7)]
        self.ship_with_rigs(commands)
        self.assertFalse(commands.matching("gh workflow run"))
        self.assertEqual(commands.calls[commands.matching("gh run watch")[0]][3], "7")
        self.assertTrue(commands.matching("--channel stable"))

    def test_an_existing_run_is_found_rather_than_dispatched_again_and_the_newest_is_watched(self):
        commands = ScriptedCommands()
        commands.rigs_runs = [rigs_run(NEW_TAG, 3, "2026-12-10T09:00:00Z"), rigs_run(NEW_TAG, 4, "2026-12-10T11:00:00Z"), rigs_run("v0.0.1", 5, "2026-12-10T12:00:00Z")]
        self.ship_with_rigs(commands)
        self.assertFalse(commands.matching("gh workflow run"))
        self.assertEqual(commands.calls[commands.matching("gh run watch")[0]][3], "4")

    def test_a_red_run_promotes_nothing_runs_nothing_again_and_shows_its_log(self):
        commands = ScriptedCommands()
        commands.rigs_conclusion = "failure"
        commands.rigs_runs = [rigs_run(NEW_TAG, 7)]
        with self.assertRaises(ship_host.ShipFailure) as raised:
            self.ship_with_rigs(commands)
        message = str(raised.exception)
        self.assertIn("https://example.com/runs/7", message)
        self.assertIn("log line 299", message)
        self.assertNotIn("log line 0\n", message)
        self.assertEqual(len(commands.matching("gh run watch")), 1)
        self.assertFalse(commands.matching("gh workflow run"))
        self.assertFalse(commands.matching("gh run rerun"))
        self.assertFalse(commands.matching("--channel stable"))
        self.assertFalse(commands.matching("release edit"))
        self.assertFalse(commands.matching("@host"))

    def test_a_watch_github_stops_answering_is_watched_again_and_the_green_run_promotes(self):
        commands = ScriptedCommands(unanswered_once=("gh run watch",))
        commands.rigs_runs = [rigs_run(NEW_TAG, 7)]
        self.ship_with_rigs(commands)
        self.assertEqual(len(commands.matching("gh run watch")), 2)
        self.assertFalse(commands.matching("--log-failed"))
        self.assertTrue(commands.matching("--channel stable"))

    def test_a_run_whose_outcome_github_never_gives_is_not_called_red_and_promotes_nothing(self):
        commands = ScriptedCommands(failing=("gh run watch",))
        commands.rigs_runs = [rigs_run(NEW_TAG, 7)]
        with self.assertRaises(ship_host.ShipFailure) as raised:
            self.ship_with_rigs(commands)
        self.assertNotIn("did not pass", str(raised.exception))
        self.assertEqual(len(commands.matching("gh run watch")), ship_host.RIGS_WATCH_ATTEMPTS)
        self.assertFalse(commands.matching("--channel stable"))
        self.assertFalse(commands.matching("@host"))

    def test_a_dispatch_that_never_shows_a_run_stops_the_release(self):
        commands = ScriptedCommands()
        original = commands.answer
        commands.answer = lambda arguments: "" if arguments[:3] == ["gh", "workflow", "run"] else original(arguments)
        with self.assertRaises(ship_host.ShipFailure):
            self.ship_with_rigs(commands)
        self.assertFalse(commands.matching("--channel stable"))

    def test_no_rig_runs_on_this_machine(self):
        commands = ScriptedCommands()
        self.ship_with_rigs(commands)
        for forbidden in ("test-native-install", "with-local-plane", "monkeys", "gh release download"):
            self.assertFalse(commands.matching(forbidden), forbidden)


def wrong_version_then_back():
    return [package_line(HOST_TAG), "0.0.0\n", package_line(HOST_TAG)]


class RollbackTest(unittest.TestCase):
    def failing_host(self, host_answers=None, failing=()):
        commands = ScriptedCommands(host_answers, failing)
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ship_host.ShipFailure) as raised:
                ship_quietly(shipment_with(commands, directory=directory))
        return commands, raised.exception

    def test_a_restarting_agent_rolls_back_only_our_host_and_promotes_nothing(self):
        readings = iter(["0\n", "3\n"])
        commands = ScriptedCommands({"dpkg-query": [package_line(HOST_TAG), package_line(NEW_TAG), package_line(HOST_TAG)]})
        original = commands.host_answer
        commands.host_answer = lambda script: "SSH: x\n" + next(readings) if "NRestarts" in script else original(script)
        output = io.StringIO()
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure) as raised, contextlib.redirect_stdout(output):
            ship_host.ship(shipment_with(commands, directory=directory))
        rollback = [line for line in output.getvalue().splitlines() if "rollback:" in line]
        self.assertEqual(rollback, [f"  rollback: roll the host back to {HOST_TAG}"])
        after_install = commands.calls[commands.matching("install.sh")[0] + 1:]
        self.assertEqual(len([call for call in after_install if "--allow-downgrades" in call[-1]]), 1)
        self.assertFalse([call for call in after_install if call[0] == "gh" or call[1:3] == ["release", "host"]])
        self.assertIn("restarted 3 times", str(raised.exception))
        self.assertIn("rolled back", str(raised.exception))
        self.assertNotIn("rollback left undone", str(raised.exception))

    def test_a_package_unit_listening_off_loopback_rolls_the_host_back(self):
        commands, failure = self.failing_host({
            "dpkg-query": [package_line(HOST_TAG), package_line(NEW_TAG), package_line(NEW_TAG), package_line(HOST_TAG)],
            "ss -ltnpH": "buzz-relay.service on 0.0.0.0:9102\n",
        })
        self.assertIn("listening off loopback: buzz-relay.service on 0.0.0.0:9102", str(failure))
        self.assertIn("rolled back", str(failure))
        self.assertTrue(commands.matching("--allow-downgrades"))

    def test_the_host_goes_back_to_the_release_it_ran_and_not_to_the_previous_stable(self):
        commands, _ = self.failing_host({"dpkg --print-architecture": "amd64\n", "dpkg-query": wrong_version_then_back()})
        downgrade = commands.calls[commands.matching("--allow-downgrades")[0]][-1]
        self.assertIn(f"{HOST_TAG}/internkim-amd64.deb", downgrade)
        self.assertNotIn(f"download/{PREVIOUS_TAG}/", downgrade)
        self.assertFalse(commands.matching("--channel stable"))

    def test_a_host_that_does_not_come_back_on_the_release_it_ran_is_named(self):
        _, failure = self.failing_host({"dpkg-query": [package_line(HOST_TAG), "0.0.0\n"]})
        self.assertIn("rollback left undone", str(failure))
        self.assertIn("roll the host back to " + HOST_TAG, str(failure))

    def test_the_host_installs_the_tag_that_was_shipped(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        install = commands.calls[commands.matching("install.sh")[0]][-1]
        self.assertTrue(install.endswith("--version " + NEW_TAG))

    def test_the_version_read_ends_in_a_newline(self):
        commands = ScriptedCommands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, directory=directory))
        version_read = commands.calls[commands.matching("dpkg-query")[0]][-1]
        self.assertIn("${Version}\\n", version_read)

    def test_a_wrong_version_names_what_failed(self):
        _, failure = self.failing_host({"dpkg-query": [package_line(HOST_TAG), "2026.10.02.172114\n", package_line(HOST_TAG)]})
        self.assertIn("upgrade our own host", str(failure))
        self.assertIn("is v2026.10.02.172114", str(failure))

    def test_a_unit_that_is_not_active_fails_the_upgrade(self):
        _, failure = self.failing_host({"systemctl list-unit-files": HEALTHY_UNITS.replace("chatd.service active success", "chatd.service failed exit-code")})
        self.assertIn("chatd.service is failed", str(failure))

    def test_a_rollback_that_fails_is_named(self):
        commands = ScriptedCommands({"dpkg-query": wrong_version_then_back()}, failing=("--allow-downgrades",))
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure) as raised:
            ship_quietly(shipment_with(commands, directory=directory))
        self.assertIn("rollback left undone", str(raised.exception))
        self.assertIn("roll the host back", str(raised.exception))

    def test_a_host_that_cannot_be_read_is_not_rolled_back(self):
        commands = ScriptedCommands(failing=("--print-architecture",))
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.CommandFailure):
            ship_quietly(shipment_with(commands, directory=directory))
        self.assertFalse(commands.matching("release edit"))


class WebOrderTest(unittest.TestCase):
    def refused(self, commands, options):
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure) as raised:
            ship_quietly(shipment_with(commands, options, directory))
        return raised.exception

    def test_a_web_built_before_what_a_host_asks_it_changed_stops_the_host_install_before_anything_is_built(self):
        commands = ScriptedCommands(web_build='{"version":"999999"}')
        refusal = self.refused(commands, HOST_ONLY)
        self.assertEqual(refusal.step, "check the web")
        self.assertIn("deploy the web app first", refusal.detail)
        self.assertFalse(commands.matching("release packages"))
        self.assertFalse(commands.matching("apt-get install"))

    def test_a_release_checks_the_web_after_the_rigs_and_before_our_host(self):
        commands = ScriptedCommands(web_build='{"version":"999999"}')
        refusal = self.refused(commands, FULL_RELEASE)
        self.assertEqual(refusal.step, "check the web")
        self.assertTrue(commands.matching("gh run watch"))
        self.assertFalse(commands.matching("apt-get install"))
        self.assertFalse(commands.matching("--channel stable"))

    def test_a_web_that_does_not_say_when_it_was_built_is_not_assumed_current(self):
        for answer in ["<html>", '{"version":"0f3c1a9"}', "{}"]:
            refusal = self.refused(ScriptedCommands(web_build=answer), HOST_ONLY)
            self.assertEqual(refusal.step, "check the web")

    def test_the_question_is_what_a_host_asks_the_web(self):
        commands = host_only_commands()
        with tempfile.TemporaryDirectory() as directory:
            ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        asked = commands.calls[commands.matching("git log")[0]]
        self.assertEqual(asked[-4:], ["web/src/routes/api/agent", "web/src/routes/api/box", "web/src/lib/server/box*.ts", "supabase/migrations"])
        self.assertIn("--first-parent", asked)


class HostOnlyTest(unittest.TestCase):
    def ship_host_only(self, commands):
        with tempfile.TemporaryDirectory() as directory:
            return ship_quietly(shipment_with(commands, HOST_ONLY, directory))

    def test_the_plan_builds_copies_and_installs_and_releases_nothing(self):
        options = ship_host.Options(skip_host=False, is_plan=True, is_host_only=True)
        output = ship_quietly(shipment_with(host_only_commands(), options))
        steps = [line for line in output.splitlines() if line[:1].isdigit()]
        self.assertEqual(len(steps), 5)
        self.assertNotIn("release", " ".join(steps[1:]))

    def test_the_package_built_here_is_the_one_our_host_installs(self):
        commands = host_only_commands({"dpkg --print-architecture": "arm64\n"})
        output = self.ship_host_only(commands)
        build = commands.calls[commands.matching("release packages")[0]]
        self.assertEqual(build[build.index("--format") + 1], "deb")
        self.assertEqual(build[build.index("--architecture") + 1], "arm64")
        self.assertEqual(commands.sent[0][0], b"built here")
        kept = ship_host.kept_package_path(HOST_ONLY_TAG, "arm64")
        install = commands.calls[commands.matching("apt-get install")[0]][-1]
        self.assertIn(kept, install)
        self.assertIn(f"installed {HOST_ONLY_TAG} on our host", output)

    def test_steps_run_in_order_and_nothing_is_published(self):
        commands = host_only_commands()
        self.ship_host_only(commands)
        positions = [
            commands.matching("make build")[0],
            commands.matching("release-tree")[0],
            commands.matching("release packages")[0],
            commands.matching("send")[0],
            commands.matching("apt-get install")[0],
        ]
        self.assertEqual(positions, sorted(positions))
        for published in ("refs/tags/", "git push", "release host", "release create", "release edit", "release download", "--channel", "install.sh", "test-native-install"):
            self.assertFalse(commands.matching(published), published)

    def test_a_tree_that_is_not_origin_main_builds_nothing(self):
        commands = host_only_commands()
        original = commands.answer
        commands.answer = lambda arguments: "other\n" if arguments[:3] == ["git", "rev-parse", "origin/main"] else original(arguments)
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure):
            ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        self.assertFalse(commands.matching("make build"))
        self.assertFalse(commands.matching("release packages"))
        self.assertFalse(commands.sent)

    def test_a_failed_install_puts_the_host_back_and_touches_no_release(self):
        commands = host_only_commands({"dpkg-query": wrong_version_then_back()})
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure) as raised:
            ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        self.assertTrue(commands.matching("--allow-downgrades"))
        self.assertFalse(commands.matching("release edit"))
        self.assertFalse(commands.matching("--channel stable"))
        self.assertIn("rolled back", str(raised.exception))

    def test_a_host_goes_back_to_the_package_it_kept_before_asking_github(self):
        script = ship_host.host_downgrade_script(HOST_TAG, "arm64")
        kept = ship_host.kept_package_path(HOST_TAG, "arm64")
        self.assertLess(script.index(kept), script.index("curl"))
        self.assertIn(f"{HOST_TAG}/internkim-arm64.deb", script)

    def test_the_host_keeps_only_its_newest_packages(self):
        script = ship_host.keep_package_script("/tmp/staged.deb", ship_host.kept_package_path(HOST_ONLY_TAG, "arm64"))
        self.assertIn(f"tail -n +{ship_host.HOST_PACKAGES_KEPT + 1}", script)


class SshFlakeTest(unittest.TestCase):
    def flaky(self, marker, failures, message="✗ exit status 255"):
        commands = host_only_commands()
        original = commands.answer
        remaining = [failures]

        def answer(arguments):
            if marker in " ".join(arguments) and remaining[0] > 0:
                remaining[0] -= 1
                raise ship_host.CommandFailure(f"internkim @host ssh exited 1\n{message}")
            return original(arguments)

        commands.answer = answer
        return commands

    def test_a_host_command_that_could_not_connect_is_sent_again(self):
        commands = self.flaky("apt-get install", 2)
        with tempfile.TemporaryDirectory() as directory:
            output = ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        self.assertEqual(len(commands.matching("apt-get install")), 3)
        self.assertFalse(commands.matching("--allow-downgrades"))
        self.assertIn("trying again", output)

    def test_a_host_command_that_failed_on_the_host_is_not_sent_again(self):
        commands = self.flaky("apt-get install", 1, message="E: Unable to locate package")
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure):
            ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        self.assertEqual(len(commands.matching("apt-get install -y /")), 1)

    def test_connection_failures_stop_after_the_last_attempt(self):
        commands = self.flaky("apt-get install", ship_host.SSH_ATTEMPTS)
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ship_host.ShipFailure):
            ship_quietly(shipment_with(commands, HOST_ONLY, directory))
        self.assertEqual(len(commands.matching("apt-get install -y /")), ship_host.SSH_ATTEMPTS)

    def test_an_install_cut_off_midway_is_finished_by_the_next_one(self):
        script = ship_host.host_install_script(shipment_with(ScriptedCommands(), HOST_ONLY))
        self.assertLess(script.index("dpkg --configure -a"), script.index("apt-get install"))

    def test_a_release_that_never_came_up_does_not_keep_its_replacement_out(self):
        script = ship_host.host_install_script(shipment_with(ScriptedCommands(), HOST_ONLY))
        self.assertIn("dpkg --configure -a || true;", script)

    def test_keeping_the_package_twice_keeps_it_once(self):
        script = ship_host.keep_package_script("/tmp/staged.deb", "/var/cache/kept.deb")
        self.assertIn("if [ -f /tmp/staged.deb ]", script)
        self.assertIn("test -f /var/cache/kept.deb", script)

    def test_a_failure_whose_only_report_line_is_the_exit_shows_what_came_before(self):
        output = "SSH: operator@host\nkex_exchange_identification: Connection closed by remote host\n✗ exit status 255\n"
        self.assertIn("Connection closed", ship_host.failure_excerpt(output))


RIG_REPORT = """boot noise
✓ step 1 · the machine boots
    ✓ it is up
        observes: uptime
✗ step 4 · apt remove leaves what the plan says
    ✓ the package is gone
        observes: dpkg -s
        | fine
    ✗ the data directory stays
        observes: ls
        | missing
— step 11 · a person asks for a PDF
    blocked: not run: no model key
✗ native install rig
"""


class RigFailureTest(unittest.TestCase):
    def test_the_report_keeps_failed_and_blocked_steps_without_passed_observations(self):
        lines = ship_host.report_lines(RIG_REPORT)
        self.assertEqual(lines[0], "✗ step 4 · apt remove leaves what the plan says")
        self.assertIn("    ✗ the data directory stays", lines)
        self.assertIn("        | missing", lines)
        self.assertIn("— step 11 · a person asks for a PDF", lines)
        self.assertIn("    blocked: not run: no model key", lines)
        self.assertNotIn("    ✓ the package is gone", lines)
        self.assertNotIn("        | fine", lines)
        self.assertNotIn("boot noise", lines)

    def test_a_failing_rig_prints_its_failed_lines_and_the_log_path(self):
        with tempfile.TemporaryDirectory() as directory:
            log_path = Path(directory) / "install-rig.log"
            stubbed_rig = ["sh", "-c", f"printf '%s' '{RIG_REPORT}'; exit 1"]
            with self.assertRaises(ship_host.CommandFailure) as raised:
                ship_host.run_command(stubbed_rig, log_path=log_path)
            self.assertEqual(log_path.read_text(), RIG_REPORT)
        message = str(raised.exception)
        self.assertIn(str(log_path), message)
        self.assertIn("✗ step 4 · apt remove leaves what the plan says", message)
        self.assertIn("— step 11 · a person asks for a PDF", message)
        self.assertIn("        | missing", message)


class CommandFailureReportTest(unittest.TestCase):
    def test_a_multiline_argument_is_summarised_and_the_commands_own_error_follows(self):
        notes = "Install or upgrade the company host:\ncurl -fsSL https://intern.kim/install.sh | sh"
        script = "echo 'HTTP 408: request timeout' >&2; exit 1"
        with self.assertRaises(ship_host.CommandFailure) as raised:
            ship_host.run_command(["sh", "-c", script, "gh-release-create", "--notes", notes])
        message = str(raised.exception)
        self.assertEqual(len(message.splitlines()), 2)
        self.assertIn("--notes <2 lines starting 'Install or upgrade the company host:'>", message)
        self.assertNotIn("curl -fsSL", message)
        self.assertTrue(message.endswith("HTTP 408: request timeout"))


class ReportParsingTest(unittest.TestCase):
    def test_inactive_units_are_named(self):
        self.assertEqual(ship_host.inactive_units(HEALTHY_UNITS), [])
        self.assertEqual(ship_host.inactive_units("blueclaw.service activating success\n"), ["blueclaw.service is activating"])

    def test_a_unit_that_exited_cleanly_is_not_a_problem_and_one_that_failed_is(self):
        self.assertEqual(ship_host.inactive_units("internkim-box.service inactive success\n"), [])
        self.assertEqual(ship_host.inactive_units("internkim-box.service inactive exit-code\n"), ["internkim-box.service is inactive"])

    def test_an_empty_report_is_a_failure(self):
        self.assertEqual(ship_host.inactive_units(""), ["no unit was reported"])


if __name__ == "__main__":
    unittest.main()


class NextVersionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = Path(tempfile.mkdtemp())
        cls.addClassCleanup(lambda: shutil.rmtree(directory, ignore_errors=True))
        cls.binary = directory / "internkim"
        subprocess.run(["go", "build", "-o", str(cls.binary), "./cmd/internkim"], cwd=repository_root, check=True)

    def git(self, directory, *arguments):
        subprocess.run(
            ["git", "-C", str(directory), "-c", "user.name=Sample", "-c", "user.email=sample@example.com", "-c", "commit.gpgsign=false", *arguments],
            check=True, capture_output=True,
        )

    def repository(self, *tags):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (directory / "go.mod").write_text("module example.test/sample\n")
        self.git(directory, "init", "-q")
        self.git(directory, "add", "go.mod")
        self.git(directory, "commit", "-q", "-m", "first")
        for tag in tags:
            self.git(directory, "tag", tag)
            self.git(directory, "commit", "-q", "--allow-empty", "-m", "work")
        self.git(directory, "update-ref", "refs/remotes/origin/main", "HEAD")
        return directory

    def read(self, directory, *arguments):
        return subprocess.run([str(self.binary), "release", "version", *arguments], cwd=directory, capture_output=True, text=True)

    def test_the_next_deploy_raises_patch_from_the_highest_tag_on_origin_main(self):
        directory = self.repository("v2026.10.07.120000", "v0.0.1")
        completed = self.read(directory, "--bump", "patch")
        self.assertEqual((completed.returncode, completed.stdout), (0, "0.0.2\n"), completed.stderr)
        self.assertEqual(self.read(directory, "--bump", "minor").stdout, "0.1.0\n")
        self.assertEqual(self.read(directory, "--bump", "major").stdout, "1.0.0\n")

    def test_a_host_only_build_is_the_latest_release_and_the_commits_since_it(self):
        directory = self.repository("v0.0.1", "v0.0.2")
        for _ in range(2):
            self.git(directory, "commit", "-q", "--allow-empty", "-m", "work")
        self.git(directory, "update-ref", "refs/remotes/origin/main", "HEAD")
        completed = self.read(directory)
        self.assertEqual((completed.returncode, completed.stdout), (0, "0.0.2+3\n"), completed.stderr)

    def test_a_tag_off_origin_main_is_not_counted(self):
        directory = self.repository("v0.0.1")
        self.git(directory, "commit", "-q", "--allow-empty", "-m", "unpushed")
        self.git(directory, "tag", "v0.0.9")
        self.assertEqual(self.read(directory, "--bump", "patch").stdout, "0.0.2\n")

    def test_a_package_version_is_read_back_without_its_epoch(self):
        self.assertEqual(self.read(self.repository(), "--of", "1:0.0.1+194").stdout, "0.0.1+194\n")

    def test_before_the_first_tag_the_next_release_is_the_first_and_a_host_only_build_is_refused(self):
        directory = self.repository("v2026.10.07.120000")
        self.assertEqual(self.read(directory, "--bump", "patch").stdout, "0.0.1\n")
        completed = self.read(directory)
        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("no vMAJOR.MINOR.PATCH release", completed.stderr)
