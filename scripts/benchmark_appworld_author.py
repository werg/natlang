#!/usr/bin/env python3
"""Support-only AppWorld program authoring with immutable cost and freeze receipts.

This is experiment plumbing around the existing backend admission/accounting and
isolated AppWorld actors. Author code is never imported or executed here. Keep
the support projection, generated source, raw responses and traces private.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import time
import urllib.request

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from scripts.benchmark_appworld import decode
from scripts.benchmark_compare import (
    admitted_case, atomic_json, backend_usage, canonical, native_records,
    no_secrets, process_identity, safe_id, sha,
)
from scripts.benchmark_harnesses import loopback_url

PROGRAM_SCHEMA = "natlang.appworld-program/1"
SUPPORT_SCHEMA = "natlang.appworld-author-support/1"
MANIFEST_SCHEMA = "natlang.appworld-program-authoring/1"
RESULT_SCHEMA = "natlang.appworld-program-authoring-result/1"
VALIDATION_SCHEMA = "natlang.appworld-program-validation/1"
HARNESSES = ("natlang", "smolagents-context")
MAX_ARTIFACT_BYTES = 131072
MAX_SOURCE_BYTES = 65536
MAX_DIAGNOSTIC_CHARS = 10000
TASK_CONTRACT = {
    "input": "{task_id:string,instruction:string,apps:string[]}",
    "output": "{summary:string}",
    "service": "call_api(app:string,api:string,arguments:object) -> {ok:true,result:JSON} or {ok:false,error:string,...}",
}
AUTHOR_INSTRUCTION = """Write one reusable executable automation program for the specified harness.
The program will run on fresh AppWorld tasks, including task families absent
from the support examples. The examples describe training tasks only; they are
not solved demonstrations. Use the public task instruction and APIs at runtime.
Do not embed support task identifiers, entity values, fixed answers, or a task
lookup table. Do not fetch reference solutions, graders, test data or feedback.
You may author semantic helpers, exact computation, loops, checks and reusable
control flow. Prefer useful shared helpers for discovery, pagination, exact
filtering/deduplication/aggregation and public postcondition checks. Use narrow
semantic calls where they remove work from repeated execution; choose structure
for a concrete purpose. Delegation remains available in both harnesses.
Preserve access to complete observations and handle pagination. call_api returns
a full envelope: {ok:true,result:JSON} or {ok:false,error:string,...}; check ok
before using result. The outer actor alone sends the world persistence/finish
frame after execution; your program never writes protocol frames itself.
Make public API discoveries instead of assuming undocumented parameter names.
All semantic calls must use the supplied harness and fixed configured model;
all world access must use call_api. Do not select a model, endpoint or resource
budget. The outer actor enforces aggregate model/API/time limits.
Call supervisor.complete_task only after performing the required work, passing
an answer when the task asks a question. Returning a summary does not establish
task success; a separate official evaluator grades final world state.
Return exactly one JSON artifact with schema, harness, entry and files. No
Markdown fences, commentary or additional fields. Do not run any tools now.
"""
NATLANG_GUIDE = """The artifact uses harness "natlang", entry "workflow.nl", and a
files object of relative .nl/.ts source files. It is loaded by the actual
loadVirtualNatlang compiler. The root receives one argument named task and
returns exactly {summary:string}. Use YAML frontmatter, for example:
---
args:
  task: "{task_id:string;instruction:string;apps:string[]}"
returns: "{summary:string}"
---
Carry out task.instruction using the public appworld.call_api service.
The runtime supplies the typed appworld service; no service frontmatter is
needed. Use await appworld.call_api(app, api, arguments) in executable code.
A child at workflow/child.nl has its own args/returns frontmatter and is callable
as child(task) from workflow.nl. A workflow/helper.ts module exposes its exports
as helper.exportName(...). Natural-language function bodies may compose typed
helpers and ordinary TypeScript computation. Keep helper contracts explicit.
The task object is runtime input, not a string substitution. Finite decisions
must use the configured real decision model; do not generate fake confidence.
Do not import filesystem, network, process, provider or private benchmark APIs.
"""
SMOL_GUIDE = """The artifact uses harness "smolagents-context", entry
"workflow.py", and exactly one Python source file. Export:
def run_workflow(task, call_api, run_agent):
    ...
    return {"summary": "A concise account of the observed result"}
