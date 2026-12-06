#!/usr/bin/env python3
"""Frozen matched AppWorld comparisons using the existing world/model relays.

Run through memory_ledger.py with the three named containers declared. Actors
receive public API access only. Official state grading runs in a separate trusted
process. Resume fills only unstarted cells; an interrupted cell is a failure.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import random
import statistics
import stat
import subprocess
import sys
import time

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))
from scripts.benchmark_appworld import decode, exclusive_json
from scripts.benchmark_appworld_relay import relay as world_relay
from scripts.benchmark_compare import (
    admitted_case, atomic_json, backend_usage, dependency_bundle, native_records,
    no_secrets, process_identity, read_json, runtime_hash, safe_id, sha, canonical,
)
from scripts.benchmark_harnesses import loopback_url
from scripts.benchmark_transport import HostRelay

SCHEMA = "natlang.appworld-comparison/1"
SOURCES = (
    "scripts/benchmark_appworld_compare.py", "scripts/benchmark_appworld.py",
    "scripts/benchmark_appworld_relay.py", "scripts/benchmark_appworld_worker.py",
    "scripts/benchmark_appworld_actor.mjs", "scripts/benchmark_appworld_smol.py",
    "scripts/benchmark_compare.py", "scripts/benchmark_transport.py",
    "scripts/benchmark_harnesses.py", "scripts/benchmark_backends.py",
    "scripts/benchmark_sglang_proxy.py", "scripts/benchmark_appworld_author.py",
)
HARNESS_NAMES = {"natlang-executor", "smolagents-context"}
SPLITS = {"train", "dev", "test_normal", "test_challenge"}
DEFAULT_LIMITS = {
    "max_steps": 16, "max_output_tokens": 2048, "max_model_calls": 32,
    "max_model_tokens": 16384, "max_score_options": 32,
    "context_tokens": 12000, "timeout_s": 600, "request_timeout_s": 120,
    "max_requests": 180, "max_line_bytes": 65536, "max_response_bytes": 1048576,
    "session_native_requests": 1400, "session_reserved_tokens": 9000000,
    "session_generated_tokens": 400000,
}


def utc():
    return datetime.now(timezone.utc).isoformat()


def opaque_inventory(root, paths):
    """Fingerprint bytes without interpreting task or evaluator contents."""
    root = Path(root)
    files = set()
    for relative in paths:
        path = root / relative
        if not path.exists():
            raise ValueError("a declared data/dependency path is missing")
        files.update(p for p in path.rglob("*") if p.is_file()) if path.is_dir() else files.add(path)
    entries = {str(path.relative_to(root)): {"sha256": sha(path), "bytes": path.stat().st_size,
                                            "mtime_ns": path.stat().st_mtime_ns} for path in sorted(files)}
    return {"root": str(root), "files": entries,
            "content_sha256": hashlib.sha256(canonical({name: row["sha256"] for name, row in entries.items()})).hexdigest()}


def verify_inventory(inventory, full=False):
    root = Path(inventory["root"])
    for name, expected in inventory["files"].items():
        path = root / name
        stat = path.stat()
        if stat.st_size != expected["bytes"] or stat.st_mtime_ns != expected["mtime_ns"]:
            raise RuntimeError("frozen data/dependency file changed")
        if full and sha(path) != expected["sha256"]:
            raise RuntimeError("frozen data/dependency content changed")


def declared_tasks(config):
    """Use split metadata only; never inspect confirmation task contents."""
    split = config["split"]
    if split not in SPLITS:
        raise ValueError("unsupported official split")
    ids = config["task_ids"]
    if not isinstance(ids, list) or not ids or len(ids) != len(set(ids)):
        raise ValueError("declare distinct nonempty task IDs")
    allowed = set((Path(config["world_root"]) / "data/datasets" / (split + ".txt")).read_text().split())
    groups = set()
    for task in ids:
        safe_id(task)
        if task not in allowed:
            raise ValueError("task does not belong to declared split")
        group = task.rsplit("_", 1)[0]
        if group in groups:
            raise ValueError("this comparison selects one instance per source family")
        groups.add(group)
    roles = config.get("family_roles", {})
    seen = {}
    for role, families in roles.items():
        if len(families) != len(set(families)):
            raise ValueError("duplicate family in a role")
        for family in families:
            if family in seen:
                raise ValueError("source family crosses experiment roles")
            seen[family] = role
    expected_role = config["phase"]
    if any(seen.get(group) != expected_role for group in groups):
        raise ValueError("each selected source family must have the declared phase role")
    return [{"id": task, "source_family": task.rsplit("_", 1)[0]} for task in ids]


def prepare(config_path):
    config = decode(Path(config_path).read_bytes())
    no_secrets(config)
    if config.get("schema") != SCHEMA:
        raise ValueError("unsupported comparison schema")
    safe_id(config["name"])
    if config["phase"] not in ("development", "confirmation"):
        raise ValueError("declare development or confirmation phase")
    if (config["phase"] == "development") != (config["split"] == "dev"):
        raise ValueError("development uses dev; confirmation uses a declared test split")
    if config["phase"] == "confirmation" and config["split"] not in {"test_normal", "test_challenge"}:
        raise ValueError("confirmation requires an official test split")
    for field in ("world_root", "world_dependencies", "dependencies_dir", "node"):
        config[field] = str((Path(config_path).parent / config[field]).resolve(strict=True))
    revision = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip()
    if config["code_revision"] != revision:
        raise ValueError("comparison code revision mismatch")
    dirty = subprocess.check_output(["git", "-C", str(REPO), "status", "--porcelain"], text=True)
    if dirty:
        raise ValueError("freeze comparisons from a clean committed checkout")
    config["limits"] = {**DEFAULT_LIMITS, **config.get("limits", {})}
    if set(config["limits"]) != set(DEFAULT_LIMITS):
        raise ValueError("unknown limit")
    if any(type(value) is not int or value < 1 for value in config["limits"].values()):
        raise ValueError("limits must be positive integers")
    cases = declared_tasks(config)
    arms = config["arms"]
    if not arms or len({arm["id"] for arm in arms}) != len(arms):
        raise ValueError("declare distinct nonempty arms")
    for arm in arms:
        safe_id(arm["id"])
        if arm["harness"] not in HARNESS_NAMES:
            raise ValueError("unsupported actual harness")
        unavailable = arm.get("author_status") == "unavailable"
        if arm.get("program_file") and unavailable:
            raise ValueError("an unavailable author artifact cannot have a program")
        if arm.get("program_file") or unavailable:
            if not arm.get("author_receipt"):
                raise ValueError("an authored arm requires all author cost receipts")
            if arm.get("program_file"):
                path = (Path(config_path).parent / arm["program_file"]).resolve(strict=True)
                arm["program_file"] = str(path)
                arm["program_sha256"] = sha(path)
            receipt = (Path(config_path).parent / arm["author_receipt"]).resolve(strict=True)
            arm["author_receipt"] = str(receipt)
            arm["author_receipt_sha256"] = sha(receipt)
            frozen = read_json(receipt)
            expected_harness = "natlang" if arm["harness"] == "natlang-executor" else arm["harness"]
            if (frozen.get("schema") != "natlang.appworld-program-freeze/1"
                    or frozen.get("artifact_sha256") != arm.get("program_sha256")
                    or frozen.get("harness") != expected_harness):
                raise ValueError("program is not backed by a matching frozen author receipt")
            expected_status = "unavailable" if unavailable else "available"
            if frozen.get("author_status") != expected_status:
                raise ValueError("author freeze status does not match the arm")
            support = frozen.get("support", {})
            families = support.get("source_families", support.get("families", []))
            if not families or not set(families) <= set(config["family_roles"].get("support", [])):
                raise ValueError("frozen author support does not belong to the declared support role")
        elif arm.get("author_receipt"):
            raise ValueError("author receipt without a program")
    image = json.loads(subprocess.check_output(["docker", "image", "inspect", config["python_image_id"]], text=True))[0]
    if config["python_image_id"] != image["Id"]:
        raise ValueError("pin Docker by immutable image ID")
    bundle = dependency_bundle(Path(config["dependencies_dir"]), image)
    models, common = [], None
    for model in config["models"]:
        safe_id(model["id"])
        identity_path = (Path(config_path).parent / model["identity_file"]).resolve(strict=True)
        identity = read_json(identity_path)
        no_secrets(identity)
        if identity.get("schema") != "natlang.benchmark-backend/1":
            raise ValueError("expected a frozen native-accounting model identity")
        if identity["process"] != process_identity(identity["process"]["pid"]):
            raise ValueError("backend process changed")
        template = identity["episode_base_url_template"]
        if template.count("{case_key}") != 1:
            raise ValueError("per-case model routes are required")
        loopback_url(template.format(case_key="identity-check"))
        score = identity.get("score_url_template")
        if not score:
            raise ValueError("generic NatLang requires an existing real decision model")
        loopback_url(score.format(case_key="identity-check"))
        budget = {key: identity["limits"][key] for key in
                  ("per_case_requests", "per_case_reserved_tokens", "per_case_generated_tokens")}
        if common is not None and common != budget:
            raise ValueError("models must share physical per-case graph budgets")
        common = budget
        if (config["limits"]["max_model_calls"] != budget["per_case_requests"]
                or config["limits"]["max_model_tokens"] != budget["per_case_generated_tokens"]):
            raise ValueError("actor declared graph limits must match native proxy limits")
        if config["limits"]["max_output_tokens"] > identity["limits"]["max_output_tokens"]:
            raise ValueError("actor output limit exceeds proxy ceiling")
        if not Path(identity["active_case_path"]).is_file() or not identity["usage_path"]:
            raise ValueError("model needs host-owned admission and native usage")
        models.append({"id": model["id"], "identity_file": str(identity_path),
                       "identity_sha256": sha(identity_path), "identity": identity})
    if not models or len({model["id"] for model in models}) != len(models):
        raise ValueError("declare distinct nonempty models")
    manifest = {
        "schema": SCHEMA, "configuration": config, "code_revision": revision,
        "created_at": utc(), "cases": cases, "models": models,
        "source_hashes": {name: sha(REPO / name) for name in SOURCES},
        "runtime_javascript_sha256": runtime_hash(), "node_sha256": sha(config["node"]),
        "dependency_bundle": bundle, "physical_case_limits": common,
        "dataset_metadata_sha256": sha(Path(config["world_root"]) / "data/datasets" / (config["split"] + ".txt")),
        "data_identity": config["data_identity"],
        "data_inventory": opaque_inventory(Path(config["world_root"]) / "data",
                                           ["api_docs", "base_dbs", "datasets/" + config["split"] + ".txt",
                                            *("tasks/" + case["id"] for case in cases)]),
        "world_dependency_inventory": opaque_inventory(config["world_dependencies"], ["."]),
        "custody": "Network-none actors see only task greeting, metered public APIs, fixed model routes, and their frozen program. World and evaluator are separate trusted processes.",
        "resume_policy": "Retain all terminal and interrupted cells; fill only unstarted cells.",
        "test_policy": "Confirmation task contents and task-wise reports stay private; human review consumes only aggregates.",
    }
    manifest["manifest_id"] = hashlib.sha256(canonical(manifest)).hexdigest()
    return manifest


def check_live(manifest):
    if subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip() != manifest["code_revision"]:
        raise RuntimeError("comparison code revision changed")
    for name, expected in manifest["source_hashes"].items():
        if sha(REPO / name) != expected:
            raise RuntimeError("comparison source changed")
    if runtime_hash() != manifest["runtime_javascript_sha256"]:
        raise RuntimeError("built runtime changed")
    if sha(manifest["configuration"]["node"]) != manifest["node_sha256"]:
        raise RuntimeError("Node executable changed")
    for name, expected in manifest["dependency_bundle"]["hashes"].items():
        if sha(Path(manifest["dependency_bundle"]["directory"]) / name) != expected:
            raise RuntimeError("actor dependency identity changed")
    for arm in manifest["configuration"]["arms"]:
        for field in ("program", "author_receipt"):
            path_key = "program_file" if field == "program" else field
            if arm.get(path_key) and sha(arm[path_key]) != arm[field + "_sha256"]:
                raise RuntimeError("frozen author artifact changed")
    for model in manifest["models"]:
        if sha(model["identity_file"]) != model["identity_sha256"] or model["identity"]["process"] != process_identity(model["identity"]["process"]["pid"]):
            raise RuntimeError("backend identity changed")
        if read_json(Path(model["identity"]["active_case_path"])):
            raise RuntimeError("backend already has an admitted case; recover an owned interrupted admission explicitly before resume")
    verify_inventory(manifest["data_inventory"])
    verify_inventory(manifest["world_dependency_inventory"])


def cells(manifest):
    config = manifest["configuration"]
    for position, case in enumerate(manifest["cases"]):
        models = manifest["models"]
        models = models[position % len(models):] + models[:position % len(models)]
        for model_index, model in enumerate(models):
            arms = config["arms"]
            offset = (position + model_index) % len(arms)
            for arm in arms[offset:] + arms[:offset]:
                slug = f"{model['id']}__{arm['id']}__{position:03d}"
                yield position, case, model, arm, slug


def session_room(manifest):
    """Reserve a whole next case so a soft coordinator limit cannot overshoot."""
    records = [row for model in manifest["models"] for row in native_records(model)]
    limits, case = manifest["configuration"]["limits"], manifest["physical_case_limits"]
    deadline = manifest["configuration"].get("absolute_deadline_unix")
    if deadline is not None and time.time() + limits["timeout_s"] > deadline:
        return False, "session_deadline"
    if any(row["status"] == "dispatched" for row in records):
        return False, "unsettled_native_work"
    totals = (len(records), sum(row["prompt_tokens"] + row["output_token_limit"] for row in records),
              sum(row["completion_tokens"] if type(row.get("completion_tokens")) is int
                  else row["output_token_limit"] for row in records))
    caps = (limits["session_native_requests"], limits["session_reserved_tokens"], limits["session_generated_tokens"])
    reserve = (case["per_case_requests"], case["per_case_reserved_tokens"], case["per_case_generated_tokens"])
    return (all(used + extra <= cap for used, extra, cap in zip(totals, reserve, caps)), "session_budget")


def docker_prefix(name, memory, cpus, pids):
    return ["docker", "run", "--log-driver", "none", "--rm", "-i", "--name", name,
            "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--user", f"{os.getuid()}:{os.getgid()}", "--memory", memory,
            "--cpus", cpus, "--pids-limit", str(pids), "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m",
            "--env", "HOME=/tmp", "--env", "OMP_NUM_THREADS=1", "--env", "MKL_NUM_THREADS=1",
            "--env", "PYTHONDONTWRITEBYTECODE=1"]


def mount(source, destination, readonly=True):
    return ["--mount", f"type=bind,src={source},dst={destination}" + (",readonly" if readonly else "")]


def world_command(config, case, experiment, name, command):
    argv = docker_prefix(name, "3g", "2", 128)
    argv += ["--env", "PYTHONPATH=/deps"]
    argv += mount(config["world_dependencies"], "/deps")
    argv += mount(config["world_root"], "/world", False)
    argv += mount(REPO / "scripts/benchmark_appworld.py", "/bridge.py")
    argv += ["--workdir", "/world", config["python_image_id"], "python", "-u", "-B", "/bridge.py",
             "--root", "/world", "--task-id", case["id"], "--experiment", experiment,
             "--split", config["split"], command]
    if command == "serve":
        argv += ["--max-requests", str(config["limits"]["max_requests"]),
                 "--max-line-bytes", str(config["limits"]["max_line_bytes"])]
    return argv


def actor_command(manifest, arm, model, directory, relay, base, score, name):
    config, limits = manifest["configuration"], manifest["configuration"]["limits"]
    bundle = manifest["dependency_bundle"]
    argv = docker_prefix(name, "2g", "2", 128)
    argv += ["--env", "PYTHONPATH=" + bundle["mount"] + ":/", "--env", "NATLANG_CALL_STORE=off"]
    argv += mount(Path(bundle["directory"]) / "site-packages", bundle["mount"])
    for source, target in (("benchmark_appworld_worker.py", "worker.py"),
                           ("benchmark_transport.py", "benchmark_transport.py"),
                           ("benchmark_harnesses.py", "benchmark_harnesses.py")):
        argv += mount(REPO / "scripts" / source, "/runner/" + source)
    argv += mount(relay.directory, "/transport") + mount(directory, "/output", False)
    natlang = arm["harness"] == "natlang-executor"
    actor = "/runner/benchmark_appworld_actor.mjs" if natlang else "/runner/benchmark_appworld_smol.py"
    argv += mount(REPO / "scripts" / ("benchmark_appworld_actor.mjs" if natlang else "benchmark_appworld_smol.py"), actor)
    if natlang:
        argv += mount(config["node"], "/runtime/node")
        for relative in ("ts-host/dist", "ts-host/package.json", "ts-host/node_modules", "node_modules"):
            argv += mount(REPO / relative, "/runtime/" + relative)
        if (REPO / "ts-host/prelude.js").exists():
            argv += mount(REPO / "ts-host/prelude.js", "/runtime/ts-host/prelude.js")
    if arm.get("program_file"):
        argv += mount(arm["program_file"], "/input/program.json")
    argv += [config["python_image_id"], "python", "-u", "-B", "/runner/benchmark_appworld_worker.py", "--harness", arm["harness"],
             "--actor-script", actor, "--output", "/output/prediction.json", "--transport-socket", "/transport/model.sock",
             "--base-url", base, "--score-url", score, "--model-id", model["identity"].get("model_id") or model["identity"]["label"],
             "--model-identity", model["identity_sha256"]]
    mapping = {"max_steps": "max-steps", "max_model_calls": "max-model-calls", "max_model_tokens": "max-model-tokens",
               "max_output_tokens": "max-output-tokens", "max_score_options": "max-score-options", "context_tokens": "context-tokens",
               "timeout_s": "timeout", "request_timeout_s": "request-timeout", "max_response_bytes": "max-response-bytes"}
    for key, option in mapping.items():
        argv += ["--" + option, str(limits[key])]
    if natlang:
        argv += ["--node", "/runtime/node", "--runtime-module", "/runtime/ts-host/dist/index.js"]
    if arm.get("program_file"):
        argv += ["--program-file", "/input/program.json"]
    return argv


def empty_usage():
    return {"native_requests": 0, "reserved_prompt_tokens": 0, "reserved_tokens": 0,
            "known_generated_tokens": 0, "unsettled_requests": 0, "failed_requests": 0}


def unknown_generation(usage):
    return sum(row["output_token_limit"] for row in usage.get("requests", [])
               if type(row.get("completion_tokens")) is not int)


def read_actor_output(path, max_bytes=256 * 1024 * 1024):
    """Read an isolated actor's bounded regular file, never a host-side symlink."""
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > max_bytes:
            raise ValueError("actor receipt must be a bounded regular file")
        raw = stream.read(max_bytes + 1)
        if len(raw) > max_bytes:
            raise ValueError("actor receipt grew beyond its limit")
        value = decode(raw)
        if not isinstance(value, dict):
            raise ValueError("actor receipt must be a JSON object")
        return value


