"""Targeted tests for Wave 7 (v14) streaming RL diversity, dropout tuning, and strict decontamination."""

from __future__ import annotations

import json
import random
import shlex
import sqlite3
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "training" / "neuralese"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import stream_rl_environments_to_evolve as stream  # noqa: E402
import v14_stream_adapters as v14  # noqa: E402
from natlang_neuralese.common.domain_copy import (  # noqa: E402
    DROPOUT_SCHEDULE,
    VALID_DROPOUT_MODES,
    choose_group_dropout_mode,
)


def _run(cmd: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["bash", "-lc", cmd], cwd=str(cwd), capture_output=True, text=True)


def test_dropout_schedule_v14_favors_full_packages() -> None:
    modes = [m for m, _ in DROPOUT_SCHEDULE]
    cutoffs = [c for _, c in DROPOUT_SCHEDULE]
    assert modes[0] == "full"
    assert cutoffs[0] == pytest.approx(0.85)
    assert cutoffs[-1] == pytest.approx(1.0)
    assert all(a < b for a, b in zip(cutoffs, cutoffs[1:]))
    assert VALID_DROPOUT_MODES == {"full", "partial", "channel_codebase_only", "channel_kb_only", "cold_start"}

    counts = Counter(choose_group_dropout_mode(f"v14-seed-{i}", enabled=True) for i in range(5000))
    assert 0.83 <= counts["full"] / 5000 <= 0.87
    assert 0.03 <= counts["cold_start"] / 5000 <= 0.055
    assert set(counts.keys()) == VALID_DROPOUT_MODES
    assert all(choose_group_dropout_mode(f"v14-seed-{i}", enabled=False) == "full" for i in range(25))


def test_polyglot_decontamination_blocks_all_aider_polyglot_slugs() -> None:
    excl = stream.ExclusionIndex()
    pub = json.loads((REPO_ROOT / "training" / "public-10x-benchmark-exclusions.json").read_text(encoding="utf-8"))
    aider_slugs = pub["benchmarks"]["aider_polyglot"]["slugs"]
    assert len(aider_slugs) >= 225
    assert len(excl.aider_polyglot_slugs) >= 225
    assert len(excl.aider_polyglot_bare_slugs) >= 90

    # Every single aider_polyglot slug and its bare exercise name MUST be blocked across JS & C++!
    for full_slug in aider_slugs:
        parts = full_slug.split("_", 2)
        assert len(parts) == 3
        bare = parts[2]
        assert excl.is_aider_polyglot_excluded(full_slug) is not None
        assert excl.is_aider_polyglot_excluded(bare) is not None
        assert excl.is_aider_polyglot_excluded(bare.replace("-", "_")) is not None
        assert v14.is_polyglot_excluded(
            excl,
            slug=bare,
            lang="javascript",
            task_id=f"se_poly_js_ex_{bare}",
            source_group=f"polyglot-exercism:javascript:{bare}",
        ) is not None
        assert v14.is_polyglot_excluded(
            excl,
            slug=bare,
            lang="cpp",
            task_id=f"se_poly_cpp_ex_{bare}",
            source_group=f"polyglot-exercism:cpp:{bare}",
        ) is not None

    # Clean non-heldout slugs pass decontamination
    for clean_slug in ("anagram", "armstrong-numbers", "collatz-conjecture"):
        assert excl.is_aider_polyglot_excluded(clean_slug) is None
        assert v14.is_polyglot_excluded(
            excl,
            slug=clean_slug,
            lang="javascript",
            task_id=f"se_poly_js_ex_{clean_slug}",
            source_group=f"polyglot-exercism:javascript:{clean_slug}",
            prompt_text="Implement a clean algorithmic utility in JavaScript.",
        ) is None

    # Fail closed when ExclusionIndex is omitted
    with pytest.raises(ValueError, match="ExclusionIndex is required"):
        v14.is_polyglot_excluded(None, slug="anagram", lang="javascript", task_id="t", source_group="sg")


