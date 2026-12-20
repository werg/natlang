#!/usr/bin/env python3
"""Unified production pipeline dispatcher & manifest validator for NatLang.

Reads ``training/production-pipeline.json`` as the single source of truth for NatLang's
canonical continual-learning, externalized-parameter, evaluation, and adapted-serving pillars.

Examples:
    python3 scripts/natlang_pipeline.py list-pillars
    python3 scripts/natlang_pipeline.py status
    python3 scripts/natlang_pipeline.py check
    python3 scripts/natlang_pipeline.py run public_10x_benchmark -- --help
    python3 scripts/natlang_pipeline.py eval-10x --help
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = REPO_ROOT / "training" / "production-pipeline.json"

REQUIRED_PILLARS = (
    "living_codebase_evolve",
    "base_sft_refresh",
    "segmented_reasoning_rl",
    "differentiable_memory_seesaw",
    "disk_backed_moe_sleep_compiler",
    "online_rl_multidomain",
    "public_10x_benchmark",
    "native_adapted_serving",
    "whole_graph_rl",
    "decision_head",
    "call_graph_fusion",
    "hierarchical_meta_bank",
)


def load_manifest(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    path = repo_root / "training" / "production-pipeline.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("schema") != "natlang.production-pipeline/v1":
        raise ValueError(f"Invalid production pipeline manifest schema in {path}")
    return data


def _collect_manifest_paths(pillar: dict[str, Any]) -> list[str]:
    paths: list[str] = []
    for key in ("entrypoint", "serving_consumer"):
        val = pillar.get(key)
        if isinstance(val, str) and val:
            paths.append(val)
    for key in ("components", "integration_checks"):
        vals = pillar.get(key)
        if isinstance(vals, list):
            paths.extend(str(v) for v in vals if v)
    sub_targets = pillar.get("sub_targets")
    if isinstance(sub_targets, dict):
        paths.extend(str(v) for v in sub_targets.values() if v)
    dispatch = pillar.get("dispatch")
    if isinstance(dispatch, dict):
        kind = str(dispatch.get("kind") or dispatch.get("runner") or "").strip().lower()
        target = dispatch.get("target")
        if kind in ("node", "python", "shell") and isinstance(target, str) and target:
            paths.append(target)
    return list(dict.fromkeys(paths))


def inspect_pillars(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    manifest = load_manifest(repo_root)
    pillars = manifest.get("pillars", {})
    summary: dict[str, Any] = {}
    all_ok = True
    for pillar_id, spec in pillars.items():
        refs = _collect_manifest_paths(spec)
        missing = [rel for rel in refs if not (repo_root / rel).exists()]
        ok = len(missing) == 0
        if not ok:
            all_ok = False
        summary[pillar_id] = {
            "title": spec.get("title", pillar_id),
            "entrypoint": spec.get("entrypoint"),
            "serving_consumer": spec.get("serving_consumer"),
            "integration_checks": spec.get("integration_checks", []),
            "aliases": spec.get("aliases", []),
            "sub_targets": spec.get("sub_targets", {}),
            "files_checked": len(refs),
            "missing_files": missing,
            "ok": ok,
        }
    top_refs = [
        manifest.get("unified_cli"),
        manifest.get("ratchet_test"),
        manifest.get("exclusions_manifest"),
        manifest.get("exclusions_loader"),
    ]
    missing_top = [str(r) for r in top_refs if r and not (repo_root / str(r)).exists()]
    if missing_top:
        all_ok = False
    return {
        "schema": manifest["schema"],
        "ok": all_ok,
        "pillar_count": len(summary),
        "missing_top_level": missing_top,
        "pillars": summary,
    }


def extract_emitted_runtime_events(repo_root: Path, roots: list[str]) -> set[str]:
    emitted: set[str] = set()
    pattern = re.compile(r"(?:emit|graphNode)\s*\((?:[^,\n]+,\s*)?['\"]([a-z0-9_]+)['\"]")
    for rel in roots:
        target = repo_root / rel
        files = [target] if target.is_file() else sorted(target.rglob("*.ts")) if target.is_dir() else []
        for path in files:
            text = path.read_text(encoding="utf-8", errors="replace")
            emitted.update(pattern.findall(text))
    return emitted


def extract_consumed_agent_runner_events(agent_runner_text: str) -> set[str]:
    consumed: set[str] = set()
    for match in re.finditer(r"GRAPH_EVENT_KINDS\s*=\s*new\s+Set\s*\(\s*\[([^\]]+)\]\s*\)", agent_runner_text):
        consumed.update(re.findall(r"['\"]([a-z0-9_]+)['\"]", match.group(1)))
    consumed.update(re.findall(r"(?<!typeof\s)\bev\.kind\s*===\s*['\"]([a-z0-9_]+)['\"]", agent_runner_text))
    return consumed


def validate_production_wiring(repo_root: Path = REPO_ROOT) -> list[str]:
    errors: list[str] = []
    manifest = load_manifest(repo_root)
    pillars = manifest.get("pillars", {})

    # 1. All required pillars exist and every referenced file exists.
    for pid in REQUIRED_PILLARS:
        if pid not in pillars:
            errors.append(f"Missing required pillar in production-pipeline.json: {pid}")

    status = inspect_pillars(repo_root)
    for rel in status["missing_top_level"]:
        errors.append(f"Missing top-level manifest file: {rel}")
    for pid, pinfo in status["pillars"].items():
        for rel in pinfo["missing_files"]:
            errors.append(f"Pillar '{pid}' references missing file: {rel}")

    invariants = manifest.get("invariants", {})

    # 2. Telemetry events consumed by agent-runner.ts must match emitted runtime events.
    consumer_rel = invariants.get("telemetry_consumer", "ts-host/src/evolution/agent-runner.ts")
    emit_roots = invariants.get("telemetry_emit_roots", ["ts-host/src/runtime", "ts-host/src/native"])
    consumer_path = repo_root / consumer_rel
    if consumer_path.is_file():
        runner_text = consumer_path.read_text(encoding="utf-8")
        consumed = extract_consumed_agent_runner_events(runner_text)
        emitted = extract_emitted_runtime_events(repo_root, list(emit_roots))
        if not consumed:
            errors.append(f"No telemetry event kinds extracted from {consumer_rel}")
        unknown = sorted(consumed - emitted)
        if unknown:
            errors.append(
                f"{consumer_rel} checks event kinds never emitted by ts-host runtime: {unknown}"
            )
        if "adaptationProvenance" in runner_text:
            errors.append(
                f"{consumer_rel} references non-existent 'adaptationProvenance' (InvocationTrace uses '.adaptation')"
            )
    else:
        errors.append(f"Missing telemetry consumer: {consumer_rel}")

    # 3. Public 10x benchmark exclusions wired into load_held_exclusions and training consumers.
    pub_inv = invariants.get("public_10x_exclusions", {})
    excl_rel = pub_inv.get("manifest", "training/public-10x-benchmark-exclusions.json")
    loader_rel = pub_inv.get("loader", "scripts/ingest_evolve_tasks.py")
    loader_symbol = pub_inv.get("loader_symbol", "load_held_exclusions")
    excl_path = repo_root / excl_rel
    loader_path = repo_root / loader_rel
    if not excl_path.is_file():
        errors.append(f"Missing exclusions manifest: {excl_rel}")
    if loader_path.is_file():
        loader_text = loader_path.read_text(encoding="utf-8")
        if f"def {loader_symbol}(" not in loader_text:
            errors.append(f"{loader_rel} missing function {loader_symbol}")
        if "public-10x-benchmark-exclusions.json" not in loader_text:
            errors.append(f"{loader_rel}:{loader_symbol} does not load {excl_rel}")
    else:
        errors.append(f"Missing exclusions loader: {loader_rel}")
    for consumer in pub_inv.get("training_consumers", []):
        cpath = repo_root / consumer
        if not cpath.is_file():
            errors.append(f"Missing training exclusion consumer: {consumer}")
        elif loader_symbol not in cpath.read_text(encoding="utf-8", errors="replace"):
            errors.append(f"{consumer} does not reference {loader_symbol}")

    # 4. JIT oracle verification outcome wiring in agent-runner.ts and loop.ts.
    jit_inv = invariants.get("jit_oracle_wiring", {})
    runner_rel = jit_inv.get("runner", "ts-host/src/evolution/agent-runner.ts")
    loop_rel = jit_inv.get("loop", "ts-host/src/evolution/loop.ts")
    if (repo_root / runner_rel).is_file():
        rtxt = (repo_root / runner_rel).read_text(encoding="utf-8")
        for sym in jit_inv.get("required_symbols", []):
            if sym not in rtxt:
                errors.append(f"{runner_rel} missing required JIT oracle symbol '{sym}'")
    if (repo_root / loop_rel).is_file():
        ltxt = (repo_root / loop_rel).read_text(encoding="utf-8")
        if "recordOracleOutcome" not in ltxt:
            errors.append(f"{loop_rel} does not invoke recordOracleOutcome after env.verify()")
        if "elig.canLearn" not in ltxt:
            errors.append(f"{loop_rel} missing elig.canLearn fail-closed guard")
    cfg_rt = repo_root / "ts-host" / "src" / "configured-runtime.ts"
    if cfg_rt.is_file():
        cfg_txt = cfg_rt.read_text(encoding="utf-8")
        if "jit-support.jsonl" not in cfg_txt:
            errors.append(
                "ts-host/src/configured-runtime.ts does not default durable JIT supportStore to <programRoot>/.natlang/jit-support.jsonl"
            )

    # 5. Chunky rolling.codes.v1 wire protocol compatibility (optional pooled_b64 / pooled_shape).
    chunky_inv = invariants.get("chunky_protocol", {})
    hook_path = repo_root / chunky_inv.get("hook", "ts-host/src/runtime/chunky-hook.ts")
    client_path = repo_root / chunky_inv.get("client", "ts-host/src/model/chunky-client.ts")
    bridge_path = repo_root / chunky_inv.get("bridge", "ts-host/src/model/chunky-megachunk-bridge.ts")
    if hook_path.is_file():
        htxt = hook_path.read_text(encoding="utf-8")
        for opt_field in chunky_inv.get("optional_fields", ["pooled_b64", "pooled_shape"]):
            if not re.search(rf"\b{re.escape(opt_field)}\s*\?:", htxt):
                errors.append(f"{hook_path.relative_to(repo_root)} must mark '{opt_field}' optional")
        for rc_field in chunky_inv.get("rolling_codes_fields", ["format", "byte_size"]):
            if rc_field not in htxt:
                errors.append(f"{hook_path.relative_to(repo_root)} missing rolling.codes.v1 field '{rc_field}'")
    if client_path.is_file():
        ctxt = client_path.read_text(encoding="utf-8")
        if re.search(r"&&\s*typeof\s+obj\.pooled_b64\s*===\s*['\"]string['\"]", ctxt):
            errors.append(
                f"{client_path.relative_to(repo_root)} unconditionally requires pooled_b64 (breaks rolling.codes.v1)"
            )
    if bridge_path.is_file():
        btxt = bridge_path.read_text(encoding="utf-8")
        if re.search(r"^\s*pooled_bytes_b64\s*:\s*encoded\.pooled_b64\.length", btxt, re.M):
            errors.append(
                f"{bridge_path.relative_to(repo_root)} reads encoded.pooled_b64.length without guarding optional pooled_b64"
            )

    return errors


def _select_python(repo_root: Path) -> str:
    override = os.environ.get("NATLANG_PYTHON")
    if override:
        return override
    for candidate in (
        repo_root / ".venv-neuralese" / "bin" / "python",
        repo_root / ".venv" / "bin" / "python",
    ):
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return sys.executable


def _select_node() -> str:
    dev_root = Path.home() / ".local" / "share" / "natlang-dev"
    if dev_root.is_dir():
        candidates = sorted(dev_root.glob("node-v24*/bin/node"))
        if candidates:
            return str(candidates[-1])
    return shutil.which("node") or "node"


def resolve_dispatch_command(
    target_name: str,
    forwarded_args: list[str],
    repo_root: Path = REPO_ROOT,
) -> list[str]:
    manifest = load_manifest(repo_root)
    pillars = manifest.get("pillars", {})
    cleaned_args = forwarded_args[1:] if forwarded_args and forwarded_args[0] == "--" else list(forwarded_args)

    # Direct pillar ID or alias match
    for pid, spec in pillars.items():
        aliases = set(spec.get("aliases", []))
        if target_name == pid or target_name in aliases:
            dispatch = spec.get("dispatch", {})
            runner = dispatch.get("runner", "python")
            target = str(repo_root / dispatch["target"])
            prefix = list(dispatch.get("prefix_args", []))
            exe = _select_node() if runner == "node" else _select_python(repo_root)
            return [exe, target, *prefix, *cleaned_args]
        sub_targets = spec.get("sub_targets", {})
        if isinstance(sub_targets, dict) and target_name in sub_targets:
            sub_rel = str(sub_targets[target_name])
            exe = _select_node() if sub_rel.endswith((".js", ".mjs", ".ts")) else _select_python(repo_root)
            return [exe, str(repo_root / sub_rel), *cleaned_args]

    available = sorted(
        set(pillars.keys())
        | {a for s in pillars.values() for a in s.get("aliases", [])}
        | {k for s in pillars.values() for k in (s.get("sub_targets") or {}).keys()}
    )
    raise KeyError(f"Unknown pipeline target '{target_name}'. Available: {', '.join(available)}")


def _cmd_list_pillars(as_json: bool) -> int:
    manifest = load_manifest(REPO_ROOT)
    pillars = manifest["pillars"]
    if as_json:
        print(json.dumps(pillars, indent=2))
        return 0
    for pid, spec in pillars.items():
        aliases = ", ".join(spec.get("aliases", []))
        subs = ", ".join((spec.get("sub_targets") or {}).keys())
        alias_note = f" (aliases: {aliases})" if aliases else ""
        sub_note = f" [sub-targets: {subs}]" if subs else ""
        print(f"- {pid}{alias_note}{sub_note}")
        print(f"    entrypoint: {spec['entrypoint']}")
        print(f"    consumer:   {spec['serving_consumer']}")
        print(f"    role:       {spec['role']}")
    return 0


def _cmd_status(as_json: bool) -> int:
    info = inspect_pillars(REPO_ROOT)
    if as_json:
        print(json.dumps(info, indent=2))
        return 0 if info["ok"] else 1
    print(f"NatLang Production Pipeline ({info['schema']}) — {info['pillar_count']} pillars")
    for pid, pinfo in info["pillars"].items():
        badge = "OK" if pinfo["ok"] else "MISSING"
        print(f"  [{badge:7s}] {pid:32s} ({pinfo['files_checked']} files) -> {pinfo['entrypoint']}")
        for m in pinfo["missing_files"]:
            print(f"            MISSING: {m}")
    for m in info["missing_top_level"]:
        print(f"  [MISSING] top-level: {m}")
    return 0 if info["ok"] else 1


def _cmd_check(as_json: bool) -> int:
    errors = validate_production_wiring(REPO_ROOT)
    if as_json:
        print(json.dumps({"ok": not errors, "error_count": len(errors), "errors": errors}, indent=2))
    elif errors:
        print(f"FAILED: {len(errors)} production wiring error(s):")
        for err in errors:
            print(f"  - {err}")
    else:
        print(f"OK: all {len(REQUIRED_PILLARS)} production pillars and wiring invariants verified.")
    return 0 if not errors else 1


def _cmd_run(target: str, forwarded: list[str], dry_run: bool) -> int:
    try:
        cmd = resolve_dispatch_command(target, forwarded, REPO_ROOT)
    except KeyError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if dry_run:
        print(json.dumps({"command": cmd}, indent=2))
        return 0
    return subprocess.call(cmd, cwd=str(REPO_ROOT))


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        parser = argparse.ArgumentParser(
            prog="natlang_pipeline.py",
            description="Unified production pipeline dispatcher & manifest validator for NatLang.",
        )
        parser.add_argument(
            "command",
            help="status | check | list-pillars | run <pillar> [-- args...] | <pillar-or-alias> [args...]",
        )
        parser.print_help()
        return 0

    cmd = args[0]
    rest = args[1:]

    if cmd == "list-pillars":
        return _cmd_list_pillars("--json" in rest)
    if cmd == "status":
        return _cmd_status("--json" in rest)
    if cmd == "check":
        return _cmd_check("--json" in rest)
    if cmd == "run":
        dry_run = False
        cleaned: list[str] = []
        i = 0
        while i < len(rest):
            if rest[i] == "--dry-run" and not cleaned:
                dry_run = True
                i += 1
                continue
            cleaned.append(rest[i])
            i += 1
        if not cleaned:
            print("Usage: natlang_pipeline.py run [--dry-run] <pillar|alias> [-- args...]", file=sys.stderr)
            return 2
        target = cleaned[0]
        forwarded = cleaned[1:]
        if forwarded and forwarded[0] == "--dry-run":
            dry_run = True
            forwarded = forwarded[1:]
        return _cmd_run(target, forwarded, dry_run)

    # Direct shorthand dispatch: `natlang_pipeline.py <pillar|alias|sub-target> [--dry-run] [args...]`
    dry_run = False
    if rest and rest[0] == "--dry-run":
        dry_run = True
        rest = rest[1:]
    return _cmd_run(cmd, rest, dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
