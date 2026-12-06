"""Actual child-pipe protocol checks; no AppWorld or model-quality fixture claims."""
import sys

import pytest

from scripts import benchmark_appworld_relay as relay


BRIDGE = """
import json, sys
def emit(obj):
    print(json.dumps(obj), flush=True)
emit(dict(schema="natlang.appworld-api/1", task_id="test", instruction="test",
          apps=["api_docs"], max_requests=2, max_line_bytes=256))
count = 0
for line in sys.stdin:
    if json.loads(line) == {"op":"finish"}:
        emit(dict(status="saved", attempts=count, dispatches=count, rejected=0, api_errors=0))
        break
    count += 1
    emit({"ok":True, "result":count})
"""
ACTOR = """
import json, sys
def read():
    return json.loads(input())
def send(obj):
    print(json.dumps(obj), flush=True)
assert read()["task_id"] == "test"
"""


def config(actor, bridge=BRIDGE, timeout=5):
    return dict(task_id="test", bridge=[sys.executable, "-u", "-c", bridge],
                actor=[sys.executable, "-u", "-c", ACTOR + actor],
                max_requests=2, max_line_bytes=256, max_response_bytes=512,
                timeout_s=timeout)


def test_save_and_counts():
    result = relay.relay(config("""
send({"op":"call"})
assert read()["result"] == 1
send({"op":"call"})
assert read()["result"] == 2
send({"op":"finish"})
assert read()["status"] == "saved"
"""))
    assert result["status"] == "saved"
    assert result["actor_frames"] == 3 and result["forwarded_attempts"] == 2
    assert result["bridge_result"]["attempts"] == 2
    assert result["actor_exit"] == result["bridge_exit"] == 0


@pytest.mark.parametrize("actor,error,forwarded", [
    ("pass", "actor disconnected without finish", 0),
    ('print("x"*257, flush=True)', "unterminated or oversized frame", 0),
    ('sys.stdout.write("abc"); sys.stdout.flush()', "unterminated frame", 0),
    ('send({"op":"call"}); read(); send({"op":"call"}); read(); send({"op":"call"})',
     "actor request budget exhausted", 2),
    ('send({"op":"finish"}); read(); send({"op":"grade"})',
     "actor did not terminate cleanly", 0),
    ('send({"op":"finish"}); read(); sys.exit(7)',
     "actor did not terminate cleanly", 0),
])
def test_bad_actor_retained_as_failure(actor, error, forwarded):
    result = relay.relay(config(actor))
    assert result["status"] == "error"
    assert result["error"] == error
    assert result["forwarded_attempts"] == forwarded


def test_bridge_identity_and_size():
    for source in (BRIDGE.replace('task_id="test"', 'task_id="other"'),
                   BRIDGE.replace('instruction="test"', 'instruction="x"*600')):
        result = relay.relay(config("pass", bridge=source))
        assert result["status"] == "error"
        assert "actor_exit" not in result


def test_deadline_even_when_actor_drips_bytes():
    result = relay.relay(config("""
import time
for _ in range(500):
    sys.stdout.write("x")
    sys.stdout.flush()
    time.sleep(.05)
""", timeout=1))
    assert result["status"] == "error" and result["error_type"] == "TimeoutError"
    assert result["forwarded_attempts"] == 0


def test_reject_inconsistent_receipt():
    result = relay.relay(config('send({"op":"finish"}); read()',
                                bridge=BRIDGE.replace("dispatches=count", "dispatches=count+1")))
    assert result["status"] == "error"
    assert result["error"] == "bridge did not save a consistent attempt"
