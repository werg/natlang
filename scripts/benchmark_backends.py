#!/usr/bin/env python3
"""Frozen, bounded Tinker backends for paired harness benchmarks.

Reuse the research proxy's real Inkling renderer, tool protocol and logprob scorer.
This module never creates a training client or saves, deletes, or updates weights.
Run through the host's memory ledger. No paid-model fallback is permitted.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass, field
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time
from typing import Any
import urllib.request

REPO = Path(os.environ.get("NATLANG_REPO", Path(__file__).resolve().parents[1])).resolve()
if str(REPO / "training/neuralese") not in sys.path:
    sys.path.insert(0, str(REPO / "training/neuralese"))
from natlang_neuralese.common.jsonio import write_json_durable as write_json

FREE_BASE = "thinkingmachines/Inkling-2-Mini:peft:65536:free"


def _dependencies():
    for path in (REPO / "scripts/neuralese_data", REPO / "training/neuralese", REPO):
        if str(path) not in sys.path:
            sys.path.insert(0, str(path))
    import tinker
    from tinker.lib.retry_handler import RetryConfig
    from score_decision_teacher import load_tinker_api_key, load_tinker_renderer_and_tokenizer
    from tinker_rl_loop import TinkerSamplingProxy
    return tinker, RetryConfig, load_tinker_api_key, load_tinker_renderer_and_tokenizer, TinkerSamplingProxy


def process_identity(pid: int | None = None) -> dict[str, Any]:
    pid = os.getpid() if pid is None else pid
    stat = Path(f"/proc/{pid}/stat").read_text().split(") ", 1)[1].split()
    return {"pid": pid, "start_ticks": int(stat[19]),
            "boot_id": Path("/proc/sys/kernel/random/boot_id").read_text().strip()}


class CaseAdmission:
    """A host-only lease. Worker-controlled URLs cannot mint additional budgets."""
    def __init__(self, path: Path):
        self.path = path.expanduser().resolve()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            descriptor = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            payload = self.read()
            if payload.get("case_key"):
                raise RuntimeError("benchmark-case-admission-already-owned")
        else:
            with os.fdopen(descriptor, "w") as stream:
                stream.write("{}\n")

    def read(self) -> dict[str, Any]:
        try:
            payload = json.loads(self.path.read_text())
        except (OSError, ValueError) as exc:
            raise PermissionError("benchmark-case-admission-unavailable") from exc
        if not isinstance(payload, dict):
            raise PermissionError("benchmark-case-admission-invalid")
        return payload

    def require(self, case_key: str) -> None:
        payload = self.read()
        if (not case_key or case_key == "default" or payload.get("case_key") != case_key
                or not isinstance(payload.get("manifest_id"), str) or not payload["manifest_id"]):
            raise PermissionError("benchmark-case-not-admitted")


@dataclass
class RequestBudget:
    """Reserve worst-case token work before dispatch; failed requests still count."""
    max_requests: int
    max_tokens: int
    timeout_s: float
    records: list[dict[str, Any]] = field(default_factory=list)
    reserved_tokens: int = 0
    max_case_requests: int = 32
    max_case_tokens: int = 500_000
    max_case_output_tokens: int = 4096
    report_path: Path | None = None
    admission: CaseAdmission | None = None
    local: threading.local = field(default_factory=threading.local, repr=False)
    lock: threading.RLock = field(default_factory=threading.RLock, repr=False)

    def __post_init__(self) -> None:
        if self.report_path is not None:
            self.report_path.parent.mkdir(parents=True, exist_ok=True)

    def persist(self) -> None:
        if self.report_path is not None:
            write_json(self.report_path, self.snapshot())

    @contextmanager
    def case(self, key: str):
        previous = getattr(self.local, "case_key", "default")
        self.local.case_key = key
        try:
            yield
        finally:
            self.local.case_key = previous

    def reserve(self, kind: str, prompt_tokens: int, output_tokens: int, *,
                output_cap: int | None = None) -> dict[str, Any]:
        with self.lock:
            case_key = getattr(self.local, "case_key", "default")
            if self.admission is not None:
                self.admission.require(case_key)
            if len(self.records) >= self.max_requests:
                raise RuntimeError("benchmark-request-budget-exhausted")
            prior = [row for row in self.records if row["case_key"] == case_key]
            if len(prior) >= self.max_case_requests:
                raise RuntimeError("benchmark-case-request-budget-exhausted")
            remaining_tokens = self.max_tokens - self.reserved_tokens - prompt_tokens
            remaining_case_tokens = self.max_case_tokens - prompt_tokens - sum(
                row["prompt_tokens"] + row["output_token_limit"] for row in prior)
            used_output = sum(row.get("completion_tokens", row["output_token_limit"]) for row in prior)
            remaining_output = self.max_case_output_tokens - used_output
            requested_output = output_tokens
            if kind == "sample":
                if output_tokens < 1:
                    raise ValueError("benchmark sampling requires a positive output limit")
                # Reserve the effective limit under the same lock as all checks.
                # Concurrent and unfinished calls retain their full reservation.
                output_tokens = min(output_tokens, remaining_tokens, remaining_case_tokens, remaining_output)
                if output_cap is not None:
                    output_tokens = min(output_tokens, output_cap)
                if output_tokens < 1:
                    if remaining_tokens < 1:
                        raise RuntimeError("benchmark-token-budget-exhausted")
                    if remaining_case_tokens < 1:
                        raise RuntimeError("benchmark-case-token-budget-exhausted")
                    if remaining_output < 1:
                        raise RuntimeError("benchmark-case-output-budget-exhausted")
                    raise RuntimeError("benchmark-output-capacity-exhausted")
            else:
                # A score forward is indivisible, including SGLang's trigger token.
                if remaining_tokens < output_tokens:
                    raise RuntimeError("benchmark-token-budget-exhausted")
                if remaining_case_tokens < output_tokens:
                    raise RuntimeError("benchmark-case-token-budget-exhausted")
                if remaining_output < output_tokens:
                    raise RuntimeError("benchmark-case-output-budget-exhausted")
            record = {"request": len(self.records) + 1, "case_key": case_key, "kind": kind,
                      "prompt_tokens": prompt_tokens, "requested_output_token_limit": requested_output,
                      "output_token_limit": output_tokens,
                      "status": "dispatched", "started_at": time.time()}
            self.reserved_tokens += prompt_tokens + output_tokens
            self.records.append(record)
            self.persist()
            return record

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            return {"max_requests": self.max_requests, "max_tokens": self.max_tokens,
                    "reserved_tokens": self.reserved_tokens,
                    "case_limits": {"requests": self.max_case_requests, "reserved_tokens": self.max_case_tokens,
                                    "generated_tokens": self.max_case_output_tokens},
                    "requests": [dict(record) for record in self.records]}


class _BoundedFuture:
    def __init__(self, value: Any, budget: RequestBudget, record: dict[str, Any]):
        self.value, self.budget, self.record = value, budget, record

    def future(self):
        return self

    def result(self, timeout=None):
        target = self.value.future() if callable(getattr(self.value, "future", None)) else self.value
        seconds = min(float(timeout), self.budget.timeout_s) if timeout is not None else self.budget.timeout_s
        try:
            result = target.result(timeout=seconds)
            with self.budget.lock:
                self.record["status"] = "completed"
                self.record["elapsed_s"] = time.time() - self.record["started_at"]
                if self.record["kind"] == "sample":
                    self.record["completion_tokens"] = sum(len(seq.tokens) for seq in result.sequences)
                self.budget.persist()
            return result
        except Exception as exc:
            with self.budget.lock:
                self.record["status"] = "failed"
                self.record["error_type"] = type(exc).__name__
                self.record["elapsed_s"] = time.time() - self.record["started_at"]
                self.budget.persist()
            raise


class BudgetedSampler:
    """Count native sampling/scoring calls, including each scored continuation."""
    def __init__(self, client: Any, budget: RequestBudget):
        self.client, self.budget = client, budget

    def sample(self, prompt, *, num_samples, sampling_params, **kwargs):
        if num_samples != 1:
            raise ValueError("benchmark supports one sample per dispatch")
        record = self.budget.reserve("sample", len(prompt.to_ints()), int(sampling_params.max_tokens))
        effective = sampling_params.model_copy(update={"max_tokens": record["output_token_limit"]})
        return _BoundedFuture(self.client.sample(
            prompt, num_samples=num_samples, sampling_params=effective, **kwargs), self.budget, record)

    def compute_logprobs(self, prompt, **kwargs):
        record = self.budget.reserve("score", len(prompt.to_ints()), 0)
        return _BoundedFuture(self.client.compute_logprobs(prompt, **kwargs), self.budget, record)


@contextmanager
def tinker_backend(*, model_path: str | None = None, label: str = "inkling-base",
                   key_file: str | None = None, max_requests: int = 128,
                   max_total_tokens: int = 2_000_000, max_output_tokens: int = 1024,
                   max_prompt_tokens: int = 16384, timeout_s: float = 120.0,
                   usage_path: Path | None = None, max_case_requests: int = 32,
                   max_case_tokens: int = 500_000, max_case_output_tokens: int = 4096,
                   active_case_path: Path | None = None):
    """Yield (proxy, identity, budget); the selected sampler stays fixed until close."""
    if max_requests < 1 or max_total_tokens < 1 or timeout_s <= 0:
        raise ValueError("positive request, token and time limits are required")
    if max_output_tokens < 1 or max_prompt_tokens < 1 or max_output_tokens + max_prompt_tokens > 61440:
        raise ValueError("prompt plus output limits must fit the existing 61,440-token renderer limit")
    if model_path and not model_path.startswith("tinker://"):
        raise ValueError("model_path must be an explicit frozen tinker:// checkpoint")
    tinker, RetryConfig, key_loader, renderer_loader, Proxy = _dependencies()
    api_key = key_loader(key_file)
    credential_fingerprint = hashlib.sha256(api_key.encode()).hexdigest()[:12]
    service = tinker.ServiceClient(display_name="natlang-frozen-benchmark", api_key=api_key)
    proxy = None
    try:
        rest = tinker.RestClient(api_key=api_key)
        who = rest.whoami().result(timeout=timeout_s)
        account = {field: getattr(who, field, None) for field in ("user_urn", "org_urn")}
        account["credential_fingerprint"] = credential_fingerprint
        checkpoint_info = None
        if model_path:
            try:
                info = rest.get_weights_info_by_tinker_path(model_path).result(timeout=timeout_s)
                checkpoint_info = {"base_model": info.base_model, "is_lora": info.is_lora, "lora_rank": info.lora_rank}
                if info.base_model != FREE_BASE:
                    raise ValueError("checkpoint is not bound to the approved free-tier base model")
            except tinker.NotFoundError:
                # Some server versions expose weights metadata but not sampler_weights metadata.
                # Actual sampler resolution below must still attest the exact approved base before work.
                checkpoint_info = {"metadata_status": 404, "sampler_resolution_required": True}
        retry = RetryConfig(enable_retry_logic=False, max_connections=1, progress_timeout=timeout_s)
        sampler = service.create_sampling_client(
            model_path=model_path, base_model=None if model_path else FREE_BASE, retry_config=retry).result()
        actual_base = sampler.get_base_model()
        if actual_base != FREE_BASE:
            raise ValueError("sampler resolved a different base model; no paid fallback is allowed")
        renderer, tokenizer = renderer_loader(sampler, FREE_BASE)
        budget = RequestBudget(max_requests, max_total_tokens, timeout_s,
                               max_case_requests=max_case_requests, max_case_tokens=max_case_tokens,
                               max_case_output_tokens=max_case_output_tokens, report_path=usage_path,
                               admission=CaseAdmission(active_case_path) if active_case_path is not None else None)
        bounded = BudgetedSampler(sampler, budget)
        class CaseProxy(Proxy):
            def _handle_chat_completion(self, episode_key, body):
                if body.get("stream") or int(body.get("n", 1)) != 1:
                    raise ValueError("benchmark requires nonstreaming single-sample requests")
                with budget.case(episode_key):
                    if budget.admission is not None:
                        budget.admission.require(episode_key)
                    return super()._handle_chat_completion(episode_key, body)

            def _handle_natlang_score(self, episode_key, body):
                with budget.case(episode_key):
                    if budget.admission is not None:
                        budget.admission.require(episode_key)
                    return super()._handle_natlang_score(episode_key, body)
        proxy = CaseProxy(bounded, renderer, tokenizer, model_label=label,
                      default_temperature=0.0, default_top_p=1.0,
                      default_max_tokens=max_output_tokens, cap_max_tokens=True,
                      max_prompt_tokens=max_prompt_tokens, sample_timeout_s=timeout_s,
                      score_decisions=True)
        proxy.start()
        source = REPO / "scripts/neuralese_data/tinker_rl_loop.py"
        identity = {"schema": "natlang.benchmark-backend/1", "backend": "tinker",
                    "label": label, "model_id": label, "base_model": actual_base, "model_path": model_path,
                    "account": account, "process": process_identity(),
                    "checkpoint_info": checkpoint_info,
                    "revision_note": "Tinker checkpoint path is fixed; base ID is provider-managed",
                    "renderer": type(renderer).__name__,
                    "sdk_version": importlib.metadata.version("tinker"),
                    "renderer_version": importlib.metadata.version("tml-renderers"),
                    "proxy_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                    "adapter_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                    "scorer_sha256": hashlib.sha256(
                        (REPO / "scripts/neuralese_data/score_decision_teacher.py").read_bytes()).hexdigest(),
                    "scoring_frame": "native-assistant-text-v2",
                    "scoring_accounting": "aggregate-forward-work-v2",
                    "output_budget_policy": "atomic-sampling-clamp-v2; score forwards remain indivisible",
                    "repo_commit": subprocess.check_output(
                        ["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip(),
                    "base_url": f"http://127.0.0.1:{proxy.port}/v1",
                    "chat_url": proxy.episode_url("default"),
                    "episode_base_url_template": f"http://127.0.0.1:{proxy.port}/ep/{{case_key}}/v1",
                    "chat_url_template": f"http://127.0.0.1:{proxy.port}/ep/{{case_key}}/v1/chat/completions",
                    "score_url_template": f"http://127.0.0.1:{proxy.port}/ep/{{case_key}}/v1/natlang/score",
                    "case_key_rule": "unique URL-safe model__arm__split__case__attempt; monotonic accounting, no resets",
                    "usage_path": str(usage_path) if usage_path else None,
                    "active_case_path": str(budget.admission.path) if budget.admission is not None else None,
                    "score_url": f"http://127.0.0.1:{proxy.port}/v1/natlang/score",
                    "limits": {"max_requests": max_requests, "max_reserved_tokens": max_total_tokens,
                               "max_prompt_tokens": max_prompt_tokens, "max_output_tokens": max_output_tokens,
                               "request_timeout_s": timeout_s, "sdk_retries": False,
                               "per_case_requests": max_case_requests,
                               "per_case_reserved_tokens": max_case_tokens,
                               "per_case_generated_tokens": max_case_output_tokens},
                    "native_state": False, "child_delegation": False}
        budget.persist()
        yield proxy, identity, budget
    finally:
        if proxy is not None:
            proxy.stop()
        service.close("errored" if sys.exc_info()[0] else "success").result(timeout=timeout_s)


def check(args):
    """Metadata, generation, and the same two-option scoring API used by NatLang."""
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tinker, _, key_loader, _, _ = _dependencies()
    api_key = key_loader(args.key_file)
    capabilities = tinker.RestClient(api_key=api_key).get_server_capabilities().result(timeout=args.timeout)
    model_names = [getattr(model, "model_name", "") for model in capabilities.supported_models]
    if FREE_BASE not in model_names:
        raise RuntimeError("free-tier model is not listed by this account")
    report = {"schema": "natlang.benchmark-health/1", "free_base_available": True, "models": []}
    models = [] if args.only_trained else [(None, "inkling-base")]
    if args.only_trained and not args.model_path:
        raise ValueError("--only-trained requires --model-path")
    if args.model_path:
        models.append((args.model_path, "inkling-trained"))
    failures = 0
    for path, label in models:
        item = {"label": label, "model_path": path, "status": "starting"}
        report["models"].append(item)
        write_json(args.output, report)
        try:
            with tinker_backend(model_path=path, label=label, key_file=args.key_file,
                                max_requests=3, max_total_tokens=4096,
                                max_output_tokens=64, max_prompt_tokens=2048, timeout_s=args.timeout) as (proxy, identity, budget):
                item["identity"] = identity
                started = time.monotonic()
                def post(url, body):
                    request = urllib.request.Request(url, json.dumps(body).encode(),
                                                     {"Content-Type": "application/json"})
                    with urllib.request.urlopen(request, timeout=args.timeout + 5) as response:
                        return json.load(response)
                try:
                    sample = post(proxy.episode_url("health"), {"model": label, "messages": [
                        {"role": "user", "content": "Reply with exactly OK."}],
                        "max_tokens": 64, "temperature": 0.0, "top_p": 1.0, "seed": 42})
                    item["generation"] = sample
                    write_json(args.output, report)
                    scores = post(identity["score_url"], {"items": [{
                        "messages": [{"role": "user", "content": "Is a cat an animal? Answer yes or no."}],
                        "continuations": ["yes", "no"], "open_reply": True}]})
                    item["scoring"] = scores
                    result = scores["results"][0]
                    lps = result.get("log_probs", [])
                    item["logprob_finite"] = len(lps) == 2 and all(math.isfinite(float(lp)) for lp in lps)
                    if not item["logprob_finite"]:
                        raise RuntimeError("actual-options-api-did-not-return-two-finite-logprobs")
                    item["status"] = "passed"
                finally:
                    item["elapsed_s"] = time.monotonic() - started
                    item["budget"] = budget.snapshot()
                    write_json(args.output, report)
        except Exception as exc:
            item["status"] = "failed"
            item["error_type"] = type(exc).__name__
            item["http_status"] = getattr(exc, "status_code", None)
            failures += 1
        write_json(args.output, report)
        print(json.dumps({"event": "benchmark-backend-health", "label": label,
                          "status": item["status"], "logprob_finite": item.get("logprob_finite"),
                          "usage": item.get("generation", {}).get("usage"),
                          "error_type": item.get("error_type")}), flush=True)
    return 1 if failures else 0


def serve(args):
    args.output.parent.mkdir(parents=True, exist_ok=True)
    stop = threading.Event()
    for signum in (signal.SIGINT, signal.SIGTERM):
        signal.signal(signum, lambda *_: stop.set())
    with tinker_backend(model_path=args.model_path, label=args.label, key_file=args.key_file,
                        max_requests=args.max_requests, max_total_tokens=args.max_total_tokens,
                        max_output_tokens=args.max_output_tokens, max_prompt_tokens=args.max_prompt_tokens,
                        timeout_s=args.timeout, usage_path=args.output.with_suffix(".usage.json"),
                        max_case_requests=args.max_case_requests, max_case_tokens=args.max_case_tokens,
                        max_case_output_tokens=args.max_case_output_tokens,
                        active_case_path=args.output.with_suffix(".active-case.json")) as (proxy, identity, budget):
        ready_at = time.time()
        identity.update({"ready_at_unix": ready_at, "expires_at_unix": ready_at + args.max_seconds,
                         "lifetime_seconds": args.max_seconds})
        write_json(args.output, identity)
        print(json.dumps({"event": "benchmark-backend-ready", **identity}), flush=True)
        deadline = time.monotonic() + args.max_seconds
        while not stop.wait(min(1.0, max(0.0, deadline - time.monotonic()))):
            if time.monotonic() >= deadline:
                break
        write_json(args.output.with_suffix(".usage.json"), budget.snapshot())
        with proxy._lock:
            captures = {key: list(value) for key, value in proxy._captures.items()}
        write_json(args.output.with_suffix(".captures.json"), captures)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("check", "serve"):
        cmd = sub.add_parser(name)
        cmd.add_argument("--model-path", help="explicit frozen Tinker sampler checkpoint; omit for free base")
        cmd.add_argument("--key-file", help="optional existing key file (never copied to output)")
        cmd.add_argument("--timeout", type=float, default=120.0)
        cmd.add_argument("--output", type=Path, required=True)
        if name == "check":
            cmd.add_argument("--only-trained", action="store_true")
        if name == "serve":
            cmd.add_argument("--label", default="inkling-base")
            cmd.add_argument("--max-requests", type=int, default=128)
            cmd.add_argument("--max-total-tokens", type=int, default=2_000_000)
            cmd.add_argument("--max-output-tokens", type=int, default=1024)
            cmd.add_argument("--max-prompt-tokens", type=int, default=16384)
            cmd.add_argument("--max-seconds", type=float, default=3600.0)
            cmd.add_argument("--max-case-requests", type=int, default=32)
            cmd.add_argument("--max-case-tokens", type=int, default=500_000)
            cmd.add_argument("--max-case-output-tokens", type=int, default=4096)
    args = parser.parse_args()
    return check(args) if args.command == "check" else serve(args)


if __name__ == "__main__":
    raise SystemExit(main())
