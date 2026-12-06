"""Real CodeAgent context-variable integration; every HTTP reply is a fixture.

The Docker cases require NATLANG_BENCHMARK_DEPENDENCIES and a ledger-owned
NATLANG_BENCHMARK_CONTAINER. They run through the production coordinator and
network-none Unix relay, without a real model or any benchmark gold.
"""
from argparse import Namespace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts import benchmark_compare as compare
from scripts import benchmark_harnesses as worker


@pytest.mark.parametrize("access", ["inline", "tools"])
@pytest.mark.parametrize("scored", [False, True])
def test_existing_codeagent_task_boundary_is_preserved(access, scored):
    case = {"id": "fixture", "sections": [{"section_id": "s1", "text": "source text"}]}
    args = Namespace(access=access, score_url="http://127.0.0.1/score" if scored else None)
    description = (
        "Complete the supplied NDA review. The apply_intake_policy tool implements "
        "the exact public policy and is available for the final disposition. "
    )
    if scored:
        description += (
            "The optional score_choices tool gives real decision-model likelihoods for "
            "allowed string choices. Include all relevant instructions and evidence in its context. "
        )
    public = dict(case)
    if access == "tools":
        description += "Use list_sections and read_section to read the complete contract. "
        public.pop("sections")
        public["section_ids"] = ["s1"]
    assert worker.task_text(case, args) == description + "\n\n" + json.dumps(public, ensure_ascii=False)
    assert case["sections"][0]["text"] == "source text"


