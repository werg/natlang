"""Comprehensive unit tests for Workstream B fixes across RL, GX10 pipeline, FWEM MTR, and Multi-Scope PM."""
from __future__ import annotations

import gzip
import json
import sqlite3
import sys
import types
from pathlib import Path

import numpy as np
import pytest
import torch
import torch.nn.functional as F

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
import evolve_seesaw_driver as seesaw_mod  # noqa: E402
import run_gx10_externalization_pipeline as gx10_pipe  # noqa: E402
import sleep_compiler  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
import train_fwem_memory_token_reader as mtr_train  # noqa: E402
import train_kb_only_rl  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    IdiomaticSignals,
    apply_tinker_reward_shaping,
)
from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
)
from natlang_neuralese.serve.sglang_actor import (  # noqa: E402
    POSITION_MEMORY_KEY,
    POSITION_MEMORY_SCOPE_KEY,
    SglangEngine,
)


# --------------------------------------------------------------------------- 1. Online RL P0s & Curriculum


def test_hindsight_hint_bank_parent_prefix_fallback_and_scheduler_persistence() -> None:
    bank = trl.HindsightHintBank()
    bank.by_family["bird_sqlite:*"] = {
        "t-wild": {
            "task_id": "t-wild",
            "family": "bird_sqlite:*",
            "source_groups": ["sg-wild"],
            "answers_withheld": True,
            "hint": "Check SQLite date formats before JOIN.",
            "size": 40,
            "step": 5,
        }
    }
    bank.by_family["bird_sqlite:soccer"] = {
        "t-soccer": {
            "task_id": "t-soccer",
            "family": "bird_sqlite:soccer",
            "source_groups": ["sg-soccer"],
            "answers_withheld": True,
            "hint": "Inspect PRAGMA table_info first.",
            "size": 32,
            "step": 7,
        }
    }

    # Sub-family task matches parent-family prefix hints when exact sub-family absent!
    hints = bank.hints_for_task(
        {"id": "t-hockey-1", "family": "bird_sqlite:hockey", "source_groups": ["sg-hockey"]},
        max_hints=2,
    )
    assert len(hints) == 2
    assert {h["task_id"] for h in hints} == {"t-wild", "t-soccer"}

    # Persist & restore inside RubricBatchScheduler state_dict
    buckets = {"evolve_swe": [{"id": "t1", "family": "bird_sqlite:hockey"}]}
    sched = trl.RubricBatchScheduler(buckets, {"evolve_swe": 1.0}, seed=7)
    st = sched.state_dict(step=12, hindsight_bank=bank)
    assert "hindsight_bank" in st

    bank2 = trl.HindsightHintBank()
    sched2 = trl.RubricBatchScheduler(buckets, {"evolve_swe": 1.0}, seed=7)
    sched2.load_state_dict(st, hindsight_bank=bank2)
    assert bank2.total_hints() == 2
    restored_hints = bank2.hints_for_task({"id": "t-hockey-2", "family": "bird_sqlite:hockey"}, max_hints=2)
    assert len(restored_hints) == 2


def test_contract_verify_bonus_gated_on_all_pass_groups() -> None:
    sig = IdiomaticSignals(
        nl_subcalls=1,
        mounted_proc_calls=1,
    )
    all_pass_eps = [
        {"passed": True, "timed_out": False, "reward": 1.0, "idiomatic_signals": sig, "contract_verified": True},
        {"passed": True, "timed_out": False, "reward": 1.0, "idiomatic_signals": sig, "contract_verified": True},
    ]
    apply_tinker_reward_shaping(
        all_pass_eps,
        concise_pass_bonus=0.0,
        idiomatic_bonus=0.05,
        contract_verify_bonus=0.04,
        exoskeleton_leverage_bonus=0.03,
        concise_all_pass=False,
    )
    for ep in all_pass_eps:
        assert ep["idiomatic_bonus"] == 0.0
        assert ep["contract_verify_bonus"] == 0.0
        assert ep["exoskeleton_leverage_bonus"] == 0.0
        assert ep["reward"] == pytest.approx(1.0)

    # On mixed groups, contract_verify_bonus applies cleanly to passing episodes
    mixed_eps = [
        {"passed": True, "timed_out": False, "reward": 1.0, "idiomatic_signals": sig, "contract_verified": True},
        {"passed": False, "timed_out": False, "reward": 0.0, "idiomatic_signals": sig, "contract_verified": False},
    ]
    apply_tinker_reward_shaping(
        mixed_eps,
        concise_pass_bonus=0.0,
        idiomatic_bonus=0.05,
        contract_verify_bonus=0.04,
        exoskeleton_leverage_bonus=0.03,
        concise_all_pass=False,
    )
    assert mixed_eps[0]["contract_verify_bonus"] > 0.0
    assert mixed_eps[1]["contract_verify_bonus"] == 0.0


