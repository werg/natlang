"""Comprehensive tests for NatLang's Differentiable Lattice Memory adapter over shared `lattice_memory`."""
from __future__ import annotations

import ast
import math
from pathlib import Path
import sys
from types import SimpleNamespace

import pytest
import torch
import torch.nn.functional as F
from tokenizers import Tokenizer
from tokenizers.models import WordLevel
from tokenizers.pre_tokenizers import WhitespaceSplit
from transformers import Lfm2Config, Lfm2ForCausalLM, PreTrainedTokenizerFast

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "training" / "neuralese"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT.parent / "hindsight-kb" / "src"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.model.native_decode_batch import native_step_batch  # noqa: E402
from natlang_neuralese.model.native_model import CHECKPOINT_SCHEMA, load_native_model, model_state  # noqa: E402
from natlang_neuralese.model.shared_state import native_step  # noqa: E402
from natlang_neuralese.serve import load_native_engine  # noqa: E402
from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
    match_embedding_rms_norm,
)
from natlang_neuralese.serve.lattice_memory import (  # noqa: E402
    DEFAULT_DEPTHS,
    DifferentiableLatticeMemory,
    DistributionalLatticeRouter,
    LatticeConfig,
    LatticePCGImplicitSolve,
    LatticePositionKB,
    LayeredLatticeBank,
    LayeredLatticePositionKB,
    SparseLatticeDelta,
    VCycleLatticeMerger,
    apply_sparse_delta,
    build_binomial_table,
    combinatorial_rank,
    combinatorial_unrank,
    compute_sqlite_kb_fingerprint,
    extract_sparse_delta,
    fit_residual_delta,
    ingest_kv_tensors,
    ingest_meta_bank,
    ingest_sqlite_kb,
    is_lattice_stale_for_sqlite,
    kuhn_barycentric_triangulate,
    kuhn_triangulate,
    merge_mass_weighted,
    pack_lattice_coords,
    promote_delta,
    promote_delta_into,
    router_fingerprint,
    solve_pcg_fp32,
    subtract_sparse_delta,
    unpack_lattice_coords,
)
from natlang_neuralese.serve.position_memory import PositionMemoryRuntime  # noqa: E402


# ---------------------------------------------------------------------------
# 1. Shared Library Delegation: Kuhn Triangulation, Pascal Ranking, PCG, Router
# ---------------------------------------------------------------------------


def test_shared_library_kuhn_ranking_pcg_and_router() -> None:
    """Verify NatLang delegates directly to shared `lattice_memory` primitives with exact math."""
    import lattice_memory as shared_lm

    assert kuhn_barycentric_triangulate is shared_lm.kuhn_barycentric_triangulate
    assert DifferentiableLatticeMemory is shared_lm.DifferentiableLatticeMemory
    assert LayeredLatticeBank is shared_lm.LayeredLatticeBank
    assert VCycleLatticeMerger is shared_lm.VCycleLatticeMerger
    assert promote_delta_into is shared_lm.promote_delta_into
    assert DEFAULT_DEPTHS == (1, 2, 4, 8, 16, 32, 64, 128)

    cfg = LatticeConfig(key_dim=32)
    assert cfg.value_dim == 1024
    assert cfg.num_paths_per_head == 2
    assert cfg.overflow_match_threshold == pytest.approx(0.98)
    alphas = cfg.depth_alphas()
    assert len(alphas) == 8 and all(alphas[i] < alphas[i + 1] for i in range(len(alphas) - 1))

    # 1. Exact Pascal combinatorial ranking bijection across dense depths.
    k = 6
    binom = build_binomial_table(4 + k, k)
    for d, expected_cnt in ((1, 6), (2, 21), (4, 126)):
        ranks = torch.arange(expected_cnt, dtype=torch.long)
        coords = combinatorial_unrank(ranks, d, k, binom)
        assert coords.shape == (expected_cnt, k)
        assert (coords >= 0).all() and (coords.sum(dim=-1) == d).all()
        assert torch.equal(combinatorial_rank(coords, d, k, binom), ranks)

    # 2. Exact simplex Kuhn triangulation + pack/unpack round-trip + float64 gradcheck.
    torch.manual_seed(7)
    for depth in (1, 2, 4, 16, 128):
        p = F.softmax(torch.randn(10, 4, dtype=torch.float64), dim=-1)
        p[0] = torch.tensor([1.0, 0.0, 0.0, 0.0], dtype=torch.float64)
        p[1] = torch.full((4,), 0.25, dtype=torch.float64)
        verts, weights = kuhn_barycentric_triangulate(p, depth)
        assert verts.shape == (10, 4, 4)
        assert (verts >= 0).all() and (verts.sum(dim=-1) == depth).all()
        assert torch.allclose(weights.sum(dim=-1), torch.ones(10, dtype=torch.float64), atol=1e-12)
        recon = (weights.unsqueeze(-1) * verts.to(torch.float64)).sum(dim=-2)
        assert torch.allclose(recon, p * float(depth), atol=1e-12)
        packed = pack_lattice_coords(verts, depth_idx=3)
        assert torch.equal(unpack_lattice_coords(packed, 4), verts)

    logits_gc = torch.tensor([[0.82, -0.41, 0.17, 1.23], [-0.63, 0.91, -0.14, -0.52]], dtype=torch.float64, requires_grad=True)
    assert torch.autograd.gradcheck(lambda l: kuhn_triangulate(F.softmax(l, dim=-1), 4)[1], (logits_gc,), eps=1e-6, atol=1e-5)

    # 3. Matrix-free fp32 PCG matches dense solve + 3-stage router modes.
    torch.manual_seed(13)
    num_rows, num_nodes, s_cols, val_dim = 16, 12, 4, 6
    col_idx = torch.randint(0, num_nodes, (num_rows, s_cols), dtype=torch.long)
    w_mat = torch.rand(num_rows, s_cols, dtype=torch.float32) + 0.1
    rhs_v = torch.randn(num_rows, val_dim, dtype=torch.float32)
    node_alphas = torch.linspace(0.01, 0.2, num_nodes, dtype=torch.float32)
    omegas = torch.ones(num_rows, dtype=torch.float32)
    m_pcg = solve_pcg_fp32(col_idx, w_mat, rhs_v, node_alphas, omegas, num_nodes, steps=64, tol=1e-7)
    a_dense = torch.zeros(num_rows, num_nodes, dtype=torch.float32)
    for r in range(num_rows):
        for j in range(s_cols):
            a_dense[r, col_idx[r, j]] += w_mat[r, j]
    m_exact = torch.linalg.solve(a_dense.T @ a_dense + torch.diag(node_alphas), a_dense.T @ rhs_v)
    assert torch.allclose(m_pcg, m_exact, atol=1e-4, rtol=1e-3)

    # 4. 3-stage distributional router (deterministic eval vs stochastic train).
    rcfg = LatticeConfig(key_dim=24, value_dim=12).to_core_config()
    router = DistributionalLatticeRouter(rcfg)
    keys = F.normalize(torch.randn(32, 24), dim=-1)
    router.init_from_keys(keys)
    router.eval()
    hp1 = router.sample_hierarchical_paths(keys, stochastic=False, max_stage=3)
    hp2 = router.sample_hierarchical_paths(keys, stochastic=False, max_stage=3)
    assert torch.equal(hp1.p_coarse, hp2.p_coarse)
    assert torch.equal(hp1.p_mid, hp2.p_mid)
    assert torch.equal(hp1.p_deep, hp2.p_deep)
    router.train()
    hp_tr1 = router.sample_hierarchical_paths(keys, stochastic=True, max_stage=3)
    hp_tr2 = router.sample_hierarchical_paths(keys, stochastic=True, max_stage=3)
    assert not torch.equal(hp_tr1.p_coarse, hp_tr2.p_coarse)


