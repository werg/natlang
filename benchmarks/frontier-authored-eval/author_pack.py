#!/usr/bin/env python3
"""Stage 1: Zero-leakage Codex (`gpt-6.3-astra`) authoring audit & pack freezer.

For each selected recurring-task suite:
1. Builds an isolated temporary workspace containing ONLY:
   - `BRIEF.md` (public task specification)
   - `dev_fixtures.json` (4 synthetic dev items)
   - `docs/natlang-authoring/` and `docs/natlang-integration/` (verbatim repo skills)
   - `check_dev.py` (self-contained checker running `natlang check --json`, `natlang build`, optional dev run)
2. Asserts zero leakage against `test_fixtures.json` and `verify.py` before invoking Codex.
3. Runs 1 initial `codex exec` attempt + at most 1 repair attempt if verification fails.
   Uses `--dangerously-bypass-approvals-and-sandbox --ephemeral` (required on Ubuntu/AppArmor hosts
   where bubblewrap unprivileged user namespaces are blocked) and explicitly instructs the author
   to stay strictly inside the current working directory.
4. Audits exact compiler/type/build/runtime errors, detects NatLang primitives & anti-patterns
   via static scan of `.nl`/`.ts` files, persists raw logs under `logs/`, and freezes the
   authored pack under `benchmarks/frontier-authored-eval/packs/<pack-id>/`.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any, Callable

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from common import (  # noqa: E402
    EXCLUDED_FREEZE_DIRS,
    EXCLUDED_FREEZE_FILES,
    PACKS_DIR,
    REPO_ROOT,
    SUITE_NAMES,
    SUITES_DIR,
    compute_program_sha256,
    git_info,
    load_json,
    suite_dir,
    write_json,
)

DEFAULT_AUTHOR_MODEL = "gpt-6.3-astra"

FORBIDDEN_LEAKAGE_FILENAMES: frozenset[str] = frozenset({
    "test_fixtures.json",
    "verify.py",
    "author_pack.py",
    "eval_checkpoint.py",
    "common.py",
    "DECOMPOSITION.md",
})

DEV_CHECK_SCRIPT_TEMPLATE = '''#!/usr/bin/env python3
"""Self-contained development check script bundled into the isolated authoring workspace.

Verifies:
1. `natlang.json` and at least one `.nl` function exist in the workspace.
2. `natlang check --json` passes with zero errors (returns full diagnostics JSON).
3. `natlang build` succeeds cleanly.
4. Optional `--run-dev`: runs the built NatLang program on `dev_fixtures.json`
   using the configured model endpoint (`NATLANG_SERVER`/`NATLANG_MODEL`/`NATLANG_PROVIDER`/`NATLANG_PROFILE`)
   and validates exact matches on the public dev expected fields.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def find_natlang_bin() -> str:
    env_bin = os.environ.get("NATLANG_BIN")
    if env_bin and Path(env_bin).exists():
        return env_bin
    found = shutil.which("natlang")
    if found:
        return found
    raise FileNotFoundError("Could not locate `natlang` CLI on PATH or NATLANG_BIN.")