def run_cell(manifest, position, case, model, arm, slug, output, names):
    config, limits = manifest["configuration"], manifest["configuration"]["limits"]
    directory = output / "runs" / slug
    directory.mkdir(parents=True, exist_ok=False)
    case_key = config["name"] + "__" + slug + "__" + manifest["manifest_id"][:8]
    experiment = safe_id(config["name"] + "-" + hashlib.sha256(case_key.encode()).hexdigest()[:16])
    record = {"schema": "natlang.appworld-attempt/1", "manifest_id": manifest["manifest_id"],
              "id": case["id"], "source_family": case["source_family"], "model": model["id"], "arm": arm["id"],
              "case_key": case_key, "experiment": experiment, "started_at": utc(), "status": "error",
              "state_success": False, "success": False, "backend_usage": empty_usage()}
    exclusive_json(directory / "started.json", record)
    worker_output = directory / "worker-output"
    worker_output.mkdir()
    begin = time.monotonic()
    model_relay = None
    prior = None
    try:
        if arm.get("author_status") == "unavailable":
            raise RuntimeError("author_artifact_unavailable")
        room, reason = session_room(manifest)
        if not room:
            raise RuntimeError(reason)
        base = model["identity"]["episode_base_url_template"].format(case_key=case_key)
        score = model["identity"]["score_url_template"].format(case_key=case_key)
        model_relay = HostRelay(base, score, limits["request_timeout_s"])
        protocol = {"task_id": case["id"],
                    "bridge": world_command(config, case, experiment, names["world"], "serve"),
                    "actor": actor_command(manifest, arm, model, worker_output, model_relay, base, score, names["actor"]),
                    **{key: limits[key] for key in ("max_requests", "max_line_bytes", "max_response_bytes", "timeout_s")}}
        exclusive_json(directory / "relay-config.json", protocol)
        with admitted_case(manifest, model, case_key) as offset:
            prior = offset
            with model_relay:
                record["world_relay"] = world_relay(protocol)
        prediction_path = worker_output / "prediction.json"
        try:
            record["prediction"] = read_actor_output(prediction_path)
            if record["prediction"].get("id") != case["id"]:
                raise ValueError("actor task identity mismatch")
            if record["prediction"].get("harness") != arm["harness"]:
                raise ValueError("actor harness identity mismatch")
            if record["prediction"].get("schema") != "natlang.appworld-prediction/1":
                raise ValueError("actor prediction schema mismatch")
            if arm.get("program_file") and record["prediction"].get("program_sha256") != arm["program_sha256"]:
                raise ValueError("actor executed a different authored artifact")
        except (OSError, ValueError) as exc:
            record["actor_error"] = {"type": type(exc).__name__, "message": str(exc)[:1000]}
        claim_base = Path(config["world_root"]) / "experiments/outputs" / experiment / "claims"
        saved_path = claim_base / (case["id"] + ".result.json")
        if saved_path.is_file():
            record["world_receipt"] = read_json(saved_path)
        if record.get("world_receipt", {}).get("status") == "saved":
            command = world_command(config, case, experiment, names["grade"], "grade")
            with (directory / "grade.stdout").open("w") as stdout, (directory / "grade.stderr").open("w") as stderr:
                grade = subprocess.run(command, stdout=stdout, stderr=stderr, timeout=120)
            record["grade_exit"] = grade.returncode
            grade_path = claim_base / (case["id"] + ".grade.json")
            if grade.returncode == 0 and grade_path.is_file():
                record["grade"] = read_json(grade_path)
                record["state_success"] = record["grade"]["success"] is True
        valid = (record.get("world_relay", {}).get("status") == "saved"
                 and not record.get("actor_error")
                 and record.get("prediction", {}).get("status") == "success"
                 and record.get("grade_exit") == 0)
        record["status"] = "completed" if valid else "error"
        record["success"] = valid and record["state_success"]
    except Exception as exc:
        record["error"] = {"type": type(exc).__name__, "message": str(exc)[:1000]}
    finally:
        for name in names.values():
            try:
                subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=30)
            except (OSError, subprocess.TimeoutExpired) as exc:
                record.setdefault("cleanup_errors", []).append(type(exc).__name__)
        if model_relay is not None:
            model_relay.close()
            record["model_transport"] = model_relay.receipt()
        if prior is not None:
            foreign = [row for row in native_records(model)[prior:] if row.get("case_key") != case_key]
            if foreign:
                record["foreign_native_requests"] = foreign
                record.update(status="error", success=False)
        settle_deadline = time.monotonic() + limits["request_timeout_s"] + 30
        record["backend_usage"] = backend_usage(model, case_key)
        while record["backend_usage"]["unsettled_requests"] and time.monotonic() < settle_deadline:
            time.sleep(0.5)
            record["backend_usage"] = backend_usage(model, case_key)
        if record["backend_usage"]["unsettled_requests"]:
            record.update(status="error", success=False)
            record["accounting_error"] = "native_work_unsettled"
        record["wall_time_s"] = time.monotonic() - begin
        record["finished_at"] = utc()
        exclusive_json(directory / "receipt.json", record)
    return record