def test_monotone_depth_penalty_pushes_shared_to_shallow_and_residuals_to_deep() -> None:
    """Prove alpha_d = alpha_0 * rho^{log2(d+1)} puts shared signal in shallow d<=4 and conflicts in deep d>=8."""
    torch.manual_seed(2026)
    key_dim, value_dim = 32, 16
    base_k = torch.zeros(key_dim)
    base_k[0] = 1.0
    v_shared = torch.zeros(value_dim)
    v_shared[:8] = 2.0
    keys_cluster, vals_cluster = [], []
    for j in range(4):
        pert = torch.zeros(key_dim)
        pert[1 + j] = 0.08
        keys_cluster.append(F.normalize(base_k + pert, dim=-1))
        v_res = torch.zeros(value_dim)
        v_res[8 + 2 * j : 8 + 2 * (j + 1)] = 3.0 if (j % 2 == 0) else -3.0
        vals_cluster.append(v_shared + v_res)
    k_c = torch.stack(keys_cluster, dim=0)
    v_c = torch.stack(vals_cluster, dim=0)
    k_bg = torch.zeros(12, key_dim)
    k_bg[:, 8:20] = F.normalize(torch.randn(12, 12), dim=-1)
    v_bg = torch.randn(12, value_dim) * 0.5

    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim, alpha_0=1e-3, alpha_rho=2.0)
    lkb = ingest_kv_tensors(torch.cat((k_c, k_bg), dim=0), torch.cat((v_c, v_bg), dim=0), config=cfg)
    ro = lkb.read(k_c)
    assert float(F.cosine_similarity(ro.deep_value, v_c, dim=-1).mean().item()) >= 0.95
    shallow_shared_e = float(ro.shallow_value[:, :8].pow(2).mean().item())
    deep_resid = ro.deep_value - ro.shallow_value
    deep_shared_e = float(deep_resid[:, :8].pow(2).mean().item())
    deep_conflict_e = float(deep_resid[:, 8:].pow(2).mean().item())
    assert shallow_shared_e > deep_shared_e * 2.0
    assert deep_conflict_e > deep_shared_e * 1.5


# ---------------------------------------------------------------------------
# 2. Existing-KB Ingestion (KV, SQLiteKB, meta_bank) + Parity >= 0.95 + OOD 0->0
# ---------------------------------------------------------------------------


