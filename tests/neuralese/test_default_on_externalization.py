"""Targeted tests for default-on externalization & auto-discovery (Items 6, 7, 8, 9, 10)."""
from __future__ import annotations

import json
from pathlib import Path
import sys
from types import SimpleNamespace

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
import serve_native_checkpoint  # noqa: E402
import sleep_compiler  # noqa: E402


def _fake_native_identity() -> dict[str, str]:
    return {
        "architecture": "lfm3-test",
        "checkpoint_sha256": "a" * 64,
        "embedding_weight_sha256": "b" * 64,
        "tokenizer_fingerprint": "c" * 64,
    }


def _populate_adaptation_tree(tmp_path: Path) -> dict[str, Path]:
    nvme = tmp_path / "data_nvme"
    domain = tmp_path / "domains" / "software-engineering"
    ckpt_dir = tmp_path / "ckpt_run"
    base_dir = tmp_path / "lfm_base"

    for d in (
        nvme / "hindsight-kb-000000001",
        nvme / "hindsight-kb-000000002",
        nvme / "compiler-t2-20261126" / "t2-v12",
        nvme / "compiler-t2-20261126" / "nqp-v12",
        domain / ".natlang" / "hkb",
        domain / ".natlang" / "posmem",
        domain / "packages" / "lang-python" / ".natlang" / "weights",
        ckpt_dir,
        base_dir,
    ):
        d.mkdir(parents=True, exist_ok=True)

    (nvme / "hindsight-kb-000000001" / "knowledge.sqlite").write_bytes(b"old-seed")
    seed_kb = nvme / "hindsight-kb-000000002" / "knowledge.sqlite"
    seed_kb.write_bytes(b"new-seed")

    t3_state = nvme / "compiler-t2-20261126" / "t2-v12" / "best-compiler-state.pt"
    t3_state.write_bytes(b"t3-state")

    nqp = nvme / "compiler-t2-20261126" / "nqp-v12" / "native_query_projector.pt"
    nqp.write_bytes(b"nqp")

    hkb_overlay = domain / ".natlang" / "hkb" / "hkb_overlay.sqlite"
    hkb_overlay.write_bytes(b"overlay")

    posmem_dir = domain / ".natlang" / "posmem"
    (posmem_dir / "position-memory.pt").write_bytes(b"pm-weights")
    (posmem_dir / "kb.sqlite").write_bytes(b"pm-kb")

    ckpt = ckpt_dir / "checkpoint.pt"
    ckpt.write_bytes(b"ckpt")
    decision_head = ckpt_dir / "decision_head.pt"
    decision_head.write_bytes(b"dh")

    return {
        "nvme": nvme,
        "domain": domain,
        "ckpt": ckpt,
        "base": base_dir,
        "t3_state": t3_state,
        "hkb_overlay": hkb_overlay,
        "seed_kb": seed_kb,
        "nqp": nqp,
        "posmem_dir": posmem_dir,
        "decision_head": decision_head,
    }


