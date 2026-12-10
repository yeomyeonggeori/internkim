import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

repository_root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repository_root / "tools"))

import released_packages  # noqa: E402


def scripted_download(corrupted_assets=()):
    calls = []

    def run(arguments):
        calls.append(arguments)
        directory = Path(arguments[arguments.index("--dir") + 1])
        directory.mkdir(parents=True, exist_ok=True)
        patterns = [arguments[index + 1] for index, argument in enumerate(arguments) if argument == "--pattern"]
        assets = [pattern for pattern in patterns if pattern != released_packages.CHECKSUMS_NAME]
        lines = []
        for asset in assets:
            lines.append(f"{hashlib.sha256(b'package').hexdigest()}  {asset}\n")
            (directory / asset).write_bytes(b"changed" if asset in corrupted_assets else b"package")
        (directory / released_packages.CHECKSUMS_NAME).write_text("".join(lines))
        return ""

    run.calls = calls
    return run


class ChecksumTests(unittest.TestCase):
    def test_checksums_are_checked_per_asset(self):
        with tempfile.TemporaryDirectory() as directory:
            directory = Path(directory)
            (directory / "a.deb").write_bytes(b"a")
            (directory / "b.deb").write_bytes(b"b")
            (directory / released_packages.CHECKSUMS_NAME).write_text(
                f"{hashlib.sha256(b'a').hexdigest()}  a.deb\n{hashlib.sha256(b'x').hexdigest()}  b.deb\n"
            )
            self.assertEqual(released_packages.mismatched_assets(directory, ["a.deb", "b.deb"]), ["b.deb"])

    def test_a_binary_mode_marker_before_the_name_is_ignored(self):
        self.assertEqual(released_packages.checksum_lines("abc  *a.deb\n"), {"a.deb": "abc"})


class DownloadReleaseTests(unittest.TestCase):
    def test_the_named_assets_and_the_checksums_are_downloaded_into_the_directory(self):
        run = scripted_download()
        with tempfile.TemporaryDirectory() as parent:
            directory = released_packages.download_release(run, "v0.0.1", ["internkim-arm64.deb"], Path(parent) / "release")
            self.assertTrue((directory / "internkim-arm64.deb").is_file())
        self.assertEqual(
            run.calls,
            [[
                "gh", "release", "download", "v0.0.1", "--repo", released_packages.RELEASE_REPOSITORY,
                "--pattern", "internkim-arm64.deb", "--pattern", released_packages.CHECKSUMS_NAME,
                "--dir", str(directory),
            ]],
        )

    def test_an_asset_the_checksums_do_not_vouch_for_names_the_tag_and_the_asset(self):
        run = scripted_download(corrupted_assets=["internkim-arm64.rpm"])
        with tempfile.TemporaryDirectory() as parent, self.assertRaises(released_packages.UnverifiedRelease) as raised:
            released_packages.download_release(run, "v0.0.1", ["internkim-arm64.deb", "internkim-arm64.rpm"], Path(parent) / "release")
        self.assertEqual(raised.exception.tag, "v0.0.1")
        self.assertEqual(raised.exception.assets, ["internkim-arm64.rpm"])


if __name__ == "__main__":
    unittest.main()
