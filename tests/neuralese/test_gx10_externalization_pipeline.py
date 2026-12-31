"""Focused CPU unit tests for Dec 27 GX10 Externalization & True-Neuralese Launch Package.

Covers:
  1. `sleep_compiler.py`: `--all-domains` across all 4 domains + `exports/executor_trajectories.jsonl` fallback.
  2. `launch_evolve_local_adapted.py`: `--inkling-steering` / `--no-inkling-steering` auto-discovery & passthrough,
     `evolve-*/ambitious-wave*/posmem-*` discovery, and `t3_server.InklingSteeringBank` loading `kb-steering-bank.jsonl`.
  3. `evolve_seesaw_driver.py`: `.jsonl.gz` ingestion, multi-domain fallback scopes, `--runs-glob`, and FWEM
     Phase A2 (`train_fwem_memory_token_reader.py`) default-on + opt-out.
  4. `train_fwem_memory_token_reader.py`: fixed-read warmup + lookahead gate supervision loop + `.pt` round-trip.
  5. `run_gx10_externalization_pipeline.py`: full Stage A -> B -> C ledgered plan & `--dry-run` verification.
"""
from __future__ import annotations

import gzip
import json
import sys
from pathlib import Path

import pytest
import torch

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import evolve_seesaw_driver  # noqa: E402
import launch_evolve_local_adapted  # noqa: E402
import run_gx10_externalization_pipeline as gx10_pipe  # noqa: E402
import sleep_compiler  # noqa: E402
import train_fwem_memory_token_reader as mtr_train  # noqa: E402
from natlang_neuralese.compiler.t3_server import InklingSteeringBank  # noqa: E402
from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    UncertaintyGatedMemoryTokenReader,
    load_memory_token_reader,
    save_memory_token_reader,
)