def test_launch_auto_discovery_defaults_and_opt_outs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    paths = _populate_adaptation_tree(tmp_path)
    monkeypatch.setenv("NATLANG_DATA_NVME", str(paths["nvme"]))

    discovered = launch_evolve_local_adapted.auto_discover_adaptation_artifacts(
        paths["domain"], paths["ckpt"]
    )
    assert discovered["t3_compiler_state"] == paths["t3_state"]
    assert discovered["t3_kb"] == paths["hkb_overlay"]
    assert discovered["t3_seed_kb"] == paths["seed_kb"]
    assert discovered["t3_native_query_projector"] == paths["nqp"]
    assert discovered["position_memory_dir"] == paths["posmem_dir"]
    assert discovered["decision_head"] == paths["decision_head"]
    assert discovered["adapter_slots"] == 4
    assert discovered["adapter_rank"] == 48

    # Default CLI run auto-enables every discovered pillar.
    parser = launch_evolve_local_adapted.build_parser()
    base_argv = [
        "--domain-dir", str(paths["domain"]),
        "--tasks", str(tmp_path / "tasks.jsonl"),
        "--out-dir", str(tmp_path / "out"),
        "--checkpoint", str(paths["ckpt"]),
        "--checkpoint-sha256", "a" * 64,
        "--base", str(paths["base"]),
    ]
    args = parser.parse_args(base_argv)
    launch_evolve_local_adapted.apply_auto_discovery(args)
    actor_cmd = launch_evolve_local_adapted.build_actor_command(args, tmp_path / "store")
    evolve_cmd = launch_evolve_local_adapted.build_evolve_command(
        node_bin="node",
        work_domain=paths["domain"],
        tasks_path=tmp_path / "tasks.jsonl",
        out_dir=tmp_path / "out",
        args=args,
        actor_url="http://127.0.0.1:8410",
    )

    assert "--t3-compiler-state" in actor_cmd and str(paths["t3_state"]) in actor_cmd
    assert "--t3-kb" in actor_cmd and str(paths["hkb_overlay"]) in actor_cmd
    assert "--t3-seed-kb" in actor_cmd and str(paths["seed_kb"]) in actor_cmd
    assert "--t3-native-query-projector" in actor_cmd and str(paths["nqp"]) in actor_cmd
    assert "--position-memory-dir" in actor_cmd and str(paths["posmem_dir"]) in actor_cmd
    assert "--decision-head" in actor_cmd and str(paths["decision_head"]) in actor_cmd
    assert "--compile-site-url" in evolve_cmd and "http://127.0.0.1:8410" in evolve_cmd

    # Opt-outs disable each pillar cleanly.
    args_opt_out = parser.parse_args([
        *base_argv,
        "--no-t3",
        "--no-position-memory",
        "--no-decision-head",
        "--no-adapter-slots",
    ])
    launch_evolve_local_adapted.apply_auto_discovery(args_opt_out)
    actor_opt_out = launch_evolve_local_adapted.build_actor_command(args_opt_out, tmp_path / "store")
    evolve_opt_out = launch_evolve_local_adapted.build_evolve_command(
        node_bin="node",
        work_domain=paths["domain"],
        tasks_path=tmp_path / "tasks.jsonl",
        out_dir=tmp_path / "out",
        args=args_opt_out,
        actor_url="http://127.0.0.1:8410",
    )

    assert "--t3-compiler-state" not in actor_opt_out
    assert "--t3-kb" not in actor_opt_out
    assert "--position-memory-dir" not in actor_opt_out
    assert "--decision-head" not in actor_opt_out
    assert "--compile-site-url" not in evolve_opt_out
    assert actor_opt_out[actor_opt_out.index("--engine") + 1] == "sglang"
    assert actor_opt_out[actor_opt_out.index("--sglang-adapter-slots") + 1] == "0"

    # copy_domain_for_run ignores scratch training files while keeping real domain/weight files.
    wdir = paths["domain"] / "packages" / "lang-python" / ".natlang" / "weights"
    (wdir / "package_train_episodes.jsonl").write_text("{}\n", encoding="utf-8")
    (wdir / "chains_train.pkl").write_bytes(b"scratch-chains")
    (wdir / "partial.jsonl.tmp").write_text("{}\n", encoding="utf-8")
    (wdir / "manifest.json").write_text('{"schema":"natlang.adapters/v1"}\n', encoding="utf-8")

    copied = tmp_path / "copied_domain"
    launch_evolve_local_adapted.copy_domain_for_run(paths["domain"], copied)
    copied_wdir = copied / "packages" / "lang-python" / ".natlang" / "weights"
    assert (copied_wdir / "manifest.json").is_file()
    assert not (copied_wdir / "package_train_episodes.jsonl").exists()
    assert not (copied_wdir / "chains_train.pkl").exists()
    assert not (copied_wdir / "partial.jsonl.tmp").exists()


