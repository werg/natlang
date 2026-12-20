#!/usr/bin/env python3
"""Materialize broad agentic & knowledge-work tasks for `natlang evolve` and online RL.

Produces clean, git-sandboxed, oracle-verified `DomainTaskSpec` JSON files across two
NatLang-native living domains with strict train vs holdout isolation and external oracles
stored strictly outside every task workspace under `<staging-dir>/_oracle/`:

1. `domains/data-analytics`:
   - `sql-sqlite-analytics`: Real BIRD SQLite databases (`train_databases` -> `train`,
     `dev_databases` -> `holdout`, zero DB overlap). Reads standard BIRD `train.json` /
     `dev.json` when present under `--bird-root`; otherwise deterministically synthesizes
     multi-table JOIN, NULL-safe ratio, and HAVING aggregation queries from each real
     database's actual schema and foreign keys, executing gold SQL against the read-only DB.
   - `data-spreadsheet-finance`: Deterministic multi-CSV financial ledger & budget
     reconciliation tasks (FX conversion, parenthesized accounting negatives, duplicate IDs,
     voided rows, gross margin & budget variance) with disjoint train/holdout company seeds.

2. `domains/legal-evidence`:
   - `legal-contract-nda`: Real ContractNLI NDAs (`train.json` -> `train`, `test.json` ->
     `holdout`, with cross-split near-duplicate prefix/shingle filtering). Verifies exact
     `entailed`/`contradicted`/`not_mentioned` labels plus grounded `span_id` citations.
   - `research-evidence-synthesis`: Real multi-document claim verification packets (SciFact
     `claims_train.jsonl` -> `train`, `claims_dev.jsonl` -> `holdout` with strict zero
     `doc_id` overlap between splits). Verifies exact `SUPPORT`/`CONTRADICT`/`NOT_ENOUGH_INFO`
     labels plus `(doc_id, sentences)` evidence citations.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import random
import re
import shlex
import shutil
import sqlite3
import stat
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]

CONTRACTNLI_CHOICE_MAP: dict[str, str] = {
    "Entailment": "entailed",
    "Contradiction": "contradicted",
    "NotMentioned": "not_mentioned",
}

SHINGLE_K = 5
PREFIX_CHARS = 200
NEAR_DUP_JACCARD = 0.45


# --------------------------------------------------------------------------- Default Path Resolution


def _resolve_logical_path(root_name: str, *rel: str) -> Path | None:
    try:
        training_pkg = str(REPO_ROOT / "training" / "neuralese")
        if training_pkg not in sys.path:
            sys.path.insert(0, training_pkg)
        from natlang_neuralese.common import paths as nl_paths  # type: ignore

        return nl_paths.resolve(root_name, *rel)
    except Exception:
        return None


def default_bird_root() -> Path | None:
    env_val = os.environ.get("NATLANG_BIRD_ROOT")
    if env_val:
        return Path(env_val).expanduser()
    cand = _resolve_logical_path("data_nvme", "bird-sqlite")
    if cand is not None and cand.is_dir():
        return cand
    return None


def default_contractnli_root() -> Path | None:
    env_val = os.environ.get("NATLANG_CONTRACTNLI_ROOT")
    if env_val:
        return Path(env_val).expanduser()
    vendor_cand = REPO_ROOT / "vendor" / "datasets" / "contract-nli-20261004" / "data"
    if (vendor_cand / "train.json").is_file() and (vendor_cand / "test.json").is_file():
        return vendor_cand
    return None


def default_evidence_root() -> Path | None:
    env_val = os.environ.get("NATLANG_EVIDENCE_IR_ROOT")
    if env_val:
        return Path(env_val).expanduser()
    vendor_cand = REPO_ROOT / "vendor" / "datasets" / "scifact-20261004" / "data"
    if (vendor_cand / "corpus.jsonl").is_file() and (vendor_cand / "claims_train.jsonl").is_file():
        return vendor_cand
    return None


def _resolve_contractnli_dir(raw_root: Path | None) -> Path | None:
    if raw_root is None:
        return None
    for cand in (raw_root, raw_root / "data"):
        if (cand / "train.json").is_file() and (cand / "test.json").is_file():
            return cand
    return None


def _resolve_scifact_dir(raw_root: Path | None) -> Path | None:
    if raw_root is None:
        return None
    for cand in (raw_root, raw_root / "data"):
        if (
            (cand / "corpus.jsonl").is_file()
            and (cand / "claims_train.jsonl").is_file()
            and (cand / "claims_dev.jsonl").is_file()
        ):
            return cand
    return None


# --------------------------------------------------------------------------- Shared Workspace & Git Helpers


def _git_init_workspace(ws: Path, commit_msg: str) -> None:
    if (ws / ".git").exists():
        shutil.rmtree(ws / ".git")
    subprocess.run(["git", "init", "-q"], cwd=ws, check=True)
    subprocess.run(["git", "config", "user.name", "natlang-evolve"], cwd=ws, check=True)
    subprocess.run(["git", "config", "user.email", "evolve@natlang.local"], cwd=ws, check=True)
    subprocess.run(["git", "add", "-A", "-f"], cwd=ws, check=True)
    subprocess.run(["git", "commit", "-q", "-m", commit_msg], cwd=ws, check=True)


def _quote_sql_ident(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def _round_half_up(value: float, decimals: int = 2) -> float:
    factor = 10**decimals
    sign = -1 if value < 0 else 1
    return (sign * int(abs(value) * factor + 0.5 + 1e-12)) / factor


def _normalize_sql_rows(rows: list[tuple[Any, ...]], decimals: int = 4) -> list[list[Any]]:
    out: list[list[Any]] = []
    for row in rows:
        norm_row: list[Any] = []
        for cell in row:
            if cell is None:
                norm_row.append(None)
            elif isinstance(cell, bool):
                norm_row.append(int(cell))
            elif isinstance(cell, int):
                norm_row.append(cell)
            elif isinstance(cell, float):
                norm_row.append(round(cell, decimals))
            else:
                s = str(cell).strip()
                norm_row.append(s)
        out.append(norm_row)
    return out


# --------------------------------------------------------------------------- External Oracle Verifier Scripts


def _write_verifiers(oracle_dir: Path) -> dict[str, Path]:
    oracle_dir.mkdir(parents=True, exist_ok=True)

    verify_sql = oracle_dir / "verify_sql.py"
    verify_sql.write_text(
        '''#!/usr/bin/env python3
"""External oracle verifier for SQLite analytics tasks."""
import json
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path

oracle_path = Path(sys.argv[1])
query_path = Path(sys.argv[2])
db_path = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("database.sqlite")

if not query_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {query_path}"}))
    sys.exit(1)
if not db_path.exists():
    print(json.dumps({"passed": False, "error": f"missing database {db_path}"}))
    sys.exit(1)

raw_sql = query_path.read_text(encoding="utf-8").strip()
# Strip optional markdown code fences if an agent emitted them accidentally.
if raw_sql.startswith("```"):
    lines = [ln for ln in raw_sql.splitlines() if not ln.strip().startswith("```")]
    raw_sql = "\\n".join(lines).strip()

# Strip leading SQL comments to inspect statement verb safely.
cleaned = re.sub(r"(?m)^\\s*--.*$", "", raw_sql)
cleaned = re.sub(r"/\\*.*?\\*/", "", cleaned, flags=re.S).strip().rstrip(";").strip()

if not cleaned:
    print(json.dumps({"passed": False, "error": "empty query.sql"}))
    sys.exit(1)
if not re.match(r"^(SELECT|WITH)\\b", cleaned, flags=re.I):
    print(json.dumps({"passed": False, "error": "only read-only SELECT/WITH queries are allowed"}))
    sys.exit(1)
if ";" in cleaned:
    print(json.dumps({"passed": False, "error": "multiple SQL statements are not allowed"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
expected_rows = oracle["expected_rows"]
ordered = bool(oracle.get("ordered", False))


def norm_cell(val):
    if val is None:
        return ("N", "NULL")
    if isinstance(val, bool):
        return ("F", float(int(val)))
    if isinstance(val, (int, float)):
        if not math.isfinite(float(val)):
            return ("S", str(val))
        return ("F", round(float(val), 3))
    s = str(val).strip()
    if re.fullmatch(r"-?\\d+(?:\\.\\d+)?", s):
        f = float(s)
        if math.isfinite(f):
            return ("F", round(f, 3))
    return ("S", s)


def norm_rows(rows):
    return [tuple(norm_cell(c) for c in row) for row in rows]


deadline = time.monotonic() + 15.0
conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10000)
try:
    actual_raw = conn.execute(cleaned).fetchall()
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"SQL execution error: {exc}"}))
    sys.exit(1)
finally:
    conn.close()

exp_norm = norm_rows(expected_rows)
act_norm = norm_rows(actual_raw)

if ordered:
    passed = exp_norm == act_norm
else:
    passed = Counter(exp_norm) == Counter(act_norm)

report = {
    "passed": passed,
    "ordered": ordered,
    "expected_row_count": len(exp_norm),
    "actual_row_count": len(act_norm),
}
if not passed:
    report["expected_preview"] = expected_rows[:3]
    report["actual_preview"] = [list(r) for r in actual_raw[:3]]
print(json.dumps(report, ensure_ascii=False))
sys.exit(0 if passed else 1)
''',
        encoding="utf-8",
    )

    verify_finance = oracle_dir / "verify_finance_report.py"
    verify_finance.write_text(
        '''#!/usr/bin/env python3
"""External oracle verifier for financial CSV/JSON reconciliation tasks."""
import json
import math
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1])
report_path = Path(sys.argv[2])

if not report_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {report_path}"}))
    sys.exit(1)

try:
    pred = json.loads(report_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(pred, dict):
    print(json.dumps({"passed": False, "error": "report.json must be a JSON object"}))
    sys.exit(1)

expected = json.loads(oracle_path.read_text(encoding="utf-8"))["expected"]
errors = []


def check_num(field, exp_val, act_val, tol=0.02):
    if exp_val is None:
        if act_val is not None:
            errors.append(f"{field}: expected null, got {act_val!r}")
        return
    if not isinstance(act_val, (int, float)) or isinstance(act_val, bool) or not math.isfinite(float(act_val)):
        errors.append(f"{field}: expected numeric {exp_val}, got {act_val!r}")
        return
    if abs(float(act_val) - float(exp_val)) > tol:
        errors.append(f"{field}: expected {exp_val}, got {act_val}")


if str(pred.get("currency", "")).upper() != str(expected["currency"]).upper():
    errors.append(f"currency: expected {expected['currency']}, got {pred.get('currency')!r}")

for int_key in ("dropped_duplicates", "voided_rows"):
    if pred.get(int_key) != expected[int_key]:
        errors.append(f"{int_key}: expected {expected[int_key]}, got {pred.get(int_key)!r}")

for num_key in (
    "total_revenue",
    "total_cogs",
    "total_opex",
    "gross_profit",
    "gross_margin_pct",
    "net_income",
    "budget_variance",
):
    check_num(num_key, expected[num_key], pred.get(num_key))

exp_depts = expected["departments"]
act_depts = pred.get("departments")
if not isinstance(act_depts, dict):
    errors.append("departments must be an object keyed by department name")
else:
    if set(act_depts.keys()) != set(exp_depts.keys()):
        errors.append(f"departments keys mismatch: expected {sorted(exp_depts)}, got {sorted(act_depts)}")
    for dname, dexp in exp_depts.items():
        dact = act_depts.get(dname)
        if not isinstance(dact, dict):
            errors.append(f"departments.{dname} must be an object")
            continue
        for k in ("revenue", "cogs", "opex", "net_income", "budget", "budget_variance", "gross_margin_pct"):
            check_num(f"departments.{dname}.{k}", dexp[k], dact.get(k))

passed = len(errors) == 0
print(json.dumps({"passed": passed, "error_count": len(errors), "errors": errors[:10]}, ensure_ascii=False))
sys.exit(0 if passed else 1)
''',
        encoding="utf-8",
    )

    verify_contractnli = oracle_dir / "verify_contractnli.py"
    verify_contractnli.write_text(
        '''#!/usr/bin/env python3
"""External oracle verifier for ContractNLI clause audit + span citation tasks."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1])
audit_path = Path(sys.argv[2])

