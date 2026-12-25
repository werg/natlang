#!/usr/bin/env python3
"""Materialize the Public 10x Externalization Benchmark Suite with strict zero test leakage.

Produces strictly held-out `DomainTaskSpec` JSON manifests under `--out-dir` across 6 iconic
public benchmarks (3 Coding + 3 Knowledge Work) with all real official verifiers, tests, gold
SQL queries, read-only SQLite databases, and answer keys isolated strictly OUTSIDE every agent
workspace under `<out-dir>/_oracle/`:

Coding (domain `software-engineering`):
  1. `terminal_bench_2_1` (`harborframework/terminal-bench-2.1`, Docker `natlang-swe-py312:v4`)
  2. `bigcodebench_hard` (`bigcode/bigcodebench-hard` `v0.1.3`, Git sandbox)
  3. `aider_polyglot` (`DCAgent2/aider_polyglot`, Python / JS / C++ in Docker `natlang-swe-py312:v4`)

Knowledge Work:
  4. `bird_sql_dev` (`birdsql/bird_sql_dev_20251106` + local `bird-sqlite/dev_20240627/dev_databases`,
     domain `data-analytics`, Git sandbox, exact BIRD Execution Accuracy EX verifier)
  5. `oolong_synth_test` (`oolongbench/oolong-synth` `test-*.parquet` ONLY, domain `knowledge-operations`,
     Git sandbox, official OOLONG answer normalizer & scorer)
  6. `contractnli_scifact_test` (`vendor/datasets/contract-nli-20261004/data/test.json` +
     `vendor/datasets/scifact-20261004/data/claims_dev.jsonl`, domain `legal-evidence`, Git sandbox,
     reusing `scripts/neuralese_data/ingest_broad_domains.py`)

Also writes `--exclusions-out` (default `training/public-10x-benchmark-exclusions.json`) which
`scripts/ingest_evolve_tasks.py:load_held_exclusions()` automatically merges into every training
pipeline's fail-closed exclusion set.
"""
from __future__ import annotations

import argparse
import ast
import datetime as dt
import importlib.util
import json
import os
import random
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import time
import tomllib
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "training" / "neuralese"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import ingest_broad_domains as broad  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402

ALL_SUITES = (
    "terminal_bench_2_1",
    "bigcodebench_hard",
    "aider_polyglot",
    "bird_sql_dev",
    "oolong_synth_test",
    "contractnli_scifact_test",
)
CODING_SUITES = ("terminal_bench_2_1", "bigcodebench_hard", "aider_polyglot")
KNOWLEDGE_SUITES = ("bird_sql_dev", "oolong_synth_test", "contractnli_scifact_test")


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _utc_timestamp() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _default_out_dir() -> Path:
    try:
        from natlang_neuralese.common import paths as nl_paths  # type: ignore

        return nl_paths.resolve("data_nvme", "public-10x-benchmark-20261220")
    except Exception:
        return REPO_ROOT / "tmp" / "public-10x-benchmark"


# --------------------------------------------------------------------------- External Oracle Verifier Writers


VERIFY_BIGCODEBENCH_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for BigCodeBench-Hard unittest suites."""
import json
import os
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
solution_path = Path(sys.argv[2]).resolve()
timeout_s = float(sys.argv[3]) if len(sys.argv) > 3 else 30.0

if not solution_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {solution_path}"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
test_code = str(oracle["test"])
entry_point = str(oracle.get("entry_point") or "task_func")
sol_code = solution_path.read_text(encoding="utf-8")

runner_code = textwrap.dedent("""
import json
import os
import sys
import traceback
import unittest
from pathlib import Path

sol_path = Path(sys.argv[1])
test_path = Path(sys.argv[2])
entry_point = sys.argv[3]

ns = {"__name__": "__main__", "__file__": str(sol_path)}
try:
    exec(compile(sol_path.read_text(encoding="utf-8"), str(sol_path), "exec"), ns)
except Exception as exc:
    print(json.dumps({"passed": False, "stage": "import_solution", "error": f"{type(exc).__name__}: {exc}"}))
    sys.exit(1)

if entry_point not in ns or not callable(ns[entry_point]):
    print(json.dumps({"passed": False, "stage": "entry_point", "error": f"missing callable {entry_point}"}))
    sys.exit(1)

test_ns = dict(ns)
test_ns["__name__"] = "bigcodebench_test"
test_ns["__file__"] = str(test_path)
try:
    exec(compile(test_path.read_text(encoding="utf-8"), str(test_path), "exec"), test_ns)
except Exception as exc:
    print(json.dumps({"passed": False, "stage": "load_tests", "error": f"{type(exc).__name__}: {exc}"}))
    sys.exit(1)

loader = unittest.TestLoader()
suite = unittest.TestSuite()
for val in list(test_ns.values()):
    if isinstance(val, type) and issubclass(val, unittest.TestCase) and val is not unittest.TestCase:
        suite.addTests(loader.loadTestsFromTestCase(val))

import io
buf = io.StringIO()
runner = unittest.TextTestRunner(stream=buf, verbosity=1)
result = runner.run(suite)
passed = result.testsRun > 0 and result.wasSuccessful()
payload = {
    "passed": passed,
    "tests_run": result.testsRun,
    "failures": len(result.failures),
    "errors": len(result.errors),
    "skipped": len(result.skipped),
}
if not passed:
    details = []
    for tc, tb in (result.failures + result.errors)[:3]:
        details.append(f"{tc}: {tb.strip()[-500:]}")
    payload["details"] = details
print(json.dumps(payload, ensure_ascii=False))
sys.exit(0 if passed else 1)
""").strip() + "\n"

with tempfile.TemporaryDirectory(prefix="bcb_verify_") as td:
    td_path = Path(td)
    work_dir = td_path / "work"
    work_dir.mkdir()
    sol_copy = td_path / "solution.py"
    test_file = td_path / "test_suite.py"
    runner_file = td_path / "run_tests.py"
    sol_copy.write_text(sol_code, encoding="utf-8")
    test_file.write_text(test_code, encoding="utf-8")
    runner_file.write_text(runner_code, encoding="utf-8")

    env = dict(os.environ)
    env["MPLBACKEND"] = "Agg"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    try:
        proc = subprocess.run(
            [sys.executable, str(runner_file), str(sol_copy), str(test_file), entry_point],
            cwd=str(work_dir),
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        print(json.dumps({"passed": False, "error": f"unittest timeout after {timeout_s}s"}))
        sys.exit(1)

    out_lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    parsed = None
    for ln in reversed(out_lines):
        if ln.startswith("{") and ln.endswith("}"):
            try:
                parsed = json.loads(ln)
                break
            except Exception:
                pass
    if parsed is None:
        parsed = {
            "passed": False,
            "error": (proc.stderr or proc.stdout or f"exit {proc.returncode}")[-600:],
            "returncode": proc.returncode,
        }
    print(json.dumps(parsed, ensure_ascii=False))
    sys.exit(0 if (proc.returncode == 0 and parsed.get("passed")) else 1)
'''


VERIFY_BIRD_EX_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for official BIRD Execution Accuracy (EX).

Runs BOTH the agent's SQL (`answer.sql`) AND the official gold SQL against the
read-only SQLite database, checking exact BIRD EX with:
  - numeric float tolerance `1e-4`
  - NULL handling
  - ORDER BY sensitivity ONLY when gold SQL contains `ORDER BY`
  - multiset/set row equality (plus consistent column-order permutation check)
"""
import itertools
import json
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path

FLOAT_TOL = 1e-4


def clean_sql_text(raw: str) -> str:
    txt = str(raw or "").strip()
    if txt.startswith("```"):
        lines = [ln for ln in txt.splitlines() if not ln.strip().startswith("```")]
        txt = "\n".join(lines).strip()
    txt = re.sub(r"(?m)^\s*--.*$", "", txt)
    txt = re.sub(r"/\*.*?\*/", "", txt, flags=re.S).strip().rstrip(";").strip()
    return txt


def norm_cell(val):
    if val is None:
        return ("N", None)
    if isinstance(val, bool):
        return ("F", float(int(val)))
    if isinstance(val, (int, float)):
        f = float(val)
        if not math.isfinite(f):
            return ("S", str(val))
        return ("F", f)
    if isinstance(val, bytes):
        return ("B", val.hex())
    s = str(val).strip()
    if re.fullmatch(r"-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", s):
        try:
            f = float(s)
            if math.isfinite(f):
                return ("F", f)
        except Exception:
            pass
    return ("S", s)


def cells_equal(a, b, tol: float = FLOAT_TOL) -> bool:
    if a[0] != b[0]:
        return False
    if a[0] == "F":
        return abs(a[1] - b[1]) <= tol
    return a[1] == b[1]


def rows_equal(r1, r2, tol: float = FLOAT_TOL) -> bool:
    if len(r1) != len(r2):
        return False
    return all(cells_equal(c1, c2, tol=tol) for c1, c2 in zip(r1, r2))


def row_sort_key(row):
    out = []
    for kind, val in row:
        if kind == "N":
            out.append((0, 0.0, ""))
        elif kind == "F":
            out.append((1, round(val, 4), ""))
        else:
            out.append((2, 0.0, str(val)))
    return tuple(out)


def _match_unordered(gold_rows, pred_rows, tol: float = FLOAT_TOL) -> bool:
    if len(gold_rows) != len(pred_rows):
        return False
    if not gold_rows:
        return True
    # Fast exact quantized Counter check
    def qcell(c):
        return (c[0], round(c[1], 4)) if c[0] == "F" else c

    g_cnt = Counter(tuple(qcell(c) for c in r) for r in gold_rows)
    p_cnt = Counter(tuple(qcell(c) for c in r) for r in pred_rows)
    if g_cnt == p_cnt:
        return True

    # Tolerance-aware matching: group by exact non-numeric signature, then match numeric rows.
    def sig(row):
        return tuple(c if c[0] != "F" else ("F", None) for c in row)

    g_groups = {}
    p_groups = {}
    for r in gold_rows:
        g_groups.setdefault(sig(r), []).append(r)
    for r in pred_rows:
        p_groups.setdefault(sig(r), []).append(r)
    if set(g_groups.keys()) != set(p_groups.keys()):
        return False
    for s_key, g_list in g_groups.items():
        p_list = p_groups[s_key]
        if len(g_list) != len(p_list):
            return False
        g_sorted = sorted(g_list, key=row_sort_key)
        p_sorted = sorted(p_list, key=row_sort_key)
        if all(rows_equal(gr, pr, tol=tol) for gr, pr in zip(g_sorted, p_sorted)):
            continue
        # Fallback greedy bipartite match within small buckets for boundary floats.
        if len(g_list) > 256:
            return False
        used = [False] * len(p_list)
        for gr in g_list:
            matched = False
            for idx, pr in enumerate(p_list):
                if not used[idx] and rows_equal(gr, pr, tol=tol):
                    used[idx] = True
                    matched = True
                    break
            if not matched:
                return False
    return True


def _dedup_rows(rows, tol: float = FLOAT_TOL):
    unique = []
    for r in rows:
        if not any(rows_equal(r, u, tol=tol) for u in unique):
            unique.append(r)
    return unique


def compare_result_sets(gold_raw, pred_raw, *, ordered: bool, tol: float = FLOAT_TOL) -> tuple[bool, str]:
    gold = [tuple(norm_cell(c) for c in row) for row in gold_raw]
    pred = [tuple(norm_cell(c) for c in row) for row in pred_raw]

    if not gold and not pred:
        return True, "both_empty"
    if not gold or not pred:
        return False, "empty_mismatch"

    g_ncols = len(gold[0])
    p_ncols = len(pred[0])
    if g_ncols != p_ncols:
        return False, f"column_count_mismatch:{g_ncols}!={p_ncols}"

    def _matches(g_rows, p_rows) -> tuple[bool, str]:
        if ordered:
            if len(g_rows) == len(p_rows) and all(rows_equal(a, b, tol=tol) for a, b in zip(g_rows, p_rows)):
                return True, "exact_ordered"
            return False, "ordered_mismatch"
        if _match_unordered(g_rows, p_rows, tol=tol):
            return True, "exact_multiset"
        # Official BIRD EX uses set equality when distinct row sets match without ORDER BY.
        if len(g_rows) <= 500 and len(p_rows) <= 500:
            g_set = _dedup_rows(g_rows, tol=tol)
            p_set = _dedup_rows(p_rows, tol=tol)
            if _match_unordered(g_set, p_set, tol=tol):
                return True, "exact_set"
        return False, "unordered_mismatch"

    ok, mode = _matches(gold, pred)
    if ok:
        return True, mode

    # Consistent column-order permutation check (only when 2 <= ncols <= 6 and same permutation fits all rows).
    if 2 <= g_ncols <= 6 and (len(gold) == len(pred) or not ordered):
        for perm in itertools.permutations(range(g_ncols)):
            if perm == tuple(range(g_ncols)):
                continue
            permuted_pred = [tuple(row[i] for i in perm) for row in pred]
            pok, pmode = _matches(gold, permuted_pred)
            if pok:
                return True, f"{pmode}_col_permuted"

    return False, mode