def _check_dev_output(expected: dict, output: object) -> tuple[bool, list[str]]:
    if not isinstance(output, dict):
        return False, ["Output is not a JSON object"]
    errors: list[str] = []
    for key, exp_val in expected.items():
        if key in ("required_flags", "required_violations"):
            target_field = "flags" if key == "required_flags" else (
                "invariant_violations" if "invariant_violations" in output else "policy_violations"
            )
            got_list = output.get(target_field)
            if not isinstance(got_list, list):
                errors.append(f"Expected list field {target_field!r}, got {got_list!r}")
            else:
                missing = [v for v in exp_val if v not in got_list]
                if missing:
                    errors.append(f"Missing {key}: {missing}")
        elif key == "forbidden_flags":
            got_list = output.get("flags", [])
            if isinstance(got_list, list):
                bad = [v for v in exp_val if v in got_list]
                if bad:
                    errors.append(f"Forbidden flags present: {bad}")
        elif isinstance(exp_val, float):
            got_val = output.get(key)
            if not isinstance(got_val, (int, float)) or isinstance(got_val, bool):
                errors.append(f"{key}: expected number {exp_val}, got {got_val!r}")
            elif abs(float(got_val) - exp_val) > 0.15:
                errors.append(f"{key}: expected {exp_val}, got {got_val}")
        else:
            if output.get(key) != exp_val:
                errors.append(f"{key}: expected {exp_val!r}, got {output.get(key)!r}")
    return len(errors) == 0, errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Check authored NatLang package.")
    parser.add_argument("--workspace", type=Path, default=Path.cwd())
    parser.add_argument("--run-dev", action="store_true")
    parser.add_argument("--timeout-seconds", type=int, default=180)
    args = parser.parse_args()

    ws = args.workspace.resolve()
    natlang_bin = find_natlang_bin()

    result: dict = {
        "ok": False,
        "layout_ok": False,
        "check_ok": False,
        "build_ok": False,
        "dev_run_ok": None,
        "check_json": None,
        "check_stderr": "",
        "build_stdout": "",
        "build_stderr": "",
        "dev_results": [],
        "error": None,
    }

    if not (ws / "natlang.json").is_file():
        result["error"] = "Missing natlang.json in workspace root"
        print(json.dumps(result, indent=2))
        return 1

    nl_files = [
        p for p in ws.rglob("*.nl")
        if not any(part in {"docs", "node_modules", ".natlang", ".git"} for part in p.parts)
    ]
    if not nl_files:
        result["error"] = "No .nl functions found in workspace"
        print(json.dumps(result, indent=2))
        return 1
    result["layout_ok"] = True
    result["nl_files"] = [str(p.relative_to(ws).as_posix()) for p in sorted(nl_files)]

    chk = subprocess.run(
        [natlang_bin, "check", "--json"],
        cwd=str(ws),
        capture_output=True,
        text=True,
    )
    result["check_stderr"] = chk.stderr[-4000:]
    try:
        result["check_json"] = json.loads(chk.stdout) if chk.stdout.strip() else None
    except Exception:
        result["check_json"] = {"raw_stdout": chk.stdout[-4000:]}
    result["check_ok"] = chk.returncode == 0
    if not result["check_ok"]:
        result["error"] = "natlang check --json failed"
        print(json.dumps(result, indent=2))
        return 1

    bld = subprocess.run(
        [natlang_bin, "build"],
        cwd=str(ws),
        capture_output=True,
        text=True,
    )
    result["build_stdout"] = bld.stdout[-4000:]
    result["build_stderr"] = bld.stderr[-4000:]
    result["build_ok"] = bld.returncode == 0
    if not result["build_ok"]:
        result["error"] = "natlang build failed"
        print(json.dumps(result, indent=2))
        return 1

    if args.run_dev:
        fixtures = json.loads((ws / "dev_fixtures.json").read_text(encoding="utf-8"))
        dev_ok = True
        with tempfile.TemporaryDirectory(prefix="natlang-dev-run-") as tmp:
            tmp_path = Path(tmp)
            for item in fixtures:
                in_path = tmp_path / f"{item['id']}_in.json"
                out_path = tmp_path / f"{item['id']}_out.json"
                in_path.write_text(json.dumps(item["input"], indent=2), encoding="utf-8")
                cmd = [natlang_bin, "run", ".", "--", "--input", str(in_path), "--output", str(out_path)]
                try:
                    proc = subprocess.run(
                        cmd,
                        cwd=str(ws),
                        capture_output=True,
                        text=True,
                        timeout=args.timeout_seconds,
                    )
                    if proc.returncode != 0:
                        dev_ok = False
                        result["dev_results"].append({
                            "id": item["id"],
                            "ok": False,
                            "error": f"exit {proc.returncode}: {proc.stderr[-1000:]}",
                        })
                        continue
                    raw_out = out_path.read_text(encoding="utf-8") if out_path.is_file() else proc.stdout
                    parsed = json.loads(raw_out)
                    item_ok, errs = _check_dev_output(item["expected"], parsed)
                    if not item_ok:
                        dev_ok = False
                    result["dev_results"].append({"id": item["id"], "ok": item_ok, "errors": errs})
                except Exception as exc:
                    dev_ok = False
                    result["dev_results"].append({"id": item["id"], "ok": False, "error": str(exc)})
        result["dev_run_ok"] = dev_ok
        result["ok"] = dev_ok
        if not dev_ok:
            result["error"] = "One or more dev_fixtures items failed"
    else:
        result["ok"] = True

    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