if not audit_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {audit_path}"}))
    sys.exit(1)

try:
    raw = json.loads(audit_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(raw, dict):
    print(json.dumps({"passed": False, "error": "audit.json must be a JSON object"}))
    sys.exit(1)

verdicts = raw.get("verdicts") if isinstance(raw.get("verdicts"), dict) else raw
oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
expected = oracle["clauses"]
num_spans = int(oracle["num_spans"])

label_ok = 0
span_ok = 0
errors = []

for cid, gold in expected.items():
    entry = verdicts.get(cid)
    if not isinstance(entry, dict):
        errors.append(f"{cid}: missing object verdict")
        continue
    pred_label = str(entry.get("label") or "").strip().lower()
    gold_label = gold["label"]
    if pred_label == gold_label:
        label_ok += 1
    else:
        errors.append(f"{cid}: expected label={gold_label}, got {pred_label!r}")
        continue

    pred_spans_raw = entry.get("evidence_spans")
    if not isinstance(pred_spans_raw, list) or not all(
        isinstance(x, int) and not isinstance(x, bool) for x in pred_spans_raw
    ):
        errors.append(f"{cid}: evidence_spans must be an array of integer span_ids")
        continue

    if any(x < 0 or x >= num_spans for x in pred_spans_raw):
        errors.append(f"{cid}: out-of-bounds span_id in {pred_spans_raw} (num_spans={num_spans})")
        continue

    gold_spans = set(gold["evidence_spans"])
    pred_spans = set(pred_spans_raw)
    if gold_label == "not_mentioned":
        if len(pred_spans) == 0:
            span_ok += 1
        else:
            errors.append(f"{cid}: not_mentioned must have empty evidence_spans, got {sorted(pred_spans)}")
    else:
        if pred_spans and (pred_spans & gold_spans):
            span_ok += 1
        else:
            errors.append(
                f"{cid}: cited spans {sorted(pred_spans)} do not overlap gold evidence spans {sorted(gold_spans)}"
            )

total = len(expected)
passed = (label_ok == total) and (span_ok == total) and (len(errors) == 0)
print(
    json.dumps(
        {
            "passed": passed,
            "total_clauses": total,
            "label_correct": label_ok,
            "span_grounded_correct": span_ok,
            "errors": errors[:10],
        },
        ensure_ascii=False,
    )
)
sys.exit(0 if passed else 1)
''',
        encoding="utf-8",
    )

    verify_evidence = oracle_dir / "verify_evidence_synthesis.py"
    verify_evidence.write_text(
        '''#!/usr/bin/env python3
"""External oracle verifier for multi-document evidence synthesis & citation tasks."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1])
verdicts_path = Path(sys.argv[2])

if not verdicts_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {verdicts_path}"}))
    sys.exit(1)

try:
    raw = json.loads(verdicts_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

rows = raw.get("verdicts") if isinstance(raw, dict) and isinstance(raw.get("verdicts"), list) else raw
if not isinstance(rows, list):
    print(json.dumps({"passed": False, "error": "verdicts.json must be an array or {verdicts: [...]}"}))
    sys.exit(1)

pred_by_id = {}
for item in rows:
    if isinstance(item, dict) and "claim_id" in item:
        pred_by_id[str(item["claim_id"])] = item

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
doc_lengths = {int(k): int(v) for k, v in oracle["doc_sentence_counts"].items()}
gold_claims = oracle["claims"]

label_ok = 0
citation_ok = 0
errors = []

for cid, gold in gold_claims.items():
    pred = pred_by_id.get(str(cid))
    if not isinstance(pred, dict):
        errors.append(f"claim {cid}: missing verdict")
        continue
    pred_label = str(pred.get("label") or "").strip().upper()
    gold_label = str(gold["label"]).upper()
    if pred_label == gold_label:
        label_ok += 1
    else:
        errors.append(f"claim {cid}: expected {gold_label}, got {pred_label!r}")
        continue

    ev_list = pred.get("evidence")
    if not isinstance(ev_list, list):
        errors.append(f"claim {cid}: evidence must be a list")
        continue

    if gold_label == "NOT_ENOUGH_INFO":
        if len(ev_list) == 0:
            citation_ok += 1
        else:
            errors.append(f"claim {cid}: NOT_ENOUGH_INFO requires empty evidence list")
        continue

    if not ev_list:
        errors.append(f"claim {cid}: {gold_label} requires at least one evidence citation")
        continue

    # Validate bounds and check overlap with any gold rationale set for that doc_id.
    cited_map = {}
    bad_citation = False
    for ev in ev_list:
        if not isinstance(ev, dict) or "doc_id" not in ev or not isinstance(ev.get("sentences"), list):
            errors.append(f"claim {cid}: malformed evidence entry {ev!r}")
            bad_citation = True
            break
        try:
            did = int(ev["doc_id"])
        except Exception:
            errors.append(f"claim {cid}: non-integer doc_id {ev.get('doc_id')!r}")
            bad_citation = True
            break
        if did not in doc_lengths:
            errors.append(f"claim {cid}: unknown doc_id {did}")
            bad_citation = True
            break
        sents = ev["sentences"]
        if not sents or not all(isinstance(s, int) and not isinstance(s, bool) and 0 <= s < doc_lengths[did] for s in sents):
            errors.append(f"claim {cid}: invalid sentence indices {sents!r} for doc_id {did}")
            bad_citation = True
            break
        cited_map.setdefault(did, set()).update(sents)
    if bad_citation:
        continue

    # Must match a gold document and overlap at least one gold evidence rationale sentence.
    matched_gold = False
    for gdoc_str, rationales in gold["evidence"].items():
        gdoc = int(gdoc_str)
        pred_sents = cited_map.get(gdoc, set())
        if not pred_sents:
            continue
        for rat in rationales:
            gold_sents = set(int(s) for s in rat.get("sentences", []))
            if pred_sents & gold_sents:
                matched_gold = True
                break
        if matched_gold:
            break
    if matched_gold:
        citation_ok += 1
    else:
        errors.append(f"claim {cid}: citations do not overlap gold evidence")

total = len(gold_claims)
passed = (label_ok == total) and (citation_ok == total) and (len(errors) == 0)
print(
    json.dumps(
        {
            "passed": passed,
            "total_claims": total,
            "label_correct": label_ok,
            "citation_grounded_correct": citation_ok,
            "errors": errors[:10],
        },
        ensure_ascii=False,
    )
)
sys.exit(0 if passed else 1)
''',
        encoding="utf-8",
    )

    for p in (verify_sql, verify_finance, verify_contractnli, verify_evidence):
        p.chmod(0o755)

    return {
        "sql": verify_sql,
        "finance": verify_finance,
        "contractnli": verify_contractnli,
        "evidence": verify_evidence,
    }


# --------------------------------------------------------------------------- 1A. BIRD SQLite Tasks


BIRD_DEV_EXCLUDED_DBS: frozenset[str] = frozenset({
    "california_schools",
    "card_games",
    "codebase_community",
    "debit_card_specializing",
    "european_football_2",
    "financial",
    "formula_1",
    "student_club",
    "superhero",
    "thrombosis_prediction",
    "toxicology",
})


def _stage_readonly_sqlite(src_db: Path, readonly_dir: Path, split_tag: str, db_id: str) -> Path:
    dest_dir = readonly_dir / split_tag
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{db_id}.sqlite"
    target = src_db.resolve()
    if dest.is_symlink():
        if dest.resolve() == target:
            return dest
        dest.unlink()
    elif dest.exists():
        dest.unlink()
    dest.symlink_to(target)
    return dest


def _exec_readonly_sql(db_path: Path, sql: str, timeout_s: float = 3.0) -> list[tuple[Any, ...]] | None:
    deadline = time.monotonic() + timeout_s
    conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
    conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10000)
    try:
        return conn.execute(sql).fetchall()
    except Exception:
        return None
    finally:
        conn.close()


def _introspect_db_candidates(db_path: Path, db_id: str) -> list[dict[str, Any]]:
    """Synthesize diverse, verified analytical SQL queries from a real SQLite database."""
    conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
    try:
        tables = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        table_info: dict[str, list[dict[str, Any]]] = {}
        table_fks: dict[str, list[tuple[str, str, str]]] = {}
        table_counts: dict[str, int] = {}
        for t in tables:
            qt = _quote_sql_ident(t)
            try:
                cnt = int(conn.execute(f"SELECT COUNT(*) FROM {qt}").fetchone()[0])
            except Exception:
                continue
            if cnt < 5:
                continue
            table_counts[t] = cnt
            cols = []
            for cid, name, ctype, notnull, dflt, pk in conn.execute(f"PRAGMA table_info({qt})").fetchall():
                cols.append(
                    {
                        "name": str(name),
                        "type": str(ctype or "").upper(),
                        "pk": bool(pk),
                    }
                )
            table_info[t] = cols
            fks: list[tuple[str, str, str]] = []
            for fk in conn.execute(f"PRAGMA foreign_key_list({qt})").fetchall():
                # (id, seq, table, from, to, on_update, on_delete, match)
                ref_table, from_col, to_col = str(fk[2]), str(fk[3]), str(fk[4] or "")
                if ref_table in tables and from_col:
                    if not to_col:
                        ref_pks = [c["name"] for c in table_info.get(ref_table, []) if c["pk"]]
                        to_col = ref_pks[0] if ref_pks else from_col
                    fks.append((from_col, ref_table, to_col))
            table_fks[t] = fks

        # Pick numeric and categorical columns per table using bounded probes.
        numeric_cols: dict[str, list[str]] = {}
        label_cols: dict[str, list[str]] = {}
        for t, cols in table_info.items():
            qt = _quote_sql_ident(t)
            nums: list[str] = []
            labels: list[str] = []
            for col in cols:
                cname = col["name"]
                ctype = col["type"]
                qc = _quote_sql_ident(cname)
                low = cname.lower()
                is_id_like = col["pk"] or low == "id" or low.endswith("_id") or low.endswith("id")
                if any(k in ctype for k in ("INT", "REAL", "NUM", "FLOAT", "DOUBLE", "DEC")) and not is_id_like:
                    try:
                        row = conn.execute(
                            f"SELECT COUNT(DISTINCT {qc}), MIN(CAST({qc} AS REAL)), MAX(CAST({qc} AS REAL)) "
                            f"FROM (SELECT {qc} FROM {qt} WHERE {qc} IS NOT NULL LIMIT 1000)"
                        ).fetchone()
                        if row and int(row[0] or 0) >= 3 and row[1] is not None and row[2] is not None and row[1] != row[2]:
                            nums.append(cname)
                    except Exception:
                        pass
                elif (any(k in ctype for k in ("CHAR", "TEXT", "CLOB")) or ctype == "") and not col["pk"]:
                    try:
                        row = conn.execute(
                            f"SELECT COUNT(DISTINCT {qc}), MAX(LENGTH(CAST({qc} AS TEXT))) "
                            f"FROM (SELECT {qc} FROM {qt} WHERE {qc} IS NOT NULL AND TRIM(CAST({qc} AS TEXT)) != '' LIMIT 1000)"
                        ).fetchone()
                        if row and 2 <= int(row[0] or 0) <= 60 and int(row[1] or 0) <= 80:
                            labels.append(cname)
                    except Exception:
                        pass
            numeric_cols[t] = nums
            label_cols[t] = labels
    finally:
        conn.close()

    candidates: list[dict[str, Any]] = []

    # Template 1: Multi-table JOIN + non-null numeric AVG + tie-broken TOP 5.
    for child, fks in table_fks.items():
        if not numeric_cols.get(child):
            continue
        for from_col, parent, to_col in fks:
            if parent == child or not label_cols.get(parent):
                continue
            parent_label = label_cols[parent][0]
            metric = numeric_cols[child][0]
            qc, qp = _quote_sql_ident(child), _quote_sql_ident(parent)
            qfrom, qto = _quote_sql_ident(from_col), _quote_sql_ident(to_col)
            qlabel, qmetric = _quote_sql_ident(parent_label), _quote_sql_ident(metric)
            sql = (
                f"SELECT p.{qlabel}, COUNT(*) AS row_count, ROUND(AVG(CAST(c.{qmetric} AS REAL)), 2) AS avg_metric "
                f"FROM {qc} AS c "
                f"JOIN {qp} AS p ON c.{qfrom} = p.{qto} "
                f"WHERE p.{qlabel} IS NOT NULL AND TRIM(CAST(p.{qlabel} AS TEXT)) != '' AND c.{qmetric} IS NOT NULL "
                f"GROUP BY p.{qlabel} "
                f"ORDER BY avg_metric DESC, row_count DESC, p.{qlabel} ASC "
                f"LIMIT 5"
            )
            rows = _exec_readonly_sql(db_path, sql)
            if rows and 2 <= len(rows) <= 5:
                candidates.append(
                    {
                        "template": "join_topk_avg",
                        "sql": sql,
                        "ordered": True,
                        "expected_rows": _normalize_sql_rows(rows),
                        "question": (
                            f"Using `{db_id}` (`database.sqlite`), join table `{child}` to `{parent}` on "
                            f"`{child}.{from_col} = {parent}.{to_col}`.\n"
                            f"Filter out rows where `{parent}.{parent_label}` is NULL or blank, or where `{child}.{metric}` is NULL.\n"
                            f"Group by `{parent}.{parent_label}` and return exactly 3 columns:\n"
                            f"  1. `{parent}.{parent_label}`\n"
                            f"  2. matched row count (`COUNT(*)`)\n"
                            f"  3. average of `{child}.{metric}` as a floating-point number rounded to 2 decimal places (`ROUND(AVG(CAST(... AS REAL)), 2)`)\n"
                            f"Order by average descending, then row count descending, then `{parent}.{parent_label}` ascending, and limit to the top 5 rows."
                        ),
                        "trap_kind": "join_and_float_cast",
                    }
                )
                break
        if candidates:
            break

    # Template 2: Two-numeric ratio or NULL-safe grouped HAVING summary.
    for t in sorted(table_counts.keys()):
        labels = label_cols.get(t, [])
        nums = numeric_cols.get(t, [])
        if labels and nums:
            cat = labels[0]
            metric = nums[0]
            qt, qcat, qm = _quote_sql_ident(t), _quote_sql_ident(cat), _quote_sql_ident(metric)
            sql = (
                f"SELECT {qcat}, COUNT(*) AS total_rows, "
                f"ROUND(SUM(CAST({qm} AS REAL)), 2) AS total_metric, "
                f"ROUND(AVG(CAST({qm} AS REAL)), 2) AS avg_metric "
                f"FROM {qt} "
                f"WHERE {qcat} IS NOT NULL AND TRIM(CAST({qcat} AS TEXT)) != '' AND {qm} IS NOT NULL "
                f"GROUP BY {qcat} "
                f"HAVING COUNT(*) >= 2 "
                f"ORDER BY total_rows DESC, total_metric DESC, {qcat} ASC "
                f"LIMIT 8"
            )
            rows = _exec_readonly_sql(db_path, sql)
            if rows and 2 <= len(rows) <= 8:
                candidates.append(
                    {
                        "template": "grouped_having_summary",
                        "sql": sql,
                        "ordered": True,
                        "expected_rows": _normalize_sql_rows(rows),
                        "question": (
                            f"Using `{db_id}` (`database.sqlite`), query table `{t}` excluding rows where `{cat}` is NULL/blank "
                            f"or `{metric}` is NULL.\n"
                            f"Group by `{cat}`, keep only groups with at least 2 rows (`HAVING COUNT(*) >= 2`), and return exactly 4 columns:\n"
                            f"  1. `{cat}`\n"
                            f"  2. row count (`COUNT(*)`)\n"
                            f"  3. sum of `{metric}` rounded to 2 decimal places (`ROUND(SUM(CAST(... AS REAL)), 2)`)\n"
                            f"  4. average of `{metric}` rounded to 2 decimal places (`ROUND(AVG(CAST(... AS REAL)), 2)`)\n"
                            f"Order by row count descending, then sum descending, then `{cat}` ascending, and limit to 8 rows."
                        ),
                        "trap_kind": "null_filter_having_round",
                    }
                )
                break

    # Template 3: Join row-count distribution with share percentage (tests 100.0 float cast + NULLIF).
    for child, fks in table_fks.items():
        for from_col, parent, to_col in fks:
            if parent == child or not label_cols.get(parent):
                continue
            parent_label = label_cols[parent][0]
            qc, qp = _quote_sql_ident(child), _quote_sql_ident(parent)
            qfrom, qto, qlabel = _quote_sql_ident(from_col), _quote_sql_ident(to_col), _quote_sql_ident(parent_label)
            sql = (
                f"WITH joined AS ("
                f"  SELECT p.{qlabel} AS grp FROM {qc} AS c JOIN {qp} AS p ON c.{qfrom} = p.{qto} "
                f"  WHERE p.{qlabel} IS NOT NULL AND TRIM(CAST(p.{qlabel} AS TEXT)) != ''"
                f"), tot AS (SELECT COUNT(*) AS n FROM joined) "
                f"SELECT j.grp, COUNT(*) AS grp_count, "
                f"ROUND(100.0 * COUNT(*) / NULLIF((SELECT n FROM tot), 0), 2) AS pct_share "
                f"FROM joined AS j "
                f"GROUP BY j.grp "
                f"ORDER BY grp_count DESC, j.grp ASC "
                f"LIMIT 5"
            )
            rows = _exec_readonly_sql(db_path, sql)
            if rows and 2 <= len(rows) <= 5:
                candidates.append(
                    {
                        "template": "join_share_pct",
                        "sql": sql,
                        "ordered": True,
                        "expected_rows": _normalize_sql_rows(rows),
                        "question": (
                            f"Using `{db_id}` (`database.sqlite`), join `{child}` to `{parent}` on "
                            f"`{child}.{from_col} = {parent}.{to_col}`, excluding rows where `{parent}.{parent_label}` is NULL or blank.\n"
                            f"For each distinct `{parent}.{parent_label}`, return exactly 3 columns:\n"
                            f"  1. `{parent}.{parent_label}`\n"
                            f"  2. matched row count\n"
                            f"  3. percentage share of all matched non-blank rows, computed with floating-point division "
                            f"and rounded to 2 decimal places (`ROUND(100.0 * grp_count / total_matched, 2)`)\n"
                            f"Order by matched row count descending, then `{parent}.{parent_label}` ascending, and limit to the top 5 rows."
                        ),
                        "trap_kind": "integer_division_pct_share",
                    }
                )
                break
        if len(candidates) >= 3:
            break

    return candidates


def _load_explicit_bird_json(bird_root: Path, split_name: str) -> tuple[list[dict[str, Any]], Path | None]:
    if split_name == "train":
        json_cands = [bird_root / "train" / "train.json", bird_root / "train.json"]
        db_dir_cands = [bird_root / "train" / "train_databases", bird_root / "train_databases"]
    else:
        json_cands = [
            bird_root / "dev_20240627" / "dev.json",
            bird_root / "dev" / "dev.json",
            bird_root / "dev.json",
        ]
        db_dir_cands = [
            bird_root / "dev_20240627" / "dev_databases",
            bird_root / "dev" / "dev_databases",
            bird_root / "dev_databases",
        ]
    db_dir = next((d for d in db_dir_cands if d.is_dir()), None)
    json_file = next((p for p in json_cands if p.is_file()), None)
    if json_file is None:
        return [], db_dir
    rows = json.loads(json_file.read_text(encoding="utf-8"))
    return (rows if isinstance(rows, list) else []), db_dir


def materialize_bird_sql_tasks(
    *,
    bird_root: Path | None,
    staging_dir: Path,
    oracle_dir: Path,
    ws_root: Path,
    verify_sql_py: Path,
    n_train: int,
    n_holdout: int,
    max_db_mb: float,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if bird_root is None or not bird_root.is_dir():
        return [], [], {"available": False, "train_dbs": [], "holdout_dbs": []}

    readonly_dir = staging_dir / "_readonly_dbs"
    train_tasks: list[dict[str, Any]] = []
    holdout_tasks: list[dict[str, Any]] = []
    used_train_dbs: set[str] = set()
    used_holdout_dbs: set[str] = set()
    mode_used: dict[str, str] = {}

    for split_name, evolve_split, target_n in (
        ("train", "train", n_train),
        ("dev", "holdout", n_holdout),
    ):
        if target_n <= 0:
            continue
        explicit_rows, db_dir = _load_explicit_bird_json(bird_root, split_name)
        if db_dir is None:
            continue
        out_list = train_tasks if evolve_split == "train" else holdout_tasks
        used_dbs = used_train_dbs if evolve_split == "train" else used_holdout_dbs
        forbidden_dbs = (
            set(BIRD_DEV_EXCLUDED_DBS) if evolve_split == "train" else set(used_train_dbs)
        )

        # Mode A: Explicit BIRD train.json / dev.json present.
        if explicit_rows:
            mode_used[evolve_split] = "explicit_json"
            per_db_count: Counter[str] = Counter()
            for idx, item in enumerate(explicit_rows):
                if len(out_list) >= target_n:
                    break
                db_id = str(item.get("db_id") or "").strip()
                gold_sql = str(item.get("SQL") or item.get("query") or "").strip()
                question = str(item.get("question") or "").strip()
                evidence = str(item.get("evidence") or "").strip()
                if not db_id or not gold_sql or not question or db_id in forbidden_dbs:
                    continue
                if per_db_count[db_id] >= 3:
                    continue
                src_db = db_dir / db_id / f"{db_id}.sqlite"
                if not src_db.is_file() or (src_db.stat().st_size / (1024 * 1024)) > max_db_mb:
                    continue
                expected_raw = _exec_readonly_sql(src_db, gold_sql)
                if expected_raw is None or len(expected_raw) == 0 or len(expected_raw) > 200:
                    continue

                ro_db = _stage_readonly_sqlite(src_db, readonly_dir, evolve_split, db_id)
                qid = str(item.get("question_id") if item.get("question_id") is not None else idx)
                tid = f"da_sql_{evolve_split}_{db_id}_{qid}"
                ws = ws_root / tid
                ws.mkdir(parents=True, exist_ok=True)
                db_link = ws / "database.sqlite"
                if db_link.exists() or db_link.is_symlink():
                    db_link.unlink()
                db_link.symlink_to(ro_db.resolve())

                q_text = question + (f"\n\nDomain hint / evidence: {evidence}" if evidence else "")
                (ws / "question.txt").write_text(q_text + "\n", encoding="utf-8")
                (ws / "README.md").write_text(
                    f"# SQLite Analytics Task ({db_id})\n\n"
                    "Inspect the schema and sample rows of `database.sqlite` (read-only), then answer `question.txt` "
                    "by writing a single read-only SQL `SELECT` / `WITH ... SELECT` statement to `query.sql`.\n"
                    "Test `query.sql` against `database.sqlite` before finishing.\n",
                    encoding="utf-8",
                )
                _git_init_workspace(ws, f"init bird sql task {tid}")

                ordered = bool(re.search(r"\bORDER\s+BY\b", gold_sql, flags=re.I))
                oracle_file = oracle_dir / f"{tid}.json"
                oracle_file.write_text(
                    json.dumps(
                        {
                            "db_id": db_id,
                            "gold_sql": gold_sql,
                            "ordered": ordered,
                            "expected_rows": _normalize_sql_rows(expected_raw),
                        },
                        indent=2,
                        ensure_ascii=False,
                    )
                    + "\n",
                    encoding="utf-8",
                )
                out_list.append(
                    {
                        "id": tid,
                        "domain": "data-analytics",
                        "taskFamily": f"bird_sqlite:{db_id}",
                        "sourceGroup": f"bird-sqlite:{evolve_split}:{db_id}:{qid}",
                        "split": evolve_split,
                        "difficulty": "hard" if evolve_split == "holdout" else "medium",
                        "sandbox": "git",
                        "sourceDir": str(ws),
                        "verifierCommand": shlex.join(
                            [sys.executable, str(verify_sql_py), str(oracle_file), "query.sql", "database.sqlite"]
                        ),
                        "prompt": (
                            f"SQLite analytics task on `{db_id}` (`database.sqlite`):\n"
                            "Inspect the schema, foreign keys, NULL values, and sample rows of `database.sqlite`, "
                            "read `question.txt`, and write one verified read-only SQL query to `query.sql` that "
                            "returns the exact requested columns and rows."
                        ),
                        "tags": ["sql", "sqlite", "bird", "analytics", "schema", "join", "aggregation"],
                        "packages": ["sql-sqlite-analytics"],
                    }
                )
                used_dbs.add(db_id)
                per_db_count[db_id] += 1
            continue

        # Mode B: Schema-introspected verified analytics queries on real BIRD `.sqlite` databases.
        mode_used[evolve_split] = "schema_introspected_real_sqlite"
        db_paths = sorted(db_dir.glob("*/*.sqlite"), key=lambda p: (p.stat().st_size, p.parent.name))
        eligible_dbs = [
            p
            for p in db_paths
            if (p.stat().st_size / (1024 * 1024)) <= max_db_mb and p.parent.name not in forbidden_dbs
        ]

        # Pass 1: at most 1 task per DB for maximum schema diversity; Pass 2: fill remaining from distinct templates.
        db_candidates: list[tuple[Path, str, list[dict[str, Any]]]] = []
        for src_db in eligible_dbs:
            db_id = src_db.parent.name
            cands = _introspect_db_candidates(src_db, db_id)
            if cands:
                db_candidates.append((src_db, db_id, cands))

        for round_idx in range(3):
            if len(out_list) >= target_n:
                break
            for src_db, db_id, cands in db_candidates:
                if len(out_list) >= target_n:
                    break
                if round_idx >= len(cands):
                    continue
                cand = cands[round_idx]
                ro_db = _stage_readonly_sqlite(src_db, readonly_dir, evolve_split, db_id)
                tid = f"da_sql_{evolve_split}_{db_id}_{cand['template']}"
                ws = ws_root / tid
                ws.mkdir(parents=True, exist_ok=True)
                db_link = ws / "database.sqlite"
                if db_link.exists() or db_link.is_symlink():
                    db_link.unlink()
                db_link.symlink_to(ro_db.resolve())

                (ws / "question.txt").write_text(cand["question"] + "\n", encoding="utf-8")
                (ws / "README.md").write_text(
                    f"# SQLite Analytics Task ({db_id})\n\n"
                    "Inspect the schema (`sqlite_master`, `PRAGMA table_info`, `PRAGMA foreign_key_list`) and sample rows "
                    "of `database.sqlite` (read-only).\n"
                    "Write one clean read-only SQL query (`SELECT` or `WITH ... SELECT`) answering `question.txt` into "
                    "`query.sql`, and verify its output against `database.sqlite`.\n",
                    encoding="utf-8",
                )
                _git_init_workspace(ws, f"init bird sqlite task {tid}")

                oracle_file = oracle_dir / f"{tid}.json"
                oracle_file.write_text(
                    json.dumps(
                        {
                            "db_id": db_id,
                            "template": cand["template"],
                            "gold_sql": cand["sql"],
                            "ordered": bool(cand["ordered"]),
                            "expected_rows": cand["expected_rows"],
                        },
                        indent=2,
                        ensure_ascii=False,
                    )
                    + "\n",
                    encoding="utf-8",
                )
                out_list.append(
                    {
                        "id": tid,
                        "domain": "data-analytics",
                        "taskFamily": f"bird_sqlite:{db_id}:{cand['template']}",
                        "sourceGroup": f"bird-sqlite:{evolve_split}:{db_id}",
                        "split": evolve_split,
                        "difficulty": "hard" if evolve_split == "holdout" else "medium",
                        "trapKind": cand["trap_kind"],
                        "sandbox": "git",
                        "sourceDir": str(ws),
                        "verifierCommand": shlex.join(
                            [sys.executable, str(verify_sql_py), str(oracle_file), "query.sql", "database.sqlite"]
                        ),
                        "prompt": (
                            f"SQLite analytics task on `{db_id}` (`database.sqlite`):\n"
                            "Inspect `database.sqlite` schema and foreign keys, check for NULLs/blank strings and "
                            "integer-division rounding traps, and write one verified read-only SQL query to `query.sql` "
                            "matching the exact column order, rounding, and sort order specified in `question.txt`."
                        ),
                        "tags": ["sql", "sqlite", "bird", "analytics", "schema", "join", "aggregation"],
                        "packages": ["sql-sqlite-analytics"],
                    }
                )
                used_dbs.add(db_id)

    assert used_train_dbs.isdisjoint(used_holdout_dbs), "BIRD SQLite train/holdout DB leak detected"
    meta = {
        "available": True,
        "modes": mode_used,
        "train_dbs": sorted(used_train_dbs),
        "holdout_dbs": sorted(used_holdout_dbs),
    }
    return train_tasks, holdout_tasks, meta


# --------------------------------------------------------------------------- 1B. Verifiable Financial CSV Tasks


def _format_accounting(val: float, currency: str, rng: random.Random) -> str:
    sym = {"USD": "$", "EUR": "€", "GBP": "£", "CAD": "C$", "JPY": "¥"}.get(currency, "")
    abs_str = f"{abs(val):,.2f}"
    if val < 0:
        return f"({sym}{abs_str})" if rng.random() < 0.65 else f"-{sym}{abs_str}"
    return f"{sym}{abs_str}" if rng.random() < 0.7 else f"{abs_str}"


def materialize_finance_csv_tasks(
    *,
    oracle_dir: Path,
    ws_root: Path,
    verify_finance_py: Path,
    n_train: int,
    n_holdout: int,
    seed: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    train_companies = [
        ("northstar_cloud", ["Platform", "Enterprise", "Services", "Security"]),
        ("meridian_bio", ["Diagnostics", "Therapeutics", "LabOps", "Licensing"]),
        ("cobalt_freight", ["Ocean", "AirCargo", "Warehousing", "Customs"]),
        ("harbor_retail", ["Direct", "Wholesale", "Marketplace", "Subscriptions"]),
        ("summit_energy", ["Solar", "Storage", "GridServices", "Maintenance"]),
        ("veridian_media", ["Streaming", "Advertising", "Studios", "Licensing"]),
        ("redwood_robotics", ["Hardware", "Autonomy", "FleetSupport", "Training"]),
        ("cascade_fintech", ["Payments", "Treasury", "Lending", "Compliance"]),
        ("pioneer_agritech", ["Sensors", "Analytics", "Seeds", "FieldOps"]),
        ("alder_medtech", ["Imaging", "Consumables", "Support", "Cloud"]),
    ]
    holdout_companies = [
        ("solstice_aerospace", ["Propulsion", "Avionics", "GroundOps", "Testing"]),
        ("kestrel_logistics", ["ColdChain", "LastMile", "Brokerage", "Fleet"]),
        ("helios_semiconductor", ["Foundry", "DesignIP", "Packaging", "FieldEng"]),
        ("maritime_insurtech", ["Underwriting", "Claims", "Reinsurance", "Analytics"]),
        ("orion_climatetech", ["Capture", "Monitoring", "Offsets", "Advisory"]),
    ]

    train_tasks: list[dict[str, Any]] = []
    holdout_tasks: list[dict[str, Any]] = []

    for split_tag, companies, count, seed_offset in (
        ("train", train_companies, n_train, 1000),
        ("holdout", holdout_companies, n_holdout, 9000),
    ):
        out_list = train_tasks if split_tag == "train" else holdout_tasks
        for idx in range(count):
            comp_name, depts = companies[idx % len(companies)]
            quarter = f"FY{2024 + (idx % 3)}_Q{(idx % 4) + 1}"
            rng = random.Random(seed + seed_offset + idx * 37)
            fx_rates = {
                "USD": 1.0,
                "EUR": round(rng.uniform(1.05, 1.16), 4),
                "GBP": round(rng.uniform(1.22, 1.33), 4),
                "CAD": round(rng.uniform(0.71, 0.77), 4),
            }
            currencies = list(fx_rates.keys())

            # Generate budgets per department (in USD).
            budgets: dict[str, float] = {d: round(rng.uniform(18000.0, 65000.0), 2) for d in depts}

            # Generate raw ledger rows with deliberate traps: accounting parens, FX, duplicates, voided rows.
            raw_rows: list[dict[str, str]] = []
            canonical_by_id: dict[str, dict[str, Any]] = {}
            n_base = rng.randint(28, 42)
            for row_i in range(n_base):
                tx_id = f"TX-{split_tag[:1].upper()}{idx:02d}-{row_i + 1:04d}"
                dept = depts[row_i % len(depts)]
                cat = rng.choices(["revenue", "cogs", "opex"], weights=[0.42, 0.28, 0.30])[0]
                cur = rng.choice(currencies)
                if cat == "revenue":
                    # Include occasional credit-memo negative revenue entries.
                    amt = round(rng.uniform(2500.0, 18000.0), 2)
                    if rng.random() < 0.12:
                        amt = -round(rng.uniform(300.0, 1400.0), 2)
                elif cat == "cogs":
                    amt = round(rng.uniform(900.0, 6500.0), 2)
                else:
                    amt = round(rng.uniform(600.0, 4800.0), 2)
                status = "void" if rng.random() < 0.12 else "posted"
                row_dict = {
                    "tx_id": tx_id,
                    "date": f"2025-{(idx % 9) + 1:02d}-{(row_i % 27) + 1:02d}",
                    "department": dept,
                    "category": cat,
                    "currency": cur,
                    "amount": _format_accounting(amt, cur, rng),
                    "status": status,
                }
                raw_rows.append(row_dict)
                canonical_by_id[tx_id] = {
                    "department": dept,
                    "category": cat,
                    "currency": cur,
                    "amount": amt,
                    "status": status,
                }

            # Inject 3-5 exact duplicate tx_ids (some with whitespace/formatting variations).
            dup_count_injected = rng.randint(3, 5)
            dup_sources = rng.sample(raw_rows, k=dup_count_injected)
            for ds in dup_sources:
                copy_row = dict(ds)
                copy_row["amount"] = " " + copy_row["amount"] + " "
                raw_rows.append(copy_row)
            rng.shuffle(raw_rows)

            # Compute exact deterministic oracle answer from raw_rows using the exact brief rules.
            seen_ids: set[str] = set()
            dropped_duplicates = 0
            voided_rows = 0
            dept_acc: dict[str, dict[str, float]] = {
                d: {"revenue": 0.0, "cogs": 0.0, "opex": 0.0} for d in depts
            }
            for r in raw_rows:
                tx = r["tx_id"].strip()
                if tx in seen_ids:
                    dropped_duplicates += 1
                    continue
                seen_ids.add(tx)
                rec = canonical_by_id[tx]
                if rec["status"].lower() != "posted":
                    voided_rows += 1
                    continue
                usd_val = rec["amount"] * fx_rates[rec["currency"]]
                dept_acc[rec["department"]][rec["category"]] += usd_val

            dept_report: dict[str, dict[str, Any]] = {}
            tot_rev = 0.0
            tot_cogs = 0.0
            tot_opex = 0.0
            tot_budget = 0.0
            for d in depts:
                rev = _round_half_up(dept_acc[d]["revenue"], 2)
                cogs = _round_half_up(dept_acc[d]["cogs"], 2)
                opex = _round_half_up(dept_acc[d]["opex"], 2)
                net = _round_half_up(rev - cogs - opex, 2)
                bud = _round_half_up(budgets[d], 2)
                bvar = _round_half_up(net - bud, 2)
                gm = _round_half_up(((rev - cogs) / rev) * 100.0, 2) if abs(rev) > 1e-12 else None
                dept_report[d] = {
                    "revenue": rev,
                    "cogs": cogs,
                    "opex": opex,
                    "net_income": net,
                    "budget": bud,
                    "budget_variance": bvar,
                    "gross_margin_pct": gm,
                }
                tot_rev += dept_acc[d]["revenue"]
                tot_cogs += dept_acc[d]["cogs"]
                tot_opex += dept_acc[d]["opex"]
                tot_budget += budgets[d]

            total_revenue = _round_half_up(tot_rev, 2)
            total_cogs = _round_half_up(tot_cogs, 2)
            total_opex = _round_half_up(tot_opex, 2)
            gross_profit = _round_half_up(tot_rev - tot_cogs, 2)
            gross_margin_pct = (
                _round_half_up(((tot_rev - tot_cogs) / tot_rev) * 100.0, 2) if abs(tot_rev) > 1e-12 else None
            )
            net_income = _round_half_up(tot_rev - tot_cogs - tot_opex, 2)
            budget_variance = _round_half_up((tot_rev - tot_cogs - tot_opex) - tot_budget, 2)

            expected = {
                "currency": "USD",
                "dropped_duplicates": dropped_duplicates,
                "voided_rows": voided_rows,
                "total_revenue": total_revenue,
                "total_cogs": total_cogs,
                "total_opex": total_opex,
                "gross_profit": gross_profit,
                "gross_margin_pct": gross_margin_pct,
                "net_income": net_income,
                "budget_variance": budget_variance,
                "departments": dept_report,
            }

            tid = f"da_fin_{split_tag}_{comp_name}_{quarter.lower()}"
            ws = ws_root / tid
            ws.mkdir(parents=True, exist_ok=True)

            with (ws / "transactions.csv").open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(
                    f, fieldnames=["tx_id", "date", "department", "category", "currency", "amount", "status"]
                )
                writer.writeheader()
                writer.writerows(raw_rows)

            with (ws / "fx_rates.csv").open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=["currency", "usd_rate"])
                writer.writeheader()
                for cur, rate in fx_rates.items():
                    writer.writerow({"currency": cur, "usd_rate": f"{rate:.4f}"})

            with (ws / "budgets.csv").open("w", encoding="utf-8", newline="") as f:
                writer = csv.DictWriter(f, fieldnames=["department", "net_income_budget_usd"])
                writer.writeheader()
                for d in depts:
                    writer.writerow({"department": d, "net_income_budget_usd": f"{budgets[d]:.2f}"})

            (ws / "BRIEF.md").write_text(
                f"# Financial Reconciliation Brief — {comp_name} ({quarter})\n\n"
                "Reconcile `transactions.csv`, `fx_rates.csv`, and `budgets.csv` into `report.json` in USD:\n\n"
                "1. **Deduplicate** by `tx_id` (keep the first occurrence in file order; count skipped duplicates in `dropped_duplicates`).\n"
                "2. **Exclude voided entries**: after deduplication, skip any row where `status != \"posted\"` and count them in `voided_rows`.\n"
                "3. **Parse accounting numbers** faithfully: strip currency symbols (`$`, `€`, `£`, `C$`, `¥`), commas, and whitespace; treat parenthesized values like `($1,250.50)` as negative (`-1250.50`).\n"
                "4. **Convert every posted amount to USD** using `amount * usd_rate` from `fx_rates.csv`. Keep full floating precision during summation and round each reported number to 2 decimal places (`roundHalfUp`).\n"
                "5. **Compute metrics**:\n"
                "   - Per department (`departments[dept]`): `revenue`, `cogs`, `opex`, `net_income` (`revenue - cogs - opex`), `budget` (from `budgets.csv`), `budget_variance` (`net_income - budget`), `gross_margin_pct` (`(revenue - cogs) / revenue * 100`, or `null` if `revenue == 0`).\n"
                "   - Company totals: `currency` (`\"USD\"`), `dropped_duplicates`, `voided_rows`, `total_revenue`, `total_cogs`, `total_opex`, `gross_profit` (`total_revenue - total_cogs`), `gross_margin_pct`, `net_income` (`total_revenue - total_cogs - total_opex`), `budget_variance` (`net_income - sum(budgets)`).\n",
                encoding="utf-8",
            )
            _git_init_workspace(ws, f"init finance csv task {tid}")

            oracle_file = oracle_dir / f"{tid}.json"
            oracle_file.write_text(json.dumps({"expected": expected}, indent=2) + "\n", encoding="utf-8")

            out_list.append(
                {
                    "id": tid,
                    "domain": "data-analytics",
                    "taskFamily": f"spreadsheet_finance:{comp_name}",
                    "sourceGroup": f"spreadsheet-finance:{split_tag}:{comp_name}:{quarter}",
                    "split": split_tag,
                    "difficulty": "hard" if split_tag == "holdout" else "medium",
                    "trapKind": "fx_dedup_accounting_parens",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join(
                        [sys.executable, str(verify_finance_py), str(oracle_file), "report.json"]
                    ),
                    "prompt": (
                        f"Financial CSV reconciliation task ({comp_name}, {quarter}):\n"
                        "Read `BRIEF.md`, `transactions.csv`, `fx_rates.csv`, and `budgets.csv`. "
                        "Write deterministic code to deduplicate `tx_id`, drop voided rows, parse accounting-formatted "
                        "numbers (including parenthesized negatives), convert currencies to USD, cross-foot department "
                        "and company totals/margins/variances, and write the exact JSON object to `report.json`."
                    ),
                    "tags": ["finance", "spreadsheet", "csv", "ledger", "fx", "budget", "margin", "reconciliation"],
                    "packages": ["data-spreadsheet-finance"],
                }
            )

    return train_tasks, holdout_tasks


# --------------------------------------------------------------------------- 2A. ContractNLI Legal Audit Tasks


def _norm_prefix(text: str, limit: int = PREFIX_CHARS) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()[:limit]


def _word_shingles(text: str, k: int = SHINGLE_K) -> set[tuple[str, ...]]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    if len(words) < k:
        return {tuple(words)} if words else set()
    return {tuple(words[i : i + k]) for i in range(len(words) - k + 1)}


def _is_near_duplicate(doc_a: dict[str, Any], doc_b_meta: list[tuple[str, set[tuple[str, ...]]]]) -> bool:
    pref = _norm_prefix(doc_a["text"])
    sh = _word_shingles(doc_a["text"])
    for b_pref, b_sh in doc_b_meta:
        if pref and pref == b_pref:
            return True
        if sh and b_sh:
            inter = len(sh & b_sh)
            union = len(sh | b_sh)
            if union > 0 and (inter / union) >= NEAR_DUP_JACCARD:
                return True
    return False


def _select_balanced_clauses(doc: dict[str, Any], clauses_per_task: int = 4) -> list[str]:
    ann = doc["annotation_sets"][0]["annotations"]
    by_label: dict[str, list[str]] = {"entailed": [], "contradicted": [], "not_mentioned": []}
    for cid in sorted(ann.keys()):
        lbl = CONTRACTNLI_CHOICE_MAP.get(ann[cid]["choice"])
        if lbl in by_label:
            by_label[lbl].append(cid)
    picked: list[str] = []
    # Prioritize balanced representation across all 3 verdict classes!
    for lbl in ("contradicted", "entailed", "not_mentioned", "entailed", "not_mentioned", "contradicted"):
        if len(picked) >= clauses_per_task:
            break
        for cid in by_label[lbl]:
            if cid not in picked:
                picked.append(cid)
                break
    return picked[:clauses_per_task]


def materialize_contractnli_tasks(
    *,
    contractnli_root: Path | None,
    oracle_dir: Path,
    ws_root: Path,
    verify_contractnli_py: Path,
    n_train: int,
    n_holdout: int,
    clauses_per_task: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    data_dir = _resolve_contractnli_dir(contractnli_root)
    if data_dir is None:
        return [], [], {"available": False, "train_doc_ids": [], "holdout_doc_ids": []}

    train_payload = json.loads((data_dir / "train.json").read_text(encoding="utf-8"))
    test_payload = json.loads((data_dir / "test.json").read_text(encoding="utf-8"))
    labels_meta = train_payload["labels"]

    # Choose holdout documents first from test.json (prefer moderate-length NDAs with at least 1 contradiction).
    def doc_sort_key(d: dict[str, Any]) -> tuple[int, int, int]:
        ann = d["annotation_sets"][0]["annotations"]
        has_contra = any(v["choice"] == "Contradiction" for v in ann.values())
        text_len = len(d["text"])
        in_sweet_spot = 0 if 2500 <= text_len <= 18000 else 1
        return (0 if has_contra else 1, in_sweet_spot, int(d["id"]))

    all_test_docs = sorted(test_payload["documents"], key=doc_sort_key)
    holdout_docs = all_test_docs[:n_holdout]
    holdout_ids = {int(d["id"]) for d in holdout_docs}
    all_test_ids = {int(d["id"]) for d in all_test_docs}
    all_test_dedup_meta = [(_norm_prefix(d["text"]), _word_shingles(d["text"])) for d in all_test_docs]

    # Filter train.json against ALL test.json documents for exact IDs and near-duplicates!
    train_docs: list[dict[str, Any]] = []
    skipped_near_dups = 0
    for d in sorted(train_payload["documents"], key=doc_sort_key):
        if len(train_docs) >= n_train:
            break
        if int(d["id"]) in all_test_ids:
            continue
        if _is_near_duplicate(d, all_test_dedup_meta):
            skipped_near_dups += 1
            continue
        train_docs.append(d)

    train_tasks: list[dict[str, Any]] = []
    holdout_tasks: list[dict[str, Any]] = []

    for split_tag, docs in (("train", train_docs), ("holdout", holdout_docs)):
        out_list = train_tasks if split_tag == "train" else holdout_tasks
        for doc in docs:
            doc_id = int(doc["id"])
            text = str(doc["text"])
            raw_spans = doc["spans"]
            spans_payload = [
                {"span_id": si, "start": int(a), "end": int(b), "text": text[int(a) : int(b)]}
                for si, (a, b) in enumerate(raw_spans)
            ]
            selected_clauses = _select_balanced_clauses(doc, clauses_per_task=clauses_per_task)
            ann = doc["annotation_sets"][0]["annotations"]

            hypotheses_payload = [
                {
                    "clause_id": cid,
                    "short_description": str(labels_meta[cid]["short_description"]),
                    "hypothesis": str(labels_meta[cid]["hypothesis"]),
                }
                for cid in selected_clauses
            ]
            oracle_clauses = {
                cid: {
                    "label": CONTRACTNLI_CHOICE_MAP[ann[cid]["choice"]],
                    "evidence_spans": [int(x) for x in (ann[cid].get("spans") or [])],
                }
                for cid in selected_clauses
            }

            tid = f"le_nda_{split_tag}_doc{doc_id}"
            ws = ws_root / tid
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "nda.txt").write_text(text + "\n", encoding="utf-8")
            (ws / "spans.json").write_text(json.dumps(spans_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            (ws / "hypotheses.json").write_text(
                json.dumps(hypotheses_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            (ws / "README.md").write_text(
                f"# NDA Clause Audit (doc_id={doc_id})\n\n"
                "Audit every hypothesis in `hypotheses.json` against the contract text in `nda.txt` and its indexed "
                "character spans in `spans.json`.\n\n"
                "Write `audit.json` in the workspace root with the exact schema:\n"
                "```json\n"
                "{\n"
                f'  "doc_id": {doc_id},\n'
                '  "verdicts": {\n'
                '    "nda-1": {"label": "entailed" | "contradicted" | "not_mentioned", "evidence_spans": [12, 13]}\n'
                "  }\n"
                "}\n"
                "```\n"
                "- For `entailed` or `contradicted`, cite exact integer `span_id` values from `spans.json`.\n"
                "- For `not_mentioned`, set `evidence_spans` to `[]`.\n",
                encoding="utf-8",
            )
            _git_init_workspace(ws, f"init contractnli task {tid}")

            oracle_file = oracle_dir / f"{tid}.json"
            oracle_file.write_text(
                json.dumps(
                    {"doc_id": doc_id, "num_spans": len(spans_payload), "clauses": oracle_clauses},
                    indent=2,
                    ensure_ascii=False,
                )
                + "\n",
                encoding="utf-8",
            )
            out_list.append(
                {
                    "id": tid,
                    "domain": "legal-evidence",
                    "taskFamily": "contractnli:nda_clause_audit",
                    "sourceGroup": f"contractnli:{split_tag}:doc:{doc_id}",
                    "split": split_tag,
                    "difficulty": "hard" if split_tag == "holdout" else "medium",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join(
                        [sys.executable, str(verify_contractnli_py), str(oracle_file), "audit.json"]
                    ),
                    "prompt": (
                        f"ContractNLI NDA clause audit (doc_id={doc_id}, {len(selected_clauses)} clauses):\n"
                        "Read `hypotheses.json`, `spans.json`, and `nda.txt`. Adjudicate every clause as "
                        "`entailed`, `contradicted`, or `not_mentioned`, checking carefully for carve-outs and "
                        "exceptions across the entire NDA, and cite exact `span_id` integers from `spans.json` "
                        "(or `[]` for `not_mentioned`). Write the final JSON object to `audit.json`."
                    ),
                    "tags": ["legal", "contract", "nda", "contractnli", "entailment", "clause-audit", "citations"],
                    "packages": ["legal-contract-nda"],
                }
            )

    train_ids = {int(d["id"]) for d in train_docs}
    assert train_ids.isdisjoint(holdout_ids), "ContractNLI train/holdout doc_id leak detected"
    meta = {
        "available": True,
        "train_doc_ids": sorted(train_ids),
        "holdout_doc_ids": sorted(holdout_ids),
        "skipped_near_duplicates": skipped_near_dups,
    }
    return train_tasks, holdout_tasks, meta


# --------------------------------------------------------------------------- 2B. Multi-Doc Evidence Synthesis (SciFact)


def _extract_scifact_claim_label(row: dict[str, Any]) -> str:
    ev = row.get("evidence") or {}
    if not ev:
        return "NOT_ENOUGH_INFO"
    labels = {str(r.get("label") or "").upper() for rats in ev.values() for r in rats}
    if "CONTRADICT" in labels and "SUPPORT" not in labels:
        return "CONTRADICT"
    if "SUPPORT" in labels and "CONTRADICT" not in labels:
        return "SUPPORT"
    return "AMBIGUOUS"


def _claim_doc_ids(row: dict[str, Any]) -> set[int]:
    ids = {int(x) for x in (row.get("cited_doc_ids") or [])}
    for k in (row.get("evidence") or {}).keys():
        ids.add(int(k))
    return ids


def materialize_evidence_synthesis_tasks(
    *,
    evidence_root: Path | None,
    oracle_dir: Path,
    ws_root: Path,
    verify_evidence_py: Path,
    n_train: int,
    n_holdout: int,
    seed: int,
    claims_per_task: int = 3,
    docs_per_packet: int = 7,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    data_dir = _resolve_scifact_dir(evidence_root)
    if data_dir is None:
        return [], [], {"available": False, "train_doc_ids": [], "holdout_doc_ids": []}

    corpus: dict[int, dict[str, Any]] = {}
    with (data_dir / "corpus.jsonl").open(encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            obj = json.loads(line)
            did = int(obj["doc_id"])
            corpus[did] = {
                "doc_id": did,
                "title": str(obj.get("title") or ""),
                "abstract": [str(s) for s in (obj.get("abstract") or [])],
            }

    def load_claims(path: Path) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        with path.open(encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                row = json.loads(line)
                lbl = _extract_scifact_claim_label(row)
                if lbl == "AMBIGUOUS":
                    continue
                c_docs = _claim_doc_ids(row)
                if not c_docs or not all(d in corpus for d in c_docs):
                    continue
                row["_label"] = lbl
                row["_doc_ids"] = c_docs
                rows.append(row)
        return rows

    dev_claims = load_claims(data_dir / "claims_dev.jsonl")
    train_claims_all = load_claims(data_dir / "claims_train.jsonl")

    # Reserve ALL doc_ids referenced by dev claims strictly for holdout so zero documents overlap!
    dev_reserved_docs: set[int] = set()
    for c in dev_claims:
        dev_reserved_docs.update(c["_doc_ids"])

    train_claims = [c for c in train_claims_all if c["_doc_ids"].isdisjoint(dev_reserved_docs)]
    train_reserved_docs: set[int] = set()
    for c in train_claims:
        train_reserved_docs.update(c["_doc_ids"])

    # Partition remaining corpus documents into disjoint distractor pools for train vs holdout.
    free_docs = sorted(set(corpus.keys()) - dev_reserved_docs - train_reserved_docs)
    mid = (len(free_docs) * 3) // 4
    train_distractors = free_docs[:mid]
    holdout_distractors = free_docs[mid:]

    rng = random.Random(seed + 4242)

    def build_packets(
        claims: list[dict[str, Any]],
        distractor_pool: list[int],
        split_tag: str,
        n_tasks: int,
    ) -> tuple[list[dict[str, Any]], set[int], set[int]]:
        by_lbl: dict[str, list[dict[str, Any]]] = {"SUPPORT": [], "CONTRADICT": [], "NOT_ENOUGH_INFO": []}
        for c in claims:
            by_lbl[c["_label"]].append(c)
        # Prioritize multi-doc claims first inside SUPPORT/CONTRADICT!
        for k in ("SUPPORT", "CONTRADICT"):
            by_lbl[k].sort(key=lambda r: (-len(r.get("evidence") or {}), int(r["id"])))
        by_lbl["NOT_ENOUGH_INFO"].sort(key=lambda r: int(r["id"]))

        tasks: list[dict[str, Any]] = []
        used_docs: set[int] = set()
        used_cids: set[int] = set()
        cursors = {"SUPPORT": 0, "CONTRADICT": 0, "NOT_ENOUGH_INFO": 0}
        label_cycle = ["SUPPORT", "CONTRADICT", "NOT_ENOUGH_INFO"]

        for ti in range(n_tasks):
            chosen: list[dict[str, Any]] = []
            for li in range(claims_per_task):
                lbl = label_cycle[(ti + li) % len(label_cycle)]
                pool = by_lbl[lbl]
                if cursors[lbl] < len(pool):
                    chosen.append(pool[cursors[lbl]])
                    cursors[lbl] += 1
            if len(chosen) < claims_per_task:
                break

            packet_doc_ids: set[int] = set()
            for c in chosen:
                packet_doc_ids.update(c["_doc_ids"])
                used_cids.add(int(c["id"]))

            # Pad with disjoint distractor abstracts up to docs_per_packet.
            need = max(0, docs_per_packet - len(packet_doc_ids))
            if need > 0 and distractor_pool:
                available_d = [d for d in distractor_pool if d not in packet_doc_ids]
                if available_d:
                    packet_doc_ids.update(rng.sample(available_d, k=min(need, len(available_d))))

            used_docs.update(packet_doc_ids)
            ordered_docs = [corpus[d] for d in sorted(packet_doc_ids)]
            claims_payload = [{"claim_id": int(c["id"]), "claim": str(c["claim"])} for c in chosen]
            oracle_claims = {
                str(c["id"]): {
                    "label": c["_label"],
                    "evidence": c.get("evidence") or {},
                }
                for c in chosen
            }
            doc_sentence_counts = {str(d["doc_id"]): len(d["abstract"]) for d in ordered_docs}

            tid = f"le_evid_{split_tag}_{ti:03d}"
            ws = ws_root / tid
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "claims.json").write_text(json.dumps(claims_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            (ws / "corpus_subset.json").write_text(
                json.dumps(ordered_docs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            (ws / "README.md").write_text(
                f"# Multi-Document Evidence Synthesis ({tid})\n\n"
                f"`claims.json` contains {len(claims_payload)} factual claims and `corpus_subset.json` contains "
                f"{len(ordered_docs)} research abstracts with 0-based `abstract` sentence arrays.\n\n"
                "Verify every claim across the document packet and write `verdicts.json` in the workspace root:\n"
                "```json\n"
                "{\n"
                '  "verdicts": [\n'
                '    {"claim_id": 123, "label": "SUPPORT" | "CONTRADICT" | "NOT_ENOUGH_INFO", '
                '"evidence": [{"doc_id": 456, "sentences": [2, 5]}]}\n'
                "  ]\n"
                "}\n"
                "```\n"
                "- Cite exact `doc_id` and 0-based `sentences` indices for `SUPPORT` and `CONTRADICT`.\n"
                "- Use `evidence: []` for `NOT_ENOUGH_INFO`.\n",
                encoding="utf-8",
            )
            _git_init_workspace(ws, f"init evidence synthesis task {tid}")

            oracle_file = oracle_dir / f"{tid}.json"
            oracle_file.write_text(
                json.dumps(
                    {"claims": oracle_claims, "doc_sentence_counts": doc_sentence_counts},
                    indent=2,
                    ensure_ascii=False,
                )
                + "\n",
                encoding="utf-8",
            )
            tasks.append(
                {
                    "id": tid,
                    "domain": "legal-evidence",
                    "taskFamily": "scifact:multi_doc_evidence_synthesis",
                    "sourceGroup": f"scifact:{split_tag}:{ti:03d}:" + "_".join(str(c["id"]) for c in chosen),
                    "split": split_tag,
                    "difficulty": "hard" if split_tag == "holdout" else "medium",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join(
                        [sys.executable, str(verify_evidence_py), str(oracle_file), "verdicts.json"]
                    ),
                    "prompt": (
                        f"Multi-document evidence synthesis task ({tid}, {len(claims_payload)} claims across "
                        f"{len(ordered_docs)} documents):\n"
                        "Read `claims.json` and `corpus_subset.json`. Cross-check each claim against all candidate "
                        "documents, distinguish `SUPPORT`, `CONTRADICT`, and `NOT_ENOUGH_INFO`, cite exact "
                        "`{doc_id, sentences}` (0-based indices) for supported/contradicted claims and `[]` for "
                        "`NOT_ENOUGH_INFO`, and write the final JSON to `verdicts.json`."
                    ),
                    "tags": ["evidence", "scifact", "fact-verification", "multi-doc", "synthesis", "contradiction", "citations"],
                    "packages": ["research-evidence-synthesis"],
                }
            )
        return tasks, used_docs, used_cids

    train_tasks, train_docs_used, train_cids = build_packets(train_claims, train_distractors, "train", n_train)
    holdout_tasks, holdout_docs_used, holdout_cids = build_packets(dev_claims, holdout_distractors, "holdout", n_holdout)

    assert train_docs_used.isdisjoint(holdout_docs_used), "SciFact train/holdout doc_id leak detected"
    assert train_cids.isdisjoint(holdout_cids), "SciFact train/holdout claim_id leak detected"
    meta = {
        "available": True,
        "train_doc_count": len(train_docs_used),
        "holdout_doc_count": len(holdout_docs_used),
        "train_claim_ids": sorted(train_cids),
        "holdout_claim_ids": sorted(holdout_cids),
    }
    return train_tasks, holdout_tasks, meta


# --------------------------------------------------------------------------- Main Orchestration


def materialize_broad_domains(
    *,
    staging_dir: Path,
    bird_root: Path | None = None,
    contractnli_root: Path | None = None,
    evidence_ir_root: Path | None = None,
    data_analytics_train: int = 25,
    data_analytics_holdout: int = 10,
    legal_evidence_train: int = 25,
    legal_evidence_holdout: int = 10,
    max_db_mb: float = 40.0,
    seed: int = 20261220,
) -> dict[str, Any]:
    staging_dir = staging_dir.resolve()
    oracle_dir = staging_dir / "_oracle"
    ws_root = staging_dir / "workspaces"
    oracle_dir.mkdir(parents=True, exist_ok=True)
    ws_root.mkdir(parents=True, exist_ok=True)

    verifiers = _write_verifiers(oracle_dir)

    resolved_bird = bird_root if bird_root is not None else default_bird_root()
    resolved_contractnli = contractnli_root if contractnli_root is not None else default_contractnli_root()
    resolved_evidence = evidence_ir_root if evidence_ir_root is not None else default_evidence_root()

    # Split budgets per domain between the two domain packages (~70/30 for data-analytics, 60/40 for legal-evidence).
    sql_train_n = max(0, round(data_analytics_train * 0.72)) if resolved_bird else 0
    sql_holdout_n = max(0, round(data_analytics_holdout * 0.70)) if resolved_bird else 0

    sql_train, sql_holdout, sql_meta = materialize_bird_sql_tasks(
        bird_root=resolved_bird,
        staging_dir=staging_dir,
        oracle_dir=oracle_dir,
        ws_root=ws_root,
        verify_sql_py=verifiers["sql"],
        n_train=sql_train_n,
        n_holdout=sql_holdout_n,
        max_db_mb=max_db_mb,
    )

    fin_train_n = max(0, data_analytics_train - len(sql_train))
    fin_holdout_n = max(0, data_analytics_holdout - len(sql_holdout))
    fin_train, fin_holdout = materialize_finance_csv_tasks(
        oracle_dir=oracle_dir,
        ws_root=ws_root,
        verify_finance_py=verifiers["finance"],
        n_train=fin_train_n,
        n_holdout=fin_holdout_n,
        seed=seed,
    )

    nda_train_n = max(0, round(legal_evidence_train * 0.60)) if _resolve_contractnli_dir(resolved_contractnli) else 0
    nda_holdout_n = max(0, round(legal_evidence_holdout * 0.60)) if _resolve_contractnli_dir(resolved_contractnli) else 0
    nda_train, nda_holdout, nda_meta = materialize_contractnli_tasks(
        contractnli_root=resolved_contractnli,
        oracle_dir=oracle_dir,
        ws_root=ws_root,
        verify_contractnli_py=verifiers["contractnli"],
        n_train=nda_train_n,
        n_holdout=nda_holdout_n,
    )

    evid_train_n = max(0, legal_evidence_train - len(nda_train))
    evid_holdout_n = max(0, legal_evidence_holdout - len(nda_holdout))
    evid_train, evid_holdout, evid_meta = materialize_evidence_synthesis_tasks(
        evidence_root=resolved_evidence,
        oracle_dir=oracle_dir,
        ws_root=ws_root,
        verify_evidence_py=verifiers["evidence"],
        n_train=evid_train_n,
        n_holdout=evid_holdout_n,
        seed=seed,
    )

    da_train = sql_train + fin_train
    da_holdout = sql_holdout + fin_holdout
    le_train = nda_train + evid_train
    le_holdout = nda_holdout + evid_holdout

    all_train = da_train + le_train
    all_holdout = da_holdout + le_holdout

    # Enforce strict global ID and sourceGroup disjointness across train and holdout.
    train_ids = {t["id"] for t in all_train}
    holdout_ids = {t["id"] for t in all_holdout}
    assert train_ids.isdisjoint(holdout_ids), "Train and holdout task IDs overlap"
    train_groups = {t["sourceGroup"] for t in all_train}
    holdout_groups = {t["sourceGroup"] for t in all_holdout}
    assert train_groups.isdisjoint(holdout_groups), "Train and holdout sourceGroups overlap"

    # Write per-domain AND combined task files.
    (staging_dir / "data-analytics").mkdir(parents=True, exist_ok=True)
    (staging_dir / "legal-evidence").mkdir(parents=True, exist_ok=True)

    outputs = {
        "data_analytics_train": staging_dir / "data-analytics" / "tasks_train.json",
        "data_analytics_holdout": staging_dir / "data-analytics" / "tasks_holdout.json",
        "legal_evidence_train": staging_dir / "legal-evidence" / "tasks_train.json",
        "legal_evidence_holdout": staging_dir / "legal-evidence" / "tasks_holdout.json",
        "tasks_train": staging_dir / "tasks_train.json",
        "tasks_holdout": staging_dir / "tasks_holdout.json",
    }
    outputs["data_analytics_train"].write_text(json.dumps(da_train, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    outputs["data_analytics_holdout"].write_text(json.dumps(da_holdout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    outputs["legal_evidence_train"].write_text(json.dumps(le_train, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    outputs["legal_evidence_holdout"].write_text(json.dumps(le_holdout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    outputs["tasks_train"].write_text(json.dumps(all_train, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    outputs["tasks_holdout"].write_text(json.dumps(all_holdout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    summary = {
        "staging_dir": str(staging_dir),
        "counts": {
            "data_analytics": {
                "train": len(da_train),
                "holdout": len(da_holdout),
                "sql_train": len(sql_train),
                "sql_holdout": len(sql_holdout),
                "finance_train": len(fin_train),
                "finance_holdout": len(fin_holdout),
            },
            "legal_evidence": {
                "train": len(le_train),
                "holdout": len(le_holdout),
                "contractnli_train": len(nda_train),
                "contractnli_holdout": len(nda_holdout),
                "evidence_train": len(evid_train),
                "evidence_holdout": len(evid_holdout),
            },
            "total_train": len(all_train),
            "total_holdout": len(all_holdout),
        },
        "outputs": {k: str(v) for k, v in outputs.items()},
        "provenance": {
            "bird_sqlite": sql_meta,
            "contractnli": nda_meta,
            "evidence_synthesis": evid_meta,
        },
    }
    (staging_dir / "manifest.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description="Materialize broad data-analytics & legal-evidence tasks for natlang evolve.")
    ap.add_argument("--staging-dir", required=True, help="Output directory for workspaces, _oracle, and tasks_*.json")
    ap.add_argument("--bird-root", default="", help="Optional BIRD SQLite dataset root")
    ap.add_argument("--contractnli-root", default="", help="Optional ContractNLI dataset root")
    ap.add_argument("--evidence-ir-root", default="", help="Optional multi-document evidence dataset root (SciFact)")
    ap.add_argument("--data-analytics-train", type=int, default=25)
    ap.add_argument("--data-analytics-holdout", type=int, default=10)
    ap.add_argument("--legal-evidence-train", type=int, default=25)
    ap.add_argument("--legal-evidence-holdout", type=int, default=10)
    ap.add_argument("--max-db-mb", type=float, default=40.0)
    ap.add_argument("--seed", type=int, default=20261220)
    args = ap.parse_args()

    summary = materialize_broad_domains(
        staging_dir=Path(args.staging_dir),
        bird_root=Path(args.bird_root).expanduser() if args.bird_root else None,
        contractnli_root=Path(args.contractnli_root).expanduser() if args.contractnli_root else None,
        evidence_ir_root=Path(args.evidence_ir_root).expanduser() if args.evidence_ir_root else None,
        data_analytics_train=args.data_analytics_train,
        data_analytics_holdout=args.data_analytics_holdout,
        legal_evidence_train=args.legal_evidence_train,
        legal_evidence_holdout=args.legal_evidence_holdout,
        max_db_mb=args.max_db_mb,
        seed=args.seed,
    )
    print(json.dumps(summary["counts"], indent=2))


if __name__ == "__main__":
    main()