def exec_ro(db_path: Path, sql: str, timeout_s: float = 15.0):
    deadline = time.monotonic() + timeout_s
    conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
    conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10000)
    try:
        return conn.execute(sql).fetchall()
    finally:
        conn.close()


def main() -> int:
    oracle_path = Path(sys.argv[1]).resolve()
    sql_path = Path(sys.argv[2]).resolve()
    db_path = Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else Path("database.sqlite").resolve()

    if not sql_path.is_file():
        print(json.dumps({"passed": False, "error": f"missing {sql_path}"}))
        return 1
    if not db_path.exists():
        print(json.dumps({"passed": False, "error": f"missing database {db_path}"}))
        return 1

    pred_sql = clean_sql_text(sql_path.read_text(encoding="utf-8"))
    if not pred_sql:
        print(json.dumps({"passed": False, "error": "empty answer.sql"}))
        return 1
    if not re.match(r"^(SELECT|WITH)\b", pred_sql, flags=re.I):
        print(json.dumps({"passed": False, "error": "only read-only SELECT/WITH queries are allowed"}))
        return 1
    if ";" in pred_sql:
        print(json.dumps({"passed": False, "error": "multiple SQL statements are not allowed"}))
        return 1

    oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
    gold_sql = clean_sql_text(oracle["gold_sql"])
    ordered = bool(oracle.get("ordered", bool(re.search(r"\bORDER\s+BY\b", gold_sql, flags=re.I))))

    try:
        gold_rows = exec_ro(db_path, gold_sql, timeout_s=20.0)
    except Exception as exc:
        print(json.dumps({"passed": False, "error": f"gold SQL execution error: {exc}"}))
        return 1

    try:
        pred_rows = exec_ro(db_path, pred_sql, timeout_s=15.0)
    except Exception as exc:
        print(json.dumps({"passed": False, "error": f"SQL execution error: {exc}"}))
        return 1

    passed, mode = compare_result_sets(gold_rows, pred_rows, ordered=ordered, tol=FLOAT_TOL)
    report = {
        "passed": passed,
        "match_mode": mode,
        "ordered": ordered,
        "gold_row_count": len(gold_rows),
        "pred_row_count": len(pred_rows),
    }
    if not passed:
        report["gold_preview"] = [list(r) for r in gold_rows[:3]]
        report["pred_preview"] = [list(r) for r in pred_rows[:3]]
    print(json.dumps(report, ensure_ascii=False, default=str))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
'''


VERIFY_OOLONG_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for official OOLONG-Synth tasks."""
import ast
import datetime
import json
import math
import re
import sys
from pathlib import Path

MONTH_NAMES = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def strip_prediction_wrapper(raw: str) -> str:
    txt = str(raw or "").strip()
    if not txt:
        return ""
    # Strip markdown code fences if present.
    if txt.startswith("```"):
        lines = [ln for ln in txt.splitlines() if not ln.strip().startswith("```")]
        txt = "\n".join(lines).strip()
    # If multi-line, prefer explicit Label:/Answer:/User:/Date: line, else last non-empty line.
    lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]
    if not lines:
        return ""
    chosen = lines[-1]
    for ln in reversed(lines):
        if re.match(r"^(?:final\s+answer|answer|label|user|date|result)\s*:", ln, flags=re.I):
            chosen = ln
            break
    chosen = re.sub(r"^(?:final\s+answer|answer|label|user|date|result)\s*:\s*", "", chosen, flags=re.I).strip()
    chosen = chosen.strip("*`\"' ")
    chosen = chosen.rstrip(".")
    return norm_ws(chosen)


def parse_gold_oolong(raw_answer: str, answer_type: str):
    text = str(raw_answer or "").strip()
    if not text:
        return None
    m_date = re.fullmatch(r"\[datetime\.date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)\]", text)
    if m_date:
        y, m, d = int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3))
        return datetime.date(y, m, d)
    try:
        parsed = ast.literal_eval(text)
    except Exception:
        parsed = text
    if isinstance(parsed, list):
        if not parsed:
            return None
        val = parsed[0] if len(parsed) == 1 else parsed
    else:
        val = parsed
    return val


def parse_date_string(s: str):
    s = norm_ws(s).replace(",", " ")
    s = norm_ws(s)
    # YYYY-MM-DD or YYYY/MM/DD
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
    if m:
        try:
            return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None
    # MM/DD/YYYY or MM-DD-YYYY
    m = re.fullmatch(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", s)
    if m:
        try:
            return datetime.date(int(m.group(3)), int(m.group(1)), int(m.group(2)))
        except ValueError:
            return None
    # Month DD YYYY (e.g. Jan 05 2023 or January 5 2023)
    m = re.fullmatch(r"([A-Za-z]+)\.?\s+(\d{1,2})\s+(\d{4})", s)
    if m and m.group(1).lower() in MONTH_NAMES:
        try:
            return datetime.date(int(m.group(3)), MONTH_NAMES[m.group(1).lower()], int(m.group(2)))
        except ValueError:
            return None
    # DD Month YYYY
    m = re.fullmatch(r"(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})", s)
    if m and m.group(2).lower() in MONTH_NAMES:
        try:
            return datetime.date(int(m.group(3)), MONTH_NAMES[m.group(2).lower()], int(m.group(1)))
        except ValueError:
            return None
    return None


def parse_month_year(s: str):
    s = norm_ws(s).replace(",", " ")
    s = norm_ws(s)
    m = re.fullmatch(r"([A-Za-z]+)\.?\s+(\d{4})", s)
    if m and m.group(1).lower() in MONTH_NAMES:
        return (int(m.group(2)), MONTH_NAMES[m.group(1).lower()])
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})", s)
    if m:
        return (int(m.group(1)), int(m.group(2)))
    m = re.fullmatch(r"(\d{1,2})[-/](\d{4})", s)
    if m:
        return (int(m.group(2)), int(m.group(1)))
    return None


def parse_number(s: str):
    cleaned = norm_ws(s).replace(",", "")
    if re.fullmatch(r"-?\d+(?:\.\d+)?", cleaned):
        return float(cleaned)
    m = re.search(r"-?\d+(?:\.\d+)?", cleaned)
    if m and len(cleaned) <= 40:
        return float(m.group(0))
    return None


def score_oolong_prediction(pred_raw: str, gold_raw: str, answer_type: str) -> tuple[bool, dict]:
    atype = str(answer_type or "").strip()
    pred_clean = strip_prediction_wrapper(pred_raw)
    gold_val = parse_gold_oolong(gold_raw, atype)
    if not pred_clean or gold_val is None:
        return False, {"answer_type": atype, "pred": pred_clean, "gold": str(gold_val)}

    if atype == "ANSWER_TYPE.NUMERIC":
        g_num = float(gold_val) if isinstance(gold_val, (int, float)) else parse_number(str(gold_val))
        p_num = parse_number(pred_clean)
        ok = g_num is not None and p_num is not None and math.isclose(p_num, g_num, rel_tol=1e-6, abs_tol=1e-4)
        return ok, {"answer_type": atype, "pred": p_num, "gold": g_num}

    if atype == "ANSWER_TYPE.DATE":
        g_date = gold_val if isinstance(gold_val, datetime.date) else parse_date_string(str(gold_val))
        p_date = parse_date_string(pred_clean)
        if g_date is not None and p_date is not None:
            return g_date == p_date, {"answer_type": atype, "pred": p_date.isoformat(), "gold": g_date.isoformat()}
        return pred_clean.lower() == norm_ws(str(gold_val)).lower(), {
            "answer_type": atype, "pred": pred_clean, "gold": str(gold_val)
        }

    if atype == "ANSWER_TYPE.MONTH_YEAR":
        g_my = parse_month_year(str(gold_val))
        p_my = parse_month_year(pred_clean)
        if g_my is not None and p_my is not None:
            return g_my == p_my, {"answer_type": atype, "pred": p_my, "gold": g_my}
        return pred_clean.lower() == norm_ws(str(gold_val)).lower(), {
            "answer_type": atype, "pred": pred_clean, "gold": str(gold_val)
        }

    if atype == "ANSWER_TYPE.USER":
        g_list = gold_val if isinstance(gold_val, list) else [gold_val]
        g_set = {norm_ws(str(x)).lstrip("@").lower() for x in g_list if str(x).strip()}
        # Handle comma-separated or list-formatted user predictions
        try:
            maybe_list = ast.literal_eval(pred_clean)
            p_items = maybe_list if isinstance(maybe_list, list) else [pred_clean]
        except Exception:
            p_items = [x.strip() for x in re.split(r"[,;]+", pred_clean) if x.strip()] if len(g_set) > 1 else [pred_clean]
        p_set = {norm_ws(str(x)).lstrip("@").lower() for x in p_items if str(x).strip()}
        return p_set == g_set, {"answer_type": atype, "pred": sorted(p_set), "gold": sorted(g_set)}

    # ANSWER_TYPE.LABEL, ANSWER_TYPE.COMPARISON, or fallback
    def _norm_label(v: str) -> str:
        s = norm_ws(str(v)).lower().strip("\"'` ")
        s = re.sub(r"^(?:label|comparison|answer)\s*:\s*", "", s).strip()
        return s

    if atype == "ANSWER_TYPE.COMPARISON":
        _canonical = {
            "more common than": "more_common",
            "more common": "more_common",
            "less common than": "less_common",
            "less common": "less_common",
            "same frequency as": "same_frequency",
            "the same frequency as": "same_frequency",
            "the same frequency": "same_frequency",
            "same frequency": "same_frequency",
        }
        _phrases = (
            "more common than",
            "less common than",
            "the same frequency as",
            "same frequency as",
            "the same frequency",
            "same frequency",
            "more common",
            "less common",
        )
        _neg_prefix_re = re.compile(
            r"(?:(?:^|\b)(?:not|no|never|neither|nor)|n't)\s+(?:(?:have|has|had|be|is|are|was|were|appear|occur|show)\s+)?(?:the\s+)?$"
        )

        def _extract_comparison(v: str) -> tuple[str, str | None, bool]:
            s = _norm_label(v).rstrip(".")
            matched_polarities: dict[str, str] = {}
            for phrase in _phrases:
                for m in re.finditer(rf"\b{re.escape(phrase)}\b", s):
                    if _neg_prefix_re.search(s[:m.start()]):
                        continue
                    pol = _canonical[phrase]
                    if pol not in matched_polarities:
                        norm_phrase = "same frequency as" if phrase == "the same frequency as" else phrase
                        matched_polarities[pol] = norm_phrase
            if len(matched_polarities) == 1:
                pol, norm_phrase = next(iter(matched_polarities.items()))
                return norm_phrase, pol, False
            if len(matched_polarities) > 1:
                return s, None, True
            return s, None, False

        g_list = gold_val if isinstance(gold_val, list) else [gold_val]
        g_norm, g_pol, _ = _extract_comparison(str(g_list[0])) if g_list else ("", None, False)
        p_norm, p_pol, p_ambig = _extract_comparison(pred_clean)
        ok = (not p_ambig) and (
            (p_pol is not None and g_pol is not None and p_pol == g_pol)
            or (p_pol is None and g_pol is None and p_norm == g_norm)
        )
        return ok, {
            "answer_type": atype,
            "pred": p_norm,
            "gold": g_norm,
            "raw_pred": _norm_label(pred_clean),
            "ambiguous": p_ambig,
        }

    g_list = gold_val if isinstance(gold_val, list) else [gold_val]
    if len(g_list) == 1:
        ok = _norm_label(pred_clean) == _norm_label(str(g_list[0]))
        return ok, {"answer_type": atype, "pred": _norm_label(pred_clean), "gold": _norm_label(str(g_list[0]))}
    g_set = {_norm_label(str(x)) for x in g_list}
    p_set = {_norm_label(x) for x in re.split(r"[,;]+", pred_clean) if x.strip()}
    return p_set == g_set, {"answer_type": atype, "pred": sorted(p_set), "gold": sorted(g_set)}


def main() -> int:
    oracle_path = Path(sys.argv[1]).resolve()
    ans_path = Path(sys.argv[2]).resolve()
    if not ans_path.is_file():
        print(json.dumps({"passed": False, "error": f"missing {ans_path}"}))
        return 1
    oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
    pred_raw = ans_path.read_text(encoding="utf-8", errors="replace")
    ok, details = score_oolong_prediction(pred_raw, oracle["answer"], oracle["answer_type"])
    details["passed"] = ok
    print(json.dumps(details, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
'''