def test_polyglot_js_and_cpp_verifiers_cold_fail_and_gold_pass(tmp_path: Path) -> None:
    verifiers = v14.write_v14_verifiers(tmp_path / "_verifiers")

    # 1. Exercism-style Node ESM Jest verifier
    ws_js = tmp_path / "ws_poly_js"
    ver_js = tmp_path / "ver_poly_js"
    ws_js.mkdir()
    ver_js.mkdir()
    (ws_js / "package.json").write_text('{"type": "module"}\n', encoding="utf-8")
    (ws_js / "adder.js").write_text("export const add = () => { throw new Error('todo'); };\n", encoding="utf-8")
    (ver_js / "adder.spec.js").write_text(
        "import { describe, expect, test, xtest } from '@jest/globals';\n"
        "import { add } from './adder';\n"
        "describe('add', () => {\n"
        "  test('adds two integers', () => { expect(add(2, 3)).toBe(5); });\n"
        "  xtest('handles negatives', () => { expect(add(-4, 1)).toBe(-3); });\n"
        "});\n",
        encoding="utf-8",
    )
    cmd_js = shlex.join(["node", str(verifiers["polyglot_js"]), str(ver_js)])
    assert _run(cmd_js, ws_js).returncode != 0
    (ws_js / "adder.js").write_text("export const add = (a, b) => a + b;\n", encoding="utf-8")
    res_js = _run(cmd_js, ws_js)
    assert res_js.returncode == 0, res_js.stdout + res_js.stderr
    assert json.loads(res_js.stdout.strip())["passed_count"] == 2

    # 2. HumanEval-X JS verifier (strict console.assert + ESM export stripping)
    ws_hx_js = tmp_path / "ws_hx_js"
    ws_hx_js.mkdir()
    test_hx_js = tmp_path / "hx_test.js"
    test_hx_js.write_text(
        "console.assert(doubleVal(3) === 6);\nconsole.assert(doubleVal(-2) === -4);\n",
        encoding="utf-8",
    )
    (ws_hx_js / "solution.js").write_text("const doubleVal = (x) => { throw new Error('stub'); };\n", encoding="utf-8")
    cmd_hx_js = shlex.join(["node", str(verifiers["humanevalx_js"]), str(test_hx_js), str(ws_hx_js / "solution.js")])
    assert _run(cmd_hx_js, ws_hx_js).returncode != 0
    # Wrong answer MUST fail even though default console.assert doesn't throw!
    (ws_hx_js / "solution.js").write_text("const doubleVal = (x) => x + 1;\n", encoding="utf-8")
    assert _run(cmd_hx_js, ws_hx_js).returncode != 0
    # ESM export syntax passes
    (ws_hx_js / "solution.js").write_text("export const doubleVal = (x) => x * 2;\n", encoding="utf-8")
    res_hx_js = _run(cmd_hx_js, ws_hx_js)
    assert res_hx_js.returncode == 0, res_hx_js.stdout + res_hx_js.stderr
    assert json.loads(res_hx_js.stdout.strip())["assertions_passed"] == 2

    # 3. Exercism-style C++17 verifier
    ws_cpp = tmp_path / "ws_poly_cpp"
    ver_cpp = tmp_path / "ver_poly_cpp"
    ws_cpp.mkdir()
    ver_cpp.mkdir()
    (ws_cpp / "adder.h").write_text("#pragma once\nnamespace adder { int add(int a, int b); }\n", encoding="utf-8")
    (ws_cpp / "adder.cpp").write_text('#include "adder.h"\nnamespace adder { int add(int, int) { return 0; } }\n', encoding="utf-8")
    (ver_cpp / "adder_test.cpp").write_text(
        '#include "adder.h"\n#include <cassert>\nint main() { assert(adder::add(2, 3) == 5); assert(adder::add(-1, 4) == 3); return 0; }\n',
        encoding="utf-8",
    )
    cmd_cpp = shlex.join(["bash", str(verifiers["polyglot_cpp"]), str(ver_cpp)])
    assert _run(cmd_cpp, ws_cpp).returncode != 0
    (ws_cpp / "adder.cpp").write_text('#include "adder.h"\nnamespace adder { int add(int a, int b) { return a + b; } }\n', encoding="utf-8")
    res_cpp = _run(cmd_cpp, ws_cpp)
    assert res_cpp.returncode == 0, res_cpp.stdout + res_cpp.stderr

    # 4. HumanEval-X C++17 verifier
    ws_hx_cpp = tmp_path / "ws_hx_cpp"
    ws_hx_cpp.mkdir()
    test_hx_cpp = tmp_path / "test_main.cpp"
    test_hx_cpp.write_text(
        "#undef NDEBUG\n#include <assert.h>\nint main() { assert(triple_val(4) == 12); assert(triple_val(-3) == -9); return 0; }\n",
        encoding="utf-8",
    )
    (ws_hx_cpp / "solution.cpp").write_text(
        '#include <stdexcept>\nint triple_val(int x) { throw std::runtime_error("stub"); }\n',
        encoding="utf-8",
    )
    cmd_hx_cpp = shlex.join(["bash", str(verifiers["humanevalx_cpp"]), str(test_hx_cpp), str(ws_hx_cpp / "solution.cpp")])
    assert _run(cmd_hx_cpp, ws_hx_cpp).returncode != 0
    (ws_hx_cpp / "solution.cpp").write_text("int triple_val(int x) { return x * 3; }\n", encoding="utf-8")
    res_hx_cpp = _run(cmd_hx_cpp, ws_hx_cpp)
    assert res_hx_cpp.returncode == 0, res_hx_cpp.stdout + res_hx_cpp.stderr


