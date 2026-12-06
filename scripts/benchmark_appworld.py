#!/usr/bin/env python3
"""Development-only AppWorld API bridge and detached official state grader.

Run the bridge in a trusted, isolated environment, not in the solver's container.
The solver receives only the JSON-line channel, never AppWorld's data, dependency
tree, process, or output mounts. The bridge never evaluates solver-supplied code.
Reference verification and grading are separate trusted commands, not tools.
"""
from __future__ import annotations

import argparse
from contextlib import redirect_stdout
import json
import math
import os
from pathlib import Path
import re
import sys
from typing import Any, BinaryIO, TextIO
from urllib.parse import quote

PACKAGE_VERSION = "0.1.3.post1"
SAVE_MARKER = "NatLang benchmark state saved"
RESERVED_ARGUMENTS = {"client", "show", "track", "raise_on_failure", "self"}


def emit(stream: TextIO, value: dict) -> None:
    stream.write(json.dumps(value, allow_nan=False) + "\n")
    stream.flush()


def reject_constant(value: str) -> None:
    raise ValueError(f"non-JSON constant: {value}")


def unique_object(pairs: list[tuple[str, Any]]) -> dict:
    result: dict = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def finite_float(value: str) -> float:
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("nonfinite JSON number")
    return number


def decode(raw: bytes) -> Any:
    return json.loads(raw.decode("utf-8"), parse_constant=reject_constant,
                      parse_float=finite_float, object_pairs_hook=unique_object)


def verified_routes(world: Any) -> dict[tuple[str, str], str]:
    """Bind the public data docs to the actual installed Requester routes."""
    from appworld.api_docs import prepare_api_docs

    routes = {}
    for app in world.task.allowed_apps:
        if app == "admin" or app not in world.apis:
            continue
        actual = {doc["api_name"]: doc["path"] for doc in
                  prepare_api_docs(app, include_private_apis=True)}
        for api, doc in world.task.api_docs[app].items():
            if api not in world.apis[app]:
                continue
            path = doc["path"]
            if path != actual.get(api) or not path.startswith(f"/{app}/"):
                raise ValueError(f"public API route identity mismatch: {app}.{api}")
            routes[app, api] = path
    if not routes:
        raise ValueError("no documented public AppWorld routes")
    return routes


def path_arguments(route: str, arguments: dict) -> dict:
    """Requester substitutes path params as raw strings; protect route identity.

    A value must remain one URL segment even after decoding. Do not silently
    route slash/dot-segment/percent/control input to another endpoint.
    """
    safe = dict(arguments)
    for name in re.findall(r"\{([^{}]+)\}", route):
        value = arguments.get(name)
        if type(value) not in (str, int):
            raise ValueError(f"missing or invalid path parameter: {name}")
        segment = str(value)
        if (not segment or segment in (".", "..")
                or any(c in "/\\%?#{}" or ord(c) < 32 or ord(c) == 127 for c in segment)):
            raise ValueError(f"path parameter must be one literal segment: {name}")
        safe[name] = quote(segment, safe="")
    return safe


def api_error(exc: Exception) -> dict:
    response = {"ok": False, "error": "AppWorld rejected the API request.",
                "error_type": type(exc).__name__}
    # The pinned Requester raises this exact envelope for HTTP errors. Only
    # pass structured 4xx application bodies; never traceback or a 5xx body.
    match = re.fullmatch(r"Response status code is (4[0-9][0-9]):\n(.*)", str(exc), re.DOTALL)
    if match:
        try:
            body = decode(match[2].encode("utf-8"))
            if isinstance(body, (dict, list)):
                response.update(status_code=int(match[1]), detail=body)
        except (ValueError, RecursionError):
            pass
    return response


