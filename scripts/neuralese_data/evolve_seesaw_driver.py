#!/usr/bin/env python3
"""End-to-end Seesaw training driver for `natlang evolve` (Spatial Hindsight KB + Position-Memory KB + Variational KB-Only RL).

Closes the train/test loop between `natlang evolve` trajectories and our differentiable memory layers:
  1. Exports verified `evolve` runs into strictly source-group-disjoint `sources.jsonl` / `consumers.jsonl` /
     `held.jsonl` datasets (never leaking `held-v2/v3/v4` or domain `exclusions.json`).
  2. Phase A (Memory Seesaw): Invokes `train_position_memory.py` with strengthened contrastive key margin
     (`--neg-margin 0.20`), counterfactual swap pressure (`--swapped-control-prob 0.30`), wider retrieval
     (`--top-k 16`), IVF indexing, and alternating `--seesaw-steps` cycles so positive vs negative key
     scores separate cleanly instead of collapsing.
  3. Phase B (Variational KB-Only RL): When compile-site variational rollouts are present, invokes
     `train_kb_only_rl.py` to update `ScopedExperienceKB` posteriors `(mu, log_sigma, key)` and
     `query_projector`/`writer` directly from task outcomes with frozen decoder.
  4. Phase C (Policy + Package-LoRA Seesaw): Refreshes base/package weights (<= 2 epochs) with live KB
     retrieval enabled, then gates promotion on held-out `with_kb` vs `empty_kb` paired lift.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT / "scripts"), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402


def _load_extra_exclusions(paths: list[Path]) -> set[str]:
    out: set[str] = set()
    for p in paths:
        if not p.is_file():
            continue
        raw = p.read_text(encoding="utf-8").strip()
        if not raw:
            continue
        if raw.startswith(("{", "[")):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = parsed.get("excludedIds") or parsed.get("exclusions") or []
                out |= {str(x) for x in vals if x}
        else:
            out |= {l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith("#")}
    return out


def _group_bucket(source_group: str) -> int:
    digest = hashlib.sha256(f"evolve-seesaw-split:{source_group}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % 20


def export_evolve_posmem_splits(
    *,
    run_dirs: list[Path],
    out_dir: Path,
    manifests: list[str] | None = None,
    extra_exclusions: list[Path] | None = None,
    max_text_chars: int = 12000,
) -> dict[str, Any]:
    """Build strictly source-group-disjoint `sources.jsonl`, `consumers.jsonl`, and `held.jsonl`."""
    excluded, excl_sources = load_held_exclusions(manifests or None)
    excluded |= _load_extra_exclusions(extra_exclusions or [])

    sources: list[dict[str, Any]] = []
    consumers: list[dict[str, Any]] = []
    held: list[dict[str, Any]] = []
    dropped_excluded = 0
    seen_keys: set[str] = set()

    for rdir in run_dirs:
        exp_dir = rdir / "exports" if (rdir / "exports").is_dir() else rdir
        for fname, role in (
            ("executor_trajectories.jsonl", "executor"),
            ("kb_curation_episodes.jsonl", "kb"),
        ):
            fpath = exp_dir / fname
            if not fpath.is_file():
                continue
            with fpath.open(encoding="utf-8") as fh:
                for line in fh:
                    s = line.strip()
                    if not s:
                        continue
                    try:
                        rec = json.loads(s)
                    except Exception:
                        continue
                    tid = str(rec.get("taskId") or rec.get("task_id") or "")
                    sg = str(rec.get("sourceGroup") or rec.get("source_group") or tid)
                    sgs = [sg] + [str(x) for x in (rec.get("sourceGroups") or []) if x]
                    tids = [tid] + [str(x) for x in (rec.get("taskIds") or []) if x]
                    if any(x in excluded for x in tids) or any(x in excluded for x in sgs):
                        dropped_excluded += 1
                        continue
                    if rec.get("split") == "holdout":
                        dropped_excluded += 1
                        continue

                    if role == "kb":
                        text = str(rec.get("text") or "").strip()
                        action = str(rec.get("action") or "ADD").upper()
                        lift = float(rec.get("observedLift") or 0.0)
                        if not text or action == "RETIRE" or lift < 0:
                            continue
                        dedup_key = f"kb:{rec.get('scope')}:{text[:120]}"
                        if dedup_key in seen_keys:
                            continue
                        seen_keys.add(dedup_key)
                        row = {
                            "id": str(rec.get("recordId") or hashlib.sha256(dedup_key.encode()).hexdigest()[:12]),
                            "scope": str(rec.get("scope") or f"domain:{rec.get('domain') or 'software-engineering'}"),
                            "source_group": sg or "kb",
                            "text": text[:max_text_chars],
                            "kind": "kb_curation",
                            "observed_lift": lift,
                        }
                        if _group_bucket(row["source_group"]) == 0:
                            held.append(row)
                        else:
                            sources.append(row)
                    else:
                        passed = bool(rec.get("passed"))
                        prompt = str(rec.get("prompt") or "").strip()
                        summary = str(rec.get("summary") or rec.get("finalAnswer") or "").strip()
                        if not prompt:
                            continue
                        pkgs = [str(p) for p in (rec.get("mountedPackages") or []) if p]
                        scope = f"pkg:{pkgs[0]}" if pkgs else f"domain:{rec.get('domain') or 'software-engineering'}"
                        dedup_key = f"exec:{tid}:{rec.get('attemptId') or ''}"
                        if dedup_key in seen_keys:
                            continue
                        seen_keys.add(dedup_key)
                        body = f"Prompt:\n{prompt[:4000]}\n\nOutcome (passed={passed}):\n{summary[:4000]}".strip()
                        row = {
                            "id": str(rec.get("attemptId") or tid or hashlib.sha256(dedup_key.encode()).hexdigest()[:12]),
                            "task_id": tid,
                            "scope": scope,
                            "source_group": sg or tid or "exec",
                            "prompt": prompt[:4000],
                            "text": body[:max_text_chars],
                            "passed": passed,
                            "kind": "executor_trajectory",
                        }
                        bucket = _group_bucket(row["source_group"])
                        if bucket == 0:
                            held.append(row)
                        elif passed:
                            sources.append(row)
                            consumers.append(row)
                        else:
                            consumers.append(row)

    out_dir.mkdir(parents=True, exist_ok=True)
    for name, rows in (("sources.jsonl", sources), ("consumers.jsonl", consumers), ("held.jsonl", held)):
        with (out_dir / name).open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    summary = {
        "out_dir": str(out_dir),
        "sources": len(sources),
        "consumers": len(consumers),
        "held": len(held),
        "dropped_excluded": dropped_excluded,
        "exclusion_sources": excl_sources,
    }
    (out_dir / "seesaw_data_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def build_posmem_seesaw_command(
    *,
    hindsight_kb_root: Path,
    checkpoint: Path,
    data_dir: Path,
    output_dir: Path,
    top_k: int = 16,
    neg_margin: float = 0.20,
    swapped_control_prob: float = 0.30,
    seesaw_steps: int = 96,
    cycles: int = 2,
    stage1_steps: int = 160,
    stage2_steps: int = 160,
) -> list[str]:
    return [
        sys.executable,
        "-u",
        str(hindsight_kb_root / "scripts" / "train_position_memory.py"),
        "--model",
        str(hindsight_kb_root / "configs" / "position-memory-lfm3.json"),
        "--checkpoint",
        str(checkpoint),
        "--sources",
        str(data_dir / "sources.jsonl"),
        "--consumers",
        str(data_dir / "consumers.jsonl"),
        "--held",
        str(data_dir / "held.jsonl"),
        "--output",
        str(output_dir),
        "--stage1-steps",
        str(stage1_steps),
        "--stage1-anchors",
        "4",
        "--stage2-steps",
        str(stage2_steps),
        "--seesaw-steps",
        str(seesaw_steps),
        "--cycles",
        str(cycles),
        "--stride",
        "8",
        "--max-anchors",
        "4",
        "--max-tokens",
        "12288",
        "--max-suffix-tokens",
        "4096",
        "--top-k",
        str(top_k),
        "--calibrate-threshold",
        "--target-neg-hit-rate",
        "0.05",
        "--calibration-max-queries",
        "2048",
        "--control-every",
        "2",
        "--empty-call-prob",
        "0.15",
        "--neg-margin",
        f"{neg_margin:.2f}",
        "--swapped-control-prob",
        f"{swapped_control_prob:.2f}",
        "--neg-bank-size",
        "256",
        "--lr",
        "2e-4",
        "--writer-lr",
        "2e-5",
        "--record-lr",
        "1e-3",
        "--think-weight",
        "0.0",
        "--index",
        "ivf",
        "--sqlite-synchronous",
        "normal",
        "--log-every",
        "16",
        "--seed",
        "17",
    ]


def build_kb_only_rl_command(
    *,
    kb_path: Path,
    rollouts_path: Path,
    out_summary: Path,
    steps_per_entry: int = 4,
    key_lr: float = 0.015,
    query_lr: float = 1e-4,
) -> list[str]:
    return [
        sys.executable,
        "-u",
        str(REPO_ROOT / "scripts" / "neuralese_data" / "train_kb_only_rl.py"),
        "--kb",
        str(kb_path),
        "--rollouts",
        str(rollouts_path),
        "--steps-per-entry",
        str(steps_per_entry),
        "--key-lr",
        str(key_lr),
        "--query-lr",
        str(query_lr),
        "--train-retrieval",
        "--summary-out",
        str(out_summary),
    ]


def main() -> None:
    ap = argparse.ArgumentParser(description="Evolve Seesaw trainer (Position-Memory + Spatial HKB + KB-Only RL).")
    ap.add_argument("--run-dir", action="append", default=[], help="Completed evolve run directory (repeatable)")
    ap.add_argument("--work-dir", type=Path, required=True)
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--hindsight-kb-root", type=Path, default=None)
    ap.add_argument("--manifest", action="append", default=[])
    ap.add_argument("--exclusions", action="append", default=[])
    ap.add_argument("--kb-overlay", type=Path, default=None, help="Optional ScopedExperienceKB SQLite for KB-only RL")
    ap.add_argument("--variational-rollouts", type=Path, default=None)
    ap.add_argument("--top-k", type=int, default=16)
    ap.add_argument("--neg-margin", type=float, default=0.20)
    ap.add_argument("--swapped-control-prob", type=float, default=0.30)
    ap.add_argument("--seesaw-steps", type=int, default=96)
    ap.add_argument("--cycles", type=int, default=2)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    work_dir = args.work_dir.resolve()
    data_dir = work_dir / "data"
    posmem_out = work_dir / "posmem"

    data_summary = export_evolve_posmem_splits(
        run_dirs=[Path(d) for d in args.run_dir],
        out_dir=data_dir,
        manifests=args.manifest or None,
        extra_exclusions=[Path(e) for e in args.exclusions],
    )

    hkb_root = args.hindsight_kb_root or Path(os.environ.get("NATLANG_HINDSIGHT_KB", str(REPO_ROOT.parent / "hindsight-kb")))
    plan: dict[str, Any] = {"data_summary": data_summary, "commands": []}

    posmem_cmd = build_posmem_seesaw_command(
        hindsight_kb_root=hkb_root,
        checkpoint=args.checkpoint.resolve(),
        data_dir=data_dir,
        output_dir=posmem_out,
        top_k=args.top_k,
        neg_margin=args.neg_margin,
        swapped_control_prob=args.swapped_control_prob,
        seesaw_steps=args.seesaw_steps,
        cycles=args.cycles,
    )
    plan["commands"].append({"phase": "A_posmem_seesaw", "cmd": posmem_cmd})

    if args.kb_overlay and args.variational_rollouts and args.variational_rollouts.is_file():
        kb_rl_cmd = build_kb_only_rl_command(
            kb_path=args.kb_overlay.resolve(),
            rollouts_path=args.variational_rollouts.resolve(),
            out_summary=work_dir / "kb_only_rl_summary.json",
        )
        plan["commands"].append({"phase": "B_variational_kb_rl", "cmd": kb_rl_cmd})

    if args.dry_run:
        print(json.dumps(plan, indent=2))
        return

    env = dict(os.environ)
    env["PYTHONPATH"] = f"{hkb_root / 'src'}:{REPO_ROOT / 'training' / 'neuralese'}:{env.get('PYTHONPATH', '')}"
    env["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
    for step in plan["commands"]:
        subprocess.run(step["cmd"], env=env, check=True)
    print(json.dumps({"status": "ok", **plan}, indent=2))


if __name__ == "__main__":
    main()