def test_synth_long_context_determinism_non_oolong_and_strict_answer_verifier(tmp_path: Path) -> None:
    verifiers = v14.write_v14_verifiers(tmp_path / "_verifiers")

    # 1. Determinism across identical seeds
    c1 = v14.generate_synth_long_context_case(
        scenario="service_telemetry", query_type="needle_correlate", target_tokens=16000, rng=random.Random(12345)
    )
    c2 = v14.generate_synth_long_context_case(
        scenario="service_telemetry", query_type="needle_correlate", target_tokens=16000, rng=random.Random(12345)
    )
    assert c1 == c2
    assert 15500 <= c1["est_tokens"] <= 20000
    assert "oolong" not in c1["context_text"].lower()
    assert "oolong" not in c1["question_md"].lower()

    # 2. All 4 scenarios x 6 query types materialize cleanly, fail on cold workspace & prose, pass on exact single-line value
    excl = stream.ExclusionIndex()
    seen = stream.SeenLedger(tmp_path / "seen.jsonl")
    tasks, ledger, stats = v14.stream_synth_long_context(
        quota=24,
        ws_root=tmp_path / "ws",
        oracle_dir=tmp_path / "oracle",
        verify_lc_py=verifiers["synth_long_context"],
        excl=excl,
        seen=seen,
        rng=random.Random(9876),
        batch_tag="unit-test",
    )
    assert len(tasks) == 24
    assert len(ledger) == 24
    assert len(stats["by_scenario"]) == 4
    assert len(stats["by_query_type"]) == 6

    for t in tasks[:8]:
        assert t["sandbox"] == "git"
        assert t["domain"] == "knowledge-operations"
        assert "oolong" not in json.dumps(t).lower()
        assert "answer.txt" in t["verifierCommand"]
        ws = Path(t["sourceDir"])
        assert (ws / "context.txt").is_file()
        assert (ws / "question.md").is_file()
        ctx_len = len((ws / "context.txt").read_text(encoding="utf-8"))
        assert ctx_len >= 60_000, f"Expected >= 16k tokens (~64k chars), got {ctx_len}"

        # Cold workspace (`TODO`) MUST fail
        assert _run(t["verifierCommand"], ws).returncode != 0

        # Load exact ground truth from oracle and test strict discipline
        oracle = json.loads((tmp_path / "oracle" / f"{t['id']}.json").read_text(encoding="utf-8"))
        exp_str = f"{oracle['expected']:.2f}" if oracle["answer_type"] == "decimal" else str(oracle["expected"])

        # Verbose prose prefix MUST fail
        (ws / "answer.txt").write_text(f"The answer is {exp_str}\n", encoding="utf-8")
        assert _run(t["verifierCommand"], ws).returncode != 0

        # Multi-line dump MUST fail
        (ws / "answer.txt").write_text(f"Summary:\n{exp_str}\n", encoding="utf-8")
        assert _run(t["verifierCommand"], ws).returncode != 0

        # Markdown fence MUST fail
        (ws / "answer.txt").write_text(f"```\n{exp_str}\n```\n", encoding="utf-8")
        assert _run(t["verifierCommand"], ws).returncode != 0

        # Exact single-line value MUST pass
        (ws / "answer.txt").write_text(f"{exp_str}\n", encoding="utf-8")
        ok = _run(t["verifierCommand"], ws)
        assert ok.returncode == 0, ok.stdout + ok.stderr


