#!/usr/bin/env python3
"""Frozen, paired harness comparisons with separate solver/grader custody.

Launch through memory_ledger.py with --container matching --container-name.
Only explicit cases/arms/models in the config run. Interrupted attempts count as
failures; resume fills unstarted cells, never silently retries selected failures.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager, nullcontext
import csv
from datetime import datetime, timezone
import fcntl
from functools import partial
import hashlib
import itertools
import json
import os
from pathlib import Path
import random
import re
import shutil
import statistics
import subprocess
import sys
import time
from typing import Any

REPO = Path(__file__).resolve().parents[1]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))
from scripts.benchmark_contractnli import grade_rows, read_jsonl
from scripts.benchmark_harnesses import loopback_url
from scripts.benchmark_transport import HostRelay

COMMON_ROOT = REPO / "training/neuralese"
if str(COMMON_ROOT) not in sys.path:
    sys.path.insert(0, str(COMMON_ROOT))
from natlang_neuralese.common.hashing import sha256_file_hex as sha
from natlang_neuralese.common.jsonio import canonical_json_bytes

canonical = partial(canonical_json_bytes, allow_nan=False)

HARNESS_NAMES = {"direct", "smolagents", "smolagents-context", "rlm", "dspy-rlm", "flat-scored", "natlang-finite"}
SOURCE_FILES = (
    "scripts/benchmark_compare.py", "scripts/benchmark_contractnli.py",
    "scripts/benchmark_harnesses.py", "scripts/benchmark_natlang.mjs",
    "scripts/benchmark_backends.py", "scripts/benchmark_transport.py",
    "training/neuralese/natlang_neuralese/common/hashing.py",
    "training/neuralese/natlang_neuralese/common/jsonio.py",
)
SECRET_KEYS = {"api_key", "apiKey", "authorization", "password", "secret", "key_file", "access_token"}


def read_json(path: Path) -> Any:
    return json.loads(path.read_text())


def atomic_json(path: Path, value: Any, *, private: bool = False) -> None:
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    if private:
        temporary.chmod(0o600)
    temporary.replace(path)


def safe_id(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", value):
        raise ValueError(f"invalid short experiment identifier: {value!r}")
    return value


def no_secrets(value: Any) -> None:
    if isinstance(value, dict):
        if SECRET_KEYS & set(value):
            raise ValueError("configuration or ready identity contains a forbidden credential field")
        for item in value.values():
            no_secrets(item)
    elif isinstance(value, list):
        for item in value:
            no_secrets(item)


def process_identity(pid: int) -> dict[str, Any]:
    stat = Path(f"/proc/{pid}/stat").read_text().split(") ", 1)[1].split()
    return {"pid": pid, "start_ticks": int(stat[19]),
            "boot_id": Path("/proc/sys/kernel/random/boot_id").read_text().strip()}


def runtime_hash() -> str:
    # Only the public built JavaScript dependency tree, not model binaries or data.
    files = sorted((REPO / "ts-host/dist").rglob("*.js"))
    if not files or not (REPO / "ts-host/dist/index.js").is_file():
        raise ValueError("build the public Node runtime before freezing a comparison")
    return hashlib.sha256(canonical({str(path.relative_to(REPO)): sha(path) for path in files})).hexdigest()



def dependency_bundle(directory: Path, image: dict[str, Any]) -> dict[str, Any]:
    """One frozen Python dependency mount, shared by every arm that selects it."""
    names = ["install-report.json", "frozen-requirements.txt", "python-image.json"]
    declared_image = read_json(directory / "python-image.json")[0]
    if declared_image["Id"] != image["Id"] or declared_image["Architecture"] != image["Architecture"]:
        raise ValueError("dependency image identity changed")
    runtime_path = directory / "python-runtime.json"
    mount = "/deps"
    if runtime_path.is_file():
        names.append("python-runtime.json")
        runtime = read_json(runtime_path)
        if runtime.get("schema") != "natlang.benchmark-python-runtime/1" or runtime.get("image_id") != image["Id"]:
            raise ValueError("dependency runtime does not identify the configured image")
        mount = runtime.get("purelib", "")
        version = runtime.get("python_version", "")
        if (not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
                or not re.fullmatch(r"/(?:usr|opt)/(?:[^/]+/)*python[0-9]+\.[0-9]+/site-packages", mount)
                or ".." in Path(mount).parts
                or Path(mount).parent.name != "python" + ".".join(version.split(".")[:2])):
            raise ValueError("invalid dependency purelib/Python identity")
        image_version = next((value.split("=", 1)[1] for value in image.get("Config", {}).get("Env", [])
                              if value.startswith("PYTHON_VERSION=")), None)
        if image_version is not None and version != image_version:
            raise ValueError("dependency Python version differs from the configured image")
        if not isinstance(runtime.get("files"), dict) or not runtime["files"]:
            raise ValueError("dependency runtime needs installed-file hashes")
    return {"directory": str(directory), "mount": mount,
            "hashes": {name: sha(directory / name) for name in names}}


def prepare(config_path: Path, node_override: str | None) -> tuple[dict[str, Any], list[dict], list[dict]]:
    config = read_json(config_path)
    no_secrets(config)
    if config.get("schema") != "natlang.harness-comparison-config/1":
        raise ValueError("unsupported comparison config schema")
    safe_id(config["name"])
    current_commit = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip()
    if config["code_revision"] != current_commit:
        raise ValueError("configured code revision differs from checkout HEAD")
    for field in ("projection_dir", "dependencies_dir"):
        config[field] = str((config_path.parent / config[field]).resolve())
    node = node_override or config.get("node") or shutil.which("node")
    if not node:
        raise ValueError("configure an official Node executable with --node or config.node")
    config["node"] = str(Path(node).resolve())
    node_version = subprocess.check_output([config["node"], "--version"], text=True).strip()
    projection = Path(config["projection_dir"])
    manifest_path = projection / "manifest.json"
    projection_manifest = read_json(manifest_path)
    if sha(projection / "cases.jsonl") != projection_manifest["cases_sha256"]:
        raise ValueError("projection solver collection hash changed")
    if sha(projection / "gold.jsonl") != projection_manifest["gold_sha256"]:
        raise ValueError("projection gold hash changed")
    indices = config["case_indices"]
    if not isinstance(indices, list) or not indices or len(set(indices)) != len(indices):
        raise ValueError("predeclare a nonempty distinct case_indices list")
    actor_files = projection_manifest["actor_files"]
    cases = []
    selected_files = []
    for index in indices:
        if isinstance(index, bool) or not isinstance(index, int) or index < 0 or index >= len(actor_files):
            raise ValueError("case index out of range")
        entry = actor_files[index]
        path = (projection / entry["path"]).resolve()
        if not path.is_relative_to(projection) or sha(path) != entry["sha256"]:
            raise ValueError("actor file path/hash mismatch")
        case = read_json(path)
        if case["id"] != entry["id"]:
            raise ValueError("actor file ID mismatch")
        cases.append(case)
        selected_files.append({"index": index, "id": entry["id"], "source": str(path), "sha256": entry["sha256"]})
    gold_by_id = {row["id"]: row for row in read_jsonl(projection / "gold.jsonl")}
    gold = [gold_by_id[case["id"]] for case in cases]
    if len({case["source_groups"][0] for case in cases}) != len(cases):
        raise ValueError("selected cases repeat a source group")
    arms = []
    for arm in config["arms"]:
        entry = {"id": arm, "harness": arm, "decision_access": arm != "direct"} if isinstance(arm, str) else dict(arm)
        safe_id(entry["id"])
        if entry["harness"] not in HARNESS_NAMES:
            raise ValueError("unknown harness")
        if entry["harness"] in ("flat-scored", "natlang-finite") and not entry.get("decision_access"):
            raise ValueError("finite arms require real decision access")
        if entry["harness"] == "direct" and entry.get("decision_access"):
            raise ValueError("direct arm is generation-only")
        if "max_subcalls" in entry and entry["harness"] != "dspy-rlm":
            raise ValueError("max_subcalls applies only to the DSPy RLM arm")
        if "decision_samples" in entry and entry["harness"] != "natlang-finite":
            raise ValueError("decision_samples is only valid for the NatLang arm")
        if entry["harness"] == "natlang-finite":
            samples = entry.setdefault("decision_samples", 0)
            if isinstance(samples, bool) or not isinstance(samples, int) or samples not in (0, 1):
                raise ValueError("decision_samples must be 0 (instant) or 1 (reasoned)")
        if entry.get("instruction_file"):
            if entry["harness"] not in ("flat-scored", "natlang-finite"):
                raise ValueError("authored clause instructions require a finite workflow arm")
            instruction = (config_path.parent / entry["instruction_file"]).resolve()
            if not 20 <= len(instruction.read_text().strip()) <= 12000:
                raise ValueError("instruction artifact must contain 20 to 12000 characters")
            entry["instruction_file"] = str(instruction)
            entry["instruction_sha256"] = sha(instruction)
        arms.append(entry)
    if not arms or len({arm["id"] for arm in arms}) != len(arms):
        raise ValueError("declare distinct nonempty arms")
    config["arms"] = arms
    config["limits"] = {
        "max_steps": 4, "max_output_tokens": 1024, "max_score_options": 24,
        "context_tokens": 16384, "timeout_s": 600, "request_timeout_s": 120,
        "temperature": 0.0, **config.get("limits", {}),
    }
    limits = config["limits"]
    for field in ("max_steps", "max_output_tokens", "max_score_options", "context_tokens"):
        if isinstance(limits[field], bool) or not isinstance(limits[field], int) or limits[field] < 1:
            raise ValueError(f"invalid limit {field}")
    if min(limits["timeout_s"], limits["request_timeout_s"]) <= 0:
        raise ValueError("timeouts must be positive")
    if limits["temperature"] != 0.0:
        raise ValueError("this paired pilot fixes temperature at zero for every arm")
    repetitions = config.setdefault("repetitions", 1)
    if isinstance(repetitions, bool) or not isinstance(repetitions, int) or repetitions < 1:
        raise ValueError("repetitions must be a positive integer")
    identities = []
    common_budget = None
    for model in config["models"]:
        safe_id(model["id"])
        path = (config_path.parent / model["identity_file"]).resolve()
        model["identity_file"] = str(path)
        identity = read_json(path)
        no_secrets(identity)
        if identity.get("schema") != "natlang.benchmark-backend/1":
            raise ValueError("backend is not a frozen benchmark ready identity")
        if identity["process"] != process_identity(identity["process"]["pid"]):
            raise ValueError("backend process was replaced")
        template = identity["episode_base_url_template"]
        if template.count("{case_key}") != 1:
            raise ValueError("backend must support a unique per-case episode template")
        loopback_url(template.format(case_key="identity-check"))
        budget_fields = ("per_case_requests", "per_case_reserved_tokens", "per_case_generated_tokens")
        budget = {field: identity["limits"][field] for field in budget_fields}
        if common_budget is not None and budget != common_budget:
            raise ValueError("all backends need identical per-case graph budgets")
        common_budget = budget
        if limits["max_output_tokens"] > identity["limits"]["max_output_tokens"]:
            raise ValueError("worker output limit exceeds backend cap")
        prompt_cap = identity["limits"].get("max_prompt_tokens", identity.get("context_tokens"))
        if not isinstance(prompt_cap, int) or limits["context_tokens"] > prompt_cap:
            raise ValueError("worker context limit exceeds backend prompt cap")
        if not identity.get("usage_path"):
            raise ValueError("backend must persist authoritative native usage")
        if not identity.get("active_case_path") or not Path(identity["active_case_path"]).is_file():
            raise ValueError("backend must require a host-only active-case admission file")
        identities.append({"id": model["id"], "identity_file": str(path), "identity": identity,
                           "identity_sha256": sha(path)})
    if not identities or len({model["id"] for model in identities}) != len(identities):
        raise ValueError("declare distinct nonempty models")
    for arm in arms:
        if arm["harness"] == "dspy-rlm":
            maximum = common_budget["per_case_requests"]
            value = arm.setdefault("max_subcalls", maximum)
            if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
                raise ValueError("max_subcalls must fit the shared physical request allowance")
    dependencies = Path(config["dependencies_dir"])
    image = json.loads(subprocess.check_output(
        ["docker", "image", "inspect", config["python_image_id"]], text=True))[0]
    if config["python_image_id"] != image["Id"]:
        raise ValueError("configured image must be its immutable image ID")
    dependency_bundles = {"default": dependency_bundle(dependencies, image)}
    overrides = config.setdefault("harness_dependencies", {})
    if not isinstance(overrides, dict):
        raise ValueError("harness_dependencies must map harness names to frozen directories")
    for harness, location in list(overrides.items()):
        if harness not in HARNESS_NAMES - {"natlang-finite"}:
            raise ValueError("dependency override must select a Python harness")
        directory = (config_path.parent / location).resolve()
        overrides[harness] = str(directory)
        dependency_bundles[harness] = dependency_bundle(directory, image)
    for arm in arms:
        bundle = dependency_bundles.get(arm["harness"], dependency_bundles["default"])
        if arm["harness"] == "dspy-rlm" and "python-runtime.json" not in bundle["hashes"]:
            raise ValueError("dspy-rlm needs a frozen dependency bundle with python-runtime.json")
    dirty = subprocess.check_output(
        ["git", "-C", str(REPO), "status", "--porcelain", "--untracked-files=normal"], text=True)
    identity = {
        "schema": "natlang.harness-comparison-manifest/1", "configuration": config,
        "models": identities, "cases": selected_files,
        "projection_manifest_sha256": sha(manifest_path),
        "gold_sha256": projection_manifest["gold_sha256"], "source_groups": [case["source_groups"] for case in cases],
        "source_hashes": {relative: sha(REPO / relative) for relative in SOURCE_FILES},
        "runtime_javascript_sha256": runtime_hash(), "node_version": node_version,
        "node_sha256": sha(Path(config["node"])),
        "dependency_bundles": dependency_bundles, "image": {"id": image["Id"], "architecture": image["Architecture"]},
        "code_revision": current_commit, "initial_dirty_state": dirty,
        "custody": "Solver-only actors have no network; a private Unix relay permits only current-case model routes. Gold stays in parent grader. Runtime call collection is off.",
        "resume_policy": "Skip terminal attempts; count interrupted attempts as failures; run only unstarted cells.",
    }
    identity["manifest_id"] = hashlib.sha256(canonical(identity)).hexdigest()
    return identity, cases, gold


def check_live(manifest: dict[str, Any]) -> None:
    commit = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip()
    if commit != manifest["code_revision"]:
        raise RuntimeError("comparison-code-revision-changed")
    for relative, expected in manifest["source_hashes"].items():
        if sha(REPO / relative) != expected:
            raise RuntimeError(f"comparison-source-changed: {relative}")
    if runtime_hash() != manifest["runtime_javascript_sha256"]:
        raise RuntimeError("comparison-built-runtime-changed")
    for bundle in manifest["dependency_bundles"].values():
        for name, expected in bundle["hashes"].items():
            if sha(Path(bundle["directory"]) / name) != expected:
                raise RuntimeError("comparison-dependencies-changed: " + name)
    for arm in manifest["configuration"]["arms"]:
        if arm.get("instruction_file") and sha(Path(arm["instruction_file"])) != arm["instruction_sha256"]:
            raise RuntimeError("comparison-authored-instruction-changed")
    for model in manifest["models"]:
        if sha(Path(model["identity_file"])) != model["identity_sha256"]:
            raise RuntimeError(f"backend-identity-changed: {model['id']}")
        expected = model["identity"]["process"]
        if process_identity(expected["pid"]) != expected:
            raise RuntimeError(f"backend-process-changed: {model['id']}")
        active = read_json(Path(model["identity"]["active_case_path"]))
        if active.get("case_key") or active.get("manifest_id"):
            raise RuntimeError("benchmark-backend-case-already-active")


def check_actor_custody(manifest: dict, output: Path, gold: list[dict]) -> None:
    for position, case in enumerate(manifest["cases"]):
        if sha(output / "actors" / f"{position:03d}.json") != case["sha256"]:
            raise RuntimeError("comparison-actor-copy-hash-mismatch")
    if canonical(read_json(output / "grader/gold.json")) != canonical(gold):
        raise RuntimeError("comparison-grader-copy-mismatch")
    for arm in manifest["configuration"]["arms"]:
        if arm.get("instruction_file") and sha(output / "instructions" / (arm["id"] + ".txt")) != arm["instruction_sha256"]:
            raise RuntimeError("comparison-instruction-copy-hash-mismatch")


def native_records(model: dict) -> list[dict]:
    path = Path(model["identity"]["usage_path"])
    return read_json(path)["requests"] if path.exists() else []


@contextmanager
def admitted_case(manifest: dict, model: dict, case_key: str):
    gate = Path(model["identity"]["active_case_path"])
    lock_path = gate.with_name(gate.name + ".lock")
    with lock_path.open("a") as lock:
        lock_path.chmod(0o600)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        existing = read_json(gate)
        if existing.get("case_key") or existing.get("manifest_id"):
            raise RuntimeError("benchmark-backend-case-already-active")
        owner = {"case_key": case_key, "manifest_id": manifest["manifest_id"],
                 "coordinator_process": process_identity(os.getpid())}
        atomic_json(gate, owner, private=True)
        try:
            yield len(native_records(model))
        finally:
            if read_json(gate) != owner:
                raise RuntimeError("benchmark-backend-admission-changed")
            atomic_json(gate, {}, private=True)


def backend_usage(model: dict, case_key: str) -> dict[str, Any]:
    path = Path(model["identity"]["usage_path"])
    payload = read_json(path) if path.exists() else {"requests": []}
    requests = [row for row in payload["requests"] if row.get("case_key") == case_key]
    return {
        "case_key": case_key, "requests": requests, "native_requests": len(requests),
        "reserved_prompt_tokens": sum(row["prompt_tokens"] for row in requests),
        "reserved_tokens": sum(row["prompt_tokens"] + row["output_token_limit"] for row in requests),
        "known_generated_tokens": sum(row.get("completion_tokens", 0) for row in requests),
        "unsettled_requests": sum(row["status"] == "dispatched" for row in requests),
        "failed_requests": sum(row["status"] == "failed" for row in requests),
    }


def cells(manifest: dict):
    config = manifest["configuration"]
    for position, case in enumerate(manifest["cases"]):
        for repetition in range(config["repetitions"]):
            for model in manifest["models"]:
                for arm in config["arms"]:
                    slug = f"{model['id']}__{arm['id']}__{position:03d}__r{repetition:02d}"
                    yield position, case, repetition, model, arm, slug


def run_cell(manifest: dict, position: int, case: dict, repetition: int,
             model: dict, arm: dict, slug: str, output: Path, container_name: str) -> dict:
    config, limits = manifest["configuration"], manifest["configuration"]["limits"]
    case_path = output / "actors" / f"{position:03d}.json"
    if sha(case_path) != case["sha256"]:
        raise RuntimeError("comparison-actor-copy-hash-mismatch")
    directory = output / "runs" / slug
    directory.mkdir(parents=True, exist_ok=False)
    case_key = config["name"] + "__" + slug + "__" + manifest["manifest_id"][:10]
    base = model["identity"]["episode_base_url_template"].format(case_key=case_key)
    score = model["identity"].get("score_url_template", base + "/natlang/score").format(case_key=case_key)
    loopback_url(score)
    identity_name = model["identity"].get("model_id") or model["identity"].get("label", model["id"])
    prediction_path = directory / "prediction.json"
    instruction_path = output / "instructions" / (arm["id"] + ".txt") if arm.get("instruction_file") else None
    if instruction_path is not None and sha(instruction_path) != arm["instruction_sha256"]:
        raise RuntimeError("comparison-instruction-copy-hash-mismatch")
    relay = None if arm["harness"] == "natlang-finite" else HostRelay(
        base, score if arm.get("decision_access") else None, limits["request_timeout_s"],
    )
    if arm["harness"] == "natlang-finite":
        command = [
            config["node"], str(REPO / "scripts/benchmark_natlang.mjs"),
            "--case", str(case_path), "--output", str(prediction_path),
            "--base-url", base, "--score-url", score, "--model-id", identity_name,
            "--model-identity", model["identity_sha256"], "--context-tokens", str(limits["context_tokens"]),
            "--max-score-options", str(limits["max_score_options"]), "--timeout", str(limits["timeout_s"]),
            "--max-output-tokens", str(limits["max_output_tokens"]),
            "--decision-samples", str(arm["decision_samples"]),
        ]
        if instruction_path is not None:
            command += ["--instruction-file", str(instruction_path)]
    else:
        bundles = manifest["dependency_bundles"]
        bundle = bundles.get(arm["harness"], bundles["default"])
        dependency_root = Path(bundle["directory"])
        has_runtime = "python-runtime.json" in bundle["hashes"]
        command = [
            "docker", "run", "--name", container_name, "--rm",
            "--label", "natlang.benchmark_manifest=" + manifest["manifest_id"],
            "--user", f"{os.getuid()}:{os.getgid()}", "--network", "none", "--read-only",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--memory", "1536m", "--pids-limit", "128", "--cpus", "1",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m",
            "--mount", f"type=bind,src={case_path},dst=/input/case.json,readonly",
            *(["--mount", f"type=bind,src={instruction_path},dst=/input/instruction.txt,readonly"]
              if instruction_path is not None else []),
            "--mount", f"type=bind,src={REPO / 'scripts/benchmark_harnesses.py'},dst=/worker.py,readonly",
            "--mount", f"type=bind,src={REPO / 'scripts/benchmark_transport.py'},dst=/benchmark_transport.py,readonly",
            "--mount", f"type=bind,src={relay.directory},dst=/transport,readonly",
            "--mount", f"type=bind,src={dependency_root / 'site-packages'},dst={bundle['mount']},readonly",
            *(["--mount", f"type=bind,src={dependency_root / 'python-runtime.json'},dst=/input/python-runtime.json,readonly"]
              if has_runtime else []),
            "--mount", f"type=bind,src={directory},dst=/output",
            "--env", "PYTHONPATH=" + bundle["mount"], "--env", "PYTHONDONTWRITEBYTECODE=1",
            "--env", "DSPY_CACHEDIR=/tmp/dspy-cache",
            "--env", "NATLANG_CALL_STORE=off", "--env", "OMP_NUM_THREADS=1",
            config["python_image_id"], "python", "/worker.py",
            "--case", "/input/case.json", "--output", "/output/prediction.json",
            "--transport-socket", "/transport/model.sock",
            "--harness", arm["harness"], "--base-url", base, "--model-id", identity_name,
            "--access", "inline", "--max-steps", str(limits["max_steps"]),
            "--max-output-tokens", str(limits["max_output_tokens"]),
            "--max-total-tokens", str(model["identity"]["limits"]["per_case_reserved_tokens"]),
            "--max-score-options", str(limits["max_score_options"]),
            "--temperature", str(limits["temperature"]), "--timeout", str(limits["timeout_s"]),
            "--request-timeout", str(limits["request_timeout_s"]),
        ]
        if has_runtime:
            command += ["--python-runtime", "/input/python-runtime.json"]
        if arm["harness"] == "dspy-rlm":
            command += ["--max-subcalls", str(arm["max_subcalls"])]
        if arm.get("decision_access"):
            command += ["--score-url", score]
        if instruction_path is not None:
            command += ["--instruction-file", "/input/instruction.txt"]
    started = time.monotonic()
    record = {"schema": "natlang.harness-attempt/1", "manifest_id": manifest["manifest_id"],
              "id": case["id"], "model": model["id"], "arm": arm["id"], "repetition": repetition,
              "case_key": case_key, "command": command, "status": "started"}
    atomic_json(directory / "started.json", record)
    prior_native_count = None
    with (directory / "stdout.txt").open("w") as stdout, (directory / "stderr.txt").open("w") as stderr:
        try:
            with admitted_case(manifest, model, case_key) as prior_count:
                prior_native_count = prior_count
                with relay if relay is not None else nullcontext():
                    process = subprocess.run(command, cwd=REPO, stdout=stdout, stderr=stderr,
                                             env={**os.environ, "NATLANG_CALL_STORE": "off", "OMP_NUM_THREADS": "1"},
                                             timeout=limits["timeout_s"] + 30)
                    record["exit_code"] = process.returncode
        except subprocess.TimeoutExpired:
            record["exit_code"] = None
            record["orchestration_error"] = "worker-wall-timeout"
            if arm["harness"] != "natlang-finite":
                subprocess.run(["docker", "rm", "-f", container_name], capture_output=True, timeout=30)
        except Exception as exc:
            record["exit_code"] = None
            record["orchestration_error"] = f"{type(exc).__name__}: {exc}"
        finally:
            if relay is not None:
                relay.close()
                record["transport"] = relay.receipt()
    record["wall_time_s"] = time.monotonic() - started
    tail = native_records(model)[prior_native_count:] if prior_native_count is not None else []
    foreign = [request for request in tail if request.get("case_key") != case_key]
    record["foreign_native_requests"] = foreign
    if foreign:
        record["orchestration_error"] = "foreign-case-native-work"
        record["exit_code"] = None
    try:
        prediction = read_json(prediction_path)
        if prediction["id"] != case["id"] or prediction["case_sha256"] != case["sha256"]:
            raise ValueError("worker case identity mismatch")
        if record["exit_code"] != 0:
            prediction = {**prediction, "status": "error", "prediction": None}
    except Exception as exc:
        prediction = {"id": case["id"], "status": "error", "prediction": None,
                      "error": {"type": type(exc).__name__, "message": str(exc)}}
    record["prediction"] = prediction
    record["status"] = prediction.get("status", "error")
    record["backend_usage"] = backend_usage(model, case_key)
    atomic_json(directory / "receipt.json", record)
    return record


def aggregate_rows(manifest: dict, rows: list[dict], case_count: int) -> tuple[list[dict], list[dict]]:
    """Compute the existing task aggregates and paired bootstrap without I/O."""
    metrics = []
    for model in manifest["models"]:
        for arm in manifest["configuration"]["arms"]:
            selected = [row for row in rows if row["model"] == model["id"] and row["arm"] == arm["id"]]
            expected = case_count * manifest["configuration"]["repetitions"]
            metrics.append({
                "model": model["id"], "arm": arm["id"], "expected": expected, "completed": len(selected),
                "exact": sum(row["grade"]["exact"] for row in selected),
                "exact_rate": sum(row["grade"]["exact"] for row in selected) / expected,
                "clause_accuracy": sum(row["grade"]["clause_accuracy"] for row in selected) / expected,
                "disposition_accuracy": sum(row["grade"]["disposition_correct"] for row in selected) / expected,
                "failures": sum(row["status"] != "success" for row in selected),
                "native_requests": sum(row["backend_usage"]["native_requests"] for row in selected),
                "reserved_tokens": sum(row["backend_usage"]["reserved_tokens"] for row in selected),
                "known_generated_tokens": sum(row["backend_usage"]["known_generated_tokens"] for row in selected),
                "unsettled_requests": sum(row["backend_usage"]["unsettled_requests"] for row in selected),
                "wall_time_s": sum(row["wall_time_s"] or 0 for row in selected),
            })
    pairwise = []
    for model in manifest["models"]:
        for left, right in itertools.combinations(manifest["configuration"]["arms"], 2):
            paired = []
            for case in manifest["cases"]:
                samples = {}
                for arm in (left["id"], right["id"]):
                    values = [row for row in rows if row["model"] == model["id"] and row["arm"] == arm and row["id"] == case["id"]]
                    if len(values) == manifest["configuration"]["repetitions"]:
                        samples[arm] = values
                if len(samples) == 2:
                    paired.append({
                        "exact": statistics.mean(row["grade"]["exact"] for row in samples[left["id"]])
                                 - statistics.mean(row["grade"]["exact"] for row in samples[right["id"]]),
                        "clause": statistics.mean(row["grade"]["clause_accuracy"] for row in samples[left["id"]])
                                  - statistics.mean(row["grade"]["clause_accuracy"] for row in samples[right["id"]]),
                    })
            if paired:
                item = {"model": model["id"], "left": left["id"], "right": right["id"], "source_groups": len(paired)}
                for metric in ("exact", "clause"):
                    values = [row[metric] for row in paired]
                    rng = random.Random(20261205)
                    boot = sorted(statistics.mean(rng.choices(values, k=len(values))) for _ in range(2000))
                    item[metric + "_difference"] = statistics.mean(values)
                    item[metric + "_bootstrap_95"] = [boot[49], boot[1949]]
                pairwise.append(item)
    return metrics, pairwise


def summarize(manifest: dict, gold: list[dict], output: Path) -> dict:
    rows = []
    for position, case, repetition, model, arm, slug in cells(manifest):
        receipt_path = output / "runs" / slug / "receipt.json"
        if not receipt_path.exists():
            continue
        receipt = read_json(receipt_path)
        if receipt["manifest_id"] != manifest["manifest_id"]:
            raise ValueError("mixed run manifest")
        prediction = receipt["prediction"]
        grade = grade_rows([gold[position]], [prediction])["records"][0]
        usage = backend_usage(model, receipt["case_key"])
        foreign = receipt.get("foreign_native_requests", [])
        usage["foreign_requests"] = foreign
        usage["native_requests"] += len(foreign)
        usage["reserved_prompt_tokens"] += sum(row["prompt_tokens"] for row in foreign)
        usage["reserved_tokens"] += sum(row["prompt_tokens"] + row["output_token_limit"] for row in foreign)
        usage["known_generated_tokens"] += sum(row.get("completion_tokens", 0) for row in foreign)
        usage["unsettled_requests"] += sum(row["status"] == "dispatched" for row in foreign)
        rows.append({"model": model["id"], "arm": arm["id"], "repetition": repetition,
                     "id": case["id"], "status": prediction.get("status", "error"),
                     "wall_time_s": receipt.get("wall_time_s"), "grade": grade,
                     "backend_usage": usage, "receipt": str(receipt_path.relative_to(output))})
    metrics, pairwise = aggregate_rows(manifest, rows, len(gold))
    expected_cells = len(gold) * len(manifest["models"]) * len(manifest["configuration"]["arms"]) * manifest["configuration"]["repetitions"]
    result = {"schema": "natlang.harness-comparison-results/1", "manifest_id": manifest["manifest_id"],
              "complete": len(rows) == expected_cells, "expected_cells": expected_cells,
              "completed_cells": len(rows), "metrics": metrics, "pairwise": pairwise, "cases": rows,
              "interpretation": "Development diagnostic. No official ContractNLI score or held superiority claim.",
              "cost_note": "Native receipts count failed/dispatched work; reserved tokens are budget reservations, not billed cost."}
    atomic_json(output / "summary.json", result)
    with (output / "summary.csv").open("w") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(metrics[0]))
        writer.writeheader()
        writer.writerows(metrics)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--container-name", required=True, help="must match parent memory ledger --container")
    parser.add_argument("--node", help="official Node executable; otherwise config.node or PATH")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--prepare-only", action="store_true")
    args = parser.parse_args()
    safe_id(args.container_name)
    manifest, cases, gold = prepare(args.config.resolve(), args.node)
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with (output / ".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest_path = output / "manifest.json"
        if manifest_path.exists():
            if not args.resume:
                raise ValueError("run already exists; use --resume for the exact same frozen identity")
            if read_json(manifest_path) != manifest:
                raise ValueError("resume manifest identity mismatch")
        else:
            (output / "actors").mkdir(exist_ok=True)
            (output / "grader").mkdir(exist_ok=True)
            (output / "instructions").mkdir(exist_ok=True)
            for arm in manifest["configuration"]["arms"]:
                if arm.get("instruction_file"):
                    shutil.copyfile(arm["instruction_file"], output / "instructions" / (arm["id"] + ".txt"))
            for position, case in enumerate(manifest["cases"]):
                shutil.copyfile(case["source"], output / "actors" / f"{position:03d}.json")
            atomic_json(output / "grader/gold.json", gold)
            atomic_json(manifest_path, manifest)
        check_actor_custody(manifest, output, gold)
        if args.prepare_only:
            print(json.dumps({"manifest_id": manifest["manifest_id"], "prepared": True}))
            return 0
        try:
            for position, case, repetition, model, arm, slug in cells(manifest):
                check_live(manifest)
                check_actor_custody(manifest, output, gold)
                directory = output / "runs" / slug
                if (directory / "receipt.json").exists():
                    continue
                if directory.exists():
                    started_path = directory / "started.json"
                    if not started_path.exists():
                        raise ValueError("existing cell directory lacks its start receipt; inspect custody before resuming")
                    started = read_json(started_path)
                    if started.get("manifest_id") != manifest["manifest_id"]:
                        raise ValueError("interrupted cell has a different manifest")
                    interrupted = {**started, "status": "error", "wall_time_s": None,
                                   "prediction": {"id": case["id"], "status": "error", "prediction": None,
                                                  "error": {"type": "InterruptedAttempt", "message": "Prior attempt did not finish."}}}
                    atomic_json(directory / "receipt.json", interrupted)
                    continue
                result = run_cell(manifest, position, case, repetition, model, arm, slug, output, args.container_name)
                print(json.dumps({"event": "benchmark-case", "model": model["id"], "arm": arm["id"],
                                  "id": case["id"], "status": result["status"],
                                  "native_requests": result["backend_usage"]["native_requests"]}), flush=True)
                summarize(manifest, gold, output)
        finally:
            result = summarize(manifest, gold, output)
        print(json.dumps({"manifest_id": manifest["manifest_id"], "complete": result["complete"],
                          "completed_cells": result["completed_cells"]}), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
