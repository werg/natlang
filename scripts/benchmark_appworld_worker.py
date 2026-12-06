#!/usr/bin/env python3
"""Isolated AppWorld actor launcher; model traffic uses the existing private relay.

Mount only the selected actor, these transport helpers, frozen dependencies and
the actor output directory. The trusted coordinator owns native admission,
physical inference budgets, the world process and the detached state grader.
"""
from __future__ import annotations

import argparse
from contextlib import nullcontext
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from benchmark_harnesses import loopback_url
from benchmark_transport import worker_relay


TASK_INSTRUCTION = """Complete the supplied AppWorld task by using its public APIs.
Discover applications with api_docs.show_app_descriptions(), then inspect
api_docs.show_api_descriptions(app_name) and api_docs.show_api_doc(app_name, api_name).
The supervisor APIs show_profile() and show_account_passwords() provide the
simulated user's public task profile and application credentials. All of these
are ordinary metered API calls. Read the API documentation before relying on
arguments or response shapes. Each call returns an envelope: inspect ok and then
result, or the reported API error. Perform the requested changes and verify them
through the public APIs. Call supervisor.complete_task() only when the requested
work is complete. Return exactly an object with one string field, summary.
The final world state is graded separately. Describing a change does not perform
it. Do not invent API results or claim success after a failed operation.
"""


def decode(raw: bytes):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            if key in value:
                raise ValueError("duplicate JSON key")
            value[key] = item
        return value

    def invalid(_value):
        raise ValueError("nonfinite JSON value")

    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid)


def exclusive_json(path: Path, value):
    with path.open("x") as stream:
        json.dump(value, stream, ensure_ascii=False, allow_nan=False, indent=2)
        stream.write("\n")


def program_artifact(path: Path, harness: str):
    raw = path.read_bytes()
    if len(raw) > 262144:
        raise ValueError("program artifact exceeds 256 KiB")
    artifact = decode(raw)
    if not isinstance(artifact, dict) or set(artifact) != {"schema", "harness", "entry", "files"}:
        raise ValueError("invalid program artifact fields")
    artifact_harness = "natlang" if harness == "natlang-executor" else harness
    if artifact["schema"] != "natlang.appworld-program/1" or artifact["harness"] != artifact_harness:
        raise ValueError("program artifact identity mismatch")
    entry = "workflow.nl" if harness == "natlang-executor" else "workflow.py"
    files = artifact["files"]
    if artifact["entry"] != entry or not isinstance(files, dict) or entry not in files or not 1 <= len(files) <= 32:
        raise ValueError("invalid program entry or files")
    for name, source in files.items():
        parts = name.split("/")
        if (not name or name.startswith("/") or "\\" in name
                or any(part in ("", ".", "..") for part in parts)
                or not isinstance(source, str) or not source.strip()):
            raise ValueError("invalid program source path or content")
        if harness == "natlang-executor" and not name.endswith((".nl", ".ts")):
            raise ValueError("NatLang artifacts contain only .nl and .ts files")
    if harness == "smolagents-context" and set(files) != {"workflow.py"}:
        raise ValueError("Python artifact must be one workflow.py module")
    return artifact, hashlib.sha256(raw).hexdigest()


def instruction(path: Path | None, default: str) -> tuple[str, str | None]:
    if path is None:
        return default, None
    raw = path.read_bytes()
    value = raw.decode("utf-8")
    if not 20 <= len(value.strip()) <= 12000:
        raise ValueError("instruction artifact must contain 20 to 12000 characters")
    return default + "\nReusable workflow instructions:\n" + value, hashlib.sha256(raw).hexdigest()


def parser():
    value = argparse.ArgumentParser(description=__doc__)
    value.add_argument("--harness", choices=("natlang-executor", "smolagents-context"), required=True)
    value.add_argument("--actor-script", type=Path)
    value.add_argument("--node")
    value.add_argument("--runtime-module", type=Path)
    value.add_argument("--output", type=Path, required=True)
    value.add_argument("--transport-socket")
    value.add_argument("--base-url", type=loopback_url)
    value.add_argument("--score-url", type=loopback_url)
    value.add_argument("--model-id")
    value.add_argument("--model-identity")
    value.add_argument("--context-tokens", type=int, default=16384)
    value.add_argument("--max-steps", type=int, default=16)
    value.add_argument("--max-model-calls", type=int, default=32)
    value.add_argument("--max-model-tokens", type=int, default=16000)
    value.add_argument("--max-output-tokens", type=int, default=2048)
    value.add_argument("--max-score-options", type=int, default=32)
    value.add_argument("--max-response-bytes", type=int, default=1048576)
    value.add_argument("--timeout", type=float, default=600)
    value.add_argument("--request-timeout", type=float, default=120)
    value.add_argument("--temperature", type=float, default=0)
    value.add_argument("--program-file", type=Path)
    value.add_argument("--instruction-file", type=Path)
    value.add_argument("--python-runtime", type=Path)
    value.add_argument("--validate-only", action="store_true")
    value.add_argument("--protocol-instruction", default=TASK_INSTRUCTION)
    return value


def validate_args(args):
    for name in ("context_tokens", "max_steps", "max_model_calls", "max_model_tokens",
                 "max_output_tokens", "max_score_options", "max_response_bytes", "timeout", "request_timeout"):
        if getattr(args, name) <= 0:
            raise ValueError(name + " must be positive")
    if args.program_file and args.instruction_file:
        raise ValueError("choose executable program or instruction specialization")
    if args.validate_only:
        if args.program_file is None:
            raise ValueError("validation requires --program-file")
    elif not all((args.base_url, args.score_url, args.model_id, args.transport_socket)):
        raise ValueError("execution requires a guarded chat endpoint and real decision scorer")


def main():
    args = parser().parse_args()
    validate_args(args)
    if args.actor_script is None:
        raise ValueError("trusted launcher must select --actor-script")
    if args.harness == "natlang-executor" and (not args.node or not args.runtime_module):
        raise ValueError("NatLang requires an explicit official Node and frozen runtime module")
    endpoints = (args.base_url, args.score_url)
    relay = nullcontext(endpoints) if args.validate_only else worker_relay(
        args.transport_socket, *endpoints, args.request_timeout,
    )
    with relay as local:
        command = [args.node if args.harness == "natlang-executor" else sys.executable,
                   str(args.actor_script)]
        omit = {"actor_script", "node", "transport_socket", "base_url", "score_url"}
        for key, value in vars(args).items():
            if key in omit or value is None or value is False:
                continue
            command.append("--" + key.replace("_", "-"))
            if value is not True:
                command.append(str(value))
        if not args.validate_only:
            command += ["--base-url", local[0], "--score-url", local[1]]
        # Child stdout is exclusively the existing world protocol; diagnostics go
        # to stderr and its private receipt. No model result is a protocol frame.
        process = subprocess.Popen(command)
        try:
            return process.wait(timeout=args.timeout + 5)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()


if __name__ == "__main__":
    raise SystemExit(main())
