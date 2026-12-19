"""The parts of the native-install rig that run on this Mac.

Serving a release the way GitHub serves one, and driving one disposable guest, arm64 or (INTERNKIM_RIG_ARCHITECTURE=amd64) amd64 under
Rosetta. The assertions that read the guest live in `tools/test-native-install`
and `tools/test-native-install-family`; everything here is what they need in
order to have a machine and something to install on it.
"""

import base64
import functools
import hashlib
import io
import json
import os
import posixpath
import queue
import re
import secrets
import select
import shlex
import shutil
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable


REPOSITORY_ROOT = Path(__file__).resolve().parent.parent
INTERNKIM_PATH = REPOSITORY_ROOT / "internkim"
KERNEL_IMAGE_PATH = REPOSITORY_ROOT / ".dependency" / "container-kernel" / "Image-6.1.68-kvm"
BOX_LEASE_PATH = REPOSITORY_ROOT / "tools" / "box-dies-with-its-owner"
DISTRIBUTIONS = {
    "debian-13": "debian:trixie-slim",
    "ubuntu-22.04": "ubuntu:22.04",
    "ubuntu-24.04": "ubuntu:24.04",
}
DEFAULT_DISTRIBUTION = "debian-13"
ARCHITECTURE = os.environ.get("INTERNKIM_RIG_ARCHITECTURE", "arm64")
if ARCHITECTURE not in ("arm64", "amd64"):
    raise SystemExit(f"INTERNKIM_RIG_ARCHITECTURE is {ARCHITECTURE!r}; the packages are built for arm64 and amd64")
MACHINE_NAME = {"arm64": "aarch64", "amd64": "x86_64"}[ARCHITECTURE]
RUNTIME_KERNEL = "runtime"
ROSETTA_WRITABLE_EXECUTABLE_UNITS = ("systemd-journald", "redis-server")
ROSETTA_BOOTSTRAP = (
    "mkdir -p /etc/systemd/system && ln -sf /dev/null /etc/systemd/system/systemd-binfmt.service\n"
    + "".join(
        f"mkdir -p /etc/systemd/system/{unit}.service.d && "
        f"printf '[Service]\\nMemoryDenyWriteExecute=no\\n' > /etc/systemd/system/{unit}.service.d/rosetta.conf\n"
        for unit in ROSETTA_WRITABLE_EXECUTABLE_UNITS
    )
)
DOCUMENT_MODULES_THE_CONVERSION_IMPORTS = (
    "import plistlib, platform, xml.etree.ElementTree, "
    "anydoc, bs4, markdownify, pypdf, pypdfium2"
)
HOST_PYTHON_VERSION = "3.13.13"
DOCUMENT_ENVIRONMENT_PATHS = ("/opt/internkim/python", "/opt/internkim/document-venv")
HOST_PYTHON_PATH = DOCUMENT_ENVIRONMENT_PATHS[0] + "/bin/python3"
SKILLS_PATH = "/opt/internkim/skills"
OFFICE_COMMAND_PATH = SKILLS_PATH + "/office/scripts/office"
CAPABILITYD_UNIT = "internkim-capabilityd.service"
PACKAGE_NAME = "internkim"
BOX_UNIT_NAME = "internkim-box.service"
BOX_COMMAND = f"/usr/bin/{PACKAGE_NAME} box"
BOX_DROP_IN_DIRECTORY = f"/etc/systemd/system/{BOX_UNIT_NAME}.d"
BOX_DROP_IN_PATH = BOX_DROP_IN_DIRECTORY + "/app-url.conf"
SHARE_PATH = "/srv/internkim-rig"
MESSENGER_PROBE_SOURCE = Path(__file__).resolve().parent / "native_install_messenger.py"
STATE_DIRECTORY = "/var/lib/internkim"
INSTALLED_COMPANY_MARKER_PATH = STATE_DIRECTORY + "/box/company"
CONFIGURATION_DIRECTORY = "/etc/internkim"
# Where anything asks whether a service is up, and which of those answers
# carries the revision the running process reports. Only the admin gateway's
# does: blueclaw's health body names its database, its language model and its
# protocol identity and no revision at all, which is why an upgrade cannot be
# judged from port 8080. `tools/tests/test_native_install_rig.py` reads the Go
# constants and fails when these drift from them.
#
# The relay's /_readiness answers for its own process only (buzz #7341): it
# opens no port until its database, migrations and Redis are up, so an answer
# means a booted relay, and it stays 200 through a later database outage. The
# dependency health it used to fold in moved to /_status on the health port,
# 3001, which always answers 200 with the diagnostics in its body. What this
# probe can tell is that the messenger came up; whether it stores a message is
# the member round trip's question.
MESSENGER_READINESS = (3000, "/_readiness")
AGENT_HEALTH = (8080, "/admin/api/health")
ADMIN_GATEWAY_HEALTH = (18080, "/admin/api/health")
AGENT_ROSTER = (18080, "/admin/api/health/roster")
READINESS_PROBES = (MESSENGER_READINESS, AGENT_HEALTH, ADMIN_GATEWAY_HEALTH, AGENT_ROSTER)
REVISION_PROBE = ADMIN_GATEWAY_HEALTH

# The bridge every message a person sends passes through on its way to the
# messenger. It is not in READINESS_PROBES because nothing else in step 5 waits
# on it; the member round trip does, because a call that reaches it before it
# listens is answered `did not answer` and says nothing about the product.
MESSENGER_BRIDGE = (18090, "/healthz")

BACKUP_SERVICE_NAME = "internkim-backup"
BACKUP_UNIT_NAME = BACKUP_SERVICE_NAME + ".service"
BACKUP_TIMER_NAME = BACKUP_SERVICE_NAME + ".timer"
SNAPSHOT_SERVICE_NAME = "internkim-snapshot"
TAKE_OVER_SERVICE_NAME = "internkim-take-over"
TAKE_OVER_UNIT_NAME = TAKE_OVER_SERVICE_NAME + ".service"
LIVE_DATABASE_SERVICE_NAME = "internkim-postgres-live"
STATIC_UNIT_NAMES = (
    BACKUP_UNIT_NAME,
    SNAPSHOT_SERVICE_NAME + ".service",
    TAKE_OVER_UNIT_NAME,
    LIVE_DATABASE_SERVICE_NAME + ".service",
)
BACKUPS_DIRECTORY = "/var/lib/internkim-backups"
DATABASE_USER = "internkim-postgres"
DATA_SERVICE_PATH = "/usr/lib/internkim/data-service"
DATABASE_DATA_DIRECTORY = "/var/lib/internkim-postgres"
GUEST_SCRIPT_PREAMBLE = (
    "set -o pipefail\n"
    f"export PATH=\"$(sed -n 's/^programs=\"\\(.*\\)\"$/\\1/p' {DATA_SERVICE_PATH} 2>/dev/null):$PATH\"\n"
)
REPOSITORY_LISTING_COMMAND = (
    "ls /etc/apt/sources.list.d /etc/apt/preferences.d /etc/yum.repos.d /usr/share/keyrings 2>/dev/null "
    "| grep -i -e postgresql -e internkim; grep -n internkim /etc/pacman.conf; true"
)
RETIRED_MEMORY_STORE_COMMAND = (
    f"runuser -u {DATABASE_USER} -- {DATA_SERVICE_PATH} psql --dbname blueclaw --tuples-only --no-align --command "
    "\"select coalesce(string_agg(name, ' '), '') from (select extname as name from pg_extension where extname = 'vector' "
    "union all select tablename from pg_tables where schemaname = 'public' and tablename like 'memory\\_%') retired\""
)


def expected_enablement(unit_name):
    return "static" if unit_name in STATIC_UNIT_NAMES else "enabled"


# The package's one configuration file dpkg protects, and the file every unit
# waits on. Section 5 of the plan makes runtime.json an optional override the
# package does not ship, so editing that would say nothing about whether dpkg
# preserved an operator's work.
CONFFILE_PATH = "/etc/internkim/company-host.env"
CARRIED_FONT_PATH = "/usr/share/fonts/truetype/internkim/NanumGothic.ttf"
CONFFILE_EDIT = "# edited-by-the-rig"
COMPANY_CONDITION_PATH = "/var/lib/internkim/current/host.env"

# Where GitHub answers for a repository's latest release, and the list each
# release carries of its files' checksums.
RELEASE_DOWNLOAD_PATH = "releases/latest/download"
CHECKSUMS_NAME = "SHA256SUMS"
INSTALL_SCRIPT_PATH = REPOSITORY_ROOT / "web" / "static" / "install.sh"


class RigFailure(Exception):
    pass


def run(arguments, environment=None, **keywords):
    """`environment` adds to this process's environment rather than replacing it,
    which is what `monkeys run` does when it hands a command a secret."""
    if environment is not None:
        keywords["env"] = {**os.environ, **environment}
    return subprocess.run(arguments, capture_output=True, text=True, **keywords)


def checked(arguments, **keywords):
    completed = run(arguments, **keywords)
    if completed.returncode != 0:
        raise RigFailure(f"{' '.join(arguments)} failed: {completed.stderr.strip() or completed.stdout.strip()}")
    return completed


def read_archive_member(archive_path, wanted_name):
    data = Path(archive_path).read_bytes()
    if not data.startswith(b"!<arch>\n"):
        raise RigFailure(f"{archive_path} is not an ar archive, so it is not a .deb")
    offset = 8
    while offset + 60 <= len(data):
        header = data[offset : offset + 60]
        name = header[0:16].decode("ascii", "replace").strip().rstrip("/")
        size = int(header[48:58].decode("ascii", "replace").strip())
        body = data[offset + 60 : offset + 60 + size]
        if name == wanted_name or name.startswith(wanted_name + "."):
            return name, body
        offset += 60 + size + size % 2
    return None, None