def test_kv_ingestion_cosine_parity_and_ood_abstention() -> None:
    """Ingest (K, V) -> >=0.95 cosine parity on exact & noisy queries and exact 0->0 OOD abstention."""
    torch.manual_seed(42)
    n_records, key_dim, value_dim = 128, 48, 24
    k_sub = torch.zeros(n_records, key_dim)
    k_sub[:, :32] = F.normalize(torch.randn(n_records, 32), dim=-1)
    vals = torch.randn(n_records, value_dim)

    lkb = ingest_kv_tensors(k_sub, vals, config=LatticeConfig(key_dim=key_dim, value_dim=value_dim))
    lkb.eval()

    ro_exact = lkb.read(k_sub)
    assert bool(ro_exact.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_exact.deep_value, vals, dim=-1).mean().item()) >= 0.95

    q_noisy = k_sub.clone()
    q_noisy[:, :32] = F.normalize(k_sub[:, :32] + 0.03 * torch.randn(n_records, 32), dim=-1)
    ro_noisy = lkb.read(q_noisy)
    assert float(F.cosine_similarity(ro_noisy.deep_value, vals, dim=-1).mean().item()) >= 0.95

    q_ood = torch.zeros(32, key_dim)
    q_ood[:, 32:] = F.normalize(torch.randn(32, 16), dim=-1)
    ro_ood = lkb.read(q_ood)
    assert not bool(ro_ood.hit_mask.any().item())
    assert float(ro_ood.deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(ro_ood.shallow_value.norm(dim=-1).max().item()) == 0.0
    assert torch.equal(match_embedding_rms_norm(ro_ood.deep_value, target_rms=1.0), torch.zeros_like(ro_ood.deep_value))


def test_sqlite_kb_and_meta_bank_ingestion(tmp_path: Path) -> None:
    """Verify direct ingestion of a real hindsight-kb SQLiteKB and NatLang meta_bank.pt."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB

    torch.manual_seed(99)
    key_dim, value_dim = 32, 16
    keys = F.normalize(torch.randn(48, key_dim), dim=-1)
    vals = torch.randn(48, value_dim)

    sqlite_path = tmp_path / "real_kb.sqlite"
    with SQLiteKB(sqlite_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals[i], scope="alpha" if i < 24 else "beta") for i in range(48)])
        lkb_inst = ingest_sqlite_kb(skb)
        assert set(lkb_inst.scopes) == {"alpha", "beta"}
        assert lkb_inst.num_records == 48

    lkb_path = ingest_sqlite_kb(sqlite_path, scopes="alpha")
    assert lkb_path.scopes == ("alpha",) and lkb_path.num_records == 24
    assert float(F.cosine_similarity(lkb_path.read(keys[:24]).deep_value, vals[:24], dim=-1).mean().item()) >= 0.95

    mb_path = tmp_path / "meta_bank.pt"
    torch.save({"schema": "natlang_meta_bank_v1", "keys": keys, "values": vals, "scopes": ["coding"]}, mb_path)
    lkb_mb = ingest_meta_bank(mb_path)
    assert lkb_mb.scopes == ("coding",)
    assert float(F.cosine_similarity(lkb_mb.read(keys).deep_value, vals, dim=-1).mean().item()) >= 0.95


# ---------------------------------------------------------------------------
# 3. Uncollapsed Slots, Iterative Deepening, Composition, VCycleMerger, Promotion
# ---------------------------------------------------------------------------


def test_iterative_deepening_and_uncollapsed_slots() -> None:
    """Easy low-conflict tokens stay in Tier 0; high uncertainty / conflict escalates to deep tiers."""
    torch.manual_seed(123)
    key_dim, value_dim = 32, 16
    k_easy = torch.zeros(1, key_dim)
    k_easy[0, 0] = 1.0
    v_easy = torch.ones(1, value_dim) * 1.5

    base_dir = torch.zeros(key_dim)
    base_dir[1] = 1.0
    k_conf, v_conf = [], []
    for j in range(4):
        pert = torch.zeros(key_dim)
        pert[2 + j] = 0.05
        k_conf.append(F.normalize(base_dir + pert, dim=-1))
        vv = torch.zeros(value_dim)
        vv[4 * j : 4 * (j + 1)] = 3.0 if (j % 2 == 0) else -3.0
        v_conf.append(vv)
    k_conf_t, v_conf_t = torch.stack(k_conf, dim=0), torch.stack(v_conf, dim=0)
    k_bg = torch.zeros(12, key_dim)
    k_bg[:, 6:16] = F.normalize(torch.randn(12, 10), dim=-1)
    v_bg = torch.randn(12, value_dim)

    lkb = ingest_kv_tensors(
        torch.cat((k_easy, k_conf_t, k_bg), dim=0),
        torch.cat((v_easy, v_conf_t, v_bg), dim=0),
        config=LatticeConfig(key_dim=key_dim, value_dim=value_dim, conflict_tier1_threshold=0.15),
    )
    lkb.eval()

    # 1. Easy low-conflict token with low uncertainty stays in Tier 0 with ZERO deep probes!
    lkb.reset_telemetry()
    ro_easy = lkb.read(k_easy, uncertainty=torch.tensor([-1.0]))
    tel_easy = lkb.telemetry()
    assert bool(ro_easy.hit_mask.all().item())
    assert int(ro_easy.tier_used[0].item()) == 0
    assert tel_easy["tier0_only_frac"] == 1.0
    assert tel_easy["deep_table_probes"] == 0
    assert float(F.cosine_similarity(ro_easy.deep_value, v_easy, dim=-1).item()) >= 0.95

    # 2. High uncertainty forces deep escalation!
    lkb.reset_telemetry()
    ro_unc = lkb.read(k_easy, uncertainty=torch.tensor([1.5]))
    assert int(ro_unc.tier_used[0].item()) >= 1
    assert lkb.telemetry()["deep_table_probes"] > 0

    # 3. Conflicting neighborhood escalates even with low uncertainty and separates all 4 facts!
    lkb.reset_telemetry()
    ro_conf = lkb.read(k_conf_t, uncertainty=torch.full((4,), -1.0))
    assert (ro_conf.tier_used >= 1).any()
    assert float(F.cosine_similarity(ro_conf.deep_value, v_conf_t, dim=-1).mean().item()) >= 0.95
    assert float((ro_conf.deep_value - ro_conf.shallow_value).abs().max().item()) > 1e-2


def test_layered_composition_deltas_unlearning_vcycle_merge_promote_and_exports(tmp_path: Path) -> None:
    """Verify sparse deltas, unlearning, layered composition, VCycleMerger v2, promote_delta, pruning & Matryoshka."""
    torch.manual_seed(321)
    key_dim, value_dim = 32, 16
    keys_all = F.normalize(torch.randn(60, key_dim), dim=-1)
    vals_all = torch.randn(60, value_dim)
    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)

    base_kb = LatticePositionKB(cfg, scopes=("base",))
    base_kb.router.init_from_keys(keys_all)
    base_kb._router_initialized = True
    base_kb.compile_kv_bank(keys_all[:20], vals_all[:20], init_router=False)

    domain_kb = LatticePositionKB(cfg, scopes=("domain",))
    domain_kb.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    domain_kb._router_initialized = True
    domain_kb.compile_kv_bank(keys_all[20:40], vals_all[20:40], init_router=False)

    updated_pkg = LatticePositionKB(cfg, scopes=("base", "pkg"))
    updated_pkg.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    updated_pkg._router_initialized = True
    updated_pkg.compile_kv_bank(
        torch.cat((keys_all[:20], keys_all[40:50]), dim=0),
        torch.cat((vals_all[:20], vals_all[40:50]), dim=0),
        init_router=False,
    )
    pkg_delta = extract_sparse_delta(updated_pkg, base_kb, metadata={"package": "pkg_alpha"})
    assert pkg_delta.num_touched_nodes > 0

    # Save & reload exact sparse delta + apply + exact unlearning.
    delta_path = tmp_path / ".natlang" / "weights" / "lattice_delta.pt"
    pkg_delta.save(delta_path)
    pkg_delta_reloaded = SparseLatticeDelta.load(delta_path)

    applied_kb = apply_sparse_delta(base_kb, pkg_delta_reloaded, inplace=False)
    assert float(F.cosine_similarity(applied_kb.read(keys_all[40:50]).deep_value, vals_all[40:50], dim=-1).mean().item()) >= 0.95

    unlearned_kb = subtract_sparse_delta(applied_kb, pkg_delta_reloaded, inplace=False)
    assert torch.allclose(unlearned_kb.main_state.dense_values, base_kb.main_state.dense_values, atol=1e-4)
    ro_unl_pkg = unlearned_kb.read(keys_all[40:50])
    assert not bool(ro_unl_pkg.hit_mask.any().item())
    assert float(ro_unl_pkg.deep_value.norm(dim=-1).max().item()) == 0.0

    # Mixed-precision sparse delta export (bf16/int8/int4) shrinks size & preserves recall.
    delta_mp_path = tmp_path / ".natlang" / "weights" / "lattice_delta_mixed.pt"
    pkg_delta.save_mixed_precision(delta_mp_path)
    assert delta_mp_path.stat().st_size < delta_path.stat().st_size
    pkg_delta_mp = SparseLatticeDelta.load(delta_mp_path)
    applied_mp = apply_sparse_delta(base_kb, pkg_delta_mp, inplace=False)
    assert float(F.cosine_similarity(applied_mp.read(keys_all[40:50]).deep_value, vals_all[40:50], dim=-1).mean().item()) >= 0.93

    # Non-mutating LayeredLatticePositionKB (delegating to LayeredLatticeBank).
    base_snap = base_kb.main_state.dense_values.clone()
    layered = LayeredLatticePositionKB([base_kb, pkg_delta_reloaded], layer_names=["base", "pkg"])
    ro_lay = layered.read(torch.cat((keys_all[:20], keys_all[40:50]), dim=0))
    ro_app = applied_kb.read(torch.cat((keys_all[:20], keys_all[40:50]), dim=0))
    assert torch.allclose(ro_lay.deep_value, ro_app.deep_value, atol=1e-4)
    assert torch.equal(base_kb.main_state.dense_values, base_snap)

    # Opaque merge via ridge mass-weighted AND VCycleLatticeMerger v2!
    merged_mw = merge_mass_weighted(base_kb, domain_kb)
    assert float(F.cosine_similarity(merged_mw.read(keys_all[:40]).deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.95

    vcycle = VCycleLatticeMerger()
    merged_vc = merge_mass_weighted(base_kb, domain_kb, vcycle_merger=vcycle)
    assert float(F.cosine_similarity(merged_vc.read(keys_all[:40]).deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.95

    # Replay promotion via promote_delta -> promote_delta_into!
    res_delta = fit_residual_delta(base_kb, keys_all[50:60], vals_all[50:60], scopes="session")
    promoted = promote_delta(base_kb, res_delta)
    assert float(F.cosine_similarity(promoted.read(keys_all[:20]).deep_value, vals_all[:20], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(promoted.read(keys_all[50:60]).deep_value, vals_all[50:60], dim=-1).mean().item()) >= 0.95

    # Full depth-graded mixed-precision export & reload.
    full_path = tmp_path / "lattice-kb.pt"
    mp_path = tmp_path / "lattice-kb-mixed.pt"
    merged_mw.save(full_path)
    merged_mw.save_mixed_precision(mp_path)
    assert mp_path.stat().st_size < full_path.stat().st_size
    loaded_mp = LatticePositionKB.load(mp_path)
    assert float(F.cosine_similarity(loaded_mp.read(keys_all[:40]).deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.95

    # Energy pruning + Matryoshka depth truncation (d <= 4).
    pruned_kb, prune_rep = merged_mw.prune_by_energy(target_density=0.5)
    assert prune_rep.surviving_deep_nodes <= prune_rep.original_deep_nodes
    assert float(F.cosine_similarity(pruned_kb.read(keys_all[:40]).deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.90

    mat_kb = merged_mw.export_matryoshka(max_depth=4)
    assert mat_kb.config.dyadic_depths == (1, 2, 4)
    assert mat_kb.main_state.num_populated_deep_nodes == 0
    ro_mat = mat_kb.read(keys_all[:40])
    assert bool(ro_mat.hit_mask.any().item())
    assert int(ro_mat.tier_used.max().item()) == 0


# ---------------------------------------------------------------------------
# 4. End-to-End PositionMemoryRuntime (ON by Default!, HyperLoRA, FWEM, /health)
# ---------------------------------------------------------------------------


def _build_tiny_lfm2(tmp_path: Path):
    base = tmp_path / "base"
    base.mkdir(exist_ok=True)
    config = Lfm2Config(
        vocab_size=64,
        hidden_size=32,
        intermediate_size=64,
        num_hidden_layers=4,
        num_attention_heads=4,
        num_key_value_heads=2,
        layer_types=["conv", "full_attention", "conv", "full_attention"],
        conv_L_cache=4,
        max_position_embeddings=128,
    )
    torch.manual_seed(55)
    Lfm2ForCausalLM(config).save_pretrained(base)
    tokenizer = PreTrainedTokenizerFast(
        tokenizer_object=Tokenizer(WordLevel({f"t{i}": i for i in range(64)}, unk_token="t0")),
        unk_token="t0",
        bos_token="t1",
        eos_token="t2",
        pad_token="t3",
    )
    tokenizer.backend_tokenizer.pre_tokenizer = WhitespaceSplit()
    tokenizer.chat_template = (
        "{% for message in messages %}"
        "{% if message['role'] == 'assistant' and message.get('reasoning_content') and loop.last %}"
        "{{ message['reasoning_content'] }}{% endif %}{{ message['content'] }}{% endfor %}assistant:"
    )
    tokenizer.save_pretrained(base)
    model, _, _, model_cfg = load_native_model(base, dtype=torch.float32, rank=4)
    ckpt = tmp_path / "native.pt"
    torch.save({"schema": CHECKPOINT_SCHEMA, "model_config": model_cfg, **model_state(model)}, ckpt)
    return load_native_engine(str(ckpt), device="cpu", dtype=torch.float32)


def test_position_memory_runtime_lattice_default_on_fwem_deltas_and_health(tmp_path: Path) -> None:
    """End-to-end PositionMemoryRuntime with Lattice ON by default, HyperLoRA, FWEM, deltas & /health."""
    from hindsight_kb.models.position_reader import PositionReader
    from natlang_neuralese.serve.prefix_cache import PrefixCache

    engine = _build_tiny_lfm2(tmp_path)
    engine.prefix_cache = PrefixCache(budget_bytes=64 * 1024 * 1024, block=4)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    torch.manual_seed(77)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=8,
        ffn_lora_upper_layers=2,
    )
    reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.8)
    reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.7)

    ids = torch.tensor([[4, 5, 6, 7]], dtype=torch.long)
    with torch.inference_mode():
        h_in = engine.shared_model.embed(ids)
        q_real = reader.query(h_in).reshape(-1, key_dim)
        extra_k = F.normalize(torch.randn(16, key_dim), dim=-1)
        pkg_k = F.normalize(torch.randn(4, key_dim), dim=-1)
        all_bank_k = torch.cat((q_real, extra_k, pkg_k), dim=0)
        all_bank_v = torch.randn(all_bank_k.shape[0], value_dim)

    lcfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)
    base_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    base_lkb.router.init_from_keys(all_bank_k)
    base_lkb._router_initialized = True
    base_lkb.compile_kv_bank(all_bank_k[:20], all_bank_v[:20], init_router=False)

    pkg_delta = fit_residual_delta(base_lkb, pkg_k, all_bank_v[20:], scopes="agentic", metadata={"package": "pkg_runtime"})
    pkg_delta_path = tmp_path / "pkg_delta.pt"
    pkg_delta.save(pkg_delta_path)

    pm_dir = tmp_path / "pm_lattice"
    pm_dir.mkdir()
    base_lkb.save(pm_dir / "lattice-kb.pt")
    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm2@lattice",
        top_k=4,
        threshold=0.0,
        database_id="lattice-db",
        generation=1,
        training_lineage=("t0",),
        extra={"lattice_kb": "lattice-kb.pt"},
    )

    mtr = UncertaintyGatedMemoryTokenReader(hidden_dim=32, key_dim=key_dim, value_dim=value_dim, tau=0.0)
    with torch.no_grad():
        mtr.uncertainty_gate.bias.fill_(1.2)
        mtr.query_proj.weight.zero_()
        mtr.query_proj.bias.copy_(all_bank_k[0])

    # NOTE: lattice_backend omitted -> Lattice Memory is ON BY DEFAULT!
    pm = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", memory_token_reader=mtr)
    try:
        assert pm.lattice_active is True
        assert pm.kb is None

        with torch.inference_mode():
            engine.attach_position_memory(pm)
            prefill = native_step(engine.shared_model, ids[:, :3])
            step_one = native_step(engine.shared_model, ids[:, 3:4], prefill["cache"])
            full_lat = native_step(engine.shared_model, ids)
            assert torch.allclose(step_one["h_final"], full_lat["h_final"][:, 3:4], atol=1e-5)

            batched = native_step_batch(
                engine.shared_model,
                torch.tensor([[7], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
            assert len(batched) == 2
            assert torch.allclose(batched[0]["h_final"], step_one["h_final"], atol=1e-5)

            # N7: lookup_split returns shallow + deep while ffn_hyperlora_value feeds full cumulative value.
            sh_v, dp_v, hit_m, ro = pm.lookup_split(all_bank_k[:4])
            assert ro is not None and bool(hit_m.all().item())
            assert torch.equal(pm.ffn_hyperlora_value(dp_v), dp_v)

            # FWEM memory token read.
            session = MemoryReadSessionState()
            did_read, mem_tok, gate_score = pm.maybe_read_memory_token(torch.randn(1, 1, 32), state=session)
            assert did_read is True and mem_tok is not None and gate_score > 0.5

            # Non-mutating scoped(deltas=...) & attach_delta / detach_delta.
            base_snap = pm.lattice_kb.main_state.dense_values.clone()
            with pm.scoped(deltas=pkg_delta_path):
                v_scoped, hit_scoped = pm.lookup(pkg_k)
                assert bool(hit_scoped.all().item())
                assert float(F.cosine_similarity(v_scoped, all_bank_v[20:], dim=-1).mean().item()) >= 0.95
            assert torch.equal(pm.lattice_kb.main_state.dense_values, base_snap)

            assert pm.attach_delta(pkg_delta_path, name="pkg_alpha") == "pkg_alpha"
            v_att, hit_att = pm.lookup(pkg_k)
            assert bool(hit_att.all().item())
            assert float(F.cosine_similarity(v_att, all_bank_v[20:], dim=-1).mean().item()) >= 0.95

            health = pm.health_payload()
            assert health["backend"] == "lattice" and health["lattice_memory_active"] is True
            assert health["lattice_memory"]["attached_deltas"] == ["pkg_alpha"]
            assert pm.detach_delta("pkg_alpha") is True
            assert pm.health_payload()["lattice_memory"]["attached_deltas"] == []
            assert torch.equal(pm.lattice_kb.main_state.dense_values, base_snap)
    finally:
        engine.attach_position_memory(None)
        pm.close()

    # Empty dir (position-memory.pt only, no SQLite & no lattice artifact) -> clean 0 -> 0 lattice!
    empty_dir = tmp_path / "pm_empty"
    empty_dir.mkdir()
    reader.save(
        empty_dir / "position-memory.pt",
        decoder_identity="tiny-lfm2@empty",
        top_k=4,
        threshold=0.0,
        database_id="empty-db",
        generation=1,
        training_lineage=("t0",),
    )
    pm_empty = PositionMemoryRuntime.from_dir(empty_dir, engine.shared_model, device="cpu")
    try:
        assert pm_empty.lattice_active is True
        v_e, h_e = pm_empty.lookup(all_bank_k[:4])
        assert not bool(h_e.any().item())
        assert float(v_e.abs().max().item()) == 0.0
    finally:
        pm_empty.close()


# ---------------------------------------------------------------------------
# 5. Empirical Review Regression Suite: N1–N7 + Continual Learning + Security
# ---------------------------------------------------------------------------


def test_n1_overflow_threshold_098_preserves_clustered_key_recall() -> None:
    """N1: overflow_match_threshold=0.98 prevents clustered keys from returning wrong overflow values."""
    torch.manual_seed(101)
    key_dim, value_dim = 64, 32
    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)
    assert cfg.overflow_match_threshold == pytest.approx(0.98, abs=1e-9)

    centers = F.normalize(torch.randn(8, key_dim), dim=-1)
    keys = torch.cat([F.normalize(centers[c : c + 1] + torch.randn(8, key_dim) * 0.06, dim=-1) for c in range(8)], dim=0)
    vals = F.normalize(torch.randn(64, value_dim), dim=-1)

    lkb = ingest_kv_tensors(keys, vals, config=cfg)
    lkb.add_overflow(keys[::2], vals[::2])

    ro = lkb.read(keys, uncertainty=torch.full((64,), 2.0), force_max_tier=2)
    assert bool(ro.hit_mask.all().item())
    top1_acc = float(((F.normalize(ro.deep_value, dim=-1) @ vals.T).argmax(dim=-1) == torch.arange(64)).float().mean().item())
    cos_mean = float(F.cosine_similarity(ro.deep_value, vals, dim=-1).mean().item())
    assert top1_acc >= 0.98, f"Expected clustered-key top-1 recall >= 0.98, got {top1_acc:.4f}"
    assert cos_mean >= 0.90, f"Expected clustered-key cosine >= 0.90, got {cos_mean:.4f}"

    # Verify strict 0.98-0.995 safety floor protects clustered keys even if a low threshold is passed,
    # and never-stored keys at cos=0.85 to an overflow entry do not trigger false overflow hits.
    bad_cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim, overflow_match_threshold=0.72)
    bad_lkb = LatticePositionKB(bad_cfg, bank=lkb.bank.clone_lattice(share_router=False))
    bad_lkb._restore_raw_log(lkb._raw_log_payload())
    ro_bad = bad_lkb.read(keys, uncertainty=torch.full((64,), 2.0), force_max_tier=2)
    bad_top1 = float(((F.normalize(ro_bad.deep_value, dim=-1) @ vals.T).argmax(dim=-1) == torch.arange(64)).float().mean().item())
    assert bad_top1 >= 0.98

    noise = torch.randn_like(keys[:8])
    noise = F.normalize(noise - (noise * keys[:8]).sum(dim=-1, keepdim=True) * keys[:8], dim=-1)
    q_cos85 = 0.85 * keys[:8] + math.sqrt(1.0 - 0.85**2) * noise
    ro_85 = lkb.read(q_cos85, force_max_tier=2)
    assert not bool(ro_85.overflow_hit_mask.any().item())


def test_n2_prefix_cache_key_isolates_request_deltas_and_kb_generation(tmp_path: Path) -> None:
    """N2: Prefix cache key includes per-request delta fingerprints, attached deltas, and KB generation."""
    from hindsight_kb.models.position_reader import PositionReader
    from natlang_neuralese.serve.prefix_cache import PrefixCache

    engine = _build_tiny_lfm2(tmp_path)
    engine.prefix_cache = PrefixCache(budget_bytes=64 * 1024 * 1024, block=4)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    torch.manual_seed(202)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=8,
        ffn_lora_upper_layers=2,
    )
    reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.9)
    reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.8)
    for g in reader.gates.values():
        g.weight.data.normal_(std=0.35)

    prompt_ids = [4, 5, 6, 7, 8, 9, 10, 11]
    ids_t = torch.tensor([prompt_ids], dtype=torch.long)
    with torch.inference_mode():
        q_tokens = F.normalize(reader.query(engine.shared_model.embed(ids_t)).reshape(-1, key_dim), dim=-1)

    extra_k = F.normalize(torch.randn(16, key_dim), dim=-1)
    base_k = torch.cat((q_tokens[:4], extra_k), dim=0)
    base_v = torch.randn(base_k.shape[0], value_dim) * 1.5
    delta_a_v = torch.randn(q_tokens.shape[0], value_dim) * 3.0
    delta_b_v = -delta_a_v

    lcfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)
    base_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    base_lkb.router.init_from_keys(torch.cat((base_k, q_tokens), dim=0))
    base_lkb._router_initialized = True
    base_lkb.compile_kv_bank(base_k, base_v, init_router=False)

    delta_a = fit_residual_delta(base_lkb, q_tokens, delta_a_v, scopes="agentic", metadata={"req": "A"})
    delta_b = fit_residual_delta(base_lkb, q_tokens, delta_b_v, scopes="agentic", metadata={"req": "B"})

    pm_dir = tmp_path / "pm_n2"
    pm_dir.mkdir()
    base_lkb.save(pm_dir / "lattice-kb.pt")
    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm2@n2",
        top_k=4,
        threshold=0.0,
        database_id="n2-db",
        generation=1,
        training_lineage=("t0",),
    )

    pm = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    engine.attach_position_memory(pm)
    try:
        id_base = pm.effective_cache_identity()
        with pm.scoped(deltas=delta_a):
            id_a = pm.effective_cache_identity()
        with pm.scoped(deltas=delta_b):
            id_b = pm.effective_cache_identity()
        assert len({id_base, id_a, id_b}) == 3

        with torch.inference_mode():
            with pm.scoped(deltas=delta_a):
                h_a = engine._native_prefix_prefill(prompt_ids)["h_final"].clone()
            h_base = engine._native_prefix_prefill(prompt_ids)["h_final"].clone()
            with pm.scoped(deltas=delta_b):
                h_b = engine._native_prefix_prefill(prompt_ids)["h_final"].clone()

            gt_base = native_step(engine.shared_model, ids_t)["h_final"][:, -1:]
            with pm.scoped(deltas=delta_a):
                gt_a = native_step(engine.shared_model, ids_t)["h_final"][:, -1:]
            with pm.scoped(deltas=delta_b):
                gt_b = native_step(engine.shared_model, ids_t)["h_final"][:, -1:]

        assert torch.allclose(h_base[:, -1:], gt_base, atol=1e-5)
        assert torch.allclose(h_a[:, -1:], gt_a, atol=1e-5)
        assert torch.allclose(h_b[:, -1:], gt_b, atol=1e-5)

        gen_before = pm.kb_generation_token()
        id_before = pm.effective_cache_identity()
        pm.lattice_kb.append_kv(F.normalize(torch.randn(2, key_dim), dim=-1), torch.randn(2, value_dim), scopes="agentic")
        assert pm.kb_generation_token() != gen_before
        assert pm.effective_cache_identity() != id_before
    finally:
        engine.attach_position_memory(None)
        pm.close()


def test_n3_strict_scope_isolation_base_and_layered_zero_leakage() -> None:
    """N3: Strict scope isolation across base, layered, delta, and overflow — cross-scope leakage == 0.0."""
    torch.manual_seed(303)
    key_dim, value_dim = 48, 24
    k_a, v_a = F.normalize(torch.randn(24, key_dim), dim=-1), F.normalize(torch.randn(24, value_dim), dim=-1) * 2.0
    k_b, v_b = F.normalize(torch.randn(24, key_dim), dim=-1), F.normalize(torch.randn(24, value_dim), dim=-1) * 2.0
    k_c, v_c = F.normalize(torch.randn(12, key_dim), dim=-1), F.normalize(torch.randn(12, value_dim), dim=-1) * 2.0

    lkb = ingest_kv_tensors(
        torch.cat((k_a, k_b), dim=0),
        torch.cat((v_a, v_b), dim=0),
        scopes=("scope_A", "scope_B"),
        scopes_per_record=["scope_A"] * 24 + ["scope_B"] * 24,
    )
    lkb.add_overflow(k_b[:4], v_b[:4])

    ro_a_on_a = lkb.read(k_a, scope="scope_A")
    assert bool(ro_a_on_a.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_a_on_a.deep_value, v_a, dim=-1).mean().item()) >= 0.95

    ro_b_in_a = lkb.read(k_b, scope="scope_A")
    assert not bool(ro_b_in_a.hit_mask.any().item()) and float(ro_b_in_a.deep_value.norm(dim=-1).max().item()) == 0.0

    ro_a_in_b = lkb.read(k_a, scope="scope_B")
    assert not bool(ro_a_in_b.hit_mask.any().item()) and float(ro_a_in_b.deep_value.norm(dim=-1).max().item()) == 0.0

    ro_missing = lkb.read(k_a, scope="scope_nonexistent")
    assert not bool(ro_missing.hit_mask.any().item()) and float(ro_missing.deep_value.norm(dim=-1).max().item()) == 0.0

    delta_c = fit_residual_delta(lkb, k_c, v_c, scopes="scope_C")
    layered = LayeredLatticePositionKB([lkb, delta_c], layer_names=["base", "delta_c"])
    assert float(F.cosine_similarity(layered.read(k_a, scope="scope_A").deep_value, v_a, dim=-1).mean().item()) >= 0.95
    assert float(layered.read(k_b, scope="scope_A").deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(layered.read(k_c, scope="scope_A").deep_value.norm(dim=-1).max().item()) == 0.0

    ro_c_in_c = layered.read(k_c, scope="scope_C")
    assert bool(ro_c_in_c.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_c_in_c.deep_value, v_c, dim=-1).mean().item()) >= 0.95
    assert float(layered.read(k_a, scope="scope_C").deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(layered.read(k_b, scope="scope_C").deep_value.norm(dim=-1).max().item()) == 0.0


def test_n4_signature_64d_and_cross_head_consensus_ood_abstention() -> None:
    """N4: d_sig=64 + cross-head consensus gate -> 0->0 on empty, <5% OOD false hits, >95% ID hits."""
    torch.manual_seed(404)
    key_dim, value_dim = 64, 32
    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)
    assert cfg.signature_dim == 64

    empty_lkb = LatticePositionKB(cfg)
    ro_empty = empty_lkb.read(F.normalize(torch.randn(32, key_dim), dim=-1))
    assert not bool(ro_empty.hit_mask.any().item()) and float(ro_empty.deep_value.norm(dim=-1).max().item()) == 0.0

    keys = F.normalize(torch.randn(512, key_dim), dim=-1)
    vals = F.normalize(torch.randn(512, value_dim), dim=-1)
    lkb = ingest_kv_tensors(keys, vals, config=cfg)

    ro_id = lkb.read(keys)
    assert float(ro_id.hit_mask.float().mean().item()) > 0.95
    assert float(F.cosine_similarity(ro_id.deep_value, vals, dim=-1).mean().item()) >= 0.95

    q_ood = F.normalize(torch.randn(256, key_dim), dim=-1)
    ro_ood = lkb.read(q_ood)
    ood_false_hit_rate = float(ro_ood.hit_mask.float().mean().item())
    assert ood_false_hit_rate < 0.05, f"Expected OOD false hit rate < 5%, got {ood_false_hit_rate:.4f}"
    missed = ~ro_ood.hit_mask
    assert float(ro_ood.deep_value[missed].norm(dim=-1).max().item()) == 0.0


def test_n5_real_delete_and_unlearn_purge_unit_norm_secrets() -> None:
    """N5: delete(id) & unlearn(scope/package) genuinely purge unit-norm secrets while preserving surviving facts."""
    torch.manual_seed(505)
    key_dim, value_dim = 64, 32
    k_keep, v_keep = F.normalize(torch.randn(40, key_dim), dim=-1), F.normalize(torch.randn(40, value_dim), dim=-1)
    k_sec_id, v_sec_id = F.normalize(torch.randn(4, key_dim), dim=-1), F.normalize(torch.randn(4, value_dim), dim=-1)
    k_sec_sc, v_sec_sc = F.normalize(torch.randn(6, key_dim), dim=-1), F.normalize(torch.randn(6, value_dim), dim=-1)

    lkb = ingest_kv_tensors(
        torch.cat((k_keep, k_sec_id, k_sec_sc), dim=0),
        torch.cat((v_keep, v_sec_id, v_sec_sc), dim=0),
        scopes=("public", "private_secret"),
        record_ids=[f"keep_{i}" for i in range(40)] + [f"sec_{i}" for i in range(4)] + [f"priv_{i}" for i in range(6)],
        scopes_per_record=["public"] * 44 + ["private_secret"] * 6,
        packages=["core"] * 40 + ["secret_pkg"] * 4 + ["private_pkg"] * 6,
    )
    lkb.add_overflow(k_sec_id, v_sec_id)
    lkb.add_overflow(k_sec_sc, v_sec_sc)

    assert float(F.cosine_similarity(lkb.read(k_sec_id).deep_value, v_sec_id, dim=-1).mean().item()) >= 0.98
    assert float(F.cosine_similarity(lkb.read(k_sec_sc).deep_value, v_sec_sc, dim=-1).mean().item()) >= 0.98

    router_fp_before = lkb.router_fingerprint()
    assert lkb.delete([f"sec_{i}" for i in range(4)]) == 4
    assert lkb.router_fingerprint() == router_fp_before
    ro_del = lkb.read(k_sec_id)
    assert not bool(ro_del.hit_mask.any().item()) and float(ro_del.deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(F.cosine_similarity(lkb.read(k_keep).deep_value, v_keep, dim=-1).mean().item()) >= 0.98

    assert lkb.unlearn(scope="private_secret") == 6
    assert lkb.num_records == 40
    ro_unl = lkb.read(k_sec_sc)
    assert not bool(ro_unl.hit_mask.any().item()) and float(ro_unl.deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(F.cosine_similarity(lkb.read(k_keep).deep_value, v_keep, dim=-1).mean().item()) >= 0.98


def test_n6_lattice_default_on_with_stale_sqlite_auto_rebuild_and_explicit_opt_out(tmp_path: Path) -> None:
    """N6 + Owner Directive: Lattice is ON by default; stale artifacts auto-rebuild on SQLite updates; opt-out works."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader
    from natlang_neuralese.serve.prefix_cache import PrefixCache

    engine = _build_tiny_lfm2(tmp_path)
    engine.prefix_cache = PrefixCache(budget_bytes=64 * 1024 * 1024, block=4)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=4,
        ffn_lora_upper_layers=2,
    )

    torch.manual_seed(606)
    keys = F.normalize(torch.randn(16, key_dim), dim=-1)
    vals_v1 = F.normalize(torch.randn(16, value_dim), dim=-1) * 2.0
    vals_v2 = -vals_v1

    pm_dir = tmp_path / "pm_n6"
    pm_dir.mkdir()
    kb_path = pm_dir / "kb.sqlite"
    with SQLiteKB(kb_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals_v1[i], scope="agentic") for i in range(16)])
        reader.save(
            pm_dir / "position-memory.pt",
            decoder_identity="tiny-lfm2@n6",
            top_k=4,
            threshold=0.0,
            database_id=skb.database_id,
            generation=skb.generation,
            training_lineage=("t0",),
            extra={"kb": kb_path.name, "index": "exact"},
        )

    # 1. SQLite-only dir with default from_dir -> Lattice ON by default (auto-compiled from SQLite)!
    pm_auto = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm_auto.lattice_active is True
        v_a, h_a = pm_auto.lookup(keys)
        assert bool(h_a.all().item())
        assert float(F.cosine_similarity(v_a, vals_v1, dim=-1).mean().item()) >= 0.95
        pm_auto.lattice_kb.save(pm_dir / "lattice-kb.pt")
        lkb_v1 = pm_auto.lattice_kb
    finally:
        pm_auto.close()

    # 2. Fresh lattice artifact on disk -> default from_dir loads directly without rebuilding!
    stale_before, _ = is_lattice_stale_for_sqlite(lkb_v1, kb_path)
    assert stale_before is False
    pm_fresh = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm_fresh.lattice_active is True
        assert not pm_fresh.lattice_kb.metadata.get("rebuilt_from_stale_artifact", False)
        assert float(F.cosine_similarity(pm_fresh.lookup(keys)[0], vals_v1, dim=-1).mean().item()) >= 0.95
    finally:
        pm_fresh.close()

    # 3. Explicit lattice_backend=False opts out cleanly to SQLite resident bank.
    pm_sql = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", lattice_backend=False)
    try:
        assert pm_sql.lattice_active is False and pm_sql.kb is not None
    finally:
        pm_sql.close()

    # 4. Mutate SQLite in place -> default from_dir detects staleness and rebuilds immediately!
    with SQLiteKB(kb_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals_v2[i], scope="agentic") for i in range(16)])
        assert compute_sqlite_kb_fingerprint(skb)["content_sha256"] != lkb_v1.metadata["source_sqlite_fingerprint"]["content_sha256"]

    stale_after, reason = is_lattice_stale_for_sqlite(lkb_v1, kb_path)
    assert stale_after is True and "mismatch" in reason

    pm_rebuilt = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm_rebuilt.lattice_active is True
        assert pm_rebuilt.lattice_kb.metadata.get("rebuilt_from_stale_artifact") is True
        v_new, h_new = pm_rebuilt.lookup(keys)
        assert bool(h_new.all().item())
        assert float(F.cosine_similarity(v_new, vals_v2, dim=-1).mean().item()) >= 0.95
        assert float(F.cosine_similarity(v_new, vals_v1, dim=-1).mean().item()) < -0.90
    finally:
        pm_rebuilt.close()


