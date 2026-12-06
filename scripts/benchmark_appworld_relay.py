#!/usr/bin/env python3
"""Parent-owned, single-task JSON-lines relay between two isolated processes.

The trusted launcher supplies both commands; neither command is solver input.
Only bounded protocol frames cross the boundary, never process stderr, files,
environment, grading commands or host sockets. Docker lifecycle and resource
admission belong to the trusted launcher.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import select
import subprocess
import time

import sys

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))
from scripts.benchmark_appworld import decode, exclusive_json


class ProtocolError(ValueError):
    pass


class Pipe:
    """Bounded line reader and writer using one absolute monotonic deadline."""

    def __init__(self, process, deadline):
        self.process = process
        self.deadline = deadline
        self.pending = bytearray()
        self.reader = process.stdout.fileno()
        self.writer = process.stdin.fileno()
        os.set_blocking(self.reader, False)
        os.set_blocking(self.writer, False)

    def remaining(self):
        left = self.deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError("relay deadline")
        return left

    def read(self, limit):
        while True:
            end = self.pending.find(b"\n")
            if end >= 0:
                if end + 1 > limit:
                    raise ProtocolError("frame exceeds byte limit")
                frame = bytes(self.pending[:end + 1])
                del self.pending[:end + 1]
                return frame
            if len(self.pending) >= limit:
                raise ProtocolError("unterminated or oversized frame")
            if not select.select([self.reader], [], [], self.remaining())[0]:
                raise TimeoutError("relay read deadline")
            chunk = os.read(self.reader, min(4096, limit - len(self.pending)))
            if not chunk:
                if self.pending:
                    raise ProtocolError("unterminated frame")
                return None
            self.pending.extend(chunk)

    def write(self, frame):
        remaining = memoryview(frame)
        while remaining:
            if not select.select([], [self.writer], [], self.remaining())[1]:
                raise TimeoutError("relay write deadline")
            remaining = remaining[os.write(self.writer, remaining):]

    def close_input(self):
        self.process.stdin.close()

    def wait(self):
        return self.process.wait(timeout=self.remaining())


def object_frame(raw):
    if raw is None:
        raise ProtocolError("unexpected EOF")
    try:
        value = decode(raw)
    except (ValueError, RecursionError) as exc:
        raise ProtocolError("invalid upstream JSON") from exc
    if not isinstance(value, dict):
        raise ProtocolError("expected upstream object")
    return value


def validate_config(config):
    expected = {"task_id", "bridge", "actor", "max_requests", "max_line_bytes",
                "max_response_bytes", "timeout_s"}
    if not isinstance(config, dict) or set(config) != expected:
        raise ValueError("unexpected relay configuration fields")
    if not isinstance(config["task_id"], str) or not config["task_id"]:
        raise ValueError("task_id required")
    for role in ("bridge", "actor"):
        command = config[role]
        if (not isinstance(command, list) or not command
                or any(not isinstance(arg, str) or not arg for arg in command)):
            raise ValueError("trusted command must be a nonempty argument list")
    for key in ("max_requests", "max_line_bytes", "max_response_bytes", "timeout_s"):
        if type(config[key]) is not int or config[key] <= 0:
            raise ValueError(f"{key} must be a positive integer")


def relay(config):
    """Return a terminal receipt; the caller must retain failures, never retry."""
    validate_config(config)
    started = time.monotonic()
    deadline = started + config["timeout_s"]
    max_calls = config["max_requests"]
    max_request = config["max_line_bytes"]
    max_response = config["max_response_bytes"]
    receipt = {"task_id": config["task_id"], "status": "error",
               "forwarded_attempts": 0, "actor_frames": 0,
               "request_bytes": 0, "response_bytes": 0}
    processes = {}
    try:
        def spawn(role):
            process = subprocess.Popen(config[role], stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                       bufsize=0)
            processes[role] = process
            return Pipe(process, deadline)

        def response():
            raw = bridge.read(max_response)
            value = object_frame(raw)
            receipt["response_bytes"] += len(raw)
            return raw, value

        bridge = spawn("bridge")
        greeting, header = response()
        if (header.get("schema") != "natlang.appworld-api/1"
                or header.get("task_id") != config["task_id"]
                or header.get("max_requests") != max_calls
                or header.get("max_line_bytes") != max_request
                or not isinstance(header.get("instruction"), str)
                or not isinstance(header.get("apps"), list)
                or not all(isinstance(app, str) for app in header["apps"])
                or set(header) != {"schema", "task_id", "instruction", "apps",
                                   "max_requests", "max_line_bytes"}):
            raise ProtocolError("bridge greeting identity mismatch")
        actor = spawn("actor")
        actor.write(greeting)
        while True:
            frame = actor.read(max_request)
            if frame is None:
                raise ProtocolError("actor disconnected without finish")
            receipt["actor_frames"] += 1
            receipt["request_bytes"] += len(frame)
            try:
                message = decode(frame)
            except (ValueError, RecursionError):
                message = None  # bridge counts malformed bounded requests
            finish = message == {"op": "finish"}
            if not finish:
                if receipt["forwarded_attempts"] >= max_calls:
                    raise ProtocolError("actor request budget exhausted")
                receipt["forwarded_attempts"] += 1
            bridge.write(frame)
            raw, value = response()
            if finish:
                if (set(value) != {"status", "attempts", "dispatches", "rejected", "api_errors"}
                        or value["status"] != "saved"
                        or any(type(value[k]) is not int or value[k] < 0
                               for k in ("attempts", "dispatches", "rejected", "api_errors"))
                        or value["attempts"] != receipt["forwarded_attempts"]
                        or value["dispatches"] + value["rejected"] != value["attempts"]
                        or value["api_errors"] > value["dispatches"]):
                    raise ProtocolError("bridge did not save a consistent attempt")
                receipt["bridge_result"] = value
                bridge.close_input()
                if bridge.read(max_response) is not None or bridge.wait() != 0:
                    raise ProtocolError("bridge did not terminate cleanly")
                actor.write(raw)
                actor.close_input()
                if actor.read(max_request) is not None or actor.wait() != 0:
                    raise ProtocolError("actor did not terminate cleanly")
                receipt["status"] = "saved"
                break
            if type(value.get("ok")) is not bool:
                raise ProtocolError("bridge returned a non-API response")
            actor.write(raw)
    except (OSError, ValueError, TimeoutError, subprocess.TimeoutExpired) as exc:
        receipt["error_type"] = type(exc).__name__
        # Do not record exception text from untrusted input or runtime stderr.
        if isinstance(exc, ProtocolError):
            receipt["error"] = str(exc)
    finally:
        for role, process in processes.items():
            process.stdin.close()
            process.stdout.close()
            if process.poll() is None:
                process.kill()
            process.wait()
            receipt[role + "_exit"] = process.returncode
        receipt["wall_time_s"] = time.monotonic() - started
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    raw = args.config.read_bytes()
    config = decode(raw)
    validate_config(config)
    args.output_dir.mkdir(parents=True, exist_ok=False)
    exclusive_json(args.output_dir / "claim.json",
                   {"task_id": config["task_id"], "config_sha256": hashlib.sha256(raw).hexdigest(),
                    "limits": {key: config[key] for key in
                               ("max_requests", "max_line_bytes", "max_response_bytes", "timeout_s")}})
    receipt = relay(config)
    exclusive_json(args.output_dir / "result.json", receipt)
    print(json.dumps(receipt, allow_nan=False))
    return 0 if receipt["status"] == "saved" else 1


if __name__ == "__main__":
    raise SystemExit(main())