def paired(left, right, seed=61206):
    if len(left) != len(right) or not left:
        raise ValueError("paired outcomes need the same nonzero denominator")
    differences = [int(a) - int(b) for a, b in zip(left, right)]
    rng = random.Random(seed)
    samples = sorted(sum(rng.choice(differences) for _ in differences) / len(differences) for _ in range(20000))
    wins = sum(d > 0 for d in differences)
    losses = sum(d < 0 for d in differences)
    discordant = wins + losses
    p = min(1.0, 2 * sum(math.comb(discordant, k) for k in range(min(wins, losses) + 1)) / 2 ** discordant) if discordant else 1.0
    return {"n": len(left), "left_only": wins, "right_only": losses,
            "both": sum(a and b for a, b in zip(left, right)),
            "neither": sum(not a and not b for a, b in zip(left, right)),
            "difference_pp": 100 * statistics.mean(differences),
            "paired_bootstrap_95ci_pp": [100 * samples[499], 100 * samples[19499]],
            "mcnemar_exact_p": p}


def author_usage(arm):
    if not arm.get("author_receipt"):
        return empty_usage()
    receipt = read_json(Path(arm["author_receipt"]))
    # The author helper records a cumulative chain, including a failed initial
    # attempt when a single diagnostic repair is used. Never charge only a winner.
    usage = receipt.get("cumulative_backend_usage", receipt.get("backend_usage"))
    if not isinstance(usage, dict):
        raise ValueError("authored deployment is missing native author cost")
    return usage