def test_bird_sql_complexity_and_answer_sql_alignment(tmp_path: Path) -> None:
    simple = "SELECT name FROM users WHERE id = 1"
    rich = (
        "SELECT d.name, AVG(CAST(o.amount AS REAL)) "
        "FROM departments d "
        "LEFT JOIN employees e ON e.dept_id = d.id "
        "INNER JOIN orders o ON o.emp_id = e.id "
        "WHERE o.amount IS NOT NULL "
        "GROUP BY d.name HAVING COUNT(*) >= 3"
    )
    assert stream._bird_sql_complexity_score(rich) >= stream._bird_sql_complexity_score(simple) + 12

    verifiers = stream._write_shared_verifiers(tmp_path / "_verifiers")
    src_db = tmp_path / "sample.sqlite"
    conn = sqlite3.connect(str(src_db))
    conn.execute("CREATE TABLE dept (id INT, name TEXT)")
    conn.execute("CREATE TABLE emp (id INT, dept_id INT, salary REAL)")
    conn.executemany("INSERT INTO dept VALUES (?, ?)", [(1, "eng"), (2, "ops")])
    conn.executemany("INSERT INTO emp VALUES (?, ?, ?)", [(1, 1, 100.0), (2, 1, None), (3, 2, 80.0)])
    conn.commit()
    conn.close()

    ws = tmp_path / "ws_bird"
    ws.mkdir()
    (ws / "database.sqlite").symlink_to(src_db.resolve())
    (ws / "answer.sql").write_text("-- Write your read-only SQLite SELECT query here\n", encoding="utf-8")
    oracle = tmp_path / "bird_oracle.json"
    oracle.write_text(json.dumps({"ordered": True, "expected_rows": [["eng", 100.0], ["ops", 80.0]]}), encoding="utf-8")

    cmd = shlex.join([sys.executable, str(verifiers["bird_sql"]), str(oracle), "answer.sql", "database.sqlite"])
    cold = _run(cmd, ws)
    assert cold.returncode != 0
    assert "empty answer.sql" in cold.stdout

    (ws / "answer.sql").write_text(
        "SELECT d.name, AVG(e.salary) FROM dept d JOIN emp e ON e.dept_id = d.id "
        "WHERE e.salary IS NOT NULL GROUP BY d.name ORDER BY d.name ASC;\n",
        encoding="utf-8",
    )
    gold = _run(cmd, ws)
    assert gold.returncode == 0, gold.stdout + gold.stderr


def test_default_quotas_v14_targets() -> None:
    total = sum(stream.DEFAULT_QUOTAS.values())
    assert 580 <= total <= 620
    poly_share = (stream.DEFAULT_QUOTAS["polyglot_js"] + stream.DEFAULT_QUOTAS["polyglot_cpp"]) / total
    assert 0.15 <= poly_share <= 0.20
    rlm_share = stream.DEFAULT_QUOTAS["synth_long_context"] / total
    assert 0.09 <= rlm_share <= 0.12
    assert stream.DEFAULT_QUOTAS["bird_sql_train"] >= 80
    assert "oolong_val" not in stream.DEFAULT_QUOTAS
    assert "ds1000_datascience" not in stream.DEFAULT_QUOTAS
