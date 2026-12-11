import importlib.machinery
import importlib.util
import pathlib
import unittest


REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[2]


def compatibility_gate_module():
    script = REPOSITORY_ROOT / "tools" / "verify-protocol-compatibility"
    loader = importlib.machinery.SourceFileLoader("verify_protocol_compatibility", str(script))
    specification = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(specification)
    loader.exec_module(module)
    return module


breaks_between = compatibility_gate_module().breaks_between


def closed_object(properties):
    return {"type": "object", "properties": properties, "additionalProperties": False}


def catalog_answering(answered_by, label_properties):
    labels = {"type": "array", "items": closed_object(label_properties)}
    return {
        "tools": [
            {
                "name": "task_list",
                "answeredBy": answered_by,
                "inputSchema": {"type": "object", "properties": {}},
                "resultContract": {"schema": closed_object({"labels": labels})},
            }
        ]
    }


NAMED = {"name": {"type": "string"}}
DESCRIBED = {"name": {"type": "string"}, "description": {"type": "string"}}


class ResultBreaksTest(unittest.TestCase):
    def test_a_field_added_to_a_record_answer_reaches_the_fleet(self):
        self.assertEqual(breaks_between(catalog_answering("record", NAMED), catalog_answering("record", DESCRIBED), {}), [])

    def test_a_field_added_to_an_answer_the_host_holds_breaks_it(self):
        breaks = breaks_between(catalog_answering("company", NAMED), catalog_answering("company", DESCRIBED), {})
        self.assertEqual(len(breaks), 1)
        self.assertIn("task_list.result.labels[].description", breaks[0])

    def test_a_field_dropped_from_a_record_answer_still_breaks_the_reader(self):
        breaks = breaks_between(catalog_answering("record", DESCRIBED), catalog_answering("record", NAMED), {})
        self.assertEqual(len(breaks), 1)
        self.assertIn("no longer answers with it", breaks[0])


if __name__ == "__main__":
    unittest.main()
