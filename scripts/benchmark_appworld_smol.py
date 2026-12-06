#!/usr/bin/env python3
"""Real, context-seeded smolagents AppWorld actor; never mount the world here."""
from __future__ import annotations

import ast
from contextlib import redirect_stdout
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path
import sys
import threading
import time
import urllib.request

from benchmark_appworld_worker import decode, exclusive_json, instruction, parser, program_artifact
from benchmark_harnesses import (
    CaseDeadline, HarnessInvocationError, SMOLAGENTS_VERSION, deadline, jsonable,
    package_receipt, verify_python_runtime,
)


class WorldClient:
    def __init__(self, incoming, outgoing, max_response_bytes):
        self.incoming, self.outgoing = incoming, outgoing
        self.max_response_bytes = max_response_bytes
        self.lock = threading.RLock()
        self.records = []
        self.header = self.receive()
        expected = {"schema", "task_id", "instruction", "apps", "max_requests", "max_line_bytes"}
        if (set(self.header) != expected or self.header["schema"] != "natlang.appworld-api/1"
                or not isinstance(self.header["task_id"], str)
                or not isinstance(self.header["instruction"], str)
                or not isinstance(self.header["apps"], list)
                or any(not isinstance(app, str) for app in self.header["apps"])
                or any(type(self.header[k]) is not int or self.header[k] <= 0
                       for k in ("max_requests", "max_line_bytes"))):
            raise ValueError("invalid public world greeting")

    def receive(self):
        raw = self.incoming.readline(self.max_response_bytes + 1)
        if not raw or len(raw) > self.max_response_bytes or not raw.endswith(b"\n"):
            raise ValueError("missing or oversized world response")
        value = decode(raw)
        if not isinstance(value, dict):
            raise ValueError("world response must be an object")
        return value

    def exchange(self, message):
        # Authored Python may compose concurrent semantic calls. Keep each API
        # request and its response together on this one full-duplex world pipe.
        with self.lock:
            raw = (json.dumps(message, ensure_ascii=False, allow_nan=False) + "\n").encode()
            if len(raw) > self.header["max_line_bytes"]:
                raise ValueError("world request exceeds declared frame limit")
            self.outgoing.write(raw)
            self.outgoing.flush()
            return self.receive()

    def call_api(self, app: str, api: str, arguments: dict) -> dict:
        """Call one documented public AppWorld API; returns its ok/result or error envelope.

        Args:
            app: Public application name, such as api_docs or supervisor.
            api: API name from the application's public documentation.
            arguments: The documented keyword arguments; use an empty object when none are required.
        """
        with self.lock:
            return self._call_api(app, api, arguments)

    def _call_api(self, app, api, arguments):
        if not isinstance(app, str) or not isinstance(api, str) or not isinstance(arguments, dict):
            raise ValueError("API call requires app, api and argument object")
        if len(self.records) >= self.header["max_requests"]:
            raise ValueError("public API attempt budget exhausted")
        record = {"tool": "call_api", "app": app, "api": api, "arguments": deepcopy(arguments),
                  "status": "dispatched"}
        self.records.append(record)
        started = time.monotonic()
        try:
            value = self.exchange({"op": "call", "app": app, "api": api, "arguments": arguments})
            if type(value.get("ok")) is not bool:
                raise ValueError("invalid API response envelope")
            record.update(status="completed", response=deepcopy(value))
            return value
        except BaseException as exc:
            record.update(status="failed", error_type=type(exc).__name__)
            raise
        finally:
            record["wall_time_s"] = time.monotonic() - started

    def finish(self):
        value = self.exchange({"op": "finish"})
        if value.get("status") != "saved":
            raise ValueError("world did not save its final state")
        return value