call_api(app, api, arguments) performs one guarded public world request.
run_agent(prompt, context) invokes the genuine official smolagents CodeAgent
with the supplied call_api tool and fixed model. It seeds additional_args with
{"context": context}; the model may inspect context as a Python variable.
Use run_agent for semantic work and Python for reusable exact orchestration.
You may call run_agent more than once, but all calls share the outer budget.
Do not implement another model client, replace the harness, select an endpoint,
import network/process/filesystem helpers or read files from the actor.
The function is synchronous. Its final return must be exactly {"summary": str}.
"""


def digest(value: object) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def read(path: Path, limit: int = 1048576):
    if path.stat().st_size > limit:
        raise ValueError("input file exceeds its declared byte bound")
    return decode(path.read_bytes())


def private_directory(path: Path) -> None:
    path.mkdir(parents=True, mode=0o700, exist_ok=False)
    path.chmod(0o700)


def write(path: Path, value: object) -> None:
    atomic_json(path, value, private=True)


def family(task_id: str) -> str:
    if not isinstance(task_id, str) or not re.fullmatch(r"[a-f0-9]{7}_[1-9][0-9]*", task_id):
        raise ValueError("invalid official task identifier")
    return task_id.rsplit("_", 1)[0]


def project_support(root: Path, task_ids: list[str]) -> dict:
    """Read only train instructions and the global public discovery contracts."""
    if not 1 <= len(task_ids) <= 12 or len(set(task_ids)) != len(task_ids):
        raise ValueError("select one to twelve distinct support task IDs")
    split_path = root / "data/datasets/train.txt"
    train = set(split_path.read_text().splitlines())
    for task_id in task_ids:
        family(task_id)
        if task_id not in train:
            raise ValueError("author support must come from the official train split")
    docs_root = root / "data/api_docs/standard"
    apps = sorted(path.stem for path in docs_root.glob("*.json")
                  if path.is_file() and path.stem != "admin")
    if not apps or any(not re.fullmatch(r"[a-z][a-z_]*", app) for app in apps):
        raise ValueError("invalid public application catalog")
    selected = {
        "api_docs": ("show_app_descriptions", "show_api_descriptions", "show_api_doc", "search_api_docs"),
        "supervisor": ("show_profile", "show_account_passwords", "show_active_task", "complete_task"),
    }
    docs, doc_hashes = {}, {}
    public_fields = ("app_name", "api_name", "path", "method", "description", "parameters", "response_schemas")
    for app, names in selected.items():
        path = docs_root / (app + ".json")
        all_docs = read(path)
        docs[app] = {name: {key: all_docs[name][key] for key in public_fields} for name in names}
        doc_hashes[app] = sha(path)
    cases, spec_hashes = [], {}
    for task_id in task_ids:
        path = root / "data/tasks" / task_id / "specs.json"
        specs = read(path)
        instruction = specs.get("instruction")
        if not isinstance(instruction, str) or not 1 <= len(instruction) <= 12000:
            raise ValueError("support instruction missing or too large")
        cases.append({"task_id": task_id, "family": family(task_id), "instruction": instruction})
        spec_hashes[task_id] = sha(path)
    if sum(len(case["instruction"]) for case in cases) > 24000:
        raise ValueError("complete support instructions exceed the declared bound; do not truncate")
    value = {
        "schema": SUPPORT_SCHEMA, "split": "train", "cases": cases, "apps": apps,
        "public_api_docs": docs,
        "source": {"split_sha256": sha(split_path), "task_specs_sha256": spec_hashes,
                   "public_api_docs_sha256": doc_hashes},
    }
    value["support_id"] = digest(value)
    return value


def validate_support(value: dict) -> dict:
    keys = {"schema", "split", "cases", "apps", "public_api_docs", "source", "support_id"}
    if (not isinstance(value, dict) or set(value) != keys
            or value["schema"] != SUPPORT_SCHEMA or value["split"] != "train"):
        raise ValueError("expected a train-only public support projection")
    if value["support_id"] != digest({k: v for k, v in value.items() if k != "support_id"}):
        raise ValueError("support projection integrity mismatch")
    cases = value["cases"]
    if not isinstance(cases, list) or not 1 <= len(cases) <= 12:
        raise ValueError("invalid support case count")
    ids = []
    for case in cases:
        if not isinstance(case, dict) or set(case) != {"task_id", "family", "instruction"}:
            raise ValueError("support contains fields outside the public task projection")
        if case["family"] != family(case["task_id"]):
            raise ValueError("support family identity mismatch")
        if not isinstance(case["instruction"], str) or not 1 <= len(case["instruction"]) <= 12000:
            raise ValueError("invalid support instruction")
        ids.append(case["task_id"])
    if len(set(ids)) != len(ids) or sum(len(c["instruction"]) for c in cases) > 24000:
        raise ValueError("duplicate or oversized support")
    if (not isinstance(value["apps"], list) or not value["apps"]
            or any(not isinstance(app, str) or not re.fullmatch(r"[a-z][a-z_]*", app)
                   for app in value["apps"])):
        raise ValueError("invalid support application catalog")
    return value


def validate_artifact(value: dict, harness: str) -> dict:
    if (not isinstance(value, dict) or set(value) != {"schema", "harness", "entry", "files"}
            or value.get("schema") != PROGRAM_SCHEMA or value.get("harness") != harness
            or harness not in HARNESSES):
        raise ValueError("artifact must match the exact program envelope and selected harness")
    entry = "workflow.nl" if harness == "natlang" else "workflow.py"
    files = value["files"]
    if value["entry"] != entry or not isinstance(files, dict) or not 1 <= len(files) <= 8 or entry not in files:
        raise ValueError("artifact must contain the declared workflow entry")
    if harness == "smolagents-context" and set(files) != {"workflow.py"}:
        raise ValueError("the Python artifact supports one complete module")
    total = 0
    for name, source in files.items():
        if (not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./-]{0,127}", name)
                or PurePosixPath(name).is_absolute() or ".." in PurePosixPath(name).parts
                or "." in name.split("/") or "" in name.split("/")
                or PurePosixPath(name).suffix not in ((".nl", ".ts") if harness == "natlang" else (".py",))):
            raise ValueError("artifact source paths must be bounded relative source files")
        if not isinstance(source, str) or not source.strip() or "\0" in source:
            raise ValueError("artifact source must be nonempty text without NUL")
        total += len(source.encode("utf-8"))
    if total > MAX_SOURCE_BYTES or len(canonical(value)) > MAX_ARTIFACT_BYTES:
        raise ValueError("artifact exceeds the declared complete-source bound")
    return value


def artifact_from_response(response: dict, harness: str) -> dict:
    choices = response.get("choices") if isinstance(response, dict) else None
    if not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], dict):
        raise ValueError("author must return exactly one choice")
    choice = choices[0]
    if choice.get("finish_reason") != "stop":
        raise ValueError("author did not finish within the output budget")
    message = choice.get("message", {})
    if not isinstance(message, dict) or message.get("tool_calls"):
        raise ValueError("authoring exposes no tools")
    content = message.get("content")
    if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_ARTIFACT_BYTES:
        raise ValueError("author returned no bounded artifact text")
    return validate_artifact(decode(content.encode("utf-8")), harness)


def validate_compilation(value: dict, artifact_sha256: str, expected_status: str) -> dict:
    if (not isinstance(value, dict) or value.get("schema") != VALIDATION_SCHEMA
            or value.get("artifact_sha256") != artifact_sha256
            or value.get("status") != expected_status or value.get("stage") != "compile"):
        raise ValueError("isolated compilation receipt does not match this artifact/status")
    allowed = {"schema", "artifact_sha256", "status", "stage", "diagnostics", "validator"}
    diagnostics = value.get("diagnostics")
    if (set(value) - allowed or not isinstance(diagnostics, list)
            or any(not isinstance(item, str) for item in diagnostics)
            or sum(map(len, diagnostics)) > MAX_DIAGNOSTIC_CHARS):
        raise ValueError("expected bounded compiler diagnostics, not task or grading feedback")
    if expected_status == "invalid" and not diagnostics:
        raise ValueError("a repair requires an explicit compiler diagnostic")
    return value


def attempt_record(directory: Path) -> tuple[dict, dict]:
    manifest, result = read(directory / "manifest.json"), read(directory / "result.json")
    if (manifest.get("schema") != MANIFEST_SCHEMA or result.get("schema") != RESULT_SCHEMA
            or result.get("manifest_id") != manifest.get("manifest_id")
            or manifest["manifest_id"] != digest({k: v for k, v in manifest.items() if k != "manifest_id"})):
        raise ValueError("author attempt identity mismatch")
    response = directory / "response.json"
    if result.get("response_sha256") and (not response.is_file() or sha(response) != result["response_sha256"]):
        raise ValueError("author response changed")
    if result.get("artifact_sha256"):
        artifact = directory / "artifact.json"
        if not artifact.is_file() or sha(artifact) != result["artifact_sha256"]:
            raise ValueError("author artifact changed")
        validate_artifact(read(artifact, MAX_ARTIFACT_BYTES), manifest["harness"])
    return manifest, result


def repair_context(directory: Path, validation_path: Path | None, harness: str,
                   support_id: str, identity_sha256: str, limits: dict) -> tuple[dict, dict]:
    manifest, result = attempt_record(directory)
    if (manifest.get("attempt_index") != 0 or manifest.get("parent_attempt")
            or manifest["harness"] != harness or manifest["support"]["support_id"] != support_id
            or manifest["identity_sha256"] != identity_sha256 or manifest["limits"] != limits
            or manifest["source_sha256"] != sha(Path(__file__))):
        raise ValueError("repair must follow the unchanged initial author contract exactly once")
    usage = result.get("backend_usage", {})
    if (usage.get("native_requests") != 1 or usage.get("unsettled_requests") != 0
            or usage.get("failed_requests") != 0):
        raise ValueError("infrastructure failures or unsettled work are not compiler repair candidates")
    if result.get("status") == "candidate":
        if validation_path is None:
            raise ValueError("candidate repair requires an isolated invalid compile receipt")
        diagnostics = validate_compilation(read(validation_path), result["artifact_sha256"], "invalid")
        previous = read(directory / "artifact.json", MAX_ARTIFACT_BYTES)
    elif result.get("stage") == "artifact-contract" and result.get("response_sha256"):
        if validation_path is not None:
            raise ValueError("malformed response uses its retained contract error")
        diagnostics = {"stage": "artifact-contract", "diagnostics": [result["error"]["message"]]}
        previous = read(directory / "response.json")
    else:
        raise ValueError("only a retained artifact-contract or isolated compile failure may be repaired")
    parent = {
        "directory": str(directory), "manifest_sha256": sha(directory / "manifest.json"),
        "result_sha256": sha(directory / "result.json"),
        "validation_sha256": sha(validation_path) if validation_path is not None else None,
        "validation_path": str(validation_path.resolve()) if validation_path is not None else None,
        "validation": diagnostics if validation_path is not None else None,
    }
    feedback = {key: diagnostics[key] for key in ("stage", "diagnostics")}
    return {"previous_output": previous, "compiler_or_contract_feedback": feedback}, parent


def author(args: argparse.Namespace) -> int:
    identity_path = args.identity.resolve(strict=True)
    identity = read(identity_path)
    no_secrets(identity)
    if identity.get("schema") != "natlang.benchmark-backend/1":
        raise ValueError("author requires a frozen benchmark backend identity")
    if identity["process"] != process_identity(identity["process"]["pid"]):
        raise ValueError("author backend process changed")
    if not 1 <= args.max_output_tokens <= identity["limits"]["max_output_tokens"] or args.timeout <= 0:
        raise ValueError("author budgets must be positive and within the frozen backend cap")
    support_path = args.support.resolve(strict=True)
    support = validate_support(read(support_path))
    limits = {"max_attempts": 2, "native_requests_per_attempt": 1,
              "max_output_tokens_per_attempt": args.max_output_tokens,
              "temperature": 0.0, "timeout_s_per_attempt": args.timeout}
    user_input = {
        "harness": args.harness, "task_contract": TASK_CONTRACT,
        "artifact_contract": NATLANG_GUIDE if args.harness == "natlang" else SMOL_GUIDE,
        "support_examples": [{"instruction": c["instruction"]} for c in support["cases"]],
        "available_apps": support["apps"], "public_api_docs": support["public_api_docs"],
    }
    parent = None
    if args.repair_from is not None:
        repair, parent = repair_context(args.repair_from.resolve(strict=True), args.validation,
                                        args.harness, support["support_id"], sha(identity_path), limits)
        user_input["sole_repair"] = repair
    elif args.validation is not None:
        raise ValueError("--validation is only meaningful with --repair-from")
    messages = [{"role": "system", "content": AUTHOR_INSTRUCTION},
                {"role": "user", "content": json.dumps(user_input, ensure_ascii=False)}]
    manifest = {
        "schema": MANIFEST_SCHEMA, "name": args.name, "harness": args.harness,
        "code_revision": subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip(),
        "source_sha256": sha(Path(__file__)), "task_contract": TASK_CONTRACT,
        "support": {"support_id": support["support_id"], "projection_sha256": sha(support_path),
                    "task_ids": [c["task_id"] for c in support["cases"]],
                    "families": sorted({c["family"] for c in support["cases"]}), "source": support["source"]},
        "model": identity, "identity_sha256": sha(identity_path), "messages_sha256": digest(messages),
        "limits": limits, "attempt_index": 1 if parent else 0, "parent_attempt": parent,
        "custody": "Train-public-input-only; no gold, reference solutions, dev/final inputs or feedback. One initial attempt and at most one contract/compile repair. Generated source remains private.",
    }
    manifest["manifest_id"] = digest(manifest)
    case_key = args.name[:30] + "__author__" + manifest["manifest_id"][:12]
    url = loopback_url(identity["episode_base_url_template"].format(case_key=case_key)) + "/chat/completions"
    output = args.output_dir.resolve()
    private_directory(output)
    write(output / "manifest.json", manifest)
    write(output / "prompt.json", messages)
    result = {"schema": RESULT_SCHEMA, "manifest_id": manifest["manifest_id"], "case_key": case_key,
              "status": "error", "stage": "backend", "attempt_index": manifest["attempt_index"]}
    model = {"identity": identity}
    started = time.monotonic()
    try:
        body = {"model": identity.get("model_id") or identity["label"], "messages": messages,
                "max_tokens": args.max_output_tokens, "temperature": 0.0, "stream": False}
        with admitted_case(manifest, model, case_key) as offset:
            if any(row.get("case_key") == case_key for row in native_records(model)):
                raise RuntimeError("author-attempt-already-exists; do not regenerate prior work")
            request = urllib.request.Request(url, data=json.dumps(body).encode(),
                                             headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(request, timeout=args.timeout) as response:
                raw = decode(response.read(4 * MAX_ARTIFACT_BYTES + 1))
            write(output / "response.json", raw)
            result["response_sha256"] = sha(output / "response.json")
            result["response_usage"] = raw.get("usage") if isinstance(raw, dict) else None
            work = native_records(model)[offset:]
            foreign = [row for row in work if row.get("case_key") != case_key]
            if foreign:
                result["foreign_native_requests"] = foreign
                raise RuntimeError("author observed unassigned native work")
            if len(work) != 1 or work[0].get("kind") != "sample" or work[0].get("status") != "completed":
                raise RuntimeError("author requires exactly one completed native sample")
            if sha(identity_path) != manifest["identity_sha256"] or identity["process"] != process_identity(identity["process"]["pid"]):
                raise RuntimeError("author backend identity changed during the request")
            result["stage"] = "artifact-contract"
            artifact = artifact_from_response(raw, args.harness)
            write(output / "artifact.json", artifact)
            result.update(status="candidate", artifact_sha256=sha(output / "artifact.json"),
                          artifact_file="artifact.json", stage="needs-isolated-compilation")
    except Exception as exc:
        result["error"] = {"type": type(exc).__name__, "message": str(exc)[:MAX_DIAGNOSTIC_CHARS]}
    result["wall_time_s"] = time.monotonic() - started
    result["backend_usage"] = backend_usage(model, case_key)
    usage_chain = [result["backend_usage"]]
    if parent:
        usage_chain.insert(0, read(Path(parent["directory"]) / "result.json")["backend_usage"])
    result["cumulative_backend_usage"] = cumulative_usage(usage_chain)
    write(output / "result.json", result)
    print(json.dumps({key: result[key] for key in ("manifest_id", "status", "stage", "wall_time_s")}))
    return 0 if result["status"] == "candidate" else 1


def cumulative_usage(usages: list[dict]) -> dict:
    keys = ("native_requests", "reserved_prompt_tokens", "reserved_tokens",
            "known_generated_tokens", "unsettled_requests", "failed_requests")
    result = {key: sum(usage[key] for usage in usages) for key in keys}
    result["requests"] = [row for usage in usages for row in usage.get("requests", [])]
    result["case_keys"] = [usage["case_key"] for usage in usages if "case_key" in usage]
    return result


def freeze_attempt(directory: Path, validation_path: Path | None, output: Path,
                   *, unavailable: bool = False) -> dict:
    manifest, result = attempt_record(directory)
    validation = None
    failure = None
    if unavailable:
        if manifest.get("attempt_index") != 1 or not manifest.get("parent_attempt"):
            raise ValueError("unavailable finalization requires the exhausted initial and sole repair")
        if result.get("status") == "candidate":
            if validation_path is None:
                raise ValueError("unavailable candidate requires its invalid compile receipt")
            validation = validate_compilation(read(validation_path), result["artifact_sha256"], "invalid")
            failure = {"stage": "compile", "diagnostics": validation["diagnostics"]}
        elif result.get("stage") == "artifact-contract" and result.get("response_sha256"):
            if validation_path is not None:
                raise ValueError("malformed final output uses its retained contract error")
            failure = {"stage": "artifact-contract", "diagnostics": [result["error"]["message"]]}
        else:
            raise ValueError("unavailable finalization requires a retained contract/compile failure")
    else:
        if result.get("status") != "candidate" or validation_path is None:
            raise ValueError("a deployed freeze requires a candidate and valid isolated compile receipt")
        validation = validate_compilation(read(validation_path), result["artifact_sha256"], "valid")
    lineage = []
    compilations = []
    parent = manifest.get("parent_attempt")
    if parent:
        parent_dir = Path(parent["directory"])
        if (sha(parent_dir / "manifest.json") != parent["manifest_sha256"]
                or sha(parent_dir / "result.json") != parent["result_sha256"]):
            raise ValueError("initial author attempt changed after repair")
        pm, pr = attempt_record(parent_dir)
        if (pm.get("attempt_index") != 0 or pm.get("parent_attempt") or manifest["attempt_index"] != 1
                or any(pm[key] != manifest[key] for key in
                       ("harness", "identity_sha256", "support", "limits", "source_sha256"))):
            raise ValueError("invalid or changed author lineage")
        if parent.get("validation_sha256"):
            path = Path(parent["validation_path"])
            if sha(path) != parent["validation_sha256"]:
                raise ValueError("initial compiler feedback changed after repair")
            previous = validate_compilation(read(path), pr["artifact_sha256"], "invalid")
            if previous != parent["validation"]:
                raise ValueError("initial compiler feedback identity mismatch")
            compilations.append({"receipt_sha256": sha(path), "receipt": previous})
        lineage.append((parent_dir, pm, pr))
    elif manifest.get("attempt_index") != 0:
        raise ValueError("missing initial author attempt")
    lineage.append((directory, manifest, result))
    if validation is not None:
        compilations.append({"receipt_sha256": sha(validation_path), "receipt": validation})
    attempts = [{"manifest_id": m["manifest_id"], "result_sha256": sha(d / "result.json"),
                 "case_key": r["case_key"], "status": r["status"],
                 "wall_time_s": r["wall_time_s"], "backend_usage": r["backend_usage"]}
                for d, m, r in lineage]
    for attempt in attempts:
        usage = attempt["backend_usage"]
        if usage["native_requests"] != 1 or usage["unsettled_requests"] or usage["failed_requests"]:
            raise ValueError("cannot finalize with incomplete author work accounting")
    compiler_times = [item["receipt"].get("validator", {}).get("wall_time_s") for item in compilations]
    receipt = {
        "schema": "natlang.appworld-program-freeze/1", "harness": manifest["harness"],
        "status": "unavailable" if unavailable else "frozen",
        "author_status": "unavailable" if unavailable else "available",
        "artifact_sha256": None if unavailable else result["artifact_sha256"],
        "artifact_file": None if unavailable else "artifact.json",
        "candidate_artifact_sha256": result.get("artifact_sha256"),
        "support": manifest["support"], "author_identity_sha256": manifest["identity_sha256"],
        "validation_sha256": sha(validation_path) if validation_path is not None else None,
        "validation": validation, "compilation_validations": compilations, "failure": failure,
        "author_attempts": attempts,
        "cumulative_backend_usage": cumulative_usage([a["backend_usage"] for a in attempts]),
        "accounting": "Charge every listed physical author attempt once in experiment totals; charge their full sum once per deployed artifact/harness/executor combination before amortization. Compiler/runtime verification and execution costs are additional. Unavailable programs retain author costs and receive no fallback implementation.",
        "totals": {key: sum(a["backend_usage"][key] for a in attempts)
                   for key in ("native_requests", "reserved_prompt_tokens", "reserved_tokens", "known_generated_tokens")},
        "author_wall_time_s": sum(a["wall_time_s"] for a in attempts),
        "compiler_wall_time_s": (sum(compiler_times) if all(type(t) in (int, float) and t >= 0
                                                          for t in compiler_times) else None),
        "custody": "Program availability frozen before fresh confirmation; compilation is not semantic correctness. Generated source and support material remain private.",
    }
    receipt["freeze_id"] = digest(receipt)
    private_directory(output)
    if not unavailable:
        shutil.copyfile(directory / "artifact.json", output / "artifact.json")
        (output / "artifact.json").chmod(0o600)
    write(output / "freeze.json", receipt)
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    project = sub.add_parser("project")
    project.add_argument("--root", type=Path, required=True)
    project.add_argument("--task-ids", nargs="+", required=True)
    project.add_argument("--output-dir", type=Path, required=True)
    run = sub.add_parser("author")
    run.add_argument("--name", type=safe_id, required=True)
    run.add_argument("--identity", type=Path, required=True)
    run.add_argument("--support", type=Path, required=True)
    run.add_argument("--harness", choices=HARNESSES, required=True)
    run.add_argument("--output-dir", type=Path, required=True)
    run.add_argument("--max-output-tokens", type=int, default=4096)
    run.add_argument("--timeout", type=float, default=180)
    run.add_argument("--repair-from", type=Path)
    run.add_argument("--validation", type=Path)
    freeze = sub.add_parser("freeze")
    freeze.add_argument("--attempt-dir", type=Path, required=True)
    freeze.add_argument("--validation", type=Path)
    freeze.add_argument("--unavailable", action="store_true", help="retain an exhausted invalid author chain without a fallback program")
    freeze.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "author":
        return author(args)
    if args.command == "project":
        support = project_support(args.root.resolve(strict=True), args.task_ids)
        private_directory(args.output_dir)
        write(args.output_dir / "support.json", support)
        print(json.dumps({"support_id": support["support_id"], "tasks": len(support["cases"])}))
    else:
        receipt = freeze_attempt(args.attempt_dir.resolve(strict=True),
                                 args.validation.resolve(strict=True) if args.validation is not None else None,
                                 args.output_dir.resolve(), unavailable=args.unavailable)
        print(json.dumps({"freeze_id": receipt["freeze_id"], "artifact_sha256": receipt["artifact_sha256"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