def test_curriculum_saturation_throttle_and_max_epochs_retire_default() -> None:
    tracker = trl.WeaknessReplayTracker()
    # 12 episodes with 11/12 = 0.917 > 0.85 -> capped at <= 0.05
    eps = [{"task_id": f"hx-{i}", "family": "humanevalx", "passed": i != 0, "timed_out": False} for i in range(12)]
    tracker.record_episodes(eps)
    assert tracker.family_saturation_weight("humanevalx") <= 0.05
    assert "humanevalx" not in tracker.frontier_families()

    # Frontier family (50% pass rate over 12 episodes) retains full weight 1.0
    frontier_eps = [{"task_id": f"cn-{i}", "family": "contractnli", "passed": (i % 2 == 0), "timed_out": False} for i in range(12)]
    tracker.record_episodes(frontier_eps)
    assert tracker.family_saturation_weight("contractnli") == 1.0
    assert "contractnli" in tracker.frontier_families()

    # Default retire_saturated_after == 1 when max_epochs == 1, else 2
    args_ep1 = trl.parse_args(["--work", "/tmp/w", "--max-epochs", "1"])
    assert args_ep1.retire_saturated_after == 1
    args_ep2 = trl.parse_args(["--work", "/tmp/w", "--max-epochs", "2"])
    assert args_ep2.retire_saturated_after == 2
    args_explicit = trl.parse_args(["--work", "/tmp/w", "--max-epochs", "1", "--retire-saturated-after", "3"])
    assert args_explicit.retire_saturated_after == 3


def test_disk_pruning_rotation_and_arena_package_seeding(tmp_path: Path) -> None:
    work = tmp_path / "work"
    groups = work / "groups"
    for st in (1, 2, 3, 4, 5):
        d = groups / f"s{st:04d}-t00"
        d.mkdir(parents=True)
        (d / "dummy.txt").write_text("x", encoding="utf-8")

    removed = trl._prune_old_group_dirs(work, current_step=5, keep_steps=2)
    assert removed == ["s0001-t00", "s0002-t00", "s0003-t00"]
    assert sorted(p.name for p in groups.iterdir()) == ["s0004-t00", "s0005-t00"]

    # Size-triggered atomic rotation + gzip
    roll = work / "recorded-rollouts.jsonl"
    roll.write_text('{"a": 1}\n' * 100, encoding="utf-8")
    part1 = trl._rotate_and_gzip_jsonl_if_needed(roll, max_bytes=100)
    assert part1 is not None and part1.name == "recorded-rollouts.part-001.jsonl.gz"
    assert not roll.exists()
    with gzip.open(part1, "rt", encoding="utf-8") as fh:
        assert len(fh.readlines()) == 100

    roll.write_text('{"a": 2}\n' * 100, encoding="utf-8")
    part2 = trl._rotate_and_gzip_jsonl_if_needed(roll, max_bytes=100)
    assert part2 is not None and part2.name == "recorded-rollouts.part-002.jsonl.gz"

    # Arena seeding copies missing tracked packages without overwriting arena-modified ones
    tracked = tmp_path / "domains" / "software-engineering"
    (tracked / "packages" / "lang-python").mkdir(parents=True)
    (tracked / "packages" / "lang-python" / "SKILL.md").write_text("tracked-py", encoding="utf-8")
    (tracked / "packages" / "shared-pkg").mkdir(parents=True)
    (tracked / "packages" / "shared-pkg" / "SKILL.md").write_text("tracked-shared", encoding="utf-8")

    arena = tmp_path / "arenas" / "software-engineering" / "beta"
    (arena / "packages" / "shared-pkg").mkdir(parents=True)
    (arena / "packages" / "shared-pkg" / "SKILL.md").write_text("arena-modified", encoding="utf-8")

    dst_full = tmp_path / "ephemeral-full"
    trl._copy_isolated_evolve_domain(arena, dst_full, dropout_mode="full", tracked_domain_src=tracked)
    assert (dst_full / "packages" / "lang-python" / "SKILL.md").read_text(encoding="utf-8") == "tracked-py"
    assert (dst_full / "packages" / "shared-pkg" / "SKILL.md").read_text(encoding="utf-8") == "arena-modified"

    # Cold-start dropout still produces an empty packages dir
    dst_cold = tmp_path / "ephemeral-cold"
    trl._copy_isolated_evolve_domain(arena, dst_cold, dropout_mode="cold_start", tracked_domain_src=tracked)
    assert not list((dst_cold / "packages").iterdir()) if (dst_cold / "packages").exists() else True


