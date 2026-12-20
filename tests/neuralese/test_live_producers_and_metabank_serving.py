"""End-to-end tests for Live SVD Meta-Bank Serving, Real Sleep Compiler auto-warmstart,
and all 3 Live Producers (Variational KB-Only RL, Inkling KB Steering, Post-SFT Decision Head)."""
from __future__ import annotations

import json
from pathlib import Path
import sys
import threading
import urllib.error
import urllib.request

import pytest
import torch
from safetensors.torch import load_file

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build_evolve_lfm3_sft_chains  # noqa: E402
import convert_evolve_streams  # noqa: E402
import evolve_seesaw_driver  # noqa: E402
import exp0_sft  # noqa: E402
import launch_evolve_local_adapted  # noqa: E402
import serve_native_checkpoint  # noqa: E402
import sleep_compiler  # noqa: E402
import train_decision_head  # noqa: E402
import train_inkling_kb_encoder  # noqa: E402
import train_kb_only_rl  # noqa: E402

from natlang_neuralese.compiler.compiled_site import (  # noqa: E402
    CompiledSiteConfig,
    CompiledSiteHead,
    create_learned_compiler_basis,
    init_header_state,
    state_layout,
)
from natlang_neuralese.compiler.hkb_bridge import (  # noqa: E402
    ExperienceEntry,
    HeldAdmission,
    ScopedExperienceKB,
)
from natlang_neuralese.compiler.kb_overlay import default_deterministic_text_encoder  # noqa: E402
from natlang_neuralese.compiler.live_kb_writer import LiveExperienceWriter  # noqa: E402
from natlang_neuralese.compiler.t3_server import CompiledSiteService, make_http_server  # noqa: E402
from natlang_neuralese.model.native_adapters import target_parameters  # noqa: E402
from natlang_neuralese.serve.shared_basis_bca import read_sglang_shared_basis_metadata  # noqa: E402
from test_t3_full_loop import _tiny_lfm3_engine  # noqa: E402


def _fake_identity() -> dict[str, str]:
    return {
        "architecture": "lfm3-test",
        "checkpoint_sha256": "a" * 64,
        "embedding_weight_sha256": "b" * 64,
        "tokenizer_fingerprint": "c" * 64,
    }


def _http_json(url: str, *, method: str = "GET", body: dict | None = None):
    headers = {}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


# ---------------------------------------------------------------------------
# 1. Sleep Compiler: SGLang Shared-Basis FP32 Export + Auto-Warmstart Low-Data Package
# ---------------------------------------------------------------------------


