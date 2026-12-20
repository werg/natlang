from __future__ import annotations

import json
import shlex
import sqlite3
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts"), str(REPO_ROOT / "scripts" / "neuralese_data")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import allenai_rl_adapters as allenai  # noqa: E402
import stream_rl_environments_to_evolve as stream  # noqa: E402


def _run(cmd: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["bash", "-lc", cmd], cwd=str(cwd), capture_output=True, text=True)


def test_exclusion_index_blocks_all_public_10x_benchmarks() -> None:
    excl = stream.ExclusionIndex()
    assert len(excl.ids) >= 10000
    # All 11 BIRD dev DBs blocked
    for db in (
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
    ):
        assert db in excl.bird_dev_dbs
    # BigCodeBench-Hard IDs blocked
    assert "BigCodeBench/100" in excl.bcb_hard_ids
    assert excl.match("BigCodeBench/100") is not None
    # Terminal-Bench 2.1 & Aider Polyglot blocked
    assert excl.match("adaptive-rejection-sampler") is not None
    assert excl.match("polyglot_cpp_all-your-base") is not None
    # OOLONG-Synth test IDs & windows blocked
    assert "30009" in excl.oolong_test_windows or "30010" in excl.oolong_test_windows
    assert excl.match("oolong_test_313030032") is not None
    # ContractNLI & SciFact test docs blocked
    assert len(excl.contractnli_test_doc_ids) >= 10


def test_seen_ledger_enforces_single_epoch(tmp_path: Path) -> None:
    prior = tmp_path / "prior_tasks.json"
    prior.write_text(
        json.dumps([
            {"id": "task_00100", "sourceGroup": "sg:00100"},
            {"id": "le_nda_train_doc42", "sourceGroup": "contractnli:train:doc:42"},
        ]),
        encoding="utf-8",
    )
    ledger = stream.SeenLedger(tmp_path / "seen_task_ids.jsonl")
    added = ledger.seed_from_task_files([prior])
    assert added == 2
    assert ledger.is_seen("task_00100")
    assert ledger.is_seen("contractnli:doc:42")
    assert not ledger.is_seen("task_99999")

    ledger.record_batch(
        [{"task_id": "t_new_1", "source_group": "sg:new1", "canonical_key": "ck:1", "source": "unit"}],
        batch_id="batch-0001",
    )
    reloaded = stream.SeenLedger(tmp_path / "seen_task_ids.jsonl")
    assert reloaded.is_seen("t_new_1")
    assert reloaded.is_seen("sg:new1")
    assert reloaded.is_seen("ck:1")
    assert reloaded.records_count == 3


