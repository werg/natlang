#!/usr/bin/env python3
"""Isolated zero-leakage Codex (`gpt-6.3-astra`) frozen-program author for OOLONG-Pairs.

Follows `plans/BENCHMARK_SPEC.md` (§Common protocol / Authoring rules & §1 OOLONG-Pairs):
- Builds an isolated temp workspace containing ONLY:
  - `TASK.md` (public task specification)
  - `docs/natlang-authoring/` and `docs/natlang-integration/`
  - `dev_fixtures/` (20-line synthetic context + 3 synthetic dev questions + check script)
- Explicitly verifies zero leakage against real 32K test data before invoking Codex.
- Runs 1 authoring attempt + at most 1 repair against `natlang check` + `natlang build`
  (and optional live dev check). Never quietly retries past 1 repair; failed authors are
  recorded honestly with full token/time cost.
- Freezes the authored NatLang program under `benchmarks/oolong-pairs/authored/<run-id>/`
  with deterministic source SHA-256 and `author_receipt.json`.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

_NEURALESE_ROOT = Path(__file__).resolve().parents[2] / "training" / "neuralese"
if str(_NEURALESE_ROOT) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_ROOT))
from natlang_neuralese.common.paths import resolve as resolve_root

DEFAULT_AUTHOR_MODEL = "gpt-6.3-astra"
DEFAULT_TEST_DATA_DIR = resolve_root("data_hdd", "benchmarks", "oolong-pairs")

EXCLUDED_FREEZE_DIRS = {
    "docs",
    "dev_fixtures",
    "node_modules",
    ".natlang",
    ".git",
    "__pycache__",
}

FORBIDDEN_LEAKAGE_FILENAMES = {
    "scorer.py",
    "run_frozen.py",
    "run_direct.py",
    "author_with_codex.py",
    "oolong-pairs-32768.json",
    "context_window_text.txt",
    "context_window_text_with_labels.txt",
    "pairs_summary.parquet",
    "manifest.json",
}

AUTHOR_PROMPT = """\
You are authoring a general, reusable NatLang program for the OOLONG-Pairs task described in `TASK.md`.

Read `TASK.md`, `docs/natlang-authoring/SKILL.md`, and `docs/natlang-integration/SKILL.md` first.
Then implement the NatLang package directly in this workspace root (`natlang.json`, `types.ts`,
typed `.nl` functions such as `parseQuestion.nl` and `classifyInstance.nl` with `readout: decision`,
and crisp TypeScript modules for parsing, indexing, predicate evaluation, caching, and CLI entry).

Strict rules:
1. Follow NatLang-native design: semantic judgment in typed `.nl` functions (using `Untrusted<string>`
   for instance text and `@natlang/node/std` combinators like `semanticMap`), exact parsing, indexing,
   and pair enumeration in TypeScript with zero model calls per pair.
2. Never hardcode question numbers or specific question strings; parse any query in this family into
   a typed, validated predicate.
3. Run `python3 dev_fixtures/check_dev.py` before finishing and ensure `natlang check --json` and
   `natlang build` pass with zero errors.