def test_sleep_compiler_exports_sglang_shared_basis_and_auto_warmstarts_low_data_package(
    tmp_path: Path,
) -> None:
    domain = tmp_path / "domains" / "software-engineering"
    pkgs = ("lang-python", "net-http-tls", "dev-git", "low-data-pkg", "single-ep-pkg")
    for pkg in pkgs:
        pdir = domain / "packages" / pkg
        pdir.mkdir(parents=True)
        (pdir / "SKILL.md").write_text(f"# {pkg}\n", encoding="utf-8")

    # Full LFM3 fused + unfused target layers matching `ADAPTER_MODULES`.
    hidden, inter, heads, kv_heads, head_dim = 16, 24, 4, 2, 4
    layers = {
        "port.hf.model.layers.0.self_attn.q_proj": (heads * head_dim, hidden),
        "port.hf.model.layers.0.self_attn.k_proj": (kv_heads * head_dim, hidden),
        "port.hf.model.layers.0.self_attn.v_proj": (kv_heads * head_dim, hidden),
        "port.hf.model.layers.0.self_attn.o_proj": (hidden, heads * head_dim),
        "port.hf.model.layers.0.feed_forward.w1": (inter, hidden),
        "port.hf.model.layers.0.feed_forward.w3": (inter, hidden),
        "port.hf.model.layers.0.feed_forward.w2": (hidden, inter),
        "port.hf.model.layers.1.conv.in_proj": (3 * hidden, hidden),
        "port.hf.model.layers.1.conv.out_proj": (hidden, hidden),
    }

    torch.manual_seed(13)
    true_rank = 3
    identity = _fake_identity()
    shared_u = {}
    shared_v = {}
    for name, (d_out, d_in) in layers.items():
        u, _ = torch.linalg.qr(torch.randn(d_out, true_rank))
        v, _ = torch.linalg.qr(torch.randn(d_in, true_rank))
        shared_u[name] = u.float()
        shared_v[name] = v.float()

    # Create 3 trained `.nnt` package releases sharing this LFM3 basis.
    pkg_deltas: dict[str, dict[str, torch.Tensor]] = {}
    for idx, pkg in enumerate(("lang-python", "net-http-tls", "dev-git")):
        fdir = tmp_path / f"factors_{pkg}"
        fdir.mkdir(parents=True)
        tensors = {}
        pkg_deltas[pkg] = {}
        for name in layers:
            core = torch.randn(true_rank, true_rank) * (0.7 + 0.15 * idx)
            u_c, s_c, vh_c = torch.linalg.svd(core, full_matrices=False)
            rs = s_c.sqrt()
            b_t = ((shared_u[name] @ u_c) * rs[None, :]).contiguous()
            a_t = (rs[:, None] * (vh_c @ shared_v[name].T)).contiguous()
            tensors[f"lora_A.{name}"] = a_t
            tensors[f"lora_B.{name}"] = b_t
            pkg_deltas[pkg][name] = b_t @ a_t
        torch.save({"tensors": tensors}, fdir / "lora_factors.pt")
        sleep_compiler.export_lora_factors_to_weight_release(
            factors_dir=fdir,
            weights_dir=domain / "packages" / pkg / ".natlang" / "weights",
            package_id=pkg,
            domain="software-engineering",
            base_native_identity=identity,
            lora_rank=true_rank,
            lora_alpha=float(true_rank),
            trained_episode_count=12,
        )

    # Create an evolve run with 3 verified episodes for `low-data-pkg` (>= 2 and < 10)
    # and 1 verified episode for `single-ep-pkg` (< 2 -> must NOT be auto-warmstarted).
    run_dir = tmp_path / "runs" / "evolve-low-data"
    conv_dir = run_dir / "converted"
    conv_dir.mkdir(parents=True)
    exec_rows = []
    for i in range(3):
        exec_rows.append({
            "schema": "natlang.rollout/1",
            "episode_id": f"low_ep_{i}",
            "task_id": f"low_task_{i}",
            "source_group": f"low_grp_{i}",
            "domain": "software-engineering",
            "split": "train",
            "passed": True,
            "reward": 1.0,
            "mounted_packages": ["low-data-pkg"],
            "turns": [{"turn_index": 0, "messages": [{"role": "user", "content": "fix"}], "target": {"role": "assistant", "content": "done"}}],
        })
    exec_rows.append({
        "schema": "natlang.rollout/1",
        "episode_id": "single_ep_0",
        "task_id": "single_task_0",
        "source_group": "single_grp_0",
        "domain": "software-engineering",
        "split": "train",
        "passed": True,
        "reward": 1.0,
        "mounted_packages": ["single-ep-pkg"],
        "turns": [{"turn_index": 0, "messages": [{"role": "user", "content": "fix"}], "target": {"role": "assistant", "content": "done"}}],
    })
    (conv_dir / "executor_rollouts.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in exec_rows),
        encoding="utf-8",
    )

    report = sleep_compiler.run_sleep_compile(
        domain_root=domain,
        run_dirs=[run_dir],
        manifest_paths=[],
        min_package_episodes=10,
        run_consolidate=False,
        refresh_hkb=False,
        meta_bank_rank=true_rank,
    )

    # 1. Verify SGLang FP32 shared-basis safetensors exported alongside meta_bank.pt.
    meta_dir = domain / ".natlang" / "meta-bank"
    sb_path = meta_dir / "shared_basis_fp32.safetensors"
    assert sb_path.is_file()
    assert report["meta_bank"]["built"] is True
    assert report["meta_bank"]["shared_basis_safetensors"] == "shared_basis_fp32.safetensors"
    assert Path(report["meta_bank"]["shared_basis_path"]) == sb_path.resolve()

    sb_meta = read_sglang_shared_basis_metadata(sb_path)
    loaded_uv = load_file(str(sb_path))
    assert "layers.0.qkv_proj.U" in loaded_uv and "layers.0.qkv_proj.V" in loaded_uv
    assert "layers.0.gate_up_proj.U" in loaded_uv and "layers.0.gate_up_proj.V" in loaded_uv
    assert "layers.0.o_proj.U" in loaded_uv and "layers.0.w2.U" in loaded_uv
    assert "layers.1.in_proj.U" in loaded_uv and "layers.1.out_proj.U" in loaded_uv
    assert tuple(loaded_uv["layers.0.qkv_proj.U"].shape) == ((heads + 2 * kv_heads) * head_dim, 3 * true_rank)
    assert tuple(loaded_uv["layers.0.gate_up_proj.U"].shape) == (2 * inter, 2 * true_rank)
    assert sb_meta["basis_content_sha256"] == report["meta_bank"]["shared_basis_content_sha256"]

    # 2. Verify per-package compact [R, R] C-cores exported & match exact SGLang algebra ((x @ V) @ C^T) @ U^T.
    for pkg in ("lang-python", "net-http-tls", "dev-git"):
        core_path = domain / "packages" / pkg / ".natlang" / "weights" / "shared_basis_core.pt"
        assert core_path.is_file()
        assert pkg in report["meta_bank"]["shared_basis_cores"]
        core_blob = torch.load(str(core_path), map_location="cpu", weights_only=True)
        assert core_blob["schema"] == "natlang.shared-basis-core/1"
        assert core_blob["basis_content_sha256"] == sb_meta["basis_content_sha256"]
        assert "layers.0.qkv_proj.C" in core_blob["packed_cores"]
        x = torch.randn(4, hidden, dtype=torch.float32)
        u_qkv = loaded_uv["layers.0.qkv_proj.U"]
        v_qkv = loaded_uv["layers.0.qkv_proj.V"]
        c_qkv = core_blob["packed_cores"]["layers.0.qkv_proj.C"]
        actual = ((x @ v_qkv) @ c_qkv.T) @ u_qkv.T
        expected = torch.cat([
            x @ pkg_deltas[pkg]["port.hf.model.layers.0.self_attn.q_proj"].T,
            x @ pkg_deltas[pkg]["port.hf.model.layers.0.self_attn.k_proj"].T,
            x @ pkg_deltas[pkg]["port.hf.model.layers.0.self_attn.v_proj"].T,
        ], dim=-1)
        assert torch.allclose(actual, expected, atol=1e-4)

    # 3. Verify `low-data-pkg` (3 episodes) was auto-warmstarted into a real servable `.nnt` release + C-core!
    warmed_ids = [w["package_id"] for w in report["low_dof_warm_started"]]
    assert warmed_ids == ["low-data-pkg"]
    low_wdir = domain / "packages" / "low-data-pkg" / ".natlang" / "weights"
    assert (low_wdir / "manifest.json").is_file()
    assert (low_wdir / "result.json").is_file()
    assert (low_wdir / "shared_basis_core.pt").is_file()
    nnts = list((low_wdir / "artifacts").glob("nnt1_*.nnt"))
    assert len(nnts) == 1
    sleep_state = json.loads((low_wdir / "sleep_state.json").read_text(encoding="utf-8"))
    assert sleep_state["source"] == "meta_bank_low_dof"
    assert sleep_state["trained_episode_count"] == 3

    # `single-ep-pkg` (1 episode < 2) must NOT be warmstarted.
    assert not (domain / "packages" / "single-ep-pkg" / ".natlang" / "weights" / "manifest.json").exists()