def test_verifiers_cold_fail_and_gold_pass(tmp_path: Path) -> None:
    vdir = tmp_path / "_verifiers"
    verifiers = stream._write_shared_verifiers(vdir)
    ai_verifiers = allenai.write_allenai_verifiers(vdir)

    # 1. Repo impact triage verifier
    ws1 = tmp_path / "ws_triage"
    ws1.mkdir()
    o1 = tmp_path / "o_triage.json"
    expected_triage = {
        "repo_id": "repo-x",
        "symbol_module": "core.py",
        "risk_tier": "shared_helper",
        "requires_migration": False,
        "affected_modules": ["a.py", "b.py"],
    }
    o1.write_text(json.dumps({"expected": expected_triage}), encoding="utf-8")
    cmd1 = shlex.join([sys.executable, str(verifiers["repo_triage"]), str(o1), "decision.json"])
    assert _run(cmd1, ws1).returncode not in (0, 127)
    (ws1 / "decision.json").write_text(json.dumps({**expected_triage, "affected_modules": ["b.py", "a.py"]}), encoding="utf-8")
    assert _run(cmd1, ws1).returncode == 0

    # 2. Repo tracing verifier
    ws2 = tmp_path / "ws_trace"
    ws2.mkdir()
    o2 = tmp_path / "o_trace.json"
    o2.write_text(json.dumps({"expected": ["a.py:foo", "b.py:bar"]}), encoding="utf-8")
    cmd2 = shlex.join([sys.executable, str(verifiers["repo_tracing"]), str(o2), "answer.json"])
    assert _run(cmd2, ws2).returncode not in (0, 127)
    (ws2 / "answer.json").write_text(json.dumps(["b.py:bar", "a.py:foo"]), encoding="utf-8")
    assert _run(cmd2, ws2).returncode == 0

    # 3. Multi-doc QA verifier (exact MC + span alternates)
    ws3 = tmp_path / "ws_qa"
    ws3.mkdir()
    o3 = tmp_path / "o_qa.json"
    o3.write_text(json.dumps({"expected": "Hong Kong dollar", "oracle": {"level": "span", "threshold": 0.8, "alternates": ["HKD"]}}), encoding="utf-8")
    cmd3 = shlex.join([sys.executable, str(verifiers["multidoc_qa"]), str(o3), "answer.json"])
    assert _run(cmd3, ws3).returncode not in (0, 127)
    (ws3 / "answer.json").write_text(json.dumps({"answer": "HKD"}), encoding="utf-8")
    assert _run(cmd3, ws3).returncode == 0

    # 4. BIRD SQL verifier with symlinked DB
    src_db = tmp_path / "orig.sqlite"
    conn = sqlite3.connect(str(src_db))
    conn.execute("CREATE TABLE items (name TEXT, price REAL)")
    conn.executemany("INSERT INTO items VALUES (?, ?)", [("a", 10.0), ("b", 20.5)])
    conn.commit()
    conn.close()
    ws4 = tmp_path / "ws_sql"
    ws4.mkdir()
    (ws4 / "database.sqlite").symlink_to(src_db.resolve())
    o4 = tmp_path / "o_sql.json"
    o4.write_text(json.dumps({"ordered": True, "expected_rows": [["b", 20.5], ["a", 10.0]]}), encoding="utf-8")
    cmd4 = shlex.join([sys.executable, str(verifiers["bird_sql"]), str(o4), "query.sql", "database.sqlite"])
    assert _run(cmd4, ws4).returncode not in (0, 127)
    (ws4 / "query.sql").write_text("SELECT name, price FROM items ORDER BY price DESC;\n", encoding="utf-8")
    assert _run(cmd4, ws4).returncode == 0

    # 5. Dolci code verifier
    ws5 = tmp_path / "ws_dcode"
    ws5.mkdir()
    o5 = tmp_path / "o_dcode.json"
    o5.write_text(json.dumps({"asserts": ["assert add(1, 2) == 3", "assert add(-1, 1) == 0"]}), encoding="utf-8")
    cmd5 = shlex.join([sys.executable, str(ai_verifiers["dolci_code"]), str(o5), "solution.py"])
    assert _run(cmd5, ws5).returncode not in (0, 127)
    (ws5 / "solution.py").write_text("def add(a, b): return a + b\n", encoding="utf-8")
    assert _run(cmd5, ws5).returncode == 0

    # 6. Dolci math verifier
    ws6 = tmp_path / "ws_dmath"
    ws6.mkdir()
    o6 = tmp_path / "o_dmath.json"
    o6.write_text(json.dumps({"ground_truth": ["3/4"]}), encoding="utf-8")
    cmd6 = shlex.join([sys.executable, str(ai_verifiers["dolci_math"]), str(o6), "answer.txt"])
    assert _run(cmd6, ws6).returncode not in (0, 127)
    (ws6 / "answer.txt").write_text("\\boxed{\\frac{6}{8}}\n", encoding="utf-8")
    assert _run(cmd6, ws6).returncode == 0

    # 7. IF multi-constraint verifier
    ws7 = tmp_path / "ws_if"
    ws7.mkdir()
    o7 = tmp_path / "o_if.json"
    o7.write_text(
        json.dumps({
            "constraints": [
                {"id": "detectable_format:title", "kwargs": {}},
                {"id": "punctuation:no_comma", "kwargs": {}},
                {"id": "keywords:existence", "kwargs": {"keywords": ["alpha", "beta"]}},
                {"id": "keywords:forbidden_words", "kwargs": {"forbidden_words": ["gamma"]}},
            ]
        }),
        encoding="utf-8",
    )
    cmd7 = shlex.join([sys.executable, str(ai_verifiers["if_constraints"]), str(o7), "response.txt"])
    assert _run(cmd7, ws7).returncode not in (0, 127)
    (ws7 / "response.txt").write_text("<<Audit Summary>>\nAlpha meets beta without banned terms.\n", encoding="utf-8")
    assert _run(cmd7, ws7).returncode == 0
    (ws7 / "response.txt").write_text("<<Audit Summary>>\nAlpha, meets beta and gamma.\n", encoding="utf-8")
    assert _run(cmd7, ws7).returncode != 0

    # 8. OpenThoughts nl2bash verifier
    ws8 = tmp_path / "ws_nl2b"
    ws8.mkdir()
    exp8 = tmp_path / "exp.txt"
    exp8.write_text("line1\nline2\n", encoding="utf-8")
    cmd8 = shlex.join([sys.executable, str(verifiers["ot_nl2bash"]), str(exp8), "command_capture.txt"])
    assert _run(cmd8, ws8).returncode not in (0, 127)
    (ws8 / "command_capture.txt").write_text("line1\nline2\n", encoding="utf-8")
    assert _run(cmd8, ws8).returncode == 0


