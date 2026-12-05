import hashlib
import io
import json
import os
from pathlib import Path
from types import SimpleNamespace
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts import benchmark_author as author
from scripts import benchmark_compare as compare
from scripts import benchmark_harnesses as worker


def projection(directory, *, manifest_split="support", case_split="support"):
    directory.mkdir()
    case = {
        "schema": "natlang.contractnli-text-case/1", "id": "support-fixture",
        "source_groups": ["support-group"], "split": case_split,
        "sections": [{"section_id": "s1", "text": "SUPPORT_EVIDENCE"}],
        "clauses": [{"id": name, "hypothesis": "Hypothesis " + name} for name in worker.CLAUSES],
    }
    gold = {"id": case["id"], "source_groups": case["source_groups"],
            "expected": {"verdicts": {name: "entailed" for name in worker.CLAUSES}}}
    for name, value in (("cases.jsonl", case), ("gold.jsonl", gold)):
        (directory / name).write_text(json.dumps(value) + "\n")
    manifest = {"schema": "natlang.contractnli-text-projection/1", "split": manifest_split,
                "cases_sha256": author.sha(directory / "cases.jsonl"),
                "gold_sha256": author.sha(directory / "gold.jsonl")}
    (directory / "manifest.json").write_text(json.dumps(manifest))
    return case


@pytest.mark.parametrize("manifest_split,case_split", [
    ("dev", "dev"), ("confirm", "confirm"), ("support", "dev"), ("dev", "support"),
])
def test_author_rejects_non_support_custody(tmp_path, manifest_split, case_split):
    source = tmp_path / "projection"
    projection(source, manifest_split=manifest_split, case_split=case_split)
    with pytest.raises(ValueError, match="support"):
        author.support_examples(source, [0])


def author_fixture(tmp_path, monkeypatch, response):
    support = tmp_path / "support"
    projection(support)
    (tmp_path / "development-gold.json").write_text("WITHHELD_DEVELOPMENT_ANSWER")
    gate, usage, identity_path = (tmp_path / name for name in ("active.json", "usage.json", "identity.json"))
    gate.write_text("{}")
    gate.chmod(0o600)
    usage.write_text('{"requests":[]}')
    identity = {
        "schema": "natlang.benchmark-backend/1", "process": author.process_identity(os.getpid()),
        "model_id": "fixture", "active_case_path": str(gate), "usage_path": str(usage),
        "episode_base_url_template": "http://127.0.0.1:19099/ep/{case_key}/v1",
        "limits": {"max_output_tokens": 1024},
    }
    identity_path.write_text(json.dumps(identity))
    calls = []

    def open_request(request, timeout):
        body = json.loads(request.data)
        calls.append(body)
        key = request.full_url.split("/ep/", 1)[1].split("/", 1)[0]
        assert json.loads(gate.read_text())["case_key"] == key
        records = json.loads(usage.read_text())["requests"]
        records.append({"request": len(records) + 1, "case_key": key, "kind": "sample",
                        "status": "completed", "prompt_tokens": 40,
                        "output_token_limit": body["max_tokens"], "completion_tokens": 29})
        usage.write_text(json.dumps({"requests": records}))
        return io.BytesIO(json.dumps(response).encode())

    monkeypatch.setattr(author.urllib.request, "urlopen", open_request)
    monkeypatch.setattr(author.subprocess, "check_output", lambda *args, **kwargs: "frozen-fixture-commit\n")

    def run(output_name):
        output = tmp_path / output_name
        monkeypatch.setattr(sys, "argv", ["benchmark_author.py", "--name", "one-shot",
                             "--identity", str(identity_path), "--support-dir", str(support),
                             "--output-dir", str(output)])
        code = author.main()
        return code, output, json.loads((output / "result.json").read_text())

    return run, calls, gate


def completion(content, finish_reason="stop"):
    return {"choices": [{"finish_reason": finish_reason, "message": {"content": content}}],
            "usage": {"prompt_tokens": 40, "completion_tokens": 29}}