def test_n7_hyperlora_full_multiscale_value_and_continual_learning_c1_c4_c11_c12(tmp_path: Path) -> None:
    """N7 + C1/C4/C11/C12: full HyperLoRA norm, continual learning, mass-only decay, weights_only=True."""
    # 1. N7: At 1,024 records, ffn_hyperlora_value receives full multi-scale value!
    torch.manual_seed(707)
    k1024 = F.normalize(torch.randn(1024, 64), dim=-1)
    v1024 = F.normalize(torch.randn(1024, 64), dim=-1)
    lkb1024 = ingest_kv_tensors(k1024, v1024)
    ro1024 = lkb1024.read(k1024[:32])
    assert float(ro1024.deep_value.norm(dim=-1).mean().item()) > float(ro1024.shallow_value.norm(dim=-1).mean().item()) * 2.0
    assert float(F.cosine_similarity(ro1024.deep_value, v1024[:32], dim=-1).mean().item()) >= 0.95

    pm_stub = PositionMemoryRuntime(
        reader=SimpleNamespace(query_layer=0, ffn_lora_rank=0),
        kb=None,
        lookup_fn=None,
        directory=tmp_path,
        checkpoint_path=tmp_path / "pm.pt",
        kb_path=tmp_path / "lkb.pt",
        scope="default",
        top_k=4,
        threshold=0.0,
        kb_records=1024,
        decoder_identity="stub",
        cache_identity="stub",
        lattice_kb=lkb1024,
    )
    retrieved, hits = pm_stub.lookup(k1024[:32])
    assert bool(hits.all().item())
    hlora_val = pm_stub.ffn_hyperlora_value(retrieved)
    assert torch.equal(hlora_val, retrieved)
    assert float(hlora_val.norm(dim=-1).mean().item()) >= 0.60

    # 2. C1: Precision-anchored incremental append_kv retains old & learns new with stable router!
    k_old, v_old = F.normalize(torch.randn(48, 48), dim=-1), F.normalize(torch.randn(48, 24), dim=-1) * 2.0
    k_new, v_new = F.normalize(torch.randn(24, 48), dim=-1), F.normalize(torch.randn(24, 24), dim=-1) * 2.0
    lkb_cl = ingest_kv_tensors(k_old, v_old, scopes=("base",))
    fp_router = lkb_cl.router_fingerprint()
    lkb_cl.append_kv(k_new, v_new, scopes="base")
    assert lkb_cl.router_fingerprint() == fp_router
    assert lkb_cl.num_records == 72
    assert float(F.cosine_similarity(lkb_cl.read(k_old).deep_value, v_old, dim=-1).mean().item()) >= 0.94
    assert float(F.cosine_similarity(lkb_cl.read(k_new).deep_value, v_new, dim=-1).mean().item()) >= 0.94

    # 3. C4: Drift-coupled decay decays ONLY mass, NEVER stored values on surviving slots!
    with torch.no_grad():
        paths0, _ = lkb_cl.apply_drift_coupled_decay(k_old[:8], prev_paths=None, drift_coeff=1.0)
        sh_m_before = lkb_cl.main_state.dense_values.clone()
        sh_c_before = lkb_cl.main_state.dense_mass.clone()
        for p in lkb_cl.router.parameters():
            p.add_(0.01 * torch.randn_like(p))
        _, stats_d = lkb_cl.apply_drift_coupled_decay(k_old[:8], prev_paths=paths0, drift_coeff=0.5)
        assert stats_d["delta_p"] > 0.0
        alive_sh = lkb_cl.main_state.dense_mass >= lkb_cl.config.min_mass_threshold
        assert bool(alive_sh.any().item())
        assert bool((lkb_cl.main_state.dense_mass[alive_sh] < sh_c_before[alive_sh]).all().item())
        assert torch.equal(lkb_cl.main_state.dense_values[alive_sh], sh_m_before[alive_sh])

    # 4. C11: Residual-fitted layered delta preserves base without mutating it!
    base_c11 = ingest_kv_tensors(k_old, v_old, scopes=("base",))
    base_snap = base_c11.main_state.dense_values.clone()
    res_delta = base_c11.fit_residual_delta(k_new, v_new, scopes="overlay")
    assert torch.equal(base_c11.main_state.dense_values, base_snap)
    lay_c11 = LayeredLatticePositionKB([base_c11, res_delta])
    assert float(F.cosine_similarity(lay_c11.read(k_old).deep_value, v_old, dim=-1).mean().item()) >= 0.94
    assert float(F.cosine_similarity(lay_c11.read(k_new).deep_value, v_new, dim=-1).mean().item()) >= 0.94

    # 5. C12: Strictly weights_only=True on EVERY torch.load in lattice_memory.py & position_memory.py!
    for rel_path in (
        "training/neuralese/natlang_neuralese/serve/lattice_memory.py",
        "training/neuralese/natlang_neuralese/serve/position_memory.py",
    ):
        src = (REPO_ROOT / rel_path).read_text(encoding="utf-8")
        tree = ast.parse(src, filename=rel_path)
        loads = [
            node
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "load"
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "torch"
        ]
        assert len(loads) >= 2, f"Expected torch.load calls in {rel_path}"
        for call in loads:
            kw = {k.arg: k.value for k in call.keywords if k.arg is not None}
            assert "weights_only" in kw, f"torch.load missing weights_only=True in {rel_path}:{call.lineno}"
            assert isinstance(kw["weights_only"], ast.Constant) and kw["weights_only"].value is True


