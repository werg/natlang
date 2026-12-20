#!/usr/bin/env python3
"""Materialize context-folding & entity-matching tasks for `natlang evolve` and online RL.

Produces git-sandboxed `DomainTaskSpec` entries in `domains/knowledge-operations` designed to
teach and evaluate RLM-style context folding (`env.sliceOutput`, `env.searchOutput`, parallel
`askBatch`, and read-only `spawnInspector`) on real non-coding data:
  1. Entity Matching (`amazon-google` & `abt-buy` from the configured entity-matching dataset root):
     Each task packages 16 candidate product pairs (`pairs.json`) from `train.csv` (`split: "train"`)
     or `test.csv` (`split: "holdout"` — strictly separate!). Verified by exact F1 >= 0.80.
  2. Long-Document Pair Reasoning (`benchmarks/oolong-pairs/dev_fixtures`):
     Each task provides `context.txt` + a semantic pair-extraction query. Verified by exact pair F1 >= 0.85.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
OOLONG_DEV_ROOT = REPO_ROOT / "benchmarks" / "oolong-pairs" / "dev_fixtures"


def _default_entity_root() -> Path | None:
    env_dir = os.environ.get("NATLANG_ENTITY_MATCHING_ROOT")
    if env_dir:
        return Path(env_dir)
    try:
        sys.path.insert(0, str(REPO_ROOT / "training" / "neuralese"))
        from natlang_neuralese.common import paths as nl_paths  # type: ignore

        for key in ("external", "benchmarks", "data"):
            try:
                cand = nl_paths.root(key) / "benchmarks" / "entity-matching"
                if cand.is_dir():
                    return cand
            except Exception:
                continue
    except Exception:
        pass
    return None


def _git_init(ws: Path) -> None:
    if (ws / ".git").exists():
        return
    subprocess.run(["git", "init", "-q"], cwd=ws, check=True)
    subprocess.run(["git", "config", "user.name", "natlang-evolve"], cwd=ws, check=True)
    subprocess.run(["git", "config", "user.email", "evolve@natlang.local"], cwd=ws, check=True)
    subprocess.run(["git", "add", "."], cwd=ws, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "init context-folding task"], cwd=ws, check=True)


def _load_csv_by_id(path: Path) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    with path.open(encoding="utf-8", errors="replace", newline="") as f:
        for row in csv.DictReader(f):
            rid = str(row.get("id") or "").strip()
            if rid:
                out[rid] = {k: str(v or "") for k, v in row.items()}
    return out


def _find_dataset_dir(entity_root: Path | None, name: str) -> Path | None:
    if entity_root is None:
        return None
    cand = entity_root / name
    if (cand / "tableA.csv").is_file():
        return cand
    if (cand / "exp_data" / "tableA.csv").is_file():
        return cand / "exp_data"
    return None


def materialize_context_folding_tasks(
    *,
    staging_dir: Path,
    out_train: Path,
    out_holdout: Path,
    entity_root: Path | None = None,
    pairs_per_task: int = 16,
    max_train_tasks_per_dataset: int = 12,
    max_holdout_tasks_per_dataset: int = 5,
) -> dict[str, Any]:
    staging_dir = staging_dir.resolve()
    oracle_dir = staging_dir / "_oracle"
    ws_root = staging_dir / "workspaces"
    oracle_dir.mkdir(parents=True, exist_ok=True)
    ws_root.mkdir(parents=True, exist_ok=True)

    em_verifier = oracle_dir / "verify_entity_matching.py"
    em_verifier.write_text(
        """#!/usr/bin/env python3
import json, sys
from pathlib import Path

oracle = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
pred_path = Path(sys.argv[2])
min_f1 = float(sys.argv[3]) if len(sys.argv) > 3 else 0.80

if not pred_path.is_file():
    print(f"FAIL: missing {pred_path}", file=sys.stderr)
    sys.exit(1)

raw = json.loads(pred_path.read_text(encoding="utf-8"))
pred_map = {}
if isinstance(raw, dict) and isinstance(raw.get("predictions"), list):
    raw = raw["predictions"]
if isinstance(raw, list):
    for row in raw:
        if isinstance(row, dict) and "pair_id" in row:
            pred_map[str(row["pair_id"])] = bool(row.get("match"))
elif isinstance(raw, dict):
    for k, v in raw.items():
        pred_map[str(k)] = bool(v)

tp = fp = fn = tn = 0
missing = 0
for pid, gold in oracle["labels"].items():
    if pid not in pred_map:
        missing += 1
        pred = False
    else:
        pred = bool(pred_map[pid])
    if gold and pred: tp += 1
    elif (not gold) and pred: fp += 1
    elif gold and (not pred): fn += 1
    else: tn += 1