def aggregate(manifest, rows):
    config, cases = manifest["configuration"], manifest["cases"]
    by_key = {(row["id"], row["model"], row["arm"]): row for row in rows}
    groups, comparisons = [], []
    fields = ("native_requests", "reserved_prompt_tokens", "reserved_tokens", "known_generated_tokens", "failed_requests", "unsettled_requests")
    for model in manifest["models"]:
        outcomes = {}
        for arm in config["arms"]:
            selected = [by_key[(case["id"], model["id"], arm["id"])] for case in cases]
            outcomes[arm["id"]] = [row["success"] for row in selected]
            full_author = author_usage(arm)
            author = {field: full_author.get(field, 0) for field in fields}
            author["unknown_generated_token_reservation"] = unknown_generation(full_author)
            totals = {field: sum(row.get("backend_usage", {}).get(field, 0) for row in selected) for field in fields}
            totals["unknown_generated_token_reservation"] = sum(unknown_generation(row.get("backend_usage", {})) for row in selected)
            means = {field: totals[field] / len(cases) for field in fields}
            author_wall = read_json(Path(arm["author_receipt"])).get("author_wall_time_s", 0) if arm.get("author_receipt") else 0
            execute_wall = sum(row.get("wall_time_s", 0) for row in selected)
            amortized = [{"tasks": n, **{field: author.get(field, 0) / n + means[field] for field in fields},
                          "wall_time_s": author_wall / n + execute_wall / len(cases)}
                         for n in (1, 10, 100, 1000)]
            groups.append({"model": model["id"], "arm": arm["id"], "harness": arm["harness"],
                           "authored": bool(arm.get("author_receipt")), "n": len(cases),
                           "successes": sum(outcomes[arm["id"]]),
                           "official_state_successes": sum(row.get("state_success", False) for row in selected),
                           "official_state_grades": sum("grade" in row for row in selected),
                           "world_attempts_started": sum("world_relay" in row for row in selected),
                           "valid_terminal_results": sum(row["status"] == "completed" for row in selected),
                           "api_attempts": sum(row.get("world_receipt", {}).get("attempts", 0) for row in selected),
                           "api_dispatches": sum(row.get("world_receipt", {}).get("dispatches", 0) for row in selected),
                           "wall_time_s": execute_wall, "author_wall_time_s": author_wall,
                           "execution_totals": totals, "execution_mean": means, "author_cost": author,
                           "amortized_per_task": amortized})
        for left, right in config.get("contrasts", []):
            comparisons.append({"model": model["id"], "left": left, "right": right,
                                **paired(outcomes[left], outcomes[right])})
    return {"schema": "natlang.appworld-aggregate/1", "manifest_id": manifest["manifest_id"],
            "phase": config["phase"], "official_split": config["split"], "source_families": len(cases),
            "one_instance_per_family": True, "official_full_benchmark": False,
            "planned_cells": len(cases) * len(manifest["models"]) * len(config["arms"]),
            "terminal_cells": sum(row["status"] not in ("unstarted", "interrupted") for row in rows),
            "accounted_cells": len(rows), "groups": groups, "paired_contrasts": comparisons,
            "primary_metric": "Valid end-to-end completion and every official state assertion passes; all failures remain in the denominator.",
            "cost_metric": "Author and execution physical requests, prompt tokens, reserved prompt+output tokens, known generated tokens, and wall time; these are not billed prices.",
            "amortization": "A/N + mean execution cost at N=1,10,100,1000; extrapolations assume the observed task distribution. Author cost is charged in full per deployment and deduplicated separately for experiment accounting.",
            "uncertainty": "Small source-family pilot; paired bootstrap intervals can degenerate with no observed discordances and do not establish equivalence.",
            "created_at": utc()}