VERIFY_AIDER_JS_SCRIPT = r'''#!/usr/bin/env node
/**
 * Zero-dependency offline ESM Jest-compatible test runner for Aider Polyglot JS exercises.
 * Runs all tests (including Exercism `xtest`/`xit` cases) against the agent's workspace `/app`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const verifierDir = path.resolve(process.argv[2] || '/verifier');
const workDir = process.cwd();

const specFiles = fs
  .readdirSync(verifierDir)
  .filter((f) => /\.(?:spec|test)\.js$/i.test(f))
  .sort();

if (!specFiles.length) {
  console.error(JSON.stringify({ passed: false, error: 'no JS spec files in verifier dir' }));
  process.exit(1);
}

function deepMatches(actual, expected) {
  if (expected && typeof expected === 'object' && expected.__jestAsymmetric) {
    return expected.matches(actual);
  }
  if (Object.is(actual, expected)) return true;
  if (actual === null || expected === null || typeof actual !== 'object' || typeof expected !== 'object') {
    return false;
  }
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  if (Array.isArray(actual)) {
    if (actual.length !== expected.length) return false;
    return actual.every((v, i) => deepMatches(v, expected[i]));
  }
  if (actual instanceof Date && expected instanceof Date) return actual.getTime() === expected.getTime();
  if (actual instanceof RegExp && expected instanceof RegExp) return actual.toString() === expected.toString();
  if (actual instanceof Set && expected instanceof Set) {
    if (actual.size !== expected.size) return false;
    for (const v of actual) if (!expected.has(v)) return false;
    return true;
  }
  const ak = Object.keys(actual).filter((k) => actual[k] !== undefined);
  const ek = Object.keys(expected).filter((k) => expected[k] !== undefined);
  if (ak.length !== ek.length) return false;
  return ek.every((k) => Object.prototype.hasOwnProperty.call(actual, k) && deepMatches(actual[k], expected[k]));
}

function makeExpect(actual, negated = false) {
  const check = (cond, msg) => {
    const ok = negated ? !cond : cond;
    if (!ok) throw new Error(negated ? `Expected NOT: ${msg}` : msg);
  };
  const api = {
    get not() {
      return makeExpect(actual, !negated);
    },
    toBe(exp) {
      check(Object.is(actual, exp), `Expected ${JSON.stringify(actual)} to be ${JSON.stringify(exp)}`);
    },
    toEqual(exp) {
      check(deepMatches(actual, exp), `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(exp)}`);
    },
    toStrictEqual(exp) {
      let ok = true;
      try {
        assert.deepStrictEqual(actual, exp);
      } catch {
        ok = false;
      }
      check(ok, `Expected ${JSON.stringify(actual)} to strictly equal ${JSON.stringify(exp)}`);
    },
    toBeCloseTo(exp, precision = 2) {
      const diff = Math.abs(Number(actual) - Number(exp));
      const tol = Math.pow(10, -precision) / 2;
      check(diff < tol, `Expected ${actual} to be close to ${exp} (precision ${precision})`);
    },
    toBeTruthy() {
      check(Boolean(actual), `Expected ${JSON.stringify(actual)} to be truthy`);
    },
    toBeFalsy() {
      check(!actual, `Expected ${JSON.stringify(actual)} to be falsy`);
    },
    toBeNull() {
      check(actual === null, `Expected ${JSON.stringify(actual)} to be null`);
    },
    toBeUndefined() {
      check(actual === undefined, `Expected ${JSON.stringify(actual)} to be undefined`);
    },
    toBeDefined() {
      check(actual !== undefined, `Expected value to be defined`);
    },
    toBeNaN() {
      check(Number.isNaN(actual), `Expected ${actual} to be NaN`);
    },
    toBeGreaterThan(exp) {
      check(actual > exp, `Expected ${actual} > ${exp}`);
    },
    toBeGreaterThanOrEqual(exp) {
      check(actual >= exp, `Expected ${actual} >= ${exp}`);
    },
    toBeLessThan(exp) {
      check(actual < exp, `Expected ${actual} < ${exp}`);
    },
    toBeLessThanOrEqual(exp) {
      check(actual <= exp, `Expected ${actual} <= ${exp}`);
    },
    toHaveLength(exp) {
      check(actual && actual.length === exp, `Expected length ${actual?.length} to be ${exp}`);
    },
    toContain(exp) {
      const ok = typeof actual === 'string' ? actual.includes(exp) : Array.isArray(actual) ? actual.includes(exp) : false;
      check(ok, `Expected ${JSON.stringify(actual)} to contain ${JSON.stringify(exp)}`);
    },
    toContainEqual(exp) {
      const ok = Array.isArray(actual) && actual.some((item) => deepMatches(item, exp));
      check(ok, `Expected array to contain equal ${JSON.stringify(exp)}`);
    },
    toMatch(exp) {
      const ok = exp instanceof RegExp ? exp.test(String(actual)) : String(actual).includes(String(exp));
      check(ok, `Expected ${JSON.stringify(actual)} to match ${exp}`);
    },
    toBeInstanceOf(cls) {
      check(actual instanceof cls, `Expected instance of ${cls?.name}`);
    },
    toThrow(expected) {
      let threw = false;
      let err;
      try {
        actual();
      } catch (e) {
        threw = true;
        err = e;
      }
      if (!threw) {
        check(false, 'Expected function to throw');
        return;
      }
      if (expected === undefined) {
        check(true, 'Thrown');
        return;
      }
      if (typeof expected === 'string') {
        check(String(err?.message ?? err).includes(expected), `Expected error "${err?.message}" to include "${expected}"`);
      } else if (expected instanceof RegExp) {
        check(expected.test(String(err?.message ?? err)), `Expected error "${err?.message}" to match ${expected}`);
      } else if (typeof expected === 'function') {
        check(err instanceof expected, `Expected error to be instance of ${expected.name}`);
      } else if (expected instanceof Error) {
        check(
          err instanceof expected.constructor && String(err?.message ?? '') === expected.message,
          `Expected ${expected.constructor.name}(${expected.message}), got ${err}`
        );
      } else {
        check(true, 'Thrown');
      }
    },
  };
  return api;
}

const expectFn = (actual) => makeExpect(actual, false);
expectFn.arrayContaining = (arr) => ({
  __jestAsymmetric: true,
  matches: (act) => Array.isArray(act) && arr.every((e) => act.some((a) => deepMatches(a, e))),
});
expectFn.objectContaining = (obj) => ({
  __jestAsymmetric: true,
  matches: (act) =>
    act && typeof act === 'object' && Object.entries(obj).every(([k, v]) => deepMatches(act[k], v)),
});
expectFn.anything = () => ({ __jestAsymmetric: true, matches: (act) => act !== null && act !== undefined });
expectFn.any = (cls) => ({
  __jestAsymmetric: true,
  matches: (act) => (cls === Number ? typeof act === 'number' : cls === String ? typeof act === 'string' : act instanceof cls),
});

const tests = [];
const describeStack = [];
const beforeEachStack = [[]];
const afterEachStack = [[]];

globalThis.expect = expectFn;
globalThis.describe = (name, fn) => {
  describeStack.push(name);
  beforeEachStack.push([...beforeEachStack[beforeEachStack.length - 1]]);
  afterEachStack.push([...afterEachStack[afterEachStack.length - 1]]);
  try {
    fn();
  } finally {
    describeStack.pop();
    beforeEachStack.pop();
    afterEachStack.pop();
  }
};
globalThis.xdescribe = globalThis.describe;
globalThis.beforeEach = (fn) => beforeEachStack[beforeEachStack.length - 1].push(fn);
globalThis.afterEach = (fn) => afterEachStack[afterEachStack.length - 1].push(fn);
const registerTest = (name, fn) => {
  const fullName = [...describeStack, name].join(' > ');
  tests.push({
    name: fullName,
    fn,
    beforeEach: [...beforeEachStack[beforeEachStack.length - 1]],
    afterEach: [...afterEachStack[afterEachStack.length - 1]],
  });
};
globalThis.test = registerTest;
globalThis.it = registerTest;
globalThis.xtest = registerTest;
globalThis.xit = registerTest;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aider-js-verify-'));
try {
  // Rewrite relative imports inside workspace & spec so Node ESM resolves extensionless `./foo` imports.
  const copyAndPatchJs = (srcFile, dstFile, resolveBaseDir) => {
    let code = fs.readFileSync(srcFile, 'utf8');
    code = code.replace(
      /(from\s+['"])(\.[^'"]+)(['"])/g,
      (_m, p1, rel, p3) => {
        const candidate = rel.endsWith('.js') || rel.endsWith('.mjs') ? rel : `${rel}.js`;
        const abs = path.resolve(resolveBaseDir, candidate);
        if (fs.existsSync(abs)) {
          return `${p1}${pathToFileURL(abs).href}${p3}`;
        }
        return `${p1}${rel}${p3}`;
      }
    );
    fs.writeFileSync(dstFile, code, 'utf8');
  };

  // Create patched shadow copy of workspace JS modules in tmpDir so relative imports work cleanly under ESM.
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ type: 'module' }) + '\n', 'utf8');
  for (const entry of fs.readdirSync(workDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:js|mjs|json)$/.test(entry.name) && entry.name !== 'package.json') {
      const src = path.join(workDir, entry.name);
      const dst = path.join(tmpDir, entry.name);
      if (entry.name.endsWith('.json')) {
        fs.copyFileSync(src, dst);
      } else {
        copyAndPatchJs(src, dst, tmpDir);
      }
    }
  }
  // Re-patch workspace JS files now that all files exist in tmpDir.
  for (const entry of fs.readdirSync(workDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) {
      copyAndPatchJs(path.join(workDir, entry.name), path.join(tmpDir, entry.name), tmpDir);
    }
  }

  for (const sf of specFiles) {
    const patchedSpec = path.join(tmpDir, sf);
    copyAndPatchJs(path.join(verifierDir, sf), patchedSpec, tmpDir);
    await import(pathToFileURL(patchedSpec).href);
  }

  let passed = 0;
  const failures = [];
  for (const t of tests) {
    try {
      for (const hook of t.beforeEach) await hook();
      await t.fn();
      for (const hook of t.afterEach) await hook();
      passed++;
    } catch (err) {
      failures.push(`${t.name}: ${err?.message || String(err)}`);
    }
  }
  const ok = tests.length > 0 && failures.length === 0;
  console.log(
    JSON.stringify({
      passed: ok,
      tests_run: tests.length,
      passed_count: passed,
      failed_count: failures.length,
      failures: failures.slice(0, 5),
    })
  );
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.log(JSON.stringify({ passed: false, error: err?.stack || String(err) }));
  process.exit(1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
'''


VERIFY_AIDER_CPP_SCRIPT = r'''#!/usr/bin/env bash
set -euo pipefail
VERIFIER_DIR="${1:-/verifier}"
TMP_BIN="/tmp/aider_cpp_test_$$"
trap 'rm -f "$TMP_BIN"' EXIT

SRC_FILES=()
for f in *.cpp; do
  [ -f "$f" ] || continue
  case "$f" in
    *_test.cpp|*Test.cpp|tests-main.cpp) continue ;;
  esac
  SRC_FILES+=("$f")
done

TEST_FILES=()
for f in "$VERIFIER_DIR"/*_test.cpp "$VERIFIER_DIR"/*Test.cpp; do
  [ -f "$f" ] && TEST_FILES+=("$f")
done
if [ -f "$VERIFIER_DIR/test/tests-main.cpp" ]; then
  TEST_FILES+=("$VERIFIER_DIR/test/tests-main.cpp")
fi

if [ "${#TEST_FILES[@]}" -eq 0 ]; then
  echo '{"passed": false, "error": "no C++ test files found in verifier"}'
  exit 1
fi

g++ -std=c++17 -O1 -DEXERCISM_RUN_ALL_TESTS -I. -I"$VERIFIER_DIR" -I"$VERIFIER_DIR/test" \
  "${SRC_FILES[@]}" "${TEST_FILES[@]}" -o "$TMP_BIN"
"$TMP_BIN"
'''