def test_compact_memory_allocation_4096_records_dv1024() -> None:
    """Verify 4,096 records at value_dim=1024 stays compact (<1.5 GiB) with >= 0.95 cosine recall."""
    torch.manual_seed(808)
    k = F.normalize(torch.randn(4096, 64), dim=-1)
    v = F.normalize(torch.randn(4096, 1024), dim=-1)
    cfg = LatticeConfig(key_dim=64, value_dim=1024, pcg_steps=10)
    lkb = ingest_kv_tensors(k, v, config=cfg)

    storage_bytes = sum(
        t.numel() * t.element_size()
        for st in (lkb.bank.main_state, lkb.bank.delta_state)
        for t in st.state_dict().values()
        if isinstance(t, torch.Tensor)
    )
    assert storage_bytes < 1.5 * 1024**3, f"Expected compact storage < 1.5 GiB, got {storage_bytes / 1024**3:.2f} GiB"

    ro = lkb.read(k[:64])
    assert bool(ro.hit_mask.all().item())
    assert float(F.cosine_similarity(ro.deep_value, v[:64], dim=-1).mean().item()) >= 0.95


# ---------------------------------------------------------------------------
# 6. Re-Review Regression Suite: Items 1, 3, 5, 9(a)-(e) & Readability
# ---------------------------------------------------------------------------