def write_archive(destination, members):
    with Path(destination).open("wb") as archive:
        archive.write(b"!<arch>\n")
        for name, payload in members:
            archive.write(
                f"{name:<16}{0:<12}{0:<6}{0:<6}{'100644':<8}{len(payload):<10}".encode("ascii") + b"`\n"
            )
            archive.write(payload)
            if len(payload) % 2:
                archive.write(b"\n")


def release_version_of(package_version):
    completed = subprocess.run(
        [str(INTERNKIM_PATH), "release", "version", "--of", package_version], capture_output=True, text=True
    )
    if completed.returncode != 0:
        raise RigFailure(f"internkim does not read {package_version} as a host version: {completed.stderr.strip()}")
    return completed.stdout.strip()


def package_fields(package_path):
    _, control_archive = read_archive_member(package_path, "control.tar")
    if control_archive is None:
        raise RigFailure(f"{package_path} carries no control member")
    with tarfile.open(fileobj=io.BytesIO(control_archive), mode="r:*") as archive:
        for member in archive.getmembers():
            if Path(member.name).name != "control":
                continue
            return parse_control_paragraph(archive.extractfile(member).read().decode())
    raise RigFailure(f"{package_path} carries no control file")


def dependency_names(depends_field):
    """The names apt can be asked to install, out of a Depends: line.

    A version constraint is dropped and the first alternative of an `a | b`
    clause is taken, which is the one a Debian machine installs by default.

    A name bounded from both sides, as `libc6 (>= 2.35), libc6 (<< 3)` would be,
    names one package twice; apt is asked for it once.
    """
    names = []
    for clause in depends_field.replace("\n", " ").split(","):
        first = clause.split("|")[0].split()
        if first and first[0] not in names:
            names.append(first[0])
    return names


def dependency_alternatives(depends_field):
    clauses = []
    for clause in depends_field.replace("\n", " ").split(","):
        names = [alternative.split()[0] for alternative in clause.split("|") if alternative.split()]
        if names and names not in clauses:
            clauses.append(names)
    return clauses


CANDIDATE_CHOICE_COMMAND = r"""
for clause in %s; do
  chosen=""
  for name in $(printf '%%s' "$clause" | tr '|' ' '); do
    candidate="$(apt-cache policy "$name" 2>/dev/null | sed -n 's/^ *Candidate: //p')"
    case "$candidate" in ""|"(none)") ;; *) chosen="$name"; break ;; esac
  done
  printf '%%s\n' "${chosen:-${clause%%%%|*}}"
done
"""


def parse_control_paragraph(text):
    fields = {}
    name = None
    for line in text.splitlines():
        if not line.strip():
            continue
        if line[0].isspace() and name:
            fields[name] += "\n " + line.strip()
            continue
        name, _, value = line.partition(":")
        fields[name.strip()] = value.strip()
    return fields


def asset_name(suffix):
    """The name `internkim release packages` gives this architecture's package of one format.

    install.sh asks a release for the same name; `tools/tests/test_native_install_rig.py`
    holds this to the Go declaration.
    """
    return f"{PACKAGE_NAME}-{ARCHITECTURE}{suffix}"


def write_release_directory(directory, package_path, suffix=".deb"):
    """A directory shaped like the one `internkim release packages` writes, holding one package."""
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    name = asset_name(suffix)
    shutil.copyfile(package_path, directory / name)
    checksum = hashlib.sha256((directory / name).read_bytes()).hexdigest()
    (directory / CHECKSUMS_NAME).write_text(f"{checksum}  {name}\n")
    return directory


def box_drop_in(app_url):
    """What an administrator whose company signs in at `app_url` puts beside the box unit."""
    return f"[Service]\nExecStart=\nExecStart={BOX_COMMAND} --app-url {app_url}\n"


def application_url_at(address, port):
    return f"http://{address}:{port}"