def test_serve_native_checkpoint_auto_discovery_and_stack_summary(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = _populate_adaptation_tree(tmp_path)
    monkeypatch.setenv("NATLANG_DATA_NVME", str(paths["nvme"]))

    parser = serve_native_checkpoint.build_parser()
    args = parser.parse_args([
        "--checkpoint", str(paths["ckpt"]),
        "--checkpoint-sha256", "a" * 64,
        "--engine", "sglang",
        "--auto-discover-adaptation",
        "--adaptation-domain-dir", str(paths["domain"]),
    ])
    serve_native_checkpoint.apply_adaptation_auto_discovery(args, checkpoint=paths["ckpt"])
    assert args.t3_compiler_state == paths["t3_state"]
    assert args.t3_kb == paths["hkb_overlay"]
    assert args.t3_seed_kb == paths["seed_kb"]
    assert args.t3_native_query_projector == paths["nqp"]
    assert args.position_memory_dir == paths["posmem_dir"]
    assert args.decision_head == paths["decision_head"]

    fake_compile_service = SimpleNamespace(
        compiler=SimpleNamespace(scoped_kb=object(), seed_kb=object())
    )
    fake_pm = SimpleNamespace(
        directory=paths["posmem_dir"],
        ffn_lora_active=True,
        ffn_lora_rank=16,
    )
    fake_dh = {"adapter": "nnt1_decision", "threshold": 0.5}
    summary = serve_native_checkpoint.build_adaptation_stack_summary(
        args,
        compile_site_service=fake_compile_service,
        position_memory=fake_pm,
        decision_head=fake_dh,
    )
    assert summary["event"] == "adaptation_stack_summary"
    assert summary["adapter_slots"]["active"] is True and summary["adapter_slots"]["slots"] == 4
    assert summary["t3_jit"]["active"] is True
    assert summary["t3_kb"]["active"] is True
    assert summary["t3_seed_kb"]["active"] is True
    assert summary["position_memory"]["active"] is True
    assert summary["ffn_hyperlora"]["active"] is True and summary["ffn_hyperlora"]["rank"] == 16
    assert summary["decision_head"]["active"] is True and summary["decision_head"]["adapter"] == "nnt1_decision"

    # Opt-outs override --auto-discover-adaptation.
    args_off = parser.parse_args([
        "--checkpoint", str(paths["ckpt"]),
        "--checkpoint-sha256", "a" * 64,
        "--auto-discover-adaptation",
        "--adaptation-domain-dir", str(paths["domain"]),
        "--no-t3",
        "--no-position-memory",
        "--no-decision-head",
    ])
    serve_native_checkpoint.apply_adaptation_auto_discovery(args_off, checkpoint=paths["ckpt"])
    assert args_off.t3_compiler_state is None
    assert args_off.t3_kb is None
    assert args_off.position_memory_dir is None
    assert args_off.decision_head is None


def test_domain_meta_bank_svd_and_low_dof_projection(tmp_path: Path) -> None:
    domain = tmp_path / "domains" / "software-engineering"
    pkgs = ("lang-python", "net-http-tls", "dev-git", "sys-archives")
    for pkg in pkgs:
        pdir = domain / "packages" / pkg
        pdir.mkdir(parents=True)
        (pdir / "SKILL.md").write_text(f"# {pkg}\n", encoding="utf-8")

    torch.manual_seed(7)
    identity = _fake_native_identity()
    layers = {
        "port.hf.model.layers.0.self_attn.q_proj": (48, 32),
        "port.hf.model.layers.1.mlp.down_proj": (32, 64),
    }
    true_rank = 4
    shared_u: dict[str, torch.Tensor] = {}
    shared_v: dict[str, torch.Tensor] = {}
    for name, (d_out, d_in) in layers.items():
        u, _ = torch.linalg.qr(torch.randn(d_out, true_rank))
        v, _ = torch.linalg.qr(torch.randn(d_in, true_rank))
        shared_u[name] = u.float()
        shared_v[name] = v.float()

    # Create 3 trained package .nnt releases sharing the underlying low-rank subspace (+ tiny noise).
    pkg_deltas: dict[str, dict[str, torch.Tensor]] = {}
    for idx, pkg in enumerate(("lang-python", "net-http-tls", "dev-git")):
        factors_dir = tmp_path / f"raw_factors_{pkg}"
        factors_dir.mkdir(parents=True)
        tensors: dict[str, torch.Tensor] = {}
        pkg_deltas[pkg] = {}
        for name in layers:
            core = torch.randn(true_rank, true_rank) * (0.8 + 0.2 * idx)
            delta_true = shared_u[name] @ core @ shared_v[name].T
            # Factor into rank-4 LoRA (B, A) with small perturbation
            u_c, s_c, vh_c = torch.linalg.svd(core, full_matrices=False)
            root_s = s_c.sqrt()
            b_t = (shared_u[name] @ u_c) * root_s[None, :] + 1e-3 * torch.randn(layers[name][0], true_rank)
            a_t = root_s[:, None] * (vh_c @ shared_v[name].T) + 1e-3 * torch.randn(true_rank, layers[name][1])
            tensors[f"lora_A.{name}"] = a_t.contiguous()
            tensors[f"lora_B.{name}"] = b_t.contiguous()
            pkg_deltas[pkg][name] = b_t @ a_t
        torch.save({"tensors": tensors}, factors_dir / "lora_factors.pt")
        sleep_compiler.export_lora_factors_to_weight_release(
            factors_dir=factors_dir,
            weights_dir=domain / "packages" / pkg / ".natlang" / "weights",
            package_id=pkg,
            domain="software-engineering",
            base_native_identity=identity,
            lora_rank=true_rank,
            lora_alpha=float(true_rank),
            trained_episode_count=12,
        )

    # Build domain SVD meta-bank automatically from the 3 .nnt releases on disk.
    meta_summary = sleep_compiler.build_or_update_domain_meta_bank(
        domain_root=domain,
        basis_rank=true_rank,
    )
    assert meta_summary["built"] is True
    assert meta_summary["package_count"] == 3
    assert meta_summary["total_explained_variance_ratio"] > 0.9
    for name in layers:
        assert meta_summary["explained_variance_ratio"][name] > 0.9

    meta_dir = domain / ".natlang" / "meta-bank"
    assert (meta_dir / "meta_bank.pt").is_file()
    assert (meta_dir / "meta_bank_manifest.json").is_file()

    bank_pt = torch.load(str(meta_dir / "meta_bank.pt"), map_location="cpu", weights_only=True)
    for name in layers:
        u_mat = bank_pt["U_shared"][name]
        v_mat = bank_pt["V_shared"][name]
        assert float((u_mat.T @ u_mat - torch.eye(u_mat.shape[-1])).abs().max()) < 1e-4
        assert float((v_mat.T @ v_mat - torch.eye(v_mat.shape[-1])).abs().max()) < 1e-4

    # Project a 4th low-data package (linear combination of domain packages) into the low-DOF subspace.
    target_factors: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}
    target_deltas: dict[str, torch.Tensor] = {}
    for name in layers:
        combo = (
            0.6 * pkg_deltas["lang-python"][name]
            + 0.3 * pkg_deltas["net-http-tls"][name]
            - 0.2 * pkg_deltas["dev-git"][name]
        )
        u_t, s_t, vh_t = torch.linalg.svd(combo, full_matrices=False)
        r_t = true_rank
        b_t = u_t[:, :r_t] * s_t[:r_t].sqrt()[None, :]
        a_t = s_t[:r_t].sqrt()[:, None] * vh_t[:r_t, :]
        target_factors[name] = (b_t, a_t)
        target_deltas[name] = combo

    fitted = sleep_compiler.fit_low_dof_package_from_meta_bank(
        meta_dir,
        package_id="sys-archives",
        target_factors=target_factors,
    )
    assert fitted["dof"] == 3
    assert len(fitted["coefficients"]) == 3
    assert fitted["subspace_explained_variance"] > 0.9
    for name in layers:
        b_rec, a_rec = fitted["factors"][name]
        rel_err = float((b_rec @ a_rec - target_deltas[name]).norm() / target_deltas[name].norm())
        assert rel_err < 0.05

    # Warm-start a low-data package into a real servable .nnt release without full-rank training.
    low_dof_weights = domain / "packages" / "sys-archives" / ".natlang" / "weights"
    warm = sleep_compiler.fit_low_dof_package_from_meta_bank(
        meta_dir,
        package_id="sys-archives",
        package_weights={"lang-python": 0.7, "dev-git": 0.3},
        weights_out=low_dof_weights,
        trained_episode_count=4,
    )
    assert warm["release"] is not None
    assert (low_dof_weights / "manifest.json").is_file()
    assert (low_dof_weights / "result.json").is_file()
    sleep_state = json.loads((low_dof_weights / "sleep_state.json").read_text(encoding="utf-8"))
    assert sleep_state["source"] == "meta_bank_low_dof"
    assert sleep_state["meta_bank_dof"] == 3

    # Sleep compiler runs meta-bank by default and honors build_meta_bank=False (--no-meta-bank).
    rep_default = sleep_compiler.run_sleep_compile(
        domain_root=domain,
        run_dirs=[],
        manifest_paths=[],
        run_consolidate=False,
        meta_bank_rank=true_rank,
    )
    assert rep_default["meta_bank"]["built"] is True
    assert rep_default["meta_bank"]["package_count"] == 4  # now includes sys-archives .nnt too

    rep_opt_out = sleep_compiler.run_sleep_compile(
        domain_root=domain,
        run_dirs=[],
        manifest_paths=[],
        run_consolidate=False,
        build_meta_bank=False,
    )
    assert rep_opt_out["meta_bank"]["built"] is False
    assert rep_opt_out["meta_bank"]["reason"] == "opted_out"


