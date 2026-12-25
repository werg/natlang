"""Unit tests for NatLang Capability-Ceiling Wins:
1. OOLONG ANSWER_TYPE.COMPARISON scorer (sentence forms, canonical equivalence, negative & ambiguous guards).
2. Stage-0 Tinker-to-local native distillation chaining in run_gx10_externalization_pipeline.py.
3. v15 pass-only contract_verify_bonus & delegation=heavy long-context child-use shaping in tinker_rubrics.py.
4. platform-linux-docker/SKILL.md media/binary probing & adversarial return_result contract guards.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import distill_tinker_evolve_to_native as dten  # noqa: E402
import ingest_public_10x_benchmarks as ingest_pub  # noqa: E402
import run_gx10_externalization_pipeline as gx10_pipe  # noqa: E402
from natlang_neuralese.common.hashing import sha256_file_hex_cached  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    IdiomaticSignals,
    RubricScore,
    apply_tinker_reward_shaping,
    compute_contract_verify_bonus,
    extract_idiomatic_signals,
    is_heavy_long_context_or_multi_item,
    score_evolve_architect_rubric,
)


def _load_oolong_scorer():
    ns: dict[str, Any] = {}
    exec(compile(ingest_pub.VERIFY_OOLONG_SCRIPT, "<VERIFY_OOLONG_SCRIPT>", "exec"), ns)
    return ns["score_oolong_prediction"]


# --------------------------------------------------------------------------- 1. OOLONG COMPARISON scorer


def test_oolong_comparison_scorer_sentences_exact_negative_and_ambiguous() -> None:
    score_oolong = _load_oolong_scorer()

    # Sentence and wrapped forms matching canonical gold phrases
    positive_cases = [
        ("Answer: negative is more common than positive", "['more common than']"),
        ("Final answer: negative is more common than positive.", "['more common']"),
        ("more common than", "['more common than']"),
        ("more common", "['more common than']"),
        ("more common than", "['more common']"),
        ("Answer: positive is less common than negative", "['less common than']"),
        ("less common", "['less common than']"),
        ("Answer: positive and negative have the same frequency as each other.", "['same frequency as']"),
        ("the same frequency", "['same frequency as']"),
        ("same frequency as", "['the same frequency']"),
        ("same frequency", "['the same frequency']"),
        ("```text\nAnswer: label A is more common than label B.\n```", "['more common than']"),
    ]
    for pred, gold in positive_cases:
        ok, details = score_oolong(pred, gold, "ANSWER_TYPE.COMPARISON")
        assert ok is True, f"Expected PASS for pred={pred!r} vs gold={gold!r}, got {details}"
        assert details["ambiguous"] is False

    # Wrong polarity / unrelated / empty predictions MUST fail
    negative_cases = [
        ("Answer: negative is less common than positive", "['more common than']"),
        ("same frequency as", "['more common than']"),
        ("more common than", "['less common than']"),
        ("less common", "['the same frequency']"),
        ("positive", "['more common than']"),
        ("", "['more common than']"),
    ]
    for pred, gold in negative_cases:
        ok, details = score_oolong(pred, gold, "ANSWER_TYPE.COMPARISON")
        assert ok is False, f"Expected FAIL for pred={pred!r} vs gold={gold!r}, got {details}"

    # Ambiguous (multiple polarities) and negated predictions MUST NOT match blindly
    ambiguous_cases = [
        ("negative could be more common than or less common than positive", "['more common than']"),
        ("either more common or the same frequency", "['more common']"),
        ("less common than or same frequency as", "['less common than']"),
    ]
    for pred, gold in ambiguous_cases:
        ok, details = score_oolong(pred, gold, "ANSWER_TYPE.COMPARISON")
        assert ok is False, f"Expected FAIL (ambiguous) for pred={pred!r} vs gold={gold!r}, got {details}"
        assert details["ambiguous"] is True

    negated_cases = [
        ("Answer: negative is not more common than positive", "['more common than']"),
        ("Answer: they do not have the same frequency as each other", "['same frequency as']"),
        ("neither more common nor less common", "['more common than']"),
        ("no less common than positive", "['less common than']"),
    ]
    for pred, gold in negated_cases:
        ok, details = score_oolong(pred, gold, "ANSWER_TYPE.COMPARISON")
        assert ok is False, f"Expected FAIL (negated) for pred={pred!r} vs gold={gold!r}, got {details}"


# --------------------------------------------------------------------------- 2. Stage-0 GX10 Externalization Pipeline


def _make_fake_gx10_env(tmp_path: Path) -> dict[str, Path]:
    nvme = tmp_path / "nvme"
    hdd = tmp_path / "hdd"
    hkb_root = tmp_path / "hindsight-kb"
    domains_root = tmp_path / "domains"
    for d in ("software-engineering", "data-analytics", "knowledge-operations", "legal-evidence"):
        (domains_root / d / "packages" / f"{d}-pkg").mkdir(parents=True)
    (domains_root / "software-engineering" / ".natlang" / "hkb").mkdir(parents=True)
    (domains_root / "software-engineering" / ".natlang" / "hkb" / "hkb_overlay.sqlite").write_bytes(b"hkb")
    (domains_root / "software-engineering" / ".natlang" / "meta-bank").mkdir(parents=True)
    (domains_root / "software-engineering" / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors").write_bytes(b"sb")

    wave = nvme / "evolve-terminal-lego-20261215" / "ambitious-wave1-20261220"
    ckpt_dir = wave / "lfm3-1p7b-verified-refresh-v5"
    ckpt_dir.mkdir(parents=True)
    ckpt = ckpt_dir / "checkpoint.pt"
    ckpt.write_bytes(b"initial-ckpt")
    (ckpt_dir / "checkpoint.sha256").write_text("a" * 64 + "\n", encoding="utf-8")

    tinker_run_1 = nvme / "tinker-online-evolve-rl-v14-polyglot-rlm-r3"
    tinker_run_1.mkdir(parents=True)
    (tinker_run_1 / "recorded-rollouts.jsonl").write_text("", encoding="utf-8")
    tinker_run_2 = nvme / "tinker-online-evolve-rl-v15-delegation"
    tinker_run_2.mkdir(parents=True)
    (tinker_run_2 / "recorded-rollouts.jsonl").write_text("", encoding="utf-8")

    (nvme / "evolve-single-epoch-stream" / "run-0001").mkdir(parents=True)
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4").mkdir(parents=True)
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4" / "manifest.json").write_text("{}\n", encoding="utf-8")
    base_dir = tmp_path / "lfm3-base"
    base_dir.mkdir()
    hkb_root.mkdir()
    return {
        "nvme": nvme,
        "hdd": hdd,
        "hkb_root": hkb_root,
        "domains_root": domains_root,
        "base_dir": base_dir,
        "ckpt": ckpt,
        "tinker_run_1": tinker_run_1,
        "tinker_run_2": tinker_run_2,
    }


def test_gx10_pipeline_stage_0_dry_run_chains_distilled_checkpoint_into_a_b_c(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    env = _make_fake_gx10_env(tmp_path)
    out_dir = tmp_path / "out-0abc"
    teacher_sampler = "tinker://run-v14/sampler_weights/step-63"

    rc = gx10_pipe.main([
        "--run-id", "test-stage0",
        "--stages", "0,A,B,C",
        "--out-dir", str(out_dir),
        "--data-nvme", str(env["nvme"]),
        "--data-hdd", str(env["hdd"]),
        "--hindsight-kb-root", str(env["hkb_root"]),
        "--domains-root", str(env["domains_root"]),
        "--base", str(env["base_dir"]),
        "--distill-tinker-runs", f"{env['tinker_run_1']},{env['tinker_run_2']}",
        "--distill-teacher-sampler", teacher_sampler,
        "--distill-steps", "250",
        "--stage-0-budget-gb", "48.0",
        "--dry-run",
    ])
    assert rc == 0
    plan = json.loads(capsys.readouterr().out)

    assert plan["selected_stages"] == ["0", "A", "B", "C"]
    assert [s["stage"] for s in plan["stages"]] == [
        "0_distill_tinker_to_native_lfm3",
        "A_sleep_compiler_all_4_domains",
        "B_seesaw_posmem_fwem_hkb_inkling",
        "C_serve_true_neuralese_and_paired_smoke",
    ]

    expected_distilled_ckpt = str(out_dir.resolve() / "stage-0-distill" / "checkpoint.pt")
    assert plan["resolved_inventory"]["checkpoint"] == str(env["ckpt"])
    assert plan["resolved_inventory"]["effective_checkpoint"] == expected_distilled_ckpt
    assert plan["resolved_inventory"]["stage_0_output_checkpoint"] == expected_distilled_ckpt

    # Stage 0 wraps distill_tinker_evolve_to_native.py in memory_ledger.py with budget 48.0
    st0 = plan["stages"][0]
    cmd0 = st0["cmd"]
    assert any("memory_ledger.py" in c for c in cmd0)
    assert cmd0[cmd0.index("--budget-gb") + 1] == "48.0"
    assert "NATLANG_DISTILL_MAX_STEPS=250" in cmd0
    sep_idx = cmd0.index("--")
    inner0 = cmd0[sep_idx + 1:]
    assert inner0[2].endswith("distill_tinker_evolve_to_native.py")
    assert inner0[inner0.index("--out-dir") + 1] == str(out_dir.resolve() / "stage-0-distill")
    assert inner0[inner0.index("--checkpoint") + 1] == str(env["ckpt"])
    assert inner0[inner0.index("--teacher-sampler-path") + 1] == teacher_sampler
    assert "--fetch-teacher-topk" in inner0

    # Verify Stage 0 inner CLI flags parse cleanly with distill_tinker_evolve_to_native.parse_args!
    parsed_dten = dten.parse_args(inner0[3:])
    assert parsed_dten.out_dir == out_dir.resolve() / "stage-0-distill"
    assert parsed_dten.teacher_sampler_path == teacher_sampler
    assert parsed_dten.fetch_teacher_topk is True
    assert parsed_dten.run_dir == [str(env["tinker_run_1"].resolve()), str(env["tinker_run_2"].resolve())]

    # Refreshed Stage-0 checkpoint is automatically wired into Stage A, Stage B, Stage C, and pinned manifest!
    cmd_a = plan["stages"][1]["cmd"]
    assert cmd_a[cmd_a.index("--checkpoint") + 1] == expected_distilled_ckpt
    cmd_b = plan["stages"][2]["cmd"]
    assert cmd_b[cmd_b.index("--checkpoint") + 1] == expected_distilled_ckpt
    stage_c = plan["stages"][3]
    ext_actor = stage_c["with_externalization"]["actor_cmd"]
    plain_actor = stage_c["plain_small"]["actor_cmd"]
    assert ext_actor[ext_actor.index("--checkpoint") + 1] == expected_distilled_ckpt
    assert plain_actor[plain_actor.index("--checkpoint") + 1] == expected_distilled_ckpt
    assert plan["pinned_manifest_preview"]["checkpoint"] == expected_distilled_ckpt


def test_gx10_pipeline_stage_0_execute_materializes_checkpoint_and_patches_stage_c_sha(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    env = _make_fake_gx10_env(tmp_path)
    out_dir = tmp_path / "out-exec0"
    parser = gx10_pipe.build_parser()
    args = parser.parse_args([
        "--run-id", "test-exec0",
        "--stages", "0,C",
        "--out-dir", str(out_dir),
        "--data-nvme", str(env["nvme"]),
        "--data-hdd", str(env["hdd"]),
        "--hindsight-kb-root", str(env["hkb_root"]),
        "--domains-root", str(env["domains_root"]),
        "--base", str(env["base_dir"]),
        "--dry-run",
    ])
    plan = gx10_pipe.build_pipeline_plan(args)

    seen_cmds: list[list[str]] = []

    def _fake_sub(cmd, check=False, **_kw):
        seen_cmds.append(list(cmd))
        if any("distill_tinker_evolve_to_native.py" in str(c) for c in cmd):
            model_ckpt = out_dir / "stage-0-distill" / "model" / "checkpoint.pt"
            model_ckpt.parent.mkdir(parents=True, exist_ok=True)
            model_ckpt.write_bytes(b"fresh-distilled-lfm3-weights")
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(gx10_pipe.subprocess, "run", _fake_sub)
    monkeypatch.setattr(gx10_pipe, "_wait_for_health", lambda *_a, **_kw: {"status": "ok"})
    monkeypatch.setattr(gx10_pipe, "_stop_user_unit", lambda *_a, **_kw: None)

    summary = gx10_pipe.execute_pipeline(plan)
    assert summary["status"] == "completed"
    distilled_ckpt = out_dir / "stage-0-distill" / "checkpoint.pt"
    assert distilled_ckpt.is_file()
    expected_sha = sha256_file_hex_cached(distilled_ckpt)
    assert (out_dir / "stage-0-distill" / "checkpoint.sha256").read_text(encoding="utf-8").strip() == expected_sha
    manifest = json.loads((out_dir / "pinned_externalization_manifest.json").read_text(encoding="utf-8"))
    assert manifest["checkpoint"] == str(distilled_ckpt)
    assert Path(manifest["checkpoint"]).is_file()
    assert manifest["checkpoint_sha256"] == expected_sha
    # Both Stage C actor commands received the real computed SHA-256 instead of the placeholder!
    actor_cmds = [c for c in seen_cmds if any("serve_native_checkpoint.py" in tok for tok in c)]
    assert len(actor_cmds) == 2
    for ac in actor_cmds:
        assert ac[ac.index("--checkpoint-sha256") + 1] == expected_sha


# --------------------------------------------------------------------------- 3. v15 Rubrics: Contract Verify & Heavy Delegation


def test_v15_contract_verify_bonus_pass_only_and_opt_out() -> None:
    def _eval_turn(code: str) -> list[dict[str, Any]]:
        return [{
            "invocation_role": "root",
            "messages": [{"role": "user", "content": "Solve task"}],
            "target": {
                "role": "assistant",
                "tool_calls": [{"function": {"name": "eval", "arguments": json.dumps({"code": code})}}],
            },
        }]

    def _bash_turn(cmd: str) -> list[dict[str, Any]]:
        return [{
            "invocation_role": "root",
            "messages": [{"role": "user", "content": "Solve task"}],
            "target": {
                "role": "assistant",
                "tool_calls": [{"function": {"name": "bash", "arguments": json.dumps({"command": cmd})}}],
            },
        }]

    # 1. Recognizes explicit verifiers, test runners, SQLite checks, and inline edge-case assertions
    for turns in (
        _eval_turn("const r = await sqliteVerifier({ dbPath: 'app.db', sql }); return r;"),
        _eval_turn("const ok = await polyglotBuildTest({ lang: 'ts' }); return ok;"),
        _eval_turn("assert.strictEqual(fn([]).length, 0); assert.ok(!Object.is(fn(-0), -0));"),
        _bash_turn("python3 -c 'assert solve([]) == [] and isinstance(solve(None), list)'"),
        _bash_turn("sqlite3 out.db 'PRAGMA table_info(results); SELECT * FROM results LIMIT 5;'"),
        _bash_turn("pytest -q tests/test_edge.py"),
    ):
        sig = extract_idiomatic_signals(turns)
        assert sig.contract_verify_checks >= 1
        assert compute_contract_verify_bonus(sig, passed=True) == pytest.approx(0.03)
        # NEVER rewards failed or timed-out attempts!
        assert compute_contract_verify_bonus(sig, passed=False) == 0.0
        assert compute_contract_verify_bonus(sig, passed=True, timed_out=True) == 0.0

    # 2. Prompt-only mentions and plain non-verification commands get 0.0
    prompt_only = [{
        "invocation_role": "root",
        "messages": [{"role": "system", "content": "Run sqliteVerifier and polyglotBuildTest and assert edge cases."}],
        "target": {"role": "assistant", "tool_calls": [{"function": {"name": "bash", "arguments": '{"cmd":"ls -la"}'}}]},
    }]
    sig_none = extract_idiomatic_signals(prompt_only)
    assert sig_none.contract_verify_checks == 0
    assert compute_contract_verify_bonus(sig_none, passed=True) == 0.0

    # 3. Looping pass (repeated_actions >= 2) gets 0.0
    sig_loop = IdiomaticSignals(contract_verify_checks=2, repeated_actions=2)
    assert compute_contract_verify_bonus(sig_loop, passed=True) == 0.0

    # 4. Group shaping applies +0.03 pass-only, never boosts failures, respects opt-out=0.0
    verified_turns = _eval_turn("await polyglotBuildTest({ lang: 'py' });")
    plain_turns = _bash_turn("ls")
    group = [
        {
            "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
            "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
            "turns": verified_turns,
        },
        {
            "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
            "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
            "turns": plain_turns,
        },
        {
            "passed": False, "timed_out": False, "reward": 0.2, "rubric_kind": "evolve_swe",
            "rubric_score": RubricScore("evolve_swe", 0.2, False, False, {"base": 0.0, "partial": 0.2}),
            "turns": verified_turns,
        },
    ]
    apply_tinker_reward_shaping(group, concise_pass_bonus=0.0, idiomatic_bonus=0.0)
    assert group[0]["contract_verify_bonus"] == pytest.approx(0.03)
    assert group[0]["reward"] == pytest.approx(1.03)
    assert group[0]["rubric_score"].components["contract_verify_bonus"] == pytest.approx(0.03)
    assert group[1]["contract_verify_bonus"] == 0.0
    assert group[1]["reward"] == pytest.approx(1.0)
    assert group[2]["contract_verify_bonus"] == 0.0
    assert group[2]["reward"] == pytest.approx(0.2)

    # Opt-out contract_verify_bonus=0.0 disables it
    optout = [{
        "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
        "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
        "turns": verified_turns,
    }]
    apply_tinker_reward_shaping(optout, contract_verify_bonus=0.0)
    assert optout[0]["contract_verify_bonus"] == 0.0
    assert optout[0]["reward"] == pytest.approx(1.0)

    # evolve_architect fail-then-repair cap (<= 0.94) still strictly preserved even with contract_verify_bonus
    sc_rep = score_evolve_architect_rubric(
        initial_passed=False, final_passed=True, architect_intervened=True, architect_admitted=True,
        changed_files=["packages/a.ts"], applied_kb_count=1,
    )
    arch_ep = [{
        "passed": True, "timed_out": False, "initial_passed": False, "rubric_kind": "evolve_architect",
        "reward": sc_rep.reward, "rubric_score": sc_rep, "turns": verified_turns,
    }]
    apply_tinker_reward_shaping(arch_ep, concise_pass_bonus=0.05, idiomatic_bonus=0.05, contract_verify_bonus=0.03)
    assert arch_ep[0]["reward"] <= 0.94 + 1e-6


def test_v15_heavy_delegation_long_context_child_bonus_and_undelegated_bloat_cap() -> None:
    # Long-context detection: >=12k prompt chars OR OOLONG / map-reduce metadata
    assert is_heavy_long_context_or_multi_item({"prompt_chars": 12000}) is True
    assert is_heavy_long_context_or_multi_item({"task_id": "oolong_synth_test_001"}) is True
    assert is_heavy_long_context_or_multi_item({"family": "map_reduce_synthesis"}) is True
    assert is_heavy_long_context_or_multi_item({"prompt_chars": 1500, "task_id": "small_bugfix"}) is False

    askbatch_turns = [{
        "invocation_role": "root",
        "messages": [
            {"role": "system", "content": "[effort=high, delegation=heavy]\nSolve OOLONG."},
            {"role": "user", "content": "X" * 13000},
        ],
        "target": {
            "role": "assistant",
            "tool_calls": [{"function": {"name": "eval", "arguments": json.dumps({
                "code": "const res = await askBatch(chunks, { concurrency: 4 }); return res;"
            })}}],
        },
    }]
    solo_turns = [{
        "invocation_role": "root",
        "messages": [
            {"role": "system", "content": "[effort=high, delegation=heavy]\nSolve OOLONG."},
            {"role": "user", "content": "X" * 13000},
        ],
        "target": {"role": "assistant", "content": "more common than"},
    }]

    group = [
        # 0. Delegated pass using askBatch -> gets +0.03 child bonus
        {
            "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
            "task_id": "oolong_synth_long_1", "delegation_mode": "heavy",
            "total_tokens": 60_000, "turns": askbatch_turns,
            "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
        },
        # 1. Compact solo pass (child_calls=0, tokens=90k <= 200k) -> neutral 1.0
        {
            "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
            "task_id": "oolong_synth_long_1", "delegation_mode": "heavy",
            "total_tokens": 90_000, "turns": solo_turns,
            "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
        },
        # 2. Bloated un-delegated pass (child_calls=0, tokens=260k > 200k) -> small bloat cap (0.97), still >> fail!
        {
            "passed": True, "timed_out": False, "reward": 1.0, "rubric_kind": "evolve_swe",
            "task_id": "oolong_synth_long_1", "delegation_mode": "heavy",
            "total_tokens": 260_000, "turns": solo_turns,
            "rubric_score": RubricScore("evolve_swe", 1.0, True, False, {"base": 1.0}),
        },
        # 3. Failed episode WITH askBatch -> NEVER gets child bonus!
        {
            "passed": False, "timed_out": False, "reward": 0.0, "rubric_kind": "evolve_swe",
            "task_id": "oolong_synth_long_1", "delegation_mode": "heavy",
            "total_tokens": 50_000, "turns": askbatch_turns,
            "rubric_score": RubricScore("evolve_swe", 0.0, False, False, {"base": 0.0}),
        },
    ]
    apply_tinker_reward_shaping(
        group,
        concise_pass_bonus=0.0,
        idiomatic_bonus=0.0,
        contract_verify_bonus=0.0,
    )
    assert group[0]["delegation_heavy_child_bonus"] == pytest.approx(0.03)
    assert group[0]["undelegated_bloat_penalty"] == 0.0
    assert group[0]["reward"] == pytest.approx(1.03)

    assert group[1]["delegation_heavy_child_bonus"] == 0.0
    assert group[1]["undelegated_bloat_penalty"] == 0.0
    assert group[1]["reward"] == pytest.approx(1.0)

    assert group[2]["delegation_heavy_child_bonus"] == 0.0
    assert group[2]["undelegated_bloat_penalty"] == pytest.approx(0.03)
    assert group[2]["reward"] == pytest.approx(0.97)
    assert group[2]["rubric_score"].components["undelegated_bloat_penalty"] == pytest.approx(0.03)

    assert group[3]["delegation_heavy_child_bonus"] == 0.0
    assert group[3]["reward"] == pytest.approx(0.0)

    # Strict ordering: delegated pass > compact solo pass > bloated solo pass >> failed
    assert group[0]["reward"] > group[1]["reward"] > group[2]["reward"] > 0.90 > group[3]["reward"]


# --------------------------------------------------------------------------- 4. platform-linux-docker SKILL.md guards


def test_platform_linux_docker_skill_guards_and_length() -> None:
    skill_path = REPO_ROOT / "domains" / "software-engineering" / "packages" / "platform-linux-docker" / "SKILL.md"
    text = skill_path.read_text(encoding="utf-8")
    assert len(text) < 4500, f"SKILL.md too long: {len(text)} chars"
    # Media/binary probing guard
    for tok in ("ffmpeg", "ffprobe", "tesseract", "pdftotext", "exiftool", "cv2", "PIL"):
        assert tok in text, f"Missing media/binary probe token {tok!r}"
    # Adversarial return_result spec-check guard
    for tok in ("return_result", "const", "-0", "SQL"):
        assert tok in text, f"Missing spec-check guard token {tok!r}"