def test_item1_rewrite_one_key_among_512_and_near_duplicate_preservation() -> None:
    """Item 1: Rewriting an existing key among 512 returns the NEW value; near-duplicates stay distinct."""
    torch.manual_seed(901)
    key_dim, value_dim = 128, 64
    keys = F.normalize(torch.randn(512, key_dim), dim=-1)
    vals = torch.randn(512, value_dim)

    lkb = ingest_kv_tensors(keys, vals, record_ids=list(range(512)))
    assert lkb.num_records == 512

    new5 = torch.randn(1, value_dim)
    new6 = torch.randn(1, value_dim)
    lkb.append_kv(keys[5:6], new5, record_ids=[5])
    lkb.append_kv(keys[6:7], new6)
    assert lkb.num_records == 512

    out5 = lkb.read(keys[5:6]).deep_value
    out6 = lkb.read(keys[6:7]).deep_value
    assert float(F.cosine_similarity(out5, new5, dim=-1).item()) >= 0.99
    assert float(F.cosine_similarity(out6, new6, dim=-1).item()) >= 0.99

    # Unrelated delete triggers rebuild from raw log; both rewrites must remain authoritative.
    assert lkb.delete([511]) == 1
    assert lkb.num_records == 511
    out5_reb = lkb.read(keys[5:6]).deep_value
    out6_reb = lkb.read(keys[6:7]).deep_value
    assert float(F.cosine_similarity(out5_reb, new5, dim=-1).item()) >= 0.99
    assert float(F.cosine_similarity(out6_reb, new6, dim=-1).item()) >= 0.99

    # Near-duplicate keys (cos=0.9995) in one batch must NOT overwrite each other in overflow.
    a = F.normalize(torch.randn(8, key_dim), dim=-1)
    n_vec = torch.randn_like(a)
    n_vec = F.normalize(n_vec - (n_vec * a).sum(dim=-1, keepdim=True) * a, dim=-1)
    b = 0.9995 * a + math.sqrt(1.0 - 0.9995**2) * n_vec
    va, vb = torch.randn(8, value_dim), torch.randn(8, value_dim)
    dup_kb = ingest_kv_tensors(torch.cat((a, b), dim=0), torch.cat((va, vb), dim=0))
    ra, rb = dup_kb.read(a).deep_value, dup_kb.read(b).deep_value
    assert float(((ra - va).norm(dim=-1) / va.norm(dim=-1)).mean().item()) < 0.05
    assert float(((rb - vb).norm(dim=-1) / vb.norm(dim=-1)).mean().item()) < 0.05