def test_evolve_seesaw_driver_phase_a_b_c_plan_and_auto_discovery(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = _populate_adaptation_tree(tmp_path)
    monkeypatch.setenv("NATLANG_DATA_NVME", str(paths["nvme"]))

    work_dir = tmp_path / "seesaw_work"
    work_dir.mkdir(parents=True)
    var_rollouts = work_dir / "variational_rollouts.jsonl"
    var_rollouts.write_text('{"scope":"pkg:lang-python","record_id":"r1","reward":1.0}\n', encoding="utf-8")

    traces = work_dir / "inkling_steering_traces.jsonl"
    traces.write_text('{"task_id":"t1","kb_experience_text":"Use starmap"}\n', encoding="utf-8")
    steering_out = work_dir / "steering_out"

    parser = evolve_seesaw_driver.build_parser()
    args = parser.parse_args([
        "--domain-dir", str(paths["domain"]),
        "--work-dir", str(work_dir),
        "--checkpoint", str(paths["ckpt"]),
        "--lfm-base", str(paths["base"]),
        "--inkling-steering-traces", str(traces),
        "--steering-out", str(steering_out),
        "--dry-run",
    ])
    plan = evolve_seesaw_driver.build_seesaw_plan(
        args=args,
        work_dir=work_dir,
        data_dir=work_dir / "data",
        data_summary={"sources": 2, "consumers": 2, "held": 1},
        hkb_root=tmp_path / "hkb",
    )

    phases = [step["phase"] for step in plan["commands"]]
    assert phases == ["A_posmem_seesaw", "B_variational_kb_rl", "C_inkling_kb_steering"]

    # Phase A checks
    cmd_a = plan["commands"][0]["cmd"]
    assert "train_position_memory.py" in cmd_a[2]
    assert "--ffn-lora-rank" in cmd_a and cmd_a[cmd_a.index("--ffn-lora-rank") + 1] == "16"
    assert "--superposition-compression-ratio" in cmd_a

    # Phase B checks (auto-discovered hkb_overlay.sqlite, variational_rollouts.jsonl, and NQP!)
    cmd_b = plan["commands"][1]["cmd"]
    assert "train_kb_only_rl.py" in cmd_b[2]
    assert str(paths["hkb_overlay"]) in cmd_b
    assert str(var_rollouts) in cmd_b
    assert "--query-projector" in cmd_b and str(paths["nqp"]) in cmd_b

    # Phase C checks (auto-discovered t2-state + explicit traces & steering_out)
    cmd_c = plan["commands"][2]["cmd"]
    assert "train_inkling_kb_encoder.py" in cmd_c[2]
    assert "--data" in cmd_c and str(traces) in cmd_c
    assert "--work" in cmd_c and str(steering_out) in cmd_c
    assert "--t2-state" in cmd_c and str(paths["t3_state"]) in cmd_c
    assert "--lfm-checkpoint" in cmd_c and str(paths["ckpt"]) in cmd_c
    assert "--lfm-base" in cmd_c and str(paths["base"]) in cmd_c

    # Opt-outs cleanly skip Phases B and C.
    args_opt_out = parser.parse_args([
        "--domain-dir", str(paths["domain"]),
        "--work-dir", str(work_dir),
        "--checkpoint", str(paths["ckpt"]),
        "--lfm-base", str(paths["base"]),
        "--inkling-steering-traces", str(traces),
        "--no-kb-rl",
        "--no-inkling-steering",
    ])
    plan_opt_out = evolve_seesaw_driver.build_seesaw_plan(
        args=args_opt_out,
        work_dir=work_dir,
        data_dir=work_dir / "data",
        data_summary={"sources": 2, "consumers": 2, "held": 1},
        hkb_root=tmp_path / "hkb",
    )
    assert [step["phase"] for step in plan_opt_out["commands"]] == ["A_posmem_seesaw"]
    skipped = {s["phase"]: s["reason"] for s in plan_opt_out["skipped_phases"]}
    assert skipped["B_variational_kb_rl"] == "opted_out"
    assert skipped["C_inkling_kb_steering"] == "opted_out"