def collect(manifest, output):
    rows = []
    public_hashes = {}
    for _, case, model, arm, slug in cells(manifest):
        path = output / "runs" / slug / "receipt.json"
        if path.is_file():
            row = read_json(path)
            expected = {"manifest_id": manifest["manifest_id"], "id": case["id"],
                        "model": model["id"], "arm": arm["id"], "source_family": case["source_family"]}
            if any(row.get(key) != value for key, value in expected.items()):
                raise ValueError("trusted attempt receipt identity mismatch")
            # Reconcile durable native accounting; no model work is repeated.
            row["backend_usage"] = backend_usage(model, row["case_key"])
        else:
            start = output / "runs" / slug / "started.json"
            row = read_json(start) if start.is_file() else {
                "id": case["id"], "source_family": case["source_family"], "model": model["id"], "arm": arm["id"],
                "backend_usage": empty_usage()}
            row.update(status="interrupted" if start.exists() else "unstarted", success=False, state_success=False)
            if row.get("case_key"):
                row["backend_usage"] = backend_usage(model, row["case_key"])
        rows.append(row)
        task_hash = row.get("prediction", {}).get("public_task_sha256")
        if task_hash:
            previous = public_hashes.setdefault(case["id"], task_hash)
            if previous != task_hash:
                raise ValueError("matched actors received different public task inputs")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    freeze = sub.add_parser("prepare")
    freeze.add_argument("--config", type=Path, required=True)
    freeze.add_argument("--output", type=Path, required=True)
    run = sub.add_parser("run")
    run.add_argument("--output", type=Path, required=True)
    for role in ("world", "actor", "grade"):
        run.add_argument("--" + role + "-container", required=True, type=safe_id)
    summary = sub.add_parser("summarize")
    summary.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "prepare":
        manifest = prepare(args.config)
        args.output.mkdir(parents=True, exist_ok=False)
        exclusive_json(args.output / "manifest.json", manifest)
        print(json.dumps({"manifest_id": manifest["manifest_id"], "cells": len(list(cells(manifest)))}))
        return 0
    manifest = read_json(args.output / "manifest.json")
    if args.command == "run":
        names = {role: getattr(args, role + "_container") for role in ("world", "actor", "grade")}
        if len(set(names.values())) != 3:
            raise ValueError("world, actor, and grader need distinct owned containers")
        # A second coordinator cannot race an exclusive cell claim or consume the
        # same session allowance. The research lease also owns cross-phase jobs.
        lock = (args.output / "coordinator.lock").open("a")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for name in names.values():
            existing = subprocess.run(["docker", "container", "inspect", name], capture_output=True, timeout=30)
            if existing.returncode == 0:
                raise RuntimeError("owned container name already exists; inspect before starting or cleaning it up")
        verify_inventory(manifest["data_inventory"], full=True)
        verify_inventory(manifest["world_dependency_inventory"], full=True)
        planned = list(cells(manifest))
        for index, cell in enumerate(planned):
            directory = args.output / "runs" / cell[-1]
            if not directory.exists():
                check_live(manifest)
                row = run_cell(manifest, *cell, args.output, names)
                if row["backend_usage"]["unsettled_requests"]:
                    print(json.dumps({"paused": "native_work_unsettled"}), flush=True)
                    break
            print(json.dumps({"phase": manifest["configuration"]["phase"], "accounted_cells": index + 1,
                              "planned_cells": len(planned)}), flush=True)
    rows = collect(manifest, args.output)
    result = aggregate(manifest, rows)
    session = [row for model in manifest["models"] for row in native_records(model)]
    result["physical_session_totals"] = {
        "native_requests": len(session),
        "reserved_prompt_tokens": sum(row["prompt_tokens"] for row in session),
        "reserved_tokens": sum(row["prompt_tokens"] + row["output_token_limit"] for row in session),
        "known_generated_tokens": sum(row.get("completion_tokens") or 0 for row in session),
        "unknown_generated_token_reservation": unknown_generation({"requests": session}),
        "unsettled_requests": sum(row["status"] == "dispatched" for row in session),
        "failed_requests": sum(row["status"] == "failed" for row in session),
        "scope": "All work in these fresh model proxies, including preceding phases and unique author attempts. Not a sum of hypothetical deployment costs.",
    }
    atomic_json(args.output / "aggregate.json", result)
    print(json.dumps(result, allow_nan=False))
    return 0 if all(row["status"] not in ("unstarted", "interrupted") for row in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