def public_call(world: Any, routes: dict[tuple[str, str], str], message: Any) -> tuple[dict, bool]:
    """Return a response and whether an actual public API was dispatched."""
    invalid = {"ok": False, "error": "Expected a public app/API name and JSON arguments."}
    if not isinstance(message, dict) or set(message) != {"op", "app", "api", "arguments"}:
        return invalid, False
    app, api, arguments = message["app"], message["api"], message["arguments"]
    if (message["op"] != "call" or not isinstance(app, str) or not isinstance(api, str)
            or not isinstance(arguments, dict)
            or any(not re.fullmatch(r"[a-z][a-z0-9_]*", name) for name in (app, api))
            or app == "admin" or app not in world.task.allowed_apps or app not in world.apis
            or api not in world.apis[app] or api == "access_token_from"
            or (app, api) not in routes):
        return invalid, False
    if any(key.startswith("_") or key in RESERVED_ARGUMENTS for key in arguments):
        return {"ok": False, "error": "Transport/engine arguments are not public API parameters."}, False
    try:
        arguments = path_arguments(routes[app, api], arguments)
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}, False
    try:
        # AppWorld's ApiCollection wraps only public APIs. No getattr, dynamic
        # imports, arbitrary Python, raw HTTP routes, or time overrides.
        result = world.apis[app][api](**arguments)
    except Exception as exc:
        # Ordinary app errors are useful to an agent, but never expose traceback,
        # internal data paths, or exception representations.
        return api_error(exc), True
    return {"ok": True, "result": result}, True


def run_protocol(world: Any, routes: dict[tuple[str, str], str],
                 incoming: BinaryIO, outgoing: TextIO, *,
                 max_requests: int, max_line_bytes: int) -> dict:
    """One bounded task; count rejected and failed requests as attempts too."""
    counters = {"attempts": 0, "dispatches": 0, "rejected": 0, "api_errors": 0}
    emit(outgoing, {"schema": "natlang.appworld-api/1", "task_id": world.task_id,
                    "instruction": world.task.instruction,
                    "apps": sorted({app for app, _ in routes}),
                    "max_requests": max_requests, "max_line_bytes": max_line_bytes})
    while True:
        raw = incoming.readline(max_line_bytes + 1)
        if not raw:
            return {"status": "interrupted", **counters}
        if len(raw) > max_line_bytes or not raw.endswith(b"\n"):
            if counters["attempts"] < max_requests:
                counters["attempts"] += 1
                counters["rejected"] += 1
            return {"status": "invalid_frame", **counters}
        try:
            message = decode(raw)
        except (ValueError, RecursionError):
            message = None
        if message == {"op": "finish"}:
            # AppWorld 0.1.3.post1 saves the final database on execute().
            # This constant program is trusted plumbing, not solver code.
            with redirect_stdout(sys.stderr):
                result = world.execute(f"print({SAVE_MARKER!r})")
            if result.strip() != SAVE_MARKER:
                return {"status": "save_failed", **counters}
            return {"status": "saved", **counters}
        if counters["attempts"] >= max_requests:
            return {"status": "budget_exhausted", **counters}
        counters["attempts"] += 1
        with redirect_stdout(sys.stderr):
            response, dispatched = public_call(world, routes, message)
        if dispatched:
            counters["dispatches"] += 1
            counters["api_errors"] += int(not response["ok"])
        else:
            counters["rejected"] += 1
        # Complete JSON result or a terminal failure, never silently clip it.
        emit(outgoing, response)


def exclusive_json(path: Path, value: dict) -> None:
    with path.open("x", encoding="utf-8") as stream:
        emit(stream, value)
        os.fsync(stream.fileno())


def paths(root: Path, experiment: str, task_id: str) -> tuple[Path, Path, Path]:
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", experiment):
        raise ValueError("experiment must be a short identifier")
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", task_id):
        raise ValueError("task ID must be a short identifier")
    base = root / "experiments" / "outputs" / experiment
    return base / "claims" / f"{task_id}.json", base / "claims" / f"{task_id}.result.json", base / "tasks" / task_id


def validate_task_split(task_id: str, split: str, command: str, load_task_ids) -> None:
    if split not in {"train", "dev", "test_normal", "test_challenge"}:
        raise ValueError("unsupported official AppWorld split")
    if command == "reference" and split != "dev":
        raise ValueError("trusted reference controls remain development-only")
    if task_id not in load_task_ids(split):
        raise ValueError("task does not belong to the explicitly declared split")