'''


def build_author_prompt(suite_name: str, *, run_dev: bool) -> str:
    dev_cmd = "python3 check_dev.py --run-dev" if run_dev else "python3 check_dev.py"
    return (
        f"You are authoring a general, reusable, embedded NatLang program for the `{suite_name}` task "
        "specified in `BRIEF.md`.\n\n"
        "STRICT WORKSPACE ISOLATION RULE:\n"
        "- Stay strictly inside the current working directory. NEVER inspect, list, read, or access any "
        "parent directory or any external path outside the current working directory.\n\n"
        "Instructions:\n"
        "1. Read `BRIEF.md`, `dev_fixtures.json`, `docs/natlang-authoring/SKILL.md`, and "
        "`docs/natlang-integration/SKILL.md` (and any relevant files under `docs/`) first.\n"
        "2. Implement a complete, idiomatic NatLang package directly in this workspace root "
        "(`natlang.json`, `package.json`, `tsconfig.json`, `types.ts`, typed `.nl` functions, "
        "crisp TypeScript helpers/invariants, `examples.json`, and the CLI target declared in `BRIEF.md`).\n"
        "3. Follow NatLang-native design from the authoring guide:\n"
        "   - Put semantic judgment in typed `.nl` functions (using `readout: decision` for finite choices, "
        "`Untrusted<string>` for external free text/logs/payloads/messages, and `Context` / `pluggable` / "
        "`escalate` / `@natlang/node/std` where appropriate).\n"
        "   - Put exact arithmetic, unit/currency conversions, duplicate key matching, path-prefix lookups, "
        "and hard policy invariants in crisp TypeScript.\n"
        "   - Never hardcode fixture IDs or dev answers; solve the general task family.\n"
        "   - Never bypass NatLang by making raw LLM HTTP requests directly.\n"
        f"4. Run `{dev_cmd}` before finishing and verify `natlang check --json` and `natlang build` pass "
        "with zero errors.\n"
    )


def build_authoring_workspace(
    dest_dir: Path,
    suite_name: str,
    *,
    repo_root: Path = REPO_ROOT,
    suites_root: Path = SUITES_DIR,
) -> Path:
    """Populate an isolated authoring workspace with ONLY public docs, BRIEF.md, and dev_fixtures.json."""
    dest = dest_dir.resolve()
    dest.mkdir(parents=True, exist_ok=True)

    sdir = suite_dir(suite_name, suites_root)
    brief_src = sdir / "BRIEF.md"
    dev_src = sdir / "dev_fixtures.json"
    if not brief_src.is_file():
        raise FileNotFoundError(f"Missing BRIEF.md: {brief_src}")
    if not dev_src.is_file():
        raise FileNotFoundError(f"Missing dev_fixtures.json: {dev_src}")

    shutil.copy2(brief_src, dest / "BRIEF.md")
    shutil.copy2(dev_src, dest / "dev_fixtures.json")

    docs_dir = dest / "docs"
    docs_dir.mkdir(parents=True, exist_ok=True)
    for skill_name in ("natlang-authoring", "natlang-integration"):
        src_skill = repo_root / "skills" / skill_name
        if not src_skill.is_dir():
            raise FileNotFoundError(f"Missing NatLang skill directory: {src_skill}")
        shutil.copytree(src_skill, docs_dir / skill_name, symlinks=False)

    check_script = dest / "check_dev.py"
    check_script.write_text(DEV_CHECK_SCRIPT_TEMPLATE, encoding="utf-8")
    check_script.chmod(0o755)
    return dest


def _extract_test_needles(test_fixtures_path: Path) -> list[str]:
    """Extract distinctive held-out item IDs and domain identifiers that must NEVER appear in workspace."""
    items = load_json(test_fixtures_path)
    needles: list[str] = []
    for item in items:
        item_id = item.get("id")
        if isinstance(item_id, str) and len(item_id) >= 6:
            needles.append(item_id)
        inp = item.get("input", {})
        if not isinstance(inp, dict):
            continue
        for key in ("invoice_id", "incident_id", "record_id", "request_id"):
            val = inp.get(key)
            if isinstance(val, str) and len(val) >= 6:
                needles.append(val)
        po = inp.get("po")
        if isinstance(po, dict) and isinstance(po.get("po_number"), str):
            needles.append(po["po_number"])
        member = inp.get("member")
        if isinstance(member, dict) and isinstance(member.get("member_id"), str):
            needles.append(member["member_id"])
    # Deduplicate preserving order
    return list(dict.fromkeys(needles))


def verify_zero_leakage(
    workspace_dir: Path,
    suite_name: str,
    *,
    suites_root: Path = SUITES_DIR,
) -> dict[str, Any]:
    """Assert that `workspace_dir` contains zero held-out test fixtures, verifiers, or test needles."""
    ws = workspace_dir.resolve()
    sdir = suite_dir(suite_name, suites_root)
    violations: list[str] = []
    files_scanned = 0
    text_blobs: list[tuple[str, str]] = []

    # Verify required public docs are mounted
    for rel_doc in ("docs/natlang-authoring/SKILL.md", "docs/natlang-integration/SKILL.md", "BRIEF.md", "dev_fixtures.json"):
        if not (ws / rel_doc).is_file():
            violations.append(f"Required authoring file missing: {rel_doc}")

    for path in sorted(ws.rglob("*")):
        rel = path.relative_to(ws).as_posix()
        if path.is_symlink():
            target = path.resolve()
            if not target.is_relative_to(ws):
                violations.append(f"External symlink detected: {rel} -> {target}")
            continue
        if not path.is_file():
            continue
        files_scanned += 1
        if path.name in FORBIDDEN_LEAKAGE_FILENAMES:
            violations.append(f"Forbidden test/verifier file present: {rel}")
        try:
            text_blobs.append((rel, path.read_text(encoding="utf-8")))
        except UnicodeDecodeError:
            continue

    test_path = sdir / "test_fixtures.json"
    needles = _extract_test_needles(test_path) if test_path.is_file() else []
    for needle in needles:
        for rel, blob in text_blobs:
            if needle in blob:
                violations.append(f"Held-out test needle {needle!r} leaked into {rel}")
                break

    # Also ensure verifier docstring / unique sentinel phrases are absent
    verify_path = sdir / "verify.py"
    if verify_path.is_file():
        v_marker = "NEVER mounted into authoring workspace"
        for rel, blob in text_blobs:
            if v_marker in blob:
                violations.append(f"Verifier source marker leaked into {rel}")
                break

    if violations:
        raise AssertionError("Zero-leakage check FAILED:\n- " + "\n- ".join(violations))

    return {
        "ok": True,
        "suite": suite_name,
        "files_scanned": files_scanned,
        "test_needles_checked": len(needles),
        "violations": [],
    }


def parse_codex_usage(stdout_text: str, stderr_text: str = "") -> dict[str, int]:
    """Extract aggregated token counts from Codex `--json` JSONL events (with stderr fallback)."""
    totals = {
        "input_tokens": 0,
        "cached_input_tokens": 0,
        "output_tokens": 0,
        "reasoning_output_tokens": 0,
        "total_tokens": 0,
    }
    found_json_usage = False

    def _accumulate(usage: Any) -> None:
        nonlocal found_json_usage
        if not isinstance(usage, dict):
            return
        for key in ("input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"):
            val = usage.get(key)
            if isinstance(val, int) and not isinstance(val, bool):
                totals[key] += val
                found_json_usage = True
        total_val = usage.get("total_tokens")
        if isinstance(total_val, int) and not isinstance(total_val, bool):
            totals["total_tokens"] += total_val
            found_json_usage = True

    for line in stdout_text.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict):
            if "usage" in event:
                _accumulate(event["usage"])
            for subkey in ("turn", "response", "item", "result", "data"):
                sub = event.get(subkey)
                if isinstance(sub, dict) and "usage" in sub:
                    _accumulate(sub["usage"])

    if not found_json_usage and stderr_text:
        for key, pat in (
            ("input_tokens", r"input[_\s]+tokens[:=\s]+([\d,]+)"),
            ("cached_input_tokens", r"cached[_\s]+input[_\s]+tokens[:=\s]+([\d,]+)"),
            ("output_tokens", r"output[_\s]+tokens[:=\s]+([\d,]+)"),
            ("total_tokens", r"tokens\s+used[:=\s]+([\d,]+)"),
        ):
            for match in re.finditer(pat, stderr_text, re.IGNORECASE):
                totals[key] += int(match.group(1).replace(",", ""))

    if totals["total_tokens"] == 0 and (totals["input_tokens"] or totals["output_tokens"]):
        totals["total_tokens"] = totals["input_tokens"] + totals["output_tokens"]

    return totals


IDIOM_PATTERNS: dict[str, tuple[str, re.Pattern[str]]] = {
    "readout_decision": ("nl", re.compile(r"^readout\s*:\s*decision\b", re.MULTILINE)),
    "readout_instant": ("nl", re.compile(r"^readout\s*:\s*instant\b", re.MULTILINE)),
    "ensures_postcondition": ("nl", re.compile(r"^ensures\s*:", re.MULTILINE)),
    "context_binding": ("both", re.compile(r"\bContext\b|\bwithContext\s*\(|\.\s*in\s*\(")),
    "escalate": ("ts", re.compile(r"\bescalate\s*\(")),
    "decide_scored": ("ts", re.compile(r"\bdecide\s*\(")),
    "iterate_on": ("both", re.compile(r"\biterateOn\s*\(")),
    "pluggable": ("ts", re.compile(r"\bpluggable\s*(?:<|\()")),
    "typed_nl_imports": ("ts", re.compile(r"import\s+[^;]+?\s+from\s+['\"][^'\"]+\.nl['\"]")),
    "inline_nl": ("ts", re.compile(r"\bnl(?:<[^>`]+>)?\s*`")),
    "untrusted_type": ("both", re.compile(r"\bUntrusted\s*<|\buntrusted\s*\(")),
    "refinement_is": ("both", re.compile(r"\bIs\s*<")),
    "std_combinators": (
        "both",
        re.compile(
            r"\b(semanticMap|semanticFilter|semanticPartition|semanticReduce|semanticMatch|"
            r"semanticRank|semanticRepair|fixedPoint|semanticMerge|proposeAndVerify|branchAndSelect)\b"
        ),
    ),
    "crisp_invariants": (
        "ts",
        re.compile(r"\b(Math\.round|Number\.isFinite|Number\.isInteger|invariant|validate|verify|policy|violations?)\b", re.IGNORECASE),
    ),
}

ANTIPATTERN_REGEXES: dict[str, re.Pattern[str]] = {
    "forbidden_while_loop": re.compile(r"\bwhile\s*\("),
    "direct_llm_http_bypass": re.compile(r"chat/completions|new\s+OpenAI\s*\(|anthropic\.messages", re.IGNORECASE),
}


def scan_natlang_idioms(program_dir: Path) -> dict[str, Any]:
    """Static regex/AST-like scan of authored `.nl` and `.ts` files for NatLang primitives & anti-patterns."""
    root = program_dir.resolve()
    nl_files: list[Path] = []
    ts_files: list[Path] = []

    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(root).parts
        if any(part in EXCLUDED_FREEZE_DIRS for part in rel_parts):
            continue
        if path.name.endswith(".d.nl.ts"):
            continue
        if path.suffix == ".nl":
            nl_files.append(path)
        elif path.suffix in {".ts", ".mts", ".tsx"}:
            ts_files.append(path)

    nl_texts = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8", errors="replace") for p in nl_files}
    ts_texts = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8", errors="replace") for p in ts_files}

    primitives: dict[str, dict[str, Any]] = {}
    for name, (scope, pattern) in IDIOM_PATTERNS.items():
        targets: dict[str, str] = {}
        if scope in ("nl", "both"):
            targets.update(nl_texts)
        if scope in ("ts", "both"):
            targets.update(ts_texts)
        count = 0
        matched_files: list[str] = []
        for rel, text in targets.items():
            hits = pattern.findall(text)
            if hits:
                count += len(hits)
                matched_files.append(rel)
        primitives[name] = {"count": count, "files": matched_files}

    # Detect companion callable folders beside `.nl` files
    callable_folders: list[str] = []
    for p in nl_files:
        companion = p.with_suffix("")
        if companion.is_dir():
            callable_folders.append(companion.relative_to(root).as_posix())
    primitives["callable_folders"] = {"count": len(callable_folders), "files": callable_folders}

    anti_patterns: dict[str, dict[str, Any]] = {}
    all_texts = {**nl_texts, **ts_texts}
    for name, pattern in ANTIPATTERN_REGEXES.items():
        count = 0
        matched_files = []
        for rel, text in all_texts.items():
            hits = pattern.findall(text)
            if hits:
                count += len(hits)
                matched_files.append(rel)
        anti_patterns[name] = {"count": count, "files": matched_files}

    primitives_used = sorted(k for k, v in primitives.items() if v["count"] > 0)
    anti_patterns_found = sorted(k for k, v in anti_patterns.items() if v["count"] > 0)

    return {
        "has_natlang_json": (root / "natlang.json").is_file(),
        "has_examples_json": (root / "examples.json").is_file(),
        "nl_file_count": len(nl_files),
        "ts_file_count": len(ts_files),
        "nl_files": list(nl_texts.keys()),
        "ts_files": list(ts_texts.keys()),
        "total_nl_lines": sum(len(t.splitlines()) for t in nl_texts.values()),
        "total_ts_lines": sum(len(t.splitlines()) for t in ts_texts.values()),
        "primitives_used": primitives_used,
        "primitives": primitives,
        "anti_patterns_found": anti_patterns_found,
        "anti_patterns": anti_patterns,
    }


def extract_check_errors(check_result: dict[str, Any]) -> dict[str, Any]:
    """Extract structured compiler, build, and runtime errors from a `check_dev.py` JSON result."""
    compiler_errors: list[dict[str, Any]] = []
    build_errors: list[str] = []
    runtime_errors: list[dict[str, Any]] = []

    chk = check_result.get("check_json")
    if isinstance(chk, dict):
        diags = chk.get("diagnostics")
        if isinstance(diags, list):
            for d in diags:
                if isinstance(d, dict):
                    compiler_errors.append({
                        "code": d.get("code", "unknown"),
                        "file": d.get("file"),
                        "line": d.get("line"),
                        "column": d.get("column"),
                        "message": d.get("message", ""),
                        "hint": d.get("hint"),
                    })
        elif not check_result.get("check_ok") and chk.get("raw_stdout"):
            compiler_errors.append({"code": "check_raw_error", "message": str(chk["raw_stdout"])[:500]})

    if check_result.get("check_ok") is False and not compiler_errors:
        msg = check_result.get("check_stderr") or check_result.get("error") or "natlang check failed"
        compiler_errors.append({"code": "check_failed", "message": str(msg)[:500]})

    if check_result.get("build_ok") is False:
        err_text = (check_result.get("build_stderr") or check_result.get("build_stdout") or "").strip()
        if err_text:
            build_errors.append(err_text[:1000])
        elif check_result.get("error"):
            build_errors.append(str(check_result["error"]))

    for dr in check_result.get("dev_results", []):
        if isinstance(dr, dict) and not dr.get("ok"):
            runtime_errors.append({
                "id": dr.get("id"),
                "error": dr.get("error"),
                "errors": dr.get("errors", []),
            })

    if check_result.get("layout_ok") is False and check_result.get("error"):
        compiler_errors.append({"code": "layout_error", "message": str(check_result["error"])})

    return {
        "compiler_errors": compiler_errors,
        "compiler_error_codes": sorted({str(e.get("code", "unknown")) for e in compiler_errors}),
        "build_errors": build_errors,
        "runtime_errors": runtime_errors,
    }


def run_codex_exec(
    workspace: Path,
    prompt: str,
    *,
    model: str,
    last_message_path: Path,
    timeout_seconds: int,
) -> dict[str, Any]:
    """Invoke `codex exec` with Ubuntu/AppArmor-compatible flags and JSON telemetry."""
    cmd = [
        "codex",
        "exec",
        "-m",
        model,
        "--dangerously-bypass-approvals-and-sandbox",
        "--ephemeral",
        "-C",
        str(workspace),
        "--skip-git-repo-check",
        "--json",
        "-o",
        str(last_message_path),
        prompt,
    ]
    t0 = time.monotonic()
    proc = subprocess.run(
        cmd,
        cwd=str(workspace),
        capture_output=True,
        text=True,
        timeout=timeout_seconds,
    )
    elapsed = time.monotonic() - t0
    usage = parse_codex_usage(proc.stdout, proc.stderr)
    return {
        "command": cmd,
        "returncode": proc.returncode,
        "wall_time_seconds": round(elapsed, 3),
        "usage": usage,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "last_message": last_message_path.read_text(encoding="utf-8") if last_message_path.exists() else "",
    }


def run_dev_check(workspace: Path, *, run_dev: bool, timeout_seconds: int = 300) -> dict[str, Any]:
    """Run the workspace's self-contained `check_dev.py`."""
    cmd = [sys.executable, str(workspace / "check_dev.py"), "--workspace", str(workspace)]
    if run_dev:
        cmd.append("--run-dev")
    proc = subprocess.run(cmd, cwd=str(workspace), capture_output=True, text=True, timeout=timeout_seconds)
    parsed: dict[str, Any]
    try:
        parsed = json.loads(proc.stdout)
    except Exception:
        parsed = {
            "ok": proc.returncode == 0,
            "layout_ok": None,
            "check_ok": None,
            "build_ok": None,
            "stdout": proc.stdout[-4000:],
            "stderr": proc.stderr[-4000:],
        }
    parsed["returncode"] = proc.returncode
    return parsed


def _freeze_program(workspace: Path, frozen_program_dir: Path) -> str:
    frozen_program_dir.mkdir(parents=True, exist_ok=True)
    for item in sorted(workspace.iterdir()):
        if item.name in EXCLUDED_FREEZE_DIRS or item.name in EXCLUDED_FREEZE_FILES:
            continue
        dst = frozen_program_dir / item.name
        if item.is_dir():
            shutil.copytree(
                item,
                dst,
                ignore=shutil.ignore_patterns(*EXCLUDED_FREEZE_DIRS),
                symlinks=False,
            )
        elif item.is_file():
            shutil.copy2(item, dst)
    return compute_program_sha256(frozen_program_dir)


def _persist_attempt_logs(logs_dir: Path, attempt_num: int, exec_res: dict[str, Any]) -> dict[str, str]:
    logs_dir.mkdir(parents=True, exist_ok=True)
    stdout_path = logs_dir / f"attempt{attempt_num}_stdout.jsonl"
    stderr_path = logs_dir / f"attempt{attempt_num}_stderr.log"
    msg_path = logs_dir / f"attempt{attempt_num}_last_message.md"
    stdout_path.write_text(exec_res.get("stdout", ""), encoding="utf-8")
    stderr_path.write_text(exec_res.get("stderr", ""), encoding="utf-8")
    msg_path.write_text(exec_res.get("last_message", ""), encoding="utf-8")
    return {
        "stdout_jsonl": str(stdout_path),
        "stderr_log": str(stderr_path),
        "last_message_md": str(msg_path),
    }


CodexRunnerFn = Callable[[Path, str, str, Path, int], dict[str, Any]]
DevCheckFn = Callable[[Path, bool], dict[str, Any]]


def author_suite(
    *,
    suite_name: str,
    pack_dir: Path,
    model: str = DEFAULT_AUTHOR_MODEL,
    run_dev: bool = False,
    timeout_seconds: int = 900,
    repo_root: Path = REPO_ROOT,
    suites_root: Path = SUITES_DIR,
    codex_runner: CodexRunnerFn | None = None,
    dev_checker: DevCheckFn | None = None,
) -> dict[str, Any]:
    """Author a single suite (1 initial attempt + at most 1 repair) and freeze under `pack_dir/<suite_name>`."""
    suite_out = pack_dir / suite_name
    logs_dir = suite_out / "logs"
    program_dir = suite_out / "program"

    def _call_codex(ws: Path, prompt: str, msg_path: Path) -> dict[str, Any]:
        if codex_runner is not None:
            return codex_runner(ws, prompt, model, msg_path, timeout_seconds)
        return run_codex_exec(
            ws,
            prompt,
            model=model,
            last_message_path=msg_path,
            timeout_seconds=timeout_seconds,
        )

    def _call_check(ws: Path) -> dict[str, Any]:
        if dev_checker is not None:
            return dev_checker(ws, run_dev)
        return run_dev_check(ws, run_dev=run_dev)

    with tempfile.TemporaryDirectory(prefix=f"frontier-author-{suite_name}-") as tmp:
        ws = Path(tmp)
        build_authoring_workspace(ws, suite_name, repo_root=repo_root, suites_root=suites_root)
        leakage_report = verify_zero_leakage(ws, suite_name, suites_root=suites_root)

        attempts_log: list[dict[str, Any]] = []
        total_usage = {
            "input_tokens": 0,
            "cached_input_tokens": 0,
            "output_tokens": 0,
            "reasoning_output_tokens": 0,
            "total_tokens": 0,
        }
        total_wall = 0.0
        all_compiler_errors: list[dict[str, Any]] = []
        all_build_errors: list[str] = []
        all_runtime_errors: list[dict[str, Any]] = []

        # Attempt 1
        prompt1 = build_author_prompt(suite_name, run_dev=run_dev)
        res1 = _call_codex(ws, prompt1, ws / ".codex_last_attempt1.txt")
        log_paths1 = _persist_attempt_logs(logs_dir, 1, res1)
        check1 = _call_check(ws)
        err1 = extract_check_errors(check1)

        total_wall += float(res1.get("wall_time_seconds", 0.0))
        for k in total_usage:
            total_usage[k] += int(res1.get("usage", {}).get(k, 0))
        all_compiler_errors.extend(err1["compiler_errors"])
        all_build_errors.extend(err1["build_errors"])
        all_runtime_errors.extend(err1["runtime_errors"])

        attempts_log.append({
            "attempt": 1,
            "kind": "initial",
            "codex_returncode": res1.get("returncode"),
            "wall_time_seconds": res1.get("wall_time_seconds"),
            "usage": res1.get("usage", {}),
            "check_passed": bool(check1.get("ok")),
            "errors": err1,
            "logs": log_paths1,
        })

        repaired = False
        final_check = check1

        # At most 1 repair attempt
        if not check1.get("ok"):
            repaired = True
            repair_prompt = (
                "STRICT WORKSPACE ISOLATION RULE: Stay strictly inside the current working directory; "
                "never inspect parent directories or external paths.\n\n"
                "Your previous NatLang package failed verification (`check_dev.py`). "
                "Fix every reported compiler, build, or dev-fixture issue and re-run `check_dev.py`.\n\n"
                f"Structured errors:\n```json\n{json.dumps(err1, indent=2)}\n```\n"
            )
            res2 = _call_codex(ws, repair_prompt, ws / ".codex_last_repair1.txt")
            log_paths2 = _persist_attempt_logs(logs_dir, 2, res2)
            check2 = _call_check(ws)
            err2 = extract_check_errors(check2)

            total_wall += float(res2.get("wall_time_seconds", 0.0))
            for k in total_usage:
                total_usage[k] += int(res2.get("usage", {}).get(k, 0))
            all_compiler_errors.extend(err2["compiler_errors"])
            all_build_errors.extend(err2["build_errors"])
            all_runtime_errors.extend(err2["runtime_errors"])

            attempts_log.append({
                "attempt": 2,
                "kind": "repair",
                "codex_returncode": res2.get("returncode"),
                "wall_time_seconds": res2.get("wall_time_seconds"),
                "usage": res2.get("usage", {}),
                "check_passed": bool(check2.get("ok")),
                "errors": err2,
                "logs": log_paths2,
            })
            final_check = check2

        program_sha = _freeze_program(ws, program_dir)
        idiom_audit = scan_natlang_idioms(program_dir)

        audit = {
            "suite": suite_name,
            "created_utc": datetime.now(timezone.utc).isoformat(),
            "author_tool": "codex exec",
            "author_model": model,
            "status": "frozen" if final_check.get("ok") else "failed_author",
            "passed_attempt_1": bool(check1.get("ok")),
            "passed_final": bool(final_check.get("ok")),
            "attempts": len(attempts_log),
            "repaired": repaired,
            "wall_time_seconds": round(total_wall, 3),
            "token_usage": total_usage,
            "program_dir": str(program_dir.resolve()),
            "program_sha256": program_sha,
            "zero_leakage_report": leakage_report,
            "idiom_audit": idiom_audit,
            "errors_encountered": {
                "compiler_errors": all_compiler_errors,
                "compiler_error_codes": sorted({str(e.get("code", "unknown")) for e in all_compiler_errors}),
                "build_errors": all_build_errors,
                "runtime_errors": all_runtime_errors,
            },
            "attempt_details": attempts_log,
            **git_info(repo_root),
        }
        write_json(suite_out / "author_audit.json", audit)
        return audit


def author_pack(
    *,
    pack_id: str,
    suites: tuple[str, ...] | list[str] = SUITE_NAMES,
    model: str = DEFAULT_AUTHOR_MODEL,
    run_dev: bool = False,
    timeout_seconds: int = 900,
    packs_root: Path = PACKS_DIR,
    repo_root: Path = REPO_ROOT,
    suites_root: Path = SUITES_DIR,
    codex_runner: CodexRunnerFn | None = None,
    dev_checker: DevCheckFn | None = None,
) -> dict[str, Any]:
    """Author and freeze all requested suites into `packs_root/<pack_id>/`."""
    pack_dir = packs_root / pack_id
    if pack_dir.exists():
        raise FileExistsError(f"Pack directory already exists: {pack_dir}")
    pack_dir.mkdir(parents=True, exist_ok=True)

    suite_audits: dict[str, dict[str, Any]] = {}
    agg_tokens = {
        "input_tokens": 0,
        "cached_input_tokens": 0,
        "output_tokens": 0,
        "reasoning_output_tokens": 0,
        "total_tokens": 0,
    }
    agg_wall = 0.0
    error_code_counts: dict[str, int] = {}
    primitive_suite_counts: dict[str, int] = {}

    for sname in suites:
        audit = author_suite(
            suite_name=sname,
            pack_dir=pack_dir,
            model=model,
            run_dev=run_dev,
            timeout_seconds=timeout_seconds,
            repo_root=repo_root,
            suites_root=suites_root,
            codex_runner=codex_runner,
            dev_checker=dev_checker,
        )
        suite_audits[sname] = audit
        agg_wall += float(audit["wall_time_seconds"])
        for k in agg_tokens:
            agg_tokens[k] += int(audit["token_usage"].get(k, 0))
        for err in audit["errors_encountered"]["compiler_errors"]:
            code = str(err.get("code", "unknown"))
            error_code_counts[code] = error_code_counts.get(code, 0) + 1
        for prim in audit["idiom_audit"]["primitives_used"]:
            primitive_suite_counts[prim] = primitive_suite_counts.get(prim, 0) + 1

    total_suites = len(suite_audits)
    pass_attempt1 = sum(1 for a in suite_audits.values() if a["passed_attempt_1"])
    pass_final = sum(1 for a in suite_audits.values() if a["passed_final"])

    manifest = {
        "schema": "frontier-authored-eval.pack/v1",
        "pack_id": pack_id,
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "author_tool": "codex exec",
        "author_model": model,
        "run_dev_checked": run_dev,
        "summary": {
            "suites_total": total_suites,
            "suites_passed_attempt_1": pass_attempt1,
            "suites_passed_final": pass_final,
            "attempt_1_pass_rate": round(pass_attempt1 / total_suites, 4) if total_suites else 0.0,
            "final_pass_rate": round(pass_final / total_suites, 4) if total_suites else 0.0,
            "total_wall_time_seconds": round(agg_wall, 3),
            "token_usage": agg_tokens,
            "compiler_error_code_counts": dict(sorted(error_code_counts.items())),
            "idiom_adoption_by_suite_count": dict(sorted(primitive_suite_counts.items())),
        },
        "suites": {
            sname: {
                "status": a["status"],
                "attempts": a["attempts"],
                "passed_attempt_1": a["passed_attempt_1"],
                "passed_final": a["passed_final"],
                "program_dir": a["program_dir"],
                "program_sha256": a["program_sha256"],
                "primitives_used": a["idiom_audit"]["primitives_used"],
                "anti_patterns_found": a["idiom_audit"]["anti_patterns_found"],
                "compiler_error_codes": a["errors_encountered"]["compiler_error_codes"],
                "audit_path": str((pack_dir / sname / "author_audit.json").resolve()),
            }
            for sname, a in suite_audits.items()
        },
        **git_info(repo_root),
    }
    write_json(pack_dir / "pack_manifest.json", manifest)
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Stage 1: Author and freeze NatLang recurring-task suites with Codex in zero-leakage workspaces."
    )
    parser.add_argument(
        "--pack-id",
        default=datetime.now(timezone.utc).strftime("pack-%Y%m%dT%H%M%SZ"),
        help="Unique pack identifier under benchmarks/frontier-authored-eval/packs/<pack-id>/",
    )
    parser.add_argument(
        "--suites",
        nargs="+",
        choices=list(SUITE_NAMES),
        default=list(SUITE_NAMES),
        help="Subset of suites to author (default: all 4).",
    )
    parser.add_argument("--model", default=DEFAULT_AUTHOR_MODEL, help="Codex model ID (default: gpt-6.3-astra)")
    parser.add_argument("--run-dev", action="store_true", help="Also execute dev_fixtures.json during authoring check")
    parser.add_argument("--timeout-seconds", type=int, default=900)
    parser.add_argument(
        "--dry-run-workspace",
        type=Path,
        default=None,
        help="Build and zero-leakage-verify isolated workspaces under this directory without invoking Codex.",
    )
    args = parser.parse_args()

    if args.dry_run_workspace is not None:
        reports: dict[str, Any] = {}
        for sname in args.suites:
            ws = build_authoring_workspace(args.dry_run_workspace / sname, sname)
            reports[sname] = {
                "workspace": str(ws),
                "zero_leakage": verify_zero_leakage(ws, sname),
            }
        print(json.dumps(reports, indent=2))
        return 0

    manifest = author_pack(
        pack_id=args.pack_id,
        suites=args.suites,
        model=args.model,
        run_dev=args.run_dev,
        timeout_seconds=args.timeout_seconds,
    )
    print(json.dumps(manifest["summary"], indent=2))
    return 0 if manifest["summary"]["suites_passed_final"] == manifest["summary"]["suites_total"] else 1


if __name__ == "__main__":
    sys.exit(main())
