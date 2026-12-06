"""Actor custody and real-framework replay checks; HTTP completions are fixtures.

Docker replay requires the explicit ledger-owned container and frozen actor
dependency/runtime paths. These are execution checks, never model-quality data.
"""
from io import BytesIO
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import sys
import threading
import time

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import benchmark_appworld_smol as actor
import benchmark_appworld_worker as worker


def header(**changes):
    value = {"schema": "natlang.appworld-api/1", "task_id": "fixture", "instruction": "Complete fixture task.",
             "apps": ["api_docs", "supervisor"], "max_requests": 3, "max_line_bytes": 4096}
    value.update(changes)
    return value


def frames(*values):
    return BytesIO(b"".join(json.dumps(value).encode() + b"\n" for value in values))


def test_public_api_protocol_preserves_errors_and_world_save():
    incoming = frames(header(), {"ok": False, "error": "documented API error"},
                      {"status": "saved", "attempts": 1, "dispatches": 1, "rejected": 0, "api_errors": 1})
    outgoing = BytesIO()
    world = actor.WorldClient(incoming, outgoing, 8192)
    result = world.call_api("supervisor", "complete_task", {})
    assert result == {"ok": False, "error": "documented API error"}
    assert world.finish()["status"] == "saved"
    assert [json.loads(line) for line in outgoing.getvalue().splitlines()] == [
        {"op": "call", "app": "supervisor", "api": "complete_task", "arguments": {}}, {"op": "finish"}]
    assert world.records[0]["response"] == result


@pytest.mark.parametrize("value", [header(gold={"answer": True}), header(max_requests=True), header(apps="admin")])
def test_actor_rejects_nonpublic_or_malformed_greeting(value):
    with pytest.raises(ValueError):
        actor.WorldClient(frames(value), BytesIO(), 8192)


def test_bounded_duplicate_or_partial_world_response():
    for raw in (b'{"ok":true,"ok":false}\n', b'{"ok":true}', b'x' * 33):
        world = actor.WorldClient(frames(header()), BytesIO(), 8192)
        world.incoming = BytesIO(raw)
        world.max_response_bytes = 32
        with pytest.raises(ValueError):
            world.receive()


def test_concurrent_authored_calls_keep_response_ownership():
    class Duplex:
        first = True
        last = None

        def write(self, raw):
            self.last = json.loads(raw)

        def flush(self):
            time.sleep(0.02)  # Make an unguarded write/read pair interleave.

        def readline(self, _limit):
            if self.first:
                self.first = False
                return json.dumps(header()).encode() + b"\n"
            return json.dumps({"ok": True, "result": self.last["arguments"]["id"]}).encode() + b"\n"

    pipe = Duplex()
    world = actor.WorldClient(pipe, pipe, 8192)
    start = threading.Barrier(2)

    def call(identifier):
        start.wait(timeout=1)
        return world.call_api("supervisor", "show_profile", {"id": identifier})["result"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.submit(call, 1), pool.submit(call, 2)
        assert first.result(timeout=2) == 1
        assert second.result(timeout=2) == 2
    assert len(world.records) == 2


def program(source):
    return {"schema": "natlang.appworld-program/1", "harness": "smolagents-context", "entry": "workflow.py",
            "files": {"workflow.py": source}}


def test_python_compile_validation_does_not_execute_module(tmp_path):
    marker = tmp_path / "must-not-exist"
    source = f"open({str(marker)!r}, 'w').write('bad')\n" + (
        "def run_workflow(task, call_api, run_agent):\n"
        "    return run_agent('Complete the task', task)\n")
    path = tmp_path / "program.json"
    path.write_text(json.dumps(program(source)))
    artifact, digest = actor.validate_program(path)
    assert artifact["files"]["workflow.py"] == source
    assert digest == hashlib.sha256(path.read_bytes()).hexdigest()
    assert not marker.exists()


@pytest.mark.parametrize("source", [
    "def run_workflow(task, call_api):\n    pass\n",
    "async def run_workflow(task, call_api, run_agent):\n    pass\n",
    "def run_workflow(task, call_api, run_agent=print):\n    pass\n",
    "@something\ndef run_workflow(task, call_api, run_agent):\n    pass\n",
    "def run_workflow(task, call_api, run_agent):\n    invalid syntax here\n",
])
def test_invalid_program_contract_fails_before_execution(tmp_path, source):
    path = tmp_path / "program.json"
    path.write_text(json.dumps(program(source)))
    with pytest.raises((ValueError, SyntaxError)):
        actor.validate_program(path)


def test_program_rejects_unknown_files_and_wrong_harness(tmp_path):
    value = program("def run_workflow(task, call_api, run_agent):\n    return {'summary':'ok'}\n")
    path = tmp_path / "program.json"
    for changes in ({"files": {**value["files"], "../gold.py": "oops"}},
                    {"harness": "natlang-executor"}, {"expected": {"answer": True}}):
        path.write_text(json.dumps({**value, **changes}))
        with pytest.raises(ValueError):
            actor.validate_program(path)


def test_output_shape_is_not_confused_with_state_success():
    assert actor.prediction({"summary": "The APIs failed"}) == {"summary": "The APIs failed"}
    for value in ({"success": True}, {"summary": 1}, "success"):
        with pytest.raises(ValueError):
            actor.prediction(value)


@pytest.mark.parametrize("harness", ["natlang-executor", "smolagents-context"])
@pytest.mark.parametrize("scenario", ["success", "authored", "http-failure"])
def test_real_framework_actor_in_network_none_container(tmp_path, harness, scenario):
    required = ("NATLANG_BENCHMARK_DEPENDENCIES", "NATLANG_BENCHMARK_CONTAINER", "NATLANG_BENCHMARK_NODE")
    if any(not os.environ.get(key) for key in required):
        pytest.skip("requires frozen actor dependencies and a ledger-owned Docker container")
    from fixtures.benchmark_appworld_model_fixture import replay_actor
    result = replay_actor(ROOT, tmp_path, harness, scenario)
    prediction = result["prediction"]
    assert result["world"] is not None, result
    assert prediction is not None, result
    assert result["world"]["status"] == "saved", result
    assert result["world"]["attempts"] >= 1
    assert prediction["id"] == "fixture"
    assert prediction["harness"] == harness
    task = {"task_id": "fixture", "instruction": "Complete fixture task.", "apps": ["api_docs", "supervisor"]}
    assert prediction["public_task_sha256"] == hashlib.sha256(json.dumps(
        task, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    assert prediction["tool_calls"][0]["app"] == "api_docs"
    assert prediction["world_result"] == result["world"]
    assert result["transport"]["forwarded_requests"] >= 1
    assert result["model_requests"]
    assert all("WITHHELD_GOLD_SENTINEL" not in json.dumps(row) for row in result["model_requests"])
    assert result["model_requests"][0]["body"]["model"] == "fixture-model"
    if scenario == "http-failure":
        assert prediction["status"] == "error", result
        assert result["relay"]["status"] == "error"
        assert result["relay"]["actor_exit"] != 0
        assert result["failed_requests"] >= 1
    else:
        assert prediction["status"] == "success", result
        assert prediction["prediction"] == {"summary": "Fixture completed"}
        assert result["relay"]["status"] == "saved"
        assert result["failed_requests"] == 0
        if scenario == "authored":
            assert prediction["mode"] == "authored-program"
            assert prediction["program_sha256"]
    if harness == "smolagents-context":
        assert prediction["implementation"]["package"] == "smolagents"
        assert prediction["implementation"]["version"] == "1.26.0"
        assert prediction["usage"]["agent_invocations"] >= 1
    else:
        assert prediction["trace"]