def begin_attempt(root: Path, experiment: str, task_id: str, kind: str,
                  limits: dict, *, split: str = "dev") -> Path:
    claim, result, task_dir = paths(root, experiment, task_id)
    if task_dir.exists() or result.exists():
        raise FileExistsError("attempt already has output; never overwrite or silently retry")
    claim.parent.mkdir(parents=True, exist_ok=True)
    exclusive_json(claim, {"task_id": task_id, "experiment": experiment, "kind": kind,
                           "limits": limits, "package": PACKAGE_VERSION, "split": split})
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--task-id", required=True)
    parser.add_argument("--experiment", required=True)
    parser.add_argument("--split", choices=("train", "dev", "test_normal", "test_challenge"), default="dev",
                        help="explicit official split; trusted reference controls remain dev-only")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve")
    serve.add_argument("--max-requests", type=int, required=True)
    serve.add_argument("--max-line-bytes", type=int, required=True)
    sub.add_parser("reference", help="trusted upstream compiled solution; never a solver tool")
    sub.add_parser("grade", help="fresh trusted process; aggregate official grade only")
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    os.environ["APPWORLD_ROOT"] = str(root)
    from importlib.metadata import version
    if version("appworld") != PACKAGE_VERSION:
        raise ValueError(f"expected AppWorld {PACKAGE_VERSION}")
    from appworld import AppWorld, load_task_ids
    validate_task_split(args.task_id, args.split, args.command, load_task_ids)
    claim, receipt, task_dir = paths(root, args.experiment, args.task_id)

    if args.command == "grade":
        from appworld.evaluator import evaluate_task
        if not claim.is_file() or not receipt.is_file() or not (task_dir / "dbs").is_dir():
            raise ValueError("no complete saved attempt to grade")
        saved = json.loads(receipt.read_text())
        declared = json.loads(claim.read_text())
        identity = {"task_id": args.task_id, "experiment": args.experiment}
        if saved.get("split", "dev") != args.split or declared.get("split", "dev") != args.split:
            raise ValueError("attempt split identity mismatch")
        if (any(record.get(key) != value for record in (saved, declared)
                for key, value in identity.items())
                or saved.get("kind") != declared.get("kind")
                or declared.get("package") != PACKAGE_VERSION):
            raise ValueError("attempt identity mismatch")
        if saved.get("status") != "saved":
            raise ValueError("attempt did not finish and save; retain it as a failure")
        grade_path = receipt.with_name(f"{args.task_id}.grade.json")
        if grade_path.exists():
            raise FileExistsError("grade already exists")
        with redirect_stdout(sys.stderr):
            tracker = evaluate_task(task_id=args.task_id, experiment_name=args.experiment,
                                    suppress_errors=True, save_report=False)
        if tracker.num_tests <= 0 or tracker.total_count != tracker.num_tests:
            raise ValueError("official evaluator returned an incomplete or empty test count")
        grade = {"task_id": args.task_id, "experiment": args.experiment,
                 "success": tracker.success, "passed": tracker.pass_count,
                 "failed": tracker.fail_count, "tests": tracker.num_tests}
        exclusive_json(grade_path, grade)
        emit(sys.stdout, grade)
        return 0

    limits = {}
    if args.command == "serve":
        if args.max_requests <= 0 or args.max_line_bytes <= 0:
            raise ValueError("request and frame limits must be positive")
        limits = {"max_requests": args.max_requests, "max_line_bytes": args.max_line_bytes}
    receipt = begin_attempt(root, args.experiment, args.task_id, args.command, limits, split=args.split)
    result = {"status": "error"}
    try:
        if args.command == "reference":
            # Official verify_tasks procedure, used only in the grader's trust
            # domain. It must not be used as an author or execution arm.
            with redirect_stdout(sys.stderr), AppWorld(
                task_id=args.task_id, experiment_name=args.experiment,
                raise_on_failure=False, ground_truth_mode="full",
            ) as world:
                code = world.task.ground_truth.compiled_solution_code
                output = world.execute(code + "\nsolution(apis, requester)")
                result = {"status": "reference_failed" if output.startswith("Execution failed.")
                          else "saved"}
        else:
            with redirect_stdout(sys.stderr):
                world = AppWorld(task_id=args.task_id, experiment_name=args.experiment,
                                 load_ground_truth=False, allow_datetime_change=False,
                                 add_login_shortcut=False,
                                 max_api_calls_per_interaction=args.max_requests,
                                 raise_on_extra_parameters=True)
            try:
                with redirect_stdout(sys.stderr):
                    routes = verified_routes(world)
                result = run_protocol(world, routes, sys.stdin.buffer, sys.stdout, **limits)
            finally:
                with redirect_stdout(sys.stderr):
                    world.close()
    except BaseException as exc:
        result = {"status": "error", "error_type": type(exc).__name__}
        raise
    finally:
        exclusive_json(receipt, {"task_id": args.task_id, "experiment": args.experiment,
                                 "kind": args.command, "split": args.split, **result})
    emit(sys.stdout, result)
    return 0 if result["status"] == "saved" else 1


if __name__ == "__main__":
    sys.exit(main())