def score_tool(args, records):
    def score_choices(context: str, choices: list[str]) -> dict:
        """Score finite string answers with the configured real decision model.

        Args:
            context: Complete question, instructions and relevant evidence.
            choices: Distinct allowed string answers in their output order.
        """
        if (not isinstance(context, str) or not isinstance(choices, list) or not choices
                or any(not isinstance(value, str) for value in choices)
                or len(set(choices)) != len(choices)
                or sum(row["option_count"] for row in records) + len(choices) > args.max_score_options):
            raise ValueError("invalid decision choices or exhausted option budget")
        record = {"tool": "score_choices", "option_count": len(choices), "choices": choices,
                  "context": context, "status": "dispatched"}
        records.append(record)
        started = time.monotonic()
        try:
            payload = {"items": [{"messages": [{"role": "user", "content": context}],
                                  "continuations": [json.dumps(value, ensure_ascii=False) for value in choices],
                                  "open_reply": True}]}
            with urllib.request.urlopen(urllib.request.Request(
                args.score_url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"},
            ), timeout=args.request_timeout) as response:
                result = json.load(response)["results"][0]
            scores = result.get("log_probs")
            if (result.get("error") or not isinstance(scores, list) or len(scores) != len(choices)
                    or any(type(value) not in (int, float) or not math.isfinite(value) for value in scores)):
                raise ValueError("real decision scorer returned invalid evidence")
            weights = [math.exp(value - max(scores)) for value in scores]
            probabilities = [value / sum(weights) for value in weights]
            record.update(status="completed", log_probs=scores, probabilities=probabilities,
                          prompt_tokens=result.get("prompt_tokens"), option_tokens=result.get("tokens"))
            return {"choices": choices, "log_probs": scores, "probabilities": probabilities}
        except BaseException as exc:
            record.update(status="failed", error_type=type(exc).__name__)
            raise
        finally:
            record["wall_time_s"] = time.monotonic() - started
    return score_choices


def validate_program(path: Path):
    artifact, digest = program_artifact(path, "smolagents-context")
    module = ast.parse(artifact["files"]["workflow.py"], filename="workflow.py")
    functions = [node for node in module.body if isinstance(node, ast.FunctionDef) and node.name == "run_workflow"]
    if len(functions) != 1:
        raise ValueError("program must define one synchronous run_workflow function")
    args = functions[0].args
    if ([arg.arg for arg in args.args] != ["task", "call_api", "run_agent"] or args.posonlyargs
            or args.kwonlyargs or args.vararg or args.kwarg or args.defaults or functions[0].decorator_list):
        raise ValueError("required contract: run_workflow(task, call_api, run_agent)")
    compile(module, "workflow.py", "exec")
    return artifact, digest


def prediction(value):
    if isinstance(value, str):
        value = decode(value.encode())
    if not isinstance(value, dict) or set(value) != {"summary"} or not isinstance(value["summary"], str):
        raise ValueError("workflow must return exactly {summary: string}")
    return value