def test_author_freezes_one_instruction_and_refuses_regeneration(tmp_path, monkeypatch):
    instruction = "Use complete documentary evidence and account for the scope of each exception."
    run, calls, gate = author_fixture(tmp_path, monkeypatch, completion(json.dumps({"instruction": instruction})))
    code, output, result = run("first")
    assert code == 0 and result["status"] == "success"
    assert (output / "instruction.txt").read_text() == instruction + "\n"
    assert result["instruction_sha256"] == author.sha(output / "instruction.txt")
    assert result["backend_usage"]["native_requests"] == 1
    assert "SUPPORT_EVIDENCE" in json.dumps(calls[0])
    assert "WITHHELD_DEVELOPMENT_ANSWER" not in json.dumps(calls[0])
    assert json.loads(gate.read_text()) == {}

    code, second, result = run("same-attempt-new-directory")
    assert code == 1 and "author-attempt-already-exists" in result["error"]["message"]
    assert len(calls) == 1 and not (second / "instruction.txt").exists()
    assert result["backend_usage"]["native_requests"] == 1
    assert json.loads(gate.read_text()) == {}


@pytest.mark.parametrize("content,finish_reason", [
    ('{"instruction":""}', "stop"),
    ('{"instruction":"Use evidence in the complete contract.","extra":"not allowed"}', "stop"),
    ("not JSON", "stop"),
    ('{"instruction":"Use evidence in the complete contract."}', "length"),
])
def test_failed_author_is_retained_without_retry_or_fallback(tmp_path, monkeypatch, content, finish_reason):
    run, calls, gate = author_fixture(tmp_path, monkeypatch, completion(content, finish_reason))
    code, output, result = run("failed")
    assert code == 1 and result["status"] == "error"
    assert len(calls) == 1 and result["backend_usage"]["native_requests"] == 1
    assert (output / "response.json").is_file()
    assert not (output / "instruction.txt").exists()
    assert json.loads(gate.read_text()) == {}


def test_changed_instruction_copy_is_rejected_before_execution(tmp_path):
    (tmp_path / "grader").mkdir()
    (tmp_path / "grader/gold.json").write_text("[]")
    (tmp_path / "instructions").mkdir()
    instruction = tmp_path / "instructions/authored.txt"
    instruction.write_text("Use all evidence, including exceptions.")
    manifest = {"cases": [], "configuration": {"arms": [{
        "id": "authored", "instruction_file": "/frozen/source.txt",
        "instruction_sha256": author.sha(instruction),
    }]}}
    compare.check_actor_custody(manifest, tmp_path, [])
    instruction.write_text("A different program after protocol freeze.")
    with pytest.raises(RuntimeError, match="instruction-copy-hash-mismatch"):
        compare.check_actor_custody(manifest, tmp_path, [])


def test_flat_control_passes_the_exact_authored_text_to_every_decision(tmp_path):
    source = tmp_path / "support"
    case = projection(source)
    case.update(nda_id="fixture", policy={"version": "v1"})
    instruction = tmp_path / "instruction.txt"
    text = "Apply every qualification to its own obligation before choosing a label.\n"
    instruction.write_text(text)
    contexts = []

    def score(context, choices):
        contexts.append(context)
        return {"log_probs": [0.0, -1.0, -2.0], "choices": choices, "probabilities": [0.665, 0.245, 0.090]}

    result = worker.run_flat_scored(case, SimpleNamespace(
        access="inline", score_url="http://127.0.0.1/unused", instruction_file=instruction,
    ), {"score_choices": score, "apply_intake_policy": lambda verdicts: "reject"})
    assert len(contexts) == 6 and all(value.startswith(text + "\n\nDocument:") for value in contexts)
    assert result["implementation"]["instruction_sha256"] == hashlib.sha256(text.encode()).hexdigest()


