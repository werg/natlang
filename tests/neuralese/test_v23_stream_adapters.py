#!/usr/bin/env python3
"""Unit tests for Wave 8 (v23) multi-domain task verifiers and hardened decontamination."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / "scripts"), str(REPO / "scripts" / "neuralese_data"), str(REPO / "training" / "neuralese")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import stream_rl_environments_to_evolve as stream_mod
import v23_stream_adapters as v23


def _run(cmd: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, timeout=30, check=False)


def test_v23_verifiers_gold_pass_and_cold_fail(tmp_path: Path) -> None:
    vdir = tmp_path / "_verifiers"
    vers = v23.write_v23_verifiers(vdir)
    assert set(vers.keys()) == {
        "stdin_code",
        "finqa",
        "tatqa",
        "cuad_audit",
        "multilabel_json",
        "unfair_tos",
        "casehold",
        "claim_packet",
        "multihop_citations",
    }

    # 1. verify_stdin_code.py (Python)
    ws = tmp_path / "stdin_py"
    ws.mkdir()
    oracle = tmp_path / "stdin_py_oracle.json"
    oracle.write_text(json.dumps({"test_cases": [{"input": "2 3\n", "output": "5\n"}]}), encoding="utf-8")
    (ws / "solution.py").write_text("# TODO\n", encoding="utf-8")
    assert _run([sys.executable, str(vers["stdin_code"]), str(oracle), str(ws / "solution.py"), "python"], ws).returncode != 0
    (ws / "solution.py").write_text("a, b = map(int, input().split())\nprint(a + b)\n", encoding="utf-8")
    assert _run([sys.executable, str(vers["stdin_code"]), str(oracle), str(ws / "solution.py"), "python"], ws).returncode == 0

    # 2. verify_finqa.py
    ws2 = tmp_path / "finqa"
    ws2.mkdir()
    o2 = tmp_path / "finqa_oracle.json"
    o2.write_text(json.dumps({"id": "t1", "exe_ans": -0.1425, "is_percentage": True}), encoding="utf-8")
    (ws2 / "answer.txt").write_text("TODO\n", encoding="utf-8")
    assert _run([sys.executable, str(vers["finqa"]), str(o2), "answer.txt"], ws2).returncode != 0
    (ws2 / "answer.txt").write_text("-14.25%\n", encoding="utf-8")
    assert _run([sys.executable, str(vers["finqa"]), str(o2), "answer.txt"], ws2).returncode == 0

    # 3. verify_tatqa.py
    ws3 = tmp_path / "tatqa"
    ws3.mkdir()
    o3 = tmp_path / "tatqa_oracle.json"
    o3.write_text(json.dumps({"uid": "u1", "answer_type": "arithmetic", "answer": 12.5, "scale": "million"}), encoding="utf-8")
    (ws3 / "answer.json").write_text("{}\n", encoding="utf-8")
    assert _run([sys.executable, str(vers["tatqa"]), str(o3), "answer.json"], ws3).returncode != 0
    (ws3 / "answer.json").write_text(json.dumps({"answer": 12500000, "scale": ""}), encoding="utf-8")
    assert _run([sys.executable, str(vers["tatqa"]), str(o3), "answer.json"], ws3).returncode == 0

    # 4. verify_cuad_audit.py (must ground excerpts verbatim in contract.txt!)
    ws4 = tmp_path / "cuad"
    ws4.mkdir()
    (ws4 / "contract.txt").write_text(
        "This Agreement shall be governed by the laws of the State of Delaware without conflict of law rules.\n",
        encoding="utf-8",
    )
    o4 = tmp_path / "cuad_oracle.json"
    o4.write_text(json.dumps({
        "clauses": {
            "clause_01": {"present": True, "answers": ["governed by the laws of the State of Delaware"]},
            "clause_02": {"present": False, "answers": []},
        }
    }), encoding="utf-8")
    assert _run([sys.executable, str(vers["cuad_audit"]), str(o4), "audit.json", "contract.txt"], ws4).returncode != 0
    # Hallucinated excerpt not in contract.txt MUST fail
    (ws4 / "audit.json").write_text(json.dumps({
        "verdicts": {
            "clause_01": {"present": True, "evidence_excerpts": ["governed by the laws of Mars"]},
            "clause_02": {"present": False, "evidence_excerpts": []},
        }
    }), encoding="utf-8")
    assert _run([sys.executable, str(vers["cuad_audit"]), str(o4), "audit.json", "contract.txt"], ws4).returncode != 0
    # Verbatim excerpt MUST pass
    (ws4 / "audit.json").write_text(json.dumps({
        "verdicts": {
            "clause_01": {"present": True, "evidence_excerpts": ["governed by the laws of the State of Delaware"]},
            "clause_02": {"present": False, "evidence_excerpts": []},
        }
    }), encoding="utf-8")
    assert _run([sys.executable, str(vers["cuad_audit"]), str(o4), "audit.json", "contract.txt"], ws4).returncode == 0

    # 5. verify_multilabel_json.py (ECtHR)
    ws5 = tmp_path / "ecthr"
    ws5.mkdir()
    o5 = tmp_path / "ecthr_oracle.json"
    o5.write_text(json.dumps({"expected": ["6", "P1-1"], "valid_labels": v23.ECHR_NAMES}), encoding="utf-8")
    (ws5 / "verdict.json").write_text(json.dumps({"violated_articles": []}), encoding="utf-8")
    assert _run([sys.executable, str(vers["multilabel_json"]), str(o5), "verdict.json", "violated_articles", "0.85"], ws5).returncode != 0
    (ws5 / "verdict.json").write_text(json.dumps({"violated_articles": ["6", "P1-1"]}), encoding="utf-8")
    assert _run([sys.executable, str(vers["multilabel_json"]), str(o5), "verdict.json", "violated_articles", "0.85"], ws5).returncode == 0

    # 6. verify_unfair_tos.py
    ws6 = tmp_path / "utos"
    ws6.mkdir()
    o6 = tmp_path / "utos_oracle.json"
    o6.write_text(json.dumps({
        "clauses": {"tos_01": ["Arbitration"], "tos_02": []},
        "categories": v23.UNFAIR_TOS_NAMES,
    }), encoding="utf-8")
    assert _run([sys.executable, str(vers["unfair_tos"]), str(o6), "audit.json"], ws6).returncode != 0
    (ws6 / "audit.json").write_text(json.dumps({"verdicts": {"tos_01": ["Arbitration"], "tos_02": []}}), encoding="utf-8")
    assert _run([sys.executable, str(vers["unfair_tos"]), str(o6), "audit.json"], ws6).returncode == 0

    # 7. verify_casehold.py
    ws7 = tmp_path / "chold"
    ws7.mkdir()
    o7 = tmp_path / "chold_oracle.json"
    o7.write_text(json.dumps({"holdings": {"case_1": 2, "case_2": 4}}), encoding="utf-8")
    (ws7 / "holdings.json").write_text(json.dumps({"holdings": {"case_1": 2, "case_2": 1}}), encoding="utf-8")
    assert _run([sys.executable, str(vers["casehold"]), str(o7), "holdings.json"], ws7).returncode != 0
    (ws7 / "holdings.json").write_text(json.dumps({"holdings": {"case_1": 2, "case_2": 4}}), encoding="utf-8")
    assert _run([sys.executable, str(vers["casehold"]), str(o7), "holdings.json"], ws7).returncode == 0

    # 8. verify_claim_packet.py (HealthVer / PubMedQA)
    ws8 = tmp_path / "claim"
    ws8.mkdir()
    o8 = tmp_path / "claim_oracle.json"
    o8.write_text(json.dumps({
        "claims": {
            "c1": {"label": "SUPPORT", "doc_id": "doc_01"},
            "c2": {"label": "NEUTRAL", "doc_id": "doc_02"},
        },
        "require_doc_id": True,
        "neutral_labels": ["NEUTRAL"],
    }), encoding="utf-8")
    (ws8 / "verdicts.json").write_text(json.dumps({"verdicts": [
        {"claim_id": "c1", "label": "SUPPORT", "evidence_doc_id": "doc_99"},
        {"claim_id": "c2", "label": "NEUTRAL", "evidence_doc_id": ""},
    ]}), encoding="utf-8")
    assert _run([sys.executable, str(vers["claim_packet"]), str(o8), "verdicts.json"], ws8).returncode != 0
    (ws8 / "verdicts.json").write_text(json.dumps({"verdicts": [
        {"claim_id": "c1", "label": "SUPPORT", "evidence_doc_id": "doc_01"},
        {"claim_id": "c2", "label": "NEUTRAL", "evidence_doc_id": ""},
    ]}), encoding="utf-8")
    assert _run([sys.executable, str(vers["claim_packet"]), str(o8), "verdicts.json"], ws8).returncode == 0

    # 9. verify_multihop_citations.py (MuSiQue / HotpotQA)
    ws9 = tmp_path / "mh"
    ws9.mkdir()
    o9 = tmp_path / "mh_oracle.json"
    o9.write_text(json.dumps({"answers": ["1960"], "supporting_docs": ["doc_05", "doc_09"]}), encoding="utf-8")
    # Missing supporting_docs MUST fail even with right answer!
    (ws9 / "answer.json").write_text(json.dumps({"answer": "1960", "supporting_docs": []}), encoding="utf-8")
    assert _run([sys.executable, str(vers["multihop_citations"]), str(o9), "answer.json"], ws9).returncode != 0
    # Right answer + right supporting docs MUST pass!
    (ws9 / "answer.json").write_text(json.dumps({"answer": "1960", "supporting_docs": ["doc_05", "doc_09"]}), encoding="utf-8")
    assert _run([sys.executable, str(vers["multihop_citations"]), str(o9), "answer.json"], ws9).returncode == 0


def test_v23_quotas_and_hardened_exclusion_index() -> None:
    assert 580 <= sum(stream_mod.DEFAULT_QUOTAS.values()) <= 620
    assert sum(stream_mod.V23_LARGE_QUOTAS.values()) >= 2000
    excl = stream_mod.ExclusionIndex()
    assert len(excl.ids) >= 12000
    # Confirm game-arenas holdout worlds are blocked if holdout.json exists
    ga_holdout = REPO / "domains" / "game-arenas" / "tasks" / "holdout.json"
    if ga_holdout.is_file():
        items = json.loads(ga_holdout.read_text(encoding="utf-8"))
        assert items
        assert excl.match(items[0]["id"], items[0]["sourceGroup"]) is not None