def test_sleep_compiler_all_domains_and_exports_fallback(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    domains_root = tmp_path / "domains"
    domain_pkgs = {
        "software-engineering": ["lang-python"],
        "data-analytics": ["sql-sqlite-analytics"],
        "knowledge-operations": ["ops-policy-compliance"],
        "legal-evidence": ["legal-contract-nda"],
    }
    for dom, pkgs in domain_pkgs.items():
        for pkg in pkgs:
            (domains_root / dom / "packages" / pkg).mkdir(parents=True)

    # Create an unconverted run dir containing ONLY exports/executor_trajectories.jsonl!
    run_dir = tmp_path / "runs" / "run-unconverted-0001"
    exp_dir = run_dir / "exports"
    exp_dir.mkdir(parents=True)
    rows = []
    for dom, pkgs in domain_pkgs.items():
        for i in range(2):
            rows.append(
                json.dumps({
                    "attemptId": f"{dom}-ep-{i}",
                    "taskId": f"{dom}-task-{i}",
                    "sourceGroup": f"{dom}-grp-{i}",
                    "domain": dom,
                    "split": "train",
                    "passed": True,
                    "mountedPackages": pkgs,
                    "turns": [{"turn_index": 0, "messages": [{"role": "user", "content": "hi"}], "target": "ok"}],
                })
            )
    (exp_dir / "executor_trajectories.jsonl").write_text("\n".join(rows) + "\n", encoding="utf-8")

    discovered = sleep_compiler.discover_all_domains(domains_root)
    assert [d.name for d in discovered] == sorted(domain_pkgs.keys())

    report_out = tmp_path / "multi-report.json"
    rc = sleep_compiler.main([
        "--all-domains",
        "--domains-root", str(domains_root),
        "--run-dir", str(run_dir),
        "--min-package-episodes", "2",
        "--dry-run-train",
        "--no-refresh-hkb",
        "--no-meta-bank",
        "--skip-consolidate",
        "--report-out", str(report_out),
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["schema"] == "natlang.sleep-compiler-multi-report/1"
    assert sorted(out["domains"]) == sorted(domain_pkgs.keys())
    assert out["total_packages_ready"] == 4
    for dom, pkgs in domain_pkgs.items():
        pkg = pkgs[0]
        assert out["domain_reports"][dom]["package_summaries"][pkg]["verified_episodes"] == 2
        assert out["domain_reports"][dom]["package_summaries"][pkg]["ready_for_lora"] is True


def test_inkling_steering_kb_bank_filename_and_launch_passthrough(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    nvme = tmp_path / "nvme"
    hdd = tmp_path / "hdd"
    dom = tmp_path / "domains" / "software-engineering"
    dom.mkdir(parents=True)

    # Place posmem under ambitious-wave* (matching real layout) and Inkling steering under hdd with kb-steering-bank.jsonl
    pm_dir = nvme / "evolve-terminal-lego-20261215" / "ambitious-wave1-20261220" / "posmem-v7-fwem"
    pm_dir.mkdir(parents=True)
    (pm_dir / "position-memory.pt").write_bytes(b"pm")

    ink_dir = hdd / "inkling-kb-encoder-v2"
    ink_dir.mkdir(parents=True)
    bank_path = ink_dir / "kb-steering-bank.jsonl"
    bank_path.write_text(
        json.dumps({
            "task_id": "t-ok",
            "scope": "pkg:lang-python",
            "ablation_gain": 0.08,
            "z_slots": [[0.5, 0.5, 0.0, 0.0]],
        }) + "\n",
        encoding="utf-8",
    )

    # InklingSteeringBank.from_path loads kb-steering-bank.jsonl from directory!
    bank = InklingSteeringBank.from_path(ink_dir, key_dim=4, value_dim=4)
    assert bank.health_payload()["bank_entries"] == 1

    # launch_evolve_local_adapted discovers both ambitious-wave posmem and inkling_steering, and passes --inkling-steering
    monkeypatch.setenv("NATLANG_DATA_NVME", str(nvme))
    monkeypatch.setenv("NATLANG_DATA_HDD", str(hdd))
    ckpt = tmp_path / "ckpt.pt"
    ckpt.write_bytes(b"ckpt")
    base = tmp_path / "base"
    base.mkdir()

    discovered = launch_evolve_local_adapted.auto_discover_adaptation_artifacts(dom, ckpt)
    assert discovered["position_memory_dir"] == pm_dir
    assert discovered["inkling_steering"] == ink_dir

    parser = launch_evolve_local_adapted.build_parser()
    args = parser.parse_args([
        "--domain-dir", str(dom),
        "--tasks", str(tmp_path / "tasks.json"),
        "--out-dir", str(tmp_path / "out"),
        "--checkpoint", str(ckpt),
        "--checkpoint-sha256", "a" * 64,
        "--base", str(base),
    ])
    launch_evolve_local_adapted.apply_auto_discovery(args)
    cmd = launch_evolve_local_adapted.build_actor_command(args, tmp_path / "store")
    assert "--inkling-steering" in cmd and str(ink_dir) in cmd

    args_off = parser.parse_args([
        "--domain-dir", str(dom),
        "--tasks", str(tmp_path / "tasks.json"),
        "--out-dir", str(tmp_path / "out"),
        "--checkpoint", str(ckpt),
        "--checkpoint-sha256", "a" * 64,
        "--base", str(base),
        "--no-inkling-steering",
    ])
    launch_evolve_local_adapted.apply_auto_discovery(args_off)
    cmd_off = launch_evolve_local_adapted.build_actor_command(args_off, tmp_path / "store")
    assert "--inkling-steering" not in cmd_off
    assert "--no-inkling-steering" in cmd_off


def test_seesaw_driver_gzip_multidomain_scopes_and_runs_glob(tmp_path: Path) -> None:
    run_dir = tmp_path / "stream" / "run-multi-0001"
    conv_dir = run_dir / "converted"
    conv_dir.mkdir(parents=True)

    rows = []
    for dom, pkg in (("data-analytics", "sql-sqlite-analytics"), ("legal-evidence", "legal-contract-nda")):
        for i in range(6):
            rows.append(
                json.dumps({
                    "episode_id": f"{dom}-ep-{i}",
                    "task_id": f"{dom}-task-{i}",
                    "source_group": f"{dom}-grp-{i}",
                    "domain": dom,
                    "split": "train",
                    "passed": True,
                    "mounted_packages": [f"{pkg}-{i}"],  # unique pkg -> forces domain fallback!
                    "turns": [
                        {
                            "messages": [{"role": "user", "content": f"Solve {dom} task {i}"}],
                            "target": f"Verified answer for {dom} {i}",
                        }
                    ],
                })
            )
    with gzip.open(conv_dir / "executor_rollouts.jsonl.gz", "wt", encoding="utf-8") as fh:
        fh.write("\n".join(rows) + "\n")

    matched = evolve_seesaw_driver._discover_run_dirs([], [str(tmp_path / "stream" / "run-*")])
    assert matched == [run_dir.resolve()]

    out_dir = tmp_path / "seesaw_data"
    summary = evolve_seesaw_driver.export_evolve_posmem_splits(
        run_dirs=matched,
        out_dir=out_dir,
        manifests=[],
    )
    assert summary["sources"] >= 2
    scopes_seen = set()
    for fname in ("sources.jsonl", "consumers.jsonl", "held.jsonl"):
        for line in (out_dir / fname).read_text(encoding="utf-8").splitlines():
            if line.strip():
                scopes_seen.add(json.loads(line)["scope"])
    # Sparse packages roll up to their own domain scope, NOT hardcoded domain:software-engineering!
    assert "domain:software-engineering" not in scopes_seen
    assert scopes_seen & {"domain:data-analytics", "domain:legal-evidence"}


def test_fwem_memory_token_reader_training_loop_and_roundtrip(tmp_path: Path) -> None:
    torch.manual_seed(11)
    hidden_dim, key_dim, value_dim, vocab_size = 16, 8, 12, 10
    reader = UncertaintyGatedMemoryTokenReader(hidden_dim, key_dim, value_dim, target_embed_rms=0.5)

    # Synthetic task where reading from KB supplies the exact target logit shift
    lm_head = torch.nn.Linear(hidden_dim, vocab_size, bias=False)
    for p in lm_head.parameters():
        p.requires_grad_(False)
    target_ids = torch.tensor([1, 3, 5, 7], dtype=torch.long)
    hidden = torch.randn(4, hidden_dim) * 0.1
    kb_payload = torch.randn(4, value_dim)

    def lookup_fn(q, hidden=None):
        return kb_payload.to(q.dtype), torch.ones(q.shape[0], dtype=torch.bool)

    stats = mtr_train.train_memory_token_reader_loop(
        reader=reader,
        batches=[{"hidden": hidden, "target_ids": target_ids}],
        lookup_fn=lookup_fn,
        predict_logits_from_hidden=lm_head,
        advance_with_memory_token=lambda h, m: h + m,
        steps=24,
        warmup_fixed_reads=6,
        lr=1e-2,
        read_cost_nats=0.05,
        target_rms=0.5,
    )
    assert stats["final_empty_minus_read_nats"] > 0.1
    assert reader.fixed_read_warmup is False

    saved = save_memory_token_reader(reader, tmp_path)
    reloaded = load_memory_token_reader(saved, device="cpu")
    assert reloaded.hidden_dim == hidden_dim
    assert float(reloaded.target_embed_rms.item()) == pytest.approx(0.5, rel=1e-4)

    # Verify CLI --dry-run exits cleanly
    rc = mtr_train.main([
        "--posmem-dir", str(tmp_path),
        "--checkpoint", str(tmp_path / "ckpt.pt"),
        "--consumers", str(tmp_path / "consumers.jsonl"),
        "--dry-run",
    ])
    assert rc == 0


def test_gx10_externalization_pipeline_dry_run_chains_all_stages(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    nvme = tmp_path / "nvme"
    hdd = tmp_path / "hdd"
    hkb_root = tmp_path / "hindsight-kb"
    domains_root = tmp_path / "domains"
    for d in ("software-engineering", "data-analytics", "knowledge-operations", "legal-evidence"):
        (domains_root / d / "packages" / f"{d}-pkg").mkdir(parents=True)
    (domains_root / "software-engineering" / ".natlang" / "hkb").mkdir(parents=True)
    hkb_sql = domains_root / "software-engineering" / ".natlang" / "hkb" / "hkb_overlay.sqlite"
    hkb_sql.write_bytes(b"hkb")
    (domains_root / "software-engineering" / ".natlang" / "meta-bank").mkdir(parents=True)
    sb_file = domains_root / "software-engineering" / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
    sb_file.write_bytes(b"sb")

    wave = nvme / "evolve-terminal-lego-20261215" / "ambitious-wave1-20261220"
    ckpt_dir = wave / "lfm3-1p7b-verified-refresh-v5"
    ckpt_dir.mkdir(parents=True)
    # Symlinked archived checkpoint (mirrors real NVMe -> archive symlink layout)
    arch_ckpt = hdd / "archive" / "lfm3-1p7b-verified-refresh-v5" / "checkpoint.pt"
    arch_ckpt.parent.mkdir(parents=True)
    arch_ckpt.write_bytes(b"ckpt")
    ckpt = ckpt_dir / "checkpoint.pt"
    ckpt.symlink_to(arch_ckpt)
    (ckpt_dir / "checkpoint.sha256").write_text("f" * 64 + "\n", encoding="utf-8")
    dh_dir = ckpt_dir / "decision-head"
    dh_dir.mkdir()
    (dh_dir / "decision_head.json").write_text("{}\n", encoding="utf-8")

    pm_dir = wave / "posmem-v7-fwem-refresh-v5"
    pm_dir.mkdir(parents=True)
    (pm_dir / "position-memory.pt").write_bytes(b"pm")

    (nvme / "hindsight-kb-000000002").mkdir(parents=True)
    (nvme / "hindsight-kb-000000002" / "knowledge.sqlite").write_bytes(b"seed")
    (nvme / "compiler-t2-20261126" / "nqp-v12").mkdir(parents=True)
    (nvme / "compiler-t2-20261126" / "nqp-v12" / "native_query_projector.pt").write_bytes(b"nqp")
    (hdd / "compiler-t2-20261130" / "t2-v12-var-kb-v2").mkdir(parents=True)
    t3_state = hdd / "compiler-t2-20261130" / "t2-v12-var-kb-v2" / "best-compiler-state.pt"
    t3_state.write_bytes(b"t3")
    (hdd / "inkling-kb-encoder-v2").mkdir(parents=True)
    (hdd / "inkling-kb-encoder-v2" / "kb-steering-bank.jsonl").write_text("{}\n", encoding="utf-8")
    (nvme / "evolve-single-epoch-stream" / "run-0001").mkdir(parents=True)
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4").mkdir(parents=True)
    (nvme / "lfm3-rl-dgx-20261029" / "ops" / "held-v4" / "manifest.json").write_text("{}\n", encoding="utf-8")
    base_dir = tmp_path / "lfm3-base"
    base_dir.mkdir()
    hkb_root.mkdir()

    parser = gx10_pipe.build_parser()
    args = parser.parse_args([
        "--run-id", "test-dec27",
        "--data-nvme", str(nvme),
        "--data-hdd", str(hdd),
        "--hindsight-kb-root", str(hkb_root),
        "--domains-root", str(domains_root),
        "--base", str(base_dir),
        "--dry-run",
    ])
    plan = gx10_pipe.build_pipeline_plan(args)
    assert plan["resolved_inventory"]["checkpoint_sha256"] == "f" * 64
    assert plan["resolved_inventory"]["decision_head"] == str(dh_dir / "decision_head.json")
    assert len(plan["resolved_inventory"]["domains"]) == 4
    assert [s["stage"] for s in plan["stages"]] == [
        "A_sleep_compiler_all_4_domains",
        "B_seesaw_posmem_fwem_hkb_inkling",
        "C_serve_true_neuralese_and_paired_smoke",
    ]

    # Stage A wraps sleep_compiler.py --all-domains in memory_ledger.py
    cmd_a = plan["stages"][0]["cmd"]
    assert any("memory_ledger.py" in c for c in cmd_a)
    assert "--all-domains" in cmd_a

    # Stage B wraps evolve_seesaw_driver.py with FWEM flags + --memory-token-reader
    cmd_b = plan["stages"][1]["cmd"]
    assert any("memory_ledger.py" in c for c in cmd_b)
    assert "--memory-token-reader" in cmd_b
    assert "--freeze-backbone-mlp" in cmd_b
    assert "--match-embed-rms" in cmd_b

    # Stage C launches SGLang with NATLANG_NEURALESE_SPAN_IN_CONTEXT=0 + all 4 externalization pillars + paired smoke
    stage_c = plan["stages"][2]
    ext_actor = stage_c["with_externalization"]["actor_cmd"]
    assert "NATLANG_NEURALESE_SPAN_IN_CONTEXT=0" in ext_actor
    assert "--engine" in ext_actor and ext_actor[ext_actor.index("--engine") + 1] == "sglang"
    assert "--position-memory-dir" in ext_actor
    assert "--inkling-steering" in ext_actor
    assert "--t3-kb" in ext_actor
    assert "--sglang-adapter-slots" in ext_actor and ext_actor[ext_actor.index("--sglang-adapter-slots") + 1] == "4"
    assert "--sglang-shared-basis" in ext_actor

    plain_actor = stage_c["plain_small"]["actor_cmd"]
    assert "--no-t3" in plain_actor
    assert "--no-position-memory" in plain_actor
    assert "--no-inkling-steering" in plain_actor
    assert plain_actor[plain_actor.index("--sglang-adapter-slots") + 1] == "0"
    assert "--empty-domain" in stage_c["plain_small"]["smoke_cmd"]
    assert "--strip-adaptation" in stage_c["plain_small"]["smoke_cmd"]


def test_gx10_pipeline_discovers_550b_gold_and_reports_lattice_ffn_lora_health(tmp_path: Path) -> None:
    nvme = tmp_path / "nvme"
    (nvme / "evolve-single-epoch-stream" / "run-0001").mkdir(parents=True)
    (nvme / "evolve-single-epoch-stream" / "free-nim-nemotron550b-gold-16").mkdir(parents=True)
    globs = gx10_pipe._default_runs_globs(nvme)
    assert any("free-nim-nemotron550b-gold-*" in g for g in globs)

    arm_dir = tmp_path / "arm"
    arm_dir.mkdir()
    (arm_dir / "arm_summary.json").write_text(json.dumps({"neuralese_server": True}), encoding="utf-8")
    res = gx10_pipe.verify_stage_c_activation(
        arm_dir,
        ext_health={
            "position_memory": {"active": True, "lattice_active": True, "ffn_lora_active": True, "memory_token_reads": 7},
            "adapters_loaded": 2,
        },
        neuralese_info={"native_state": {"enabled": True}},
    )
    assert res["position_memory_active"] is True
    assert res["lattice_position_memory_active"] is True
    assert res["ffn_lora_active"] is True
    assert res["memory_token_reads"] == 7
