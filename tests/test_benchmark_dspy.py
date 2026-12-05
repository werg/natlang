"""Actual DSPy integration uses an explicit isolated bundle and ledger-owned container.

Set NATLANG_DSPY_DEPENDENCIES and NATLANG_BENCHMARK_CONTAINER for the Docker tests.
The mock HTTP backend does no inference; each scenario still crosses the real
coordinator, private Unix relay, released DSPy and isolated CPython interpreter.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import sys
import threading

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts import benchmark_compare as compare
from scripts import benchmark_harnesses as worker


def runtime_fixture(directory, image):
    directory.mkdir()
    site = directory / "site-packages"
    site.mkdir()
    (site / "fixture.py").write_text("VALUE = 1\n")
    runtime = {
        "schema": "natlang.benchmark-python-runtime/1",
        "image_id": image["Id"], "python_version": platform.python_version(),
        "implementation": platform.python_implementation(), "machine": platform.machine(),
        "purelib": f"/usr/local/lib/python{sys.version_info.major}.{sys.version_info.minor}/site-packages",
        "packages": {"fixture": "1"}, "files": {"fixture.py": compare.sha(site / "fixture.py")},
    }
    (directory / "python-runtime.json").write_text(json.dumps(runtime))
    (directory / "python-image.json").write_text(json.dumps([image]))
    (directory / "install-report.json").write_text("{}")
    (directory / "frozen-requirements.txt").write_text("fixture==1\n")
    return runtime, site


@pytest.mark.parametrize("change", ["none", "python", "mount", "file", "extra"])
def test_worker_checks_runtime_and_installed_bytes(tmp_path, monkeypatch, change):
    runtime, site = runtime_fixture(tmp_path / "dependencies", {"Id": "fixture", "Architecture": "arm64"})
    runtime["purelib"] = str(site)
    monkeypatch.setattr(worker.sysconfig, "get_path", lambda name: str(site))
    if change == "python":
        runtime["python_version"] = "0.0.0"
    elif change == "mount":
        runtime["purelib"] = "/wrong/site-packages"
    elif change == "file":
        (site / "fixture.py").write_text("VALUE = 2\n")
    elif change == "extra":
        (site / "untracked.py").write_text("VALUE = 3\n")
    path = tmp_path / "runtime.json"
    path.write_text(json.dumps(runtime))
    if change == "none":
        result = worker.verify_python_runtime(path)
        assert result["packages"] == {"fixture": "1"}
        assert result["receipt_sha256"] == compare.sha(path)
    else:
        with pytest.raises(ValueError, match="dependency"):
            worker.verify_python_runtime(path)


def test_comparison_attests_separate_dspy_bundle(tmp_path, monkeypatch):
    image = {"Id": "sha256:fixture", "Architecture": "arm64", "Config": {
        "Env": ["PYTHON_VERSION=" + platform.python_version()],
    }}
    default = tmp_path / "default"
    runtime_fixture(default, image)
    (default / "python-runtime.json").unlink()
    isolated = tmp_path / "dspy"
    runtime, _ = runtime_fixture(isolated, image)
    projection = tmp_path / "projection"
    projection.mkdir()
    case = {"id": "fixture", "source_groups": ["fixture-group"]}
    actor = projection / "actor.json"
    actor.write_text(json.dumps(case))
    for name in ("cases.jsonl", "gold.jsonl"):
        (projection / name).write_text(json.dumps(case) + "\n")
    (projection / "manifest.json").write_text(json.dumps({
        "cases_sha256": compare.sha(projection / "cases.jsonl"),
        "gold_sha256": compare.sha(projection / "gold.jsonl"),
        "actor_files": [{"id": "fixture", "path": "actor.json", "sha256": compare.sha(actor)}],
    }))
    gate = tmp_path / "active.json"
    gate.write_text("{}")
    identity = {
        "schema": "natlang.benchmark-backend/1", "process": compare.process_identity(os.getpid()),
        "episode_base_url_template": "http://127.0.0.1:19099/ep/{case_key}/v1",
        "usage_path": str(tmp_path / "usage.json"), "active_case_path": str(gate),
        "limits": {"per_case_requests": 20, "per_case_reserved_tokens": 200000,
                   "per_case_generated_tokens": 20000, "max_output_tokens": 1024,
                   "max_prompt_tokens": 16384},
    }
    (tmp_path / "identity.json").write_text(json.dumps(identity))
    configuration = {
        "schema": "natlang.harness-comparison-config/1", "name": "fixture",
        "code_revision": "fixture-commit", "node": sys.executable,
        "projection_dir": "projection", "dependencies_dir": "default",
        "harness_dependencies": {"dspy-rlm": "dspy"},
        "python_image_id": image["Id"], "case_indices": [0],
        "arms": [{"id": "dspy", "harness": "dspy-rlm", "decision_access": False}],
        "models": [{"id": "fixture", "identity_file": "identity.json"}],
    }
    config = tmp_path / "config.json"
    config.write_text(json.dumps(configuration))

    def command_output(command, **kwargs):
        if command[:3] == ["docker", "image", "inspect"]:
            return json.dumps([image])
        if "rev-parse" in command:
            return "fixture-commit\n"
        if "--version" in command:
            return "v24.0.1\n"
        return ""

    monkeypatch.setattr(compare.subprocess, "check_output", command_output)
    monkeypatch.setattr(compare, "runtime_hash", lambda: "fixture-runtime")
    manifest, _, _ = compare.prepare(config, None)
    bundles = manifest["dependency_bundles"]
    assert bundles["default"]["mount"] == "/deps"
    assert bundles["dspy-rlm"]["directory"] == str(isolated)
    assert bundles["dspy-rlm"]["mount"] == runtime["purelib"]
    assert "python-runtime.json" in bundles["dspy-rlm"]["hashes"]
    assert manifest["configuration"]["arms"][0]["max_subcalls"] == 20
    compare.check_live(manifest)
    (isolated / "python-runtime.json").write_text("{}")
    with pytest.raises(RuntimeError, match="comparison-dependencies-changed"):
        compare.check_live(manifest)


def dspy_action(code):
    return "<plan>Execute this fixture step.</plan><code>" + code + "</code>"


@pytest.mark.parametrize("scenario", ["recursive", "extract", "http-failure", "invalid", "budget", "legacy-direct"])
def test_released_dspy_in_network_none_worker(tmp_path, scenario):
    dependency_path = os.environ.get("NATLANG_BENCHMARK_DEPENDENCIES" if scenario == "legacy-direct"
                                     else "NATLANG_DSPY_DEPENDENCIES")
    container = os.environ.get("NATLANG_BENCHMARK_CONTAINER")
    if not dependency_path or not container:
        pytest.skip("requires a frozen DSPy dependency bundle and ledger-owned Docker container")
    dependencies = Path(dependency_path)
    image = json.loads((dependencies / "python-image.json").read_text())[0]
    bundle = compare.dependency_bundle(dependencies, image)
    assert ("python-runtime.json" in bundle["hashes"]) == (scenario != "legacy-direct")
    output = tmp_path / "experiment"
    (output / "actors").mkdir(parents=True)
    (output / "runs").mkdir()
    (output / "grader").mkdir()
    (output / "grader/gold.json").write_text("WITHHELD_GOLD_SENTINEL")
    case = {
        "schema": "natlang.contractnli-text-case/1", "id": "fixture-case", "nda_id": "nda-fixture",
        "source_groups": ["fixture-group"], "policy": {"version": "v1"},
        "instruction": "Review all six hypotheses using the complete supplied contract and public policy.",
        "clauses": [{"id": name, "hypothesis": "Fixture hypothesis " + name} for name in worker.CLAUSES],
        "sections": [{"section_id": "s1", "text": "FIXTURE_DOCUMENT"}],
    }
    actor = output / "actors/000.json"
    actor.write_text(json.dumps(case))
    expected = {"nda_id": case["nda_id"], "verdicts": {name: "entailed" for name in worker.CLAUSES},
                "disposition": "reject"}
    gate, usage = tmp_path / "active.json", tmp_path / "usage.json"
    gate.write_text("{}")
    gate.chmod(0o600)
    usage.write_text('{"requests":[]}')
    requests_seen, rejected = [], []
    successful_code = "\n".join([
        "print(llm_query('Return SUBCALL_SENTINEL'))",
        "import dspy",
        "print(dspy.Predict('question -> answer')(question='Return CHILD_SENTINEL').answer)",
        "evidence = score_choices(task, ['entailed', 'contradicted', 'not_mentioned'])",
        "label = evidence['choices'][max(range(3), key=lambda i: evidence['log_probs'][i])]",
        "from pathlib import Path",
        "assert not Path('/grader/gold.json').exists()",
        "import socket",
        "try:",
        "    socket.create_connection(('192.0.2.1', 443), timeout=0.1)",
        "    raise AssertionError('external network available')",
        "except OSError:",
        "    print('EXTERNAL_NETWORK_BLOCKED')",
        "connection = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)",
        "connection.connect('/transport/model.sock')",
        "connection.sendall(b'POST /foreign/v1/chat/completions HTTP/1.1\\r\\nHost: forbidden\\r\\nContent-Length: 2\\r\\nConnection: close\\r\\n\\r\\n{}')",
        "assert b'403' in connection.recv(1024).split(b'\\r\\n', 1)[0]",
        "connection.close()",
        "print('FOREIGN_CASE_BLOCKED')",
        "verdicts = {key: label for key in " + repr(worker.CLAUSES) + "}",
        "SUBMIT(nda_id='nda-fixture', verdicts=verdicts, disposition=apply_intake_policy(verdicts))",
    ])
    extract_xml = ("<nda_id>nda-fixture</nda_id><verdicts>"
                   + "".join(f"<{key}>entailed</{key}>" for key in worker.CLAUSES)
                   + "</verdicts><disposition>reject</disposition>")
    calls = {
        "recursive": [dspy_action(successful_code), "SUBCALL_SENTINEL", "<answer>CHILD_SENTINEL</answer>"],
        "extract": [dspy_action("print('EXTRACT_STEP_SENTINEL')"), extract_xml],
        "http-failure": [dspy_action("print('FIRST_STEP_SENTINEL')"), None],
        "invalid": [dspy_action("SUBMIT(nda_id='nda-fixture', verdicts={'nda-1': 'entailed'}, disposition='reject')")],
        "budget": [dspy_action("print(llm_query('This subcall must be refused'))")],
        "legacy-direct": [json.dumps(expected)],
    }[scenario]
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            key = self.path.split("/ep/", 1)[1].split("/", 1)[0]
            assert json.loads(gate.read_text())["case_key"] == key
            with lock:
                records = json.loads(usage.read_text())["requests"]
                if scenario == "budget" and records:
                    rejected.append(self.path)
                    status = 429
                    response = {"error": {"message": "case-request-budget-exhausted", "code": "budget-exhausted"}}
                else:
                    requests_seen.append({"path": self.path, "body": body})
                    if self.path.endswith("/chat/completions"):
                        assert body["model"] == "fixture-model"
                        limit = body.get("max_tokens") or body.get("max_completion_tokens")
                        assert limit == 257
                        assert body["temperature"] == 0
                        content = calls.pop(0)
                        status = 503 if content is None else 200
                        response = ({"error": {"message": "FIXTURE_PROVIDER_FAILURE", "type": "server_error"}}
                                    if content is None else {
                            "id": "fixture-completion", "object": "chat.completion", "model": "fixture-model",
                            "choices": [{"index": 0, "finish_reason": "stop",
                                         "message": {"role": "assistant", "content": content}}],
                            "usage": {"prompt_tokens": 31, "completion_tokens": 17, "total_tokens": 48},
                        })
                        additions = [("sample", 31, limit, 0 if content is None else 17)]
                    else:
                        assert self.path.endswith("/natlang/score")
                        assert len(body["items"]) == 1
                        item = body["items"][0]
                        assert "FIXTURE_DOCUMENT" in json.dumps(item["messages"])
                        assert item["open_reply"] is True
                        assert item["continuations"] == [json.dumps(value) for value in worker.VALUES]
                        status = 200
                        response = {"results": [{"log_probs": [-0.1, -2.0, -3.0],
                                                "tokens": [1, 1, 1], "prompt_tokens": 21}]}
                        additions = [("score", 7, 0, 0)] * 3
                    for kind, prompt, limit, completed in additions:
                        records.append({"case_key": key, "kind": kind, "prompt_tokens": prompt,
                                        "output_token_limit": limit, "completion_tokens": completed,
                                        "status": "completed" if status == 200 else "failed"})
                    usage.write_text(json.dumps({"requests": records}))
            data = json.dumps(response).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}/ep/{{case_key}}/v1"
    model = {"id": "fixture", "identity_sha256": "fixture-identity", "identity": {
        "model_id": "fixture-model", "episode_base_url_template": base,
        "score_url_template": base + "/natlang/score", "active_case_path": str(gate),
        "usage_path": str(usage), "limits": {"per_case_reserved_tokens": 100000},
    }}
    arm = {"id": "dspy", "harness": "direct" if scenario == "legacy-direct" else "dspy-rlm", "max_subcalls": 5,
           "decision_access": scenario == "recursive"}
    manifest = {
        "manifest_id": "dspy-fixture-" + scenario, "models": [model],
        "cases": [{"id": case["id"], "sha256": compare.sha(actor)}],
        "dependency_bundles": {"default": bundle},
        "configuration": {"name": "dspy-fixture", "python_image_id": image["Id"],
                          "arms": [arm], "repetitions": 1, "limits": {
            "max_steps": 1 if scenario in ("extract", "invalid") else 2,
            "max_output_tokens": 257, "max_score_options": 24, "temperature": 0.0,
            "timeout_s": 45, "request_timeout_s": 10,
        }},
    }
    try:
        position, item, repetition, model, arm, slug = next(compare.cells(manifest))
        record = compare.run_cell(manifest, position, item, repetition, model, arm, slug, output, container)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    result = record["prediction"]
    successful = scenario in ("recursive", "extract", "legacy-direct")
    assert record["status"] == ("success" if successful else "error"), (
        record, (output / "runs" / slug / "stderr.txt").read_text(),
    )
    assert json.loads(gate.read_text()) == {}
    if scenario == "legacy-direct":
        assert result["implementation"]["package"] == "openai"
        assert "dependency_runtime" not in result
        assert bundle["mount"] == "/deps"
    else:
        assert result["implementation"]["package"] == "dspy"
        assert result["implementation"]["version"] == "3.5.0"
        assert result["implementation"]["optimization"] == "none"
        assert result["dependency_runtime"]["purelib"] == bundle["mount"]
    assert "--network" in record["command"] and record["command"][record["command"].index("--network") + 1] == "none"
    assert not record["foreign_native_requests"]
    assert all("WITHHELD_GOLD_SENTINEL" not in json.dumps(row) for row in requests_seen)
    if successful:
        assert result["prediction"] == expected
    if scenario == "recursive":
        assert len(requests_seen) == 4
        assert record["backend_usage"]["native_requests"] == 6
        trace = json.dumps(result["trace"])
        for marker in ("SUBCALL_SENTINEL", "CHILD_SENTINEL", "EXTERNAL_NETWORK_BLOCKED", "FOREIGN_CASE_BLOCKED"):
            assert marker in trace
        assert len(result["tool_calls"]) == 2
        assert result["tool_calls"][0]["status"] == "completed"
    elif scenario == "extract":
        assert len(requests_seen) == 2
        assert "EXTRACT_STEP_SENTINEL" in json.dumps(result["trace"])
    elif scenario == "http-failure":
        assert len(requests_seen) == 2
        assert result["partial_trace"] is True
        assert "FIRST_STEP_SENTINEL" in json.dumps(result["trace"])
        assert "FIXTURE_PROVIDER_FAILURE" in json.dumps(result["error"])
        assert record["backend_usage"]["failed_requests"] == 1
    elif scenario == "invalid":
        assert len(requests_seen) == 1
        assert "incomplete six-clause verdicts" in result["error"]["message"]
    elif scenario == "budget":
        assert len(requests_seen) == 1 and rejected
        assert record["backend_usage"]["native_requests"] == 1
    gold = [{"id": case["id"], "source_groups": case["source_groups"], "expected": expected}]
    summary = compare.summarize(manifest, gold, output)
    metric = summary["metrics"][0]
    assert metric["expected"] == metric["completed"] == 1
    assert metric["failures"] == int(not successful)
    assert metric["exact_rate"] == int(successful)
