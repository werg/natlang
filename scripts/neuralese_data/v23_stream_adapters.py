#!/usr/bin/env python3
"""Wave 8 (v23) high-signal 2025/2026 streaming RL adapters across all 4 core domains + game-arenas.

Adds strictly decontaminated, deterministically verified, compact-footprint adapters for
`scripts/neuralese_data/stream_rl_environments_to_evolve.py`:

  Software Engineering:
    1. `stream_seta_harbor`          — `camel-ai/seta-env-harbor` (2026 Harbor Linux/CLI tasks, Docker gold+cold verified)
    2. `stream_kodcode_v1`           — `KodCode/KodCode-V1` (hard/medium Python pytest suites, sim<0.60, Docker gold+cold verified)
    3. `stream_prime_verifiable_code`— `PrimeIntellect/verifiable-coding-problems` (Python + JS + C++17 stdin/stdout, Docker verified)

  Data Analytics:
    4. `stream_gretel_sql_exec`      — `gretelai/synthetic_text_to_sql` (100+ domains, live SQLite DB built & gold SQL verified)
    5. `stream_finqa_train`          — `bevaya/FinQA` (SEC filing table + narrative quantitative analytics, deterministic numeric verifier)
    6. `stream_tatqa_train`          — `next-tat/TAT-QA` (hybrid financial table + text arithmetic/count/span analytics)

  Legal & Scientific Evidence:
    7. `stream_cuad_audit`           — `theatticusproject/cuad` (multi-clause commercial SEC contract audit with verbatim citations)
    8. `stream_lexglue_ecthr`        — `coastalcph/lex_glue` (`ecthr_a`, multi-paragraph ECHR legal case article adjudication)
    9. `stream_lexglue_unfair_tos`   — `coastalcph/lex_glue` (`unfair_tos`, 8-clause Terms-of-Service unfairness audit)
   10. `stream_lexglue_casehold`     — `coastalcph/lex_glue` (`case_hold`, 4-brief US judicial holding verification packet)
   11. `stream_healthver_train`      — `jpd459/healthver_resplit` (4-claim multi-doc biomedical evidence verification packet)
   12. `stream_pubmedqa_train`       — `qiaojin/PubMedQA` (4-claim structured PubMed clinical abstract adjudication packet)

  Knowledge Operations:
   13. `stream_musique_multihop`     — `bdsaglam/musique` (2/3/4-hop 20-doc synthesis with answer + supporting-doc citation verifier)
   14. `stream_hotpotqa_multihop`    — `hotpotqa/hotpot_qa` (hard/medium 10-doc bridge/comparison QA + supporting-doc citation verifier)

  Bonus Game Arenas:
   15. `stream_game_arenas_mutated`  — Procedural mutated worlds via `applications/selfplay-arenas/core/world-generator.mjs`
                                       across all 20 engine families (strictly excluding `holdout.json` & `generalization_holdout.json`).
"""
from __future__ import annotations

import ast
import csv
import hashlib
import io
import json
import math
import os
import random
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts"), str(REPO_ROOT / "scripts" / "neuralese_data")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import ingest_broad_domains as broad  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _safe_rel_path(raw_rel: str) -> Path | None:
    rel = Path(str(raw_rel).lstrip("/"))
    if not rel.parts or any(part in ("..", ".", "") for part in rel.parts):
        return None
    return rel


def _det_is_train(key: str, train_ratio: float = 0.80) -> bool:
    """Deterministic hash partition (80% train / 20% reserved) for single-split upstream corpora."""
    h = int(hashlib.sha256(key.encode("utf-8")).hexdigest()[:8], 16) / float(0xFFFFFFFF)
    return h < train_ratio


def _strip_canary_lines(text: str) -> str:
    lines = []
    for ln in str(text or "").splitlines():
        low = ln.lower()
        if "canary string" in low or "terminal-bench-canary" in low or "benchmark data should never appear" in low:
            continue
        lines.append(ln)
    return "\n".join(lines).strip()


# --------------------------------------------------------------------------- External Deterministic Verifiers


VERIFY_STDIN_CODE_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for multi-language (Python / Node JS / C++17) stdin/stdout coding tasks."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
solution_path = Path(sys.argv[2]).resolve()
lang = str(sys.argv[3]).strip().lower()
timeout_s = float(sys.argv[4]) if len(sys.argv) > 4 else 4.0

if not solution_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {solution_path.name}"}))
    sys.exit(1)

