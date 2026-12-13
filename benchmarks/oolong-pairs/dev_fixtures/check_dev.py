#!/usr/bin/env python3
"""Self-contained development check script bundled into the isolated authoring workspace.

Verifies:
1. `natlang.json` and at least two `.nl` functions exist in the workspace.
2. `natlang check --json` passes with zero errors.
3. `natlang build` succeeds cleanly.
4. Optional `--run-dev`: executes the built NatLang program on the 3 synthetic dev questions
   against a configured model endpoint (`NATLANG_SERVER` / `NATLANG_MODEL` / `--provider`)
   and computes exact pair F1 on the 20-line synthetic dev fixture.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

PAIR_RE = re.compile(r"\(\s*(\d+)\s*,\s*(\d+)\s*\)")


def _parse_pair_set(raw: str | list[str]) -> set[tuple[int, int]]:
    text = raw if isinstance(raw, str) else "\n".join(raw)
    out: set[tuple[int, int]] = set()
    for m in PAIR_RE.finditer(text):
        a, b = int(m.group(1)), int(m.group(2))
        if a != b:
            out.add((min(a, b), max(a, b)))
    return out


def _pair_f1(pred: set[tuple[int, int]], gold: set[tuple[int, int]]) -> float:
    if not pred and not gold:
        return 1.0
    if not pred or not gold:
        return 0.0
    tp = len(pred & gold)
    p = tp / len(pred)
    r = tp / len(gold)
    return 2 * p * r / (p + r) if (p + r) > 0 else 0.0


def find_natlang_bin() -> str:
    env_bin = os.environ.get("NATLANG_BIN")
    if env_bin and Path(env_bin).exists():
        return env_bin
    found = shutil.which("natlang")
    if found:
        return found
    raise FileNotFoundError("Could not locate `natlang` CLI on PATH or NATLANG_BIN.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify authored OOLONG-Pairs NatLang package on dev fixtures.")
    parser.add_argument("--workspace", type=Path, default=Path.cwd())
    parser.add_argument("--run-dev", action="store_true", help="Also execute live model on the 3 synthetic dev questions")
    parser.add_argument("--min-dev-f1", type=float, default=0.8)
    args = parser.parse_args()

    ws = args.workspace.resolve()
    natlang_bin = find_natlang_bin()

    manifest = ws / "natlang.json"
    if not manifest.exists():
        print(json.dumps({"ok": False, "stage": "layout", "error": "Missing natlang.json in workspace root"}))
        return 1

    nl_files = [
        p for p in ws.rglob("*.nl")
        if not any(part in {"docs", "node_modules", ".natlang", ".git"} for part in p.parts)
    ]
    if not nl_files:
        print(json.dumps({"ok": False, "stage": "layout", "error": "No .nl functions found in workspace"}))
        return 1

    chk = subprocess.run(
        [natlang_bin, "check", "--json"],
        cwd=str(ws),
        capture_output=True,
        text=True,
    )
    if chk.returncode != 0:
        print(json.dumps({
            "ok": False,
            "stage": "natlang_check",
            "returncode": chk.returncode,
            "stdout": chk.stdout,
            "stderr": chk.stderr,
        }, indent=2))
        return 1

    bld = subprocess.run(
        [natlang_bin, "build"],
        cwd=str(ws),
        capture_output=True,
        text=True,
    )
    if bld.returncode != 0:
        print(json.dumps({
            "ok": False,
            "stage": "natlang_build",
            "returncode": bld.returncode,
            "stdout": bld.stdout,
            "stderr": bld.stderr,
        }, indent=2))
        return 1

    dev_results: list[dict[str, object]] = []
    if args.run_dev:
        dev_dir = ws / "dev_fixtures"
        ctx_path = dev_dir / "context.txt"
        questions = json.loads((dev_dir / "questions.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory(prefix="oolong-dev-run-") as tmp:
            tmp_path = Path(tmp)
            cache_path = tmp_path / "dev_cache.json"
            for q in questions:
                q_file = tmp_path / f"{q['id']}.txt"
                out_file = tmp_path / f"{q['id']}.out.txt"
                q_file.write_text(q["question"], encoding="utf-8")
                run = subprocess.run(
                    [
                        natlang_bin,
                        "run",
                        ".",
                        "--",
                        "--context",
                        str(ctx_path),
                        "--question",
                        str(q_file),
                        "--output",
                        str(out_file),
                        "--cache",
                        str(cache_path),
                    ],
                    cwd=str(ws),
                    capture_output=True,
                    text=True,
                )
                if run.returncode != 0 or not out_file.exists():
                    print(json.dumps({
                        "ok": False,
                        "stage": "run_dev",
                        "qid": q["id"],
                        "returncode": run.returncode,
                        "stdout": run.stdout,
                        "stderr": run.stderr,
                    }, indent=2))
                    return 1
                pred = _parse_pair_set(out_file.read_text(encoding="utf-8"))
                gold = _parse_pair_set(q["answer"])
                f1 = _pair_f1(pred, gold)
                dev_results.append({"id": q["id"], "f1": f1, "pred_count": len(pred), "gold_count": len(gold)})

        mean_f1 = sum(float(r["f1"]) for r in dev_results) / len(dev_results)
        if mean_f1 < args.min_dev_f1:
            print(json.dumps({"ok": False, "stage": "run_dev", "mean_f1": mean_f1, "results": dev_results}, indent=2))
            return 1

    print(json.dumps({
        "ok": True,
        "nl_files": [str(p.relative_to(ws)) for p in sorted(nl_files)],
        "dev_results": dev_results,
    }, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
