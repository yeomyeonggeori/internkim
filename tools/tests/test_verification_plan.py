import argparse
import fcntl
import functools
import importlib.machinery
import importlib.util
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from contextlib import redirect_stdout
from unittest.mock import patch
import unittest


@functools.cache
def verification_module():
    script = Path(__file__).resolve().parents[1] / "verify"
    loader = importlib.machinery.SourceFileLoader("verification_plan", str(script))
    specification = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(specification)
    loader.exec_module(module)
    return module


def a_repository_with_a_branch(directory):
    def git(*arguments):
        subprocess.run(["git", *arguments], cwd=directory, check=True, capture_output=True)

    git("init", "-q", "-b", "main")
    git("config", "user.email", "verify@example.com")
    git("config", "user.name", "verify")
    (directory / "docs").mkdir()
    (directory / "docs" / "moved.mdx").write_text("moved")
    (directory / "docs" / "kept.mdx").write_text("kept")
    git("add", ".")
    git("commit", "-qm", "base")
    git("checkout", "-q", "-b", "branch")
    return git


RELATIVE_REFERENCE = re.compile(r"['\"`]((?:\.\./)+[^'\"`$]*)['\"`]")
WEB_SUITE_SOURCES = ["web/src", "web/tests/unit", "web/tests/api", "web/tests/conventions", "web/tests/support"]


def web_suite_references_outside_web(repository_root):
    submodules = submodule_paths(repository_root)
    references = set()
    for source_directory in WEB_SUITE_SOURCES:
        for source in (repository_root / source_directory).rglob("*"):
            if source.suffix not in {".ts", ".svelte", ".js"} or "node_modules" in source.parts:
                continue
            for literal in RELATIVE_REFERENCE.findall(source.read_text(errors="ignore")):
                path = Path(os.path.normpath(source.parent / literal)).relative_to(repository_root, walk_up=True).as_posix()
                if path.startswith(("web/", "..")) or path in {".", "web"}:
                    continue
                references.add(next((submodule for submodule in submodules if path.startswith(submodule + "/")), as_a_repository_path(repository_root, path)))
    return references


GO_RELATIVE_PATH = re.compile(r'"((?:\.\./)+[^"]*)"')
GO_EMBED = re.compile(r"^//go:embed (.+)$", re.MULTILINE)


def go_build_reads_outside_go_sources(repository_root):
    tracked = set(subprocess.run(["git", "ls-files"], cwd=repository_root, capture_output=True, text=True).stdout.splitlines())
    submodules = submodule_paths(repository_root)
    references = set()
    for source in tracked:
        if not source.endswith(".go") or source.startswith(".dependency/"):
            continue
        text = (repository_root / source).read_text(errors="ignore")
        literals = GO_RELATIVE_PATH.findall(text) + [pattern for line in GO_EMBED.findall(text) for pattern in line.split()]
        for literal in literals:
            path = Path(os.path.normpath(Path(source).parent / literal)).as_posix()
            if source.startswith(path + "/"):
                continue
            submodule = next((submodule for submodule in submodules if path == submodule or path.startswith(submodule + "/")), None)
            if submodule:
                references.add(submodule)
            elif path in tracked:
                references.add(path)
            elif any(name.startswith(path + "/") for name in tracked):
                references.add(f"{path}/")
    return references


def as_a_repository_path(repository_root, path):
    if (repository_root / path).is_dir():
        return f"{path}/"
    if (repository_root / path).exists():
        return path
    return next((f"{path}{suffix}" for suffix in [".ts", ".js", ".svelte"] if (repository_root / f"{path}{suffix}").exists()), path)


def submodule_paths(repository_root):
    listing = subprocess.run(["git", "config", "-f", ".gitmodules", "--get-regexp", "path"], cwd=repository_root, capture_output=True, text=True)
    return [line.split(" ", 1)[1] for line in listing.stdout.splitlines()]


def groups_selected_for(changed, **choices):
    module = verification_module()
    arguments = argparse.Namespace(**({"base": "origin/main", "only": None, "all": False, "ui": None, "needing_the_plane": False} | choices))
    output = io.StringIO()
    with patch.object(module, "user_interface_areas", return_value=["crm", "shell", "task"]), patch.object(module, "changed_paths_against", return_value=changed), redirect_stdout(output):
        groups = module.groups_to_run(arguments)
    return {group.name: group.commands for group in groups}, output.getvalue()


HELD_ELSEWHERE = "the local plane is held by 4242 in elsewhere for 0h27m, running the box rig"


def a_local_plane_held_elsewhere(directory):
    plane = directory / "with-local-plane"
    plane.write_text(
        "#!/bin/sh\n"
        'if [ "$1" = "--if-free" ]; then\n'
        f'  echo "{HELD_ELSEWHERE}" >&"$LOCAL_PLANE_WAIT_NOTICES"\n'
        "  exit 75\n"
        "fi\n"
        'exec "$@"\n'
    )
    plane.chmod(0o755)
    return plane