# --------------------------------------------------------------------------- 2. Dec 27 GX10 Pipeline Blockers


def test_stage0_discovery_stream_twins_and_chunky_hook(tmp_path: Path) -> None:
    nvme = tmp_path / "nvme"
    ops = nvme / "lfm3-rl-dgx-20261029" / "ops"
    for name in ("tinker-online-evolve-rl-v5", "tinker-online-evolve-rl-v13-kl08", "tinker-online-evolve-rl-v17-kl08"):
        (ops / name).mkdir(parents=True)
    stream_run = nvme / "evolve-single-epoch-stream" / "run-0044"
    (stream_run / "converted").mkdir(parents=True)
    with gzip.open(stream_run / "converted" / "opsd_twins.jsonl.gz", "wt", encoding="utf-8") as fh:
        fh.write('{"schema": "natlang.opsd-evolve-twin/1"}\n')

    resolved = gx10_pipe._resolve_distill_tinker_runs(
        (),
        data_nvme=nvme,
        fallback_runs=[str(stream_run)],
    )
    names = [p.name for p in resolved]
    assert names[0] == "tinker-online-evolve-rl-v17-kl08"
    assert names[1] == "tinker-online-evolve-rl-v13-kl08"
    assert "tinker-online-evolve-rl-v5" not in names
    assert "run-0044" in names

    # distill_tinker_evolve_to_native discovers converted/opsd_twins.jsonl.gz
    discovered = distill_mod._discover_inputs(run_dirs=[stream_run])
    assert any(p.name == "opsd_twins.jsonl.gz" and kind == "opsd_twin" for p, kind, _ in discovered)