def write_public_verifiers(oracle_dir: Path) -> dict[str, Path]:
    oracle_dir.mkdir(parents=True, exist_ok=True)
    base = broad._write_verifiers(oracle_dir)

    verify_bcb = oracle_dir / "verify_bigcodebench.py"
    verify_bcb.write_text(VERIFY_BIGCODEBENCH_SCRIPT, encoding="utf-8")
    verify_bcb.chmod(0o755)

    verify_bird = oracle_dir / "verify_bird_ex.py"
    verify_bird.write_text(VERIFY_BIRD_EX_SCRIPT, encoding="utf-8")
    verify_bird.chmod(0o755)

    verify_oolong = oracle_dir / "verify_oolong.py"
    verify_oolong.write_text(VERIFY_OOLONG_SCRIPT, encoding="utf-8")
    verify_oolong.chmod(0o755)

    verify_aider_js = oracle_dir / "verify_aider_js.mjs"
    verify_aider_js.write_text(VERIFY_AIDER_JS_SCRIPT, encoding="utf-8")
    verify_aider_js.chmod(0o755)

    verify_aider_cpp = oracle_dir / "verify_aider_cpp.sh"
    verify_aider_cpp.write_text(VERIFY_AIDER_CPP_SCRIPT, encoding="utf-8")
    verify_aider_cpp.chmod(0o755)

    return {
        **base,
        "bigcodebench": verify_bcb,
        "bird_ex": verify_bird,
        "oolong": verify_oolong,
        "aider_js": verify_aider_js,
        "aider_cpp": verify_aider_cpp,
    }


# --------------------------------------------------------------------------- Helper: Docker Python Modules Probe


def query_docker_python_modules(image: str) -> set[str]:
    if not image:
        return set()
    try:
        proc = subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "--entrypoint",
                "python3",
                image,
                "-c",
                "import sys, pkgutil; mods = set(sys.stdlib_module_names) | {m.name for m in pkgutil.iter_modules()}; print(chr(10).join(sorted(mods)))",
            ],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return {ln.strip() for ln in proc.stdout.splitlines() if ln.strip()}
    except Exception:
        pass
    return set()


def _extract_top_imports(source: str) -> set[str]:
    mods: set[str] = set()
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return mods
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                top = alias.name.split(".")[0]
                if top:
                    mods.add(top)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            top = node.module.split(".")[0]
            if top:
                mods.add(top)
    return mods


# --------------------------------------------------------------------------- Suite 1: Terminal-Bench 2.1


def _check_tb_dockerfile_offline(df_text: str) -> str | None:
    joined = re.sub(r"\\\s*\n", " ", df_text)
    for line in joined.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if re.match(r"^COPY\s+--from=", s, re.I):
            return "dockerfile_multistage_copy"
        if re.match(r"^ADD\s+https?://", s, re.I):
            return "dockerfile_remote_add"
        if re.match(r"^RUN\s+", s, re.I):
            body = s[4:].strip()
            if re.search(r"\b(curl|wget|git\s+clone|huggingface|hf_hub)\b", body, re.I):
                return "dockerfile_network_run"
            parts = [p.strip() for p in re.split(r"&&|;", body) if p.strip()]
            for part in parts:
                if re.match(
                    r"^(apt(?:-get)?\s+|pip3?\s+install\b|mkdir\b|chmod\b|chown\b|rm\s+-rf\s+/var/lib/apt|DEBIAN_FRONTEND=)",
                    part,
                    re.I,
                ):
                    continue
                return "dockerfile_custom_run"
    return None


def _materialize_tb_workspace_from_env(env_dir: Path, ws_dir: Path, df_text: str) -> None:
    if ws_dir.exists():
        shutil.rmtree(ws_dir)
    ws_dir.mkdir(parents=True, exist_ok=True)
    if not env_dir.is_dir():
        return

    # Replay explicit `COPY <src> <dst>` directives targeting /app or relative workdir first.
    copied_any = False
    joined = re.sub(r"\\\s*\n", " ", df_text)
    for line in joined.splitlines():
        s = line.strip()
        if not re.match(r"^COPY\s+", s, re.I) or re.match(r"^COPY\s+--from=", s, re.I):
            continue
        tokens = shlex.split(s)[1:]
        tokens = [t for t in tokens if not t.startswith("--")]
        if len(tokens) < 2:
            continue
        srcs, dst = tokens[:-1], tokens[-1]
        # Map `/app/...` or `.` or `./...` into ws_dir
        if dst in (".", "./", "/app", "/app/"):
            rel_dst = Path(".")
            dst_is_dir = True
        elif dst.startswith("/app/"):
            rel_dst = Path(dst[len("/app/") :])
            dst_is_dir = dst.endswith("/")
        elif not dst.startswith("/"):
            rel_dst = Path(dst)
            dst_is_dir = dst.endswith("/")
        else:
            continue

        for src_tok in srcs:
            src_clean = src_tok.lstrip("./")
            src_path = env_dir / src_clean
            if not src_path.exists():
                continue
            if src_path.name.endswith(".enc") or src_path.name == "Dockerfile":
                continue
            copied_any = True
            if src_path.is_dir():
                target_dir = ws_dir / rel_dst
                target_dir.mkdir(parents=True, exist_ok=True)
                shutil.copytree(src_path, target_dir, dirs_exist_ok=True)
            else:
                if dst_is_dir or (ws_dir / rel_dst).is_dir():
                    target = ws_dir / rel_dst / src_path.name
                else:
                    target = ws_dir / rel_dst
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_path, target)

    if not copied_any:
        for child in sorted(env_dir.iterdir()):
            if child.name in ("Dockerfile", ".git", ".oracle") or child.name.endswith(".enc"):
                continue
            dst = ws_dir / child.name
            if child.is_dir():
                shutil.copytree(child, dst, dirs_exist_ok=True)
            else:
                shutil.copy2(child, dst)