@pytest.mark.parametrize("samples", [0, 1])
def test_coordinator_runs_authored_typed_workflow_with_conditional_scoring(tmp_path, samples):
    """Exercise the actual Node runtime and coordinator, with deterministic HTTP evidence."""
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import shutil
    import threading

    node = shutil.which("node")
    assert node, "Node must be available for the benchmark runner integration check"
    case = projection(tmp_path / "support")
    case.update(nda_id="fixture", policy={"version": "v1"})
    output = tmp_path / "comparison"
    (output / "actors").mkdir(parents=True)
    (output / "instructions").mkdir()
    actor = output / "actors/000.json"
    actor.write_text(json.dumps(case))
    text = "FIXTURE_INSTRUCTION: Apply documentary qualifications before choosing a supported label.\n"
    instruction = output / "instructions/authored.txt"
    instruction.write_text(text)
    gate, usage = tmp_path / "active.json", tmp_path / "usage.json"
    gate.write_text("{}")
    gate.chmod(0o600)
    usage.write_text('{"requests":[]}')
    samples_seen, score_items = [], []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            key = self.path.split("/ep/", 1)[1].split("/", 1)[0]
            assert json.loads(gate.read_text())["case_key"] == key
            rows = json.loads(usage.read_text())["requests"]
            if self.path.endswith("/chat/completions"):
                samples_seen.append(body)
                response = {
                    "choices": [{"index": 0, "finish_reason": "stop", "message": {
                        "role": "assistant", "reasoning_content": "FIXTURE_REASONING",
                        "content": '"entailed"',
                    }}],
                    "usage": {"prompt_tokens": 32, "completion_tokens": 7},
                }
                additions = [("sample", 32, body["max_tokens"], 7)]
            else:
                assert self.path.endswith("/natlang/score")
                score_items.extend(body["items"])
                response = {"results": [{
                    "log_probs": [-0.1, -2.0, -3.0], "tokens": [1, 1, 1], "prompt_tokens": 99,
                    **({"reasoning": True} if "reasoning" in item else {}),
                } for item in body["items"]]}
                additions = [("score", 33, 0, 0) for item in body["items"]
                             for _ in item["continuations"]]
            for kind, prompt, limit, completed in additions:
                rows.append({"request": len(rows) + 1, "case_key": key, "kind": kind,
                             "status": "completed", "prompt_tokens": prompt,
                             "output_token_limit": limit, "completion_tokens": completed})
            usage.write_text(json.dumps({"requests": rows}))
            data = json.dumps(response).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}/ep/{{case_key}}/v1"
    model = {"id": "fixture", "identity_sha256": "fixture-identity", "identity": {
        "model_id": "fixture", "episode_base_url_template": base,
        "score_url_template": base + "/natlang/score",
        "usage_path": str(usage), "active_case_path": str(gate),
    }}
    arm = {"id": "authored", "harness": "natlang-finite", "decision_samples": samples,
           "instruction_file": str(instruction), "instruction_sha256": author.sha(instruction)}
    manifest = {"manifest_id": "fixture-manifest", "configuration": {
        "name": "fixture", "node": node, "limits": {
            "context_tokens": 16384, "max_output_tokens": 257,
            "max_score_options": 24, "timeout_s": 30, "request_timeout_s": 10,
        },
    }}
    try:
        record = compare.run_cell(manifest, 0, {"id": case["id"], "sha256": author.sha(actor)},
                                  0, model, arm, "authored", output, "unused-fixture")
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    assert record["status"] == "success", record
    result = record["prediction"]
    assert result["implementation"]["instruction_sha256"] == hashlib.sha256(text.encode()).hexdigest()
    assert result["program"].endswith(text)
    assert result["configuration"]["decision_samples"] == samples
    assert len(samples_seen) == 6 * samples
    assert all(body["max_tokens"] == 257 for body in samples_seen)
    assert len(score_items) == 6
    assert all("FIXTURE_INSTRUCTION" in json.dumps(item["messages"]) for item in score_items)
    assert all((item.get("reasoning") == "FIXTURE_REASONING") == bool(samples) for item in score_items)
    assert result["usage"]["generation"]["completion_tokens"] == 42 * samples
    assert record["backend_usage"]["native_requests"] == 18 + 6 * samples
    assert record["backend_usage"]["unsettled_requests"] == 0
    assert json.loads(gate.read_text()) == {}