def test_federated_hkb_copies_all_7_tables_and_remaps_record_ids(tmp_path: Path) -> None:
    domains_root = tmp_path / "domains"
    for dom_idx, dom in enumerate(("software-engineering", "data-analytics")):
        (domains_root / dom / "packages").mkdir(parents=True)
        hkb_path = domains_root / dom / ".natlang" / "hkb" / "hkb_overlay.sqlite"
        hkb_path.parent.mkdir(parents=True)
        con = sqlite3.connect(str(hkb_path))
        con.executescript("""
            CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
            CREATE TABLE records(id INTEGER PRIMARY KEY, scope TEXT NOT NULL, key BLOB NOT NULL, value BLOB NOT NULL, density REAL NOT NULL, support INTEGER NOT NULL, version INTEGER NOT NULL, metadata TEXT NOT NULL);
            CREATE TABLE relations(id INTEGER PRIMARY KEY, scope TEXT NOT NULL, strength REAL NOT NULL, support INTEGER NOT NULL, metadata TEXT NOT NULL);
            CREATE TABLE members(relation_id INTEGER, ordinal INTEGER, record_id INTEGER, adjustment BLOB, PRIMARY KEY(relation_id, ordinal));
            CREATE TABLE contributions(scope TEXT, source_id TEXT, position INTEGER, record_id INTEGER, key BLOB, value BLOB, distance REAL, PRIMARY KEY(scope, source_id, position));
            CREATE TABLE record_tasks(record_id INTEGER NOT NULL, task_id TEXT NOT NULL, PRIMARY KEY(record_id, task_id));
            CREATE TABLE experience_variational(scope TEXT, record_id TEXT, log_sigma BLOB, prior_mu BLOB, prior_log_sigma BLOB, PRIMARY KEY(scope, record_id));
            CREATE TABLE experience_writer_provenance(scope TEXT, record_id TEXT, writer_identity TEXT, updated_at REAL, PRIMARY KEY(scope, record_id));
            CREATE TABLE experience_outcomes(scope TEXT, record_id TEXT, injections INTEGER, lift_sum REAL, ema_lift REAL, last_reward REAL, PRIMARY KEY(scope, record_id));
            CREATE TABLE experience_drift(scope TEXT, record_id TEXT, drift_step INTEGER, reproduced_step INTEGER, drift_norm REAL, PRIMARY KEY(scope, record_id));
            CREATE TABLE experience_views(scope TEXT, record_id TEXT, view_index INTEGER, task_id TEXT, text TEXT, lift REAL, PRIMARY KEY(scope, record_id, view_index));
            CREATE TABLE experience_rules(scope TEXT, rule_id TEXT, active_record_id TEXT, revision INTEGER, model_identity TEXT, site_id TEXT, updated_at TEXT, PRIMARY KEY(scope, rule_id));
        """)
        con.execute("INSERT INTO meta VALUES ('key_dim', '4'), ('value_dim', '4')")
        sc = f"domain:{dom}"
        rid = f"rec-{dom}"
        kb = np.ones(4, dtype="<f4").tobytes()
        vb = np.full(4, float(dom_idx + 1), dtype="<f4").tobytes()
        meta_json = json.dumps({"natlang_experience": {"record_id": rid, "text": f"lesson {dom}"}})
        # Both DBs use integer id=10 so federation MUST remap the second DB's record_tasks.record_id!
        con.execute("INSERT INTO records VALUES (10, ?, ?, ?, 1.0, 1, 1, ?)", (sc, kb, vb, meta_json))
        con.execute("INSERT INTO record_tasks VALUES (10, ?)", (f"task-{dom}",))
        con.execute("INSERT INTO experience_variational VALUES (?, ?, ?, ?, ?)", (sc, rid, vb, vb, vb))
        con.execute("INSERT INTO experience_writer_provenance VALUES (?, ?, ?, ?)", (sc, rid, "pplx-v2", 123.0))
        con.execute("INSERT INTO experience_outcomes VALUES (?, ?, 3, 0.9, 0.3, 1.0)", (sc, rid))
        con.execute("INSERT INTO experience_drift VALUES (?, ?, 1, 1, 0.05)", (sc, rid))
        con.execute("INSERT INTO experience_views VALUES (?, ?, 0, ?, ?, 0.5)", (sc, rid, f"task-{dom}", "view"))
        con.execute("INSERT INTO experience_rules VALUES (?, ?, ?, 1, 'm', 's', '2026-12-26')", (sc, f"rule-{dom}", rid))
        con.commit()
        con.close()

    res = sleep_compiler.build_federated_multi_domain_hkb(domains_root)
    assert res["built"] is True
    assert res["total_records"] == 2

    fed = sqlite3.connect(res["out_path"])
    try:
        rec_ids = [r[0] for r in fed.execute("SELECT id FROM records ORDER BY id").fetchall()]
        assert rec_ids == [1, 2]
        rt_rows = sorted(fed.execute("SELECT record_id, task_id FROM record_tasks").fetchall())
        assert len(rt_rows) == 2
        assert {r[0] for r in rt_rows} == {1, 2}
        for tbl in (
            "experience_variational",
            "experience_writer_provenance",
            "experience_outcomes",
            "experience_drift",
            "experience_views",
            "experience_rules",
        ):
            cnt = fed.execute(f"SELECT count(*) FROM {tbl}").fetchone()[0]
            assert cnt == 2, f"Expected 2 rows in {tbl}, got {cnt}"
    finally:
        fed.close()