def test_item3_pinned_lattice_memory_commit_in_packaging_and_bootstrap() -> None:
    """Item 3: All packaging, Docker, and Colab bootstrap files pin the reviewed lattice-memory commit."""
    pinned = "lattice-memory @ git+https://github.com/werg/lattice-memory.git@c1d3395e4a88630877569218d68d13ca663515f1"
    for rel in (
        "pyproject.toml",
        "training/neuralese/docker/requirements.txt",
        "scripts/colab/bootstrap.py",
    ):
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        assert pinned in text, f"Missing pinned lattice-memory URL in {rel}"


def test_item5_clustered_unseen_key_abstention() -> None:
    """Item 5: Clustered unseen keys from the same clusters abstain cleanly (with or without overflow)."""
    g = torch.Generator().manual_seed(5051)
    key_dim, value_dim = 128, 64
    for n_rec in (64, 256):
        n_cl = max(1, n_rec // 32)
        centres = F.normalize(torch.randn(n_cl, key_dim, generator=g), dim=-1)
        keys = F.normalize(
            centres.repeat_interleave(32, dim=0)
            + 0.33 * F.normalize(torch.randn(n_rec, key_dim, generator=g), dim=-1),
            dim=-1,
        )
        vals = torch.randn(n_rec, value_dim, generator=g)
        pick = torch.randint(0, n_cl, (128,), generator=g)
        fresh = F.normalize(
            centres[pick] + 0.33 * F.normalize(torch.randn(128, key_dim, generator=g), dim=-1),
            dim=-1,
        )

        lkb = ingest_kv_tensors(keys, vals)
        ro_stored = lkb.read(keys[:64])
        assert float(ro_stored.hit_mask.float().mean().item()) == 1.0
        assert float(F.cosine_similarity(ro_stored.deep_value, vals[:64], dim=-1).mean().item()) >= 0.98

        # Noisy stored key (cos=0.95) still hits.
        noise = torch.randn_like(keys[:64])
        noise = F.normalize(noise - (noise * keys[:64]).sum(dim=-1, keepdim=True) * keys[:64], dim=-1)
        q95 = 0.95 * keys[:64] + math.sqrt(1.0 - 0.95**2) * noise
        ro_95 = lkb.read(q95)
        assert float(ro_95.hit_mask.float().mean().item()) >= 0.95

        # Unseen keys from the SAME clusters abstain cleanly (both with and without overflow).
        ro_fresh = lkb.read(fresh)
        assert float(ro_fresh.hit_mask.float().mean().item()) < 0.05
        missed = ~ro_fresh.hit_mask
        assert float(ro_fresh.deep_value[missed].norm(dim=-1).max().item()) == 0.0

        ov_cnt = lkb.bank.main_state.overflow_count
        lkb.bank.main_state.overflow_count = 0
        try:
            ro_no_ovf = lkb.read(fresh)
            assert float(ro_no_ovf.hit_mask.float().mean().item()) < 0.05
        finally:
            lkb.bank.main_state.overflow_count = ov_cnt


def test_item9a_9b_write_through_corrupt_recovery_and_missing_sqlite(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Item 9(a)/(b): Write-through save on SQLite compile, fast 2nd load, corrupt recovery, missing kb.sqlite error."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader
    import natlang_neuralese.serve.position_memory as pm_mod

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    reader = PositionReader(
        geom, ("conv", "full_attention", "conv", "full_attention"), query_layer=2, ffn_lora_rank=4
    )
    torch.manual_seed(909)
    keys = F.normalize(torch.randn(16, key_dim), dim=-1)
    vals = torch.randn(16, value_dim)

    pm_dir = tmp_path / "pm_wt"
    pm_dir.mkdir()
    with SQLiteKB(pm_dir / "kb.sqlite", key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals[i], scope="alpha") for i in range(16)])
        reader.save(
            pm_dir / "position-memory.pt",
            decoder_identity="tiny-lfm2@wt",
            top_k=4,
            threshold=0.0,
            database_id=skb.database_id,
            generation=skb.generation,
            training_lineage=("t0",),
            extra={"kb": "kb.sqlite"},
        )

    # 1. First load compiles from SQLite AND persists lattice-kb.pt atomically!
    assert not (pm_dir / "lattice-kb.pt").exists()
    pm1 = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    pm1.close()
    assert (pm_dir / "lattice-kb.pt").is_file()

    # 2. Second load hits the cached artifact without invoking ingest_sqlite_kb!
    def _fail_ingest(*_args, **_kwargs):
        raise AssertionError("Second load should hit cached lattice-kb.pt without recompiling!")

    monkeypatch.setattr(pm_mod, "ingest_sqlite_kb", _fail_ingest)
    pm2 = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert float(F.cosine_similarity(pm2.lookup(keys)[0], vals, dim=-1).mean().item()) >= 0.95
    finally:
        pm2.close()
    monkeypatch.undo()

    # 3. Corrupt artifact beside a valid SQLite recovers cleanly and repairs lattice-kb.pt!
    (pm_dir / "lattice-kb.pt").write_bytes(b"corrupted-payload")
    pm3 = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm3.lattice_kb.metadata.get("rebuilt_from_corrupt_artifact") is True
        assert pm3.kb_records == 16
        reloaded = LatticePositionKB.load(pm_dir / "lattice-kb.pt")
        assert reloaded.num_records == 16
    finally:
        pm3.close()

    # 4. Missing kb.sqlite when checkpoint explicitly names one raises FileNotFoundError!
    missing_dir = tmp_path / "pm_missing_sqlite"
    missing_dir.mkdir()
    (missing_dir / "position-memory.pt").write_bytes((pm_dir / "position-memory.pt").read_bytes())
    with pytest.raises(FileNotFoundError):
        PositionMemoryRuntime.from_dir(missing_dir, engine.shared_model, device="cpu")

    # 5. Swapped unrelated kb.sqlite (different database_id) raises ValueError!
    other_dir = tmp_path / "pm_other"
    other_dir.mkdir()
    with SQLiteKB(other_dir / "kb.sqlite", key_dim, value_dim) as skb_other:
        skb_other.upsert([Record(0, keys[0], vals[0], scope="alpha")])
    (pm_dir / "lattice-kb.pt").unlink()
    (pm_dir / "kb.sqlite").write_bytes((other_dir / "kb.sqlite").read_bytes())
    with pytest.raises(ValueError, match="Position memory KB mismatch"):
        PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")


