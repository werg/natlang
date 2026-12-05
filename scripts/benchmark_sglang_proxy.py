#!/usr/bin/env python3
"""Bounded OpenAI + real continuation-scoring bridge to one frozen SGLang model.

The optional SSH tunnel exposes an authenticated loopback listener. Its private
upstream credential stays on the host; actors receive only guarded chat/scoring
routes. Use the memory ledger.
"""
from __future__ import annotations

import argparse
from collections.abc import Mapping
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import signal
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from benchmark_backends import CaseAdmission, RequestBudget, process_identity, write_json
from benchmark_sglang_launch import private_api_key


def post(url, body, timeout, *, api_key):
    request = urllib.request.Request(url, json.dumps(body).encode(),
                                     {"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        detail = exc.read(8192).decode("utf-8", errors="replace").replace(api_key, "<redacted-upstream-key>")
        raise RuntimeError(f"SGLang HTTP {exc.code}: {detail}") from exc


def verify_upstream_auth(upstream, api_key, timeout=3):
    """Fail before serving if actors could reach a raw, unmetered model route."""
    denied = {}
    for route in ("/generate", "/v1/chat/completions"):
        request = urllib.request.Request(upstream + route, b"{}",
                                         {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout):
                pass
        except urllib.error.HTTPError as exc:
            if exc.code not in (401, 403):
                raise RuntimeError(f"raw upstream route is not authentication protected: {route} ({exc.code})") from None
            denied[route] = exc.code
        else:
            raise RuntimeError(f"raw upstream route is not authentication protected: {route}")
    request = urllib.request.Request(upstream + "/model_info",
                                     headers={"Authorization": f"Bearer {api_key}"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        live_info = json.load(response)
    return live_info, denied


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class SGLangBridge:
    def __init__(self, *, upstream, tokenizer, identity, budget, max_output_tokens, context_tokens, upstream_key):
        self.upstream = upstream.rstrip("/")
        self._upstream_key = upstream_key
        self.tokenizer, self.identity, self.budget = tokenizer, identity, budget
        self.max_output_tokens, self.context_tokens = max_output_tokens, context_tokens

    def prompt_ids(self, messages, *, tools=None, reasoning=None):
        messages = json.loads(json.dumps(messages))
        for message in messages:
            for call in message.get("tool_calls") or []:
                function = call.get("function", {})
                if isinstance(function.get("arguments"), str):
                    function["arguments"] = json.loads(function["arguments"])
        if reasoning is not None:
            marker = "NATLANG_ANSWER_BOUNDARY_6a2f9c81"
            rendered = self.tokenizer.apply_chat_template(
                messages + [{"role": "assistant", "reasoning_content": reasoning, "content": marker}],
                tools=tools, tokenize=False, add_generation_prompt=False, preserve_thinking=True,
                enable_thinking=False)
            prefix, found, _ = rendered.rpartition(marker)
            if not found:
                raise ValueError("fixed-reasoning answer boundary was not rendered")
            return self.tokenizer.encode(prefix, add_special_tokens=False)
        rendered = self.tokenizer.apply_chat_template(messages, tools=tools, tokenize=True,
                                                      add_generation_prompt=True, enable_thinking=False)
        if isinstance(rendered, Mapping):
            rendered = rendered["input_ids"]
        if hasattr(rendered, "tolist"):
            rendered = rendered.tolist()
        if rendered and isinstance(rendered[0], list):
            if len(rendered) != 1:
                raise ValueError("a benchmark request must render exactly one prompt")
            rendered = rendered[0]
        if not rendered:
            raise ValueError("chat template produced an empty prompt")
        return [int(token) for token in rendered]

    def call(self, kind, path, body, prompt_tokens, output_tokens, *, output_cap=None):
        record = self.budget.reserve(kind, prompt_tokens, output_tokens, output_cap=output_cap)
        if kind == "sample":
            body = {**body, "max_tokens": record["output_token_limit"]}
        try:
            response = post(self.upstream + path, body, self.budget.timeout_s, api_key=self._upstream_key)
            with self.budget.lock:
                record["status"] = "completed"
                record["elapsed_s"] = time.time() - record["started_at"]
                usage = response.get("usage") or response.get("meta_info") or {}
                record["observed_prompt_tokens"] = usage.get("prompt_tokens")
                record["completion_tokens"] = int(usage.get("completion_tokens", 0))
                self.budget.persist()
            return response
        except Exception as exc:
            with self.budget.lock:
                record["status"] = "failed"
                record["error_type"] = type(exc).__name__
                record["elapsed_s"] = time.time() - record["started_at"]
                self.budget.persist()
            raise

    def chat(self, body):
        if body.get("stream") or int(body.get("n", 1)) != 1:
            raise ValueError("benchmark requires one nonstreaming sample")
        request = dict(body)
        request["model"] = self.identity["model_id"]
        requested = int(request.pop("max_completion_tokens", 0) or request.get("max_tokens") or self.max_output_tokens)
        request["max_tokens"] = min(requested, self.max_output_tokens)
        if requested < 1:
            raise ValueError("positive output limit required")
        request.setdefault("temperature", 0.0)
        request.setdefault("top_p", 1.0)
        request.setdefault("repetition_penalty", 1.0)
        request.setdefault("seed", 42)
        request["chat_template_kwargs"] = {"enable_thinking": False}
        # This CPU-only endpoint calls the same OpenAIServingChat normalization
        # and renderer as generation, including final-assistant/prefill handling.
        # It does not generate tokens or consume a native model-request allowance.
        tokenized = post(self.upstream + "/v1/tokenize", request, self.budget.timeout_s,
                         api_key=self._upstream_key)
        ids = tokenized.get("tokens")
        if (not isinstance(ids, list) or not ids
                or any(not isinstance(token, int) or isinstance(token, bool) for token in ids)
                or tokenized.get("count") != len(ids)):
            raise ValueError("benchmark-canonical-chat-tokenization-invalid")
        available_output = self.context_tokens - len(ids)
        if available_output < 1:
            raise ValueError("benchmark-context-capacity-exceeded; input was not truncated")
        response = self.call("sample", "/v1/chat/completions", request, len(ids), requested,
                             output_cap=min(self.max_output_tokens, available_output))
        if response.get("usage", {}).get("prompt_tokens") != len(ids):
            raise RuntimeError("benchmark-chat-template-token-accounting-mismatch")
        return response

    def score(self, body):
        results = []
        for item in body.get("items") or []:
            try:
                options = item.get("continuations") or item.get("options") or []
                if len(options) < 2 or not all(isinstance(value, str) for value in options):
                    raise ValueError("at least two string continuations are required")
                reasoning = item.get("reasoning")
                if reasoning is not None and not isinstance(reasoning, str):
                    raise ValueError("reasoning must be a fixed string")
                prefix = self.prompt_ids(item.get("messages") or [], reasoning=reasoning)
                continuations = [self.tokenizer.encode(option, add_special_tokens=False) for option in options]
                if not prefix or any(not value for value in continuations):
                    raise ValueError("nonempty prompt and continuations required")
                if any(len(prefix) + len(value) + 1 > self.context_tokens for value in continuations):
                    raise ValueError("benchmark-context-capacity-exceeded; input was not truncated")
            except Exception as exc:
                results.append({"error": f"decision-unsupported: invalid score input: {type(exc).__name__}: {exc}",
                                "prompt_tokens": 0, "completion_tokens": 0, "model_requests": 0})
                continue
            prompt_work, physical_completion, completed_requests, attempted_requests = 0, 0, 0, 0
            try:
                log_probs, counts = [], []
                for continuation in continuations:
                    ids = prefix + continuation
                    attempted_requests += 1
                    response = self.call("score", "/generate", {
                        "input_ids": ids, "return_logprob": True, "logprob_start_len": len(prefix) - 1,
                        "sampling_params": {"temperature": 0.0, "max_new_tokens": 1,
                                            "repetition_penalty": 1.0, "sampling_seed": 42}},
                        len(ids), 1)
                    meta = response["meta_info"]
                    prompt_work += int(meta["prompt_tokens"])
                    physical_completion += int(meta["completion_tokens"])
                    completed_requests += 1
                    # Same offset contract as SGLangActor._sglang_score_bound:
                    # index zero is the final prefix token, then exactly the option.
                    entries = meta["input_token_logprobs"][1:]
                    if len(entries) != len(continuation) or [int(row[1]) for row in entries] != continuation:
                        raise RuntimeError("sglang-continuation-token-alignment-failed")
                    values = [float(row[0]) for row in entries]
                    if not all(math.isfinite(value) for value in values):
                        raise RuntimeError("sglang-returned-nonfinite-option-score")
                    log_probs.append(sum(values))
                    counts.append(len(continuation))
                result = {"log_probs": log_probs, "tokens": counts, "prompt_tokens": prompt_work,
                          "context_tokens": len(prefix), "completion_tokens": 0,
                          "physical_completion_tokens": physical_completion, "model_requests": completed_requests}
                if item.get("open_reply"):
                    result["open_reply"] = True
                if reasoning is not None:
                    result["reasoning"] = True
                results.append(result)
            except Exception as exc:
                results.append({"error": f"decision-score-failed: {type(exc).__name__}: {exc}",
                                "prompt_tokens": prompt_work, "context_tokens": len(prefix),
                                "completion_tokens": 0, "physical_completion_tokens": physical_completion,
                                "model_requests": completed_requests, "attempted_requests": attempted_requests,
                                "usage_complete": False})
        return {"results": results}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", default="http://127.0.0.1:9540")
    parser.add_argument("--ssh-target")
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--upstream-api-key-file", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--max-requests", type=int, default=1200)
    parser.add_argument("--max-total-tokens", type=int, default=20_000_000)
    parser.add_argument("--max-output-tokens", type=int, default=1024)
    parser.add_argument("--max-case-requests", type=int, default=32)
    parser.add_argument("--max-case-tokens", type=int, default=500_000)
    parser.add_argument("--max-case-output-tokens", type=int, default=4096)
    parser.add_argument("--timeout", type=float, default=120.0)
    parser.add_argument("--max-seconds", type=float, default=3600.0)
    args = parser.parse_args()
    identity = json.loads(args.identity.read_text())
    upstream_key = private_api_key(args.upstream_api_key_file)
    if identity.get("upstream_auth") != "private-file-bearer" or identity.get("health_generation") is not False:
        raise ValueError("frozen upstream must require private authentication with health generation disabled")
    for name in ("tokenizer.json", "tokenizer_config.json", "chat_template.jinja", "config.json",
                 "configuration_lfm3.py"):
        digest = hashlib.sha256((args.snapshot / name).read_bytes()).hexdigest()
        if digest != identity["snapshot_files"][name]["sha256"]:
            raise ValueError(f"local tokenizer/configuration differs from frozen server: {name}")
    from transformers import AutoTokenizer
    tokenizer = AutoTokenizer.from_pretrained(args.snapshot, local_files_only=True, trust_remote_code=True)
    upstream = args.upstream
    tunnel = None
    server = None
    stop = threading.Event()
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, lambda *_: stop.set())
    try:
        if args.ssh_target:
            remote = urllib.parse.urlparse(upstream)
            if remote.hostname not in ("127.0.0.1", "localhost") or remote.scheme != "http":
                raise ValueError("SSH tunnel requires an explicit HTTP loopback upstream")
            local_port = free_port()
            tunnel = subprocess.Popen(
                ["ssh", "-T", "-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
                 "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=2",
                 "-L", f"127.0.0.1:{local_port}:127.0.0.1:{remote.port or 80}", args.ssh_target],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            upstream = f"http://127.0.0.1:{local_port}"
        live_info = None
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline and not stop.is_set():
            try:
                live_info, denied = verify_upstream_auth(upstream, upstream_key)
                break
            except (OSError, urllib.error.URLError):
                if tunnel is not None and tunnel.poll() is not None:
                    raise RuntimeError("benchmark SSH tunnel exited")
                stop.wait(0.25)
        if live_info is None:
            raise RuntimeError("frozen SGLang upstream is not ready")
        expected_path = identity["command"][identity["command"].index("--model-path") + 1]
        if live_info.get("model_path") != expected_path:
            raise ValueError("live model path differs from recorded frozen server")
        admission = CaseAdmission(args.output.with_suffix(".active-case.json"))
        budget = RequestBudget(args.max_requests, args.max_total_tokens, args.timeout,
                               max_case_requests=args.max_case_requests, max_case_tokens=args.max_case_tokens,
                               max_case_output_tokens=args.max_case_output_tokens,
                               report_path=args.output.with_suffix(".usage.json"), admission=admission)
        bridge = SGLangBridge(upstream=upstream, tokenizer=tokenizer, identity=identity, budget=budget,
                              max_output_tokens=args.max_output_tokens, context_tokens=identity["context_tokens"],
                              upstream_key=upstream_key)

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def respond(self, code, body):
                data = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                if self.path.split("?")[0].endswith("/benchmark/usage"):
                    self.respond(200, budget.snapshot())
                elif self.path.endswith("/models"):
                    self.respond(200, {"object": "list", "data": [{"id": identity["model_id"], "object": "model"}]})
                else:
                    self.respond(404, {"error": "unknown benchmark route"})

            def do_POST(self):
                try:
                    path = self.path.split("?")[0].rstrip("/")
                    parts = path.split("/")
                    case_key = parts[2] if len(parts) > 3 and parts[1] == "ep" else "default"
                    admission.require(case_key)
                    length = int(self.headers.get("Content-Length", "0"))
                    if length > 2_000_000:
                        raise ValueError("benchmark request body exceeds limit")
                    body = json.loads(self.rfile.read(length))
                    with budget.case(case_key):
                        if path.endswith("/natlang/score"):
                            result = bridge.score(body)
                        elif path.endswith("/chat/completions"):
                            result = bridge.chat(body)
                        else:
                            self.respond(404, {"error": "unknown benchmark route"})
                            return
                    self.respond(200, result)
                except Exception as exc:
                    self.respond(400, {"error": {"message": str(exc), "type": type(exc).__name__}})

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        server.daemon_threads = True
        threading.Thread(target=server.serve_forever, daemon=True).start()
        port = server.server_address[1]
        metadata = {**identity, "process": process_identity(), "bridge_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                    "budget_adapter_sha256": hashlib.sha256(Path(__file__).with_name("benchmark_backends.py").read_bytes()).hexdigest(),
                    "base_url": f"http://127.0.0.1:{port}/v1",
                    "episode_base_url_template": f"http://127.0.0.1:{port}/ep/{{case_key}}/v1",
                    "chat_url_template": f"http://127.0.0.1:{port}/ep/{{case_key}}/v1/chat/completions",
                    "score_url_template": f"http://127.0.0.1:{port}/ep/{{case_key}}/v1/natlang/score",
                    "case_key_rule": "unique URL-safe model__arm__split__case__attempt; monotonic accounting, no resets",
                    "score_url": f"http://127.0.0.1:{port}/v1/natlang/score",
                    "usage_path": str(budget.report_path), "active_case_path": str(admission.path),
                    "input_truncation": False, "scoring_accounting": "aggregate-forward-work-v2",
                    "upstream_unauthenticated_status": denied,
                    "chat_tokenization": "authenticated-upstream-v1-tokenize-v2; CPU only",
                    "output_budget_policy": "atomic-sampling-clamp-v2; score forwards remain indivisible",
                    "reasoning_mode": "enable_thinking=false requests an empty thinking prefix; generated reasoning remains possible",
                    "upstream_expires_at_unix": identity.get("expires_at_unix"),
                    "scoring": "native-assistant-prefix-input-logprobs; one unused generated token per option",
                    "limits": {"max_requests": args.max_requests, "max_reserved_tokens": args.max_total_tokens,
                               "per_case_requests": args.max_case_requests,
                               "per_case_reserved_tokens": args.max_case_tokens,
                               "per_case_generated_tokens": args.max_case_output_tokens,
                               "max_output_tokens": args.max_output_tokens}}
        ready_at = time.time()
        metadata.update({"ready_at_unix": ready_at, "expires_at_unix": ready_at + args.max_seconds,
                         "lifetime_seconds": args.max_seconds})
        write_json(args.output, metadata)
        budget.persist()
        print(json.dumps({"event": "benchmark-lfm3-ready", "base_url": metadata["base_url"],
                          "score_url": metadata["score_url"], "identity": str(args.output)}), flush=True)
        deadline = time.monotonic() + args.max_seconds
        while not stop.wait(1):
            if time.monotonic() >= deadline:
                break
            if tunnel is not None and tunnel.poll() is not None:
                raise RuntimeError("benchmark SSH tunnel exited")
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()
        if tunnel is not None:
            tunnel.terminate()
            try:
                tunnel.wait(timeout=5)
            except subprocess.TimeoutExpired:
                tunnel.kill()
                tunnel.wait()


if __name__ == "__main__":
    main()