prec = tp / (tp + fp) if (tp + fp) else (1.0 if fn == 0 else 0.0)
rec = tp / (tp + fn) if (tp + fn) else (1.0 if fp == 0 else 0.0)
f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
passed = (missing == 0) and (f1 >= min_f1)
print(json.dumps({"passed": passed, "f1": round(f1, 4), "precision": round(prec, 4), "recall": round(rec, 4), "tp": tp, "fp": fp, "fn": fn, "tn": tn, "missing": missing}))
sys.exit(0 if passed else 1)
""",
        encoding="utf-8",
    )

    oolong_verifier = oracle_dir / "verify_oolong_pairs.py"
    oolong_verifier.write_text(
        """#!/usr/bin/env python3
import json, re, sys
from pathlib import Path

oracle = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
ans_path = Path(sys.argv[2])
if not ans_path.is_file():
    print(f"FAIL: missing {ans_path}", file=sys.stderr)
    sys.exit(1)

def parse_pairs(text: str):
    out = set()
    for a, b in re.findall(r"\\(?\\s*(\\d+)\\s*,\\s*(\\d+)\\s*\\)?", text):
        x, y = int(a), int(b)
        if x != y:
            out.add((min(x, y), max(x, y)))
    return out

gold = parse_pairs(str(oracle["answer"]))
pred = parse_pairs(ans_path.read_text(encoding="utf-8"))
tp = len(gold & pred)
prec = tp / len(pred) if pred else (1.0 if not gold else 0.0)
rec = tp / len(gold) if gold else (1.0 if not pred else 0.0)
f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
passed = f1 >= 0.85
print(json.dumps({"passed": passed, "f1": round(f1, 4), "precision": round(prec, 4), "recall": round(rec, 4), "gold_count": len(gold), "pred_count": len(pred)}))
sys.exit(0 if passed else 1)
""",
        encoding="utf-8",
    )

    train_tasks: list[dict[str, Any]] = []
    holdout_tasks: list[dict[str, Any]] = []

    resolved_entity_root = entity_root or _default_entity_root()
    for ds_name in ("amazon-google", "abt-buy"):
        ds_dir = _find_dataset_dir(resolved_entity_root, ds_name)
        if not ds_dir:
            continue
        table_a = _load_csv_by_id(ds_dir / "tableA.csv")
        table_b = _load_csv_by_id(ds_dir / "tableB.csv")
        for csv_name, split_tag, max_n in (
            ("train.csv", "train", max_train_tasks_per_dataset),
            ("test.csv", "holdout", max_holdout_tasks_per_dataset),
        ):
            csv_path = ds_dir / csv_name
            if not csv_path.is_file():
                continue
            pos_rows: list[tuple[str, str, bool]] = []
            neg_rows: list[tuple[str, str, bool]] = []
            with csv_path.open(encoding="utf-8", errors="replace", newline="") as f:
                for row in csv.DictReader(f):
                    la = str(row.get("ltable_id") or "").strip()
                    rb = str(row.get("rtable_id") or "").strip()
                    lbl = str(row.get("label") or "0").strip() == "1"
                    if la in table_a and rb in table_b:
                        (pos_rows if lbl else neg_rows).append((la, rb, lbl))
            # Build balanced chunks of 4 positives + 12 negatives = 16 pairs per task.
            pos_per = max(2, pairs_per_task // 4)
            neg_per = pairs_per_task - pos_per
            n_chunks = min(max_n, len(pos_rows) // pos_per, len(neg_rows) // neg_per)
            for ci in range(n_chunks):
                chunk = pos_rows[ci * pos_per : (ci + 1) * pos_per] + neg_rows[ci * neg_per : (ci + 1) * neg_per]
                tid = f"cf_em_{ds_name.replace('-', '_')}_{split_tag}_{ci:03d}"
                ws = ws_root / tid
                ws.mkdir(parents=True, exist_ok=True)
                pairs_payload = []
                labels_map: dict[str, bool] = {}
                for pi, (la, rb, lbl) in enumerate(chunk):
                    pid = f"p{pi:02d}"
                    pairs_payload.append({"pair_id": pid, "left": table_a[la], "right": table_b[rb]})
                    labels_map[pid] = lbl
                (ws / "pairs.json").write_text(json.dumps(pairs_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
                (ws / "README.md").write_text(
                    f"# Entity Matching Batch ({ds_name})\n\n"
                    f"`pairs.json` contains {len(pairs_payload)} candidate product pairs (`pair_id`, `left`, `right`).\n"
                    "Decide for every pair whether `left` and `right` refer to the exact same real-world product.\n"
                    "Recommended RLM pattern inside `eval`: load `pairs.json` with `await read('pairs.json')`, "
                    "pre-filter obvious mismatches deterministically in JS, and fan out `await askBatch(...)` in parallel "
                    "over the candidate pairs so your root context stays small.\n"
                    "Write `predictions.json` as `[{\"pair_id\": \"p00\", \"match\": true}, ...]` covering every pair.\n",
                    encoding="utf-8",
                )
                _git_init(ws)
                oracle_file = oracle_dir / f"{tid}.json"
                oracle_file.write_text(json.dumps({"labels": labels_map}, indent=2) + "\n", encoding="utf-8")
                spec = {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": f"context_folding:entity_matching:{ds_name}",
                    "sourceGroup": f"entity-matching:{ds_name}:{split_tag}:{ci:03d}",
                    "split": split_tag,
                    "difficulty": "hard" if split_tag == "holdout" else "medium",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(em_verifier), str(oracle_file), "predictions.json", "0.80"]),
                    "prompt": (
                        f"Entity matching context-folding task ({ds_name}, {len(pairs_payload)} pairs):\n"
                        "Read `pairs.json` inside `eval` (`JSON.parse(await read('pairs.json'))`), normalize brand/model/SKU/price "
                        "fields in code, and use parallel `await askBatch(...)` sub-calls for ambiguous product pairs rather than "
                        "eyeballing all 16 pairs in raw text. Write `predictions.json` as a JSON array of "
                        "`{\"pair_id\": \"...\", \"match\": true|false}` for every pair."
                    ),
                    "tags": ["catalog", "entity-matching", "dedup", "normalization", "context-folding"],
                    "packages": ["data-catalog-curation"],
                }
                (holdout_tasks if split_tag == "holdout" else train_tasks).append(spec)

    # Also add OOLONG-Pairs dev_fixtures context-folding tasks (train split).
    if (OOLONG_DEV_ROOT / "context.txt").is_file() and (OOLONG_DEV_ROOT / "questions.json").is_file():
        ctx_text = (OOLONG_DEV_ROOT / "context.txt").read_text(encoding="utf-8")
        qs = json.loads((OOLONG_DEV_ROOT / "questions.json").read_text(encoding="utf-8"))
        for q in qs:
            qid = str(q.get("id") or "q")
            tid = f"cf_oolong_{qid.replace('-', '_')}"
            ws = ws_root / tid
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "context.txt").write_text(ctx_text, encoding="utf-8")
            (ws / "question.txt").write_text(str(q["question"]) + "\n", encoding="utf-8")
            _git_init(ws)
            oracle_file = oracle_dir / f"{tid}.json"
            oracle_file.write_text(json.dumps({"answer": q["answer"]}, indent=2) + "\n", encoding="utf-8")
            train_tasks.append(
                {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": "context_folding:oolong_pairs",
                    "sourceGroup": f"oolong-pairs:dev:{qid}",
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(oolong_verifier), str(oracle_file), "answer.txt"]),
                    "prompt": (
                        f"Long-document pair reasoning task (OOLONG-Pairs {qid}):\n"
                        "Read `question.txt` and programmatically inspect `context.txt` inside `eval` (parse lines per user ID, "
                        "fan out semantic labeling across chunks with `await askBatch(...)` or `await spawnInspector(...)`, "
                        "then compute all matching sorted `(id1, id2)` pairs deterministically in JS). "
                        "Write the final pair list to `answer.txt`."
                    ),
                    "tags": ["context-folding", "data-cleaning", "normalization"],
                    "packages": ["data-catalog-curation"],
                }
            )

    out_train.parent.mkdir(parents=True, exist_ok=True)
    out_train.write_text(json.dumps(train_tasks, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    out_holdout.write_text(json.dumps(holdout_tasks, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"train": len(train_tasks), "holdout": len(holdout_tasks), "out_train": str(out_train), "out_holdout": str(out_holdout)}


def main() -> None:
    ap = argparse.ArgumentParser(description="Materialize entity-matching & OOLONG context-folding tasks.")
    ap.add_argument("--staging-dir", required=True)
    ap.add_argument("--out-train", required=True)
    ap.add_argument("--out-holdout", required=True)
    ap.add_argument("--entity-root", default="", help="Optional path to entity-matching datasets root")
    args = ap.parse_args()
    res = materialize_context_folding_tasks(
        staging_dir=Path(args.staging_dir),
        out_train=Path(args.out_train),
        out_holdout=Path(args.out_holdout),
        entity_root=Path(args.entity_root) if args.entity_root else None,
    )
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
