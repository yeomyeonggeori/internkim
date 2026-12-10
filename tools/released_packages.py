import hashlib
from pathlib import Path

RELEASE_REPOSITORY = "yeomyeonggeori/internkim"
CHECKSUMS_NAME = "SHA256SUMS"


class UnverifiedRelease(Exception):
    def __init__(self, tag, assets):
        super().__init__(f"{tag} has {', '.join(assets)} that {CHECKSUMS_NAME} does not vouch for")
        self.tag = tag
        self.assets = assets


def checksum_lines(text):
    pairs = (line.split(None, 1) for line in text.splitlines() if line.strip())
    return {name.strip().lstrip("*"): digest for digest, name in pairs}


def mismatched_assets(directory, assets):
    expected = checksum_lines((directory / CHECKSUMS_NAME).read_text())
    mismatched = []
    for asset in assets:
        recorded = expected.get(asset)
        actual = hashlib.sha256((directory / asset).read_bytes()).hexdigest()
        if recorded != actual:
            mismatched.append(asset)
    return mismatched


def download_release(run, tag, assets, directory):
    patterns = [argument for asset in [*assets, CHECKSUMS_NAME] for argument in ("--pattern", asset)]
    run(["gh", "release", "download", tag, "--repo", RELEASE_REPOSITORY, *patterns, "--dir", str(directory)])
    mismatched = mismatched_assets(directory, assets)
    if mismatched:
        raise UnverifiedRelease(tag, mismatched)
    return directory