def run_main_against_a_plane_held_elsewhere(module, options):
    with tempfile.TemporaryDirectory() as directory, patch.object(module, "waiting_for_the_plane", False):
        root = Path(directory)
        plane = a_local_plane_held_elsewhere(root)
        output = io.StringIO()
        with patch.object(module, "WITH_LOCAL_PLANE", str(plane)), patch.object(module, "VERIFICATION_ARTIFACTS", root / "logs"):
            groups = [
                module.Group("light", [], [[sys.executable, "-c", "pass"]]),
                module.Group("plane", [], [module.holding_the_local_plane([sys.executable, "-c", "pass"])]),
            ]
            with patch.object(module, "GROUPS", groups), patch.object(sys, "argv", ["verify", "--only", "light,plane", *options]), redirect_stdout(output):
                exit_status = module.main()
    return output.getvalue(), exit_status


class VerificationPlanTests(unittest.TestCase):
    def test_a_web_change_runs_no_ui_until_its_areas_are_named(self):
        selected, printed = groups_selected_for(["web/src/routes/crm/text.ts"])
        self.assertIn("web", selected)
        self.assertNotIn("ui", selected)
        self.assertIn("ui not run", printed)

    def test_named_ui_areas_run_only_those_areas(self):
        selected, _ = groups_selected_for(["web/src/routes/crm/text.ts"], ui="task,crm")
        self.assertEqual(selected["ui"], [["scripts/ui.sh", "tests/ui/crm", "tests/ui/task"]])

    def test_a_ui_area_that_does_not_exist_is_refused(self):
        with self.assertRaises(SystemExit):
            groups_selected_for(["web/src/routes/crm/text.ts"], ui="crm,nowhere")

    def test_all_runs_every_ui_area(self):
        selected, _ = groups_selected_for([], all=True)
        self.assertEqual(selected["ui"], [["scripts/ui.sh"]])

    def test_needing_the_plane_keeps_only_the_groups_that_hold_it(self):
        selected, printed = groups_selected_for(["web/src/routes/api/v1/tools/+server.ts"], needing_the_plane=True)
        self.assertIn("ui not run", printed)
        self.assertIn("bun test tests/api", selected["plane"][0][-1])
        self.assertNotIn("web-tests", selected)
        self.assertNotIn("web-build", selected)

    def test_a_change_to_the_plane_workflow_runs_the_suites_it_runs(self):
        selected, _ = groups_selected_for([".github/workflows/plane.yml"], needing_the_plane=True)
        self.assertIn("supabase test db", selected["plane"][0][-1])
        self.assertIn("bun test tests/api", selected["plane"][0][-1])

    def test_a_screen_change_runs_the_unit_tests_and_starts_no_plane(self):
        selected, _ = groups_selected_for(["web/src/lib/components/channel/channel.svelte"])
        self.assertEqual(selected["web"][-1], ["bun", "run", "check"])
        self.assertEqual(selected["web-tests"], [["bun", "run", "test"]])
        self.assertNotIn("plane", selected)
        self.assertNotIn("web-build", selected)

    def test_a_go_test_file_does_not_build_and_install_a_box(self):
        _, printed = groups_selected_for(["internal/capabilityd/catalog_gate_test.go"])
        self.assertNotIn("boxes not run", printed)
        _, printed = groups_selected_for(["internal/capabilityd/catalog_gate.go"])
        self.assertIn("boxes not run", printed)

    def test_boxes_runs_only_in_the_release_and_says_so_when_a_change_reaches_it_or_it_is_named(self):
        selected, printed = groups_selected_for(["host/runtime.template.json"])
        self.assertNotIn("boxes", selected)
        self.assertIn("boxes not run: it runs only in tools/ship-host --release", printed)
        selected, printed = groups_selected_for(["host/runtime.template.json"], only="boxes")
        self.assertNotIn("boxes", selected)
        self.assertIn("boxes not run: it runs only in tools/ship-host --release", printed)
        selected, _ = groups_selected_for([], all=True)
        self.assertNotIn("boxes", selected)
        _, printed = groups_selected_for(["web/src/routes/crm/text.ts"])
        self.assertNotIn("boxes", printed)

    def test_a_group_left_to_another_check_still_runs_when_named(self):
        selected, printed = groups_selected_for([".dependency/blueclaw"], only="blueclaw")
        self.assertIn("blueclaw", selected)
        self.assertNotIn("blueclaw not run", printed)

    def test_a_pointer_move_leaves_the_submodule_suites_to_their_own_ci_and_runs_what_meets_this_repository(self):
        selected, printed = groups_selected_for([".dependency/blueclaw"])
        self.assertNotIn("blueclaw", selected)
        self.assertNotIn("bluecollar", selected)
        self.assertIn("blueclaw not run: left to blueclaw's own CI", printed)
        self.assertIn("bluecollar not run: left to bluecollar's own CI", printed)
        self.assertIn("blueclaw-pointer", selected)
        self.assertIn("blueclaw-scenarios", selected)

    def test_skipped_groups_are_left_out_and_named(self):
        module = verification_module()
        groups = [group for group in module.GROUPS if group.name in {"web", "boxes"}]
        kept, skipped = module.without_skipped(groups, "boxes")
        self.assertEqual([group.name for group in kept], ["web"])
        self.assertEqual(skipped, ["boxes"])
        with self.assertRaises(SystemExit):
            module.without_skipped(groups, "nowhere")

    def test_an_api_route_change_runs_the_unit_tests_and_the_api_suite(self):
        selected, _ = groups_selected_for(["web/src/routes/api/v1/tools/+server.ts"])
        self.assertIn("web-tests", selected)
        self.assertIn("bun test tests/api", selected["plane"][0][-1])

    def test_a_file_the_api_suite_imports_runs_it_wherever_it_lives(self):
        for path in ["web/src/lib/tool-answer.ts", "docs/web/app/lib/openapi.ts", "pkg/capabilityprotocol/generated/capability-tools.json", ".dependency/blueclaw", "supabase/migrations/20990101000000_example.sql"]:
            selected, _ = groups_selected_for([path])
            self.assertIn("bun test tests/api", selected["plane"][0][-1], path)

    def test_a_route_file_or_build_configuration_runs_the_build(self):
        for path in ["web/src/routes/crm/+page.ts", "web/src/routes/api/v1/tools/+server.ts", "web/vite.config.ts", "web/bun.lock"]:
            selected, _ = groups_selected_for([path])
            self.assertIn("web-build", selected, path)

    def test_all_runs_every_web_test_and_every_suite_on_the_plane(self):
        selected, _ = groups_selected_for([], all=True)
        self.assertEqual(selected["web-tests"], [["bun", "run", "test"]])
        self.assertIn("supabase test db", selected["plane"][0][-1])
        self.assertIn("bun test tests/api", selected["plane"][0][-1])

    def test_a_schema_change_resets_the_plane_once_for_the_database_tests_and_the_api_suite(self):
        selected, _ = groups_selected_for(["supabase/migrations/20990101000000_example.sql"])
        self.assertEqual(len(selected["plane"]), 1)
        self.assertEqual(selected["plane"][0][-1].count("test-against-local-plane.sh"), 1)
        self.assertIn("supabase test db", selected["plane"][0][-1])
        self.assertIn("bun test tests/api", selected["plane"][0][-1])

    def test_an_api_change_leaves_the_database_tests_alone(self):
        selected, _ = groups_selected_for(["web/src/lib/server/public-api/record/index.ts"])
        self.assertIn("bun test tests/api", selected["plane"][0][-1])
        self.assertNotIn("supabase test db", selected["plane"][0][-1])

    def test_every_spec_sits_in_an_area_named_after_a_route_or_the_shell(self):
        module = verification_module()
        routes = {path.name for path in (module.REPOSITORY_ROOT / "web" / "src" / "routes").iterdir() if path.is_dir()}
        self.assertEqual(sorted(module.USER_INTERFACE_DIRECTORY.glob("*.spec.ts")), [])
        self.assertEqual(set(module.user_interface_areas()) - routes, {"shell"})

    def test_every_verify_script_under_tools_is_run_by_a_group(self):
        module = verification_module()
        commands = [" ".join(command) for group in module.GROUPS for command in group.commands]
        for script in sorted((module.REPOSITORY_ROOT / "tools").glob("verify-*")):
            self.assertTrue(any(f"tools/{script.name}" in command.split() for command in commands), f"no group runs tools/{script.name}")

    def test_a_change_to_what_the_plan_tests_read_runs_them(self):
        groups = verification_module().GROUPS
        for changed_path in ["web/tests/new-suite/first.test.ts", "tools/verify-new-check", "web/package.json"]:
            selected = {group.name for group in groups if group.is_touched_by([changed_path])}
            self.assertIn("verification-plan", selected, changed_path)

    def test_every_python_test_under_tools_is_run_by_a_group(self):
        module = verification_module()
        commands = [" ".join(command) for group in module.GROUPS for command in group.commands]
        for test_file in sorted((module.REPOSITORY_ROOT / "tools" / "tests").glob("test_*.py")):
            self.assertTrue(any(test_file.name in command for command in commands), f"no group runs tools/tests/{test_file.name}")

    def test_every_web_test_directory_is_run_by_a_group_or_named_as_run_elsewhere(self):
        module = verification_module()
        run_elsewhere = {
            "plane": "the dev-plane group runs it through ./internkim dev plane, in a disposable Linux VM",
            "pilot": "a model pilot harness run by `bun run pilot`, not a test suite",
            "e2e": "tasks tools/test-e2e sends to an installed host, not a test suite",
            "support": "helpers the suites import",
            "fixtures": "data the suites read",
        }
        commands = [" ".join(command) for group in module.GROUPS for command in group.commands]
        scripts = json.loads((module.REPOSITORY_ROOT / "web" / "package.json").read_text())["scripts"]
        named_scripts = {name for command in commands for name in re.findall(r"bun run ([\w:-]+)", command)}
        expanded = commands + [scripts[name] for name in named_scripts if name in scripts]
        for directory in sorted(path.name for path in (module.REPOSITORY_ROOT / "web" / "tests").iterdir() if path.is_dir()):
            if directory in run_elsewhere or directory == "ui":
                continue
            self.assertTrue(any(f"tests/{directory}" in command for command in expanded), f"no group runs web/tests/{directory}")

    def test_web_installers_and_consumers_share_a_serial_lane(self):
        groups = verification_module().GROUPS
        web_groups = [group for group in groups if group.working_directory == "web"]
        generator = next(group for group in groups if group.name == "generated-protocol")
        self.assertEqual({group.lane for group in [generator, *web_groups]}, {"web"})

    def test_rubric_changes_verify_every_generated_consumer(self):
        groups = verification_module().GROUPS
        selected = {group.name for group in groups if group.is_touched_by(["internal/tasksize/definitions.json"])}
        self.assertTrue({"go", "web", "generated-protocol"}.issubset(selected))

    def test_a_relay_change_runs_the_web_tests_that_import_the_relay(self):
        groups = verification_module().GROUPS
        for changed_path in ["host/relay/arrived.ts", "host/relay/acp-session.ts", "host/relay/bun.lock"]:
            selected = {group.name for group in groups if group.is_touched_by([changed_path])}
            self.assertIn("web", selected, changed_path)

    def test_every_file_the_web_suite_reaches_outside_web_selects_the_web_group(self):
        module = verification_module()
        web = next(group for group in module.GROUPS if group.name == "web")
        missed = sorted(path for path in web_suite_references_outside_web(module.REPOSITORY_ROOT) if not web.matches(path) and not web.matches(f"{path}any-file"))
        self.assertEqual(missed, [])

    def test_every_file_the_go_build_reads_outside_go_sources_selects_the_go_group(self):
        module = verification_module()
        go = next(group for group in module.GROUPS if group.name == "go")
        missed = sorted(path for path in go_build_reads_outside_go_sources(module.REPOSITORY_ROOT) if not go.matches(path) and not go.matches(f"{path}any-file"))
        self.assertEqual(missed, [])

    def test_the_boxes_group_selects_every_package_the_box_daemon_compiles(self):
        module = verification_module()
        self.assertFalse(hasattr(module, "BOXES_GO_PACKAGE_PATTERNS"))
        derived = module.go_package_patterns(module.BOXES_GO_PACKAGE)
        boxes = next(group for group in module.GROUPS if group.name == "boxes")
        for pattern in derived:
            self.assertTrue(boxes.matches(pattern) or boxes.matches(pattern.replace("*", "any.go")), pattern)
        with patch.object(module, "go_package_patterns", return_value=("internal/newly_imported/*",)):
            self.assertTrue(boxes.matches("internal/newly_imported/example.go"))

    def test_non_plane_web_groups_run_before_local_plane_groups_and_lock_tests_have_their_own_lane(self):
        groups = verification_module().GROUPS
        web_lane = [group.name for group in groups if group.lane == "web"]
        first_plane_index = min(web_lane.index(name) for name in ("plane", "file-transfer", "messenger-gateway", "ui", "dev-plane"))
        for non_plane in ("generated-protocol", "web", "web-tests", "web-build", "captive-page", "host"):
            self.assertLess(web_lane.index(non_plane), first_plane_index, f"{non_plane} would sit behind local-plane waits")
        lock_group = next(group for group in groups if group.name == "local-plane-lock")
        self.assertEqual(lock_group.lane, "local-plane-lock")

    def test_a_change_the_company_plane_runs_selects_the_plane_suite_and_a_test_beside_it_does_not(self):
        dev_plane = next(group for group in verification_module().GROUPS if group.name == "dev-plane")
        for changed_path in ["web/tests/plane/somebody-just-invited.test.ts", "host/relay/relay.ts", "internal/admind/directory_changed.go", ".dependency/blueclaw"]:
            self.assertTrue(dev_plane.is_touched_by([changed_path]), changed_path)
        for changed_path in ["internal/admind/directory_changed_test.go", "host/relay/relay.test.ts"]:
            self.assertFalse(dev_plane.is_touched_by([changed_path]), changed_path)

    def test_the_messenger_gateway_group_runs_against_a_relay_built_from_the_current_patches(self):
        group = next(group for group in verification_module().GROUPS if group.name == "messenger-gateway")
        commands = [" ".join(command) for command in group.commands]
        preparing = next(index for index, command in enumerate(commands) if "prepare-buzz-relay" in command)
        testing = next(index for index, command in enumerate(commands) if "test:messenger-gateway" in command)
        self.assertLess(preparing, testing)
        for side_of_the_contract in ["tools/buzz-relay-patches/archived-delete.patch", "tools/prepare-buzz-relay", ".dependency/blueclaw"]:
            self.assertTrue(group.matches(side_of_the_contract), side_of_the_contract)

    def test_the_boxes_group_runs_nothing_here_and_still_notices_what_reaches_the_boxes(self):
        boxes = next(group for group in verification_module().GROUPS if group.name == "boxes")
        self.assertEqual(boxes.commands, [])
        self.assertFalse(boxes.runs_here())
        for changed_path in ["supabase/migrations/20990101000000_example.sql", "web/src/routes/api/company/box/+server.ts", "workers/connection-gateway/src/index.ts", "internal/walstream/follower.go", "tools/native_install_boxes.py"]:
            self.assertTrue(boxes.is_touched_by([changed_path]), changed_path)

    def test_a_data_room_template_change_beside_migrations_and_the_plugin_runs_the_go_tests_that_read_them(self):
        groups = verification_module().GROUPS
        changed = [
            "web/src/lib/data-room/template.json",
            "supabase/migrations/20990101000000_example.sql",
            "supabase/migrations/20990101000001_example.sql",
            ".dependency/internkim-plugin",
        ]
        selected = {group.name for group in groups if group.is_touched_by(changed)}
        self.assertTrue({"go", "web", "schema", "internkim-plugin"} <= selected, selected)
        for reader in ["web/src/lib/data-room/template.json", ".dependency/internkim-plugin"]:
            self.assertIn("go", {group.name for group in groups if group.is_touched_by([reader])}, reader)

    def test_a_script_line_in_the_package_reaches_no_browser(self):
        groups = verification_module().GROUPS
        selected = {group.name for group in groups if group.is_touched_by(["web/package.json"])}
        self.assertNotIn("ui", selected)
        selected = {group.name for group in groups if group.is_touched_by(["web/bun.lock"])}
        self.assertIn("ui", selected)

    def test_a_plugin_move_checks_the_plugin_against_this_repository_and_leaves_its_suite_to_its_own_check(self):
        selected, printed = groups_selected_for([".dependency/internkim-plugin"])
        self.assertIn("internkim-plugin", selected)
        self.assertNotIn("internkim-plugin-suite", selected)
        self.assertIn("internkim-plugin-suite not run: left to the plugin's own required check", printed)

    def test_plan_prints_groups_and_commands_without_running(self):
        module = verification_module()
        output = io.StringIO()
        with redirect_stdout(output):
            module.print_plan([module.GROUPS[0]])
        self.assertIn("verification-plan", output.getvalue())
        self.assertIn("python3 -m unittest", output.getvalue())

    def test_main_plan_does_not_start_subprocesses(self):
        module = verification_module()
        with patch.object(module.subprocess, "run", side_effect=AssertionError("plan executed a subprocess")), patch.object(module.subprocess, "Popen", side_effect=AssertionError("plan executed a subprocess")), patch.object(sys, "argv", ["verify", "--only", "verification-plan", "--plan"]):
            self.assertEqual(module.main(), 0)

    def test_run_group_flushes_output_before_child_exit(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory:
            module.verification_run_directory = Path(directory)
            ready_path = Path(directory) / "ready"
            release_path = Path(directory) / "release"
            child_code = "import pathlib,sys,time; ready=pathlib.Path(sys.argv[1]); release=pathlib.Path(sys.argv[2]); print('marker', flush=True); ready.write_text('ready');\nwhile not release.exists(): time.sleep(.01)"
            group = module.Group("live", [], [[sys.executable, "-c", child_code, str(ready_path), str(release_path)]])
            import threading
            result = []
            thread = threading.Thread(target=lambda: result.append(module.run_group(group)))
            thread.start()
            log_path = Path(directory) / "live" / "1.log"
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline:
                if ready_path.exists() and log_path.exists() and "marker" in log_path.read_text():
                    break
                time.sleep(.02)
            self.assertTrue(ready_path.exists())
            self.assertIn("marker", log_path.read_text())
            self.assertFalse(release_path.exists())
            release_path.write_text("release")
            thread.join()
            self.assertTrue(result[0][1])

    def test_lane_runs_after_failure_and_separate_runs_keep_logs(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory:
            module.verification_run_directory = Path(directory) / "one"
            groups = [module.Group("first", [], [[sys.executable, "-c", "print('failed'); raise SystemExit(2)"]], lane="serial"), module.Group("second", [], [[sys.executable, "-c", "print('continued')"]], lane="serial")]
            results = module.run_lane(groups)
            self.assertFalse(results[0][1])
            self.assertTrue(results[1][1])
            module.verification_run_directory = Path(directory) / "two"
            module.run_group(groups[1])
            self.assertTrue((Path(directory) / "one" / "second" / "1.log").exists())
            self.assertTrue((Path(directory) / "two" / "second" / "1.log").exists())


    def test_a_base_that_cannot_be_compared_stops_the_run_instead_of_selecting_nothing(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)):
            git = a_repository_with_a_branch(Path(directory))
            (Path(directory) / "docs" / "kept.mdx").write_text("changed")
            git("commit", "-qam", "change")
            with self.assertRaises(SystemExit) as stopped:
                module.changed_paths_against("origin/main")
        self.assertIn("cannot compare HEAD with origin/main", str(stopped.exception))

    def test_every_changed_path_is_read_whole_on_both_sides_of_a_rename(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)):
            root = Path(directory)
            git = a_repository_with_a_branch(root)
            (root / "web").mkdir()
            git("mv", "docs/moved.mdx", "web/moved.mdx")
            git("commit", "-qm", "move")
            (root / "web" / "a name with spaces.ts").write_text("untracked")
            (root / "docs" / "kept.mdx").write_text("uncommitted")
            git("mv", "docs/kept.mdx", "web/kept.mdx")
            changed = module.changed_paths_against("main")
        self.assertEqual(
            changed,
            ["docs/kept.mdx", "docs/moved.mdx", "web/a name with spaces.ts", "web/kept.mdx", "web/moved.mdx"],
        )

    def test_a_group_that_fills_the_machine_waits_while_another_run_holds_every_slot(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "MACHINE_SLOT_DIRECTORY", Path(directory)), patch.object(module, "MACHINE_SLOTS", 1):
            module.verification_run_directory = Path(directory) / "logs"
            slot_held_elsewhere = (Path(directory) / "internkim-verify-slot-0.lock").open("a")
            fcntl.flock(slot_held_elsewhere, fcntl.LOCK_EX)
            heavy = module.Group("heavy", [], [[sys.executable, "-c", "pass"]], fills_the_machine=True)
            light = module.Group("light", [], [[sys.executable, "-c", "pass"]])
            result = []
            waiting = threading.Thread(target=lambda: result.append(module.run_group(heavy)))
            with redirect_stdout(io.StringIO()):
                waiting.start()
                self.assertTrue(module.run_group(light)[1])
                waiting.join(timeout=1)
                self.assertTrue(waiting.is_alive())
                slot_held_elsewhere.close()
                waiting.join(timeout=10)
            self.assertFalse(waiting.is_alive())
            self.assertTrue(result[0][1])

    def test_a_command_waiting_for_the_local_plane_holds_no_machine_slot(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "MACHINE_SLOT_DIRECTORY", Path(directory)), patch.object(module, "MACHINE_SLOTS", 1):
            root = Path(directory)
            module.verification_run_directory = root / "logs"
            observed = root / "observed"
            plane = root / "with-local-plane"
            slot = root / "internkim-verify-slot-0.lock"
            plane.write_text(
                "#!/bin/sh\n"
                f"{sys.executable} -c \"import fcntl; handle = open({str(slot)!r}, 'a'); fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)\" "
                f"&& echo free > {observed} || echo held > {observed}\n"
                "exec \"$@\"\n"
            )
            plane.chmod(0o755)
            with patch.object(module, "WITH_LOCAL_PLANE", str(plane)), patch.object(module, "waiting_for_the_plane", True):
                group = module.Group("heavy", [], [module.holding_the_local_plane([sys.executable, "-c", "pass"])], fills_the_machine=True)
                with redirect_stdout(io.StringIO()):
                    self.assertTrue(module.run_group(group)[1])
            self.assertEqual(observed.read_text().strip(), "free")

    def test_a_group_that_fills_the_machine_takes_its_slot_inside_the_local_plane(self):
        module = verification_module()
        holder = module.machine_slot_holder("heavy")
        command = [sys.executable, "-c", "pass"]
        heavy = module.Group("heavy", [], [], fills_the_machine=True)
        light = module.Group("light", [], [])
        self.assertEqual(heavy.command_to_run(command), [*holder, *command])
        self.assertEqual(heavy.command_to_run(module.holding_the_local_plane(command)), [module.WITH_LOCAL_PLANE, *holder, *module.holding_the_local_plane(command)[1:]])
        self.assertEqual(light.command_to_run(module.holding_the_local_plane(command)), module.holding_the_local_plane(command))
        user_interface = next(group for group in module.GROUPS if group.name == "ui")
        with patch.object(type(user_interface), "needs_the_local_plane", return_value=True):
            self.assertEqual(user_interface.command_to_run(["scripts/ui.sh"]), [module.WITH_LOCAL_PLANE, *module.machine_slot_holder("ui"), "scripts/ui.sh"])

    def test_a_command_waiting_for_a_machine_slot_says_so_on_the_console(self):
        module = verification_module()
        reading, writing = os.pipe()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "MACHINE_SLOT_DIRECTORY", Path(directory)), patch.object(module, "MACHINE_SLOTS", 1), patch.object(module, "console_descriptor", return_value=writing):
            module.verification_run_directory = Path(directory) / "logs"
            slot_held_elsewhere = (Path(directory) / "internkim-verify-slot-0.lock").open("a")
            fcntl.flock(slot_held_elsewhere, fcntl.LOCK_EX)
            heavy = module.Group("heavy", [], [[sys.executable, "-c", "pass"]], fills_the_machine=True)
            waiting = threading.Thread(target=lambda: module.run_group(heavy))
            with redirect_stdout(io.StringIO()):
                waiting.start()
                announced = os.read(reading, 200).decode()
                slot_held_elsewhere.close()
                waiting.join(timeout=10)
        os.close(reading)
        os.close(writing)
        self.assertEqual(announced, "wait heavy for one of 1 machine slots\n")

    def test_a_wait_for_a_machine_slot_names_who_holds_the_slots_and_a_finished_holder_clears_its_name(self):
        module = verification_module()
        reading, writing = os.pipe()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "MACHINE_SLOT_DIRECTORY", Path(directory)), patch.object(module, "MACHINE_SLOTS", 1), patch.object(module, "console_descriptor", return_value=writing):
            module.verification_run_directory = Path(directory) / "logs"
            slot_path = Path(directory) / "internkim-verify-slot-0.lock"
            slot_path.write_text("boxes in elsewhere since 12:00:00")
            slot_held_elsewhere = slot_path.open("a")
            fcntl.flock(slot_held_elsewhere, fcntl.LOCK_EX)
            heavy = module.Group("heavy", [], [[sys.executable, "-c", "pass"]], fills_the_machine=True)
            waiting = threading.Thread(target=lambda: module.run_group(heavy))
            with redirect_stdout(io.StringIO()):
                waiting.start()
                announced = os.read(reading, 200).decode()
                slot_held_elsewhere.close()
                waiting.join(timeout=10)
            left_behind = slot_path.read_text()
        os.close(reading)
        os.close(writing)
        self.assertEqual(announced, "wait heavy for one of 1 machine slots, held by boxes in elsewhere since 12:00:00\n")
        self.assertEqual(left_behind, "")

    def test_a_wait_for_the_local_plane_reaches_the_console_under_the_group_that_waits(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            module.verification_run_directory = root / "logs"
            plane = root / "with-local-plane"
            plane.write_text('#!/bin/sh\necho "waiting for the local plane held by 4242 in elsewhere" >&"$LOCAL_PLANE_WAIT_NOTICES"\nexec "$@"\n')
            plane.chmod(0o755)
            output = io.StringIO()
            with patch.object(module, "WITH_LOCAL_PLANE", str(plane)), patch.object(module, "waiting_for_the_plane", True), redirect_stdout(output):
                group = module.Group("plane", [], [module.holding_the_local_plane([sys.executable, "-c", "pass"])])
                self.assertTrue(module.run_group(group)[1])
                deadline = time.monotonic() + 10
                while "wait plane:" not in output.getvalue() and time.monotonic() < deadline:
                    time.sleep(0.02)
        self.assertIn("wait plane: waiting for the local plane held by 4242 in elsewhere", output.getvalue())

    def test_a_group_on_a_plane_another_checkout_holds_is_not_run_rather_than_waited_for(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "waiting_for_the_plane", False):
            root = Path(directory)
            module.verification_run_directory = root / "logs"
            ran = root / "ran"
            plane = a_local_plane_held_elsewhere(root)
            output = io.StringIO()
            with patch.object(module, "WITH_LOCAL_PLANE", str(plane)), redirect_stdout(output):
                group = module.Group("plane", [], [module.holding_the_local_plane(["touch", str(ran)])])
                result = module.run_lane([group])[0]
        self.assertIsNone(result[1])
        self.assertFalse(ran.exists())
        self.assertIn(f"plane not run: {HELD_ELSEWHERE}", output.getvalue())

    def test_a_run_that_found_the_plane_held_passes_and_names_what_it_did_not_run(self):
        module = verification_module()
        output, exit_status = run_main_against_a_plane_held_elsewhere(module, [])
        self.assertEqual(exit_status, 0)
        self.assertIn("plane not run: ", output)
        self.assertEqual(output.strip().splitlines()[-1], "1 of 2 groups passed; not run, so nothing here checked them: plane; --wait-for-plane waits for the local plane to run them")

    def test_wait_for_plane_waits_for_the_plane_instead_of_leaving_its_groups_out(self):
        module = verification_module()
        output, exit_status = run_main_against_a_plane_held_elsewhere(module, ["--wait-for-plane"])
        self.assertEqual(exit_status, 0)
        self.assertNotIn("not run", output)
        self.assertEqual(output.strip().splitlines()[-1], "2 of 2 groups passed")

    def test_a_group_reports_its_verdict_when_it_finishes_rather_than_when_its_lane_does(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            module.verification_run_directory = root / "logs"
            release = root / "release"
            waiting_for_release = f"import pathlib, time\nwhile not pathlib.Path({str(release)!r}).exists(): time.sleep(0.02)"
            groups = [
                module.Group("quick", [], [[sys.executable, "-c", "pass"]], lane="serial"),
                module.Group("slow", [], [[sys.executable, "-c", waiting_for_release]], lane="serial"),
            ]
            output = io.StringIO()
            with redirect_stdout(output):
                lane = threading.Thread(target=module.run_lane, args=(groups,))
                lane.start()
                deadline = time.monotonic() + 10
                while "ok   quick" not in output.getvalue() and time.monotonic() < deadline:
                    time.sleep(0.02)
                reported_while_the_lane_ran = "ok   quick" in output.getvalue()
                release.write_text("release")
                lane.join(timeout=10)
        self.assertTrue(reported_while_the_lane_ran)
        self.assertIn("ok   slow", output.getvalue())

    def test_installs_hold_no_machine_slot(self):
        module = verification_module()
        heavy = module.Group("heavy", [], [], working_directory="web", fills_the_machine=True)
        self.assertEqual(heavy.command_to_run(module.BUN_INSTALL), module.BUN_INSTALL)
        self.assertEqual(heavy.command_to_run([*module.BUN_INSTALL, "--cwd", "../host/relay"]), [*module.BUN_INSTALL, "--cwd", "../host/relay"])

    def test_groups_that_keep_about_one_core_busy_hold_no_machine_slot(self):
        module = verification_module()
        for name in ["web", "web-tests", "web-build", "plane", "file-transfer", "messenger-gateway"]:
            group = next(group for group in module.GROUPS if group.name == name)
            for command in group.commands:
                self.assertNotIn(module.HOLD_A_MACHINE_SLOT, group.command_to_run(command), name)
        go = next(group for group in module.GROUPS if group.name == "go")
        self.assertIn(module.HOLD_A_MACHINE_SLOT, go.command_to_run(go.commands[-1]))

    def test_a_slot_holder_refuses_a_command_line_without_its_separator(self):
        script = Path(__file__).resolve().parents[1] / "verify"
        refused = subprocess.run([sys.executable, str(script), "--hold-a-machine-slot", "/tmp", "1", "1", "heavy", "true"], capture_output=True, text=True)
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn("--", refused.stderr)

    def test_a_group_that_passed_runs_again_only_when_what_selects_it_changes(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)), patch.object(module, "PASSED_GROUP_DIRECTORY", Path(directory) / "passed"), patch.object(module, "reusing_passes", True):
            root = Path(directory)
            a_repository_with_a_branch(root)
            module.verification_run_directory = root / "logs"
            counter = root / "runs"
            group = module.Group("docs", ["docs/*"], [[sys.executable, "-c", f"import pathlib; path = pathlib.Path({str(counter)!r}); path.write_text(path.read_text() + 'x' if path.exists() else 'x')"]])

            def run():
                module.repository_entries.cache_clear()
                with redirect_stdout(io.StringIO()):
                    return module.run_group(group)

            self.assertTrue(run()[1])
            self.assertIsNone(run()[2])
            (root / "elsewhere.txt").write_text("outside the patterns")
            self.assertIsNone(run()[2])
            (root / "docs" / "kept.mdx").write_text("changed")
            self.assertIsNotNone(run()[2])
            self.assertEqual(counter.read_text(), "xx")

    def test_a_failure_is_never_remembered(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)), patch.object(module, "PASSED_GROUP_DIRECTORY", Path(directory) / "passed"), patch.object(module, "reusing_passes", True):
            root = Path(directory)
            a_repository_with_a_branch(root)
            module.verification_run_directory = root / "logs"
            group = module.Group("docs", ["docs/*"], [[sys.executable, "-c", "raise SystemExit(1)"]])
            for _ in range(2):
                module.repository_entries.cache_clear()
                with redirect_stdout(io.StringIO()):
                    result = module.run_group(group)
                self.assertFalse(result[1])
                self.assertIsNotNone(result[2])

    def test_repeated_frozen_bun_installs_for_one_directory_run_once_per_verify_run(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)):
            root = Path(directory)
            (root / "web").mkdir()
            (root / "host" / "relay").mkdir(parents=True)
            module.verification_run_directory = root / "logs"
            module.completed_bun_installs.clear()
            executed = []

            def fake_run(command, cwd=None, **keywords):
                executed.append((tuple(command), Path(cwd).resolve()))
                return subprocess.CompletedProcess(command, 0)

            first = module.Group("web", [], [module.BUN_INSTALL, [*module.BUN_INSTALL, "--cwd", "../host/relay"]], working_directory="web")
            second = module.Group("web-build", [], [module.BUN_INSTALL], working_directory="web")
            third = module.Group("relay", [], [module.BUN_INSTALL], working_directory="host/relay")
            with patch.object(module.subprocess, "run", side_effect=fake_run), redirect_stdout(io.StringIO()):
                self.assertTrue(module.run_group(first)[1])
                self.assertTrue(module.run_group(second)[1])
                self.assertTrue(module.run_group(third)[1])
            self.assertEqual(len(executed), 2)
            self.assertEqual(executed[0][1], (root / "web").resolve())
            self.assertEqual(executed[1][0], tuple([*module.BUN_INSTALL, "--cwd", "../host/relay"]))

    def test_group_input_key_caches_entry_content_across_groups_until_entries_reload(self):
        module = verification_module()
        with tempfile.TemporaryDirectory() as directory, patch.object(module, "REPOSITORY_ROOT", Path(directory)):
            root = Path(directory)
            a_repository_with_a_branch(root)
            calls = []
            original = module.entry_content

            def counted(path, mode):
                calls.append(path)
                return original(path, mode)

            first = module.Group("one", ["docs/*"], [["true"]])
            second = module.Group("two", ["docs/*"], [["true"]])
            with patch.object(module, "entry_content", side_effect=counted):
                module.repository_entries.cache_clear()
                module.group_input_key(first)
                first_pass_calls = list(calls)
                module.group_input_key(second)
                self.assertEqual(calls, first_pass_calls)
                module.repository_entries.cache_clear()
                module.group_input_key(second)
                self.assertEqual(len(calls), 2 * len(first_pass_calls))


if __name__ == "__main__":
    unittest.main()