"""


def _git_info(repo_root: Path) -> dict[str, Any]:
    try:
        commit = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=str(repo_root), text=True
        ).strip()
        dirty = bool(
            subprocess.check_output(
                ["git", "status", "--porcelain"], cwd=str(repo_root), text=True
            ).strip()
        )
        return {"git_commit": commit, "git_dirty": dirty}
    except Exception as exc:
        return {"git_commit": "unknown", "git_dirty": None, "git_error": str(exc)}


def compute_program_sha256(program_dir: Path) -> str:
    """Compute a deterministic SHA-256 digest over all source files in `program_dir`."""
    h = hashlib.sha256()
    root = program_dir.resolve()
    files: list[Path] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(root).parts
        if any(part in EXCLUDED_FREEZE_DIRS for part in rel_parts):
            continue
        files.append(path)
    for path in files:
        rel = path.relative_to(root).as_posix()
        h.update(rel.encode("utf-8"))
        h.update(b"\0")
        h.update(path.read_bytes())
        h.update(b"\0")
    return h.hexdigest()


def build_authoring_workspace(dest_dir: Path, repo_root: Path) -> Path:
    """Populate an isolated authoring directory with ONLY public docs and synthetic dev fixtures."""
    dest = dest_dir.resolve()
    dest.mkdir(parents=True, exist_ok=True)

    bench_dir = repo_root / "benchmarks" / "oolong-pairs"
    shutil.copy2(bench_dir / "TASK.md", dest / "TASK.md")

    docs_dir = dest / "docs"
    docs_dir.mkdir(parents=True, exist_ok=True)
    for skill_name in ("natlang-authoring", "natlang-integration"):
        src_skill = repo_root / "skills" / skill_name
        if not src_skill.is_dir():
            raise FileNotFoundError(f"Missing NatLang skill directory: {src_skill}")
        shutil.copytree(src_skill, docs_dir / skill_name, symlinks=False)

    src_dev = bench_dir / "dev_fixtures"
    if not src_dev.is_dir():
        raise FileNotFoundError(f"Missing dev_fixtures directory: {src_dev}")
    shutil.copytree(src_dev, dest / "dev_fixtures", symlinks=False)

    return dest


def verify_zero_leakage(
    workspace_dir: Path,
    test_data_dir: Path | None = None,
) -> dict[str, Any]:
    """Assert that `workspace_dir` contains zero test questions, test context, answers, or scorer files."""
    ws = workspace_dir.resolve()
    violations: list[str] = []
    files_scanned = 0

    all_text_blobs: list[tuple[str, str]] = []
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
            violations.append(f"Forbidden benchmark/test filename present: {rel}")
        try:
            text = path.read_text(encoding="utf-8")
            all_text_blobs.append((rel, text))
        except UnicodeDecodeError:
            continue

    checked_real_needles = 0
    if test_data_dir is not None and test_data_dir.exists():
        ctx_file = test_data_dir / "context_32768" / "context_window_text.txt"
        if ctx_file.exists():
            record_lines = [
                ln.strip()
                for ln in ctx_file.read_text(encoding="utf-8").splitlines()
                if ln.startswith("Date:")
            ]
            # Check sampled real context lines and distinctive real instance strings.
            step = max(1, len(record_lines) // 40)
            for line in record_lines[::step][:40]:
                checked_real_needles += 1
                for rel, blob in all_text_blobs:
                    if line in blob:
                        violations.append(f"Real 32K context line leaked into {rel}: {line[:80]}")
                        break

        gold_file = test_data_dir / "hf_oolong_pairs" / "data" / "oolong-pairs-32768.json"
        if gold_file.exists():
            gold_items = json.loads(gold_file.read_text(encoding="utf-8"))
            for item in gold_items:
                # Check distinctive multi-word question cores and gold answer pairs.
                sample_pairs = item.get("answer", [])[:3]
                for pair_str in sample_pairs:
                    checked_real_needles += 1
                    for rel, blob in all_text_blobs:
                        if pair_str in blob:
                            violations.append(f"Real 32K gold pair {pair_str} leaked into {rel}")
                            break
                # Check specific 2023 date cutoffs or unique real question tails.
                q_text = item.get("question", "")
                m = re.search(r"((?:after|before) [A-Z][a-z]+ \d{1,2}, 2023)", q_text)
                if m:
                    needle = m.group(1)
                    checked_real_needles += 1
                    for rel, blob in all_text_blobs:
                        if needle in blob:
                            violations.append(f"Real test date clause {needle!r} leaked into {rel}")
                            break

    if violations:
        raise AssertionError("Zero-leakage check FAILED:\n- " + "\n- ".join(violations))

    return {
        "ok": True,
        "files_scanned": files_scanned,
        "real_needles_checked": checked_real_needles,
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


def _run_codex_exec(
    workspace: Path,
    prompt: str,
    *,
    model: str,
    last_message_path: Path,
    timeout_seconds: int,
) -> dict[str, Any]:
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
        "returncode": proc.returncode,
        "wall_time_seconds": round(elapsed, 3),
        "usage": usage,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "last_message": last_message_path.read_text(encoding="utf-8") if last_message_path.exists() else "",
    }


def _run_dev_check(workspace: Path, *, run_dev: bool) -> dict[str, Any]:
    cmd = [sys.executable, str(workspace / "dev_fixtures" / "check_dev.py"), "--workspace", str(workspace)]
    if run_dev:
        cmd.append("--run-dev")
    proc = subprocess.run(cmd, cwd=str(workspace), capture_output=True, text=True)
    parsed: dict[str, Any]
    try:
        parsed = json.loads(proc.stdout)
    except Exception:
        parsed = {"ok": proc.returncode == 0, "stdout": proc.stdout, "stderr": proc.stderr}
    parsed["returncode"] = proc.returncode
    return parsed


def _freeze_program(workspace: Path, frozen_program_dir: Path) -> str:
    frozen_program_dir.mkdir(parents=True, exist_ok=True)
    for item in sorted(workspace.iterdir()):
        if item.name in EXCLUDED_FREEZE_DIRS or item.name == "TASK.md":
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


def author_frozen_program(
    *,
    repo_root: Path,
    run_id: str,
    model: str = DEFAULT_AUTHOR_MODEL,
    test_data_dir: Path = DEFAULT_TEST_DATA_DIR,
    run_dev: bool = False,
    timeout_seconds: int = 900,
    keep_workspace: bool = False,
) -> dict[str, Any]:
    """Execute 1 authoring attempt + at most 1 repair and freeze the resulting program."""
    out_dir = repo_root / "benchmarks" / "oolong-pairs" / "authored" / run_id
    if out_dir.exists():
        raise FileExistsError(f"Authoring run directory already exists: {out_dir}")

    tmp_ctx = tempfile.TemporaryDirectory(prefix=f"oolong-author-{run_id}-")
    ws = Path(tmp_ctx.name)
    try:
        build_authoring_workspace(ws, repo_root)
        leakage_report = verify_zero_leakage(ws, test_data_dir)

        attempts_log: list[dict[str, Any]] = []
        total_usage = {
            "input_tokens": 0,
            "cached_input_tokens": 0,
            "output_tokens": 0,
            "reasoning_output_tokens": 0,
            "total_tokens": 0,
        }
        total_wall = 0.0

        # Attempt 1
        res1 = _run_codex_exec(
            ws,
            AUTHOR_PROMPT,
            model=model,
            last_message_path=ws / ".codex_last_attempt1.txt",
            timeout_seconds=timeout_seconds,
        )
        check1 = _run_dev_check(ws, run_dev=run_dev)
        total_wall += res1["wall_time_seconds"]
        for k in total_usage:
            total_usage[k] += res1["usage"].get(k, 0)
        attempts_log.append({
            "attempt": 1,
            "kind": "initial",
            "codex_returncode": res1["returncode"],
            "wall_time_seconds": res1["wall_time_seconds"],
            "usage": res1["usage"],
            "check_passed": bool(check1.get("ok")),
            "check_result": check1,
        })

        repaired = False
        final_check = check1

        # At most 1 repair per BENCHMARK_SPEC.md §Authoring rules
        if not check1.get("ok"):
            repaired = True
            repair_prompt = (
                "Your previous NatLang package failed verification (`dev_fixtures/check_dev.py`). "
                "Fix every reported issue and verify `python3 dev_fixtures/check_dev.py` passes.\n\n"
                f"Check failure output:\n```json\n{json.dumps(check1, indent=2)}\n```\n"
            )
            res2 = _run_codex_exec(
                ws,
                repair_prompt,
                model=model,
                last_message_path=ws / ".codex_last_repair1.txt",
                timeout_seconds=timeout_seconds,
            )
            check2 = _run_dev_check(ws, run_dev=run_dev)
            total_wall += res2["wall_time_seconds"]
            for k in total_usage:
                total_usage[k] += res2["usage"].get(k, 0)
            attempts_log.append({
                "attempt": 2,
                "kind": "repair",
                "codex_returncode": res2["returncode"],
                "wall_time_seconds": res2["wall_time_seconds"],
                "usage": res2["usage"],
                "check_passed": bool(check2.get("ok")),
                "check_result": check2,
            })
            final_check = check2

        # Save attempt traces & messages into out_dir/logs before cleaning scratch files.
        out_dir.mkdir(parents=True, exist_ok=True)
        logs_dir = out_dir / "logs"
        logs_dir.mkdir(parents=True, exist_ok=True)
        (logs_dir / "attempt1.last_message.txt").write_text(res1["last_message"], encoding="utf-8")
        (logs_dir / "attempt1.stderr.txt").write_text(res1["stderr"], encoding="utf-8")
        (logs_dir / "attempt1.events.jsonl").write_text(res1["stdout"], encoding="utf-8")
        if repaired:
            (logs_dir / "attempt2.last_message.txt").write_text(res2["last_message"], encoding="utf-8")
            (logs_dir / "attempt2.stderr.txt").write_text(res2["stderr"], encoding="utf-8")
            (logs_dir / "attempt2.events.jsonl").write_text(res2["stdout"], encoding="utf-8")

        # Clean transient codex scratch files before freezing.
        for scratch in (".codex_last_attempt1.txt", ".codex_last_repair1.txt"):
            p = ws / scratch
            if p.exists():
                p.unlink()

        program_dir = out_dir / "program"
        program_sha = _freeze_program(ws, program_dir)

        receipt = {
            "run_id": run_id,
            "created_utc": datetime.now(timezone.utc).isoformat(),
            "benchmark": "oolong-pairs",
            "author_tool": "codex exec",
            "author_model": model,
            "status": "frozen" if final_check.get("ok") else "failed_author",
            "attempts": len(attempts_log),
            "repaired": repaired,
            "wall_time_seconds": round(total_wall, 3),
            "token_usage": total_usage,
            "program_dir": str(program_dir),
            "program_sha256": program_sha,
            "zero_leakage_report": leakage_report,
            "final_check": final_check,
            "attempt_details": attempts_log,
            **_git_info(repo_root),
        }
        (out_dir / "author_receipt.json").write_text(
            json.dumps(receipt, indent=2) + "\n", encoding="utf-8"
        )
        return receipt
    finally:
        if not keep_workspace:
            tmp_ctx.cleanup()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Author a frozen OOLONG-Pairs NatLang program with Codex in a zero-leakage workspace."
    )
    parser.add_argument(
        "--run-id",
        default=datetime.now(timezone.utc).strftime("codex-%Y%m%dT%H%M%SZ"),
        help="Unique run identifier under benchmarks/oolong-pairs/authored/<run-id>/",
    )
    parser.add_argument("--model", default=DEFAULT_AUTHOR_MODEL, help="Codex model ID (default: gpt-6.3-astra)")
    parser.add_argument("--test-data-dir", type=Path, default=DEFAULT_TEST_DATA_DIR)
    parser.add_argument("--run-dev", action="store_true", help="Also run live dev fixtures during authoring check")
    parser.add_argument("--timeout-seconds", type=int, default=900)
    parser.add_argument(
        "--dry-run-workspace",
        type=Path,
        default=None,
        help="Only build and leakage-check an isolated workspace at this path, without invoking Codex.",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[2]
    if args.dry_run_workspace is not None:
        ws = build_authoring_workspace(args.dry_run_workspace, repo_root)
        report = verify_zero_leakage(ws, args.test_data_dir)
        print(json.dumps({"workspace": str(ws), "zero_leakage": report}, indent=2))
        return 0

    receipt = author_frozen_program(
        repo_root=repo_root,
        run_id=args.run_id,
        model=args.model,
        test_data_dir=args.test_data_dir,
        run_dev=args.run_dev,
        timeout_seconds=args.timeout_seconds,
    )
    print(json.dumps({
        "run_id": receipt["run_id"],
        "status": receipt["status"],
        "attempts": receipt["attempts"],
        "wall_time_seconds": receipt["wall_time_seconds"],
        "token_usage": receipt["token_usage"],
        "program_sha256": receipt["program_sha256"],
        "receipt_path": str(repo_root / "benchmarks/oolong-pairs/authored" / receipt["run_id"] / "author_receipt.json"),
    }, indent=2))
    return 0 if receipt["status"] == "frozen" else 1


if __name__ == "__main__":
    sys.exit(main())