src = solution_path.read_text(encoding="utf-8", errors="replace").strip()
if not src:
    print(json.dumps({"passed": False, "error": f"empty {solution_path.name}"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
cases = list(oracle.get("test_cases") or [])
if not cases:
    print(json.dumps({"passed": False, "error": "no test_cases in oracle"}))
    sys.exit(1)


def norm_out(text: str) -> list[str]:
    return [ln.rstrip() for ln in str(text or "").replace("\r\n", "\n").strip().splitlines()]


with tempfile.TemporaryDirectory(prefix="stdin_code_") as td:
    td_p = Path(td)
    if lang == "python":
        cmd = ["python3", str(solution_path)]
    elif lang in ("javascript", "js", "node"):
        cmd = ["node", str(solution_path)]
    elif lang in ("cpp", "c++"):
        bin_path = td_p / "sol_bin"
        comp = subprocess.run(
            ["g++", "-O2", "-std=c++17", str(solution_path), "-o", str(bin_path)],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if comp.returncode != 0:
            print(json.dumps({"passed": False, "stage": "compile", "error": (comp.stderr or comp.stdout)[-400:]}))
            sys.exit(1)
        cmd = [str(bin_path)]
    else:
        print(json.dumps({"passed": False, "error": f"unsupported lang {lang}"}))
        sys.exit(1)

    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    passed_cnt = 0
    for idx, tc in enumerate(cases):
        inp = str(tc.get("input") or "")
        exp = str(tc.get("output") or "")
        try:
            proc = subprocess.run(
                cmd,
                input=inp,
                capture_output=True,
                text=True,
                timeout=timeout_s,
                cwd=str(td_p),
                env=env,
                check=False,
            )
        except subprocess.TimeoutExpired:
            print(json.dumps({"passed": False, "stage": "runtime", "failed_case": idx, "error": "timeout"}))
            sys.exit(1)
        if proc.returncode != 0:
            print(json.dumps({
                "passed": False,
                "stage": "runtime",
                "failed_case": idx,
                "exit_code": proc.returncode,
                "error": (proc.stderr or proc.stdout)[-300:],
            }))
            sys.exit(1)
        got_lines = norm_out(proc.stdout)
        exp_lines = norm_out(exp)
        if got_lines != exp_lines:
            # Also accept token-by-token float equality when lengths match
            got_toks = proc.stdout.split()
            exp_toks = exp.split()
            tok_ok = len(got_toks) == len(exp_toks) and len(exp_toks) > 0
            if tok_ok:
                for gt, et in zip(got_toks, exp_toks):
                    if gt == et:
                        continue
                    try:
                        if abs(float(gt) - float(et)) <= max(1e-5, 1e-5 * abs(float(et))):
                            continue
                    except Exception:
                        pass
                    tok_ok = False
                    break
            if not tok_ok:
                print(json.dumps({
                    "passed": False,
                    "stage": "mismatch",
                    "failed_case": idx,
                    "passed_cases": passed_cnt,
                    "total_cases": len(cases),
                    "expected_preview": "\n".join(exp_lines[:3])[:160],
                    "actual_preview": "\n".join(got_lines[:3])[:160],
                }))
                sys.exit(1)
        passed_cnt += 1

    print(json.dumps({"passed": True, "passed_cases": passed_cnt, "total_cases": len(cases), "lang": lang}))
    sys.exit(0)
'''


VERIFY_FINQA_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic numerical verifier for FinQA financial analytics tasks."""
import json
import math
import re
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
ans_path = Path(sys.argv[2]).resolve()

if not ans_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {ans_path.name}"}))
    sys.exit(1)

raw = ans_path.read_text(encoding="utf-8", errors="replace").strip()
if not raw or raw.upper() == "TODO":
    print(json.dumps({"passed": False, "error": "empty or placeholder answer.txt"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
expected = float(oracle["exe_ans"])
expect_pct = bool(oracle.get("is_percentage", False))

lines = [ln.strip() for ln in raw.splitlines() if ln.strip() and not ln.strip().startswith("```")]
if not lines:
    print(json.dumps({"passed": False, "error": "no non-empty answer line"}))
    sys.exit(1)

s = lines[-1]
s = re.sub(r"^(?:final\s+answer|answer)\s*[:=]\s*", "", s, flags=re.I).strip()
is_pct_str = s.endswith("%")
s = s.rstrip("%").strip()
if s.startswith("(") and s.endswith(")"):
    s = "-" + s[1:-1].strip()
s = re.sub(r"^[$€£¥]", "", s).replace(",", "").strip()

m = re.fullmatch(r"[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?", s)
if not m:
    print(json.dumps({"passed": False, "error": f"non-numeric answer: {lines[-1][:80]}"}))
    sys.exit(1)

val = float(s)
if not math.isfinite(val):
    print(json.dumps({"passed": False, "error": "non-finite float"}))
    sys.exit(1)

cands = [val]
if is_pct_str:
    cands.append(val / 100.0)
if expect_pct:
    cands.append(val / 100.0)
    cands.append(val * 100.0)

ok = any(math.isclose(c, expected, rel_tol=2e-3, abs_tol=5e-4) for c in cands)
print(json.dumps({"passed": ok, "actual": val, "expected": expected}))
sys.exit(0 if ok else 1)
'''


VERIFY_TATQA_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for TAT-QA hybrid table + text analytics tasks."""
import json
import math
import re
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    pred = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(pred, dict) or "answer" not in pred:
    print(json.dumps({"passed": False, "error": "expected JSON object with 'answer' key"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
atype = str(oracle["answer_type"])
gold_ans = oracle["answer"]
gold_scale = str(oracle.get("scale") or "").strip().lower()
pred_ans = pred.get("answer")
pred_scale = str(pred.get("scale") or "").strip().lower()

SCALE_MULT = {"": 1.0, "percent": 0.01, "thousand": 1e3, "million": 1e6, "billion": 1e9}


def to_num(x):
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        return float(x)
    s = str(x or "").strip()
    if not s or s.upper() == "TODO":
        return None
    s = s.replace(",", "").replace("$", "").replace("€", "").replace("£", "").strip()
    if s.startswith("(") and s.endswith(")"):
        s = "-" + s[1:-1].strip()
    s = s.rstrip("%").strip()
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except Exception:
        return None


def norm_str(x) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9.%$-]+", " ", str(x or "").lower())).strip()


if atype in ("arithmetic", "count"):
    g_raw = gold_ans[0] if isinstance(gold_ans, list) and gold_ans else gold_ans
    p_raw = pred_ans[0] if isinstance(pred_ans, list) and pred_ans else pred_ans
    gn = to_num(g_raw)
    pn = to_num(p_raw)
    if gn is None or pn is None:
        print(json.dumps({"passed": False, "error": "non-numeric prediction", "actual": pred_ans}))
        sys.exit(1)
    # Exact scale match OR value-equivalent across scales (e.g. 12.5 million == 12500000 "")
    direct_ok = math.isclose(pn, gn, rel_tol=2e-3, abs_tol=1e-3) and (
        not gold_scale or pred_scale == gold_scale or (gold_scale == "percent" and pred_scale in ("percent", "%", ""))
    )
    scaled_ok = False
    if pred_scale in SCALE_MULT and gold_scale in SCALE_MULT:
        scaled_ok = math.isclose(pn * SCALE_MULT[pred_scale], gn * SCALE_MULT[gold_scale], rel_tol=2e-3, abs_tol=1e-3)
    pct_ok = gold_scale == "percent" and math.isclose(pn * 100.0, gn, rel_tol=2e-3, abs_tol=1e-3)
    ok = direct_ok or scaled_ok or pct_ok
    print(json.dumps({"passed": ok, "actual": pn, "actual_scale": pred_scale, "expected": gn, "expected_scale": gold_scale}))
    sys.exit(0 if ok else 1)

# span / multi-span
g_list = gold_ans if isinstance(gold_ans, list) else [gold_ans]
p_list = pred_ans if isinstance(pred_ans, list) else [pred_ans]
g_set = {norm_str(x) for x in g_list if norm_str(x)}
p_set = {norm_str(x) for x in p_list if norm_str(x)}
if not p_set or "todo" in p_set:
    print(json.dumps({"passed": False, "error": "empty or placeholder answer"}))
    sys.exit(1)
ok = g_set == p_set
print(json.dumps({"passed": ok, "matched": len(g_set & p_set), "expected_count": len(g_set), "actual_count": len(p_set)}))
sys.exit(0 if ok else 1)
'''


VERIFY_CUAD_AUDIT_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for CUAD multi-clause commercial contract audits."""
import json
import re
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()
contract_path = Path(sys.argv[3]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

verdicts = raw.get("verdicts") if isinstance(raw, dict) and isinstance(raw.get("verdicts"), dict) else raw
if not isinstance(verdicts, dict):
    print(json.dumps({"passed": False, "error": "expected object with 'verdicts' mapping clause_id -> result"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
gold_clauses = oracle["clauses"]


def norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def toks(s: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", str(s or "").lower()))


contract_norm = norm_ws(contract_path.read_text(encoding="utf-8", errors="replace"))

missing = 0
bool_correct = 0
cite_total = 0
cite_ok = 0

for cid, ginfo in gold_clauses.items():
    if cid not in verdicts or not isinstance(verdicts[cid], dict):
        missing += 1
        continue
    pinfo = verdicts[cid]
    if "present" not in pinfo or not isinstance(pinfo["present"], bool):
        missing += 1
        continue
    g_pres = bool(ginfo["present"])
    p_pres = bool(pinfo["present"])
    if g_pres == p_pres:
        bool_correct += 1
    if g_pres:
        cite_total += 1
        excerpts = pinfo.get("evidence_excerpts")
        if isinstance(excerpts, str):
            excerpts = [excerpts]
        if p_pres and isinstance(excerpts, list) and excerpts:
            gold_spans = [str(x) for x in ginfo.get("answers") or [] if str(x).strip()]
            matched_any = False
            for ex in excerpts[:6]:
                ex_n = norm_ws(ex)
                if len(ex_n) < 4:
                    continue
                # Must be grounded verbatim in the contract!
                if ex_n not in contract_norm:
                    continue
                ex_toks = toks(ex_n)
                for gs in gold_spans:
                    gs_n = norm_ws(gs)
                    if ex_n in gs_n or gs_n in ex_n:
                        matched_any = True
                        break
                    gs_toks = toks(gs_n)
                    if ex_toks and gs_toks:
                        inter = len(ex_toks & gs_toks)
                        f1 = 2 * inter / (len(ex_toks) + len(gs_toks))
                        if f1 >= 0.35:
                            matched_any = True
                            break
                if matched_any:
                    break
            if matched_any:
                cite_ok += 1
    else:
        excerpts = pinfo.get("evidence_excerpts") or []
        if p_pres or (isinstance(excerpts, list) and len(excerpts) > 0):
            # Penalize hallucinated citations on absent clauses
            if g_pres == p_pres:
                bool_correct -= 1

total = len(gold_clauses)
bool_acc = bool_correct / max(1, total)
cite_acc = cite_ok / max(1, cite_total) if cite_total else 1.0
passed = (missing == 0) and (bool_acc >= 0.83) and (cite_acc >= 0.66)
print(json.dumps({
    "passed": passed,
    "missing": missing,
    "bool_correct": bool_correct,
    "total_clauses": total,
    "cite_ok": cite_ok,
    "cite_total": cite_total,
}))
sys.exit(0 if passed else 1)
'''


VERIFY_MULTILABEL_JSON_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic multi-label verifier (e.g. LexGLUE ECtHR violated ECHR articles)."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()
field_name = sys.argv[3] if len(sys.argv) > 3 else "violated_articles"
min_f1 = float(sys.argv[4]) if len(sys.argv) > 4 else 0.85

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(raw, dict) or not isinstance(raw.get(field_name), list):
    print(json.dumps({"passed": False, "error": f"expected JSON object with list '{field_name}'"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
gold = {str(x).strip().upper() for x in oracle["expected"] if str(x).strip()}
pred = {str(x).strip().upper() for x in raw[field_name] if str(x).strip()}
valid_vocab = {str(x).strip().upper() for x in oracle.get("valid_labels") or []}
if valid_vocab and not pred.issubset(valid_vocab):
    print(json.dumps({"passed": False, "error": f"unknown labels: {sorted(pred - valid_vocab)}"}))
    sys.exit(1)

if not pred:
    print(json.dumps({"passed": False, "error": f"empty '{field_name}'"}))
    sys.exit(1)

tp = len(gold & pred)
prec = tp / len(pred) if pred else 0.0
rec = tp / len(gold) if gold else 0.0
f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
passed = (gold == pred) if len(gold) <= 2 else (f1 >= min_f1)
print(json.dumps({"passed": passed, "f1": round(f1, 4), "tp": tp, "gold_n": len(gold), "pred_n": len(pred)}))
sys.exit(0 if passed else 1)
'''


VERIFY_UNFAIR_TOS_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for LexGLUE Unfair-ToS 8-clause legal audits."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

verdicts = raw.get("verdicts") if isinstance(raw, dict) and isinstance(raw.get("verdicts"), dict) else raw
if not isinstance(verdicts, dict):
    print(json.dumps({"passed": False, "error": "expected object with 'verdicts' dict"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
gold_map = oracle["clauses"]
valid_cats = {str(c).strip().lower() for c in oracle["categories"]}

missing = 0
bin_ok = 0
tp = fp = fn = 0
for cid, g_cats_raw in gold_map.items():
    if cid not in verdicts:
        missing += 1
        continue
    val = verdicts[cid]
    if isinstance(val, dict):
        p_cats_raw = val.get("categories")
    elif isinstance(val, list):
        p_cats_raw = val
    else:
        missing += 1
        continue
    if not isinstance(p_cats_raw, list):
        missing += 1
        continue
    g_set = {str(x).strip().lower() for x in g_cats_raw if str(x).strip()}
    p_set = {str(x).strip().lower() for x in p_cats_raw if str(x).strip()}
    if not p_set.issubset(valid_cats):
        print(json.dumps({"passed": False, "error": f"invalid category in {cid}: {sorted(p_set - valid_cats)}"}))
        sys.exit(1)
    if bool(g_set) == bool(p_set):
        bin_ok += 1
    tp += len(g_set & p_set)
    fp += len(p_set - g_set)
    fn += len(g_set - p_set)

prec = tp / (tp + fp) if (tp + fp) else 0.0
rec = tp / (tp + fn) if (tp + fn) else 0.0
f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
bin_acc = bin_ok / max(1, len(gold_map))
passed = (missing == 0) and (bin_acc >= 0.875) and (f1 >= 0.80)
print(json.dumps({"passed": passed, "missing": missing, "bin_acc": round(bin_acc, 4), "micro_f1": round(f1, 4)}))
sys.exit(0 if passed else 1)
'''


VERIFY_CASEHOLD_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for LexGLUE CaseHOLD 4-brief legal holding packets."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

preds = raw.get("holdings") if isinstance(raw, dict) and isinstance(raw.get("holdings"), dict) else raw
if not isinstance(preds, dict):
    print(json.dumps({"passed": False, "error": "expected object with 'holdings' mapping case_id -> int(0..4)"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
gold = oracle["holdings"]
correct = 0
missing = 0
for cid, g_idx in gold.items():
    if cid not in preds:
        missing += 1
        continue
    val = preds[cid]
    if isinstance(val, bool) or not isinstance(val, int) or val < 0 or val > 4:
        missing += 1
        continue
    if val == int(g_idx):
        correct += 1

passed = (missing == 0) and (correct == len(gold))
print(json.dumps({"passed": passed, "correct": correct, "total": len(gold), "missing": missing}))
sys.exit(0 if passed else 1)
'''


VERIFY_CLAIM_PACKET_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for multi-claim biomedical evidence packets (HealthVer & PubMedQA)."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

items = raw.get("verdicts") if isinstance(raw, dict) else raw
pred_map = {}
if isinstance(items, list):
    for row in items:
        if isinstance(row, dict) and "claim_id" in row:
            pred_map[str(row["claim_id"])] = row
elif isinstance(items, dict):
    for k, v in items.items():
        if isinstance(v, dict):
            pred_map[str(k)] = v

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
gold_claims = oracle["claims"]
require_doc = bool(oracle.get("require_doc_id", True))
neutral_labels = {str(x).upper() for x in oracle.get("neutral_labels") or []}

missing = 0
label_ok = 0
doc_ok = 0
doc_total = 0

for cid, ginfo in gold_claims.items():
    if cid not in pred_map:
        missing += 1
        continue
    pinfo = pred_map[cid]
    p_lbl = str(pinfo.get("label") or "").strip().upper()
    g_lbl = str(ginfo["label"]).strip().upper()
    if p_lbl == g_lbl:
        label_ok += 1
    if require_doc and g_lbl not in neutral_labels:
        doc_total += 1
        p_doc = str(pinfo.get("evidence_doc_id") or "").strip()
        if p_doc == str(ginfo["doc_id"]).strip():
            doc_ok += 1

total = len(gold_claims)
passed = (missing == 0) and (label_ok == total) and (doc_ok == doc_total)
print(json.dumps({
    "passed": passed,
    "label_ok": label_ok,
    "total_claims": total,
    "doc_ok": doc_ok,
    "doc_total": doc_total,
    "missing": missing,
}))
sys.exit(0 if passed else 1)
'''


VERIFY_MULTIHOP_CITATIONS_SCRIPT = r'''#!/usr/bin/env python3
"""External deterministic verifier for multi-hop multi-document QA + supporting-doc citations (MuSiQue & HotpotQA)."""
import json
import re
import string
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(raw, dict) or not str(raw.get("answer") or "").strip():
    print(json.dumps({"passed": False, "error": "expected JSON object with non-empty 'answer' and 'supporting_docs'"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))


def norm_ans(s: str) -> str:
    s = str(s or "").lower()
    s = "".join(ch for ch in s if ch not in string.punctuation)
    s = re.sub(r"\b(a|an|the)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


pred_a = norm_ans(raw.get("answer", ""))
if not pred_a or pred_a == "todo":
    print(json.dumps({"passed": False, "error": "empty or placeholder answer"}))
    sys.exit(1)

golds = [norm_ans(x) for x in oracle["answers"] if norm_ans(x)]
ans_ok = pred_a in golds
if not ans_ok:
    p_toks = pred_a.split()
    for g in golds:
        g_toks = g.split()
        if not p_toks or not g_toks:
            continue
        common = set(p_toks) & set(g_toks)
        if common:
            f1 = 2 * len(common) / (len(set(p_toks)) + len(set(g_toks)))
            if f1 >= 0.85:
                ans_ok = True
                break

gold_docs = {str(d).strip().lower() for d in oracle.get("supporting_docs") or [] if str(d).strip()}
pred_docs_raw = raw.get("supporting_docs")
if not isinstance(pred_docs_raw, list) or not pred_docs_raw:
    print(json.dumps({"passed": False, "ans_ok": ans_ok, "error": "missing non-empty 'supporting_docs' list"}))
    sys.exit(1)

pred_docs = {Path(str(d).strip()).stem.lower() for d in pred_docs_raw if str(d).strip()}
tp = len(gold_docs & pred_docs)
prec = tp / len(pred_docs) if pred_docs else 0.0
rec = tp / len(gold_docs) if gold_docs else 1.0
cite_f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
cite_ok = cite_f1 >= 0.50 if gold_docs else True

passed = ans_ok and cite_ok
print(json.dumps({
    "passed": passed,
    "ans_ok": ans_ok,
    "cite_f1": round(cite_f1, 4),
    "cite_tp": tp,
    "gold_docs_n": len(gold_docs),
}))
sys.exit(0 if passed else 1)
'''


def write_v23_verifiers(verifiers_dir: Path) -> dict[str, Path]:
    verifiers_dir.mkdir(parents=True, exist_ok=True)
    specs = {
        "stdin_code": ("verify_stdin_code.py", VERIFY_STDIN_CODE_SCRIPT),
        "finqa": ("verify_finqa.py", VERIFY_FINQA_SCRIPT),
        "tatqa": ("verify_tatqa.py", VERIFY_TATQA_SCRIPT),
        "cuad_audit": ("verify_cuad_audit.py", VERIFY_CUAD_AUDIT_SCRIPT),
        "multilabel_json": ("verify_multilabel_json.py", VERIFY_MULTILABEL_JSON_SCRIPT),
        "unfair_tos": ("verify_unfair_tos.py", VERIFY_UNFAIR_TOS_SCRIPT),
        "casehold": ("verify_casehold.py", VERIFY_CASEHOLD_SCRIPT),
        "claim_packet": ("verify_claim_packet.py", VERIFY_CLAIM_PACKET_SCRIPT),
        "multihop_citations": ("verify_multihop_citations.py", VERIFY_MULTIHOP_CITATIONS_SCRIPT),
    }
    out: dict[str, Path] = {}
    for key, (fname, body) in specs.items():
        p = verifiers_dir / fname
        p.write_text(body.lstrip(), encoding="utf-8")
        p.chmod(0o755)
        out[key] = p
    return out


# --------------------------------------------------------------------------- 1. Software Engineering: camel-ai/seta-env-harbor (2026)


def _batch_verify_seta_harbor_in_docker(
    candidates: list[dict[str, Any]],
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "seta_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)

    manifest = []
    for c in candidates:
        cdir = work / c["task_num"]
        (cdir / "env_files").mkdir(parents=True, exist_ok=True)
        for rel, data in c["env_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = cdir / "env_files" / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)
        (cdir / "solve.sh").write_text(c["solve_sh"], encoding="utf-8")
        (cdir / "test_outputs.py").write_text(c["test_outputs_py"], encoding="utf-8")
        manifest.append(c["task_num"])
    _save_json(work / "manifest.json", manifest)

    # Verify each candidate inside an isolated container run (4-way parallel) so state changes in /root or /app never bleed!
    def _check_one(tnum: str) -> str | None:
        cdir = work / tnum
        script = (
            "set -u\n"
            "mkdir -p /app /tmp/pytest_cache\n"
            "cp -r /work/env_files/. /app/ 2>/dev/null || true\n"
            "cd /app\n"
            "if pytest -q -o cache_dir=/tmp/pytest_cache /work/test_outputs.py >/dev/null 2>&1; then exit 42; fi\n"
            "bash /work/solve.sh >/dev/null 2>&1 || exit 43\n"
            "pytest -q -o cache_dir=/tmp/pytest_cache /work/test_outputs.py >/dev/null 2>&1\n"
        )
        try:
            proc = subprocess.run(
                [
                    "docker", "run", "--rm", "--network=none",
                    "-v", f"{cdir}:/work:ro",
                    docker_image, "bash", "-lc", script,
                ],
                capture_output=True,
                text=True,
                timeout=22,
                check=False,
            )
            return tnum if proc.returncode == 0 else None
        except subprocess.TimeoutExpired:
            return None

    with ThreadPoolExecutor(max_workers=4) as ex:
        passed = {x for x in ex.map(_check_one, manifest) if x}
    return passed


def stream_seta_harbor(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
    repo_id: str = "camel-ai/seta-env-harbor",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}

    # Single-request shallow git clone (~21 MB total!) avoids HF per-file HTTP 429 rate limits on 11k small files!
    repo_dir = hf_tmp / "seta_harbor_repo"
    if repo_dir.exists():
        shutil.rmtree(repo_dir)
    clone_env = dict(os.environ, GIT_LFS_SKIP_SMUDGE="1", GIT_TERMINAL_PROMPT="0")
    cl = subprocess.run(
        ["git", "clone", "--depth", "1", f"https://huggingface.co/datasets/{repo_id}", str(repo_dir)],
        env=clone_env,
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )
    if cl.returncode != 0:
        return [], [], {"available": False, "emitted": 0, "error": f"git clone failed: {(cl.stderr or cl.stdout)[-240:]}"}

    installed_pkgs = evolve_ingest.query_docker_image_packages(docker_image)
    installed_py = evolve_ingest.query_docker_python_packages(docker_image)

    all_nums = sorted([p.name for p in repo_dir.iterdir() if p.is_dir() and p.name.isdigit()], key=int)
    rng.shuffle(all_nums)

    skipped = Counter()
    spoiler_re = re.compile(
        r"(?i)\b(?:ground[_\s-]*truth|gold[_\s-]*answer|gold[_\s-]*patch|"
        r"expected[_\s-]*answer|oracle[_\s-]*solution|correct[_\s-]*answer|"
        r"final[_\s-]*answer)\s*[:=]\s*\S+"
    )

    probe_pool: list[dict[str, Any]] = []
    for tn in all_nums:
        tid = f"se_seta_harbor_{int(tn):04d}"
        sg = f"seta-env-harbor:{tn}"
        if not _det_is_train(sg, 0.85):
            skipped["reserved_split"] += 1
            continue
        if excl.match(tid, sg, tn) or seen.is_seen(tid, sg, f"seta:{tn}"):
            skipped["seen_or_excluded"] += 1
            continue
        tdir = repo_dir / tn
        inst_p = tdir / "instruction.md"
        solve_p = tdir / "solution" / "solve.sh"
        test_p = tdir / "tests" / "test_outputs.py"
        if not (inst_p.is_file() and solve_p.is_file() and test_p.is_file()):
            skipped["missing_files"] += 1
            continue
        raw_inst = inst_p.read_text(encoding="utf-8", errors="replace").strip()
        if spoiler_re.search(raw_inst):
            skipped["spoiler_header"] += 1
            continue
        solve_sh = solve_p.read_text(encoding="utf-8", errors="replace")
        test_py = test_p.read_text(encoding="utf-8", errors="replace")
        dockerfile_txt = (tdir / "environment" / "Dockerfile").read_text(encoding="utf-8", errors="replace") if (tdir / "environment" / "Dockerfile").is_file() else ""
        if re.search(r"(?i)^\s*RUN\s+.*(?:apt-get\s+install|pip\s+install|npm\s+install|cargo\s+install|wget|curl)", dockerfile_txt, flags=re.M):
            skipped["custom_dockerfile_deps"] += 1
            continue
        incompat = evolve_ingest.detect_offline_sandbox_incompatibility(
            raw_inst,
            test_py,
            solve_sh,
            installed_packages=installed_pkgs,
            installed_python_packages=installed_py,
        )
        if incompat:
            skipped[f"offline_incompat:{incompat.split(':')[0]}"] += 1
            continue
        if excl.match_prompt(raw_inst):
            skipped["prompt_excluded"] += 1
            continue
        env_files: dict[str, bytes] = {}
        env_dir = tdir / "environment"
        if env_dir.is_dir():
            for fp in env_dir.rglob("*"):
                if not fp.is_file():
                    continue
                rel = fp.relative_to(env_dir).as_posix()
                if rel in ("Dockerfile", "draft_spec.md", "weights.json"):
                    continue
                if fp.stat().st_size > 2_000_000:
                    continue
                env_files[rel] = fp.read_bytes()
        probe_pool.append({
            "task_num": tn,
            "tid": tid,
            "sg": sg,
            "instruction": _strip_canary_lines(raw_inst),
            "solve_sh": solve_sh,
            "test_outputs_py": _strip_canary_lines(test_py),
            "env_files": env_files,
        })

    passed_nums = _batch_verify_seta_harbor_in_docker(probe_pool, docker_image, hf_tmp)
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    for item in probe_pool:
        if item["task_num"] not in passed_nums:
            skipped["docker_verify_failed"] += 1
            continue
        if len(tasks) >= quota:
            break
        tid = item["tid"]
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        for rel, data in item["env_files"].items():
            safe = _safe_rel_path(rel)
            if safe is not None:
                dst = ws / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(data)
        (ws / "INSTRUCTION.md").write_text(item["instruction"] + "\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init seta harbor {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        (ver_dir / "test_outputs.py").write_text(item["test_outputs_py"] + "\n", encoding="utf-8")

        tasks.append({
            "id": tid,
            "domain": "software-engineering",
            "taskFamily": "seta_harbor:linux_cli",
            "sourceGroup": item["sg"],
            "split": "train",
            "difficulty": "hard",
            "sandbox": "docker",
            "dockerImage": docker_image,
            "containerWorkdir": "/app",
            "sourceDir": str(ws),
            "verifierDir": str(ver_dir),
            "verifierCommand": shlex.join(["pytest", "-q", "-o", "cache_dir=/tmp/pytest_cache", "/verifier/test_outputs.py"]),
            "prompt": item["instruction"],
            "tags": ["seta-env", "harbor", "linux", "bash", "terminal", "2026"],
            "packages": ["lang-bash", "platform-linux-docker"],
        })
        ledger_entries.append({
            "task_id": tid,
            "source_group": item["sg"],
            "canonical_key": f"seta:{item['task_num']}",
            "source": "seta_harbor",
        })

    return tasks, ledger_entries, {
        "available": True,
        "probed": len(probe_pool),
        "docker_gold_verified": len(passed_nums),
        "emitted": len(tasks),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 2. Software Engineering: KodCode/KodCode-V1


def _batch_verify_kodcode_in_docker(
    candidates: list[dict[str, Any]],
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "kodcode_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    _save_json(work / "candidates.json", [
        {"qid": c["qid"], "solution": c["solution"], "test": c["test"]}
        for c in candidates
    ])
    driver = r'''
import json, os, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))

def check_one(item):
    with tempfile.TemporaryDirectory(prefix="kc_") as td:
        td_p = Path(td)
        app = td_p / "app"
        ver = td_p / "ver"
        app.mkdir()
        ver.mkdir()
        (ver / "test_solution.py").write_text(item["test"], encoding="utf-8")
        env = dict(os.environ, PYTHONPATH=str(app), PYTHONDONTWRITEBYTECODE="1")
        # 1. Cold empty app must FAIL
        p_cold = subprocess.run(
            ["pytest", "-q", "-o", f"cache_dir={td_p}/pc1", str(ver / "test_solution.py")],
            cwd=str(app), env=env, capture_output=True, text=True, timeout=6,
        )
        if p_cold.returncode == 0:
            return None
        # 2. Gold solution.py must PASS
        (app / "solution.py").write_text(item["solution"], encoding="utf-8")
        p_gold = subprocess.run(
            ["pytest", "-q", "-o", f"cache_dir={td_p}/pc2", str(ver / "test_solution.py")],
            cwd=str(app), env=env, capture_output=True, text=True, timeout=10,
        )
        return item["qid"] if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=8) as ex:
    passed = [x for x in ex.map(check_one, items) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def stream_kodcode_v1(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
    shard_idx: int = 0,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    shard_name = f"data/train-{shard_idx % 15:05d}-of-00015.parquet"
    pq_path = Path(hf_hub_download("KodCode/KodCode-V1", shard_name, repo_type="dataset", local_dir=str(hf_tmp / "kodcode")))
    cols = ["question_id", "subset", "question", "solution", "test", "gpt_difficulty", "benchmark_similarity", "filter_reason"]
    table = pq.read_table(pq_path, columns=cols)

    by_subset: dict[str, list[dict[str, Any]]] = defaultdict(list)
    skipped = Counter()
    for i in range(table.num_rows):
        diff = str(table["gpt_difficulty"][i].as_py() or "").lower()
        if diff not in ("medium", "hard"):
            skipped["easy_or_unknown"] += 1
            continue
        sim = table["benchmark_similarity"][i].as_py()
        if sim is not None and float(sim) >= 0.60:
            skipped["high_benchmark_sim"] += 1
            continue
        if str(table["filter_reason"][i].as_py() or "").strip():
            skipped["filtered_upstream"] += 1
            continue
        qid = str(table["question_id"][i].as_py() or "").strip()
        q = str(table["question"][i].as_py() or "").strip()
        sol = str(table["solution"][i].as_py() or "").strip()
        tst = str(table["test"][i].as_py() or "").strip()
        sub = str(table["subset"][i].as_py() or "misc").strip()
        if not qid or not q or not sol or not tst or "from solution import" not in tst:
            skipped["malformed"] += 1
            continue
        digest = hashlib.sha1(qid.encode()).hexdigest()[:10]
        tid = f"se_kc_{digest}"
        sg = f"kodcode-v1:{qid}"
        if excl.match(tid, sg, qid) or seen.is_seen(tid, sg, qid):
            skipped["seen_or_excluded"] += 1
            continue
        if evolve_ingest.detect_offline_network_requirement(q, tst):
            skipped["live_network"] += 1
            continue
        by_subset[sub].append({
            "qid": qid,
            "tid": tid,
            "sg": sg,
            "subset": sub,
            "difficulty": diff,
            "question": q,
            "solution": sol,
            "test": tst,
        })

    for grp in by_subset.values():
        rng.shuffle(grp)
    # Round-robin across subsets for rich diversity!
    probe_pool: list[dict[str, Any]] = []
    skeys = sorted(by_subset.keys())
    pos = {k: 0 for k in skeys}
    probe_limit = max(int(quota * 1.6), quota + 40)
    while len(probe_pool) < probe_limit:
        progressed = False
        for k in skeys:
            while pos[k] < len(by_subset[k]):
                cand = by_subset[k][pos[k]]
                pos[k] += 1
                if excl.match_prompt(cand["question"]):
                    skipped["prompt_excluded"] += 1
                    continue
                probe_pool.append(cand)
                progressed = True
                break
            if len(probe_pool) >= probe_limit:
                break
        if not progressed:
            break

    passed_qids = _batch_verify_kodcode_in_docker(probe_pool, docker_image, hf_tmp)
    verified = [c for c in probe_pool if c["qid"] in passed_qids][:quota]

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    sub_counts = Counter()
    for item in verified:
        tid = item["tid"]
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        # Extract exact imported symbol signature hints from `from solution import ...` line(s)
        imp_lines = [ln.strip() for ln in item["test"].splitlines() if ln.strip().startswith("from solution import")]
        sig_hint = ("\n\n## Required Exported Symbols\n```python\n" + "\n".join(imp_lines) + "\n```\n") if imp_lines else ""
        (ws / "prompt.md").write_text(
            f"# KodCode Engineering Task ({item['subset']})\n\n"
            f"{item['question']}{sig_hint}\n"
            "## Output Contract\n\n"
            "Implement the complete Python solution in `/app/solution.py` matching the required function/class names and edge cases.\n",
            encoding="utf-8",
        )
        (ws / "solution.py").write_text("# Implement your Python solution here\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init kodcode {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        (ver_dir / "test_solution.py").write_text(item["test"] + "\n", encoding="utf-8")

        sub_slug = re.sub(r"[^a-z0-9_]+", "_", item["subset"].lower()).strip("_") or "misc"
        tasks.append({
            "id": tid,
            "domain": "software-engineering",
            "taskFamily": f"kodcode_v1:{sub_slug}",
            "sourceGroup": item["sg"],
            "split": "train",
            "difficulty": item["difficulty"],
            "sandbox": "docker",
            "dockerImage": docker_image,
            "containerWorkdir": "/app",
            "sourceDir": str(ws),
            "verifierDir": str(ver_dir),
            "verifierCommand": shlex.join(["env", "PYTHONPATH=/app", "pytest", "-q", "-o", "cache_dir=/tmp/pytest_cache", "/verifier/test_solution.py"]),
            "prompt": (
                f"KodCode Python engineering task ({item['subset']}, {item['difficulty']}): "
                "Read `/app/prompt.md`, implement the complete solution in `/app/solution.py`, and test edge cases with Python."
            ),
            "tags": ["kodcode", "python", "coding", sub_slug, item["difficulty"]],
            "packages": ["lang-python"],
        })
        ledger_entries.append({
            "task_id": tid,
            "source_group": item["sg"],
            "canonical_key": item["qid"],
            "source": "kodcode_v1",
        })
        sub_counts[item["subset"]] += 1

    return tasks, ledger_entries, {
        "available": True,
        "probed": len(probe_pool),
        "docker_gold_verified": len(passed_qids),
        "emitted": len(tasks),
        "by_subset": dict(sub_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 3. Software Engineering: PrimeIntellect/verifiable-coding-problems (Python / JS / C++17)


def _extract_code_block(text: str) -> str:
    s = str(text or "").strip()
    m = re.search(r"```(?:python|py|javascript|js|cpp|c\+\+)?\s*\n(.*?)```", s, flags=re.S | re.I)
    return m.group(1).strip() if m else s


def _batch_verify_prime_code_in_docker(
    candidates: list[dict[str, Any]],
    verify_stdin_py: Path,
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "prime_code_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy2(verify_stdin_py, work / "verify_stdin_code.py")
    _save_json(work / "candidates.json", [
        {"key": c["key"], "lang": c["lang"], "solution": c["solution"], "test_cases": c["test_cases"]}
        for c in candidates
    ])
    driver = r'''
import json, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))
EXT = {"python": "py", "javascript": "js", "cpp": "cpp"}
STUB = {
    "python": "# TODO\n",
    "javascript": "// TODO\n",
    "cpp": "#include <iostream>\nint main() { return 0; }\n",
}

def check_one(item):
    lang = item["lang"]
    ext = EXT[lang]
    with tempfile.TemporaryDirectory(prefix="pvc_") as td:
        td_p = Path(td)
        op = td_p / "oracle.json"
        op.write_text(json.dumps({"test_cases": item["test_cases"]}), encoding="utf-8")
        # 1. Cold stub MUST fail
        sp = td_p / f"stub.{ext}"
        sp.write_text(STUB[lang], encoding="utf-8")
        p_cold = subprocess.run(
            [sys.executable, "/work/verify_stdin_code.py", str(op), str(sp), lang, "3"],
            capture_output=True, text=True, timeout=20,
        )
        if p_cold.returncode == 0:
            return None
        # 2. Gold solution MUST pass
        gp = td_p / f"solution.{ext}"
        gp.write_text(item["solution"], encoding="utf-8")
        p_gold = subprocess.run(
            [sys.executable, "/work/verify_stdin_code.py", str(op), str(gp), lang, "4"],
            capture_output=True, text=True, timeout=30,
        )
        return item["key"] if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=6) as ex:
    passed = [x for x in ex.map(check_one, items) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=360,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def stream_prime_verifiable_code(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_stdin_py: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
    shard_indices: tuple[int, ...] = (0, 1),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    by_lang: dict[str, list[dict[str, Any]]] = {"python": [], "javascript": [], "cpp": []}
    skipped = Counter()
    seen_problem_ids: set[str] = set()

    for sidx in shard_indices:
        fn = f"data/train-{sidx:05d}-of-00044.parquet"
        pq_path = Path(hf_hub_download("PrimeIntellect/verifiable-coding-problems", fn, repo_type="dataset", local_dir=str(hf_tmp / "prime_vc")))
        table = pq.read_table(pq_path, columns=["source", "in_source_id", "prompt", "gold_standard_solution", "verification_info", "problem_id"])
        idxs = list(range(table.num_rows))
        rng.shuffle(idxs)
        for i in idxs:
            vi_raw = table["verification_info"][i].as_py()
            if not vi_raw:
                continue
            try:
                if isinstance(vi_raw, dict):
                    vi = vi_raw
                else:
                    try:
                        vi = json.loads(vi_raw)
                    except Exception:
                        vi = ast.literal_eval(vi_raw)
            except Exception:
                skipped["vi_parse_err"] += 1
                continue
            if not isinstance(vi, dict):
                continue
            lang = str(vi.get("language") or "").strip().lower()
            if lang not in by_lang:
                skipped["other_lang"] += 1
                continue
            if len(by_lang[lang]) >= max(quota, 90):
                continue
            tcs = [
                {"input": str(tc.get("input") or ""), "output": str(tc.get("output") or "")}
                for tc in (vi.get("test_cases") or [])
                if isinstance(tc, dict) and tc.get("type") == "stdin_stdout" and str(tc.get("output") or "").strip()
            ]
            if not tcs:
                skipped["no_stdin_cases"] += 1
                continue
            # Cap payload size so oracle stays compact & fast
            tcs = tcs[:12]
            if sum(len(t["input"]) + len(t["output"]) for t in tcs) > 120_000:
                skipped["oversize_tests"] += 1
                continue
            pid = str(table["problem_id"][i].as_py() or f"{table['source'][i].as_py()}_{table['in_source_id'][i].as_py()}").strip()
            key = f"{lang}:{pid}"
            if pid in seen_problem_ids:
                continue
            prompt_txt = str(table["prompt"][i].as_py() or "").strip()
            sol_code = _extract_code_block(table["gold_standard_solution"][i].as_py())
            if len(prompt_txt) < 40 or len(sol_code) < 20:
                skipped["short_prompt_or_sol"] += 1
                continue
            digest = hashlib.sha1(key.encode()).hexdigest()[:10]
            tid = f"se_pvc_{lang[:3]}_{digest}"
            sg = f"prime-verifiable-code:{lang}:{pid}"
            if excl.match(tid, sg, pid) or seen.is_seen(tid, sg, pid) or excl.match_prompt(prompt_txt):
                skipped["seen_or_excluded"] += 1
                continue
            seen_problem_ids.add(pid)
            by_lang[lang].append({
                "key": key,
                "pid": pid,
                "tid": tid,
                "sg": sg,
                "lang": lang,
                "source_ds": str(table["source"][i].as_py() or "apps"),
                "prompt": prompt_txt,
                "solution": sol_code,
                "test_cases": tcs,
            })

    per_lang_target = max(1, quota // 3)
    probe_pool: list[dict[str, Any]] = []
    for lang in ("python", "javascript", "cpp"):
        probe_pool.extend(by_lang[lang][: max(per_lang_target * 2, per_lang_target + 25)])

    passed_keys = _batch_verify_prime_code_in_docker(probe_pool, verify_stdin_py, docker_image, hf_tmp)

    LANG_META = {
        "python": ("solution.py", "# Write your Python 3 stdin/stdout solution here\n", ["lang-python"], "Python 3"),
        "javascript": ("solution.js", "// Write your Node.js 20 stdin/stdout solution here\n", ["lang-typescript"], "JavaScript (Node.js 20)"),
        "cpp": ("solution.cpp", "#include <iostream>\nint main() { return 0; }\n", ["lang-cpp"], "C++17 (`g++ -O2 -std=c++17`)"),
    }

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    lang_counts = Counter()

    # Balanced round-robin across python / javascript / cpp!
    verified_by_lang = {lang: [c for c in by_lang[lang] if c["key"] in passed_keys] for lang in ("python", "javascript", "cpp")}
    pos = {lang: 0 for lang in ("python", "javascript", "cpp")}
    while len(tasks) < quota:
        progressed = False
        for lang in ("python", "javascript", "cpp"):
            if len(tasks) >= quota:
                break
            if pos[lang] >= len(verified_by_lang[lang]):
                continue
            item = verified_by_lang[lang][pos[lang]]
            pos[lang] += 1
            progressed = True
            tid = item["tid"]
            fname, stub, pkgs, lang_label = LANG_META[lang]

            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "problem.md").write_text(
                f"# Algorithmic Coding Task ({lang_label})\n\n"
                f"{item['prompt']}\n\n"
                "## Output Contract\n\n"
                f"Write a complete standalone {lang_label} program in `/app/{fname}` that reads from standard input (`stdin`) "
                "and prints the exact expected answer to standard output (`stdout`).\n",
                encoding="utf-8",
            )
            (ws / fname).write_text(stub, encoding="utf-8")
            broad._git_init_workspace(ws, f"init prime verifiable code {tid}")

            ver_dir = oracle_dir / tid
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            ver_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(verify_stdin_py, ver_dir / "verify_stdin_code.py")
            _save_json(ver_dir / "oracle.json", {"test_cases": item["test_cases"], "lang": lang})

            tasks.append({
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": f"prime_code:{lang}",
                "sourceGroup": item["sg"],
                "split": "train",
                "difficulty": "hard" if lang == "cpp" else "medium",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": shlex.join(["python3", "/verifier/verify_stdin_code.py", "/verifier/oracle.json", f"/app/{fname}", lang, "4"]),
                "prompt": (
                    f"Polyglot algorithmic coding task ({lang_label}, {item['source_ds']}): "
                    f"Read `/app/problem.md`, implement a fast, edge-case-safe {lang_label} solution in `/app/{fname}` "
                    "reading from stdin and writing to stdout, and test it locally on sample inputs."
                ),
                "tags": ["prime-verifiable-code", "polyglot", lang, "algorithms", "coding"],
                "packages": pkgs,
            })
            ledger_entries.append({
                "task_id": tid,
                "source_group": item["sg"],
                "canonical_key": item["pid"],
                "source": "prime_verifiable_code",
            })
            lang_counts[lang] += 1
        if not progressed:
            break

    return tasks, ledger_entries, {
        "available": True,
        "probed": len(probe_pool),
        "docker_gold_verified": len(passed_keys),
        "emitted": len(tasks),
        "by_lang": dict(lang_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 4. Data Analytics: gretelai/synthetic_text_to_sql (Live SQLite Verified!)


def _adapt_sql_ddl_for_sqlite(ddl: str) -> str:
    s = str(ddl or "")
    s = re.sub(r"\b(?:BIGSERIAL|SERIAL|SMALLSERIAL)\s+PRIMARY\s+KEY\b", "INTEGER PRIMARY KEY", s, flags=re.I)
    s = re.sub(r"\b(?:BIGSERIAL|SERIAL|SMALLSERIAL)\b", "INTEGER", s, flags=re.I)
    s = re.sub(r"\bAUTO_INCREMENT\b", "AUTOINCREMENT", s, flags=re.I)
    s = re.sub(r"\bBOOLEAN\b", "INTEGER", s, flags=re.I)
    s = re.sub(r"\bTRUE\b", "1", s, flags=re.I)
    s = re.sub(r"\bFALSE\b", "0", s, flags=re.I)
    return s


def stream_gretel_sql_exec(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_bird_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    pq_path = Path(hf_hub_download(
        "gretelai/synthetic_text_to_sql",
        "synthetic_text_to_sql_train.snappy.parquet",
        repo_type="dataset",
        local_dir=str(hf_tmp / "gretel_sql"),
    ))
    table = pq.read_table(pq_path, columns=["id", "domain", "sql_complexity", "sql_task_type", "sql_prompt", "sql_context", "sql"])

    high_complexities = {"multiple_joins", "multiple joins", "window functions", "subqueries", "set operations", "ctes", "aggregation", "single join"}
    by_dom: dict[str, list[int]] = defaultdict(list)
    skipped = Counter()
    for i in range(table.num_rows):
        cx = str(table["sql_complexity"][i].as_py() or "").strip().lower()
        tt = str(table["sql_task_type"][i].as_py() or "").strip().lower()
        if cx not in high_complexities:
            skipped["low_complexity"] += 1
            continue
        if "analytics" not in tt and "reporting" not in tt and "aggregation" not in tt:
            # Still allow SELECT queries only
            sql_preview = str(table["sql"][i].as_py() or "").strip().upper()
            if not (sql_preview.startswith("SELECT ") or sql_preview.startswith("WITH ")):
                skipped["non_select"] += 1
                continue
        dom = str(table["domain"][i].as_py() or "general").strip()
        by_dom[dom].append(i)

    for grp in by_dom.values():
        rng.shuffle(grp)
    dom_keys = sorted(by_dom.keys())
    rng.shuffle(dom_keys)
    pos = {k: 0 for k in dom_keys}

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    dom_counts = Counter()
    cx_counts = Counter()

    while len(tasks) < quota:
        progressed = False
        for dom in dom_keys:
            if len(tasks) >= quota:
                break
            tries = 0
            while pos[dom] < len(by_dom[dom]) and tries < 8:
                i = by_dom[dom][pos[dom]]
                pos[dom] += 1
                tries += 1
                rid = str(table["id"][i].as_py())
                q_txt = str(table["sql_prompt"][i].as_py() or "").strip()
                ddl = str(table["sql_context"][i].as_py() or "").strip()
                sql = str(table["sql"][i].as_py() or "").strip()
                cx = str(table["sql_complexity"][i].as_py() or "analytics").strip().lower()
                if not q_txt or not ddl or not sql:
                    continue
                sql_up = sql.lstrip().upper()
                if not (sql_up.startswith("SELECT ") or sql_up.startswith("WITH ")):
                    skipped["non_select"] += 1
                    continue
                if "INSERT INTO" not in ddl.upper():
                    skipped["no_seed_rows"] += 1
                    continue
                tid = f"da_gsql_{rid}"
                sg = f"gretel-sql:train:{rid}"
                if excl.match(tid, sg, rid) or seen.is_seen(tid, sg, rid) or excl.match_prompt(q_txt):
                    skipped["seen_or_excluded"] += 1
                    continue

                # Build real SQLite DB in temp file & execute gold SQL to verify deterministic non-empty rows!
                tmp_db = hf_tmp / f"gsql_{rid}.sqlite"
                if tmp_db.exists():
                    tmp_db.unlink()
                try:
                    conn = sqlite3.connect(str(tmp_db))
                    conn.executescript(_adapt_sql_ddl_for_sqlite(ddl))
                    conn.commit()
                    conn.close()
                except Exception:
                    skipped["ddl_sqlite_err"] += 1
                    if tmp_db.exists():
                        tmp_db.unlink()
                    continue

                gold_rows = broad._exec_readonly_sql(tmp_db, sql, timeout_s=1.5)
                if gold_rows is None or len(gold_rows) == 0 or len(gold_rows) > 250:
                    skipped["gold_exec_or_empty"] += 1
                    tmp_db.unlink(missing_ok=True)
                    continue

                ws = ws_root / tid
                if ws.exists():
                    shutil.rmtree(ws)
                ws.mkdir(parents=True, exist_ok=True)
                shutil.move(str(tmp_db), str(ws / "database.sqlite"))
                (ws / "question.md").write_text(
                    f"# SQLite Data Analytics — {dom.title()} ({cx})\n\n"
                    f"## Question\n\n{q_txt}\n\n"
                    "## Output Contract\n\n"
                    "Inspect `database.sqlite` (read-only) using `sqlite3` (`sqlite_master`, `PRAGMA table_info`, sample rows) "
                    "and write one single read-only SQLite `SELECT` / `WITH ... SELECT` query into `answer.sql`.\n",
                    encoding="utf-8",
                )
                (ws / "answer.sql").write_text("-- Write your read-only SQLite SELECT query here\n", encoding="utf-8")
                broad._git_init_workspace(ws, f"init gretel sql {tid}")

                ordered = bool(re.search(r"\bORDER\s+BY\b", sql, flags=re.I))
                oracle_file = oracle_dir / f"{tid}.json"
                _save_json(oracle_file, {
                    "db_id": dom,
                    "gold_sql": sql,
                    "ordered": ordered,
                    "complexity": cx,
                    "expected_rows": broad._normalize_sql_rows(gold_rows),
                })

                dom_slug = re.sub(r"[^a-z0-9_]+", "_", dom.lower()).strip("_")[:24] or "general"
                tasks.append({
                    "id": tid,
                    "domain": "data-analytics",
                    "taskFamily": f"gretel_sqlite:{dom_slug}",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "hard" if cx in ("multiple joins", "multiple_joins", "window functions", "subqueries", "ctes") else "medium",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_bird_py), str(oracle_file), "answer.sql", "database.sqlite"]),
                    "prompt": (
                        f"SQLite analytics task ({dom}, {cx}): Read `question.md`, inspect the schema and rows of "
                        "`database.sqlite` with `sqlite3`, and write one verified read-only SQLite query into `answer.sql`."
                    ),
                    "tags": ["sql", "sqlite", "gretel-sql", "data-analytics", dom_slug],
                    "packages": ["sql-sqlite-analytics"],
                })
                ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": f"gretel_sql:{rid}", "source": "gretel_sql_exec"})
                dom_counts[dom] += 1
                cx_counts[cx] += 1
                progressed = True
                break
        if not progressed:
            break

    return tasks, ledger_entries, {
        "available": True,
        "distinct_domains": len(dom_counts),
        "by_complexity": dict(cx_counts),
        "emitted": len(tasks),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 5. Data Analytics: bevaya/FinQA (SEC Table + Narrative Numeric)


def stream_finqa_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_finqa_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    pq_path = Path(hf_hub_download("bevaya/FinQA", "data/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "finqa")))
    table = pq.read_table(pq_path, columns=["id", "filename", "pre_text", "post_text", "table", "question", "answer", "exe_ans"])

    idxs = list(range(table.num_rows))
    rng.shuffle(idxs)
    skipped = Counter()
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []

    for i in idxs:
        if len(tasks) >= quota:
            break
        fid = str(table["id"][i].as_py() or "").strip()
        q = str(table["question"][i].as_py() or "").strip()
        exe_ans_raw = table["exe_ans"][i].as_py()
        ans_str = str(table["answer"][i].as_py() or "").strip()
        tbl = table["table"][i].as_py()
        if not fid or not q or exe_ans_raw is None or not isinstance(tbl, list) or len(tbl) < 2:
            skipped["malformed"] += 1
            continue
        try:
            exe_val = float(exe_ans_raw)
            if not math.isfinite(exe_val):
                skipped["non_finite"] += 1
                continue
        except Exception:
            skipped["non_numeric"] += 1
            continue
        digest = hashlib.sha1(fid.encode()).hexdigest()[:10]
        tid = f"da_finqa_{digest}"
        sg = f"finqa:train:{fid}"
        if excl.match(tid, sg, fid) or seen.is_seen(tid, sg, fid) or excl.match_prompt(q):
            skipped["seen_or_excluded"] += 1
            continue

        pre = [str(x) for x in (table["pre_text"][i].as_py() or [])]
        post = [str(x) for x in (table["post_text"][i].as_py() or [])]
        fname = str(table["filename"][i].as_py() or fid)
        is_pct = ("%" in ans_str) or ("percent" in q.lower())

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        with (ws / "financial_table.csv").open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            for row in tbl:
                w.writerow([str(c) for c in row])
        _save_json(ws / "financial_table.json", tbl)
        (ws / "filing_context.txt").write_text(
            f"# SEC Filing Context ({fname})\n\n## Pre-Table Narrative\n"
            + "\n".join(pre)
            + "\n\n## Post-Table Narrative\n"
            + "\n".join(post)
            + "\n",
            encoding="utf-8",
        )
        fmt_note = (
            "Write ONLY the exact numeric answer (decimal ratio or percentage with `%` sign, e.g. `-0.1425` or `-14.25%`) to `answer.txt`."
            if is_pct
            else "Write ONLY the exact numeric answer (no units, no prose) to `answer.txt`."
        )
        (ws / "question.md").write_text(
            f"# Financial Filing Quantitative Analysis ({fname})\n\n"
            f"## Question\n\n{q}\n\n"
            "## Files & Output Contract\n\n"
            "- `financial_table.csv` / `financial_table.json`: Structured financial statement table.\n"
            "- `filing_context.txt`: Surrounding SEC filing narrative notes.\n\n"
            f"Compute the exact answer programmatically (Python/CSV) and verify units/signs. {fmt_note}\n",
            encoding="utf-8",
        )
        (ws / "answer.txt").write_text("TODO\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init finqa {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": fid, "exe_ans": exe_val, "is_percentage": is_pct})

        tasks.append({
            "id": tid,
            "domain": "data-analytics",
            "taskFamily": "finqa:sec_table_analytics",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_finqa_py), str(oracle_file), "answer.txt"]),
            "prompt": (
                f"SEC Financial Table Analytics (FinQA {fname}): Read `question.md`, inspect `financial_table.csv` "
                "and `filing_context.txt`, compute the exact numerical value with Python, and write ONLY the final "
                "number to `answer.txt`."
            ),
            "tags": ["data-analytics", "finqa", "finance", "table", "numeric"],
            "packages": ["data-spreadsheet-finance"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": fid, "source": "finqa_train"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- 6. Data Analytics: next-tat/TAT-QA


def stream_tatqa_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_tatqa_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download

    j_path = Path(hf_hub_download("next-tat/TAT-QA", "tatqa_dataset_train.json", repo_type="dataset", local_dir=str(hf_tmp / "tatqa")))
    docs = json.loads(j_path.read_text(encoding="utf-8"))

    by_type: dict[str, list[tuple[dict[str, Any], dict[str, Any]]]] = defaultdict(list)
    skipped = Counter()
    for doc in docs:
        tbl = (doc.get("table") or {}).get("table") or []
        paras = doc.get("paragraphs") or []
        if len(tbl) < 2:
            continue
        for q in doc.get("questions") or []:
            at = str(q.get("answer_type") or "").strip().lower()
            if at not in ("arithmetic", "count", "multi-span", "span"):
                continue
            uid = str(q.get("uid") or "").strip()
            qtxt = str(q.get("question") or "").strip()
            if not uid or not qtxt or q.get("answer") in (None, "", []):
                continue
            by_type[at].append((doc, q))

    for grp in by_type.values():
        rng.shuffle(grp)

    # Strongly prioritize quantitative arithmetic (60%), count (15%), multi-span (15%), span (10%)
    cycle = ["arithmetic", "arithmetic", "arithmetic", "arithmetic", "arithmetic", "arithmetic", "count", "multi-span", "multi-span", "span"]
    pos = {k: 0 for k in by_type}
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    type_counts = Counter()

    step = 0
    while len(tasks) < quota and step < quota * 10:
        at = cycle[step % len(cycle)]
        step += 1
        if pos.get(at, 0) >= len(by_type.get(at, [])):
            # fallback to arithmetic then any remaining
            at = next((k for k in ("arithmetic", "multi-span", "count", "span") if pos.get(k, 0) < len(by_type.get(k, []))), "")
            if not at:
                break
        doc, q = by_type[at][pos[at]]
        pos[at] += 1
        uid = str(q["uid"])
        qtxt = str(q["question"]).strip()
        tid = f"da_tatqa_{uid[:10]}"
        sg = f"tatqa:train:{uid}"
        if excl.match(tid, sg, uid) or seen.is_seen(tid, sg, uid) or excl.match_prompt(qtxt):
            skipped["seen_or_excluded"] += 1
            continue

        tbl = doc["table"]["table"]
        paras = [{"order": p.get("order"), "text": str(p.get("text") or "")} for p in doc.get("paragraphs") or []]

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        with (ws / "table.csv").open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            for row in tbl:
                w.writerow([str(c) for c in row])
        _save_json(ws / "paragraphs.json", paras)
        (ws / "question.md").write_text(
            f"# TAT-QA Hybrid Table & Text Analytics ({at})\n\n"
            f"## Question\n\n{qtxt}\n\n"
            "## Files & Output Contract\n\n"
            "- `table.csv`: Financial report table.\n"
            "- `paragraphs.json`: Associated report footnotes and narrative paragraphs.\n\n"
            "Write `answer.json` as `{\"answer\": <number | string | list_of_strings>, \"scale\": \"\" | \"thousand\" | \"million\" | \"billion\" | \"percent\"}`.\n",
            encoding="utf-8",
        )
        (ws / "answer.json").write_text("{}\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init tatqa {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {
            "uid": uid,
            "answer_type": at,
            "answer": q["answer"],
            "scale": str(q.get("scale") or ""),
        })

        tasks.append({
            "id": tid,
            "domain": "data-analytics",
            "taskFamily": f"tatqa:{at.replace('-', '_')}",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard" if at in ("arithmetic", "multi-span") else "medium",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_tatqa_py), str(oracle_file), "answer.json"]),
            "prompt": (
                f"TAT-QA hybrid table+text analytics ({at}): Read `question.md`, inspect `table.csv` and `paragraphs.json`, "
                "verify units/scale carefully with Python, and write `answer.json`."
            ),
            "tags": ["data-analytics", "tatqa", "finance", "table", at],
            "packages": ["data-spreadsheet-finance"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": uid, "source": "tatqa_train"})
        type_counts[at] += 1

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_type": dict(type_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 7. Legal Evidence: theatticusproject/cuad (Multi-Clause Contract Audit)


def stream_cuad_audit(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_cuad_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    clauses_per_task: int = 6,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download

    j_path = Path(hf_hub_download("theatticusproject/cuad", "CUAD_v1/CUAD_v1.json", repo_type="dataset", local_dir=str(hf_tmp / "cuad")))
    cuad = json.loads(j_path.read_text(encoding="utf-8"))
    docs = list(cuad.get("data") or [])
    rng.shuffle(docs)

    skipped = Counter()
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []

    for doc in docs:
        if len(tasks) >= quota:
            break
        title = str(doc.get("title") or "").strip()
        paras = doc.get("paragraphs") or []
        if not title or not paras:
            continue
        # Reserve deterministic 20% holdout split cleanly!
        if not _det_is_train(f"cuad:{title}", 0.80):
            skipped["reserved_split"] += 1
            continue
        p0 = paras[0]
        context = str(p0.get("context") or "").strip()
        if len(context) < 2000 or len(context) > 180_000:
            skipped["length_out_of_range"] += 1
            continue
        digest = hashlib.sha1(title.encode()).hexdigest()[:10]
        tid = f"le_cuad_{digest}"
        sg = f"cuad:train:{title}"
        if excl.match(tid, sg, title) or seen.is_seen(tid, sg, title) or excl.match_prompt(context[:1500]):
            skipped["seen_or_excluded"] += 1
            continue

        pos_qas = [q for q in (p0.get("qas") or []) if (not q.get("is_impossible")) and q.get("answers")]
        neg_qas = [q for q in (p0.get("qas") or []) if q.get("is_impossible")]
        if len(pos_qas) < 3 or len(neg_qas) < 3:
            skipped["insufficient_balance"] += 1
            continue
        n_pos = clauses_per_task // 2
        n_neg = clauses_per_task - n_pos
        chosen = rng.sample(pos_qas, k=n_pos) + rng.sample(neg_qas, k=n_neg)
        rng.shuffle(chosen)

        clauses_payload = []
        oracle_clauses = {}
        for ci, qa in enumerate(chosen):
            cid = f"clause_{ci + 1:02d}"
            cat_name = str(qa.get("id") or "").split("__", 1)[-1] or f"Category {ci + 1}"
            clauses_payload.append({
                "clause_id": cid,
                "category": cat_name,
                "question": str(qa.get("question") or "").strip(),
            })
            is_pres = not bool(qa.get("is_impossible"))
            oracle_clauses[cid] = {
                "category": cat_name,
                "present": is_pres,
                "answers": [str(a.get("text") or "").strip() for a in (qa.get("answers") or []) if str(a.get("text") or "").strip()],
            }

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "contract.txt").write_text(context + "\n", encoding="utf-8")
        _save_json(ws / "clauses.json", clauses_payload)
        (ws / "README.md").write_text(
            f"# Commercial Contract Clause Audit ({title})\n\n"
            f"Audit all {len(clauses_payload)} legal clause categories in `clauses.json` against `contract.txt` ({len(context)} chars).\n"
            "Write `audit.json` as:\n"
            "```json\n"
            "{\n"
            '  "verdicts": {\n'
            '    "clause_01": {"present": true, "evidence_excerpts": ["<verbatim quote from contract.txt>"]},\n'
            '    "clause_02": {"present": false, "evidence_excerpts": []}\n'
            "  }\n"
            "}\n"
            "```\n"
            "Every excerpt for a `present: true` clause MUST be a verbatim quote from `contract.txt`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init cuad audit {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"title": title, "clauses": oracle_clauses})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "cuad:commercial_contract_audit",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_cuad_py), str(oracle_file), "audit.json", "contract.txt"]),
            "prompt": (
                f"CUAD Commercial Contract Clause Audit ({title[:60]}, {len(clauses_payload)} clauses, {len(context)} chars): "
                "Read `README.md`, `clauses.json`, and search `contract.txt` programmatically. Adjudicate each clause "
                "as `present: true|false` with verbatim `evidence_excerpts` from `contract.txt` (or `[]` if absent) "
                "and write `audit.json`."
            ),
            "tags": ["legal", "contract", "cuad", "citations", "evidence"],
            "packages": ["legal-contract-nda"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": f"cuad:{title}", "source": "cuad_audit"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- 8. Legal Evidence: LexGLUE ECtHR-A, Unfair-ToS, CaseHOLD


ECHR_ARTICLE_DEFS: list[dict[str, str]] = [
    {"article": "2", "title": "Article 2 — Right to life", "summary": "Protection of life, unlawful killing, effective investigation into deaths."},
    {"article": "3", "title": "Article 3 — Prohibition of torture", "summary": "Torture, inhuman or degrading treatment or punishment, detention conditions, ill-treatment."},
    {"article": "5", "title": "Article 5 — Right to liberty and security", "summary": "Lawful arrest/detention, prompt judicial review, length of pre-trial detention, compensation."},
    {"article": "6", "title": "Article 6 — Right to a fair trial", "summary": "Fair/public hearing within reasonable time, independent/impartial tribunal, defense rights, enforcement of judgments."},
    {"article": "8", "title": "Article 8 — Right to respect for private and family life", "summary": "Privacy, home, correspondence, family life, surveillance, child custody, deportation affecting family."},
    {"article": "9", "title": "Article 9 — Freedom of thought, conscience and religion", "summary": "Religious freedom, manifestation of belief, conscientious objection."},
    {"article": "10", "title": "Article 10 — Freedom of expression", "summary": "Freedom of speech, press, defamation penalties, whistleblowing, access to information."},
    {"article": "11", "title": "Article 11 — Freedom of assembly and association", "summary": "Peaceful protests, trade unions, political parties, association dissolution."},
    {"article": "14", "title": "Article 14 — Prohibition of discrimination", "summary": "Discrimination in enjoyment of Convention rights based on sex, race, religion, status, etc."},
    {"article": "P1-1", "title": "Protocol 1, Article 1 — Protection of property", "summary": "Peaceful enjoyment of possessions, expropriation, unpaid judgment debts, compensation."},
]
ECHR_NAMES = [d["article"] for d in ECHR_ARTICLE_DEFS]


def stream_lexglue_ecthr(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_multilabel_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    pq_path = Path(hf_hub_download("coastalcph/lex_glue", "ecthr_a/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "lexglue")))
    table = pq.read_table(pq_path)

    idxs = list(range(table.num_rows))
    rng.shuffle(idxs)
    skipped = Counter()
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []

    for i in idxs:
        if len(tasks) >= quota:
            break
        lbl_idxs = list(table["labels"][i].as_py() or [])
        if not lbl_idxs or len(lbl_idxs) > 4:
            skipped["empty_or_many_labels"] += 1
            continue
        paras = [str(p).strip() for p in (table["text"][i].as_py() or []) if str(p).strip()]
        total_chars = sum(len(p) for p in paras)
        if len(paras) < 3 or total_chars < 1500 or total_chars > 65_000:
            skipped["length_out_of_range"] += 1
            continue
        tid = f"le_ecthr_{i:05d}"
        sg = f"lexglue:ecthr_a:train:{i}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg) or excl.match_prompt(paras[0]):
            skipped["seen_or_excluded"] += 1
            continue
        expected_arts = sorted({ECHR_NAMES[int(x)] for x in lbl_idxs if 0 <= int(x) < len(ECHR_NAMES)})
        if not expected_arts:
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "case_facts.txt").write_text("\n\n".join(paras) + "\n", encoding="utf-8")
        _save_json(ws / "echr_articles.json", ECHR_ARTICLE_DEFS)
        (ws / "README.md").write_text(
            f"# ECHR Legal Case Adjudication ({tid})\n\n"
            f"Read the {len(paras)} factual paragraphs in `case_facts.txt` and the 10 ECHR Convention Articles in `echr_articles.json`.\n"
            "Identify EVERY ECHR Article that was violated in this case and write `verdict.json` as:\n"
            "`{\"violated_articles\": [\"6\", \"P1-1\"]}` (using exact article IDs from `echr_articles.json`).\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init lexglue ecthr {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"row_idx": i, "expected": expected_arts, "valid_labels": ECHR_NAMES})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "lexglue:ecthr_article_adjudication",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_multilabel_py), str(oracle_file), "verdict.json", "violated_articles", "0.85"]),
            "prompt": (
                f"European Court of Human Rights legal adjudication ({tid}, {len(paras)} paragraphs): "
                "Read `README.md`, `echr_articles.json`, and `case_facts.txt`. Determine which ECHR Convention "
                "Articles were violated and write `verdict.json`."
            ),
            "tags": ["legal", "lexglue", "ecthr", "human-rights", "adjudication"],
            "packages": ["legal-contract-nda"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "lexglue_ecthr"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


UNFAIR_TOS_CATS: list[dict[str, str]] = [
    {"category": "Limitation of liability", "description": "Unfairly excludes or limits provider liability for damages, negligence, or breach."},
    {"category": "Unilateral termination", "description": "Allows provider to suspend or terminate service/account at will without cause or notice."},
    {"category": "Unilateral change", "description": "Allows provider to modify terms, pricing, or service unilaterally without consent."},
    {"category": "Content removal", "description": "Allows provider to remove/delete user content at sole discretion without justification."},
    {"category": "Contract by using", "description": "Deems mere browsing or continued use as binding acceptance of terms or amendments."},
    {"category": "Choice of law", "description": "Imposes foreign governing law depriving consumer of mandatory local protections."},
    {"category": "Jurisdiction", "description": "Restricts judicial venue exclusively to provider's home courts."},
    {"category": "Arbitration", "description": "Mandates binding private arbitration or waives right to court/class action."},
]
UNFAIR_TOS_NAMES = [c["category"] for c in UNFAIR_TOS_CATS]


def stream_lexglue_unfair_tos(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_tos_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    clauses_per_task: int = 8,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    pq_path = Path(hf_hub_download("coastalcph/lex_glue", "unfair_tos/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "lexglue")))
    table = pq.read_table(pq_path)

    unfair_rows: list[tuple[int, str, list[str]]] = []
    fair_rows: list[tuple[int, str, list[str]]] = []
    for i in range(table.num_rows):
        txt = str(table["text"][i].as_py() or "").strip()
        if len(txt) < 25:
            continue
        lbls = [UNFAIR_TOS_NAMES[int(x)] for x in (table["labels"][i].as_py() or []) if 0 <= int(x) < len(UNFAIR_TOS_NAMES)]
        if lbls:
            unfair_rows.append((i, txt, lbls))
        else:
            fair_rows.append((i, txt, []))
    rng.shuffle(unfair_rows)
    rng.shuffle(fair_rows)

    half = clauses_per_task // 2
    max_pkts = min(len(unfair_rows) // half, len(fair_rows) // (clauses_per_task - half))
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()

    for pi in range(max_pkts):
        if len(tasks) >= quota:
            break
        batch = unfair_rows[pi * half : (pi + 1) * half] + fair_rows[pi * (clauses_per_task - half) : (pi + 1) * (clauses_per_task - half)]
        rng.shuffle(batch)
        row_key = "_".join(str(r[0]) for r in batch)
        digest = hashlib.sha1(row_key.encode()).hexdigest()[:10]
        tid = f"le_utos_{digest}"
        sg = f"lexglue:unfair_tos:train:pkt:{digest}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg):
            skipped["seen_or_excluded"] += 1
            continue

        clauses_payload = []
        oracle_clauses = {}
        for ci, (ridx, txt, lbls) in enumerate(batch):
            cid = f"tos_{ci + 1:02d}"
            clauses_payload.append({"clause_id": cid, "text": txt})
            oracle_clauses[cid] = sorted(set(lbls))

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        _save_json(ws / "clauses.json", clauses_payload)
        _save_json(ws / "unfair_categories.json", UNFAIR_TOS_CATS)
        (ws / "README.md").write_text(
            f"# Terms-of-Service Unfair Clause Audit ({tid})\n\n"
            f"Audit all {len(clauses_payload)} consumer Terms-of-Service clauses in `clauses.json` against the 8 EU consumer-law "
            "unfairness categories in `unfair_categories.json`.\n"
            "Write `audit.json` as `{\"verdicts\": {\"tos_01\": [\"Unilateral change\"], \"tos_02\": []}}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init unfair tos {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"clauses": oracle_clauses, "categories": UNFAIR_TOS_NAMES})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "lexglue:unfair_tos_audit",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "medium",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_tos_py), str(oracle_file), "audit.json"]),
            "prompt": (
                f"Terms-of-Service unfair clause audit ({tid}, {len(clauses_payload)} clauses): "
                "Read `README.md`, `unfair_categories.json`, and `clauses.json`. Identify every applicable unfairness "
                "category for each clause (or `[]` if fair) and write `audit.json`."
            ),
            "tags": ["legal", "contract", "tos", "lexglue", "compliance"],
            "packages": ["legal-contract-nda"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "lexglue_unfair_tos"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


def stream_lexglue_casehold(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_casehold_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    cases_per_task: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    pq_path = Path(hf_hub_download("coastalcph/lex_glue", "case_hold/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "lexglue")))
    table = pq.read_table(pq_path)

    idxs = list(range(table.num_rows))
    rng.shuffle(idxs)
    skipped = Counter()
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []

    buf: list[tuple[int, str, list[str], int]] = []
    for i in idxs:
        if len(tasks) >= quota:
            break
        ctx = str(table["context"][i].as_py() or "").strip()
        ends = [str(e).strip() for e in (table["endings"][i].as_py() or [])]
        lbl = int(table["label"][i].as_py())
        if len(ctx) < 120 or len(ends) != 5 or not (0 <= lbl <= 4):
            continue
        buf.append((i, ctx, ends, lbl))
        if len(buf) < cases_per_task:
            continue
        batch = buf[:cases_per_task]
        buf = buf[cases_per_task:]
        rkey = "_".join(str(x[0]) for x in batch)
        digest = hashlib.sha1(rkey.encode()).hexdigest()[:10]
        tid = f"le_chold_{digest}"
        sg = f"lexglue:case_hold:train:pkt:{digest}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg):
            skipped["seen_or_excluded"] += 1
            continue

        briefs = []
        gold_map = {}
        for bi, (ridx, ctx_b, ends_b, lbl_b) in enumerate(batch):
            cid = f"case_{bi + 1}"
            briefs.append({"case_id": cid, "context": ctx_b, "candidate_holdings": ends_b})
            gold_map[cid] = lbl_b

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        _save_json(ws / "briefs.json", briefs)
        (ws / "README.md").write_text(
            f"# US Judicial Holding Verification Packet ({tid})\n\n"
            f"Inspect all {len(briefs)} judicial opinion excerpts in `briefs.json`. Each contains a `<HOLDING>` placeholder "
            "and 5 candidate holdings (indexed `0..4`).\n"
            "Write `holdings.json` as `{\"holdings\": {\"case_1\": 0, \"case_2\": 3, ...}}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init casehold {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"holdings": gold_map})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "lexglue:casehold_precedent",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_casehold_py), str(oracle_file), "holdings.json"]),
            "prompt": (
                f"US Judicial CaseHOLD legal precedent packet ({tid}, {len(briefs)} briefs): "
                "Read `README.md` and `briefs.json`, identify the exact legal holding index (`0..4`) for each brief, "
                "and write `holdings.json`."
            ),
            "tags": ["legal", "case-law", "casehold", "lexglue", "precedent"],
            "packages": ["legal-contract-nda"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "lexglue_casehold"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- 9. Legal/Scientific Evidence: HealthVer & PubMedQA


def stream_healthver_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_claim_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    claims_per_task: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download

    jl_path = Path(hf_hub_download("jpd459/healthver_resplit", "train.jsonl", repo_type="dataset", local_dir=str(hf_tmp / "healthver")))
    lbl_map = {"supports": "SUPPORT", "refutes": "REFUTE", "neutral": "NEUTRAL"}
    by_lbl: dict[str, list[dict[str, Any]]] = {"SUPPORT": [], "REFUTE": [], "NEUTRAL": []}
    all_ev: list[str] = []
    for idx, ln in enumerate(jl_path.read_text(encoding="utf-8").splitlines()):
        if not ln.strip():
            continue
        row = json.loads(ln)
        lbl = lbl_map.get(str(row.get("Label") or "").strip().lower())
        claim = str(row.get("Claim") or "").strip()
        ev = str(row.get("Evidence") or "").strip()
        if not lbl or len(claim) < 20 or len(ev) < 40:
            continue
        by_lbl[lbl].append({"idx": idx, "claim": claim, "evidence": ev, "label": lbl})
        all_ev.append(ev)

    for grp in by_lbl.values():
        rng.shuffle(grp)

    cursors = {"SUPPORT": 0, "REFUTE": 0, "NEUTRAL": 0}
    cycle = ["SUPPORT", "REFUTE", "NEUTRAL", "SUPPORT", "REFUTE"]
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()

    for pi in range(quota * 2):
        if len(tasks) >= quota:
            break
        chosen = []
        for ci in range(claims_per_task):
            lbl = cycle[(pi + ci) % len(cycle)]
            if cursors[lbl] < len(by_lbl[lbl]):
                chosen.append(by_lbl[lbl][cursors[lbl]])
                cursors[lbl] += 1
        if len(chosen) < claims_per_task:
            break
        cids_str = "_".join(str(c["idx"]) for c in chosen)
        digest = hashlib.sha1(cids_str.encode()).hexdigest()[:10]
        tid = f"le_hver_{digest}"
        sg = f"healthver:train:pkt:{cids_str}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg):
            skipped["seen_or_excluded"] += 1
            continue

        corpus_docs = []
        oracle_claims = {}
        claims_payload = []
        used_evs = set()
        for ci, item in enumerate(chosen):
            cid = f"hv_{item['idx']}"
            did = f"doc_{ci + 1:02d}"
            used_evs.add(item["evidence"])
            corpus_docs.append({"doc_id": did, "text": item["evidence"]})
            claims_payload.append({"claim_id": cid, "claim": item["claim"]})
            oracle_claims[cid] = {"label": item["label"], "doc_id": did}
        # Add 4 distractor medical passages
        for di in range(4):
            cand_ev = rng.choice(all_ev)
            if cand_ev not in used_evs:
                used_evs.add(cand_ev)
                corpus_docs.append({"doc_id": f"doc_{len(corpus_docs) + 1:02d}", "text": cand_ev})
        rng.shuffle(corpus_docs)

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        _save_json(ws / "claims.json", claims_payload)
        _save_json(ws / "evidence_corpus.json", corpus_docs)
        (ws / "README.md").write_text(
            f"# Biomedical Claim Verification Packet (HealthVer {tid})\n\n"
            f"Verify all {len(claims_payload)} medical claims in `claims.json` against the {len(corpus_docs)} evidence passages "
            "in `evidence_corpus.json`.\n"
            "Write `verdicts.json` as:\n"
            "`{\"verdicts\": [{\"claim_id\": \"hv_...\", \"label\": \"SUPPORT\"|\"REFUTE\"|\"NEUTRAL\", \"evidence_doc_id\": \"doc_01\"}]}` "
            "(for `NEUTRAL`, set `evidence_doc_id` to `\"\"` or the most relevant doc).\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init healthver {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"claims": oracle_claims, "require_doc_id": True, "neutral_labels": ["NEUTRAL"]})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "healthver:biomedical_evidence_synthesis",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "medium",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_claim_py), str(oracle_file), "verdicts.json"]),
            "prompt": (
                f"Biomedical claim verification (HealthVer {tid}, {len(claims_payload)} claims across {len(corpus_docs)} passages): "
                "Read `README.md`, `claims.json`, and `evidence_corpus.json`. Adjudicate each claim as `SUPPORT`, `REFUTE`, or "
                "`NEUTRAL` with the exact `evidence_doc_id`, and write `verdicts.json`."
            ),
            "tags": ["evidence", "healthver", "biomedical", "fact-verification", "citations"],
            "packages": ["research-evidence-synthesis"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "healthver_train"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


def stream_pubmedqa_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_claim_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    claims_per_task: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    by_lbl: dict[str, list[dict[str, Any]]] = {"YES": [], "NO": [], "MAYBE": []}
    # 1. Start with human-labeled pqa_labeled (1,000 high-quality items, 1 MB!)
    p_lab = Path(hf_hub_download("qiaojin/PubMedQA", "pqa_labeled/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "pubmedqa")))
    t_lab = pq.read_table(p_lab, columns=["pubid", "question", "context", "final_decision"])
    for i in range(t_lab.num_rows):
        dec = str(t_lab["final_decision"][i].as_py() or "").strip().upper()
        if dec not in by_lbl:
            continue
        pid = str(t_lab["pubid"][i].as_py())
        q = str(t_lab["question"][i].as_py() or "").strip()
        ctx = t_lab["context"][i].as_py() or {}
        ctxs = [str(x) for x in (ctx.get("contexts") or [])]
        labs = [str(x) for x in (ctx.get("labels") or [])]
        if not q or not ctxs:
            continue
        sections = [{"section": labs[j] if j < len(labs) else f"SEC_{j}", "text": ctxs[j]} for j in range(len(ctxs))]
        by_lbl[dec].append({"pubid": pid, "question": q, "sections": sections, "label": dec})

    # If we need more rows beyond pqa_labeled (e.g. future batches), also tap pqa_artificial!
    if sum(len(v) for v in by_lbl.values()) < quota * claims_per_task + 100:
        p_art = Path(hf_hub_download("qiaojin/PubMedQA", "pqa_artificial/train-00000-of-00001.parquet", repo_type="dataset", local_dir=str(hf_tmp / "pubmedqa")))
        t_art = pq.read_table(p_art, columns=["pubid", "question", "context", "final_decision"])
        a_idxs = list(range(t_art.num_rows))
        rng.shuffle(a_idxs)
        for i in a_idxs[: max(quota * claims_per_task * 3, 1200)]:
            dec = str(t_art["final_decision"][i].as_py() or "").strip().upper()
            if dec not in by_lbl:
                continue
            pid = str(t_art["pubid"][i].as_py())
            q = str(t_art["question"][i].as_py() or "").strip()
            ctx = t_art["context"][i].as_py() or {}
            ctxs = [str(x) for x in (ctx.get("contexts") or [])]
            labs = [str(x) for x in (ctx.get("labels") or [])]
            if not q or not ctxs:
                continue
            sections = [{"section": labs[j] if j < len(labs) else f"SEC_{j}", "text": ctxs[j]} for j in range(len(ctxs))]
            by_lbl[dec].append({"pubid": pid, "question": q, "sections": sections, "label": dec})

    for grp in by_lbl.values():
        rng.shuffle(grp)

    cursors = {"YES": 0, "NO": 0, "MAYBE": 0}
    cycle = ["YES", "NO", "YES", "NO", "MAYBE"]
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()

    for pi in range(quota * 3):
        if len(tasks) >= quota:
            break
        chosen = []
        for ci in range(claims_per_task):
            lbl = cycle[(pi + ci) % len(cycle)]
            if cursors[lbl] >= len(by_lbl[lbl]):
                lbl = "YES" if cursors["YES"] < len(by_lbl["YES"]) else ("NO" if cursors["NO"] < len(by_lbl["NO"]) else "")
            if lbl and cursors[lbl] < len(by_lbl[lbl]):
                chosen.append(by_lbl[lbl][cursors[lbl]])
                cursors[lbl] += 1
        if len(chosen) < claims_per_task:
            break
        pids_str = "_".join(c["pubid"] for c in chosen)
        digest = hashlib.sha1(pids_str.encode()).hexdigest()[:10]
        tid = f"le_pmed_{digest}"
        sg = f"pubmedqa:train:pkt:{pids_str}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg):
            skipped["seen_or_excluded"] += 1
            continue

        claims_payload = []
        abstracts_payload = []
        oracle_claims = {}
        for item in chosen:
            cid = f"pmid_{item['pubid']}"
            claims_payload.append({"claim_id": cid, "question": item["question"]})
            abstracts_payload.append({"doc_id": f"pmid_{item['pubid']}", "sections": item["sections"]})
            oracle_claims[cid] = {"label": item["label"], "doc_id": f"pmid_{item['pubid']}"}
        rng.shuffle(abstracts_payload)

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        _save_json(ws / "claims.json", claims_payload)
        _save_json(ws / "abstracts.json", abstracts_payload)
        (ws / "README.md").write_text(
            f"# Clinical Evidence Synthesis Packet (PubMedQA {tid})\n\n"
            f"Adjudicate all {len(claims_payload)} clinical research questions in `claims.json` against the structured PubMed "
            "abstracts in `abstracts.json`.\n"
            "Write `verdicts.json` as:\n"
            "`{\"verdicts\": [{\"claim_id\": \"pmid_...\", \"label\": \"YES\"|\"NO\"|\"MAYBE\", \"evidence_doc_id\": \"pmid_...\"}]}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init pubmedqa {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"claims": oracle_claims, "require_doc_id": True, "neutral_labels": []})

        tasks.append({
            "id": tid,
            "domain": "legal-evidence",
            "taskFamily": "pubmedqa:clinical_evidence_adjudication",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "medium",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_claim_py), str(oracle_file), "verdicts.json"]),
            "prompt": (
                f"Clinical evidence synthesis (PubMedQA {tid}, {len(claims_payload)} questions across structured PubMed abstracts): "
                "Read `README.md`, `claims.json`, and `abstracts.json`. Adjudicate each clinical question (`YES`, `NO`, or `MAYBE`) "
                "citing its exact `evidence_doc_id`, and write `verdicts.json`."
            ),
            "tags": ["evidence", "pubmedqa", "clinical", "scientific", "citations"],
            "packages": ["research-evidence-synthesis"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "pubmedqa_train"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- 10. Knowledge Operations: bdsaglam/musique & hotpotqa/hotpot_qa


def stream_musique_multihop(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_mh_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download

    jl_path = Path(hf_hub_download("bdsaglam/musique", "musique_ans_v1.0_train.jsonl", repo_type="dataset", local_dir=str(hf_tmp / "musique")))
    by_hop: dict[str, list[dict[str, Any]]] = defaultdict(list)
    skipped = Counter()

    with jl_path.open("r", encoding="utf-8") as fh:
        for ln in fh:
            if not ln.strip():
                continue
            row = json.loads(ln)
            if not row.get("answerable"):
                continue
            mid = str(row.get("id") or "").strip()
            q = str(row.get("question") or "").strip()
            ans = str(row.get("answer") or "").strip()
            paras = row.get("paragraphs") or []
            if not mid or not q or not ans or len(paras) < 4:
                continue
            hop_tag = mid.split("__", 1)[0] if "__" in mid else "2hop"
            by_hop[hop_tag].append(row)

    for grp in by_hop.values():
        rng.shuffle(grp)
    # Prioritize harder 3hop & 4hop alongside 2hop!
    hkeys = sorted(by_hop.keys(), reverse=True)
    pos = {k: 0 for k in hkeys}
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    hop_counts = Counter()

    while len(tasks) < quota:
        progressed = False
        for hk in hkeys:
            if len(tasks) >= quota:
                break
            while pos[hk] < len(by_hop[hk]):
                row = by_hop[hk][pos[hk]]
                pos[hk] += 1
                mid = str(row["id"])
                q = str(row["question"]).strip()
                digest = hashlib.sha1(mid.encode()).hexdigest()[:10]
                tid = f"ko_musique_{digest}"
                sg = f"musique:train:{mid}"
                if excl.match(tid, sg, mid) or seen.is_seen(tid, sg, mid) or excl.match_prompt(q):
                    skipped["seen_or_excluded"] += 1
                    continue

                paras = row["paragraphs"]
                supp_docs = []
                ws = ws_root / tid
                if ws.exists():
                    shutil.rmtree(ws)
                (ws / "docs").mkdir(parents=True, exist_ok=True)
                idx_rows = []
                for pi, p in enumerate(paras):
                    did = f"doc_{pi:02d}"
                    title = str(p.get("title") or did)
                    ptext = str(p.get("paragraph_text") or "")
                    (ws / "docs" / f"{did}.txt").write_text(f"# {title}\n\n{ptext}\n", encoding="utf-8")
                    idx_rows.append({"doc_id": did, "title": title, "file": f"docs/{did}.txt", "chars": len(ptext)})
                    if p.get("is_supporting"):
                        supp_docs.append(did)
                if not supp_docs:
                    # Also pull paragraph_support_idx from question_decomposition
                    for step in row.get("question_decomposition") or []:
                        si = step.get("paragraph_support_idx")
                        if isinstance(si, int) and 0 <= si < len(paras):
                            supp_docs.append(f"doc_{si:02d}")
                    supp_docs = sorted(set(supp_docs))
                if not supp_docs:
                    shutil.rmtree(ws)
                    skipped["no_support_docs"] += 1
                    continue

                _save_json(ws / "docs" / "index.json", idx_rows)
                (ws / "question.md").write_text(
                    f"# Multi-Hop Document Synthesis (MuSiQue {hk})\n\n"
                    f"## Question\n\n{q}\n\n"
                    f"## Corpus & Output Contract\n\n"
                    f"Search across the {len(paras)} documents indexed in `docs/index.json` (under `docs/`), "
                    "chain every intermediate reasoning hop carefully, and write `answer.json` as:\n"
                    "`{\"answer\": \"<exact concise answer>\", \"supporting_docs\": [\"doc_05\", \"doc_09\"]}`.\n",
                    encoding="utf-8",
                )
                broad._git_init_workspace(ws, f"init musique {tid}")

                answers = [str(row["answer"]).strip()] + [str(a).strip() for a in (row.get("answer_aliases") or []) if str(a).strip()]
                oracle_file = oracle_dir / f"{tid}.json"
                _save_json(oracle_file, {"id": mid, "answers": answers, "supporting_docs": supp_docs})

                tasks.append({
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": f"musique_multihop:{hk}",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_mh_py), str(oracle_file), "answer.json"]),
                    "prompt": (
                        f"Multi-hop multi-document synthesis (MuSiQue {hk}, {len(paras)} docs): Read `question.md` and "
                        "`docs/index.json`, resolve all intermediate hops across `docs/`, and write `answer.json` "
                        "containing both the exact `answer` and the cited `supporting_docs` IDs."
                    ),
                    "tags": ["knowledge-operations", "musique", "multi-hop", "citations", hk],
                    "packages": ["data-catalog-curation"],
                })
                ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": mid, "source": "musique_multihop"})
                hop_counts[hk] += 1
                progressed = True
                break
        if not progressed:
            break

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_hop": dict(hop_counts),
        "skipped": dict(skipped),
    }


def stream_hotpotqa_multihop(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_mh_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
    shard_idx: int = 0,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    fn = f"distractor/train-{shard_idx % 2:05d}-of-00002.parquet"
    pq_path = Path(hf_hub_download("hotpotqa/hotpot_qa", fn, repo_type="dataset", local_dir=str(hf_tmp / "hotpotqa")))
    table = pq.read_table(pq_path, columns=["id", "question", "answer", "type", "level", "supporting_facts", "context"])

    idxs = [i for i in range(table.num_rows) if str(table["level"][i].as_py() or "").lower() in ("hard", "medium")]
    rng.shuffle(idxs)
    skipped = Counter()
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    type_counts = Counter()

    for i in idxs:
        if len(tasks) >= quota:
            break
        hid = str(table["id"][i].as_py() or "").strip()
        q = str(table["question"][i].as_py() or "").strip()
        ans = str(table["answer"][i].as_py() or "").strip()
        qtype = str(table["type"][i].as_py() or "bridge").strip().lower()
        lvl = str(table["level"][i].as_py() or "medium").strip().lower()
        ctx = table["context"][i].as_py() or {}
        sf = table["supporting_facts"][i].as_py() or {}
        titles = list(ctx.get("title") or [])
        sents_list = list(ctx.get("sentences") or [])
        sf_titles = set(str(t) for t in (sf.get("title") or []))
        if not hid or not q or not ans or len(titles) < 4 or not sf_titles:
            continue
        tid = f"ko_hotpot_{hid[:10]}"
        sg = f"hotpotqa:train:{hid}"
        if excl.match(tid, sg, hid) or seen.is_seen(tid, sg, hid) or excl.match_prompt(q):
            skipped["seen_or_excluded"] += 1
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        (ws / "docs").mkdir(parents=True, exist_ok=True)
        idx_rows = []
        supp_docs = []
        for di, (title, sents) in enumerate(zip(titles, sents_list)):
            did = f"doc_{di:02d}"
            body = "\n".join(f"[{si}] {str(s).strip()}" for si, s in enumerate(sents or []))
            (ws / "docs" / f"{did}.txt").write_text(f"# {title}\n\n{body}\n", encoding="utf-8")
            idx_rows.append({"doc_id": did, "title": str(title), "file": f"docs/{did}.txt", "num_sentences": len(sents or [])})
            if str(title) in sf_titles:
                supp_docs.append(did)
        if not supp_docs:
            shutil.rmtree(ws)
            skipped["no_support_docs"] += 1
            continue

        _save_json(ws / "docs" / "index.json", idx_rows)
        (ws / "question.md").write_text(
            f"# Multi-Document Knowledge Synthesis (HotpotQA {qtype} / {lvl})\n\n"
            f"## Question\n\n{q}\n\n"
            f"## Corpus & Output Contract\n\n"
            f"Inspect the {len(titles)} articles indexed in `docs/index.json` (under `docs/`), verify supporting facts "
            "across articles, and write `answer.json` as:\n"
            "`{\"answer\": \"<exact concise answer>\", \"supporting_docs\": [\"doc_01\", \"doc_07\"]}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init hotpotqa {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": hid, "answers": [ans], "supporting_docs": sorted(set(supp_docs))})

        tasks.append({
            "id": tid,
            "domain": "knowledge-operations",
            "taskFamily": f"hotpotqa_multihop:{qtype}",
            "sourceGroup": sg,
            "split": "train",
            "difficulty": "hard" if lvl == "hard" else "medium",
            "sandbox": "git",
            "sourceDir": str(ws),
            "verifierCommand": shlex.join([sys.executable, str(verify_mh_py), str(oracle_file), "answer.json"]),
            "prompt": (
                f"Multi-document knowledge synthesis (HotpotQA {qtype}, {len(titles)} articles): "
                "Read `question.md` and `docs/index.json`, cross-reference the supporting articles under `docs/`, "
                "and write `answer.json` with exact `answer` and `supporting_docs` IDs."
            ),
            "tags": ["knowledge-operations", "hotpotqa", "multi-hop", "citations", qtype, lvl],
            "packages": ["data-catalog-curation"],
        })
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": hid, "source": "hotpotqa_multihop"})
        type_counts[qtype] += 1

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_type": dict(type_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- 11. Bonus: Procedural Mutated Game Arenas (All 20 Engine Families)


def stream_game_arenas_mutated(
    *,
    count: int,
    out_dir: Path,
    seed: int,
    excl: Any,
    seen: Any,
    worker_mode: str = "sim",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Generate fresh procedural mutated worlds across all 20 game-arena engine families via `world-generator.mjs`."""
    if count <= 0:
        return [], [], {"available": False, "emitted": 0}
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    verify_script = (REPO_ROOT / "applications" / "selfplay-arenas" / "core" / "verify-match.mjs").resolve()

    # Load ALL game-arenas holdout / sanity / generalization_holdout IDs fail-closed!
    held_world_ids: set[str] = set(excl.ids)
    ga_tasks_dir = REPO_ROOT / "domains" / "game-arenas" / "tasks"
    for fname in ("holdout.json", "generalization_holdout.json", "sanity.json"):
        fp = ga_tasks_dir / fname
        if fp.is_file():
            for item in json.loads(fp.read_text(encoding="utf-8")):
                if not isinstance(item, dict):
                    continue
                for tok in (
                    item.get("id"),
                    item.get("sourceGroup"),
                    (item.get("metadata") or {}).get("worldId"),
                    *((item.get("metadata") or {}).get("worldIds") or []),
                ):
                    if tok:
                        held_world_ids.add(str(tok))
                        held_world_ids.add(str(tok).split("@mut:")[0])

    excl_file = out_dir / "_exclusions.json"
    _save_json(excl_file, {"excluded": sorted(held_world_ids)})

    js_code = r"""
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENGINE_FAMILIES } from './applications/selfplay-arenas/core/registry.mjs';
import { generateNovelBatch, renderApiReferenceMarkdown, renderEngineContractDts } from './applications/selfplay-arenas/core/world-generator.mjs';

const outDir = resolve(process.argv[1]);
const count = Number(process.argv[2] || 100);
const seed = Number(process.argv[3] || 20261229);
const workerMode = process.argv[4] || 'sim';
const verifyScript = resolve(process.argv[5]);
const exclPayload = JSON.parse(readFileSync(process.argv[6], 'utf8') || '{}');
const excluded = new Set(exclPayload.excluded || []);

const filteredEngines = ENGINE_FAMILIES.map((engine) => ({
  ...engine,
  WORLDS: (engine.WORLDS || []).filter((world) => {
    if ((world.split || 'train') !== 'train') return false;
    if (excluded.has(world.id) || excluded.has(`game-arena:${world.id}`) || excluded.has(`${engine.FAMILY_ID}:${world.id}`)) return false;
    return true;
  }),
})).filter((e) => e.WORLDS.length > 0);

const batch = generateNovelBatch(filteredEngines, count, seed, { intensities: ['medium', 'hard'] });
const FAMILY_PACKAGES = {
  'grand-strategy-hex': ['spatial-grand-strategy', 'swarm-delegation'],
  'guild-markets': ['market-and-colony-economy', 'swarm-delegation'],
  'fleet-armada': ['spatial-grand-strategy', 'swarm-delegation'],
  'colony-frontier': ['market-and-colony-economy', 'swarm-delegation'],
  'syndicate-espionage': ['stealth-and-info-warfare', 'swarm-delegation'],
  'dungeon-lords': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'ecological-dominion': ['market-and-colony-economy', 'swarm-delegation'],
  'maritime-archipelago': ['spatial-grand-strategy', 'swarm-delegation'],
  'cyber-grid-wars': ['stealth-and-info-warfare', 'swarm-delegation'],
  'civic-chronicle': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'rail-barons': ['market-and-colony-economy', 'swarm-delegation'],
  'arcane-conclave': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'orbital-megastructure': ['spatial-grand-strategy', 'swarm-delegation'],
  'nomad-steppe': ['spatial-grand-strategy', 'swarm-delegation'],
  'bio-lab-crisis': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'causal-alchemy-lab': ['market-and-colony-economy', 'swarm-delegation'],
  'forensic-syndicate': ['stealth-and-info-warfare', 'swarm-delegation'],
  'oracle-exchange': ['market-and-colony-economy', 'swarm-delegation'],
  'byzantine-mesh': ['stealth-and-info-warfare', 'swarm-delegation'],
  'treaty-tribunal': ['asymmetric-coalition-politics', 'swarm-delegation'],
};

const specs = [];
for (const entry of batch) {
  const { family, engine, world, baseWorldId } = entry;
  const targetFaction = world.factions[0];
  const wsDir = join(outDir, 'workspaces', world.id);
  const worldFile = join(outDir, 'worlds', `${world.id}.json`);
  mkdirSync(wsDir, { recursive: true });
  mkdirSync(join(outDir, 'worlds'), { recursive: true });
  writeFileSync(worldFile, JSON.stringify({ family, world }, null, 2) + '\n', 'utf8');
  const weakBase = engine.baselineCodebase(world, targetFaction.id, 'weak_baseline');
  const brief = [
    `# ${world.title} (${world.id})`,
    '',
    `- **Engine Family**: ${engine.FAMILY_META.title} (\`${family}\` · ${engine.FAMILY_META.genre})`,
    `- **Your Faction**: **${targetFaction.name}** (\`${targetFaction.id}\`) — *${targetFaction.personality}*`,
    `- **Objective**: ${world.objective}`,
    `- **Match Length**: ${world.maxTicks} ticks`,
    `- **Specialist Worker Roles**: ${(engine.FAMILY_META.roles || []).join(', ')}`,
    '',
    '## World Lore',
    world.story,
    '',
    '## Your Task',
    'Read `types.d.ts`, `API_REFERENCE.md`, `doctrine.ts`, and `worker_directives.json`. Upgrade `doctrine.ts` and author concise conditional `worker_directives.json` playbooks (<360 chars per role) so your faction beats `weak_baseline` and outperforms rivals.',
    '',
    'Verify anytime by running:',
    '```sh',
    `node ${verifyScript} --world ${world.id} --world-file ${worldFile} --workspace . --worker ${workerMode}`,
    '```',
  ].join('\n');
  writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n', 'utf8');
  writeFileSync(join(wsDir, 'API_REFERENCE.md'), renderApiReferenceMarkdown(engine, world).trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'types.d.ts'), renderEngineContractDts(engine, world).trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'doctrine.ts'), weakBase.doctrine.trim() + '\n', 'utf8');
  writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(weakBase.directives || {}, null, 2) + '\n', 'utf8');
  writeFileSync(join(wsDir, 'strategy.md'), (weakBase.strategy || `# Strategy for ${world.title}\n`) + '\n', 'utf8');
  specs.push({
    id: `game-arena:${world.id}`,
    domain: 'game-arenas',
    taskFamily: family,
    sourceGroup: `${family}:${world.id}`,
    split: 'train',
    sourceDir: wsDir,
    packages: FAMILY_PACKAGES[family] || ['swarm-delegation'],
    tags: [family, 'multi-agent', 'self-play', 'weak-model-delegation', 'mutated'],
    capabilities: ['diagnose-match-replay', 'evolve-faction-doctrine', 'direct-weak-worker-swarm', 'verify-doctrine-in-match'],
    sandbox: 'git',
    verifierCommand: ['node', verifyScript, '--world', world.id, '--world-file', worldFile, '--workspace', '.', '--worker', workerMode],
    prompt: `You are the Commander Architect for ${targetFaction.name} in "${world.title}" (${engine.FAMILY_META.title}). Read BRIEF.md, types.d.ts, API_REFERENCE.md, doctrine.ts, and worker_directives.json. Run the match verifier to diagnose why weak_baseline loses, then upgrade doctrine.ts and worker_directives.json (<360 chars per role) to win: ${world.objective}. Re-run the verifier until ok=true.`,
    metadata: {
      worldId: world.id,
      baseWorldId,
      worldFile,
      mutated: true,
      title: world.title,
      family,
      factionId: targetFaction.id,
      factionCount: world.factions.length,
      maxTicks: world.maxTicks,
    },
  });
}
process.stdout.write(JSON.stringify(specs));
"""
    node_bin = shutil.which("node") or "node"
    proc = subprocess.run(
        [node_bin, "--input-type=module", "-e", js_code, str(out_dir), str(count), str(seed), worker_mode, str(verify_script), str(excl_file)],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=90,
        check=True,
    )
    raw_specs = json.loads(proc.stdout or "[]")
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    fam_counts = Counter()
    for sp in raw_specs:
        tid = str(sp["id"])
        sg = str(sp["sourceGroup"])
        bwid = str((sp.get("metadata") or {}).get("baseWorldId") or "")
        if any(t in held_world_ids for t in (tid, sg, bwid, f"game-arena:{bwid}" if bwid else "")):
            continue
        if seen.is_seen(tid, sg):
            continue
        broad._git_init_workspace(Path(sp["sourceDir"]), f"init mutated game arena {tid}")
        tasks.append(sp)
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "game_arenas_mutated"})
        fam_counts[str(sp["taskFamily"])] += 1

    _save_json(out_dir / "tasks.json", tasks)
    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "distinct_families": len(fam_counts),
        "by_family": dict(fam_counts),
        "tasks_path": str(out_dir / "tasks.json"),
    }