def test_sleep_compiler_tokenize_package_jsonl_to_chains_matches_exp0_sft(tmp_path: Path) -> None:
    """Verify `_tokenize_package_jsonl_to_chains` builds valid `exp0_sft.chains_of` episode dicts and pickle bundle."""
    _tiny_lfm3_engine(tmp_path)
    base_dir = tmp_path / "base"
    dataset_path = tmp_path / "package_train_episodes.jsonl"
    rows = [
        {
            "schema": "natlang.rollout/1",
            "episode_id": "ep_1",
            "task_id": "task_py_1",
            "package_id": "lang-python",
            "run_dir": "/tmp/run-batch-1",
            "split": "train",
            "passed": True,
            "turns": [
                {
                    "turn_index": 0,
                    "invocation_id": "inv_0",
                    "messages": [
                        {"role": "system", "content": "t10 t11"},
                        {"role": "user", "content": "Check x."},
                    ],
                    "target": {"role": "assistant", "content": "Double y."},
                },
                {
                    "turn_index": 1,
                    "invocation_id": "inv_0",
                    "messages": [
                        {"role": "system", "content": "t10 t11"},
                        {"role": "user", "content": "Check x."},
                        {"role": "assistant", "content": "Double y."},
                        {"role": "user", "content": "t12"},
                    ],
                    "target": {"role": "assistant", "content": "t13"},
                },
            ],
        },
        {
            "schema": "natlang.rollout/1",
            "episode_id": "ep_2",
            "task_id": "task_py_2",
            "package_id": "lang-python",
            "split": "train",
            "passed": True,
            "turns": [
                {
                    "turn_index": 0,
                    "messages": [{"role": "user", "content": "t14 t15"}],
                    "target": {"role": "assistant", "content": "t16"},
                },
            ],
        },
    ]
    dataset_path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")

    chains_out = tmp_path / "chains_train.pkl"
    tok_summary = sleep_compiler._tokenize_package_jsonl_to_chains(
        dataset_path=dataset_path,
        chains_out=chains_out,
        base_model=str(base_dir),
        max_len=1024,
    )
    assert tok_summary["episodes_tokenized"] == 2
    assert tok_summary["chains"] >= 2
    assert chains_out.is_file()

    loaded_chains = exp0_sft.load_chains(chains_out)
    assert len(loaded_chains) == tok_summary["chains"]
    tasks = {c["task"] for c in loaded_chains}
    assert tasks == {"task_py_1", "task_py_2"}
    for chain in loaded_chains:
        assert len(chain["ids"]) > 0
        assert len(chain["segs"]) >= 1
        assert isinstance(chain["round"], str) and chain["round"]


# ---------------------------------------------------------------------------
# 2. Auto-Discovery: Meta-Bank Shared-Basis -> `--sglang-shared-basis` + Rollout Log + PosMem Engine
# ---------------------------------------------------------------------------


