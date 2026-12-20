from __future__ import annotations

import json
import os
import sqlite3
import stat
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "neuralese_data"))

import ingest_broad_domains as ibd  # noqa: E402


def _make_sqlite_db(path: Path, dept_names: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("CREATE TABLE departments (dept_id INTEGER PRIMARY KEY, dept_name TEXT NOT NULL);")
    conn.execute(
        "CREATE TABLE sales ("
        "sale_id INTEGER PRIMARY KEY, "
        "dept_id INTEGER NOT NULL REFERENCES departments(dept_id), "
        "region TEXT, "
        "amount REAL"
        ");"
    )
    for i, name in enumerate(dept_names, start=1):
        conn.execute("INSERT INTO departments (dept_id, dept_name) VALUES (?, ?);", (i, name))
    rows = [
        (1, 1, "North", 100.0),
        (2, 1, "North", 150.5),
        (3, 1, "South", 200.0),
        (4, 2, "North", 80.0),
        (5, 2, "South", 90.0),
        (6, 2, "South", None),
        (7, 3, "East", 300.0),
        (8, 3, "East", 350.0),
    ]
    conn.executemany("INSERT INTO sales (sale_id, dept_id, region, amount) VALUES (?, ?, ?, ?);", rows)
    conn.commit()
    conn.close()
    os.chmod(path, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)


def _make_contractnli_fixture(root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    labels = {
        "nda-1": {"short_description": "Explicit identification", "hypothesis": "All Confidential Information shall be expressly identified."},
        "nda-2": {"short_description": "Limited use", "hypothesis": "Receiving Party shall use Confidential Information solely for evaluation."},
        "nda-3": {"short_description": "Third party sharing", "hypothesis": "Receiving Party shall not disclose Confidential Information to third parties."},
        "nda-4": {"short_description": "Return of info", "hypothesis": "Receiving Party shall return or destroy Confidential Information upon request."},
    }

    def make_doc(doc_id: int, text: str, spans: list[list[int]], anns: dict[str, dict]) -> dict:
        return {
            "id": doc_id,
            "file_name": f"nda-{doc_id}.txt",
            "text": text,
            "spans": spans,
            "annotation_sets": [{"annotations": anns}],
        }

    text_holdout = (
        "This Mutual NDA governs disclosures between Alpha and Beta. "
        "All Confidential Information must be marked confidential in writing. "
        "Receiving Party may share Confidential Information with affiliates and advisors. "
        "Receiving Party shall use Confidential Information solely to evaluate the partnership."
    )
    s0 = [0, 60]
    s1 = [61, 127]
    s2 = [128, 209]
    s3 = [210, len(text_holdout)]
    holdout_anns = {
        "nda-1": {"choice": "Entailment", "spans": [1]},
        "nda-2": {"choice": "Entailment", "spans": [3]},
        "nda-3": {"choice": "Contradiction", "spans": [2]},
        "nda-4": {"choice": "NotMentioned", "spans": []},
    }

    text_train_unique = (
        "Agreement between Gamma Corp and Delta Labs regarding proprietary research. "
        "Confidential Information includes oral disclosures without any marking requirement. "
        "Upon written request, Receiving Party shall promptly destroy all copies. "
        "No external third-party disclosure is permitted under any circumstances."
    )
    t0 = [0, 75]
    t1 = [76, 159]
    t2 = [160, 232]
    t3 = [233, len(text_train_unique)]
    train_anns = {
        "nda-1": {"choice": "Contradiction", "spans": [1]},
        "nda-2": {"choice": "NotMentioned", "spans": []},
        "nda-3": {"choice": "Entailment", "spans": [3]},
        "nda-4": {"choice": "Entailment", "spans": [2]},
    }

    # Include an intentional near-duplicate of holdout in train.json with a lower doc_id so it is inspected first!
    dup_doc = make_doc(50, text_holdout, [s0, s1, s2, s3], holdout_anns)
    unique_train_doc = make_doc(101, text_train_unique, [t0, t1, t2, t3], train_anns)
    holdout_doc = make_doc(201, text_holdout, [s0, s1, s2, s3], holdout_anns)

    (root / "train.json").write_text(
        json.dumps({"labels": labels, "documents": [dup_doc, unique_train_doc]}, indent=2),
        encoding="utf-8",
    )
    (root / "test.json").write_text(
        json.dumps({"labels": labels, "documents": [holdout_doc]}, indent=2),
        encoding="utf-8",
    )


def _make_scifact_fixture(root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    corpus_rows = [
        {"doc_id": 10, "title": "Study A", "abstract": ["Background sentence.", "Enzyme X increases metabolic flux by 40%."]},
        {"doc_id": 11, "title": "Study B", "abstract": ["Introduction.", "Compound Y reduces blood pressure significantly."]},
        {"doc_id": 12, "title": "Study C", "abstract": ["Methods overview.", "Protein Z was expressed in liver cells."]},
        {"doc_id": 20, "title": "Holdout Study D", "abstract": ["Trial setup.", "Drug Q doubles survival time in mice."]},
        {"doc_id": 21, "title": "Holdout Study E", "abstract": ["Cohort note.", "Gene R deletion lowers glucose tolerance."]},
        {"doc_id": 22, "title": "Holdout Study F", "abstract": ["Observational note.", "Vitamin K levels varied across seasons."]},
        {"doc_id": 30, "title": "Distractor 1", "abstract": ["Unrelated geology note.", "Basalt cools quickly."]},
        {"doc_id": 31, "title": "Distractor 2", "abstract": ["Unrelated astronomy note.", "Pulsars rotate rapidly."]},
        {"doc_id": 32, "title": "Distractor 3", "abstract": ["Unrelated marine note.", "Kelp forests shelter fish."]},
        {"doc_id": 33, "title": "Distractor 4", "abstract": ["Unrelated botanical note.", "Ferns reproduce via spores."]},
    ]
    (root / "corpus.jsonl").write_text("\n".join(json.dumps(r) for r in corpus_rows) + "\n", encoding="utf-8")

    train_claims = [
        # Leaked claim referencing dev doc_id 20 -> must be filtered out!
        {"id": 999, "claim": "Drug Q doubles survival time.", "evidence": {"20": [{"sentences": [1], "label": "SUPPORT"}]}, "cited_doc_ids": [20]},
        {"id": 1, "claim": "Enzyme X increases metabolic flux.", "evidence": {"10": [{"sentences": [1], "label": "SUPPORT"}]}, "cited_doc_ids": [10]},
        {"id": 2, "claim": "Compound Y increases blood pressure.", "evidence": {"11": [{"sentences": [1], "label": "CONTRADICT"}]}, "cited_doc_ids": [11]},
        {"id": 3, "claim": "Protein Z cures diabetes.", "evidence": {}, "cited_doc_ids": [12]},
    ]
    dev_claims = [
        {"id": 101, "claim": "Drug Q doubles survival time in mice.", "evidence": {"20": [{"sentences": [1], "label": "SUPPORT"}]}, "cited_doc_ids": [20]},
        {"id": 102, "claim": "Gene R deletion improves glucose tolerance.", "evidence": {"21": [{"sentences": [1], "label": "CONTRADICT"}]}, "cited_doc_ids": [21]},
        {"id": 103, "claim": "Vitamin K prevents migraines.", "evidence": {}, "cited_doc_ids": [22]},
    ]
    (root / "claims_train.jsonl").write_text("\n".join(json.dumps(r) for r in train_claims) + "\n", encoding="utf-8")
    (root / "claims_dev.jsonl").write_text("\n".join(json.dumps(r) for r in dev_claims) + "\n", encoding="utf-8")


def _run_verifier(cmd: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["bash", "-c", cmd], cwd=cwd, capture_output=True, text=True)


def test_materialize_all_four_families_end_to_end(tmp_path: Path) -> None:
    bird_root = tmp_path / "bird"
    _make_sqlite_db(bird_root / "train" / "train_databases" / "sales_train" / "sales_train.sqlite", ["Alpha", "Beta", "Gamma"])
    _make_sqlite_db(bird_root / "dev_20240627" / "dev_databases" / "sales_dev" / "sales_dev.sqlite", ["Delta", "Epsilon", "Zeta"])

    cnli_root = tmp_path / "contractnli"
    _make_contractnli_fixture(cnli_root)

    evid_root = tmp_path / "scifact"
    _make_scifact_fixture(evid_root)

    staging = tmp_path / "staging"
    summary = ibd.materialize_broad_domains(
        staging_dir=staging,
        bird_root=bird_root,
        contractnli_root=cnli_root,
        evidence_ir_root=evid_root,
        data_analytics_train=3,
        data_analytics_holdout=2,
        legal_evidence_train=2,
        legal_evidence_holdout=2,
    )

    assert summary["counts"]["data_analytics"]["sql_train"] >= 1
    assert summary["counts"]["data_analytics"]["sql_holdout"] >= 1
    assert summary["counts"]["data_analytics"]["finance_train"] >= 1
    assert summary["counts"]["data_analytics"]["finance_holdout"] >= 1
    assert summary["counts"]["legal_evidence"]["contractnli_train"] == 1
    assert summary["counts"]["legal_evidence"]["contractnli_holdout"] == 1
    assert summary["counts"]["legal_evidence"]["evidence_train"] == 1
    assert summary["counts"]["legal_evidence"]["evidence_holdout"] == 1
    # Near-duplicate train NDA (id=50) was filtered out and unique NDA (id=101) selected!
    assert summary["provenance"]["contractnli"]["skipped_near_duplicates"] == 1
    assert summary["provenance"]["contractnli"]["train_doc_ids"] == [101]
    # Leaked SciFact train claim (id 999 referencing dev doc 20) was excluded!
    assert 999 not in summary["provenance"]["evidence_synthesis"]["train_claim_ids"]

    train_tasks = json.loads((staging / "tasks_train.json").read_text(encoding="utf-8"))
    holdout_tasks = json.loads((staging / "tasks_holdout.json").read_text(encoding="utf-8"))
    all_tasks = train_tasks + holdout_tasks

    # Verify strict schema, oracle separation, and read-only SQLite symlinks.
    for task in all_tasks:
        assert isinstance(task["verifierCommand"], str) and task["verifierCommand"].strip()
        assert task["sandbox"] == "git"
        assert task["split"] in ("train", "holdout")
        ws = Path(task["sourceDir"])
        assert ws.is_dir()
        assert (ws / ".git").is_dir()
        assert not (ws / "_oracle").exists()
        # Every package referenced must exist in domains/<domain>/packages/<pkg>.
        for pkg in task["packages"]:
            assert (REPO_ROOT / "domains" / task["domain"] / "packages" / pkg / "natlang.json").is_file()

    # 1. Verify SQL oracle verifier: fails on baseline & mutating SQL, passes on gold SQL!
    sql_task = next(t for t in all_tasks if t["packages"] == ["sql-sqlite-analytics"])
    sql_ws = Path(sql_task["sourceDir"])
    db_link = sql_ws / "database.sqlite"
    assert db_link.is_symlink()
    mode = stat.S_IMODE(os.stat(db_link.resolve()).st_mode)
    assert (mode & 0o222) == 0, "Staged SQLite database must be read-only"
    assert _run_verifier(sql_task["verifierCommand"], sql_ws).returncode != 0
    (sql_ws / "query.sql").write_text("DELETE FROM sales;\n", encoding="utf-8")
    assert _run_verifier(sql_task["verifierCommand"], sql_ws).returncode != 0
    oracle_sql = json.loads((staging / "_oracle" / f"{sql_task['id']}.json").read_text(encoding="utf-8"))
    (sql_ws / "query.sql").write_text(oracle_sql["gold_sql"] + ";\n", encoding="utf-8")
    ok_sql = _run_verifier(sql_task["verifierCommand"], sql_ws)
    assert ok_sql.returncode == 0, ok_sql.stdout + ok_sql.stderr

    # 2. Verify Financial CSV oracle verifier: fails on baseline/wrong, passes on gold!
    fin_task = next(t for t in all_tasks if t["packages"] == ["data-spreadsheet-finance"])
    fin_ws = Path(fin_task["sourceDir"])
    assert _run_verifier(fin_task["verifierCommand"], fin_ws).returncode != 0
    oracle_fin = json.loads((staging / "_oracle" / f"{fin_task['id']}.json").read_text(encoding="utf-8"))
    (fin_ws / "report.json").write_text(json.dumps(oracle_fin["expected"]), encoding="utf-8")
    ok_fin = _run_verifier(fin_task["verifierCommand"], fin_ws)
    assert ok_fin.returncode == 0, ok_fin.stdout + ok_fin.stderr

    # 3. Verify ContractNLI oracle verifier: rejects bad spans, passes on exact gold!
    nda_task = next(t for t in all_tasks if t["packages"] == ["legal-contract-nda"])
    nda_ws = Path(nda_task["sourceDir"])
    oracle_nda = json.loads((staging / "_oracle" / f"{nda_task['id']}.json").read_text(encoding="utf-8"))
    bad_verdicts = {cid: {"label": info["label"], "evidence_spans": [0]} for cid, info in oracle_nda["clauses"].items()}
    (nda_ws / "audit.json").write_text(json.dumps({"verdicts": bad_verdicts}), encoding="utf-8")
    assert _run_verifier(nda_task["verifierCommand"], nda_ws).returncode != 0
    (nda_ws / "audit.json").write_text(json.dumps({"verdicts": oracle_nda["clauses"]}), encoding="utf-8")
    ok_nda = _run_verifier(nda_task["verifierCommand"], nda_ws)
    assert ok_nda.returncode == 0, ok_nda.stdout + ok_nda.stderr

    # 4. Verify Evidence Synthesis oracle verifier: rejects ungrounded/wrong, passes on exact gold!
    ev_task = next(t for t in all_tasks if t["packages"] == ["research-evidence-synthesis"])
    ev_ws = Path(ev_task["sourceDir"])
    oracle_ev = json.loads((staging / "_oracle" / f"{ev_task['id']}.json").read_text(encoding="utf-8"))
    good_verdicts = []
    for cid, info in oracle_ev["claims"].items():
        ev_entries = [
            {"doc_id": int(did), "sentences": rats[0]["sentences"]}
            for did, rats in info["evidence"].items()
            if rats
        ]
        good_verdicts.append({"claim_id": int(cid), "label": info["label"], "evidence": ev_entries})
    (ev_ws / "verdicts.json").write_text(json.dumps({"verdicts": good_verdicts}), encoding="utf-8")
    ok_ev = _run_verifier(ev_task["verifierCommand"], ev_ws)
    assert ok_ev.returncode == 0, ok_ev.stdout + ok_ev.stderr


def test_bird_explicit_json_mode(tmp_path: Path) -> None:
    bird_root = tmp_path / "bird_explicit"
    _make_sqlite_db(bird_root / "train" / "train_databases" / "sales_train" / "sales_train.sqlite", ["Alpha", "Beta", "Gamma"])
    _make_sqlite_db(bird_root / "dev_20240627" / "dev_databases" / "sales_dev" / "sales_dev.sqlite", ["Delta", "Epsilon", "Zeta"])

    (bird_root / "train" / "train.json").write_text(
        json.dumps(
            [
                {
                    "question_id": 10,
                    "db_id": "sales_train",
                    "question": "List regions with total non-null sales.",
                    "evidence": "Ignore NULL amounts.",
                    "SQL": "SELECT region, ROUND(SUM(amount), 2) FROM sales WHERE amount IS NOT NULL GROUP BY region",
                }
            ]
        ),
        encoding="utf-8",
    )
    (bird_root / "dev_20240627" / "dev.json").write_text(
        json.dumps(
            [
                {
                    "question_id": 20,
                    "db_id": "sales_dev",
                    "question": "Top 2 departments by average sales.",
                    "SQL": "SELECT d.dept_name, ROUND(AVG(s.amount), 2) AS avg_amt FROM sales s JOIN departments d ON s.dept_id = d.dept_id WHERE s.amount IS NOT NULL GROUP BY d.dept_name ORDER BY avg_amt DESC LIMIT 2",
                }
            ]
        ),
        encoding="utf-8",
    )

    staging = tmp_path / "staging_explicit"
    summary = ibd.materialize_broad_domains(
        staging_dir=staging,
        bird_root=bird_root,
        contractnli_root=tmp_path / "missing_cnli",
        evidence_ir_root=tmp_path / "missing_ev",
        data_analytics_train=2,
        data_analytics_holdout=2,
        legal_evidence_train=0,
        legal_evidence_holdout=0,
    )
    assert summary["provenance"]["bird_sqlite"]["modes"] == {"train": "explicit_json", "holdout": "explicit_json"}
    assert summary["counts"]["data_analytics"]["sql_train"] == 1
    assert summary["counts"]["data_analytics"]["sql_holdout"] == 1

    # Unordered query (no ORDER BY) should pass even with reversed row order!
    train_tasks = json.loads((staging / "data-analytics" / "tasks_train.json").read_text(encoding="utf-8"))
    sql_t = next(t for t in train_tasks if t["packages"] == ["sql-sqlite-analytics"])
    ws = Path(sql_t["sourceDir"])
    (ws / "query.sql").write_text(
        "SELECT region, ROUND(SUM(amount), 2) FROM sales WHERE amount IS NOT NULL GROUP BY region ORDER BY region DESC;\n",
        encoding="utf-8",
    )
    res = _run_verifier(sql_t["verifierCommand"], ws)
    assert res.returncode == 0, res.stdout + res.stderr