class Release:
    """A GitHub release's download directory, served to the guest over HTTP.

    `internkim release packages` writes the directory a release is uploaded
    from: each package under its asset name and their SHA256SUMS. The rig serves
    that directory where GitHub serves releases/latest/download and puts
    install.sh beside it, so the guest runs the published line with one
    address substituted and nothing else. An older release directory that
    carries its own install.sh is served with that one, the line it was
    installed with when it was current.
    """

    def __init__(self, directory):
        self.directory = Path(directory)
        self.download_directory = self.directory / RELEASE_DOWNLOAD_PATH
        self.server = None
        self.port = None

    def publish(self, release_directory):
        """Make the packages `release_directory`'s SHA256SUMS lists the latest release.

        The packages are linked rather than copied, because a release is six
        files of about 300 MB; `replace` swaps a link for a file of its own, so
        a tampering never writes through to the build.
        """
        release_directory = Path(release_directory).resolve()
        shutil.rmtree(self.download_directory, ignore_errors=True)
        self.download_directory.mkdir(parents=True)
        listed = (release_directory / CHECKSUMS_NAME).read_text()
        for line in listed.splitlines():
            name = line.split()[1]
            (self.download_directory / name).symlink_to(release_directory / name)
        (self.download_directory / CHECKSUMS_NAME).write_text(listed)
        carried_script = release_directory / "install.sh"
        shutil.copyfile(carried_script if carried_script.is_file() else INSTALL_SCRIPT_PATH, self.directory / "install.sh")

    def replace(self, name, contents):
        """Serve `contents` as `name` and return what puts the published file back."""
        path = self.download_directory / name
        target = os.readlink(path) if path.is_symlink() else None
        original = None if target else path.read_bytes()
        path.unlink()
        path.write_bytes(contents)

        def restore():
            path.unlink()
            if target:
                path.symlink_to(target)
            else:
                path.write_bytes(original)

        return restore

    def published(self, name):
        return (self.download_directory / name).read_bytes()

    def download_url(self, host):
        return f"http://{host}:{self.port}/{RELEASE_DOWNLOAD_PATH}"

    def install_line(self, host, app_url, arguments=""):
        """The published one line, with the release address pointed at this Mac, after the box is given its app."""
        return (
            f"set -eu\nmkdir -p {BOX_DROP_IN_DIRECTORY}\n"
            f"cat > {BOX_DROP_IN_PATH} <<'DROP_IN'\n{box_drop_in(app_url)}DROP_IN\n"
            f"export INTERNKIM_INSTALL_RELEASE_URL={self.download_url(host)}\n"
            f"curl -fsSL http://{host}:{self.port}/install.sh | sh -s -- host {arguments}\n"
        )

    def serve(self):
        import http.server
        import threading

        class QuietHandler(http.server.SimpleHTTPRequestHandler):
            def log_message(self, format, *arguments):
                pass

        handler = functools.partial(QuietHandler, directory=str(self.directory))
        self.server = http.server.ThreadingHTTPServer(("0.0.0.0", 0), handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self.port

    def stop(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None


def build_stand_in_package(directory, version, revision):
    """A package shaped like the one §2 of the plan describes, and nothing like its contents.

    It exists so the rig's own assertions can be run today. It carries the
    shapes the assertions read — a setuid helper, a conffile, a file where the
    Hangul face goes, two units with readiness endpoints, a postinst that
    creates the state tree, a postrm that keeps it — and none of the product.
    """
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    package_path = directory / f"{PACKAGE_NAME}_{version}_{ARCHITECTURE}.deb"

    control_fields = "\n".join(
        [
            f"Package: {PACKAGE_NAME}",
            f"Version: {version}",
            f"Architecture: {ARCHITECTURE}",
            "Maintainer: InternKim <nobody@invalid.internkim.test>",
            "Section: admin",
            "Priority: optional",
            "Depends: ca-certificates",
            "Description: stand-in for the company host package",
            " Built by tools/test-native-install so the rig can be exercised before",
            " the real package exists. It is not the product.",
        ]
    ) + "\n"

    health_server = STAND_IN_HEALTH_SERVER.replace("@REVISION@", revision)

    data_entries = [
        ("./usr/bin/internkim", 0o755, f"#!/bin/sh\necho {version}\n".encode()),
        ("./usr/lib/internkim/blueclaw-posix-helper", 0o4755, b"#!/bin/sh\nexit 0\n"),
        ("./usr/lib/internkim/health-server", 0o755, health_server.encode()),
        (f".{CONFFILE_PATH}", 0o644, b"# the stand-in's one conffile\n"),
        (f".{CARRIED_FONT_PATH}", 0o644, b"the stand-in carries no face, only its path\n"),
        (
            "./lib/systemd/system/internkim-admind.service",
            0o644,
            stand_in_unit("internkim-admind", *ADMIN_GATEWAY_HEALTH, AGENT_ROSTER[1]).encode(),
        ),
        (
            "./lib/systemd/system/buzz-relay.service",
            0o644,
            stand_in_unit("buzz-relay", *MESSENGER_READINESS).encode(),
        ),
    ]

    directories = []
    for name, _, _ in data_entries:
        parent = posixpath.dirname(name)
        while parent not in (".", "/", "") and parent not in directories:
            directories.append(parent)
            parent = posixpath.dirname(parent)

    data_archive = io.BytesIO()
    with tarfile.open(fileobj=data_archive, mode="w:gz") as archive:
        for name in sorted(directories):
            information = tarfile.TarInfo(name)
            information.type = tarfile.DIRTYPE
            information.mode = 0o755
            information.mtime = 0
            information.uname = "root"
            information.gname = "root"
            archive.addfile(information)
        for name, mode, payload in data_entries:
            information = tarfile.TarInfo(name)
            information.size = len(payload)
            information.mode = mode
            information.mtime = 0
            information.uname = "root"
            information.gname = "root"
            archive.addfile(information, io.BytesIO(payload))

    control_entries = [
        ("./control", 0o644, control_fields.encode()),
        ("./conffiles", 0o644, f"{CONFFILE_PATH}\n".encode()),
        ("./postinst", 0o755, STAND_IN_POSTINST.encode()),
        ("./prerm", 0o755, STAND_IN_PRERM.encode()),
        ("./postrm", 0o755, STAND_IN_POSTRM.encode()),
    ]
    control_archive = io.BytesIO()
    with tarfile.open(fileobj=control_archive, mode="w:gz") as archive:
        for name, mode, payload in control_entries:
            information = tarfile.TarInfo(name)
            information.size = len(payload)
            information.mode = mode
            information.mtime = 0
            archive.addfile(information, io.BytesIO(payload))

    write_archive(
        package_path,
        [
            ("debian-binary", b"2.0\n"),
            ("control.tar.gz", control_archive.getvalue()),
            ("data.tar.gz", data_archive.getvalue()),
        ],
    )
    return package_path


def stand_in_unit(name, port, *paths):
    """A unit shaped like the package's: it declines to start until a company exists.

    The real units carry ConditionPathExists over a file `internkim install`
    writes, so after an install every one of them is inactive. A stand-in
    without that condition would let the rig assert something no real package
    does.
    """
    return "\n".join(
        [
            "[Unit]",
            f"Description={name} (install rig stand-in)",
            "After=network.target",
            f"ConditionPathExists={COMPANY_CONDITION_PATH}",
            "",
            "[Service]",
            "Type=simple",
            f"ExecStart=/usr/lib/internkim/health-server {port} {' '.join(paths)}",
            "Restart=on-failure",
            "",
            "[Install]",
            "WantedBy=multi-user.target",
            "",
        ]
    )


STAND_IN_HEALTH_SERVER = """#!/usr/bin/python3
import http.server
import json
import sys
import time

port = int(sys.argv[1])
paths = sys.argv[2:]
started_at = time.time()


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in paths:
            self.send_response(404)
            self.end_headers()
            return
        body = json.dumps(
            {"status": "ok", "gitRevision": "@REVISION@", "startedAt": started_at}
        ).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *arguments):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
"""


STAND_IN_POSTINST = f"""#!/bin/sh
set -e
if [ "$1" = configure ]; then
  install -d -m 0700 -o root -g root {STATE_DIRECTORY}
  install -d -m 0700 -o root -g root {STATE_DIRECTORY}/companies
  systemctl daemon-reload
  systemctl enable buzz-relay.service internkim-admind.service
  systemctl start buzz-relay.service internkim-admind.service || true
fi
exit 0
"""


STAND_IN_PRERM = """#!/bin/sh
set -e
if [ "$1" = remove ] || [ "$1" = deconfigure ]; then
  systemctl disable --now internkim-admind.service buzz-relay.service || true
fi
exit 0
"""


STAND_IN_POSTRM = f"""#!/bin/sh
set -e
if [ "$1" = remove ] || [ "$1" = purge ]; then
  systemctl daemon-reload || true
fi
if [ "$1" = purge ]; then
  rm -rf {CONFIGURATION_DIRECTORY}
  if [ -d {STATE_DIRECTORY} ]; then
    echo "Your company is still at {STATE_DIRECTORY}. Removing it loses the keys that sign"
    echo "messages under your people's names, and nothing can recover them."
    echo "Delete it with: sudo rm -rf {STATE_DIRECTORY}"
  fi
fi
exit 0
"""


RIG_NETWORK_NAME = "internkim-rig"


def wait_with_kqueue(process_id):
    watch = select.kevent(
        process_id,
        filter=select.KQ_FILTER_PROC,
        flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT,
        fflags=select.KQ_NOTE_EXIT,
    )
    try:
        select.kqueue().control([watch], 1)
    except ProcessLookupError:
        return


def wait_with_pidfd(process_id):
    try:
        descriptor = os.pidfd_open(process_id)
    except ProcessLookupError:
        return
    try:
        select.select([descriptor], [], [])
    finally:
        os.close(descriptor)


def state_of(listed_container):
    """The state `container ls --format json` gives a container: a string in earlier releases, {"state": ...} in 1.7.1."""
    status = listed_container.get("status", "unknown")
    return status.get("state", "unknown") if isinstance(status, dict) else status


def listed_state(binary, name, run_command):
    """What `container ls` says of the guest, or None when it lists no such guest."""
    completed = run_command([binary, "ls", "-a", "--format", "json"])
    if completed.returncode != 0 or not completed.stdout.strip():
        return None
    try:
        listed = json.loads(completed.stdout)
    except json.JSONDecodeError:
        return None
    for existing in listed:
        if existing.get("configuration", {}).get("id") == name:
            return state_of(existing)
    return None


def inspected_state(binary, name, run_command):
    """What `docker inspect` says of the guest, or None when Docker holds no such guest."""
    completed = run_command([binary, "inspect", "--format", "{{.State.Status}}", name])
    return completed.stdout.strip() if completed.returncode == 0 else None


def container_create_flags(machine):
    return [
        "--cap-add", "CAP_SYS_TIME",
        "--cap-add", "CAP_NET_ADMIN",
        *([] if machine.uses_runtime_kernel else ["--kernel", str(machine.kernel_image_path)]),
        "--platform", "linux/" + ARCHITECTURE,
    ]


def docker_create_flags(machine):
    """systemd runs as PID 1 of a privileged container with a cgroup tree of its own, and halts on SIGRTMIN+3."""
    return [
        "--privileged",
        "--cgroupns", "private",
        "--network", RIG_NETWORK_NAME,
        "--stop-signal", "SIGRTMIN+3",
        "--platform", "linux/" + ARCHITECTURE,
    ]


def preflight_container(machine, run_command):
    if not machine.uses_runtime_kernel and not machine.kernel_image_path.exists():
        raise RigFailure(f"{machine.kernel_image_path} is missing; run `make prepare-container-kernel`")


def preflight_docker(machine, run_command):
    """The guests share a bridge network of the rig's own, made by whichever guest comes first."""
    inspect = [machine.container_binary, "network", "inspect", RIG_NETWORK_NAME]
    if run_command(inspect).returncode == 0:
        return
    created = run_command([machine.container_binary, "network", "create", RIG_NETWORK_NAME])
    if created.returncode != 0 and run_command(inspect).returncode != 0:
        raise RigFailure(f"docker could not create the rig's network {RIG_NETWORK_NAME}: {created.stderr.strip()}")


def macos_cache_directory(environment, home):
    return home / "Library" / "Caches"


def xdg_cache_directory(environment, home):
    return Path(environment.get("XDG_CACHE_HOME") or home / ".cache")


@dataclass(frozen=True)
class GuestRuntime:
    """What differs between Apple's `container` on macOS and Docker on Linux; everything else a guest does is the same command."""

    binary: str
    create_flags: Callable
    preflight: Callable
    read_state: Callable
    stopped_state: str
    wait_until_gone: Callable
    cache_directory: Callable


CONTAINER_RUNTIME = GuestRuntime(
    binary="container",
    create_flags=container_create_flags,
    preflight=preflight_container,
    read_state=listed_state,
    stopped_state="stopped",
    wait_until_gone=wait_with_kqueue,
    cache_directory=macos_cache_directory,
)
DOCKER_RUNTIME = GuestRuntime(
    binary="docker",
    create_flags=docker_create_flags,
    preflight=preflight_docker,
    read_state=inspected_state,
    stopped_state="exited",
    wait_until_gone=wait_with_pidfd,
    cache_directory=xdg_cache_directory,
)
GUEST_RUNTIMES = {"darwin": CONTAINER_RUNTIME, "linux": DOCKER_RUNTIME}


def guest_runtime_for(platform_name):
    if platform_name not in GUEST_RUNTIMES:
        raise SystemExit(f"the rig runs its guests under `container` on macOS or Docker on Linux, and this is {platform_name}")
    return GUEST_RUNTIMES[platform_name]


GUEST_RUNTIME = guest_runtime_for(sys.platform)
RIG_CACHE_ROOT = GUEST_RUNTIME.cache_directory(os.environ, Path.home()) / "internkim-rig"
PACKAGE_CACHE_ROOT = RIG_CACHE_ROOT / "packages"
DOWNLOAD_CACHE_DIRECTORY = RIG_CACHE_ROOT / "downloads"
DOWNLOAD_CACHE_USE_MARKER = ".last-used"
GUEST_DOWNLOAD_CACHE_PATH = "/var/cache/internkim"
GUEST_DOWNLOAD_CACHE_MOUNT_PATH = "/var/cache/internkim-rig-downloads"
GUEST_SHARED_DOWNLOAD_CACHES = ("uv", "python")
GUEST_DOWNLOAD_CACHE_LINK = "".join(
    f"mkdir -p {GUEST_DOWNLOAD_CACHE_PATH} {GUEST_DOWNLOAD_CACHE_MOUNT_PATH}/{name}\n"
    f"ln -sfn {GUEST_DOWNLOAD_CACHE_MOUNT_PATH}/{name} {GUEST_DOWNLOAD_CACHE_PATH}/{name}\n"
    for name in GUEST_SHARED_DOWNLOAD_CACHES
)
PACKAGE_CACHE_LIMIT_BYTES = 4 * 1024**3
PACKAGE_CACHE_LONGEST_AGE_SECONDS = 30 * 24 * 3600
PACKAGE_CACHE_STRAY_AGE_SECONDS = 24 * 3600
GUEST_PACKAGE_CACHE_PATH = "/var/cache/internkim-rig-packages"
GUEST_PACKAGE_HOOK_PATH = "/usr/local/sbin/internkim-rig-packages"
GUEST_DNF_CACHES = ("libdnf5", "dnf")
GUEST_PACKAGE_HOOK = f"""#!/bin/sh
kept={GUEST_PACKAGE_CACHE_PATH}
[ -d "$kept" ] || exit 0
mkdir -p "$kept/archives" "$kept/lists"
copy() {{
  mkdir -p "$2"
  for file in "$1"/*; do
    [ -f "$file" ] || continue
    name="${{file##*/}}"
    [ "$name" = lock ] && continue
    if [ "$3" = new ] && [ -e "$2/$name" ]; then continue; fi
    cp $4 "$file" "$2/$name.partial.$$" && mv "$2/$name.partial.$$" "$2/$name"
  done
}}
copy_tree() {{
  [ -d "$1" ] || return 0
  (cd "$1" && find . -type f ! -name '*.partial.*' ! -name '*.lock') | while IFS= read -r file; do
    target="$2/$file"
    if [ -e "$target" ] && {{ [ "$3" = new ] || [ ! "$1/$file" -nt "$target" ]; }}; then continue; fi
    mkdir -p "${{target%/*}}"
    cp -p "$1/$file" "$target.partial.$$" && mv "$target.partial.$$" "$target"
  done
}}
case "$1" in
  seed) copy "$kept/archives" /var/cache/apt/archives new ;;
  keep) copy /var/cache/apt/archives "$kept/archives" new ;;
  seed-lists) ls /var/lib/apt/lists/*Release >/dev/null 2>&1 || copy "$kept/lists" /var/lib/apt/lists all -p ;;
  keep-lists) copy /var/lib/apt/lists "$kept/lists" all -p ;;
  seed-dnf) for cache in {" ".join(GUEST_DNF_CACHES)}; do copy_tree "$kept/$cache" "/var/cache/$cache" new; done ;;
  keep-dnf) for cache in {" ".join(GUEST_DNF_CACHES)}; do copy_tree "/var/cache/$cache" "$kept/$cache" newer; done ;;
esac
exit 0
"""
GUEST_PACKAGE_HOOKS = (
    f'APT::Update::Post-Invoke {{ "{GUEST_PACKAGE_HOOK_PATH} keep-lists"; "{GUEST_PACKAGE_HOOK_PATH} seed"; }};\n'
    f'DPkg::Pre-Invoke {{ "{GUEST_PACKAGE_HOOK_PATH} keep"; }};\n'
)
GUEST_PACKAGE_HOOKS_PATH = "/etc/apt/apt.conf.d/zz-internkim-rig-packages"
GUEST_DNF_PATH = "/usr/bin/dnf"
GUEST_DNF_WRAPPER_PATH = "/usr/local/sbin/dnf"
GUEST_DNF_WRAPPER = f"""#!/bin/sh
{GUEST_DNF_PATH} "$@"
status=$?
{GUEST_PACKAGE_HOOK_PATH} keep-dnf
exit $status
"""
GUEST_PACKAGE_SETUP = "\n".join(
    [
        f"cat > {GUEST_PACKAGE_HOOK_PATH} <<'EOF'\n{GUEST_PACKAGE_HOOK}EOF",
        f"chmod 0755 {GUEST_PACKAGE_HOOK_PATH}",
        "if [ -d /etc/apt/apt.conf.d ]; then",
        f"  printf '%s' '{GUEST_PACKAGE_HOOKS}' > {GUEST_PACKAGE_HOOKS_PATH}",
        f"  {GUEST_PACKAGE_HOOK_PATH} seed-lists",
        "fi",
        f"if [ -x {GUEST_DNF_PATH} ]; then",
        "  sed -i '/^\\[main\\]/a keepcache=True' /etc/dnf/dnf.conf",
        f"  cat > {GUEST_DNF_WRAPPER_PATH} <<'EOF'\n{GUEST_DNF_WRAPPER}EOF",
        f"  chmod 0755 {GUEST_DNF_WRAPPER_PATH}",
        f"  {GUEST_PACKAGE_HOOK_PATH} seed-dnf",
        "fi",
        "",
    ]
)


def package_cache_for(image):
    return PACKAGE_CACHE_ROOT / f"{re.sub(r'[^A-Za-z0-9.-]+', '-', image)}-{ARCHITECTURE}"


PACKAGE_SUFFIXES = (".deb", ".rpm")


def prune_package_cache(directory, now=None, limit_bytes=PACKAGE_CACHE_LIMIT_BYTES):
    """Bound the Mac's copy of the guests' packages: nothing older than thirty days, nothing past the limit, oldest first, and no repository metadata its index no longer names."""
    now = time.time() if now is None else now
    (directory / "archives").mkdir(parents=True, exist_ok=True)
    (directory / "lists").mkdir(exist_ok=True)
    unnamed = set(unindexed_metadata(directory))
    kept = []
    for path in [path for path in directory.rglob("*") if path.is_file()]:
        age = now - path.stat().st_mtime
        is_stray = ".partial." in path.name and age > PACKAGE_CACHE_STRAY_AGE_SECONDS
        is_package = path.suffix in PACKAGE_SUFFIXES
        if is_stray or path in unnamed or (is_package and age > PACKAGE_CACHE_LONGEST_AGE_SECONDS):
            path.unlink()
        elif is_package:
            kept.append(path)
    kept.sort(key=lambda path: path.stat().st_mtime, reverse=True)
    total = 0
    for path in kept:
        total += path.stat().st_size
        if total > limit_bytes:
            path.unlink()


def unindexed_metadata(directory):
    """dnf names each metadata file by its checksum, so a refreshed repository leaves the old files behind unless they are dropped once repomd.xml stops naming them."""
    for index in directory.rglob("repodata/repomd.xml"):
        named = set(re.findall(r'href="repodata/([^"]+)"', index.read_text(errors="replace")))
        for path in index.parent.iterdir():
            if path.is_file() and path.name != index.name and path.name not in named and ".partial." not in path.name:
                yield path


def prune_download_cache(directory, now=None, limit_bytes=PACKAGE_CACHE_LIMIT_BYTES):
    """Bound what the guests' install step kept by the package cache's rules, as one whole: uv indexes its own cache, so dropping files one by one would leave it pointing at nothing."""
    now = time.time() if now is None else now
    marker = directory / DOWNLOAD_CACHE_USE_MARKER
    is_unused = marker.exists() and now - marker.stat().st_mtime > PACKAGE_CACHE_LONGEST_AGE_SECONDS
    if directory.exists() and (is_unused or size_of(directory) > limit_bytes):
        shutil.rmtree(directory)
    directory.mkdir(parents=True, exist_ok=True)
    marker.touch()
    os.utime(marker, (now, now))


def size_of(directory):
    return sum((Path(root) / name).lstat().st_size for root, _, names in os.walk(directory) for name in names)


BOOTSTRAP_SCRIPT = "\n".join(
    [
        "set -eu",
        "export DEBIAN_FRONTEND=noninteractive",
        "if [ ! -x /lib/systemd/systemd ]; then",
        "  for attempt in 1 2 3; do",
        "    apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv curl ca-certificates && break",
        "    sleep $((attempt * 3))",
        "  done",
        "fi",
        "if [ -L /etc/resolv.conf ]; then cp /etc/resolv.conf /etc/resolv.conf.static && rm /etc/resolv.conf && mv /etc/resolv.conf.static /etc/resolv.conf; fi",
        # The Debian container image ships a policy-rc.d that denies every service
        # action, so that building an image starts no daemon. A machine has no such
        # file, and leaving it here makes `deb-systemd-invoke stop` in the package's
        # prerm quietly do nothing while the rig reads the result as the package's
        # own behaviour.
        "rm -f /usr/sbin/policy-rc.d",
        "ln -sf /dev/null /etc/systemd/system/systemd-resolved.service",
        "exec /lib/systemd/systemd",
    ]
)

PRESEEDED_PACKAGES = ("systemd", "systemd-sysv", "curl", "ca-certificates")


def box_lease(box_name, container_binary):
    return subprocess.Popen(
        [sys.executable, str(BOX_LEASE_PATH), str(os.getpid()), box_name, container_binary],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


class Machine:
    """One disposable guest of a Debian or Ubuntu release, created and destroyed by this rig alone."""

    def __init__(
        self,
        name,
        share_directory,
        container_binary=None,
        kernel_image_path=KERNEL_IMAGE_PATH,
        distribution=DEFAULT_DISTRIBUTION,
        image=None,
        bootstrap_script=BOOTSTRAP_SCRIPT,
        package_cache_directory=None,
        download_cache_directory=None,
        runtime=GUEST_RUNTIME,
    ):
        self.name = name
        self.runtime = runtime
        self.image = image or DISTRIBUTIONS[distribution]
        self.bootstrap_script = bootstrap_script
        self.package_cache_directory = Path(package_cache_directory or package_cache_for(self.image))
        self.download_cache_directory = Path(download_cache_directory or DOWNLOAD_CACHE_DIRECTORY)
        self.share_directory = Path(share_directory)
        self.container_binary = container_binary or runtime.binary
        self.uses_runtime_kernel = str(kernel_image_path) == RUNTIME_KERNEL
        self.kernel_image_path = Path(kernel_image_path)
        self.created = False
        self.lease = None

    def preflight(self):
        if shutil.which(self.container_binary) is None:
            raise RigFailure(f"the `{self.container_binary}` CLI is not on PATH; this rig runs its guests with it")
        self.runtime.preflight(self, run)
        if self.runtime.read_state(self.container_binary, self.name, run) is not None:
            raise RigFailure(f"a container named {self.name} already exists; the rig refuses to adopt one it did not create")

    # The smallest appliance is the 4 GB CM5, so the guest gets what that box has:
    # step 5 has PostgreSQL, Redis, an S3 server, the messenger and the agent resident
    # at once, and a rig with more memory than the product would not be measuring it.
    def create(self, cpu_count=4, memory_mebibytes=4096):
        prune_package_cache(self.package_cache_directory)
        prune_download_cache(self.download_cache_directory)
        checked(
            [
                self.container_binary, "create",
                "--name", self.name,
                "--cpus", str(cpu_count),
                "--memory", f"{memory_mebibytes}M",
                "--tmpfs", "/run",
                "--tmpfs", "/run/lock",
                *self.runtime.create_flags(self),
                "--volume", f"{self.share_directory}:{SHARE_PATH}",
                "--volume", f"{self.package_cache_directory}:{GUEST_PACKAGE_CACHE_PATH}",
                "--volume", f"{self.download_cache_directory}:{GUEST_DOWNLOAD_CACHE_MOUNT_PATH}",
                self.image,
                "sh", "-c", (ROSETTA_BOOTSTRAP if ARCHITECTURE == "amd64" else "") + GUEST_DOWNLOAD_CACHE_LINK + GUEST_PACKAGE_SETUP + self.bootstrap_script,
            ]
        )
        self.created = True
        self.lease = box_lease(self.name, self.container_binary)
        checked([self.container_binary, "start", self.name])

    def wait_until_running(self, timeout_seconds=300):
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            completed = self.shell("systemctl is-system-running 2>/dev/null || true")
            if completed.stdout.strip() in ("running", "degraded"):
                return completed.stdout.strip()
            time.sleep(3)
        raise RigFailure(
            f"{self.name} did not reach a running systemd within {timeout_seconds}s: {self.boot_stage()}\n"
            f"its state: {self.container_state()}\n"
            f"the last of its console:\n{self.console_tail()}"
        )

    def boot_stage(self):
        first_process = self.shell("cat /proc/1/comm 2>/dev/null").stdout.strip()
        if first_process == "systemd":
            return f"systemd started and says {self.shell('systemctl is-system-running 2>&1').stdout.strip() or 'nothing'}"
        return f"its bootstrap was still running as PID 1 ({first_process or 'unreadable'}) and had not started systemd"

    def container_state(self):
        return self.runtime.read_state(self.container_binary, self.name, run) or "not listed"

    def console_tail(self, line_count=40):
        completed = run([self.container_binary, "logs", self.name])
        return "\n".join(completed.stdout.strip().splitlines()[-line_count:]) or completed.stderr.strip()

    def shell(self, script, timeout_seconds=900):
        script_path = self.share_directory / "scripts" / f"step-{hashlib.sha256(script.encode()).hexdigest()[:16]}.sh"
        script_path.parent.mkdir(parents=True, exist_ok=True)
        script_path.write_text(GUEST_SCRIPT_PREAMBLE + script)
        try:
            return subprocess.run(
                [self.container_binary, "exec", self.name, "bash", f"{SHARE_PATH}/scripts/{script_path.name}"],
                capture_output=True,
                text=True,
                timeout=timeout_seconds,
            )
        except subprocess.TimeoutExpired as expired:
            # A raw TimeoutExpired escapes the driver's own handling and leaves
            # the guest and its several gigabytes behind. A RigFailure is what
            # the driver knows how to clean up after.
            raise RigFailure(
                f"the guest did not answer within {timeout_seconds}s: {script.strip().splitlines()[0]}"
            ) from expired

    def wait_until(self, script, is_ready, timeout_seconds=300):
        deadline = time.monotonic() + timeout_seconds
        while True:
            reading = self.shell(script)
            if is_ready(reading.stdout) or time.monotonic() > deadline:
                return reading
            time.sleep(5)

    def checked_shell(self, script, **keywords):
        completed = self.shell(script, **keywords)
        if completed.returncode != 0:
            raise RigFailure(f"in the guest: {script.strip().splitlines()[0]}\n{completed.stdout}{completed.stderr}")
        return completed

    def host_gateway(self):
        completed = self.checked_shell(
            "awk '$2 == \"00000000\" { print $3; exit }' /proc/net/route"
        )
        packed = completed.stdout.strip()
        if len(packed) != 8:
            raise RigFailure(f"the guest has no default route: {completed.stdout!r}")
        octets = [int(packed[index : index + 2], 16) for index in (6, 4, 2, 0)]
        return ".".join(str(octet) for octet in octets)

    def power_off(self):
        """The power goes, as it does when a building loses it: no shutdown runs first."""
        checked([self.container_binary, "kill", "--signal", "KILL", self.name])
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            if self.container_state() == self.runtime.stopped_state:
                return
            time.sleep(2)
        raise RigFailure(f"{self.name} did not stop after its power was cut")

    def power_on(self):
        checked([self.container_binary, "start", self.name])
        self.wait_until_running()

    def destroy(self):
        if not self.created:
            return
        run([self.container_binary, "stop", self.name])
        run([self.container_binary, "rm", "--force", self.name])
        self.created = False
        self.end_lease()

    def keep(self):
        self.end_lease()

    def end_lease(self):
        if self.lease is None:
            return
        self.lease.terminate()
        self.lease.wait()
        self.lease = None


# ------------------------------------------------------- what a person does next

CONNECTION_FILE_NAME = "internkim-host.json"
MESSENGER_DATABASE_PATH = f"{STATE_DIRECTORY}/current/secrets/buzz-database.env"
MODEL_KEY_FILE_NAME = "rig-model-key"

READINESS_COMMAND = "; ".join(
    f"printf '%s %s\\n' {port}{path} "
    f"\"$(curl -s -o /dev/null -w '%{{http_code}}' --max-time 10 http://127.0.0.1:{port}{path})\""
    for port, path in READINESS_PROBES
)


def every_probe_answered(reading):
    lines = [line for line in reading.splitlines() if line.strip()]
    return bool(lines) and all(line.split()[-1] == "200" for line in lines)


# Whether the messenger will take anything this person signs. admind derives
# each member's key and puts it in the relay's roster, once at boot and again
# whenever the directory changes, so a box seconds old has a member the
# messenger does not know yet.
RELAY_ROSTER_COMMAND = r"""
url="$(sed -n 's/^DATABASE_URL=//p' %(path)s 2>/dev/null | head -1)"
[ -n "$url" ] || { echo "roster=no-database-url"; exit 0; }
host="$(sed -n 's/^RELAY_URL=//p' %(host_path)s 2>/dev/null | head -1 | sed 's#^[a-z]*://##; s#/.*##')"
[ -n "$host" ] || { echo "roster=no-relay-url"; exit 0; }
printf 'host=%%s\n' "$host"
printf 'roster=%%s\n' "$(psql "$url" -tAc "select case when count(*) > 0 then 'yes' else 'no' end from relay_members member join communities community on community.id = member.community_id where lower(community.host) = lower('$host') and lower(member.pubkey) = lower('%(pubkey)s')" 2>&1 | tr -d ' \n')"
"""

RELAY_UNIT_NAME = "internkim-relay.service"
RELAY_REACHED_THE_GATEWAY_COMMAND = (
    "journalctl -u " + RELAY_UNIT_NAME + " --since @%(since)s --no-pager 2>/dev/null"
    " | grep -c 'gateway connected for company %(company)s' || true"
)


def wait_until_the_relay_reaches_the_gateway(machine, company_id, since, timeout_seconds=300):
    """Since `since`, a moment read off the guest's own clock, the relay said it holds the company's gateway socket."""
    reached = machine.wait_until(
        RELAY_REACHED_THE_GATEWAY_COMMAND % {"since": since, "company": company_id},
        lambda reported: reported.strip() not in ("", "0"),
        timeout_seconds=timeout_seconds,
    )
    if reached.stdout.strip() in ("", "0"):
        raise RigFailure(f"the guest's relay did not reach the gateway for company {company_id} within {timeout_seconds}s")


MESSENGER_PROBE_COMMAND = HOST_PYTHON_PATH + " " + SHARE_PATH + "/native_install_messenger.py %(action)s %(arguments)s"
LONGEST_WAIT_FOR_A_DELIVERY_SECONDS = 180


class GuestMessenger:
    """The messenger inside the guest, asked through native_install_messenger.py on the guest's own loopback."""

    def __init__(self, machine):
        self.machine = machine

    def give_the_probe(self, *companions):
        for source in (MESSENGER_PROBE_SOURCE, *companions):
            shutil.copyfile(source, self.machine.share_directory / Path(source).name)

    def ask(self, action, timeout_seconds=300, **arguments):
        completed = self.machine.shell(
            MESSENGER_PROBE_COMMAND % {"action": action, "arguments": shlex.quote(json.dumps(arguments))},
            timeout_seconds=timeout_seconds,
        )
        for line in reversed(completed.stdout.splitlines()):
            if line.startswith("{"):
                return json.loads(line)
        return {"refused": (completed.stderr.strip() or completed.stdout.strip() or "no answer")[-600:]}

    def wait_for(self, action, is_ready, timeout_seconds=LONGEST_WAIT_FOR_A_DELIVERY_SECONDS, **arguments):
        deadline = time.monotonic() + timeout_seconds
        while True:
            answer = self.ask(action, **arguments)
            if is_ready(answer) or time.monotonic() > deadline:
                return answer
            time.sleep(5)

    def wait_until_the_relay_knows(self, email):
        pubkey = self.ask("identity", email=email).get("externalID", "")
        roster = self.machine.wait_until(
            RELAY_ROSTER_COMMAND
            % {"path": MESSENGER_DATABASE_PATH, "host_path": COMPANY_CONDITION_PATH, "pubkey": pubkey or "nobody"},
            lambda reported: "roster=yes" in reported,
            timeout_seconds=600,
        )
        return pubkey, roster.stdout.strip()

# The agent answers a member only through a model. Run under
# `monkeys run OPENROUTER_API_KEY` to give the guest a key that reaches one;
# without it the guest holds a key that reaches nothing, and the agent's turn
# fails before it can answer.
RIG_MODEL_KEY = "sk-or-v1-this-rig-never-reaches-a-model-provider"


def rig_model_key():
    return os.environ.get("OPENROUTER_API_KEY") or RIG_MODEL_KEY


def capabilityd_argument(machine, flag):
    """What the installed capabilityd unit passes for one flag, read from systemd rather than from here."""
    shown = machine.shell(f"systemctl show -p ExecStart --value {CAPABILITYD_UNIT}").stdout
    words = shown.split("argv[]=", 1)[-1].split(";", 1)[0].split()
    return words[words.index(flag) + 1] if flag in words[:-1] else ""


def a_docx_saying(text):
    parts = {
        "[Content_Types].xml": (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>"
        ),
        "_rels/.rels": (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/>'
            "</Relationships>"
        ),
        "docProps/core.xml": (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>'
        ),
        "docProps/app.xml": (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>'
        ),
        "word/document.xml": (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>"
        ),
    }
    held = io.BytesIO()
    with zipfile.ZipFile(held, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, contents in parts.items():
            archive.writestr(name, contents)
    return held.getvalue()


def a_pdf_saying(text):
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    document = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(document))
        document += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    table = len(document)
    document += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    document += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    document += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n".encode()
    return document


def read_through_capabilityd(machine, file_name, content):
    """Ask the running capabilityd to read a file the way blueclaw does: the file carried, the tool on its socket."""
    workspace_path = f"/workspace/{file_name}"
    request = {
        "toolName": "document_read",
        "input": {"path": workspace_path},
        "transport": {
            "workspaceFile": {
                "workspacePath": workspace_path,
                "filename": file_name,
                "contentBase64": base64.b64encode(content).decode(),
            }
        },
    }
    request_name = f"document-read-{file_name}.json"
    (machine.share_directory / request_name).write_text(json.dumps(request))
    socket_path = capabilityd_argument(machine, "--socket")
    return machine.shell(
        f"curl -sS --max-time 120 --unix-socket {socket_path} -H 'Content-Type: application/json' "
        f"--data-binary @{SHARE_PATH}/{request_name} http://capabilityd/v1/tools/document_read/invoke",
        timeout_seconds=180,
    )


def install_the_company(machine, connection):
    """Everything a person does between downloading the file and a running box."""
    share = machine.share_directory
    (share / CONNECTION_FILE_NAME).write_text(json.dumps(connection, indent=2))
    key_path = share / MODEL_KEY_FILE_NAME
    key_path.write_text(rig_model_key() + "\n")
    try:
        return machine.shell(
            f"set -eu\n"
            f"{PACKAGE_NAME} install {SHARE_PATH}/{CONNECTION_FILE_NAME}"
            f" --model-key-file {SHARE_PATH}/{MODEL_KEY_FILE_NAME}\n",
            timeout_seconds=1800,
        )
    finally:
        key_path.unlink()


def build_identity_reported(machine):
    """What the one endpoint that carries a revision says it is running.

    An upgrade that replaces a binary without restarting the unit leaves the
    old process serving, and dpkg's version and the file's mtime both move
    anyway. This is the process's own answer.
    """
    port, path = REVISION_PROBE
    reported = machine.shell(f"curl -s --max-time 10 http://127.0.0.1:{port}{path}")
    found = {}
    for name in ("admindBuildID", "gitRevision"):
        match = re.search(r'"' + name + r'"\s*:\s*"([^"]*)"', reported.stdout)
        found[name] = match.group(1) if match else ""
    return found


def installed_units(machine, files_command=f"dpkg-query -L {PACKAGE_NAME}"):
    """The units the package manager says this package put on the machine."""
    listed = machine.shell(
        f"{files_command} 2>/dev/null"
        r" | grep -E '^/(lib|usr/lib)/systemd/system/.*\.service$' | xargs -r -n1 basename | sort -u"
    )
    return [name for name in listed.stdout.split() if name]


# ------------------------------------------------------------------- the plane

CENTRAL_TEST_UTILITIES_PATH = REPOSITORY_ROOT / "web" / "tests" / "ui" / "support" / "central-test-utils.ts"
GATEWAY_WORKER_PATH = REPOSITORY_ROOT / "workers" / "connection-gateway"
COMPANY_COMPUTER_AGENT_NAME = "company-computer"
BACKUP_BUCKET = "box_backup"
BACKUP_LISTING_PAGE = 1000
BACKUP_REMOVAL_BATCH = 100
MEMBER_SESSION_SCRIPT = REPOSITORY_ROOT / "tools" / "native-install-member-session.ts"
PASSKEY_SESSION_SCRIPT = REPOSITORY_ROOT / "web" / "scripts" / "company-key-passkey-session.ts"
MEMBER_CONVERSATION_ANSWER_SECONDS = 15
LONGEST_LINE_SECONDS = 120


class MemberConversation:
    """One member session that stays open, as a browser tab does, answering each line it is given with one JSON line.

    A line that goes unanswered for longer than a session could take ends the session, and the next line
    starts a new one, so a late answer is never read as the answer to the line after it.
    """

    def __init__(self, arguments, environment, log_path):
        self.arguments = arguments
        self.environment = {**os.environ, **environment}
        self.log_path = Path(log_path)
        self.process = None
        self.answers = None

    def start(self):
        self.answers = queue.Queue()
        with self.log_path.open("a") as log:
            self.process = subprocess.Popen(
                self.arguments,
                cwd=REPOSITORY_ROOT,
                env=self.environment,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                text=True,
                bufsize=1,
            )
        threading.Thread(target=self.read_answers, args=(self.process, self.answers), daemon=True).start()

    @staticmethod
    def read_answers(process, answers):
        for line in process.stdout:
            if line.startswith("{"):
                answers.put(json.loads(line))
        answers.put(None)

    def say(self, text):
        if self.process is None or self.process.poll() is not None:
            self.start()
        try:
            self.process.stdin.write(text + "\n")
            self.process.stdin.flush()
        except OSError as failure:
            return {"status": 0, "error": f"the member's session would not take a line: {failure}"}
        try:
            answer = self.answers.get(timeout=LONGEST_LINE_SECONDS)
        except queue.Empty:
            self.close()
            return {"status": 0, "error": f"the member's session gave no answer within {LONGEST_LINE_SECONDS}s"}
        if answer is None:
            return {"status": 0, "error": f"the member's session ended with {self.process.wait()}; {self.log_path} has what it said"}
        return answer

    def close(self):
        if self.process is None or self.process.poll() is not None:
            return
        self.process.stdin.close()
        try:
            self.process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()


MESSENGER_CREDENTIAL_KIND_SCHEMA = (
    REPOSITORY_ROOT
    / "pkg"
    / "capabilityprotocol"
    / "generated"
    / "json-schema"
    / "messenger-identity-credential-kind.schema.json"
)
HOST_SETUP_PATH = "/api/company/host-setup"
SIGN_IN_PATH = "/auth/v1/token?grant_type=password"


def messenger_credential_kind():
    """What the record calls the credential the box derives for each member.

    Read from the protocol's own schema rather than spelled here, because chatd
    and admind both take it from there and a third spelling would be the one
    that drifts.
    """
    schema = json.loads(MESSENGER_CREDENTIAL_KIND_SCHEMA.read_text())
    return schema["enum"][0]


def seeded_administrator():
    """The fixture admin, read from the file the browser suite signs in with.

    Repeating the address here would be a second copy of a credential that has to
    match what the development seed writes, and those two drifting apart is a
    refusal nobody can read.
    """
    document = CENTRAL_TEST_UTILITIES_PATH.read_text()
    fields = {}
    for name in ("member1Email", "seedPassword"):
        found = re.search(r"export const " + name + r" = (?:workerCompanyEmail\()?'([^']+)'", document)
        if not found:
            raise RigFailure(f"{CENTRAL_TEST_UTILITIES_PATH} no longer exports {name}")
        fields[name] = found.group(1)
    return fields["member1Email"], fields["seedPassword"]


class RecordForward:
    def __init__(self, listen, target):
        self.listener = socket.create_server(listen)
        self.port = self.listener.getsockname()[1]
        self.target = target
        threading.Thread(target=self.accept_forever, daemon=True).start()

    def accept_forever(self):
        while True:
            try:
                arriving, _ = self.listener.accept()
            except OSError:
                return
            try:
                departing = socket.create_connection(self.target)
            except OSError:
                arriving.close()
                continue
            for source, destination in ((arriving, departing), (departing, arriving)):
                threading.Thread(target=carry_bytes, args=(source, destination), daemon=True).start()

    def close(self):
        self.listener.close()


def carry_bytes(source, destination):
    try:
        while chunk := source.recv(65536):
            destination.sendall(chunk)
    except OSError:
        pass
    finally:
        for held in (source, destination):
            try:
                held.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


LISTENING_PORTS = range(20000, 32768)


def free_port():
    for port in secrets.SystemRandom().sample(LISTENING_PORTS, len(LISTENING_PORTS)):
        with socket.socket() as held:
            try:
                held.bind(("0.0.0.0", port))
            except OSError:
                continue
            return port
    raise RigFailure(f"no port from {LISTENING_PORTS.start} to {LISTENING_PORTS.stop - 1} is free on this Mac")


def local_plane_settings():
    completed = run(
        [str(REPOSITORY_ROOT / "tools" / "with-local-plane"), "--within", "30", "supabase", "status", "--env", "--output-format", "text"],
        cwd=REPOSITORY_ROOT,
    )
    if completed.returncode != 0:
        raise RigFailure(
            "this Mac is running no local plane, so there is no company to install. "
            "Start the stack and seed it, then run the rig again"
        )
    settings = {}
    for line in completed.stdout.splitlines():
        name, separator, value = line.partition("=")
        if separator:
            settings[name.strip()] = value.strip().strip("\"'")
    for required in ("API_URL", "PUBLISHABLE_KEY", "SECRET_KEY"):
        if not settings.get(required):
            raise RigFailure(f"the local plane named no {required}")
    return settings


SIGNING_KEY_SCRIPT = REPOSITORY_ROOT / "web" / "scripts" / "local-plane-signing-key.sh"


def local_plane_signing_key():
    """The key the app signs the host's token with, from the one definition of it."""
    completed = run(
        ["sh", "-c", '. "$1" && local_plane_signing_key "$2"', "sh", str(SIGNING_KEY_SCRIPT), str(REPOSITORY_ROOT)],
        cwd=REPOSITORY_ROOT,
    )
    if completed.returncode != 0 or not completed.stdout.strip():
        raise RigFailure(
            "the local plane published no signing key, so the app cannot mint a token the "
            f"gateway verifies: {completed.stderr.strip() or 'nothing was said'}"
        )
    return completed.stdout.strip()


def answered(url, headers=None, body=None, method="GET", timeout_seconds=10):
    request = urllib.request.Request(url, method=method, data=body)
    for name, value in (headers or {}).items():
        request.add_header(name, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as refusal:
        return refusal.code, refusal.read()
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return 0, b""


class CompanyPlane:
    """The company's half of step 5: the record, the app and the gateway.

    All three run on this Mac and answer on every interface, because the guest
    reaches them at the address its own default route names. That address is the
    only substitution: the company, the member who signs in, the agent key and
    the connection document are the ones the app really issues.

    The record's address is the one thing written twice. Every token the gateway
    verifies has to carry the issuer the gateway was configured with, and GoTrue
    stamps the address it was started on rather than the one the caller reached
    it at. So the app and the gateway are both told that address, and the
    connection document the guest is handed carries one the guest can route to.
    """

    def __init__(self, working_directory, guest_reachable_address, held=None):
        self.working_directory = Path(working_directory)
        self.working_directory.mkdir(parents=True, exist_ok=True)
        self.address = guest_reachable_address
        self.settings = local_plane_settings()
        self.signing_key = local_plane_signing_key()
        self.administrator_email, self.administrator_password = seeded_administrator()
        # The app holds this to make its own calls to a company, and no
        # assertion here uses it: a call carrying it reaches the company as the
        # plane rather than as a member, which is not the wire a person is on.
        held = held or {}
        self.admin_token = held.get("adminToken") or secrets.token_hex(16)
        self.gateway_port = held.get("gatewayPort") or free_port()
        self.application_port = held.get("applicationPort") or free_port()
        self.record_forward_port = held.get("recordForwardPort") or 0
        self.processes = []
        self.record_forward = None

    def held(self):
        """What a guest given this plane's company keeps pointing at, so the plane can come back where it was."""
        return {
            "adminToken": self.admin_token,
            "gatewayPort": self.gateway_port,
            "applicationPort": self.application_port,
            "recordForwardPort": self.record_forward.port,
        }

    @property
    def gateway_url(self):
        return f"ws://{self.address}:{self.gateway_port}"

    @property
    def gateway_http_url(self):
        return f"http://127.0.0.1:{self.gateway_port}"

    @property
    def application_url(self):
        return application_url_at(self.address, self.application_port)

    @property
    def project_url(self):
        held = urllib.parse.urlsplit(self.settings["API_URL"])
        return f"{held.scheme}://{self.address}:{self.record_forward.port}"

    @property
    def record_port(self):
        return urllib.parse.urlsplit(self.settings["API_URL"]).port

    def reach_the_record_from(self, machine):
        shutil.copyfile(Path(__file__), machine.share_directory / "native_install_rig.py")
        holding = (
            f"import sys, threading; sys.path.insert(0, '{SHARE_PATH}'); "
            f"from native_install_rig import RecordForward; "
            f"RecordForward(('127.0.0.1', {self.record_port}), ('{self.address}', {self.record_forward.port})); "
            f"threading.Event().wait()"
        )
        machine.checked_shell(
            f"systemd-run --unit=rig-record-forward {HOST_PYTHON_PATH} -c \"{holding}\"\n"
        )

    def start(self):
        self.record_forward = RecordForward((self.address, self.record_forward_port), ("127.0.0.1", self.record_port))
        self.start_gateway()
        self.start_application()

    def start_gateway(self):
        configuration = json.loads((GATEWAY_WORKER_PATH / "wrangler.jsonc").read_text())
        configuration["main"] = str(GATEWAY_WORKER_PATH / "src" / "index.ts")
        # The gateway checks a token's issuer against this address, and the issuer
        # GoTrue stamps is the one it was configured with rather than the one the
        # caller reached it on. So the gateway is told that address and the guest
        # is told one it can route to.
        configuration["vars"] = {
            "SUPABASE_URL": self.settings["API_URL"],
            "SUPABASE_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
            "GATEWAY_ADMIN_TOKEN": self.admin_token,
        }
        configuration_path = self.working_directory / "gateway.jsonc"
        configuration_path.write_text(json.dumps(configuration, indent=2))
        self.spawn(
            "the connection gateway",
            [
                "bunx", "wrangler", "dev", "--local", "--ip", "0.0.0.0",
                "--port", str(self.gateway_port), "--inspector-port", "0",
                "--persist-to", str(self.working_directory / "gateway-state"),
                "--config", str(configuration_path),
            ],
            GATEWAY_WORKER_PATH,
            {},
        )
        self.wait_until_answered(f"{self.gateway_http_url}/missing", 404, "the connection gateway")

    def start_application(self):
        self.spawn(
            "the company app",
            [
                "bunx", "vite", "dev", "--host", "0.0.0.0",
                "--port", str(self.application_port), "--strictPort",
            ],
            REPOSITORY_ROOT / "web",
            {
                "SUPABASE_URL": self.settings["API_URL"],
                "SUPABASE_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
                "SUPABASE_SECRET_KEY": self.settings["SECRET_KEY"],
                "SUPABASE_JWT_SIGNING_KEY": self.signing_key,
                "GATEWAY_URL": self.gateway_url,
                "GATEWAY_ADMIN_TOKEN": self.admin_token,
            },
        )
        self.wait_until_answered(f"{self.application_url}/api/agent/company", None, "the company app")

    def spawn(self, name, command, working_directory, environment):
        log_path = self.working_directory / (name.replace(" ", "-") + ".log")
        handle = log_path.open("w")
        process = subprocess.Popen(
            command,
            cwd=str(working_directory),
            stdout=handle,
            stderr=handle,
            stdin=subprocess.DEVNULL,
            env={**os.environ, **environment},
        )
        self.processes.append((name, process, log_path, handle))

    def wait_until_answered(self, url, expected_status, name, timeout_seconds=180):
        deadline = time.monotonic() + timeout_seconds
        while time.monotonic() < deadline:
            status, _ = answered(url, timeout_seconds=3)
            if status and (expected_status is None or status == expected_status):
                return
            time.sleep(1)
        raise RigFailure(f"{name} never answered {url}\n{self.log_of(name)}")

    def log_of(self, name):
        for held, _, log_path, _ in self.processes:
            if held == name:
                return "\n".join(log_path.read_text().splitlines()[-30:])
        return ""

    def administrator_session(self):
        status, document = answered(
            self.settings["API_URL"] + SIGN_IN_PATH,
            {"apikey": self.settings["PUBLISHABLE_KEY"], "Content-Type": "application/json"},
            json.dumps({"email": self.administrator_email, "password": self.administrator_password}).encode(),
            "POST",
        )
        if status != 200:
            raise RigFailure(
                f"the seeded administrator {self.administrator_email} could not sign in ({status}); "
                "the local plane holds no company this rig can be given"
            )
        return json.loads(document)["access_token"]

    def ask_as_administrator(self, method, path, body=None):
        """What the company setup page sends for an administrator, on their own session."""
        status, document = answered(
            self.application_url + path,
            {"Authorization": "Bearer " + self.administrator_session(), "Content-Type": "application/json"},
            json.dumps(body).encode() if body is not None else None,
            method,
            timeout_seconds=60,
        )
        return status, json.loads(document) if status == 200 and document else document

    def connection_document(self):
        """What a person downloads from company setup, issued to this guest.

        With the record's address put back to one the guest can route to. The
        app signs the host's token with the issuer it was started on, which is
        the issuer the gateway checks, so it cannot be started on the guest's
        address; and the guest cannot reach the record at loopback.
        """
        status, document = answered(
            self.application_url + HOST_SETUP_PATH,
            {"Authorization": "Bearer " + self.administrator_session(), "Content-Type": "application/json"},
            json.dumps({"replaceExisting": True}).encode(),
            "POST",
            timeout_seconds=60,
        )
        if status != 200:
            raise RigFailure(
                f"company setup answered {status} instead of a connection document: {document[:300]!r}"
            )
        issued = json.loads(document)
        issued["centralPlane"]["projectURL"] = self.project_url
        return issued

    def member_session(self, company_id, message_text, typing_wait_seconds=0, attachments=(), time_zone="", email="", parent_id="", awaited_reply="", reply_wait_seconds=0, conversation_id="", send_once_path_exists=""):
        """What a member does in a browser: sign in, open the wire, say something.

        Run in its own process because the browser's half of this wire is a
        websocket carrying the access token as a subprotocol, which is the shape
        `web/src/lib/host-bridge.ts` uses and the shape the gateway insists on.
        Nothing here holds the gateway's admin token or a server key.
        """
        completed = run(
            ["bun", "run", str(MEMBER_SESSION_SCRIPT)],
            cwd=REPOSITORY_ROOT,
            environment={
                "MEMBER_SESSION_PROJECT_URL": self.settings["API_URL"],
                "MEMBER_SESSION_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
                "MEMBER_SESSION_GATEWAY_URL": self.gateway_url,
                "MEMBER_SESSION_COMPANY_ID": company_id,
                "MEMBER_SESSION_EMAIL": email or self.administrator_email,
                "MEMBER_SESSION_PASSWORD": self.administrator_password,
                "MEMBER_SESSION_MESSAGE": message_text,
                "MEMBER_SESSION_TYPING_WAIT_MS": str(typing_wait_seconds * 1000),
                "MEMBER_SESSION_PARENT_ID": parent_id,
                "MEMBER_SESSION_ATTACHMENTS": json.dumps(list(attachments)),
                "MEMBER_SESSION_TIME_ZONE": time_zone,
                "MEMBER_SESSION_AWAITED_REPLY": awaited_reply,
                "MEMBER_SESSION_REPLY_WAIT_MS": str(reply_wait_seconds * 1000),
                "MEMBER_SESSION_CONVERSATION_ID": conversation_id,
                "MEMBER_SESSION_SEND_ONCE_PATH_EXISTS": send_once_path_exists,
            },
            timeout=600 + reply_wait_seconds,
        )
        for line in reversed(completed.stdout.splitlines()):
            if line.startswith("{"):
                return json.loads(line)
        return {"refused": (completed.stderr.strip() or completed.stdout.strip() or "the member session said nothing")[-900:]}

    def member_conversation(self, company_id, log_path):
        """A member who keeps one browser tab open on the company and says one line after another in it."""
        return MemberConversation(
            ["bun", "run", str(MEMBER_SESSION_SCRIPT)],
            {
                "MEMBER_SESSION_PROJECT_URL": self.settings["API_URL"],
                "MEMBER_SESSION_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
                "MEMBER_SESSION_GATEWAY_URL": self.gateway_url,
                "MEMBER_SESSION_COMPANY_ID": company_id,
                "MEMBER_SESSION_EMAIL": self.administrator_email,
                "MEMBER_SESSION_PASSWORD": self.administrator_password,
                "MEMBER_SESSION_KEEPS_TALKING": "1",
                "MEMBER_SESSION_ANSWER_TIMEOUT_MS": str(MEMBER_CONVERSATION_ANSWER_SECONDS * 1000),
            },
            log_path,
        )

    def passkey_session(self, log_path):
        """An administrator's browser tab on the setup page, with a passkey that answers the PRF extension.

        The browser is Chromium with a CTAP 2.1 virtual authenticator, the one Chrome DevTools exposes as
        WebAuthn.addVirtualAuthenticator with hasPrf. It reaches the app at localhost, because WebAuthn
        refuses an origin that is a bare address.
        """
        return MemberConversation(
            ["bun", "run", str(PASSKEY_SESSION_SCRIPT)],
            {
                "PASSKEY_SESSION_APP_URL": f"http://localhost:{self.application_port}",
                "PASSKEY_SESSION_PROJECT_URL": self.settings["API_URL"],
                "PASSKEY_SESSION_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
                "PASSKEY_SESSION_EMAIL": self.administrator_email,
                "PASSKEY_SESSION_PASSWORD": self.administrator_password,
            },
            log_path,
        )

    def active_member_emails(self, company_id):
        status, document = self.read_record(
            f"/rest/v1/member?select=email&company_id=eq.{company_id}&status=eq.active"
        )
        rows = json.loads(document) if status == 200 and document else []
        return sorted(row["email"].lower() for row in rows if row.get("email"))

    def member_identity(self, company_id, email=""):
        """The member row a seeded address belongs to on this company, the administrator's by default."""
        status, document = self.read_record(
            f"/rest/v1/member?select=id&company_id=eq.{company_id}"
            f"&email=eq.{urllib.parse.quote(email or self.administrator_email)}"
        )
        rows = json.loads(document) if status == 200 and document else []
        return rows[0]["id"] if rows else ""

    def wait_until_the_member_holds_a_messenger_credential(self, member_id, timeout_seconds=300):
        """admind derives each member's messenger key and records it here.

        The answer is the member's identity on the messenger, which is what the
        guest's own roster has to know them by. A member with no credential is
        refused by the relay with 409, so waiting for the record to hold one is
        waiting for a precondition rather than retrying a failure.
        """
        kind = messenger_credential_kind()
        deadline = time.monotonic() + timeout_seconds
        while True:
            status, document = self.read_record(
                f"/rest/v1/credential?select=external_id&kind=eq.{urllib.parse.quote(kind)}"
                f"&member_id=eq.{member_id}"
            )
            rows = json.loads(document) if status == 200 and document else []
            if rows and rows[0].get("external_id"):
                return rows[0]["external_id"]
            if time.monotonic() > deadline:
                return ""
            time.sleep(5)

    def test_environment(self):
        """What web/tests/support/supabase-environment.ts reads, for a test the rig runs against this plane."""
        return {
            "SUPABASE_URL": self.settings["API_URL"],
            "SUPABASE_SECRET_KEY": self.settings["SECRET_KEY"],
            "SUPABASE_PUBLISHABLE_KEY": self.settings["PUBLISHABLE_KEY"],
            "SUPABASE_JWT_SIGNING_KEY": self.signing_key,
        }

    def read_record(self, path):
        return answered(self.settings["API_URL"] + path, self.record_headers())

    def delete_from_record(self, path):
        return answered(self.settings["API_URL"] + path, self.record_headers(), None, "DELETE")

    def record_headers(self):
        return {
            "apikey": self.settings["SECRET_KEY"],
            "Authorization": "Bearer " + self.settings["SECRET_KEY"],
        }

    def administrator_of_another_company(self, company_id):
        """A seeded administrator of some other company, found in the record rather than spelled here."""
        status, document = self.read_record(
            f"/rest/v1/member?select=email&is_admin=eq.true&status=eq.active&company_id=neq.{company_id}"
            "&order=company_id&limit=1"
        )
        others = json.loads(document) if status == 200 else []
        if not others:
            raise RigFailure(
                f"the local plane seeds no second company an administrator could connect this box to ({status}): {document[:300]!r}"
            )
        return others[0]["email"]

    def forget_the_company_computer(self, company_id):
        """Take back the agent row the connection document wrote."""
        self.delete_from_record(
            f"/rest/v1/agent?company_id=eq.{company_id}&name=eq.{COMPANY_COMPUTER_AGENT_NAME}"
        )

    def company_of_the_administrator(self):
        """The company the seeded administrator administers, found in the record rather than spelled here."""
        status, document = self.read_record(
            f"/rest/v1/member?select=company_id&is_admin=eq.true&status=eq.active&email=eq.{urllib.parse.quote(self.administrator_email)}"
        )
        rows = json.loads(document) if status == 200 and document else []
        if not rows:
            raise RigFailure(f"the seeded administrator {self.administrator_email} administers no company ({status}): {document[:300]!r}")
        return rows[0]["company_id"]

    def forget_the_company_boxes(self, company_id):
        """Take back every box the scenario claimed for the company, and every seal of its key, so no run inherits an earlier run's."""
        self.delete_from_record(f"/rest/v1/box?company_id=eq.{company_id}")
        self.delete_from_record(f"/rest/v1/company_key_seal?company_id=eq.{company_id}")

    def forget_the_company_backups(self, company_id):
        """Remove what the company's boxes kept off the box, so no run inherits an earlier run's backups."""
        paths = self.stored_backup_paths(company_id + "/")
        headers = {**self.record_headers(), "Content-Type": "application/json"}
        for start in range(0, len(paths), BACKUP_REMOVAL_BATCH):
            batch = paths[start:start + BACKUP_REMOVAL_BATCH]
            status, document = answered(
                f"{self.settings['API_URL']}/storage/v1/object/{BACKUP_BUCKET}",
                headers,
                json.dumps({"prefixes": batch}).encode(),
                "DELETE",
            )
            if status != 200:
                raise RigFailure(
                    f"the backups of company {company_id} could not be removed ({status}): {document[:300]!r}"
                )

    def stored_backup_paths(self, prefix):
        return list(self.stored_backup_times(prefix))

    def lease_heartbeat_written_at(self, company_id, epoch):
        """When the store last accepted the holder's heartbeat under an epoch, as the store's ISO time, or "" when it keeps none."""
        status, document = answered(
            f"{self.settings['API_URL']}/storage/v1/object/list/{BACKUP_BUCKET}",
            {**self.record_headers(), "Content-Type": "application/json"},
            json.dumps({"prefix": f"{company_id}/lease/", "limit": BACKUP_LISTING_PAGE, "search": str(epoch)}).encode(),
            "POST",
        )
        if status != 200:
            raise RigFailure(f"the lease heartbeats of {company_id} could not be listed ({status}): {document[:300]!r}")
        return next((stored.get("updated_at") or "" for stored in json.loads(document) if stored.get("name") == str(epoch)), "")

    def stored_backup_times(self, prefix):
        headers = {**self.record_headers(), "Content-Type": "application/json"}
        kept_at = {}
        offset = 0
        while True:
            status, document = answered(
                f"{self.settings['API_URL']}/storage/v1/object/list/{BACKUP_BUCKET}",
                headers,
                json.dumps({"prefix": prefix, "limit": BACKUP_LISTING_PAGE, "offset": offset}).encode(),
                "POST",
            )
            if status != 200:
                raise RigFailure(f"the backups under {prefix} could not be listed ({status}): {document[:300]!r}")
            listed = json.loads(document)
            for stored in listed:
                path = prefix + stored["name"]
                if stored.get("id") is None:
                    kept_at.update(self.stored_backup_times(path + "/"))
                else:
                    kept_at[path] = stored["created_at"]
            if len(listed) < BACKUP_LISTING_PAGE:
                return kept_at
            offset += BACKUP_LISTING_PAGE

    def forget_the_messenger_credentials(self, company_id):
        status, document = self.read_record(f"/rest/v1/member?select=id&company_id=eq.{company_id}")
        if status != 200:
            raise RigFailure(f"the members of company {company_id} could not be read ({status})")
        member_ids = [row["id"] for row in json.loads(document)]
        if not member_ids:
            return
        kind = urllib.parse.quote(messenger_credential_kind())
        status, document = self.delete_from_record(
            f"/rest/v1/credential?kind=eq.{kind}&member_id=in.({','.join(member_ids)})"
        )
        if status not in (200, 204):
            raise RigFailure(
                f"the messenger credentials of company {company_id} could not be taken back ({status}): {document[:300]!r}"
            )

    def stop(self):
        if self.record_forward:
            self.record_forward.close()
        for _, process, _, handle in reversed(self.processes):
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
            handle.close()
        self.processes = []