def test_disallowed_oolong_val_and_ds1000_removed_and_allenai_decontam_real(tmp_path: Path) -> None:
    import pytest
    import ingest_evolve_tasks as iet

    # 1. OOLONG-Val and DS-1000 are completely removed from DEFAULT_QUOTAS and refused if passed explicitly.
    assert "oolong_val" not in stream.DEFAULT_QUOTAS
    assert "ds1000_datascience" not in stream.DEFAULT_QUOTAS
    for banned in ("oolong_val", "ds1000_datascience"):
        with pytest.raises(ValueError, match="disallowed"):
            stream.materialize_next_batch(
                stream_root=tmp_path / f"s_{banned}",
                quotas={banned: 5},
                seed_prior_pools=False,
                preflight_per_family=0,
            )

    # 2. ExclusionIndex fails closed on missing/corrupt public exclusions file.
    with pytest.raises(FileNotFoundError):
        stream.ExclusionIndex(pub_excl_path=tmp_path / "missing_pub.json")

    # 3. AllenAI decontamination catches real benchmark IDs, normalized IDs, source-split hashes, and prompt n-grams!
    excl = stream.ExclusionIndex()
    assert allenai.decontaminate_allenai_item(
        excl,
        prompt="Solve BigCodeBench/100 cleanly in Python.",
        raw_ids=["se_dolci_code_fakehash"],
    ) is not None
    # Exact source-split-reservations.json SHA-256 text match
    res_data = json.loads((REPO_ROOT / "training" / "source-split-reservations.json").read_text(encoding="utf-8"))
    sample_res_hash = res_data["records"][0]["id"]
    assert excl.match(sample_res_hash) == sample_res_hash
    # Synthesize a benchmark prompt into excl and verify prompt-level decontamination catches paraphrased wrapper!
    bench_prompt = "Implement a deterministic sliding window median calculator over floating point arrays with odd and even lengths"
    excl._index_benchmark_text("bench_test_item", bench_prompt)
    assert allenai.decontaminate_allenai_item(
        excl,
        prompt=f"Please help: {bench_prompt} in Python 3.",
        raw_ids=["unmatched_synthetic_id_xyz"],
    ) is not None
    # Clean unrelated prompt passes
    assert allenai.decontaminate_allenai_item(
        excl,
        prompt="Compute the greatest common divisor of two positive integers using Euclid's algorithm.",
        raw_ids=["clean_unique_id_999"],
    ) is None
    # Fail closed when excl is None
    with pytest.raises(ValueError, match="ExclusionIndex is required"):
        allenai.decontaminate_allenai_item(None, prompt="anything")