def materialize_terminal_bench_2_1(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    count: int,
    docker_image: str,
    repo_id: str = "harborframework/terminal-bench-2.1",
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    from huggingface_hub import HfApi, snapshot_download

    all_slugs: list[str] = []
    try:
        api = HfApi()
        repo_files = api.list_repo_files(repo_id, repo_type="dataset")
        all_slugs = sorted({f.split("/")[1] for f in repo_files if f.startswith("tasks/") and len(f.split("/")) >= 3})
    except Exception:
        # Offline fallback: inspect local HF cache snapshot if present
        hub_dir = Path.home() / ".cache" / "huggingface" / "hub" / f"datasets--{repo_id.replace('/', '--')}" / "snapshots"
        if hub_dir.is_dir():
            snaps = sorted(hub_dir.iterdir())
            if snaps and (snaps[-1] / "tasks").is_dir():
                all_slugs = sorted(p.name for p in (snaps[-1] / "tasks").iterdir() if p.is_dir())

    # Phase 1: download lightweight metadata + tests (NEVER `solution/**`) to screen offline compatibility.
    meta_snap = Path(
        snapshot_download(
            repo_id=repo_id,
            repo_type="dataset",
            allow_patterns=[
                "tasks/*/instruction.md",
                "tasks/*/task.toml",
                "tasks/*/environment/Dockerfile",
                "tasks/*/tests/**",
            ],
        )
    )
    if not all_slugs and (meta_snap / "tasks").is_dir():
        all_slugs = sorted(p.name for p in (meta_snap / "tasks").iterdir() if p.is_dir())

    installed_pkgs = evolve_ingest.query_docker_image_packages(docker_image)
    installed_py_pkgs = evolve_ingest.query_docker_python_packages(docker_image)
    installed_py_mods = query_docker_python_modules(docker_image)

    skipped_reasons: Counter[str] = Counter()
    compatible_slugs: list[str] = []
    for slug in all_slugs:
        tdir = meta_snap / "tasks" / slug
        inst_path = tdir / "instruction.md"
        tests_dir = tdir / "tests"
        df_path = tdir / "environment" / "Dockerfile"
        test_py_files = sorted(tests_dir.glob("*.py")) if tests_dir.is_dir() else []
        if not inst_path.is_file() or not test_py_files:
            skipped_reasons["missing_instruction_or_py_test"] += 1
            continue
        inst_text = inst_path.read_text(encoding="utf-8", errors="replace").strip()
        df_text = df_path.read_text(encoding="utf-8", errors="replace") if df_path.is_file() else ""
        test_sh_path = tests_dir / "test.sh"
        test_sh_text = test_sh_path.read_text(encoding="utf-8", errors="replace") if test_sh_path.is_file() else ""
        test_py_text = "\n".join(p.read_text(encoding="utf-8", errors="replace") for p in test_py_files)

        incompat = evolve_ingest.detect_offline_sandbox_incompatibility(
            inst_text,
            test_py_text,
            test_sh_text + "\n" + df_text,
            installed_packages=installed_pkgs,
            installed_python_packages=installed_py_pkgs,
        )
        if incompat:
            skipped_reasons[incompat.split(":")[0]] += 1
            continue

        df_incompat = _check_tb_dockerfile_offline(df_text)
        if df_incompat:
            skipped_reasons[df_incompat] += 1
            continue

        # Check for unavailable third-party Python test imports inside the Docker image.
        if installed_py_mods:
            local_test_mods = {p.stem for p in test_py_files}
            # Ignore modules expected to be created by the agent in /app (e.g. `run`, `eigen`)
            missing_known_3p = [
                m
                for m in sorted(_extract_top_imports(test_py_text))
                if m not in installed_py_mods
                and m not in local_test_mods
                and m in ("scipy", "pandas", "matplotlib", "PIL", "cv2", "sklearn", "torch", "tensorflow", "datasets", "transformers", "setuptools", "sympy", "networkx")
            ]
            if missing_known_3p:
                skipped_reasons[f"missing_test_py_mod:{missing_known_3p[0]}"] += 1
                continue

        compatible_slugs.append(slug)

    selected_slugs = compatible_slugs[:count]

    # Phase 2: fetch full `environment/**` ONLY for selected compatible tasks (NEVER `solution/**`).
    if selected_slugs:
        env_snap = Path(
            snapshot_download(
                repo_id=repo_id,
                repo_type="dataset",
                allow_patterns=[f"tasks/{slug}/environment/**" for slug in selected_slugs],
                ignore_patterns=["**/*.enc", "**/solution/**"],
            )
        )
    else:
        env_snap = meta_snap

    tasks: list[dict[str, Any]] = []
    for slug in selected_slugs:
        tdir_meta = meta_snap / "tasks" / slug
        tdir_env = env_snap / "tasks" / slug / "environment"
        inst_text = (tdir_meta / "instruction.md").read_text(encoding="utf-8", errors="replace").strip()
        df_path = tdir_meta / "environment" / "Dockerfile"
        df_text = df_path.read_text(encoding="utf-8", errors="replace") if df_path.is_file() else ""

        meta: dict[str, Any] = {}
        toml_path = tdir_meta / "task.toml"
        if toml_path.is_file():
            try:
                meta = tomllib.loads(toml_path.read_text(encoding="utf-8")).get("metadata", {})
            except Exception:
                meta = {}

        tid = f"tb21_{slug}"
        ws_dir = ws_root / "terminal_bench_2_1" / tid
        _materialize_tb_workspace_from_env(tdir_env, ws_dir, df_text)
        # Ensure workspace is a valid git repo (even when starter /app is empty, e.g. cancel-async-tasks).
        if (ws_dir / ".git").exists():
            shutil.rmtree(ws_dir / ".git")
        subprocess.run(["git", "init", "-q"], cwd=ws_dir, check=True)
        subprocess.run(["git", "config", "user.name", "natlang-evolve"], cwd=ws_dir, check=True)
        subprocess.run(["git", "config", "user.email", "evolve@natlang.local"], cwd=ws_dir, check=True)
        subprocess.run(["git", "add", "-A", "-f"], cwd=ws_dir, check=True)
        subprocess.run(["git", "commit", "--allow-empty", "-q", "-m", f"init terminal-bench-2.1 task {slug}"], cwd=ws_dir, check=True)

        # External verifier strictly under _oracle/
        ver_dir = oracle_dir / "terminal_bench_2_1" / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        shutil.copytree(tdir_meta / "tests", ver_dir)

        # Rewrite hardcoded `/tests/` path references in copied verifier scripts to `/verifier/`.
        for pyf in ver_dir.rglob("*.py"):
            txt = pyf.read_text(encoding="utf-8", errors="replace")
            if "/tests" in txt:
                pyf.write_text(txt.replace('"/tests', '"/verifier').replace("'/tests", "'/verifier"), encoding="utf-8")

        target_test = "/verifier/test_outputs.py" if (ver_dir / "test_outputs.py").is_file() else "/verifier"
        run_sh = ver_dir / "run_offline_verify.sh"
        run_sh.write_text(
            "#!/usr/bin/env bash\n"
            "set -euo pipefail\n"
            "export TEST_DIR=/verifier\n"
            "export PYTHONPATH=/app:/verifier:${PYTHONPATH:-}\n"
            f'exec pytest -q -o cache_dir=/tmp/pytest_cache "{target_test}"\n',
            encoding="utf-8",
        )
        run_sh.chmod(0o755)

        tags = sorted({"terminal-bench-2.1", "linux", "cli", *(str(t) for t in (meta.get("tags") or []))})
        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "benchmark": "terminal_bench_2_1",
                "taskFamily": f"terminal-bench-2.1:{meta.get('category') or 'cli'}",
                "sourceGroup": f"terminal-bench-2.1:{slug}",
                "split": "holdout",
                "difficulty": str(meta.get("difficulty") or "hard").lower(),
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws_dir),
                "verifierDir": str(ver_dir),
                "verifierCommand": "bash /verifier/run_offline_verify.sh",
                "prompt": inst_text,
                "tags": tags,
            }
        )

    manifest_entry = {
        "benchmark": "terminal_bench_2_1",
        "category": "coding",
        "domain": "software-engineering",
        "source_repo": repo_id,
        "docker_image": docker_image,
        "scanned": len(all_slugs),
        "compatible": len(compatible_slugs),
        "included": len(tasks),
        "skipped": len(all_slugs) - len(compatible_slugs),
        "skipped_reasons": dict(sorted(skipped_reasons.items())),
        "tasks_path": str(out_dir / "terminal_bench_2_1" / "tasks.json"),
    }
    excl_entry = {
        "source_repo": repo_id,
        "slugs": all_slugs,
        "task_ids": [f"tb21_{s}" for s in all_slugs],
        "source_groups": [f"terminal-bench-2.1:{s}" for s in all_slugs],
        "excluded_ids": sorted({*all_slugs, *(f"tb21_{s}" for s in all_slugs), *(f"terminal-bench-2.1:{s}" for s in all_slugs)}),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Suite 2: BigCodeBench-Hard v0.1.3


def _build_solution_stub(code_prompt: str, entry_point: str) -> str:
    """Create a clean non-passing solution.py stub preserving imports and function signature."""
    src = code_prompt.rstrip() + "\n"
    # If code_prompt already ends with docstring or signature header, append NotImplementedError body.
    lines = src.splitlines()
    # Find the `def <entry_point>` line and keep up to end of its signature + docstring.
    stub = src + '    raise NotImplementedError("Implement this function in solution.py")\n'
    try:
        ast.parse(stub)
        return stub
    except SyntaxError:
        pass
    # Fallback: extract import lines and signature line only
    imports = [ln for ln in lines if ln.startswith(("import ", "from "))]
    sig_line = next((ln for ln in lines if ln.lstrip().startswith(f"def {entry_point}(")), f"def {entry_point}(*args, **kwargs):")
    fallback = "\n".join(imports) + ("\n\n" if imports else "") + sig_line + '\n    raise NotImplementedError("Implement this function in solution.py")\n'
    return fallback


def materialize_bigcodebench_hard(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verify_bcb_py: Path,
    count: int,
    seed: int,
    repo_id: str = "bigcode/bigcodebench-hard",
    parquet_file: str = "data/v0.1.3-00000-of-00001.parquet",
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    import pyarrow.parquet as pq
    from huggingface_hub import hf_hub_download

    pq_path = Path(hf_hub_download(repo_id, parquet_file, repo_type="dataset"))
    table = pq.read_table(pq_path)

    all_official_ids: list[str] = []
    all_tids: list[str] = []
    skipped_reasons: Counter[str] = Counter()
    missing_import_counts: Counter[str] = Counter()
    eligible: list[dict[str, Any]] = []

    for i in range(table.num_rows):
        row = {col: table[col][i].as_py() for col in table.column_names}
        official_id = str(row["task_id"])
        num_part = official_id.split("/")[-1]
        tid = f"bcb_hard_{num_part}"
        all_official_ids.append(official_id)
        all_tids.append(tid)

        libs_raw = row.get("libs")
        if isinstance(libs_raw, str):
            try:
                libs = ast.literal_eval(libs_raw)
            except Exception:
                libs = []
        else:
            libs = list(libs_raw or [])

        required_mods: set[str] = {str(lib).split(".")[0] for lib in libs if str(lib).strip()}
        required_mods |= _extract_top_imports(str(row.get("code_prompt") or ""))
        required_mods |= _extract_top_imports(str(row.get("test") or ""))
        missing = [
            m
            for m in sorted(required_mods)
            if m and m != "solution" and importlib.util.find_spec(m) is None
        ]
        if missing:
            skipped_reasons["skipped_missing_import"] += 1
            for m in missing:
                missing_import_counts[m] += 1
            continue

        inst_prompt = str(row.get("instruct_prompt") or row.get("complete_prompt") or "").strip()
        test_code = str(row.get("test") or "").strip()
        net_reason = evolve_ingest.detect_offline_network_requirement(inst_prompt, test_code)
        if net_reason:
            skipped_reasons["skipped_live_network"] += 1
            continue

        eligible.append({"tid": tid, "official_id": official_id, "libs": [str(x) for x in libs], **row})

    # Stratified deterministic selection across primary library buckets
    by_bucket: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in eligible:
        primary_lib = item["libs"][0] if item["libs"] else "stdlib"
        by_bucket[primary_lib].append(item)

    rng = random.Random(seed + 101)
    for b_items in by_bucket.values():
        b_items.sort(key=lambda r: r["tid"])
        rng.shuffle(b_items)

    selected: list[dict[str, Any]] = []
    bucket_keys = sorted(by_bucket.keys())
    idx_map = {k: 0 for k in bucket_keys}
    while len(selected) < min(count, len(eligible)):
        progressed = False
        for k in bucket_keys:
            if idx_map[k] < len(by_bucket[k]):
                selected.append(by_bucket[k][idx_map[k]])
                idx_map[k] += 1
                progressed = True
                if len(selected) >= count:
                    break
        if not progressed:
            break

    bcb_oracle_dir = oracle_dir / "bigcodebench_hard"
    bcb_oracle_dir.mkdir(parents=True, exist_ok=True)
    tasks: list[dict[str, Any]] = []

    for item in selected:
        tid = item["tid"]
        official_id = item["official_id"]
        entry_point = str(item.get("entry_point") or "task_func")
        instruct_prompt = str(item.get("instruct_prompt") or item.get("complete_prompt") or "").strip()
        code_prompt = str(item.get("code_prompt") or "").strip()
        test_code = str(item.get("test") or "")

        ws = ws_root / "bigcodebench_hard" / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)

        (ws / "prompt.md").write_text(
            f"# {official_id} (BigCodeBench-Hard v0.1.3)\n\n"
            f"{instruct_prompt}\n\n"
            "## Function Contract\n\n"
            f"Implement `{entry_point}` in `solution.py` matching the required signature and imports:\n\n"
            f"```python\n{code_prompt}\n```\n\n"
            "Write your complete, self-contained implementation in `solution.py`.\n",
            encoding="utf-8",
        )
        (ws / "solution.py").write_text(_build_solution_stub(code_prompt, entry_point), encoding="utf-8")
        broad._git_init_workspace(ws, f"init bigcodebench-hard task {official_id}")

        oracle_file = bcb_oracle_dir / f"{tid}.json"
        _save_json(
            oracle_file,
            {
                "task_id": official_id,
                "entry_point": entry_point,
                "libs": item["libs"],
                "test": test_code,
            },
        )

        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "benchmark": "bigcodebench_hard",
                "taskFamily": "bigcodebench-hard:python",
                "sourceGroup": f"bigcodebench-hard:{official_id}",
                "split": "holdout",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_bcb_py), str(oracle_file), "solution.py"]),
                "prompt": (
                    f"BigCodeBench-Hard ({official_id}): Read `prompt.md` and implement `{entry_point}` "
                    "in `solution.py` so it satisfies all specifications, edge cases, and return contracts. "
                    "Test your implementation thoroughly with Python before finishing."
                ),
                "tags": sorted({"bigcodebench-hard", "python", "coding", *(lib.split(".")[0] for lib in item["libs"][:4])}),
                "packages": ["lang-python"],
            }
        )

    manifest_entry = {
        "benchmark": "bigcodebench_hard",
        "category": "coding",
        "domain": "software-engineering",
        "source_repo": repo_id,
        "source_file": parquet_file,
        "scanned": table.num_rows,
        "compatible": len(eligible),
        "included": len(tasks),
        "skipped": table.num_rows - len(eligible),
        "skipped_reasons": dict(sorted(skipped_reasons.items())),
        "skipped_missing_import_top": dict(missing_import_counts.most_common(15)),
        "tasks_path": str(out_dir / "bigcodebench_hard" / "tasks.json"),
    }
    excl_entry = {
        "source_repo": repo_id,
        "task_ids": sorted(set(all_official_ids) | set(all_tids)),
        "source_groups": [f"bigcodebench-hard:{oid}" for oid in all_official_ids],
        "excluded_ids": sorted({*all_official_ids, *all_tids, *(f"bigcodebench-hard:{oid}" for oid in all_official_ids)}),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Suite 3: Aider Polyglot


def materialize_aider_polyglot(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verify_aider_js: Path,
    verify_aider_cpp: Path,
    count: int,
    seed: int,
    docker_image: str,
    repo_id: str = "DCAgent2/aider_polyglot",
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    from huggingface_hub import HfApi, snapshot_download

    api = HfApi()
    repo_files = api.list_repo_files(repo_id, repo_type="dataset")
    all_slugs = sorted({f.split("/")[0] for f in repo_files if "/" in f and not f.startswith(".")})

    # Detect available runtimes inside docker_image
    supported_langs = ("python", "javascript", "typescript", "cpp")
    by_lang: dict[str, list[str]] = defaultdict(list)
    skipped_reasons: Counter[str] = Counter()

    files_by_slug: dict[str, list[str]] = defaultdict(list)
    for rf in repo_files:
        if "/" in rf and not rf.startswith("."):
            slug = rf.split("/")[0]
            files_by_slug[slug].append(rf)

    for slug in all_slugs:
        parts = slug.split("_", 2)
        lang = parts[1] if len(parts) >= 3 else "unknown"
        if lang not in supported_langs:
            skipped_reasons[f"unsupported_runtime:{lang}"] += 1
            continue
        # Ensure official test files exist
        sfiles = files_by_slug[slug]
        has_inst = f"{slug}/instruction.md" in sfiles
        if not has_inst:
            skipped_reasons["missing_instruction"] += 1
            continue
        if lang == "cpp":
            has_catch = any(f.endswith("tests/test/catch.hpp") for f in sfiles)
            if not has_catch:
                skipped_reasons["missing_cpp_catch_header"] += 1
                continue
        by_lang[lang].append(slug)

    # Stratify deterministically across supported languages, oversampling slightly to survive C++ boost check
    rng = random.Random(seed + 202)
    for lang_slugs in by_lang.values():
        lang_slugs.sort()
        rng.shuffle(lang_slugs)

    cand_slugs: list[tuple[str, str]] = []
    lang_order = [l for l in ("python", "javascript", "cpp", "typescript") if by_lang.get(l)]
    idx_map = {l: 0 for l in lang_order}
    oversample_target = min(sum(len(v) for v in by_lang.values()), count * 2)
    while len(cand_slugs) < oversample_target:
        progressed = False
        for l in lang_order:
            if idx_map[l] < len(by_lang[l]):
                cand_slugs.append((l, by_lang[l][idx_map[l]]))
                idx_map[l] += 1
                progressed = True
                if len(cand_slugs) >= oversample_target:
                    break
        if not progressed:
            break

    # Download ONLY instruction.md, environment/workspace/** (NEVER .oracle/**), and tests/** (NEVER .meta/**)
    allow_patterns: list[str] = []
    for _, slug in cand_slugs:
        allow_patterns.extend(
            [
                f"{slug}/instruction.md",
                f"{slug}/environment/workspace/**",
                f"{slug}/tests/**",
            ]
        )
    snap = Path(
        snapshot_download(
            repo_id=repo_id,
            repo_type="dataset",
            allow_patterns=allow_patterns,
            ignore_patterns=["**/.oracle/**", "**/solution.enc", "**/solution/**", "**/.meta/**"],
        )
    )

    tasks: list[dict[str, Any]] = []
    lang_included: Counter[str] = Counter()

    for lang, slug in cand_slugs:
        if len(tasks) >= count:
            break
        sdir = snap / slug
        inst_path = sdir / "instruction.md"
        src_ws = sdir / "environment" / "workspace"
        src_tests = sdir / "tests"
        if not inst_path.is_file() or not src_ws.is_dir() or not src_tests.is_dir():
            skipped_reasons["incomplete_task_dir"] += 1
            continue

        # Check C++ tasks for unavailable external headers (e.g. boost)
        if lang == "cpp":
            cpp_texts = "\n".join(
                p.read_text(encoding="utf-8", errors="replace")
                for p in list(src_ws.rglob("*.h")) + list(src_ws.rglob("*.cpp")) + list(src_tests.rglob("*.cpp"))
            )
            if re.search(r'#include\s*[<"]boost/', cpp_texts):
                skipped_reasons["skipped_missing_cpp_boost"] += 1
                continue

        tid = f"aider_{slug}"
        ws = ws_root / "aider_polyglot" / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        for item in sorted(src_ws.rglob("*")):
            rel = item.relative_to(src_ws)
            # Strict zero-leakage guard: never copy .oracle, solution.enc, or .meta!
            if any(part in (".oracle", ".meta", ".git") or part.endswith(".enc") for part in rel.parts):
                continue
            dst = ws / rel
            if item.is_dir():
                dst.mkdir(parents=True, exist_ok=True)
            else:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, dst)

        assert not (ws / ".oracle").exists(), f"Leaked .oracle in {ws}"
        inst_text = inst_path.read_text(encoding="utf-8", errors="replace").strip()
        (ws / "INSTRUCTIONS.md").write_text(inst_text + "\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init aider_polyglot task {slug}")

        ver_dir = oracle_dir / "aider_polyglot" / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        for item in sorted(src_tests.rglob("*")):
            rel = item.relative_to(src_tests)
            if any(part in (".meta", ".oracle", ".git") for part in rel.parts) or rel.name == "test.sh":
                continue
            dst = ver_dir / rel
            if item.is_dir():
                dst.mkdir(parents=True, exist_ok=True)
            else:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(item, dst)

        if lang == "python":
            ver_cmd = "PYTHONPATH=/app pytest -q -o cache_dir=/tmp/pytest_cache /verifier"
            pkg = ["lang-python"]
        elif lang in ("javascript", "typescript"):
            shutil.copy2(verify_aider_js, ver_dir / "verify_aider_js.mjs")
            ver_cmd = "node /verifier/verify_aider_js.mjs /verifier"
            pkg = ["lang-typescript"]
        else:
            shutil.copy2(verify_aider_cpp, ver_dir / "verify_aider_cpp.sh")
            (ver_dir / "verify_aider_cpp.sh").chmod(0o755)
            ver_cmd = "bash /verifier/verify_aider_cpp.sh /verifier"
            pkg = ["build-c-cpp"]

        lang_included[lang] += 1
        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "benchmark": "aider_polyglot",
                "taskFamily": f"aider-polyglot:{lang}",
                "sourceGroup": f"aider-polyglot:{slug}",
                "split": "holdout",
                "difficulty": "hard",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": ver_cmd,
                "prompt": (
                    f"Aider Polyglot ({lang}, {slug}):\n"
                    "Read `INSTRUCTIONS.md` and the starter source files in `/app`, then implement the complete "
                    "solution in the starter file(s) so all specification requirements and edge cases pass."
                ),
                "tags": ["aider-polyglot", lang, "coding"],
                "packages": pkg,
            }
        )

    manifest_entry = {
        "benchmark": "aider_polyglot",
        "category": "coding",
        "domain": "software-engineering",
        "source_repo": repo_id,
        "docker_image": docker_image,
        "scanned": len(all_slugs),
        "included": len(tasks),
        "by_language": dict(sorted(lang_included.items())),
        "skipped": len(all_slugs) - len(tasks),
        "skipped_reasons": dict(sorted(skipped_reasons.items())),
        "tasks_path": str(out_dir / "aider_polyglot" / "tasks.json"),
    }
    excl_entry = {
        "source_repo": repo_id,
        "slugs": all_slugs,
        "task_ids": [f"aider_{s}" for s in all_slugs],
        "source_groups": [f"aider-polyglot:{s}" for s in all_slugs],
        "excluded_ids": sorted({*all_slugs, *(f"aider_{s}" for s in all_slugs), *(f"aider-polyglot:{s}" for s in all_slugs)}),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Suite 4: BIRD SQL Dev


def materialize_bird_sql_dev(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verify_bird_py: Path,
    bird_root: Path | None,
    count: int,
    seed: int,
    repo_id: str = "birdsql/bird_sql_dev_20251106",
    json_file: str = "data/dev_20251106-00000-of-00001.json",
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    from huggingface_hub import hf_hub_download

    resolved_bird = bird_root if bird_root is not None else broad.default_bird_root()
    if resolved_bird is None or not resolved_bird.is_dir():
        raise FileNotFoundError("BIRD SQLite root directory not found; pass --bird-root")

    db_dir_cands = [
        resolved_bird / "dev_20240627" / "dev_databases",
        resolved_bird / "dev" / "dev_databases",
        resolved_bird / "dev_databases",
    ]
    db_dir = next((d for d in db_dir_cands if d.is_dir()), None)
    if db_dir is None:
        raise FileNotFoundError(f"BIRD dev_databases directory not found under {resolved_bird}")

    dev_json_path = Path(hf_hub_download(repo_id, json_file, repo_type="dataset"))
    dev_rows = json.loads(dev_json_path.read_text(encoding="utf-8"))
    if not isinstance(dev_rows, list):
        raise ValueError(f"Expected JSON list in {dev_json_path}")

    all_db_ids = sorted({str(r.get("db_id") or "") for r in dev_rows if r.get("db_id")})
    all_qids = sorted({str(r["question_id"]) for r in dev_rows if r.get("question_id") is not None})

    # Group rows by db_id and stratify across difficulty (simple / moderate / challenging)
    by_db: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for idx, row in enumerate(dev_rows):
        db_id = str(row.get("db_id") or "").strip()
        sql = str(row.get("SQL") or row.get("query") or "").strip()
        question = str(row.get("question") or "").strip()
        if not db_id or not sql or not question:
            continue
        qid = str(row.get("question_id") if row.get("question_id") is not None else idx)
        by_db[db_id].append({**row, "_qid": qid, "_sql": sql, "_question": question})

    rng = random.Random(seed + 303)
    diff_order = ("challenging", "moderate", "simple")

    def ordered_candidates_for_db(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for r in rows:
            d = str(r.get("difficulty") or "moderate").strip().lower()
            buckets[d].append(r)
        for b in buckets.values():
            b.sort(key=lambda r: int(r["_qid"]) if r["_qid"].isdigit() else r["_qid"])
            rng.shuffle(b)
        interleaved: list[dict[str, Any]] = []
        keys = [k for k in diff_order if buckets.get(k)] + sorted(k for k in buckets if k not in diff_order)
        pos = {k: 0 for k in keys}
        while True:
            added = False
            for k in keys:
                if pos[k] < len(buckets[k]):
                    interleaved.append(buckets[k][pos[k]])
                    pos[k] += 1
                    added = True
            if not added:
                break
        return interleaved

    per_db_quota = max(1, count // max(1, len(all_db_ids)))
    readonly_dir = oracle_dir / "_readonly_dbs"
    bird_oracle_dir = oracle_dir / "bird_sql_dev"
    bird_oracle_dir.mkdir(parents=True, exist_ok=True)

    tasks: list[dict[str, Any]] = []
    skipped_reasons: Counter[str] = Counter()
    db_counts: Counter[str] = Counter()
    diff_counts: Counter[str] = Counter()

    def try_add_task(row: dict[str, Any]) -> bool:
        db_id = str(row["db_id"])
        src_db = db_dir / db_id / f"{db_id}.sqlite"
        if not src_db.is_file():
            skipped_reasons["missing_sqlite_db"] += 1
            return False
        gold_sql = str(row["_sql"])
        # Verify gold SQL executes cleanly against the read-only DB in <= 5s
        gold_rows = broad._exec_readonly_sql(src_db, gold_sql, timeout_s=5.0)
        if gold_rows is None:
            skipped_reasons["gold_sql_exec_error_or_timeout"] += 1
            return False
        if len(gold_rows) == 0:
            skipped_reasons["gold_sql_empty_result"] += 1
            return False

        ro_db = broad._stage_readonly_sqlite(src_db, readonly_dir, "bird_dev", db_id)
        qid = str(row["_qid"])
        tid = f"bird_dev_{db_id}_q{qid}"
        ws = ws_root / "bird_sql_dev" / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        db_link = ws / "database.sqlite"
        db_link.symlink_to(ro_db.resolve())

        question = str(row["_question"])
        evidence = str(row.get("evidence") or "").strip()
        diff = str(row.get("difficulty") or "moderate").strip().lower()
        q_md = f"# BIRD SQL Task — `{db_id}` (question_id={qid}, difficulty={diff})\n\n"
        q_md += f"## Question\n\n{question}\n"
        if evidence:
            q_md += f"\n## Domain Evidence / Hint\n\n{evidence}\n"
        q_md += (
            "\n## Output Contract\n\n"
            "Inspect the read-only SQLite database `database.sqlite` (`sqlite_master`, `PRAGMA table_info`, "
            "`PRAGMA foreign_key_list`, sample rows) and write a single read-only SQL `SELECT` / `WITH ... SELECT` "
            "query into `answer.sql`.\n"
        )
        (ws / "question.md").write_text(q_md, encoding="utf-8")
        (ws / "answer.sql").write_text("-- Write your read-only SQLite SELECT query here\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init bird_sql_dev task {tid}")

        ordered = bool(re.search(r"\bORDER\s+BY\b", gold_sql, flags=re.I))
        oracle_file = bird_oracle_dir / f"{tid}.json"
        _save_json(
            oracle_file,
            {
                "question_id": qid,
                "db_id": db_id,
                "difficulty": diff,
                "ordered": ordered,
                "gold_sql": gold_sql,
                "gold_row_count": len(gold_rows),
            },
        )
        tasks.append(
            {
                "id": tid,
                "domain": "data-analytics",
                "benchmark": "bird_sql_dev",
                "taskFamily": f"bird_sql_dev:{db_id}",
                "sourceGroup": f"bird-dev:{db_id}:q{qid}",
                "split": "holdout",
                "difficulty": diff,
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join(
                    [sys.executable, str(verify_bird_py), str(oracle_file), "answer.sql", "database.sqlite"]
                ),
                "prompt": (
                    f"BIRD SQL Dev (`{db_id}`, question_id={qid}): Read `question.md`, inspect the schema "
                    "and sample rows of read-only `database.sqlite`, and write one exact read-only SQLite query "
                    "to `answer.sql` that answers the question."
                ),
                "tags": ["bird-sql", "sql", "sqlite", "data-analytics", db_id],
                "packages": ["sql-sqlite-analytics"],
            }
        )
        db_counts[db_id] += 1
        diff_counts[diff] += 1
        return True

    db_cands = {db_id: ordered_candidates_for_db(by_db[db_id]) for db_id in all_db_ids}
    db_pos = {db_id: 0 for db_id in all_db_ids}

    # Pass 1: equal quota per DB across all 11 official dev DBs
    for db_id in all_db_ids:
        while db_counts[db_id] < per_db_quota and db_pos[db_id] < len(db_cands[db_id]) and len(tasks) < count:
            row = db_cands[db_id][db_pos[db_id]]
            db_pos[db_id] += 1
            try_add_task(row)

    # Pass 2: round-robin remainder up to exact `count`
    while len(tasks) < count:
        progressed = False
        for db_id in all_db_ids:
            if len(tasks) >= count:
                break
            while db_pos[db_id] < len(db_cands[db_id]):
                row = db_cands[db_id][db_pos[db_id]]
                db_pos[db_id] += 1
                if try_add_task(row):
                    progressed = True
                    break
        if not progressed:
            break

    manifest_entry = {
        "benchmark": "bird_sql_dev",
        "category": "knowledge_work",
        "domain": "data-analytics",
        "source_repo": repo_id,
        "source_file": json_file,
        "db_dir": str(db_dir),
        "scanned": len(dev_rows),
        "included": len(tasks),
        "by_db": dict(sorted(db_counts.items())),
        "by_difficulty": dict(sorted(diff_counts.items())),
        "skipped_reasons": dict(sorted(skipped_reasons.items())),
        "tasks_path": str(out_dir / "bird_sql_dev" / "tasks.json"),
    }
    excl_ids = set(all_db_ids)
    for db_id in all_db_ids:
        excl_ids.add(f"bird-dev:{db_id}")
        excl_ids.add(f"bird-sqlite:holdout:{db_id}")
        excl_ids.add(f"bird-sqlite:dev:{db_id}")
    for row in dev_rows:
        qid = row.get("question_id")
        db_id = str(row.get("db_id") or "")
        if qid is not None:
            excl_ids.add(f"bird_dev_q{qid}")
            if db_id:
                excl_ids.add(f"bird_dev_{db_id}_q{qid}")
                excl_ids.add(f"bird-dev:{db_id}:q{qid}")
    excl_entry = {
        "source_repo": repo_id,
        "db_ids": all_db_ids,
        "question_ids": [f"bird_dev_q{q}" for q in all_qids],
        "task_ids": [t["id"] for t in tasks],
        "source_groups": [t["sourceGroup"] for t in tasks],
        "excluded_ids": sorted(excl_ids),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Suite 5: OOLONG-Synth Test


def _discover_oolong_test_parquets(oolong_cache_dir: Path | None = None) -> list[Path]:
    candidates: list[Path] = []
    if oolong_cache_dir is not None and oolong_cache_dir.is_dir():
        candidates.extend(sorted(oolong_cache_dir.rglob("test-*.parquet")))
    else:
        hub = Path.home() / ".cache" / "huggingface" / "hub" / "datasets--oolongbench--oolong-synth" / "snapshots"
        if hub.is_dir():
            for snap in sorted(hub.iterdir(), reverse=True):
                found = sorted((snap / "data").glob("test-*.parquet")) if (snap / "data").is_dir() else []
                if found:
                    candidates.extend(found)
                    break
    # Strictly exclude anything not starting with `test-` (NEVER validation-*.parquet!).
    clean = [p for p in candidates if p.name.startswith("test-") and "validation" not in p.name.lower()]
    if clean:
        return clean
    # Fallback: download a small set of test shards from HF if cache is empty.
    from huggingface_hub import hf_hub_download

    downloaded: list[Path] = []
    for idx in range(0, 12):
        fname = f"data/test-{idx:05d}-of-00041.parquet"
        try:
            downloaded.append(Path(hf_hub_download("oolongbench/oolong-synth", fname, repo_type="dataset")))
        except Exception:
            break
    return downloaded


def materialize_oolong_synth_test(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verify_oolong_py: Path,
    oolong_cache_dir: Path | None,
    count: int,
    seed: int,
    min_context_len: int = 8192,
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    import pyarrow.parquet as pq

    shards = _discover_oolong_test_parquets(oolong_cache_dir)
    if not shards:
        raise FileNotFoundError("No oolongbench/oolong-synth test-*.parquet shards found")

    for sh in shards:
        assert sh.name.startswith("test-") and "validation" not in sh.name.lower(), (
            f"Refusing non-test OOLONG shard: {sh}"
        )

    scanned = 0
    skipped_reasons: Counter[str] = Counter()
    all_test_ids: set[str] = set()
    all_window_ids: set[str] = set()
    by_stratum: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)

    for shard in shards:
        tbl = pq.read_table(
            shard,
            columns=[
                "id",
                "context_len",
                "dataset",
                "context_window_text",
                "question",
                "task_group",
                "task",
                "answer",
                "answer_type",
                "context_window_id",
            ],
        )
        for i in range(tbl.num_rows):
            scanned += 1
            oid = str(tbl["id"][i].as_py())
            ctx_len = int(tbl["context_len"][i].as_py() or 0)
            ds = str(tbl["dataset"][i].as_py() or "unknown")
            win_id = str(tbl["context_window_id"][i].as_py() or "")
            tgroup = str(tbl["task_group"][i].as_py() or "unknown")
            atype = str(tbl["answer_type"][i].as_py() or "")
            ans = str(tbl["answer"][i].as_py() or "")
            all_test_ids.add(f"oolong_test_{oid}")
            if win_id:
                all_window_ids.add(f"oolong-window:{ds}:{win_id}")

            if ctx_len < min_context_len:
                skipped_reasons["context_len_below_8192"] += 1
                continue
            if not ans.strip():
                skipped_reasons["empty_answer"] += 1
                continue
            # Keep contexts up to 64k tokens so tasks remain long-context without gigantic multi-MB files
            if ctx_len > 65536:
                skipped_reasons["context_len_above_65536"] += 1
                continue

            by_stratum[(ds, tgroup)].append(
                {
                    "id": oid,
                    "context_len": ctx_len,
                    "dataset": ds,
                    "context_window_text": str(tbl["context_window_text"][i].as_py() or ""),
                    "question": str(tbl["question"][i].as_py() or "").strip(),
                    "task_group": tgroup,
                    "task": str(tbl["task"][i].as_py() or ""),
                    "answer": ans,
                    "answer_type": atype,
                    "context_window_id": win_id,
                    "shard": shard.name,
                }
            )

    rng = random.Random(seed + 404)
    for items in by_stratum.values():
        items.sort(key=lambda r: (r["context_len"], r["id"]))
        rng.shuffle(items)

    strata = sorted(by_stratum.keys())
    pos = {s: 0 for s in strata}
    selected: list[dict[str, Any]] = []
    seen_windows: set[str] = set()

    # Pass 1: unique context windows across diverse (dataset, task_group) strata
    while len(selected) < count:
        progressed = False
        for s in strata:
            if len(selected) >= count:
                break
            while pos[s] < len(by_stratum[s]):
                cand = by_stratum[s][pos[s]]
                pos[s] += 1
                wkey = f"{cand['dataset']}:{cand['context_window_id']}"
                if wkey in seen_windows:
                    continue
                seen_windows.add(wkey)
                selected.append(cand)
                progressed = True
                break
        if not progressed:
            break

    # Pass 2: if still short of count, allow remaining items from strata
    if len(selected) < count:
        chosen_ids = {r["id"] for r in selected}
        for s in strata:
            for cand in by_stratum[s]:
                if len(selected) >= count:
                    break
                if cand["id"] not in chosen_ids:
                    chosen_ids.add(cand["id"])
                    selected.append(cand)

    oolong_oracle_dir = oracle_dir / "oolong_synth_test"
    oolong_oracle_dir.mkdir(parents=True, exist_ok=True)
    tasks: list[dict[str, Any]] = []
    ds_counts: Counter[str] = Counter()
    tg_counts: Counter[str] = Counter()
    atype_counts: Counter[str] = Counter()

    for row in selected:
        oid = row["id"]
        tid = f"oolong_test_{oid}"
        ws = ws_root / "oolong_synth_test" / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)

        (ws / "context.txt").write_text(row["context_window_text"] + "\n", encoding="utf-8")
        (ws / "question.md").write_text(
            f"# OOLONG-Synth Long-Context Task ({tid})\n\n"
            f"- Dataset: `{row['dataset']}`\n"
            f"- Task group: `{row['task_group']}` (`{row['task']}`)\n"
            f"- Context length (tokens): `{row['context_len']}`\n"
            f"- Expected answer type: `{row['answer_type']}`\n\n"
            "## Question\n\n"
            f"{row['question']}\n\n"
            "## Output Contract\n\n"
            "Analyze the complete `context.txt` file (write Python scripts to inspect, count, filter, or aggregate "
            "accurately across the entire long context—do not guess from a prefix!) and write your final answer "
            "to `answer.txt`.\n",
            encoding="utf-8",
        )
        (ws / "answer.txt").write_text("TODO\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init oolong_synth_test task {tid}")

        oracle_file = oolong_oracle_dir / f"{tid}.json"
        _save_json(
            oracle_file,
            {
                "id": oid,
                "dataset": row["dataset"],
                "task_group": row["task_group"],
                "task": row["task"],
                "context_len": row["context_len"],
                "answer_type": row["answer_type"],
                "answer": row["answer"],
                "shard": row["shard"],
            },
        )

        ds_counts[row["dataset"]] += 1
        tg_counts[row["task_group"]] += 1
        atype_counts[row["answer_type"]] += 1
        tasks.append(
            {
                "id": tid,
                "domain": "knowledge-operations",
                "benchmark": "oolong_synth_test",
                "taskFamily": f"oolong-synth:{row['dataset']}:{row['task_group']}",
                "sourceGroup": f"oolong-test:{row['dataset']}:win:{row['context_window_id']}:{oid}",
                "split": "holdout",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_oolong_py), str(oracle_file), "answer.txt"]),
                "prompt": (
                    f"OOLONG-Synth test ({row['dataset']}, {row['context_len']} tokens, {row['task_group']}): "
                    "Read `question.md` and analyze ALL of `context.txt` programmatically or systematically. "
                    "Write your final verified answer to `answer.txt`."
                ),
                "tags": ["oolong", "long-context", "knowledge-operations", row["dataset"], row["task_group"]],
            }
        )

    manifest_entry = {
        "benchmark": "oolong_synth_test",
        "category": "knowledge_work",
        "domain": "knowledge-operations",
        "source_repo": "oolongbench/oolong-synth",
        "shards_scanned": [s.name for s in shards],
        "min_context_len": min_context_len,
        "scanned": scanned,
        "included": len(tasks),
        "by_dataset": dict(sorted(ds_counts.items())),
        "by_task_group": dict(sorted(tg_counts.items())),
        "by_answer_type": dict(sorted(atype_counts.items())),
        "skipped_reasons": dict(sorted(skipped_reasons.items())),
        "tasks_path": str(out_dir / "oolong_synth_test" / "tasks.json"),
    }
    excl_entry = {
        "source_repo": "oolongbench/oolong-synth",
        "task_ids": sorted({t["id"] for t in tasks}),
        "source_groups": sorted({t["sourceGroup"] for t in tasks} | all_window_ids),
        "excluded_ids": sorted({*{t["id"] for t in tasks}, *{t["sourceGroup"] for t in tasks}, *all_window_ids}),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Suite 6: ContractNLI + SciFact Test


def materialize_contractnli_scifact_test(
    *,
    out_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verifiers: dict[str, Path],
    contractnli_root: Path | None,
    evidence_ir_root: Path | None,
    contractnli_count: int,
    scifact_count: int,
    seed: int,
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    resolved_cnli = contractnli_root if contractnli_root is not None else broad.default_contractnli_root()
    resolved_scifact = evidence_ir_root if evidence_ir_root is not None else broad.default_evidence_root()

    sub_ws = ws_root / "contractnli_scifact_test"
    sub_oracle = oracle_dir / "contractnli_scifact_test"
    sub_ws.mkdir(parents=True, exist_ok=True)
    sub_oracle.mkdir(parents=True, exist_ok=True)

    _, cnli_holdout, cnli_meta = broad.materialize_contractnli_tasks(
        contractnli_root=resolved_cnli,
        oracle_dir=sub_oracle,
        ws_root=sub_ws,
        verify_contractnli_py=verifiers["contractnli"],
        n_train=0,
        n_holdout=contractnli_count,
    )
    _, scifact_holdout, scifact_meta = broad.materialize_evidence_synthesis_tasks(
        evidence_root=resolved_scifact,
        oracle_dir=sub_oracle,
        ws_root=sub_ws,
        verify_evidence_py=verifiers["evidence"],
        n_train=0,
        n_holdout=scifact_count,
        seed=seed,
    )

    tasks: list[dict[str, Any]] = []
    for row in cnli_holdout + scifact_holdout:
        entry = dict(row)
        entry["benchmark"] = "contractnli_scifact_test"
        entry["split"] = "holdout"
        tasks.append(entry)

    # Record ALL test.json ContractNLI doc IDs and ALL claims_dev.jsonl SciFact claim/doc IDs in exclusions!
    cnli_all_test_doc_ids: list[str] = []
    cnli_dir = broad._resolve_contractnli_dir(resolved_cnli)
    if cnli_dir is not None:
        test_payload = json.loads((cnli_dir / "test.json").read_text(encoding="utf-8"))
        cnli_all_test_doc_ids = sorted({f"contractnli:test:doc:{int(d['id'])}" for d in test_payload.get("documents", [])})
        cnli_all_test_doc_ids += sorted({f"contractnli:holdout:doc:{int(d['id'])}" for d in test_payload.get("documents", [])})
        cnli_all_test_doc_ids += sorted({f"le_nda_holdout_doc{int(d['id'])}" for d in test_payload.get("documents", [])})

    scifact_all_dev_ids: list[str] = []
    sf_dir = broad._resolve_scifact_dir(resolved_scifact)
    if sf_dir is not None:
        with (sf_dir / "claims_dev.jsonl").open(encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                obj = json.loads(line)
                scifact_all_dev_ids.append(f"scifact:dev:claim:{int(obj['id'])}")
                for did in broad._claim_doc_ids(obj):
                    scifact_all_dev_ids.append(f"scifact:dev:doc:{int(did)}")

    manifest_entry = {
        "benchmark": "contractnli_scifact_test",
        "category": "knowledge_work",
        "domain": "legal-evidence",
        "included": len(tasks),
        "contractnli_included": len(cnli_holdout),
        "scifact_included": len(scifact_holdout),
        "contractnli_meta": cnli_meta,
        "scifact_meta": scifact_meta,
        "tasks_path": str(out_dir / "contractnli_scifact_test" / "tasks.json"),
    }
    excl_entry = {
        "task_ids": sorted({t["id"] for t in tasks}),
        "source_groups": sorted({t["sourceGroup"] for t in tasks}),
        "doc_ids": sorted(set(cnli_all_test_doc_ids) | set(scifact_all_dev_ids)),
        "excluded_ids": sorted(
            {
                *{t["id"] for t in tasks},
                *{t["sourceGroup"] for t in tasks},
                *cnli_all_test_doc_ids,
                *scifact_all_dev_ids,
            }
        ),
    }
    return tasks, manifest_entry, excl_entry


# --------------------------------------------------------------------------- Main Orchestration


def merge_public_10x_exclusions(
    exclusions_out: Path,
    new_benchmarks: dict[str, dict[str, Any]],
    *,
    seed: int,
) -> dict[str, Any]:
    """Merge ``new_benchmarks`` into an existing ``exclusions_out`` JSON file without wiping other suites.

    Fails closed if an existing ``exclusions_out`` file cannot be read or parsed as a valid exclusions object.
    """
    exclusions_out = exclusions_out.resolve()
    merged_benchmarks: dict[str, dict[str, Any]] = {}
    if exclusions_out.exists():
        if not exclusions_out.is_file():
            raise OSError(f"Existing exclusions path is not a regular file: {exclusions_out}")
        try:
            existing = json.loads(exclusions_out.read_text(encoding="utf-8"))
        except Exception as exc:
            raise ValueError(f"Corrupt existing exclusions file (refusing to overwrite): {exclusions_out}: {exc}") from exc
        if not isinstance(existing, dict) or not isinstance(existing.get("benchmarks"), dict):
            raise ValueError(f"Invalid existing exclusions schema (expected object with 'benchmarks' dict): {exclusions_out}")
        for suite_name, suite_payload in existing["benchmarks"].items():
            if isinstance(suite_payload, dict):
                merged_benchmarks[str(suite_name)] = dict(suite_payload)

    for suite_name, suite_payload in new_benchmarks.items():
        merged_benchmarks[str(suite_name)] = dict(suite_payload)

    merged_excluded_ids: set[str] = set()
    for suite_payload in merged_benchmarks.values():
        for key in ("excluded_ids", "task_ids", "slugs", "db_ids", "source_groups", "doc_ids", "question_ids"):
            vals = suite_payload.get(key)
            if isinstance(vals, list):
                merged_excluded_ids.update(str(v).strip() for v in vals if str(v or "").strip())

    exclusions_payload = {
        "schema": "natlang.public-10x-benchmark-exclusions/v1",
        "generated_at": _utc_timestamp(),
        "seed": seed,
        "count": len(merged_excluded_ids),
        "excludedIds": sorted(merged_excluded_ids),
        "benchmarks": merged_benchmarks,
    }
    exclusions_out.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = exclusions_out.with_suffix(exclusions_out.suffix + ".tmp")
    tmp_path.write_text(json.dumps(exclusions_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp_path, exclusions_out)
    return exclusions_payload


def materialize_public_10x_suite(
    *,
    out_dir: Path,
    exclusions_out: Path,
    suites: tuple[str, ...] = ALL_SUITES,
    terminal_bench_count: int = 30,
    bigcodebench_count: int = 40,
    aider_count: int = 25,
    bird_count: int = 44,
    oolong_count: int = 30,
    contractnli_count: int = 15,
    scifact_count: int = 15,
    docker_image: str = "natlang-swe-py312:v4",
    bird_root: Path | None = None,
    contractnli_root: Path | None = None,
    evidence_ir_root: Path | None = None,
    oolong_cache_dir: Path | None = None,
    seed: int = 20261220,
) -> dict[str, Any]:
    out_dir = out_dir.resolve()
    oracle_dir = out_dir / "_oracle"
    ws_root = out_dir / "workspaces"
    out_dir.mkdir(parents=True, exist_ok=True)
    oracle_dir.mkdir(parents=True, exist_ok=True)
    ws_root.mkdir(parents=True, exist_ok=True)

    verifiers = write_public_verifiers(oracle_dir)

    all_tasks: list[dict[str, Any]] = []
    coding_tasks: list[dict[str, Any]] = []
    knowledge_tasks: list[dict[str, Any]] = []
    suite_manifests: dict[str, Any] = {}
    excl_benchmarks: dict[str, Any] = {}
    global_excluded_ids: set[str] = set()

    for suite in suites:
        if suite == "terminal_bench_2_1":
            stasks, sman, sexcl = materialize_terminal_bench_2_1(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                count=terminal_bench_count,
                docker_image=docker_image,
            )
        elif suite == "bigcodebench_hard":
            stasks, sman, sexcl = materialize_bigcodebench_hard(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                verify_bcb_py=verifiers["bigcodebench"],
                count=bigcodebench_count,
                seed=seed,
            )
        elif suite == "aider_polyglot":
            stasks, sman, sexcl = materialize_aider_polyglot(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                verify_aider_js=verifiers["aider_js"],
                verify_aider_cpp=verifiers["aider_cpp"],
                count=aider_count,
                seed=seed,
                docker_image=docker_image,
            )
        elif suite == "bird_sql_dev":
            stasks, sman, sexcl = materialize_bird_sql_dev(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                verify_bird_py=verifiers["bird_ex"],
                bird_root=bird_root,
                count=bird_count,
                seed=seed,
            )
        elif suite == "oolong_synth_test":
            stasks, sman, sexcl = materialize_oolong_synth_test(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                verify_oolong_py=verifiers["oolong"],
                oolong_cache_dir=oolong_cache_dir,
                count=oolong_count,
                seed=seed,
            )
        elif suite == "contractnli_scifact_test":
            stasks, sman, sexcl = materialize_contractnli_scifact_test(
                out_dir=out_dir,
                oracle_dir=oracle_dir,
                ws_root=ws_root,
                verifiers=verifiers,
                contractnli_root=contractnli_root,
                evidence_ir_root=evidence_ir_root,
                contractnli_count=contractnli_count,
                scifact_count=scifact_count,
                seed=seed,
            )
        else:
            raise ValueError(f"Unknown suite: {suite}")

        _save_json(out_dir / suite / "tasks.json", stasks)
        suite_manifests[suite] = sman
        excl_benchmarks[suite] = sexcl
        global_excluded_ids.update(sexcl.get("excluded_ids") or [])
        all_tasks.extend(stasks)
        if suite in CODING_SUITES:
            coding_tasks.extend(stasks)
        else:
            knowledge_tasks.extend(stasks)

    _save_json(out_dir / "all_tasks.json", all_tasks)
    _save_json(out_dir / "coding_tasks.json", coding_tasks)
    _save_json(out_dir / "knowledge_work_tasks.json", knowledge_tasks)

    exclusions_out = exclusions_out.resolve()
    merge_public_10x_exclusions(exclusions_out, excl_benchmarks, seed=seed)

    manifest = {
        "schema": "natlang.public-10x-benchmark-manifest/v1",
        "generated_at": _utc_timestamp(),
        "out_dir": str(out_dir),
        "oracle_dir": str(oracle_dir),
        "exclusions_path": str(exclusions_out),
        "docker_image": docker_image,
        "seed": seed,
        "totals": {
            "all": len(all_tasks),
            "coding": len(coding_tasks),
            "knowledge_work": len(knowledge_tasks),
            "per_suite": {s: suite_manifests[s]["included"] for s in suite_manifests},
        },
        "suites": suite_manifests,
    }
    _save_json(out_dir / "manifest.json", manifest)
    return manifest


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Materialize Public 10x Externalization Benchmark Suite (6 public suites).")
    ap.add_argument("--out-dir", default="", help="Output directory for materialized tasks, workspaces, and _oracle/")
    ap.add_argument(
        "--exclusions-out",
        default=str(REPO_ROOT / "training" / "public-10x-benchmark-exclusions.json"),
        help="Path to write fail-closed benchmark exclusion registry JSON.",
    )
    ap.add_argument(
        "--suites",
        default="all",
        help=f"Comma-separated subset of suites or 'all' ({','.join(ALL_SUITES)})",
    )
    ap.add_argument("--terminal-bench-count", type=int, default=30)
    ap.add_argument("--bigcodebench-count", type=int, default=40)
    ap.add_argument("--aider-count", type=int, default=25)
    ap.add_argument("--bird-count", type=int, default=44)
    ap.add_argument("--oolong-count", type=int, default=30)
    ap.add_argument("--contractnli-count", type=int, default=15)
    ap.add_argument("--scifact-count", type=int, default=15)
    ap.add_argument("--docker-image", default="natlang-swe-py312:v4")
    ap.add_argument("--bird-root", default="")
    ap.add_argument("--contractnli-root", default="")
    ap.add_argument("--evidence-ir-root", default="")
    ap.add_argument("--oolong-cache-dir", default="")
    ap.add_argument("--seed", type=int, default=20261220)
    args = ap.parse_args(argv)

    out_dir = Path(args.out_dir).expanduser() if args.out_dir else _default_out_dir()
    suites = ALL_SUITES if args.suites.strip().lower() == "all" else tuple(s.strip() for s in args.suites.split(",") if s.strip())
    manifest = materialize_public_10x_suite(
        out_dir=out_dir,
        exclusions_out=Path(args.exclusions_out).expanduser(),
        suites=suites,
        terminal_bench_count=args.terminal_bench_count,
        bigcodebench_count=args.bigcodebench_count,
        aider_count=args.aider_count,
        bird_count=args.bird_count,
        oolong_count=args.oolong_count,
        contractnli_count=args.contractnli_count,
        scifact_count=args.scifact_count,
        docker_image=args.docker_image,
        bird_root=Path(args.bird_root).expanduser() if args.bird_root else None,
        contractnli_root=Path(args.contractnli_root).expanduser() if args.contractnli_root else None,
        evidence_ir_root=Path(args.evidence_ir_root).expanduser() if args.evidence_ir_root else None,
        oolong_cache_dir=Path(args.oolong_cache_dir).expanduser() if args.oolong_cache_dir else None,
        seed=args.seed,
    )
    print(json.dumps(manifest["totals"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