def test_item9c_subtract_sparse_delta_preserves_unrelated_base_overflow() -> None:
    """Item 9(c): subtract_sparse_delta removes ONLY subtracted package overflow, never wiping base."""
    torch.manual_seed(913)
    key_dim, value_dim = 128, 64
    allk = F.normalize(torch.randn(544, key_dim), dim=-1)
    allv = torch.randn(544, value_dim)
    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim)

    base = ingest_kv_tensors(allk[:512], allv[:512], config=cfg)
    base_ovf_before = base.bank.main_state.overflow_count
    assert base_ovf_before > 400

    upd = LatticePositionKB(cfg, bank=base.bank.clone_lattice(share_router=False))
    upd.compile_kv_bank(allk, allv, init_router=False)
    delta = extract_sparse_delta(upd, base, metadata={"package": "pkg_32"})
    assert delta.overflow_keys.shape[0] <= 40

    applied = apply_sparse_delta(base, delta)
    undone = subtract_sparse_delta(applied, delta)
    assert undone.bank.main_state.overflow_count == base_ovf_before

    base_out = undone.read(allk[:256]).deep_value
    base_relerr = float(((base_out - allv[:256]).norm(dim=-1) / allv[:256].norm(dim=-1)).mean().item())
    assert base_relerr < 0.02

    pkg_ro = undone.read(allk[512:])
    assert not bool(pkg_ro.hit_mask.any().item())
    assert float(pkg_ro.deep_value.norm(dim=-1).max().item()) == 0.0


def test_item9d_deleted_values_permanently_stripped_from_saved_artifacts(tmp_path: Path) -> None:
    """Item 9(d): Deleted records never appear in saved .pt artifacts (full or mixed precision)."""
    torch.manual_seed(914)
    key_dim, value_dim = 64, 32
    keys = F.normalize(torch.randn(32, key_dim), dim=-1)
    vals = torch.randn(32, value_dim) * 3.0
    lkb = ingest_kv_tensors(
        keys, vals, record_ids=list(range(32)), scopes_per_record=["alpha"] * 16 + ["beta"] * 16
    )

    assert lkb.delete([3]) == 1
    assert lkb.num_records == 31

    art = tmp_path / "lattice-kb.pt"
    lkb.save(art)
    payload = torch.load(art, map_location="cpu", weights_only=True)
    rl = payload["raw_log"]
    assert len(rl["active"]) == 31 and all(rl["active"])
    assert float((rl["values"] - vals[3]).abs().sum(dim=-1).min().item()) > 1e-2
    assert float((rl["keys"] - keys[3]).abs().sum(dim=-1).min().item()) > 1e-2
    bp_kv = payload["bank_payload"].get("kv_log_values")
    if isinstance(bp_kv, torch.Tensor) and bp_kv.numel() > 0:
        assert float((bp_kv.float() - vals[3]).abs().sum(dim=-1).min().item()) > 1e-2

    mp_art = tmp_path / "lattice-kb-mp.pt"
    lkb.save_mixed_precision(mp_art)
    mp_payload = torch.load(mp_art, map_location="cpu", weights_only=True)
    assert len(mp_payload["raw_log"]["active"]) == 31
    assert float((mp_payload["raw_log"]["values"].float() - vals[3]).abs().sum(dim=-1).min().item()) > 1e-2


def test_item9e_strict_delta_scope_isolation_and_concurrent_atomic_saves(tmp_path: Path) -> None:
    """Item 9(e): Unscoped deltas never leak into scoped queries; concurrent saves succeed 100%."""
    import concurrent.futures

    torch.manual_seed(915)
    key_dim, value_dim = 64, 32
    keys = F.normalize(torch.randn(32, key_dim), dim=-1)
    vals = torch.randn(32, value_dim)
    sec_k = F.normalize(torch.randn(8, key_dim), dim=-1)
    sec_v = torch.randn(8, value_dim) * 2.0

    base = ingest_kv_tensors(
        keys, vals, scopes=("alpha", "beta"), scopes_per_record=["alpha"] * 16 + ["beta"] * 16
    )
    upd = LatticePositionKB(
        LatticeConfig.from_dict(base.config.to_dict()),
        scopes=("alpha", "beta"),
        bank=base.bank.clone_lattice(share_router=False),
    )
    upd.compile_kv_bank(
        torch.cat((keys, sec_k), dim=0),
        torch.cat((vals, sec_v), dim=0),
        scopes_per_record=["alpha"] * 16 + ["beta"] * 24,
        init_router=False,
    )
    d_unscoped_ext = extract_sparse_delta(upd, base)
    d_unscoped_fit = fit_residual_delta(base, sec_k, sec_v)
    d_beta_fit = fit_residual_delta(base, sec_k, sec_v, scopes="beta")
    d_global_fit = fit_residual_delta(base, sec_k, sec_v, scopes="*")

    for leaked_cand in (d_unscoped_ext, d_unscoped_fit, d_beta_fit):
        layered = LayeredLatticePositionKB([base, leaked_cand])
        ro_alpha = layered.read(sec_k, scope="alpha")
        assert not bool(ro_alpha.hit_mask.any().item())
        assert float(ro_alpha.deep_value.norm(dim=-1).max().item()) == 0.0

    # Explicitly global delta (scopes="*") applies to scoped queries.
    ro_global = LayeredLatticePositionKB([base, d_global_fit]).read(sec_k, scope="alpha")
    assert bool(ro_global.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_global.deep_value, sec_v, dim=-1).mean().item()) >= 0.95

    # Unscoped query (scope=None) still sees unscoped deltas.
    ro_unscoped_q = LayeredLatticePositionKB([base, d_unscoped_fit]).read(sec_k, scope=None)
    assert bool(ro_unscoped_q.hit_mask.all().item())

    # Concurrent atomic save stress test: 4 threads x 25 saves to the same target path = 100% ok!
    target = tmp_path / "conc" / "lattice-kb.pt"

    def _writer(_tid: int) -> int:
        ok = 0
        for _ in range(25):
            base.save(target)
            ok += 1
        return ok

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_writer, range(4)))
    assert sum(results) == 100
    loaded = LatticePositionKB.load(target)
    assert loaded.num_records == 32
