"""The model the boxes reach once the rig scripts the agent's runs.

blueclaw's model stand-in answers a run only from the play the rig gave the key
its messages carry, by the step the run's own transcript has reached, so a run
the box that took over resumes is answered where it stands. Anything no play
names is refused, which the agent meets the way it meets a model that has no
key. The rig judges what the boxes keep and send; what a real model would say
is judged by bluecollar's own evaluations.
"""

import json
import socket
import subprocess
import time
import urllib.error
import urllib.request

from native_install_rig import CONFFILE_PATH, REPOSITORY_ROOT, RigFailure

BLUECLAW_DIRECTORY = REPOSITORY_ROOT / ".dependency" / "blueclaw"
STAND_IN_PACKAGE = "./cmd/blueclaw-model-stand-in"
BINARY_NAME = "blueclaw-model-stand-in"
TURN_ROUTER_SCHEMA = "bluecollar_turn_router"
EXPECTED_CHANGES_SCHEMA = "bluecollar_expected_changes"
LONGEST_START_SECONDS = 30
ENDPOINT_SETTING = "MODEL_ENDPOINT"


def play(key, tool_names, actions):
    """One run's whole answer: the turn its message starts, routing that owes only the reply, no change to check, and its calls in order."""
    return {
        "key": key,
        "addressing": {"target": "bot", "shouldRespond": True, "work": "normal"},
        "turnDecision": {
            "route": "start_task",
            "classification": "bounded_task",
            "taskShape": "maintenance_task",
            "level": "low",
            "responseLanguage": "en",
            "initialToolNames": tool_names,
        },
        "answers": {TURN_ROUTER_SCHEMA: {"expectedResults": []}, EXPECTED_CHANGES_SCHEMA: {"expectedChanges": []}},
        "actions": actions,
    }


def shell(command):
    return {"toolName": "bash", "arguments": {"command": command}}


def writing(path, content):
    """A file the requester's own workspace holds: a relative path lands in their home there."""
    return {"toolName": "write", "arguments": {"path": path, "content": content}}


def replying(message):
    return {"toolName": "reply", "arguments": {"message": message, "final": True, "goalSatisfied": True, "goalStatus": "satisfied"}}


def a_file_and_its_token(token, first_actions=()):
    """The file a member asks for whose only line is the token, written and then answered with the token alone."""
    tool_names = sorted({action["toolName"] for action in first_actions} | {"write"})
    return play(token, tool_names, [*first_actions, writing(f"rig-{token}.txt", f"{token}\n"), replying(token)])


def settings_pointing_at(endpoint):
    """The operator's settings on a box, made to reach this endpoint for every model call, and the running services made to read them."""
    return (
        f"touch {CONFFILE_PATH}\n"
        f"{{ grep -v '^{ENDPOINT_SETTING}=' {CONFFILE_PATH} || true; printf '{ENDPOINT_SETTING}=%s\\n' '{endpoint}'; }} > {CONFFILE_PATH}.rig\n"
        f"mv {CONFFILE_PATH}.rig {CONFFILE_PATH}\n"
    )


def build(directory):
    """The stand-in for this Mac, built from the blueclaw this tree points at."""
    binary_path = directory / BINARY_NAME
    built = subprocess.run(["go", "build", "-o", str(binary_path), STAND_IN_PACKAGE], cwd=BLUECLAW_DIRECTORY, capture_output=True, text=True)
    if built.returncode != 0:
        raise RigFailure(f"the model stand-in did not build: {built.stderr.strip()[-1200:]}")
    return binary_path


def a_free_port(address):
    with socket.socket() as probe:
        probe.bind((address, 0))
        return probe.getsockname()[1]


class ModelStandIn:
    """The stand-in, listening where the guests reach this Mac."""

    def __init__(self, binary_path, log_path, address):
        port = a_free_port(address)
        self.origin = f"http://{address}:{port}"
        self.log = open(log_path, "a")
        self.process = subprocess.Popen([str(binary_path), "-listen", f"{address}:{port}"], stdout=self.log, stderr=self.log)
        self.wait_until_listening()

    @property
    def endpoint(self):
        return f"{self.origin}/v1"

    def wait_until_listening(self):
        deadline = time.monotonic() + LONGEST_START_SECONDS
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise RigFailure(f"the model stand-in exited with {self.process.returncode} before it listened")
            try:
                self.leftovers()
                return
            except (urllib.error.URLError, ConnectionError):
                time.sleep(0.25)
        raise RigFailure(f"the model stand-in never listened at {self.origin}")

    def play(self, document):
        request = urllib.request.Request(
            f"{self.origin}/script/play", data=json.dumps(document).encode(), headers={"Content-Type": "application/json"}, method="POST"
        )
        try:
            with urllib.request.urlopen(request, timeout=10) as answer:
                status = answer.status
        except urllib.error.HTTPError as refusal:
            with refusal:
                reason = refusal.read().decode()[:300]
            raise RigFailure(f"the model stand-in refused the play for {document.get('key')}: {refusal.code} {reason}")
        if status != 204:
            raise RigFailure(f"the model stand-in answered the play for {document.get('key')} with {status}")

    def leftovers(self):
        with urllib.request.urlopen(f"{self.origin}/leftovers", timeout=10) as answer:
            return json.load(answer)

    def stop(self):
        self.process.terminate()
        try:
            self.process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.log.close()
