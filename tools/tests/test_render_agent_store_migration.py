import importlib.machinery
import importlib.util
import pathlib
import subprocess
import tempfile
import unittest

TOOL = pathlib.Path(__file__).resolve().parents[1] / "render-agent-store-migration"


def load():
    loader = importlib.machinery.SourceFileLoader("render_agent_store_migration", str(TOOL))
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
    loader.exec_module(module)
    return module


renderer = load()


class CarriedMigrations(unittest.TestCase):
    def carried_from(self, document):
        with tempfile.TemporaryDirectory() as directory:
            (pathlib.Path(directory) / "1_store.sql").write_text(document)
            return renderer.carried_migrations(pathlib.Path(directory))

    def test_what_is_rendered_is_read_back(self):
        source = {"001_a.sql": "create table a (id text);", "002_b.sql": "create table b (id text);\n\ncreate index on b (id);"}
        self.assertEqual(self.carried_from(renderer.rendered(source)), source)

    def test_a_migration_the_record_lacks_is_named(self):
        found = renderer.differences({"001_a.sql": "x", "002_b.sql": "y"}, {"001_a.sql": "x"})
        self.assertEqual(found, ["002_b.sql is not in the agent store"])

    def test_a_migration_that_changed_after_it_was_carried_is_named(self):
        found = renderer.differences({"001_a.sql": "x"}, {"001_a.sql": "y"})
        self.assertEqual(found, ["001_a.sql differs from the text the record applied"])


class ThisRepository(unittest.TestCase):
    def test_the_agent_store_carries_every_blueclaw_migration(self):
        finished = subprocess.run([str(TOOL), "--check"], capture_output=True, text=True)
        self.assertEqual(finished.returncode, 0, finished.stderr)


if __name__ == "__main__":
    unittest.main()