def test_launch_evolve_auto_discovers_shared_basis_and_t3_rollout_log(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    domain = tmp_path / "domains" / "software-engineering"
    (domain / ".natlang" / "meta-bank").mkdir(parents=True)
    (domain / ".natlang" / "hkb").mkdir(parents=True)
    (domain / ".natlang" / "t3").mkdir(parents=True)
    sb_file = domain / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
    sb_file.write_bytes(b"fake-shared-basis")
    hkb_file = domain / ".natlang" / "hkb" / "hkb_overlay.sqlite"
    hkb_file.write_bytes(b"fake-hkb")
    t3_file = domain / ".natlang" / "t3" / "best-compiler-state.pt"
    t3_file.write_bytes(b"fake-t3")
    ckpt = tmp_path / "ckpt.pt"
    ckpt.write_bytes(b"fake-ckpt")
    base = tmp_path / "base"
    base.mkdir()

    monkeypatch.setenv("NATLANG_DATA_NVME", str(tmp_path / "empty_nvme"))

    discovered = launch_evolve_local_adapted.auto_discover_adaptation_artifacts(domain, ckpt)
    assert discovered["sglang_shared_basis"] == sb_file.resolve()
    assert discovered["t3_kb_rollout_log"] == (domain / ".natlang" / "hkb" / "variational_rollouts.jsonl").resolve()

    parser = launch_evolve_local_adapted.build_parser()
    base_argv = [
        "--domain-dir", str(domain),
        "--tasks", str(tmp_path / "tasks.jsonl"),
        "--out-dir", str(tmp_path / "out"),
        "--checkpoint", str(ckpt),
        "--checkpoint-sha256", "a" * 64,
        "--base", str(base),
    ]
    args = parser.parse_args(base_argv)
    launch_evolve_local_adapted.apply_auto_discovery(args)
    actor_cmd = launch_evolve_local_adapted.build_actor_command(args, tmp_path / "store")

    assert actor_cmd[actor_cmd.index("--engine") + 1] == "sglang"
    assert "--sglang-shared-basis" in actor_cmd
    assert actor_cmd[actor_cmd.index("--sglang-shared-basis") + 1] == str(sb_file.resolve())
    assert "--t3-kb-rollout-log" in actor_cmd
    assert actor_cmd[actor_cmd.index("--t3-kb-rollout-log") + 1] == str(
        (domain / ".natlang" / "hkb" / "variational_rollouts.jsonl").resolve()
    )

    # `--no-shared-basis` opts out cleanly.
    args_opt = parser.parse_args([*base_argv, "--no-shared-basis"])
    launch_evolve_local_adapted.apply_auto_discovery(args_opt)
    actor_opt = launch_evolve_local_adapted.build_actor_command(args_opt, tmp_path / "store")
    assert "--sglang-shared-basis" not in actor_opt


def test_serve_native_checkpoint_wires_sglang_position_memory_launch_and_bind(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify `launch_sglang` forwards `--natlang-position-memory-*` CLI flags and binds Position-Memory
    metadata into `engine.bind_sglang` when the fork advertises `NATLANG_POSITION_MEMORY`."""
    from types import SimpleNamespace

    pm_dir = tmp_path / "posmem"
    pm_dir.mkdir(parents=True)
    (pm_dir / "position-memory.pt").write_bytes(b"pm")

    export_dir = tmp_path / "sglang-hf"
    export_dir.mkdir(parents=True)
    (export_dir / "config.json").write_text(
        json.dumps({
            "hidden_size": 64,
            "num_attention_heads": 4,
            "num_key_value_heads": 2,
            "head_dim": 16,
            "num_hidden_layers": 2,
            "layer_types": ["full_attention", "full_attention"],
        }),
        encoding="utf-8",
    )

    ckpt = tmp_path / "ckpt.pt"
    ckpt.write_bytes(b"ckpt")
    parser = serve_native_checkpoint.build_parser()
    args = parser.parse_args([
        "--checkpoint", str(ckpt),
        "--checkpoint-sha256", "a" * 64,
        "--engine", "sglang",
        "--sglang-context", "1024",
        "--sglang-max-total-tokens", "2048",
        "--sglang-mem-fraction", "0.5",
        "--hf-export-dir", str(export_dir),
        "--position-memory-dir", str(pm_dir),
        "--position-memory-scope", "pkg:lang-python",
        "--position-memory-top-k", "12",
        "--position-memory-threshold", "0.35",
    ])

    captured: dict[str, object] = {}

    class _DummyEngine:
        model_config = {"native_linear_precision": "ieee", "native_shared_execution": "source-v1"}
        shared_model = object()
        tokenizer = object()
        role_tokens = {}
        checkpoint_sha256 = "a" * 64
        context = 4096
        sglang_tool_grammar = False

        def bind_sglang(self, url, **kwargs):
            captured["bind_url"] = url
            captured["bind_kwargs"] = kwargs

    fake_source = {
        "commit": "abc123",
        "declared_commit": "abc123",
        "matches_declared": True,
        "dirty": False,
        "package": str(tmp_path / "sglang" / "__init__.py"),
        "python": sys.executable,
        "hybrid_swa_kv": False,
        "track_input_end": True,
        "native_state_files": True,
        "speculative_ngram": False,
        "fp8_weights": False,
        "grammar_prefix": False,
        "shared_graph_wrappers": True,
        "shared_basis_bca": True,
        "position_memory": True,
    }
    monkeypatch.setattr(serve_native_checkpoint, "attest_sglang_source", lambda *a, **kw: dict(fake_source))
    monkeypatch.setattr(serve_native_checkpoint, "start_sglang", lambda cmd, env, url: captured.update({"cmd": cmd, "env": env}) or SimpleNamespace(pid=1))
    monkeypatch.setattr(serve_native_checkpoint, "supervise_sglang", lambda proc: None)
    monkeypatch.setattr("natlang_neuralese.export.native_hf.export_loaded", lambda *a, **kw: {"schema": "test"})

    serve_native_checkpoint.launch_sglang(_DummyEngine(), args, ckpt)

    cmd = captured["cmd"]
    assert isinstance(cmd, list)
    assert "--natlang-position-memory-dir" in cmd and str(pm_dir.resolve()) in cmd
    assert "--natlang-position-memory-scope" in cmd and "pkg:lang-python" in cmd
    assert "--natlang-position-memory-top-k" in cmd and "12" in cmd
    assert "--natlang-position-memory-threshold" in cmd and "0.35" in cmd

    bkw = captured["bind_kwargs"]
    assert isinstance(bkw, dict)
    assert bkw["position_memory_dir"] == pm_dir
    assert bkw["position_memory_scope"] == "pkg:lang-python"
    assert bkw["position_memory_top_k"] == 12
    assert bkw["position_memory_threshold"] == 0.35
    assert bkw["position_memory_active"] is True
    assert bkw["fork"]["position_memory"] is True


# ---------------------------------------------------------------------------
# 3. Producers #1 & #2: T3 Rollout Logger + Seesaw Variational & Inkling Trace Exporters
# ---------------------------------------------------------------------------


def test_t3_server_logs_variational_rollouts_consumed_by_train_kb_only_rl(tmp_path: Path) -> None:
    engine = _tiny_lfm3_engine(tmp_path)
    header = "You are inside this call: f(x: string): string\n\nInstructions:\nCheck x."
    messages = [{"role": "system", "content": "t10 t11"}, {"role": "user", "content": header}]
    init_id = init_header_state(engine, messages, [], header)
    init_block = engine.store.get_native_state(init_id).block
    targets = tuple(sorted(target_parameters(engine.shared_model)))
    cfg = CompiledSiteConfig(
        layout=tuple(state_layout(init_block)),
        targets=targets,
        rank=2,
        num_slots=4,
        value_dim=16,
        key_dim=8,
        num_heads=2,
        adapter_inner_rank=1,
        variational_kb=True,
    )
    torch.manual_seed(19)
    head = CompiledSiteHead(cfg)
    basis = create_learned_compiler_basis(engine, targets, cfg.rank)
    basis_id, adapter_id = basis.save_artifact(engine)
    basis.basis_id, basis.adapter_id = basis_id, adapter_id
    state_path = tmp_path / "t2-state.pt"
    emb_dim = int(engine.shared_model.port.embedding_weight.shape[-1])
    writer = LiveExperienceWriter(emb_dim, value_dim=16, key_dim=8, num_heads=2, hidden_dim=16, variational=True)
    torch.save({
        "config": cfg.to_dict(),
        "head": head.state_dict(),
        "basis": basis.state_dict(),
        "learn_basis": True,
        "adapter_id": adapter_id,
        "writer_backend": "embed",
        "writer": writer.state_dict(),
    }, state_path)

    kb_path = tmp_path / "hkb_overlay.sqlite"
    admission = HeldAdmission(
        known=frozenset({"train_t1", "train_t2"}),
        excluded=frozenset({"held_secret_task"}),
    )
    with torch.no_grad():
        q_base = torch.nn.functional.normalize(
            writer.encode_query_texts(engine, [header])[0].detach().float().cpu(), dim=-1
        )
        alt_dir = torch.zeros_like(q_base)
        alt_dir[(int(q_base.abs().argmin().item()))] = 0.25
        k1 = torch.nn.functional.normalize(q_base, dim=-1)
        k2 = torch.nn.functional.normalize(q_base + alt_dir, dim=-1)
    with ScopedExperienceKB(kb_path, admission=admission, key_dim=8, value_dim=16) as kb:
        kb.add_many([
            ExperienceEntry(
                record_id="kb_entry_1",
                scope="pkg:lang-python",
                key=k1,
                value=torch.randn(16),
                text="Use pool.starmap for tuple arguments.",
                task_ids=("train_t1",),
            ),
            ExperienceEntry(
                record_id="kb_entry_2",
                scope="pkg:lang-python",
                key=k2,
                value=torch.randn(16),
                text="Pin virtualenv python binary explicitly.",
                task_ids=("train_t2",),
            ),
        ])

    rollout_log = tmp_path / "variational_rollouts.jsonl"
    kb_ro = ScopedExperienceKB(kb_path, admission=admission, key_dim=8, value_dim=16, readonly=True)
    service = CompiledSiteService.from_t2_state(
        state_path=state_path,
        engine=engine,
        release_root=tmp_path / "t3-releases",
        policy_sha="a" * 64,
        device="cpu",
        scoped_kb=kb_ro,
        kb_rollout_log=rollout_log,
    )
    server = make_http_server(service, host="127.0.0.1", port=0)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        # Compile site with KB retrieval (both passing and failing episodes -> non-zero GRPO spread)
        status1, resp1 = _http_json(
            f"http://127.0.0.1:{port}/v1/natlang/compile-site",
            method="POST",
            body={
                "site_id": "site_py",
                "header": header,
                "messages": messages,
                "scopes": ["pkg:lang-python"],
                "max_kb_slots": 1,
                "task_id": "train_t1",
                "group": "grp_shared",
                "rollout_id": "ep_pass",
            },
        )
        assert status1 == 200
        assert resp1["kbHits"] >= 1
        assert resp1["rolloutId"] == "ep_pass"

        st_out1, out1 = _http_json(
            f"http://127.0.0.1:{port}/v1/natlang/compile-site/outcome",
            method="POST",
            body={"rollout_id": "ep_pass", "reward": 1.0, "passed": True, "task_id": "train_t1", "group": "grp_shared"},
        )
        assert st_out1 == 200 and out1["logged"] >= 1

        status2, resp2 = _http_json(
            f"http://127.0.0.1:{port}/v1/natlang/compile-site",
            method="POST",
            body={
                "site_id": "site_py",
                "header": header,
                "messages": messages,
                "scopes": ["pkg:lang-python"],
                "max_kb_slots": 1,
                "task_id": "train_t2",
                "group": "grp_shared",
                "rollout_id": "ep_fail",
            },
        )
        assert status2 == 200
        st_out2, out2 = _http_json(
            f"http://127.0.0.1:{port}/v1/natlang/compile-site/outcome",
            method="POST",
            body={"rollout_id": "ep_fail", "reward": 0.0, "passed": False, "task_id": "train_t2", "group": "grp_shared"},
        )
        assert st_out2 == 200 and out2["logged"] >= 1

        # Fail-closed check: held task outcome MUST be rejected with HTTP 400!
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            _http_json(
                f"http://127.0.0.1:{port}/v1/natlang/compile-site/outcome",
                method="POST",
                body={"rollout_id": "ep_pass", "reward": 1.0, "task_id": "held_secret_task", "group": "held_secret_task"},
            )
        assert exc_info.value.code == 400
    finally:
        server.shutdown()
        server.server_close()
        service.close()
        kb_ro.close()

    # Verify logged JSONL schema AND feed directly into `train_kb_only_rl.run_kb_only_forward_grpo`!
    logged_rows = [json.loads(line) for line in rollout_log.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(logged_rows) >= 2
    for row in logged_rows:
        assert row["split"] == "student_train"
        assert isinstance(row["candidate_keys"], list) and len(row["candidate_keys"]) == 2
        assert isinstance(row["retrieved_indices"], list) and len(row["retrieved_indices"]) == 1
        assert isinstance(row["entry_ids"], list) and len(row["entry_ids"]) >= 1
        assert row["task_id"] != "held_secret_task"

    with ScopedExperienceKB(kb_path, admission=admission, key_dim=8, value_dim=16) as kb_rw:
        rl_summary = train_kb_only_rl.run_kb_only_forward_grpo(
            kb_rw,
            logged_rows,
            steps_per_entry=2,
            train_retrieval=True,
        )
        assert rl_summary["entries_updated"] >= 1
        assert rl_summary["outcomes_recorded"] >= 2


def test_evolve_seesaw_driver_exports_both_variational_rollouts_and_inkling_traces_fail_closed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    domain = tmp_path / "domains" / "software-engineering"
    hkb_dir = domain / ".natlang" / "hkb"
    hkb_dir.mkdir(parents=True)
    t3_dir = domain / ".natlang" / "t3"
    t3_dir.mkdir(parents=True)
    (t3_dir / "best-compiler-state.pt").write_bytes(b"t2-state")

    # Fake HF_HOME LFM3 snapshot to verify zero-hardcoded-path `lfm_base` auto-discovery!
    fake_hf_home = tmp_path / "hf_home"
    fake_snap = fake_hf_home / "hub" / "models--LiquidAI--LFM3-1.7B" / "snapshots" / "snap_test_001"
    fake_snap.mkdir(parents=True)
    (fake_snap / "config.json").write_text('{"model_type":"lfm3"}\n', encoding="utf-8")
    monkeypatch.setenv("HF_HOME", str(fake_hf_home))
    monkeypatch.delenv("HF_HUB_CACHE", raising=False)
    monkeypatch.setenv("NATLANG_DATA_NVME", str(tmp_path / "empty_nvme"))

    # Build a real HKB overlay SQLite DB with deterministic encoder vectors.
    kb_path = hkb_dir / "hkb_overlay.sqlite"
    enc = default_deterministic_text_encoder(key_dim=16, value_dim=32)
    adm = HeldAdmission(known=frozenset({"task_a", "task_b", "task_c"}), excluded=frozenset({"held_task_x"}))
    k1, v1, _ = enc("Use pool.starmap for tuple arguments in Python multiprocessing.")
    k2, v2, _ = enc("Verify TLS CA bundle path with REQUESTS_CA_BUNDLE.")
    with ScopedExperienceKB(kb_path, admission=adm, key_dim=16, value_dim=32) as kb:
        kb.add_many([
            ExperienceEntry(
                record_id="kb_py_1",
                scope="pkg:lang-python",
                key=k1,
                value=v1,
                text="Use pool.starmap for tuple arguments in Python multiprocessing.",
                task_ids=("task_a",),
            ),
            ExperienceEntry(
                record_id="kb_tls_1",
                scope="pkg:net-http-tls",
                key=k2,
                value=v2,
                text="Verify TLS CA bundle path with REQUESTS_CA_BUNDLE.",
                task_ids=("task_b",),
            ),
        ])

    # Build an evolve run directory with passing, failing, and HELD rows.
    run_dir = tmp_path / "run_evolve_1"
    exp_dir = run_dir / "exports"
    exp_dir.mkdir(parents=True)
    excl_file = tmp_path / "exclusions.json"
    excl_file.write_text(json.dumps({"excludedIds": ["held_task_x", "held_grp_x"]}), encoding="utf-8")

    (exp_dir / "kb_curation_episodes.jsonl").write_text(
        "\n".join([
            json.dumps({
                "recordId": "kb_py_1",
                "scope": "pkg:lang-python",
                "action": "ADD",
                "observedLift": 0.6,
                "split": "train",
                "taskId": "task_a",
                "sourceGroup": "grp_a",
                "text": "Use pool.starmap for tuple arguments in Python multiprocessing.",
            }),
            json.dumps({
                "recordId": "kb_held_bad",
                "scope": "pkg:lang-python",
                "action": "ADD",
                "observedLift": 0.9,
                "split": "train",
                "taskId": "held_task_x",
                "sourceGroup": "held_grp_x",
                "text": "LEAKED HELD LESSON MUST NEVER APPEAR.",
            }),
        ]) + "\n",
        encoding="utf-8",
    )
    (exp_dir / "executor_trajectories.jsonl").write_text(
        "\n".join([
            json.dumps({
                "attemptId": "att_1",
                "taskId": "task_a",
                "sourceGroup": "grp_a",
                "split": "train",
                "passed": True,
                "reward": 1.0,
                "mountedPackages": ["lang-python"],
                "retrievedKbIds": ["kb_py_1", "kb_tls_1"],
                "appliedKbIds": ["kb_py_1"],
                "prompt": "Fix multiprocessing tuple unpack error in worker.py",
                "summary": "Replaced pool.map with pool.starmap.",
            }),
            json.dumps({
                "attemptId": "att_2",
                "taskId": "task_c",
                "sourceGroup": "grp_c",
                "split": "train",
                "passed": False,
                "reward": 0.0,
                "mountedPackages": ["lang-python"],
                "retrievedKbIds": ["kb_py_1", "kb_tls_1"],
                "appliedKbIds": ["kb_py_1"],
                "prompt": "Fix async gather timeout in worker.py",
                "summary": "Timed out during pytest.",
            }),
            json.dumps({
                "attemptId": "att_held",
                "taskId": "held_task_x",
                "sourceGroup": "held_grp_x",
                "split": "train",
                "passed": True,
                "reward": 1.0,
                "mountedPackages": ["lang-python"],
                "retrievedKbIds": ["kb_py_1"],
                "appliedKbIds": ["kb_py_1"],
                "prompt": "Held secret task prompt",
                "summary": "Held secret answer",
            }),
        ]) + "\n",
        encoding="utf-8",
    )

    work_dir = tmp_path / "seesaw_work"
    work_dir.mkdir(parents=True)
    ckpt = tmp_path / "ckpt.pt"
    ckpt.write_bytes(b"ckpt")

    parser = evolve_seesaw_driver.build_parser()
    args = parser.parse_args([
        "--run-dir", str(run_dir),
        "--domain-dir", str(domain),
        "--work-dir", str(work_dir),
        "--checkpoint", str(ckpt),
        "--exclusions", str(excl_file),
        "--dry-run",
    ])
    plan = evolve_seesaw_driver.build_seesaw_plan(
        args=args,
        work_dir=work_dir,
        data_dir=work_dir / "data",
        data_summary={"sources": 2, "consumers": 2, "held": 1},
        hkb_root=tmp_path / "hkb_repo",
    )

    # All 3 phases MUST be scheduled with ZERO silent skips!
    assert [c["phase"] for c in plan["commands"]] == [
        "A_posmem_seesaw",
        "B_variational_kb_rl",
        "C_inkling_kb_steering",
    ]
    assert plan["skipped_phases"] == []
    assert plan["discovered_inputs"]["lfm_base"] == str(fake_snap.resolve())

    # Verify synthesized variational_rollouts.jsonl is fail-closed AND accepted by train_kb_only_rl.py!
    roll_path = work_dir / "variational_rollouts.jsonl"
    assert roll_path.is_file()
    roll_rows = [json.loads(line) for line in roll_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(roll_rows) == 2
    assert all(r["split"] == "student_train" for r in roll_rows)
    assert all(r["task_id"] != "held_task_x" for r in roll_rows)
    with ScopedExperienceKB(kb_path, admission=adm, key_dim=16, value_dim=32) as kb_rw:
        rl_res = train_kb_only_rl.run_kb_only_forward_grpo(kb_rw, roll_rows, steps_per_entry=2, train_retrieval=True)
        assert rl_res["entries_updated"] >= 1

    # Verify synthesized inkling_steering_traces.jsonl is fail-closed AND accepted by train_inkling_kb_encoder.py!
    traces_path = work_dir / "inkling_steering_traces.jsonl"
    assert traces_path.is_file()
    trace_rows = [json.loads(line) for line in traces_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(trace_rows) == 1
    row = trace_rows[0]
    assert row["task_id"] == "task_a"
    assert "LEAKED HELD LESSON" not in json.dumps(row)
    assert row["header"] in "\n".join(m["content"] for m in row["messages"])
    msgs = train_inkling_kb_encoder.format_kb_encoding_messages(row, require_privileged=True)
    assert len(msgs) == 2 and "pool.starmap" in msgs[1]["content"]
    q_txt = train_inkling_kb_encoder.extract_consumer_query_text(row)
    assert q_txt


# ---------------------------------------------------------------------------
# 4. Producer #3: Decision Rows Harvester + `exp0_sft.py` Auto-Discovery Beside `--chains`
# ---------------------------------------------------------------------------


def test_build_sft_chains_exports_decision_rows_and_exp0_sft_discovers_beside_chains(
    tmp_path: Path,
) -> None:
    run_dir = tmp_path / "run_batch"
    exp_dir = run_dir / "exports"
    exp_dir.mkdir(parents=True)

    kb_rows = [
        {
            "recordId": f"kb_{i}",
            "scope": "pkg:lang-python",
            "action": "ADD" if i % 2 == 0 else "RETIRE",
            "observedLift": 0.4 if i % 2 == 0 else -0.3,
            "uses": 3,
            "split": "train",
            "taskId": f"train_kb_{i}",
            "sourceGroup": f"grp_kb_{i}",
            "text": f"Lesson text number {i} about python tooling.",
        }
        for i in range(4)
    ]
    kb_rows.append({
        "recordId": "kb_held",
        "scope": "pkg:lang-python",
        "action": "ADD",
        "observedLift": 1.0,
        "split": "train",
        "taskId": "held_task_99",
        "sourceGroup": "held_grp_99",
        "text": "Held lesson must be dropped.",
    })
    (exp_dir / "kb_curation_episodes.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in kb_rows),
        encoding="utf-8",
    )

    adapt_rows = [
        {
            "split": "train",
            "domain": "software-engineering",
            "taskId": f"train_adapt_{i}",
            "sourceGroup": f"grp_adapt_{i}",
            "method": "kb",
            "targetComponent": ".natlang/kb/store.json",
            "afterAttemptId": f"after_{i}",
            "beforePassed": False,
            "afterPassed": i % 2 == 0,
            "beforeScore": 0.0,
            "afterScore": 1.0 if i % 2 == 0 else 0.0,
            "admitted": i % 2 == 0,
        }
        for i in range(4)
    ]
    (exp_dir / "adaptation_episodes.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in adapt_rows),
        encoding="utf-8",
    )

    exec_rows = [
        {
            "attemptId": f"exec_{i}",
            "taskId": f"train_exec_{i}",
            "sourceGroup": f"grp_exec_{i}",
            "split": "train",
            "passed": i % 2 == 0,
            "mountedPackages": ["lang-python"],
            "prompt": f"Solve task {i}",
            "verifierSummary": "ok" if i % 2 == 0 else "AssertionError",
        }
        for i in range(4)
    ]
    exec_rows.append({
        "attemptId": "exec_holdout",
        "taskId": "holdout_task_1",
        "sourceGroup": "holdout_grp_1",
        "split": "holdout",
        "passed": True,
        "prompt": "Holdout task",
        "verifierSummary": "ok",
    })
    (exp_dir / "executor_trajectories.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in exec_rows),
        encoding="utf-8",
    )

    # Harvest directly into chains output dir (same path `build_evolve_lfm3_sft_chains.py` writes).
    chains_dir = tmp_path / "chains_bundle"
    chains_dir.mkdir(parents=True)
    chains_pkl = chains_dir / "chains_train.pkl"
    chains_pkl.write_bytes(b"fake-chains")
    decision_out = chains_dir / "decision-rows.jsonl"

    summary = build_evolve_lfm3_sft_chains.harvest_evolve_decision_rows(
        [run_dir],
        excluded={"held_task_99", "held_grp_99"},
        out_path=decision_out,
    )
    assert summary["rows"] == 12
    assert summary["counts"]["kb_curation"] == 4
    assert summary["counts"]["adaptation_admit"] == 4
    assert summary["counts"]["executor_routing"] == 4
    assert summary["counts"]["dropped_excluded"] >= 2

    # Every row MUST pass `train_decision_head._load_decision_rows` validation!
    loaded_rows = train_decision_head._load_decision_rows(decision_out)
    assert len(loaded_rows) == 12
    assert all(r["task_id"] not in {"held_task_99", "holdout_task_1"} for r in loaded_rows)
    assert all(len(r["options"]) == 2 and r["label"] in (0, 1) for r in loaded_rows)

    # Verify `exp0_sft.maybe_train_decision_head_for_checkpoint` finds `decision-rows.jsonl` beside `--chains`
    # even when `ckpt_dir` has NO `decision-rows.jsonl`!
    ckpt_dir = tmp_path / "sft_out"
    ckpt_dir.mkdir(parents=True)
    ckpt_file = ckpt_dir / "checkpoint.pt"
    ckpt_file.write_bytes(b"ckpt")
    base_dir = tmp_path / "base"
    base_dir.mkdir()

    invoked_cmds: list[list[str]] = []
    res = exp0_sft.maybe_train_decision_head_for_checkpoint(
        ckpt_file,
        base_dir,
        chains_path=chains_pkl,
        min_rows=8,
        runner=lambda cmd: invoked_cmds.append(cmd),
    )
    assert res["status"] == "trained"
    assert Path(res["decision_rows"]) == decision_out.resolve()
    assert res["rows"] == 12
    assert len(invoked_cmds) == 1
    assert "--train-jsonl" in invoked_cmds[0]
    assert str(decision_out.resolve()) in invoked_cmds[0]

    # Also verify `convert_evolve_streams.convert_evolve_exports` emits `decision-rows.jsonl`!
    conv_out = tmp_path / "converted_out"
    excl_json = tmp_path / "excl.json"
    excl_json.write_text(json.dumps({"excludedIds": ["held_task_99", "held_grp_99"]}), encoding="utf-8")
    conv_summary = convert_evolve_streams.convert_evolve_exports(
        in_dir=exp_dir,
        out_dir=conv_out,
        manifest_paths=[],
        exclusions_path=excl_json,
    )
    assert (conv_out / "decision-rows.jsonl").is_file()
    assert conv_summary["counts"]["decision_rows"] == 12