def main():
    args = parser().parse_args()
    if args.harness != "smolagents-context":
        raise ValueError("wrong actor harness")
    if args.validate_only:
        receipt = {"schema": "natlang.appworld-program-validation/1", "stage": "compile",
                   "artifact_sha256": hashlib.sha256(args.program_file.read_bytes()).hexdigest(), "status": "invalid", "diagnostics": [],
                   "validator": {"source_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), "python": sys.version}}
        try:
            validate_program(args.program_file)
            receipt["status"] = "valid"
        except Exception as exc:
            receipt["diagnostics"] = [f"{type(exc).__name__}: {exc}"[:4000]]
        exclusive_json(args.output, receipt)
        return 0 if receipt["status"] == "valid" else 1
    if not all((args.base_url, args.score_url, args.model_id)):
        raise ValueError("guarded model and real decision scorer are required")
    started = time.monotonic()
    world = WorldClient(sys.stdin.buffer, sys.stdout.buffer, args.max_response_bytes)
    task = {key: deepcopy(world.header[key]) for key in ("task_id", "instruction", "apps")}
    invocations, decisions = [], []
    record = {"schema": "natlang.appworld-prediction/1", "id": task["task_id"], "harness": args.harness,
              "status": "error", "prediction": None, "trace": invocations,
              "model_identity": {"model_id": args.model_id, "identity": args.model_identity},
              "configuration": {key: value for key, value in vars(args).items()
                                if key not in ("protocol_instruction", "actor_script")},
              "implementation": {"runner_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest()},
              "public_task_sha256": hashlib.sha256(json.dumps(task, sort_keys=True, ensure_ascii=False,
                                                    separators=(",", ":")).encode()).hexdigest()}
    try:
        with deadline(args.timeout), redirect_stdout(sys.stderr):
            from smolagents import CodeAgent, OpenAIServerModel, tool
            record["implementation"].update(package_receipt("smolagents", SMOLAGENTS_VERSION))
            if args.python_runtime:
                record["dependency_runtime"] = verify_python_runtime(args.python_runtime)
            prompt, record["instruction_sha256"] = instruction(args.instruction_file, args.protocol_instruction)
            model = OpenAIServerModel(
                model_id=args.model_id, api_base=args.base_url, api_key="benchmark-local",
                client_kwargs={"max_retries": 0, "timeout": args.request_timeout}, retry=False,
                temperature=args.temperature, max_tokens=args.max_output_tokens,
            )
            # A bound method is wrapped as a documented function for official tool conversion.
            def call_api(app: str, api: str, arguments: dict) -> dict:
                return world.call_api(app, api, arguments)
            call_api.__doc__ = WorldClient.call_api.__doc__
            tools = [tool(call_api), tool(score_tool(args, decisions))]

            def run_agent(prompt: str, context):
                if not isinstance(prompt, str) or not prompt.strip():
                    raise ValueError("run_agent requires a nonempty prompt")
                agent = CodeAgent(tools=tools, model=model, max_steps=args.max_steps,
                                  verbosity_level=0, add_base_tools=False, executor_type="local", stream_outputs=False)
                row = {"status": "started", "prompt": prompt}
                invocations.append(row)
                try:
                    result = agent.run(prompt + "\nThe public input is the Python variable context. "
                                       "Use call_api for every world interaction.",
                                       additional_args={"context": deepcopy(context)}, return_full_result=True)
                    full = result.dict()
                    row.update(status=result.state, trace=jsonable(full["steps"]), usage=jsonable(result.token_usage))
                    if result.state not in ("success", "max_steps_error"):
                        raise RuntimeError("CodeAgent terminated with " + str(result.state))
                    return result.output
                except (Exception, CaseDeadline) as exc:
                    captured = HarnessInvocationError(exc, implementation=record["implementation"],
                        trace_reader=agent.memory.get_full_steps, usage_reader=agent.monitor.get_total_token_counts)
                    row.update(captured.partial_result, status="error")
                    raise

            if args.program_file:
                artifact, record["program_sha256"] = validate_program(args.program_file)
                scope = {"__name__": "authored_appworld_workflow"}
                exec(compile(artifact["files"]["workflow.py"], "workflow.py", "exec"), scope)
                value = scope["run_workflow"](deepcopy(task), call_api, run_agent)
                record["mode"] = "authored-program"
            else:
                value = run_agent(prompt, task)
                record["mode"] = "instruction-specialization" if args.instruction_file else "matched-stateful"
            record["prediction"] = prediction(value)
            record["status"] = "success"
    except BaseException as exc:
        record["error"] = {"type": type(exc).__name__, "message": str(exc)[:2000]}
    finally:
        try:
            record["world_result"] = world.finish()
        except BaseException as exc:
            record["status"] = "error"
            record["world_error"] = {"type": type(exc).__name__, "message": str(exc)[:2000]}
        record["tool_calls"] = world.records
        record["usage"] = {"agent_invocations": len(invocations), "decision_calls": decisions,
                           "note": "Parent native receipts are authoritative for physical requests and tokens."}
        record["wall_time_s"] = time.monotonic() - started
        exclusive_json(args.output, jsonable(record))
    return 0 if record["status"] == "success" else 1


if __name__ == "__main__":
    raise SystemExit(main())