def test_seesaw_forwards_all_held_manifests_and_hkb_writer_args(tmp_path: Path) -> None:
    m1 = tmp_path / "held-v2.json"
    m2 = tmp_path / "held-v3.json"
    m3 = tmp_path / "held-v4.json"
    for m in (m1, m2, m3):
        m.write_text("{}\n", encoding="utf-8")

    cmd_kb = seesaw_mod.build_kb_only_rl_command(
        kb_path=tmp_path / "kb.sqlite",
        rollouts_path=tmp_path / "roll.jsonl",
        out_summary=tmp_path / "sum.json",
        held_manifests=[m1, m2, m3],
    )
    assert cmd_kb.count("--held-manifest") == 3
    for m in (m1, m2, m3):
        assert str(m) in cmd_kb

    cmd_ink = seesaw_mod.build_inkling_steering_command(
        traces_paths=[tmp_path / "traces.jsonl"],
        steering_out=tmp_path / "steer",
        t2_state=tmp_path / "t2.pt",
        lfm_checkpoint=tmp_path / "ckpt.pt",
        lfm_base=tmp_path / "base",
        held_manifests=[m1, m2, m3],
    )
    assert cmd_ink.count("--held-manifest") == 3

    # Verify train_kb_only_rl CLI parser accepts repeated --held-manifest
    parser = seesaw_mod.build_parser()
    parsed = parser.parse_args([
        "--work-dir", str(tmp_path),
        "--checkpoint", str(tmp_path / "ckpt.pt"),
        "--hkb-writer-checkpoint", str(tmp_path / "posmem"),
        "--hkb-warmstart-dir", str(tmp_path / "warm"),
        "--manifest", str(m1),
        "--manifest", str(m2),
        "--manifest", str(m3),
    ])
    assert parsed.hkb_writer_checkpoint == tmp_path / "posmem"
    assert parsed.hkb_warmstart_dir == tmp_path / "warm"
    assert len(parsed.manifest) == 3

    # Verify train_kb_only_rl._build_admission accepts list[Path]
    adm = train_kb_only_rl._build_admission(
        tmp_path / "nonexistent.sqlite",
        rollouts=[],
        admission_rows=None,
        known_tasks=None,
        held_manifest=[m1, m2],
        unsafe_skip_held_check=True,
    )
    assert adm.excluded == frozenset()


# --------------------------------------------------------------------------- 3. FWEM MTR Bottlenecks & Unified Semantics


