"""Targeted CPU unit tests for Workstream 2: Online RL, Dec-27 GX10 Pipeline, FWEM MTR & SGLang Parity."""
from __future__ import annotations

import gzip
import hashlib
import http.server
import importlib.util
import json
import random
import sqlite3
import sys
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import torch

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import distill_tinker_evolve_to_native as distill_mod  # noqa: E402
import eval_public_10x_benchmark as eval10x  # noqa: E402
import evolve_seesaw_driver as seesaw  # noqa: E402
import run_gx10_externalization_pipeline as gx10  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
import train_fwem_memory_token_reader as mtr_train  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    IdiomaticSignals,
    MAX_EXOSKELETON_LEVERAGE_CAP,
    apply_tinker_reward_shaping,
    compute_exoskeleton_leverage_bonus,
)
from natlang_neuralese.serve.fwem_memory import UncertaintyGatedMemoryTokenReader  # noqa: E402


# --------------------------------------------------------------------------- Fix 1: Stage C neuraleseServer & fast-pulse


def test_eval_public_10x_probes_neuralese_info_and_writes_ephemeral_config(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _InfoHandler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/v1/neuralese/info":
                body = json.dumps({"dialects": ["lfm3"], "capabilities": ["native.capture"]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *args: Any) -> None:
            return

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _InfoHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base_url = f"http://127.0.0.1:{port}"
        assert eval10x.probe_neuralese_server(base_url) is True
        assert eval10x.probe_neuralese_server(f"{base_url}/v1") is True

        suite_dir = tmp_path / "suites"
        (suite_dir / "terminal_bench_2_1").mkdir(parents=True)
        (suite_dir / "terminal_bench_2_1" / "tasks.json").write_text(
            json.dumps([{"id": "t1", "domain": "software-engineering", "prompt": "hi"}]),
            encoding="utf-8",
        )
        domains_dir = tmp_path / "domains"
        (domains_dir / "software-engineering" / "packages").mkdir(parents=True)
        (domains_dir / "software-engineering" / "natlang.json").write_text("{}", encoding="utf-8")

        captured_envs: list[dict[str, str]] = []

        def _fake_run(cmd, env=None, **kwargs):
            captured_envs.append(dict(env or {}))
            return SimpleNamespace(returncode=0, stdout=json.dumps({"results": []}), stderr="")

        monkeypatch.setattr(eval10x.subprocess, "run", _fake_run)

        # 1. Active externalization arm auto-detects /v1/neuralese/info -> NATLANG_NEURALESE_SERVER=1 + config.json
        ext_out = tmp_path / "ext_arm"
        rc = eval10x.main([
            "run-arm",
            "--arm", "with_externalization",
            "--suite-dir", str(suite_dir),
            "--suites", "terminal_bench_2_1",
            "--server", base_url,
            "--model", "lfm3-ext",
            "--out-dir", str(ext_out),
            "--domains-dir", str(domains_dir),
        ])
        assert rc == 0
        assert captured_envs[-1]["NATLANG_NEURALESE_SERVER"] == "1"
        cfg_json = Path(captured_envs[-1]["NATLANG_CONFIG_HOME"]) / "config.json"
        cfg_data = json.loads(cfg_json.read_text(encoding="utf-8"))
        assert cfg_data["profiles"]["eval-arm"]["neuraleseServer"] is True
        assert json.loads((ext_out / "arm_summary.json").read_text(encoding="utf-8"))["neuralese_server"] is True

        # 2. --empty-domain / --strip-adaptation disables neuraleseServer cleanly
        plain_out = tmp_path / "plain_arm"
        rc2 = eval10x.main([
            "run-arm",
            "--arm", "plain_small",
            "--suite-dir", str(suite_dir),
            "--suites", "terminal_bench_2_1",
            "--server", base_url,
            "--model", "lfm3-plain",
            "--out-dir", str(plain_out),
            "--domains-dir", str(domains_dir),
            "--empty-domain",
            "--strip-adaptation",
        ])
        assert rc2 == 0
        assert captured_envs[-1]["NATLANG_NEURALESE_SERVER"] == "0"
        plain_cfg = json.loads((Path(captured_envs[-1]["NATLANG_CONFIG_HOME"]) / "config.json").read_text(encoding="utf-8"))
        assert "neuraleseServer" not in plain_cfg["profiles"]["eval-arm"]
        assert json.loads((plain_out / "arm_summary.json").read_text(encoding="utf-8"))["neuralese_server"] is False
    finally:
        server.shutdown()
        server.server_close()


def test_stage_c_post_smoke_activation_check(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    arm_dir = tmp_path / "with_externalization"
    (arm_dir / "terminal_bench_2_1" / "exports").mkdir(parents=True)
    (arm_dir / "arm_summary.json").write_text(json.dumps({"neuralese_server": True}), encoding="utf-8")
    (arm_dir / "terminal_bench_2_1" / "exports" / "executor_trajectories.jsonl").write_text(
        json.dumps({"taskId": "t1", "compiledHit": False, "activeWeightAdapters": []}) + "\n",
        encoding="utf-8",
    )
    chk_zero = gx10.verify_stage_c_activation(arm_dir, ext_health={"position_memory": {"active": True, "memory_token_reads": 0}})
    assert chk_zero["adapters_loaded_count"] == 0
    assert any("0 adapters loaded" in w for w in chk_zero["warnings"])
    assert "stage_c_activation_warning" in capsys.readouterr().err

    # Now with active adapter & compiled hit -> zero warnings
    (arm_dir / "terminal_bench_2_1" / "exports" / "executor_trajectories.jsonl").write_text(
        json.dumps({"taskId": "t1", "compiledHit": True, "activeWeightAdapters": ["pkg:lang-python"]}) + "\n",
        encoding="utf-8",
    )
    chk_ok = gx10.verify_stage_c_activation(arm_dir, ext_health={"position_memory": {"active": True, "memory_token_reads": 5}})
    assert chk_ok["adapters_loaded_count"] == 1
    assert chk_ok["compiled_hits"] == 1
    assert chk_ok["memory_token_reads"] == 5
    assert chk_ok["warnings"] == []


# --------------------------------------------------------------------------- Fix 2: Slice 50 & dict-target ingestion


def test_slice50_int_turns_and_dict_target_ingestion_seesaw_and_distill(tmp_path: Path) -> None:
    # Case A: Slice 50 unconverted record (`turns` is an int, `trajectory` has `context` + dict `assistant` with `calls`)
    rec_s50 = {
        "taskId": "slice50-task-1",
        "sourceGroup": "slice50-grp-1",
        "domain": "data-analytics",
        "split": "train",
        "passed": True,
        "turns": 12,
        "mountedPackages": ["sql-sqlite-analytics"],
        "trajectory": [
            {
                "phase": "executor",
                "context": [
                    {"role": "system", "content": "You are a data analyst."},
                    {"role": "user", "content": "Compute percentage married among Cystitis patients."},
                ],
                "assistant": {
                    "content": "",
                    "reasoning": "Verified SQL query.",
                    "calls": [
                        {"tool": "return_result", "arguments": {"status": "success", "value": {"summary": "73.68%"}}},
                    ],
                },
                "tools_offered": [{"type": "function", "function": {"name": "return_result"}}],
            }
        ],
    }
    msgs_s50 = seesaw._extract_messages_from_executor(rec_s50, max_text_chars=4000)
    assert len(msgs_s50) == 3
    assert msgs_s50[-1]["role"] == "assistant"
    assert "return_result" in msgs_s50[-1]["content"]

    steer_s50 = seesaw._extract_steering_turn(rec_s50, max_text_chars=4000)
    assert steer_s50 is not None
    s_msgs, s_tools, s_tgt = steer_s50
    assert len(s_msgs) == 2 and len(s_tools) == 1
    assert s_tgt["role"] == "assistant" and s_tgt.get("calls")

    # Case B: Slice 44-49 converted record (`target` is a dict with `content: None` + `tool_calls`)
    rec_s49 = {
        "task_id": "slice49-task-1",
        "source_group": "slice49-grp-1",
        "split": "train",
        "passed": True,
        "turns": [
            {
                "messages": [
                    {"role": "user", "content": "Fix parser bug"},
                ],
                "target": {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {"id": "call_0", "type": "function", "function": {"name": "return_result", "arguments": "{\"ok\":true}"}},
                    ],
                },
            }
        ],
    }
    msgs_s49 = seesaw._extract_messages_from_executor(rec_s49, max_text_chars=4000)
    assert len(msgs_s49) == 2
    assert msgs_s49[-1]["role"] == "assistant"
    assert "return_result" in msgs_s49[-1]["content"]

    # Case C: Fallback to `output` / `traceSummary` when no turns exist
    rec_noturns = {"prompt": "Run diagnostics", "output": "All 12 tests passed.", "passed": True}
    msgs_fb = seesaw._extract_messages_from_executor(rec_noturns, max_text_chars=4000)
    assert msgs_fb[-1]["content"] == "All 12 tests passed."

    # Case D: distill_tinker_evolve_to_native ingests raw exports/executor_trajectories.jsonl when converted/ is empty
    slice50_dir = tmp_path / "run-slice-0050"
    (slice50_dir / "converted").mkdir(parents=True)  # Empty converted/ dir, just like Slice 50!
    (slice50_dir / "exports").mkdir(parents=True)
    (slice50_dir / "exports" / "executor_trajectories.jsonl").write_text(
        json.dumps(rec_s50) + "\n", encoding="utf-8"
    )
    decontam = distill_mod.DecontaminationIndex(
        exact_ids=frozenset(),
        polyglot_slugs=frozenset(),
        bird_dev_dbs=frozenset(),
        oolong_windows=frozenset(),
        oolong_window_nums=frozenset(),
    )
    eps, stats = distill_mod.harvest_tinker_evolve_episodes(
        run_dirs=[slice50_dir],
        decontam=decontam,
        min_reward=0.0,
    )
    assert stats["files_scanned"] == 1
    assert len(eps) == 1
    assert eps[0]["task_id"] == "slice50-task-1"
    assert eps[0]["turns"][0]["target"]["tool_calls"][0]["function"]["name"] == "return_result"


# --------------------------------------------------------------------------- Fix 3: GX10 HKB alignment, stale decision_head, Tinker runs, domain filter


def test_gx10_pipeline_hkb_alignment_stale_decision_head_tinker_runs_and_game_arenas_filter(
    tmp_path: Path,
) -> None:
    nvme = tmp_path / "nvme"
    hdd = tmp_path / "hdd"
    hkb_root = tmp_path / "hindsight-kb"
    domains_root = tmp_path / "domains"

    # 4 production domains + 1 empty non-production game-arenas domain
    for d in ("software-engineering", "data-analytics", "knowledge-operations", "legal-evidence"):
        (domains_root / d / "packages" / f"{d}-pkg").mkdir(parents=True)
        (domains_root / d / ".natlang" / "hkb").mkdir(parents=True)
    (domains_root / "game-arenas" / "packages" / "coalition").mkdir(parents=True)
    (domains_root / "game-arenas" / ".natlang").mkdir(parents=True)
    (domains_root / "game-arenas" / ".natlang" / "exclusions.json").write_text("[]\n", encoding="utf-8")

    # Create two writer_H.pt dirs with distinct hashes; write SQLite HKB provenance matching warmstart_match!
    ws_match = nvme / "compiler-t2-20261126" / "warmstart-match"
    ws_match.mkdir(parents=True)
    (ws_match / "writer_H.pt").write_bytes(b"aligned-writer-weights-v1")
    match_sha12 = hashlib.sha256(b"aligned-writer-weights-v1").hexdigest()[:12]

    wave = nvme / "evolve-terminal-lego-20261215" / "ambitious-wave1-20261220"
    pm_other = wave / "posmem-v7-other"
    pm_other.mkdir(parents=True)
    (pm_other / "position-memory.pt").write_bytes(b"pm")
    (pm_other / "writer_H.pt").write_bytes(b"other-writer-weights")

    db_path = domains_root / "software-engineering" / ".natlang" / "hkb" / "hkb_overlay.sqlite"
    con = sqlite3.connect(str(db_path))
    try:
        con.execute("CREATE TABLE experience_writer_provenance (writer_identity TEXT)")
        con.execute("INSERT INTO experience_writer_provenance VALUES (?)", (f"pplx-warmstart-writer:{match_sha12}",))
        con.commit()
    finally:
        con.close()

    ckpt_dir = wave / "lfm3-1p7b-verified-refresh-v5"
    ckpt_dir.mkdir(parents=True)
    (ckpt_dir / "checkpoint.pt").write_bytes(b"base-ckpt")
    (ckpt_dir / "checkpoint.sha256").write_text("a" * 64 + "\n", encoding="utf-8")
    dh_dir = ckpt_dir / "decision-head"
    dh_dir.mkdir()
    (dh_dir / "decision_head.json").write_text(json.dumps({"checkpoint_sha256": "a" * 64}) + "\n", encoding="utf-8")

    # Stream Slice 50 + Tinker RL v18
    (nvme / "evolve-single-epoch-stream" / "run-0050").mkdir(parents=True)
    v18 = nvme / "lfm3-rl-dgx-20261029" / "ops" / "tinker-online-evolve-rl-v18-v13anchor"
    v18.mkdir(parents=True)
    (v18 / "recorded-rollouts.jsonl").write_text("{}\n", encoding="utf-8")
    (v18 / "evolve-opsd-twins.jsonl").write_text("{}\n", encoding="utf-8")
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4").mkdir(parents=True)
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4" / "manifest.json").write_text("{}\n", encoding="utf-8")
    base_dir = tmp_path / "lfm3-base"
    base_dir.mkdir()
    hkb_root.mkdir()
    hdd.mkdir()

    args = gx10.build_parser().parse_args([
        "--run-id", "ws2-test",
        "--stages", "0,A,B,C",
        "--data-nvme", str(nvme),
        "--data-hdd", str(hdd),
        "--hindsight-kb-root", str(hkb_root),
        "--domains-root", str(domains_root),
        "--base", str(base_dir),
        "--dry-run",
    ])
    plan = gx10.build_pipeline_plan(args)
    inv = plan["resolved_inventory"]

    # 1. game-arenas excluded; 4 production domains kept; Stage A uses explicit --domain flags (not --all-domains)
    assert len(inv["domains"]) == 4
    assert all("game-arenas" not in d for d in inv["domains"])
    assert any("game-arenas" in d for d in inv["excluded_domains"])

    # 2. HKB warmstart aligned to existing pplx-warmstart-writer DB in BOTH Stage A and Stage B
    assert inv["hkb_warmstart_dir"] == str(ws_match.resolve())
    assert inv["hkb_writer_identity"] == f"pplx-warmstart-writer:{match_sha12}"
    stage_a_cmd = next(s["cmd"] for s in plan["stages"] if s["stage"].startswith("A_"))
    stage_b_cmd = next(s["cmd"] for s in plan["stages"] if s["stage"].startswith("B_"))
    assert "--hkb-warmstart-dir" in stage_a_cmd and str(ws_match.resolve()) in stage_a_cmd
    assert "--hkb-warmstart-dir" in stage_b_cmd and str(ws_match.resolve()) in stage_b_cmd
    assert "--all-domains" not in stage_a_cmd  # Explicit --domain flags exclude game-arenas in sleep_compiler.py!

    # 3. Tinker RL v18 included in Stage A & B runs_globs
    assert any("tinker-online-evolve-rl-v1[3-9]*" in g for g in inv["runs_globs"])
    assert inv["matched_run_count"] == 2  # run-0050 + v18!

    # 4. Stale decision_head from base checkpoint is skipped when Stage 0 produces a fresh checkpoint
    assert inv["decision_head"] is None
    assert inv["decision_head_skipped_reason"] and "stage_0" in inv["decision_head_skipped_reason"]
    stage_c = next(s for s in plan["stages"] if s["stage"].startswith("C_"))
    assert "--decision-head" not in stage_c["with_externalization"]["actor_cmd"]
    assert "--decision-head" not in stage_c["with_externalization"]["smoke_cmd"]

    # 5. Stage C smoke defaults to --fast-pulse across all 6 suites + --neuralese-server
    ext_smoke = stage_c["with_externalization"]["smoke_cmd"]
    assert "--fast-pulse" in ext_smoke
    assert "--neuralese-server" in ext_smoke
    assert "NATLANG_NEURALESE_SERVER=1" in ext_smoke
    suites_arg = ext_smoke[ext_smoke.index("--suites") + 1]
    assert "bigcodebench_hard" in suites_arg and "aider_polyglot" in suites_arg


# --------------------------------------------------------------------------- Fix 4: FWEM MTR held eval, oracle_logits, exact zero mem_empty


def test_fwem_mtr_oracle_logits_exact_zero_mem_empty_and_held_eval() -> None:
    torch.manual_seed(7)
    hidden_dim, key_dim, value_dim, vocab_size = 16, 8, 12, 10
    reader = UncertaintyGatedMemoryTokenReader(hidden_dim, key_dim, value_dim, target_embed_rms=0.5)
    lm_head = torch.nn.Linear(hidden_dim, vocab_size, bias=False)
    for p in lm_head.parameters():
        p.requires_grad_(False)

    hidden = torch.randn(6, hidden_dim) * 0.2
    target_ids = torch.tensor([0, 2, 4, 6, 8, 1], dtype=torch.long)
    kb_payload = torch.randn(6, value_dim)
    # Construct real teacher oracle logits peaking on target_ids
    oracle_logits = torch.zeros(6, vocab_size)
    oracle_logits[torch.arange(6), target_ids] = 4.0

    def lookup_fn(q, hidden=None):
        return kb_payload[: q.shape[0]].to(q.dtype), torch.ones(q.shape[0], dtype=torch.bool)

    stats = mtr_train.train_memory_token_reader_loop(
        reader=reader,
        batches=[{"hidden": hidden, "target_ids": target_ids, "oracle_logits": oracle_logits}],
        lookup_fn=lookup_fn,
        predict_logits_from_hidden=lm_head,
        advance_with_memory_token=lambda h, m: h + m,
        steps=10,
        warmup_fixed_reads=3,
        lr=1e-2,
        target_rms=0.5,
    )
    assert stats["oracle_teacher_batches"] == 1
    assert stats["final_kl_oracle"] > 0.0
    assert stats["final_kl_empty"] == pytest.approx(0.0, abs=1e-6)

    held_eval = mtr_train.evaluate_memory_token_reader(
        reader=reader,
        batches=[{"hidden": hidden, "target_ids": target_ids}],
        lookup_fn=lookup_fn,
        predict_logits_from_hidden=lm_head,
        advance_with_memory_token=lambda h, m: h + m,
        target_rms=0.5,
    )
    assert held_eval["evaluated"] is True
    assert held_eval["tokens"] == 6
    assert held_eval["empty_kb_drift_nats"] == pytest.approx(0.0, abs=1e-6)
    assert held_eval["always_read_gain_nats"] > 0.0


# --------------------------------------------------------------------------- Fix 5: Online RL fixes


def test_weakness_replay_micro_family_aggregation_diversified_top_band_and_min_saturated_12() -> None:
    tracker = trl.WeaknessReplayTracker()
    # 1. A single failed 4-sample group does NOT throttle Python coding replay (min_saturated_attempts=12)
    tracker.record_episodes([
        {"task_id": f"py-{i}", "task_family": "bigcodebench_nonhard", "passed": False, "timed_out": False}
        for i in range(4)
    ])
    assert tracker._frontier_band_score(1.0, 4) == pytest.approx(0.20)
    assert tracker._frontier_band_score(1.0, 12) == pytest.approx(0.05)
    assert tracker.family_saturation_weight("bigcodebench_nonhard") == pytest.approx(1.0)

    # 2. Micro-families (<8 pool tasks) aggregate up to parent prefix (bigcodebench_nonhard, bird_sqlite, real_repo)
    tracker2 = trl.WeaknessReplayTracker()
    tracker2.record_episodes([
        {"task_id": "b1", "task_family": "bigcodebench_nonhard:task_1", "passed": True, "timed_out": False},
        {"task_id": "b2", "task_family": "bigcodebench_nonhard:task_2", "passed": False, "timed_out": False},
        {"task_id": "s1", "task_family": "bird_sqlite:schools", "passed": True, "timed_out": False},
        {"task_id": "s2", "task_family": "bird_sqlite:thrombosis", "passed": False, "timed_out": False},
        {"task_id": "r1", "task_family": "real_repo:flask_1", "passed": True, "timed_out": False},
        {"task_id": "r2", "task_family": "real_repo:django_2", "passed": False, "timed_out": False},
        {"task_id": "g1", "task_family": "giant_family", "passed": True, "timed_out": False},
        {"task_id": "g2", "task_family": "giant_family", "passed": False, "timed_out": False},
    ])
    # Pool has 20 tasks in giant_family plus unseen sibling micro-families under bigcodebench_nonhard/bird_sqlite/real_repo
    pool = (
        [{"id": f"g_{i}", "family": "giant_family"} for i in range(20)]
        + [{"id": "b_unseen", "family": "bigcodebench_nonhard:task_99"}]
        + [{"id": "s_unseen", "family": "bird_sqlite:card_games"}]
        + [{"id": "r_unseen", "family": "real_repo:pytest_7"}]
    )
    rng = random.Random(42)
    picked_fams = set()
    for _ in range(40):
        res = tracker2.select_weakness_candidate(pool, kind="evolve_swe", rng=rng)
        assert res is not None
        picked_fams.add(trl._canonical_parent_family(res[1]["family"]))
    # Diversified top_band ensures micro-family parent prefixes are actually drawn alongside giant_family!
    assert "giant_family" in picked_fams
    assert {"bigcodebench_nonhard", "bird_sqlite", "real_repo"} <= picked_fams

    # 3. Continuous-reward game-arena rollouts with positive Elo / game_reward >= 0.35 count as passing
    #    for weakness-replay accounting (while type/delegation failures still register as failures).
    tracker3 = trl.WeaknessReplayTracker()
    tracker3.record_episodes([
        {
            "task_id": "ga_ok_1",
            "task_family": "game_arena_econ",
            "passed": False,
            "timed_out": False,
            "rubric": {
                "family": "evolve_game_arena",
                "reward": 0.48,
                "components": {"game_reward": 0.40, "elo_delta": 24.0, "has_type_or_json_error": 0.0, "zero_delegation_gate": 0.0},
            },
        },
        {
            "task_id": "ga_err_1",
            "task_family": "game_arena_econ",
            "passed": False,
            "timed_out": False,
            "rubric": {
                "family": "evolve_game_arena",
                "reward": 0.0,
                "components": {"game_reward": 0.0, "elo_delta": 0.0, "has_type_or_json_error": 1.0, "zero_delegation_gate": 1.0},
            },
        },
    ])
    assert tracker3.family_outcomes["game_arena_econ"] == [True, False]


def test_exoskeleton_leverage_includes_rlm_primitives_and_opsd_defaults() -> None:
    sig_rlm = IdiomaticSignals(rlm_primitive_calls=2)
    bonus = compute_exoskeleton_leverage_bonus(sig_rlm, passed=True)
    assert bonus == pytest.approx(0.04 * 0.40)
    assert bonus <= MAX_EXOSKELETON_LEVERAGE_CAP

    eps = [
        {
            "task_id": "t1",
            "group_id": "g1",
            "passed": True,
            "timed_out": False,
            "reward": 1.0,
            "idiomatic_signals": IdiomaticSignals(mounted_proc_calls=1, rlm_primitive_calls=1, neuralese_exchanges=1).to_dict(),
            "turns": [],
        },
        {
            "task_id": "t1",
            "group_id": "g1",
            "passed": False,
            "timed_out": False,
            "reward": 0.0,
            "idiomatic_signals": IdiomaticSignals(rlm_primitive_calls=1).to_dict(),
            "turns": [],
        },
    ]
    apply_tinker_reward_shaping(eps)
    assert eps[0]["exoskeleton_leverage_bonus"] == pytest.approx(0.04)
    assert eps[1]["exoskeleton_leverage_bonus"] == 0.0

    # OPSD defaults cap episode length at 16 concise turns (anti-context-rot) & 8 datums/step
    assert trl.DEFAULT_OPSD_MAX_EPISODE_TURNS == 16
    assert trl.DEFAULT_OPSD_MAX_DATUMS_PER_STEP == 8
    args = trl.parse_args(["--work", "/tmp/w"])
    assert args.opsd_max_datums_per_step == 8

    # Diagnostic hint synthesis on 0-pass groups when hindsight_bank has no sibling pass yet
    failed_eps = [
        {
            "passed": False,
            "outcome": "task_failure",
            "verifier_summary": "AssertionError: expected 42 got 41",
            "turns": [
                {
                    "messages": [
                        {"role": "tool", "content": "FAILED tests/test_math.py::test_add - AssertionError: 41 != 42"},
                    ]
                }
            ],
        }
    ]
    hints = trl._synthesize_group_diagnostic_hints(failed_eps)
    assert hints
    assert all(h["answers_withheld"] is True for h in hints)
    assert any("AssertionError" in h["hint_text"] for h in hints)


# --------------------------------------------------------------------------- Fix 6: SGLang hit-gated FWEM MTR accounting


def test_sglang_natlang_position_memory_gates_read_budget_on_hit_mask() -> None:
    sglang_pm_path = Path(__file__).resolve().parents[3] / "sglang-natlang" / "python/sglang/srt/models/natlang_position_memory.py"
    if not sglang_pm_path.is_file():
        pytest.skip(f"sibling sglang-natlang checkout not found at {sglang_pm_path}")
    spec = importlib.util.spec_from_file_location("sglang_natlang_pm_ws2", sglang_pm_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    rt = object.__new__(mod.NatlangPositionMemory)
    rt._lock = threading.Lock()
    rt._total_memory_token_reads = 0
    rt.embedding_rms = 0.5
    rt.value_dim = 4

    class _FakeMTR:
        target_embed_rms = torch.tensor(0.5)

        def __init__(self, hit: bool) -> None:
            self._hit = hit

        def __call__(self, hidden, lookup_fn, **kwargs):
            return {
                "triggered": torch.tensor([True]),
                "hit_mask": torch.tensor([self._hit]),
                "gate_score": torch.tensor([1.2]),
                "memory_token": torch.ones_like(hidden) if self._hit else torch.zeros_like(hidden),
            }

    # 1. Triggered gate + KB miss -> MUST return (False, None, score) and NOT increment _total_memory_token_reads!
    rt.memory_token_reader = _FakeMTR(hit=False)
    did_read, tok, score = rt.maybe_read_memory_token(torch.randn(1, 8))
    assert did_read is False
    assert tok is None
    assert score == pytest.approx(1.2, abs=1e-5)
    assert rt._total_memory_token_reads == 0

    # 2. Triggered gate + real KB hit -> returns (True, mem_token, score) and increments _total_memory_token_reads!
    rt.memory_token_reader = _FakeMTR(hit=True)
    did_read2, tok2, score2 = rt.maybe_read_memory_token(torch.randn(1, 8))
    assert did_read2 is True
    assert tok2 is not None
    assert rt._total_memory_token_reads == 1