@pytest.mark.parametrize("scenario", ["context", "legacy", "final", "http-failure"])
def test_official_codeagent_context_in_isolated_worker(tmp_path, scenario):
    dependency_path = os.environ.get("NATLANG_BENCHMARK_DEPENDENCIES")
    container = os.environ.get("NATLANG_BENCHMARK_CONTAINER")
    if not dependency_path or not container:
        pytest.skip("requires a frozen dependency bundle and ledger-owned Docker container")
    dependencies = Path(dependency_path)
    image = json.loads((dependencies / "python-image.json").read_text())[0]
    bundle = compare.dependency_bundle(dependencies, image)
    output = tmp_path / "experiment"
    (output / "actors").mkdir(parents=True)
    (output / "runs").mkdir()
    (output / "grader").mkdir()
    (output / "grader/gold.json").write_text("WITHHELD_GOLD_SENTINEL")
    case = {
        "schema": "natlang.contractnli-text-case/1", "id": "context-fixture",
        "nda_id": "nda-fixture", "source_groups": ["fixture-group"],
        "policy": {"version": "v1"}, "instruction": "Review the supplied hypotheses.",
        "clauses": [{"id": name, "hypothesis": "Fixture hypothesis " + name} for name in worker.CLAUSES],
        "sections": [{"section_id": "s1", "text": "UNIQUE_CONTEXT_DOCUMENT_SENTINEL"}],
    }
    actor = output / "actors/000.json"
    actor.write_text(json.dumps(case))
    expected = {"nda_id": case["nda_id"], "verdicts": {name: "entailed" for name in worker.CLAUSES},
                "disposition": "reject"}
    gate, usage = tmp_path / "active.json", tmp_path / "usage.json"
    gate.write_text("{}")
    gate.chmod(0o600)
    usage.write_text('{"requests":[]}')
    requests_seen = []
    successful_code = "\n".join([
        "assert case['id'] == 'context-fixture'",
        "assert len(case['sections']) == 1",
        "evidence = score_choices(case['instruction'] + '\\n' + case['sections'][0]['text'], "
        "['entailed', 'contradicted', 'not_mentioned'])",
        "label = evidence['choices'][max(range(3), key=lambda i: evidence['log_probs'][i])]",
        "verdicts = {clause['id']: label for clause in case['clauses']}",
        "answer = {'nda_id': case['nda_id'], 'verdicts': verdicts, "
        "'disposition': apply_intake_policy(verdicts)}",
        "case['id'] = 'generated-code-mutated-its-copy'",
        "final_answer(answer)",
    ])
    calls = {
        "context": ["<code>\n" + successful_code + "\n</code>"],
        "legacy": ["<code>\nfinal_answer(" + repr(expected) + ")\n</code>"],
        "final": ["<code>\nprint(case['nda_id'])\n</code>", json.dumps(expected)],
        "http-failure": ["<code>\nprint('FIRST_CONTEXT_STEP', case['nda_id'])\n</code>", None],
    }[scenario]
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            key = self.path.split("/ep/", 1)[1].split("/", 1)[0]
            assert json.loads(gate.read_text())["case_key"] == key
            with lock:
                requests_seen.append({"path": self.path, "body": body})
                records = json.loads(usage.read_text())["requests"]
                if self.path.endswith("/chat/completions"):
                    assert body["model"] == "fixture-model"
                    assert body["temperature"] == 0
                    assert (body.get("max_tokens") or body.get("max_completion_tokens")) == 257
                    content = calls.pop(0)
                    status = 503 if content is None else 200
                    response = ({"error": {"message": "FIXTURE_CONTEXT_PROVIDER_FAILURE", "type": "server_error"}}
                                if content is None else {
                        "id": "fixture-completion", "object": "chat.completion", "model": "fixture-model",
                        "choices": [{"index": 0, "finish_reason": "stop",
                                     "message": {"role": "assistant", "content": content}}],
                        "usage": {"prompt_tokens": 31, "completion_tokens": 17, "total_tokens": 48},
                    })
                    additions = [("sample", 31, 257, 0 if content is None else 17)]
                else:
                    assert self.path.endswith("/natlang/score")
                    item = body["items"][0]
                    assert item["open_reply"] is True
                    assert item["continuations"] == [json.dumps(value) for value in worker.VALUES]
                    assert case["sections"][0]["text"] in json.dumps(item["messages"])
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
    arm = {"id": "context", "harness": "smolagents" if scenario == "legacy" else "smolagents-context",
           "decision_access": scenario == "context"}
    manifest = {
        "manifest_id": "smol-context-fixture-" + scenario, "models": [model],
        "cases": [{"id": case["id"], "sha256": compare.sha(actor)}],
        "dependency_bundles": {"default": bundle},
        "configuration": {"name": "smol-context-fixture", "python_image_id": image["Id"],
                          "arms": [arm], "repetitions": 1, "limits": {
            "max_steps": 1 if scenario == "final" else 2, "max_output_tokens": 257,
            "max_score_options": 24, "temperature": 0.0, "timeout_s": 45, "request_timeout_s": 10,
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
    successful = scenario != "http-failure"
    assert record["status"] == ("success" if successful else "error"), (
        record, (output / "runs" / slug / "stderr.txt").read_text(),
    )
    assert result["implementation"]["package"] == "smolagents"
    assert result["implementation"]["version"] == "1.26.0"
    assert json.loads(gate.read_text()) == {}
    assert not calls
    assert "--network" in record["command"] and record["command"][record["command"].index("--network") + 1] == "none"
    assert not record["foreign_native_requests"]
    assert all("WITHHELD_GOLD_SENTINEL" not in json.dumps(row) for row in requests_seen)
    first_prompt = json.dumps(requests_seen[0]["body"]["messages"])
    assert first_prompt.count(case["sections"][0]["text"]) == 1
    assert result["id"] == case["id"]
    if successful:
        assert result["prediction"] == expected
    if scenario == "context":
        assert "Python variable case" in first_prompt
        assert len(requests_seen) == 2
        assert record["backend_usage"]["native_requests"] == 4
        assert result["tool_calls"][0]["status"] == "completed"
        assert result["tool_calls"][1]["tool"] == "apply_intake_policy"
    elif scenario == "legacy":
        assert "Python variable case" not in first_prompt
        assert len(requests_seen) == 1
    elif scenario == "final":
        assert result["harness_state"] == "max_steps_error"
        assert len(requests_seen) == 2
    else:
        assert result["partial_trace"] is True
        assert "FIRST_CONTEXT_STEP" in json.dumps(result["trace"])
        assert "FIXTURE_CONTEXT_PROVIDER_FAILURE" in json.dumps(result["error"])
        assert record["backend_usage"]["failed_requests"] == 1
        assert len(requests_seen) == 2
    gold = [{"id": case["id"], "source_groups": case["source_groups"], "expected": expected}]
    summary = compare.summarize(manifest, gold, output)
    metric = summary["metrics"][0]
    assert metric["expected"] == metric["completed"] == 1
    assert metric["failures"] == int(not successful)
    assert metric["exact_rate"] == int(successful)