def test_fwem_mtr_residual_scale_query_alignment_and_hit_mask_budget() -> None:
    torch.manual_seed(7)
    hidden_dim, key_dim, value_dim, vocab_size = 16, 8, 12, 10
    reader = UncertaintyGatedMemoryTokenReader(hidden_dim, key_dim, value_dim)
    lm_head = torch.nn.Linear(hidden_dim, vocab_size, bias=False)
    for p in lm_head.parameters():
        p.requires_grad_(False)

    hidden = torch.randn(6, hidden_dim)
    target_ids = torch.tensor([0, 1, 2, 3, 4, 5], dtype=torch.long)
    target_queries = F.normalize(torch.randn(6, key_dim), dim=-1)
    kb_payload = torch.randn(6, value_dim)

    def lookup_hit(q, hidden=None):
        return kb_payload.to(q.dtype), torch.ones(q.shape[0], dtype=torch.bool)

    stats = mtr_train.train_memory_token_reader_loop(
        reader=reader,
        batches=[{"hidden": hidden, "target_ids": target_ids, "target_queries": target_queries}],
        lookup_fn=lookup_hit,
        predict_logits_from_hidden=lm_head,
        advance_with_memory_token=lambda h, m: h + m,
        steps=16,
        warmup_fixed_reads=4,
        lr=2e-4,
        query_lr=5e-4,
        base_hidden_rms=1.0,
        learnable_residual_scale=True,
        init_residual_scale=0.15,
        max_residual_scale=0.50,
    )
    assert stats["query_lr"] == pytest.approx(5e-4)
    assert stats["initial_residual_scale"] == pytest.approx(0.15)
    assert 0.01 <= stats["final_residual_scale"] <= 0.50
    assert stats["target_rms"] == pytest.approx(stats["final_residual_scale"], rel=1e-4)
    assert stats["final_query_align_loss"] < 1.0

    # Counterfactual position selection prioritizes KB-hit + positive nll_gap positions
    loss_base = torch.tensor([0.5, 0.4, 2.0, 0.3, 3.0, 0.2])
    nll_gap = torch.tensor([0.0, 0.8, 0.0, 0.6, 0.0, 0.0])
    hit_mask = torch.tensor([False, True, False, True, False, False])
    sel, pstats = mtr_train.select_counterfactual_positions(
        loss_base, nll_gap=nll_gap, hit_mask=hit_mask, positions_per_seq=3, min_gap_nats=0.05
    )
    assert 1 in sel.tolist() and 3 in sel.tolist()
    assert pstats["cf_positive_positions"] == 2

    # Misses (hit_mask=False) MUST NOT burn consecutive_reads / total_reads!
    st = MemoryReadSessionState()
    with torch.no_grad():
        reader.uncertainty_gate.bias.fill_(2.0)

    def lookup_miss(q, hidden=None):
        return torch.zeros(q.shape[0], value_dim, dtype=q.dtype), torch.zeros(q.shape[0], dtype=torch.bool)

    for _ in range(5):
        out_m = reader(hidden[:1], lookup_miss, state=st)
        assert bool(out_m["triggered"].any().item()) is True
        assert bool(out_m["hit_mask"].any().item()) is False
    assert st.consecutive_reads == 0 and st.total_reads == 0


# --------------------------------------------------------------------------- 4. SGLang Multi-Scope Forwarding


def test_sglang_actor_forwards_position_memory_scope_in_warm_opening_and_capture(tmp_path: Path) -> None:
    calls: list[dict] = []

    class FakeActor(SglangEngine):
        def __init__(self) -> None:
            import threading
            self._sglang_lock = threading.Lock()
            self.sglang_opening_ttl = 60.0
            self.sglang_opening_memo = 16
            self.sglang_capture_dir = str(tmp_path)

        def _sglang_generate(self, body):
            calls.append(body)
            return {}

    actor = FakeActor()
    actor._sglang_warm_opening([1, 2, 3], None, position_memory=True, position_memory_scope="pkg:alpha")
    assert len(calls) == 1
    cp_warm = calls[0]["sampling_params"]["custom_params"]
    assert cp_warm[POSITION_MEMORY_KEY] is True
    assert cp_warm[POSITION_MEMORY_SCOPE_KEY] == "pkg:alpha"

    # Distinct scope triggers distinct warm opening (not aliased in memo!)
    actor._sglang_warm_opening([1, 2, 3], None, position_memory=True, position_memory_scope="pkg:beta")
    assert len(calls) == 2
    assert calls[1]["sampling_params"]["custom_params"][POSITION_MEMORY_SCOPE_KEY] == "pkg:beta"

    # _sglang_capture forwards POSITION_MEMORY_SCOPE_KEY
    actor._sglang_capture(
        [1, 2, 3, 4],
        1,
        3,
        {"schema": "test"},
        position_memory=True,
        position_memory_scope="pkg:alpha",
    )
    assert len(calls) == 3
    cp_cap = calls[2]["sampling_params"]["custom_params"]
    assert cp_cap[POSITION_MEMORY_KEY] is True
    assert cp_cap[POSITION_MEMORY_SCOPE_KEY] == "pkg:alpha"
