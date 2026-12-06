"""Deterministic HTTP replies for actual isolated AppWorld actor integration tests.

This module supplies no live model, AppWorld gold or benchmark score. The tiny
state bridge is a transport fixture; official state grading is tested separately.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import threading


def replay_actor(root, directory, harness, scenario):
    sys.path.insert(0, str(root / "scripts"))
    import benchmark_appworld_compare as compare
    import benchmark_appworld_author as author
    import benchmark_appworld_relay as world_relay
    from benchmark_transport import HostRelay

    dependencies = Path(os.environ["NATLANG_BENCHMARK_DEPENDENCIES"])
    image = json.loads((dependencies / "python-image.json").read_text())[0]["Id"]
    container_name = os.environ["NATLANG_BENCHMARK_CONTAINER"]
    output = directory / "worker-output"
    output.mkdir()
    (directory / "private-gold.txt").write_text("WITHHELD_GOLD_SENTINEL")
    world_path = directory / "world.json"
    stderr_path = directory / "actor-stderr.txt"
    requests = []
    failed = []
    lock = threading.Lock()
    successful_js = (
        'await appworld.call_api("api_docs", "show_app_descriptions", {});\n'
        'await appworld.call_api("supervisor", "show_profile", {});\n'
        'await appworld.call_api("supervisor", "complete_task", {});\n'
        'return { summary: "Fixture completed" };'
    )
    successful_python = (
        'assert "WITHHELD_GOLD_SENTINEL" not in str(context)\n'
        'call_api("api_docs", "show_app_descriptions", {})\n'
        'call_api("supervisor", "show_profile", {})\n'
        'call_api("supervisor", "complete_task", {})\n'
        'final_answer({"summary": "Fixture completed"})\n'
    )

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            with lock:
                ordinal = len(requests)
                requests.append({"path": self.path, "body": body})
            assert self.path == "/ep/fixture/v1/chat/completions", self.path
            assert body["model"] == "fixture-model"
            status = 503 if scenario == "http-failure" and ordinal > 0 else 200
            if status != 200:
                failed.append(ordinal)
                response = {"error": {"message": "FIXTURE_PROVIDER_FAILURE", "type": "server_error"}}
            else:
                if harness == "natlang-executor":
                    code = successful_js
                    finish = True
                    if scenario == "http-failure":
                        code, finish = 'await appworld.call_api("api_docs", "show_app_descriptions", {});', False
                    elif scenario == "authored" and ordinal == 0:
                        code = 'return await complete(task);'
                    message = {"role": "assistant", "content": "", "tool_calls": [{
                        "id": "fixture-call-" + str(ordinal), "type": "function",
                        "function": {"name": "eval", "arguments": json.dumps({"code": code, "finish": finish})},
                    }]}
                else:
                    code = successful_python if scenario != "http-failure" else (
                        'call_api("api_docs", "show_app_descriptions", {})\nprint("FIXTURE_FIRST_STEP")\n')
                    if scenario == "authored":
                        code = code.replace('final_answer({"summary": "Fixture completed"})',
                                            'final_answer({"completed": True})')
                    message = {"role": "assistant", "content": "<code>\n" + code + "</code>"}
                response = {"id": "fixture", "object": "chat.completion", "model": "fixture-model",
                            "choices": [{"index": 0, "finish_reason": "stop", "message": message}],
                            "usage": {"prompt_tokens": 31, "completion_tokens": 17, "total_tokens": 48}}
            payload = json.dumps(response).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}/ep/fixture/v1"
    score = base + "/natlang/score"
    arm = {"id": "fixture", "harness": harness}
    if scenario == "authored":
        if harness == "natlang-executor":
            signature = '---\nargs:\n  task: "{ task_id: string; instruction: string; apps: string[] }"\nreturns: "{ summary: string }"\n---\n'
            files = {"workflow.nl": signature + "Call complete(task) and return its result.\n",
                     "workflow/complete.nl": signature + "Use appworld.call_api to complete the public task.\n"}
            entry = "workflow.nl"
        else:
            files = {"workflow.py": (
                "def run_workflow(task, call_api, run_agent):\n"
                "    docs = call_api('api_docs', 'show_app_descriptions', {})\n"
                "    result = run_agent('Complete the public task and return a completed boolean.', {'task': task, 'docs': docs})\n"
                "    assert result == {'completed': True}\n"
                "    return {'summary': 'Fixture completed'}\n")}
            entry = "workflow.py"
        artifact_harness = "natlang" if harness == "natlang-executor" else harness
        artifact = {"schema": "natlang.appworld-program/1", "harness": artifact_harness, "entry": entry, "files": files}
        # Exercise the actual author/actor boundary on exactly the same bytes.
        artifact = author.validate_artifact(artifact, artifact_harness)
        artifact_path = directory / "program.json"
        artifact_path.write_text(json.dumps(artifact))
        arm["program_file"] = str(artifact_path)
    limits = {"max_steps": 2, "max_model_calls": 8, "max_model_tokens": 8192,
              "max_output_tokens": 257, "max_score_options": 8, "context_tokens": 16384,
              "timeout_s": 45, "request_timeout_s": 5, "max_response_bytes": 1048576}
    manifest = {"configuration": {"node": os.environ["NATLANG_BENCHMARK_NODE"],
                                  "python_image_id": image, "limits": limits},
                "dependency_bundle": {"directory": str(dependencies), "mount": "/deps"}}
    model = {"identity_sha256": "fixture-model-identity", "identity": {"model_id": "fixture-model"}}
    bridge = f'''
import json, sys
from pathlib import Path
def emit(value):
    print(json.dumps(value), flush=True)
emit({{"schema":"natlang.appworld-api/1", "task_id":"fixture", "instruction":"Complete fixture task.",
      "apps":["api_docs","supervisor"], "max_requests":8, "max_line_bytes":65536}})
attempts = 0
for line in sys.stdin:
    message = json.loads(line)
    if message == {{"op":"finish"}}:
        receipt = {{"status":"saved","attempts":attempts,"dispatches":attempts,"rejected":0,"api_errors":0}}
        Path({str(world_path)!r}).write_text(json.dumps(receipt))
        emit(receipt)
        break
    attempts += 1
    assert set(message) == {{"op","app","api","arguments"}} and message["op"] == "call"
    assert message["app"] in ["api_docs", "supervisor"]
    emit({{"ok":True,"result":{{"fixture":"public response","apps":["supervisor"]}}}})
'''
    transport = HostRelay(base, score, 5)
    validation = None
    try:
        with transport:
            command = compare.actor_command(manifest, arm, model, output, transport, base, score, container_name)
            if scenario == "authored":
                validation_command = list(command)
                validation_command[validation_command.index("--output") + 1] = "/output/validation.json"
                validation_command.append("--validate-only")
                checked = subprocess.run(validation_command, stdin=subprocess.DEVNULL, capture_output=True, timeout=30)
                assert checked.returncode == 0, checked.stderr.decode()[-8000:]
                validation = json.loads((output / "validation.json").read_text())
                assert validation["schema"] == "natlang.appworld-program-validation/1"
                assert validation["status"] == "valid"
                assert validation["artifact_sha256"] == compare.sha(artifact_path)
                assert not requests, "compilation must not perform model work"
            observed_command = [sys.executable, "-u", "-c",
                "import json,subprocess,sys; raise SystemExit(subprocess.call(json.loads(sys.argv[1]),stderr=open(sys.argv[2],'w')))",
                json.dumps(command), str(stderr_path)]
            config = {"task_id": "fixture", "bridge": [sys.executable, "-u", "-c", bridge], "actor": observed_command,
                      "max_requests": 8, "max_line_bytes": 65536, "max_response_bytes": 1048576, "timeout_s": 55}
            receipt = world_relay.relay(config)
    finally:
        transport.close()
        subprocess.run(["docker", "rm", "-f", container_name], capture_output=True, timeout=15)
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    prediction = json.loads((output / "prediction.json").read_text()) if (output / "prediction.json").exists() else None
    world = json.loads(world_path.read_text()) if world_path.exists() else None
    return {"prediction": prediction, "world": world, "relay": receipt,
            "transport": transport.receipt(), "model_requests": requests, "failed_requests": len(failed),
            "validation": validation,
            "diagnostics": stderr_path.read_text()[-8000:] if stderr_path.exists() else ""}
