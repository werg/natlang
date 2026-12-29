"""Comprehensive tests for Differentiable Lattice Memory and its PositionMemoryRuntime integration."""
from __future__ import annotations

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
    DistributionalLatticeRouter,
    HybridLatticeStorage,
    LatticeConfig,
    LatticePositionKB,
    LayeredLatticePositionKB,
    SparseLatticeDelta,
    apply_sparse_delta,
    build_binomial_table,
    combinatorial_rank,
    combinatorial_unrank,
    extract_sparse_delta,
    ingest_kv_tensors,
    ingest_meta_bank,
    ingest_sqlite_kb,
    kuhn_barycentric_triangulate,
    kuhn_triangulate,
    merge_mass_weighted,
    pack_coord_u64,
    solve_lattice_pcg,
    subtract_sparse_delta,
)
from natlang_neuralese.serve.position_memory import PositionMemoryRuntime  # noqa: E402


# ---------------------------------------------------------------------------
# 1. Exact Kuhn Triangulation, Packed-u64 Coordinates, PCG & Implicit Gradcheck
# ---------------------------------------------------------------------------


def test_kuhn_triangulate_exactness_and_gradcheck() -> None:
    """Verify exact simplex L_d Kuhn triangulation, Pascal ranking bijection (153 shallow nodes/head), and gradcheck."""
    assert DEFAULT_DEPTHS == (1, 2, 4, 8, 16, 32, 64, 128)
    cfg = LatticeConfig(key_dim=32)
    assert cfg.value_dim == 1024
    assert cfg.num_sigma_points == 2
    assert cfg.shallow_nodes_per_depth() == (6, 21, 126)
    assert cfg.total_shallow_nodes_per_head == 153
    # Verify strictly increasing monotone depth penalty alpha_d = alpha_0 * rho^{log2(d+1)}.
    alphas = cfg.depth_alphas()
    assert len(alphas) == 8 and all(alphas[i] < alphas[i + 1] for i in range(len(alphas) - 1))

    # 1. Exact Pascal combinatorial ranking bijection across all 153 shallow nodes!
    binom = build_binomial_table(4 + 6, 6)
    for d, expected_cnt in ((1, 6), (2, 21), (4, 126)):
        ranks = torch.arange(expected_cnt, dtype=torch.long)
        coords = combinatorial_unrank(ranks, d, 6, binom)
        assert coords.shape == (expected_cnt, 6)
        assert (coords >= 0).all()
        assert (coords.sum(dim=-1) == d).all()
        re_ranked = combinatorial_rank(coords, d, 6, binom)
        assert torch.equal(re_ranked, ranks)

    # 2. Exact simplex Kuhn triangulation across depths (including corners, ties, and d=128).
    torch.manual_seed(7)
    for depth in (1, 2, 4, 8, 16, 64, 128):
        p = F.softmax(torch.randn(12, 6, dtype=torch.float64), dim=-1)
        p[0] = torch.tensor([1.0, 0.0, 0.0, 0.0, 0.0, 0.0], dtype=torch.float64)
        p[1] = torch.tensor([0.0, 0.0, 0.0, 0.0, 0.0, 1.0], dtype=torch.float64)
        p[2] = torch.full((6,), 1.0 / 6.0, dtype=torch.float64)  # exact tie point!
        verts, weights = kuhn_barycentric_triangulate(p, depth)
        assert verts.shape == (12, 6, 6)  # k vertices on Delta^{k-1}, NOT k+1!
        assert weights.shape == (12, 6)
        assert (weights >= -1e-12).all()
        assert torch.allclose(weights.sum(dim=-1), torch.ones(12, dtype=torch.float64), atol=1e-12)
        assert (verts >= 0).all() and (verts <= depth).all()
        assert (verts.sum(dim=-1) == depth).all()  # every vertex lies strictly in L_d!
        recon = (weights.unsqueeze(-1) * verts.to(torch.float64)).sum(dim=-2)
        assert torch.allclose(recon, p * float(depth), atol=1e-12)

    # 4. Verify exact bit-compatibility with Chunky's chunky.kb.lattice when sibling repo is present.
    chunky_src = REPO_ROOT.parent / "chunky" / "src"
    if (chunky_src / "chunky" / "kb" / "lattice.py").is_file():
        if str(chunky_src) not in sys.path:
            sys.path.insert(0, str(chunky_src))
        from chunky.kb.lattice import (
            combinatorial_rank as chunky_rank,
            kuhn_barycentric_triangulate as chunky_kuhn,
        )

        p_cmp = F.softmax(torch.randn(16, 6, dtype=torch.float64), dim=-1)
        for d in (1, 2, 4, 16, 128):
            v_nl, w_nl = kuhn_barycentric_triangulate(p_cmp, d)
            v_ch, w_ch = chunky_kuhn(p_cmp, d)
            assert torch.equal(v_nl, v_ch)
            assert torch.allclose(w_nl, w_ch, atol=1e-14)
            if d <= 4:
                assert torch.equal(combinatorial_rank(v_nl, d, 6, binom), chunky_rank(v_ch, d, 6, binom))

    # 3. Float64 gradcheck on softmax-parameterized interior simplex points.
    logits_gc = torch.tensor(
        [
            [0.82, -0.41, 0.17, 1.23, -0.95, 0.31],
            [-0.63, 0.91, -0.14, -0.52, 0.44, 0.77],
        ],
        dtype=torch.float64,
        requires_grad=True,
    )
    assert torch.autograd.gradcheck(
        lambda l: kuhn_triangulate(F.softmax(l, dim=-1), 4)[1],
        (logits_gc,),
        eps=1e-6,
        atol=1e-5,
    )


def test_fp32_pcg_convergence_and_implicit_backward_gradcheck() -> None:
    """Verify per-node alpha Jacobi-PCG matches dense solve in fp32 and passes float64 gradcheck."""
    torch.manual_seed(13)
    num_rows, num_nodes, val_dim = 18, 11, 5
    rows = torch.tensor([i for i in range(num_rows) for _ in range(4)], dtype=torch.long)
    cols = torch.randint(0, num_nodes, (rows.numel(),), dtype=torch.long)
    w_f32 = torch.rand(rows.numel(), dtype=torch.float32) + 0.1
    y_f32 = torch.randn(num_rows, val_dim, dtype=torch.float32)
    # Non-uniform monotone per-node penalties mimicking alpha_d across depths.
    alphas_f32 = torch.linspace(0.002, 0.128, num_nodes, dtype=torch.float32)

    m_pcg = solve_lattice_pcg(rows, cols, w_f32, y_f32, num_nodes, node_alphas=alphas_f32, max_iter=64, tol=1e-7)

    a_dense = torch.zeros(num_rows, num_nodes, dtype=torch.float32)
    a_dense.index_put_((rows, cols), w_f32, accumulate=True)
    m_exact = torch.linalg.solve(a_dense.T @ a_dense + torch.diag(alphas_f32), a_dense.T @ y_f32)
    assert torch.allclose(m_pcg, m_exact, atol=1e-5, rtol=1e-4)

    # Exact float64 gradcheck on implicit backward wrt weights, targets, AND per-node node_alphas vector!
    w_f64 = w_f32[:24].double().clone().detach().requires_grad_(True)
    rows_s = rows[:24]
    cols_s = cols[:24]
    y_f64 = y_f32[:6, :3].double().clone().detach().requires_grad_(True)
    alphas_f64 = alphas_f32.double().clone().detach().requires_grad_(True)

    def _fn(w_in: torch.Tensor, y_in: torch.Tensor, a_in: torch.Tensor) -> torch.Tensor:
        return solve_lattice_pcg(
            rows_s,
            cols_s,
            w_in,
            y_in,
            num_nodes,
            node_alphas=a_in,
            max_iter=128,
            tol=1e-13,
        )

    assert torch.autograd.gradcheck(_fn, (w_f64, y_f64, alphas_f64), eps=1e-6, atol=1e-5, rtol=1e-4)


def test_monotone_depth_penalty_pushes_shared_to_shallow_and_residuals_to_deep() -> None:
    """Prove alpha_d = alpha_0 * rho^{log2(d+1)} puts shared signal in shallow d<=4 and conflicts in deep d>=8."""
    torch.manual_seed(2026)
    key_dim, value_dim = 32, 16
    # Create 4 nearby keys in the same coarse neighborhood with:
    # - a strong SHARED value component `v_shared` (first 8 dims)
    # - strong CONFLICTING zero-mean per-item residuals `v_resid_i` (last 8 dims)
    base_k = torch.zeros(key_dim)
    base_k[0] = 1.0
    keys_cluster = []
    vals_cluster = []
    v_shared = torch.zeros(value_dim)
    v_shared[:8] = 2.0
    for j in range(4):
        pert = torch.zeros(key_dim)
        pert[1 + j] = 0.08
        keys_cluster.append(F.normalize(base_k + pert, dim=-1))
        v_res = torch.zeros(value_dim)
        v_res[8 + 2 * j : 8 + 2 * (j + 1)] = 3.0 if (j % 2 == 0) else -3.0
        vals_cluster.append(v_shared + v_res)
    k_c = torch.stack(keys_cluster, dim=0)
    v_c = torch.stack(vals_cluster, dim=0)

    # Add spread background keys so the 4 cluster keys share coarse shallow cells.
    k_bg = torch.zeros(12, key_dim)
    k_bg[:, 8:20] = F.normalize(torch.randn(12, 12), dim=-1)
    v_bg = torch.randn(12, value_dim) * 0.5
    all_k = torch.cat((k_c, k_bg), dim=0)
    all_v = torch.cat((v_c, v_bg), dim=0)

    cfg = LatticeConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        num_heads=8,
        coord_dim=6,
        depths=DEFAULT_DEPTHS,
        alpha_0=1e-3,
        alpha_rho=2.0,
    )
    lkb = ingest_kv_tensors(all_k, all_v, config=cfg, pcg_refine=True)
    ro = lkb.read(k_c)

    # Full multi-scale readout recovers BOTH shared and conflicting components (>= 0.95 cosine).
    assert float(F.cosine_similarity(ro.deep_value, v_c, dim=-1).mean().item()) >= 0.95

    # Shallow (d <= 4) captures the SHARED signal predominantly, while deep residual (deep - shallow)
    # carries the conflicting per-item residual!
    shallow_shared_energy = float(ro.shallow_value[:, :8].pow(2).mean().item())
    deep_resid = ro.deep_value - ro.shallow_value
    deep_shared_energy = float(deep_resid[:, :8].pow(2).mean().item())
    deep_conflict_energy = float(deep_resid[:, 8:].pow(2).mean().item())

    assert shallow_shared_energy > deep_shared_energy * 2.0, (
        f"Expected monotone alpha_d to concentrate shared signal in shallow layers: "
        f"shallow_shared={shallow_shared_energy:.4f}, deep_shared={deep_shared_energy:.4f}"
    )
    assert deep_conflict_energy > deep_shared_energy * 1.5, (
        f"Expected deep residual layers to carry conflicting residuals rather than shared signal: "
        f"deep_conflict={deep_conflict_energy:.4f}, deep_shared={deep_shared_energy:.4f}"
    )


def test_packed_u64_bijection_open_addressed_table_and_router_modes() -> None:
    """Verify packed-u64 bijectivity (up to d=128), open-addressed resize/probe, and 3-stage router modes."""
    torch.manual_seed(19)
    # 1. Bijective packing across H=8, k=6, d=128 (coordinates 0..128).
    verts = torch.randint(0, 129, (500, 6), dtype=torch.long)
    heads = torch.randint(0, 8, (500,), dtype=torch.int64)
    pkeys = pack_coord_u64(heads, depth_idx=7, vertices=verts)
    assert (pkeys > 0).all()
    # Unique tuples -> identical unique count in packed keys.
    tuples = {(int(heads[i]), *verts[i].tolist()) for i in range(500)}
    assert int(torch.unique(pkeys).numel()) == len(tuples)

    # 2. Open-addressed table dynamic resize & exact recovery.
    cfg = LatticeConfig(key_dim=16, value_dim=8, deep_table_capacity=256, deep_max_probe=24)
    st = HybridLatticeStorage(cfg)
    uniq_k = torch.unique(pkeys)
    vals = torch.randn(uniq_k.numel(), 8)
    mass = torch.ones(uniq_k.numel())
    sigs = F.normalize(torch.randn(uniq_k.numel(), 32), dim=-1)
    var = torch.rand(uniq_k.numel()) * 0.05
    inserted = st.insert_deep_nodes(uniq_k, vals, mass, sigs, var)
    assert bool(inserted.all().item())
    assert st.deep_capacity >= 512  # resized automatically above 62% load factor!
    found, slots = st.lookup_deep_keys(uniq_k)
    assert bool(found.all().item())
    assert torch.allclose(st.deep_M[slots], vals, atol=1e-6)

    # Missing keys must return found == False.
    missing_k = pack_coord_u64(0, depth_idx=6, vertices=torch.full((5, 6), 63, dtype=torch.long))
    miss_found, _ = st.lookup_deep_keys(missing_k)
    assert not bool(miss_found.any().item())

    # 3. Distributional router: stochastic in train(), deterministic quasi-MC in eval(), plus load balance loss.
    rcfg = LatticeConfig(key_dim=24, value_dim=12)  # default num_sigma_points == 2!
    assert rcfg.num_sigma_points == 2
    router = DistributionalLatticeRouter(rcfg, stochastic_train=True)
    keys = F.normalize(torch.randn(64, 24), dim=-1)
    router.init_from_keys(keys)

    router.eval()
    c_eval_1, pw1, _, sig1 = router(keys)
    c_eval_2, pw2, _, sig2 = router(keys)
    assert c_eval_1.shape == (64, 2, 8, 6)
    assert torch.allclose(c_eval_1.sum(dim=-1), torch.ones(64, 2, 8), atol=1e-5)  # strictly on Delta^{k-1}!
    assert torch.equal(c_eval_1, c_eval_2)
    assert torch.allclose(pw1.sum(), torch.tensor(1.0))
    # Geometric spherical k-means init keeps simplex coordinates spread & load-balanced.
    assert float(c_eval_1.std().item()) > 0.08
    assert float(router.load_balancing_loss(c_eval_1).item()) < 0.20

    router.train()
    with torch.no_grad():
        router.log_std_proj.bias.fill_(0.0)
    c_tr_1, _, _, _ = router(keys)
    c_tr_2, _, _, _ = router(keys)
    assert not torch.equal(c_tr_1, c_tr_2)
    assert float((c_tr_1 - c_tr_2).abs().max().item()) > 1e-3

    # 4. 3-Stage block-recurrent hierarchical path sampling: Stage 2 & Stage 3 depend on (h, parent_paths).
    router.eval()
    with torch.no_grad():
        router.stage2_delta_mu.weight.normal_(std=0.25)
        router.stage3_delta_mu.weight.normal_(std=0.25)
    st_a = router.sample_all_stages(keys, stochastic=False)
    st_b = router.sample_all_stages(keys, stochastic=False)
    assert torch.equal(st_a["p_coarse"], st_b["p_coarse"])
    assert torch.equal(st_a["p_mid"], st_b["p_mid"])
    assert torch.equal(st_a["p_deep"], st_b["p_deep"])
    assert float((st_a["p_mid"] - st_a["p_coarse"]).abs().max().item()) > 1e-3
    assert float((st_a["p_deep"] - st_a["p_mid"]).abs().max().item()) > 1e-3

    # 5. Native high-dimensional value_dim (default 1024) supported directly without forced bottleneck.
    hi_cfg = LatticeConfig(key_dim=32)  # defaults to value_dim=1024
    assert hi_cfg.value_dim == 1024
    hi_k = F.normalize(torch.randn(8, 32), dim=-1)
    hi_v = torch.randn(8, 1024)
    hi_lkb = ingest_kv_tensors(hi_k, hi_v, config=hi_cfg, pcg_refine=True)
    ro_hi = hi_lkb.read(hi_k)
    assert ro_hi.deep_value.shape == (8, 1024)
    assert float(F.cosine_similarity(ro_hi.deep_value, hi_v, dim=-1).mean().item()) >= 0.95


# ---------------------------------------------------------------------------
# 2. Existing-KB Ingestion (KV, SQLiteKB, meta_bank) + Parity >= 0.95 + OOD 0->0
# ---------------------------------------------------------------------------


def test_kv_ingestion_with_implicit_warmup_cosine_parity_and_ood_abstention() -> None:
    """Ingest (K, V) with implicit-diff PCG warmup -> >=0.95 cosine parity and exact 0->0 OOD abstention."""
    torch.manual_seed(42)
    n_records = 128
    key_dim = 48
    value_dim = 24
    # Place stored keys in subspace 0..31 and unseen OOD keys strictly in orthogonal subspace 32..47.
    k_sub = torch.zeros(n_records, key_dim)
    k_sub[:, :32] = F.normalize(torch.randn(n_records, 32), dim=-1)
    vals = torch.randn(n_records, value_dim)

    cfg = LatticeConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        num_heads=8,
        coord_dim=6,
        depths=DEFAULT_DEPTHS,
    )
    assert cfg.num_sigma_points == 2
    assert cfg.total_shallow_nodes_per_head == 153
    lkb = ingest_kv_tensors(k_sub, vals, config=cfg, pcg_refine=True, router_warmup_steps=3)
    lkb.eval()

    # Exact stored keys -> cosine parity >= 0.95!
    ro_exact = lkb.read(k_sub)
    assert bool(ro_exact.hit_mask.all().item())
    cos_exact = F.cosine_similarity(ro_exact.deep_value, vals, dim=-1)
    assert float(cos_exact.mean().item()) >= 0.95, f"Expected exact cosine >= 0.95, got {cos_exact.mean().item():.4f}"

    # Noisy positive queries -> still >= 0.95 cosine parity!
    q_noisy = k_sub.clone()
    q_noisy[:, :32] = F.normalize(k_sub[:, :32] + 0.03 * torch.randn(n_records, 32), dim=-1)
    ro_noisy = lkb.read(q_noisy)
    cos_noisy = F.cosine_similarity(ro_noisy.deep_value, vals, dim=-1)
    assert float(cos_noisy.mean().item()) >= 0.95, f"Expected noisy cosine >= 0.95, got {cos_noisy.mean().item():.4f}"

    # Unseen / orthogonal OOD queries -> exact 0 -> 0 abstention (norm < 0.05, actually exact 0.0!).
    q_ood = torch.zeros(32, key_dim)
    q_ood[:, 32:] = F.normalize(torch.randn(32, 16), dim=-1)
    ro_ood = lkb.read(q_ood)
    assert not bool(ro_ood.hit_mask.any().item())
    assert float(ro_ood.deep_value.norm(dim=-1).max().item()) == 0.0
    assert float(ro_ood.shallow_value.norm(dim=-1).max().item()) == 0.0
    assert float(ro_ood.combined_value.norm(dim=-1).max().item()) == 0.0
    # Verify exact 0 -> 0 invariant through FWEM's match_embedding_rms_norm!
    rms_matched = match_embedding_rms_norm(ro_ood.deep_value, target_rms=1.0)
    assert torch.equal(rms_matched, torch.zeros_like(rms_matched))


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
        records = [
            Record(i, keys[i], vals[i], scope="alpha" if i < 24 else "beta")
            for i in range(48)
        ]
        skb.upsert(records)
        lkb_from_inst = ingest_sqlite_kb(skb, pcg_refine=True)
        assert set(lkb_from_inst.scopes) == {"alpha", "beta"}
        assert lkb_from_inst.num_records == 48

    lkb_from_path = ingest_sqlite_kb(sqlite_path, scopes="alpha", pcg_refine=True)
    assert lkb_from_path.scopes == ("alpha",)
    assert lkb_from_path.num_records == 24
    ro = lkb_from_path.read(keys[:24])
    assert float(F.cosine_similarity(ro.deep_value, vals[:24], dim=-1).mean().item()) >= 0.95

    # NatLang meta_bank.pt ingestion (dict and file path).
    mb_path = tmp_path / "meta_bank.pt"
    torch.save({"schema": "natlang_meta_bank_v1", "keys": keys, "values": vals, "scopes": ["coding"]}, mb_path)
    lkb_mb = ingest_meta_bank(mb_path, pcg_refine=True)
    assert lkb_mb.scopes == ("coding",)
    ro_mb = lkb_mb.read(keys)
    assert float(F.cosine_similarity(ro_mb.deep_value, vals, dim=-1).mean().item()) >= 0.95


# ---------------------------------------------------------------------------
# 3. Uncollapsed Slots, Shallow/Deep Split & Conflict-Driven Iterative Deepening
# ---------------------------------------------------------------------------


def test_uncollapsed_slots_shallow_deep_split_and_fwem_iterative_deepening() -> None:
    """Prove uncollapsed slots, shallow/deep split, and dramatic deep-tier skip on easy/OOD tokens."""
    torch.manual_seed(123)
    key_dim, value_dim = 32, 16
    # Construct:
    # - 1 isolated clean cluster (1 single item -> zero conflict at Tier 0!)
    # - 1 conflicting neighborhood: 4 very close keys (pert=0.05 -> collide in same d=4 cell!) with ORTHOGONAL/opposite values!
    # - 12 spread background keys in dims 0..15 so spherical k-means spans the manifold (dims 16..31 remain empty OOD subspace).
    k_easy = torch.zeros(1, key_dim)
    k_easy[0, 0] = 1.0
    v_easy = torch.ones(1, value_dim) * 1.5

    base_dir = torch.zeros(key_dim)
    base_dir[1] = 1.0
    k_conflict = []
    v_conflict = []
    for j in range(4):
        pert = torch.zeros(key_dim)
        pert[2 + j] = 0.05
        k_conflict.append(F.normalize(base_dir + pert, dim=-1))
        vv = torch.zeros(value_dim)
        vv[4 * j : 4 * (j + 1)] = 3.0 if (j % 2 == 0) else -3.0
        v_conflict.append(vv)
    k_conflict_t = torch.stack(k_conflict, dim=0)
    v_conflict_t = torch.stack(v_conflict, dim=0)

    k_bg = torch.zeros(12, key_dim)
    k_bg[:, 6:16] = F.normalize(torch.randn(12, 10), dim=-1)
    v_bg = torch.randn(12, value_dim)

    all_k = torch.cat((k_easy, k_conflict_t, k_bg), dim=0)
    all_v = torch.cat((v_easy, v_conflict_t, v_bg), dim=0)

    cfg = LatticeConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        num_heads=8,
        coord_dim=6,
        depths=DEFAULT_DEPTHS,
        conflict_threshold=0.15,
        uncertainty_threshold=0.0,
        high_uncertainty_threshold=0.5,
    )
    lkb = ingest_kv_tensors(all_k, all_v, config=cfg, pcg_refine=True)
    lkb.eval()

    # 1. Easy low-conflict token with LOW FWEM uncertainty (-1.0 <= 0.0) -> stays in Tier 0 with ZERO deep probes & ZERO Stage-2/3 compute!
    lkb.reset_telemetry()
    ro_easy = lkb.read(k_easy, uncertainty=torch.tensor([-1.0]))
    tel_easy = lkb.telemetry()
    assert ro_easy.slots.shape == (1, len(DEFAULT_DEPTHS), cfg.head_groups, value_dim)
    assert bool(ro_easy.hit_mask.all().item())
    assert int(ro_easy.tier_used[0].item()) == 0
    assert tel_easy["tier0_only_frac"] == 1.0
    assert tel_easy["deep_table_probes"] == 0
    assert tel_easy["stage2_router_tokens"] == 0
    assert tel_easy["stage3_router_tokens"] == 0
    assert float(F.cosine_similarity(ro_easy.deep_value, v_easy, dim=-1).item()) >= 0.95

    # 2. Same easy token with HIGH FWEM uncertainty (+1.5 > 0.5) -> FWEM uncertainty forces escalation into deep tiers!
    lkb.reset_telemetry()
    ro_unc = lkb.read(k_easy, uncertainty=torch.tensor([1.5]))
    tel_unc = lkb.telemetry()
    assert int(ro_unc.tier_used[0].item()) >= 1
    assert tel_unc["deep_table_probes"] > 0
    assert tel_unc["stage2_router_tokens"] == 1

    # 3. OOD tokens in an empty orthogonal subspace -> ZERO deep probes, ZERO Stage-2/3 compute, 100% Tier 0 miss abstention!
    lkb.reset_telemetry()
    q_ood = torch.zeros(16, key_dim)
    q_ood[:, 16:] = F.normalize(torch.randn(16, 16), dim=-1)
    ro_ood = lkb.read(q_ood, uncertainty=torch.full((16,), 2.0))
    tel_ood = lkb.telemetry()
    assert not bool(ro_ood.hit_mask.any().item())
    assert tel_ood["miss_abstention_rate"] == 1.0
    assert tel_ood["tier0_only_frac"] == 1.0
    assert tel_ood["deep_table_probes"] == 0
    assert tel_ood["stage2_router_tokens"] == 0
    assert tel_ood["stage3_router_tokens"] == 0

    # 4. Conflicting neighborhood tokens -> high node conflict variance v(x) triggers Tier 1/2 deepening
    #    even when FWEM uncertainty is low, and deep_value accurately separates all 4 conflicting facts
    #    while shallow_value differs from deep_value (uncollapsed split)!
    lkb.reset_telemetry()
    ro_conf = lkb.read(k_conflict_t, uncertainty=torch.full((4,), -1.0))
    tel_conf = lkb.telemetry()
    assert (ro_conf.tier_used >= 1).any()
    assert tel_conf["deep_table_probes"] > 0
    cos_deep = F.cosine_similarity(ro_conf.deep_value, v_conflict_t, dim=-1)
    assert float(cos_deep.mean().item()) >= 0.95
    # Verify shallow_value and deep_value are genuinely distinct uncollapsed channels on conflicting cells.
    assert float((ro_conf.deep_value - ro_conf.shallow_value).abs().max().item()) > 1e-2


# ---------------------------------------------------------------------------
# 4. Layered Composition, Opaque Merge, Sparse Deltas, Unlearning, Mixed-Prec & Matryoshka
# ---------------------------------------------------------------------------


def test_layered_composition_sparse_deltas_unlearning_merge_and_exports(tmp_path: Path) -> None:
    """Verify layered linear addition, sparse delta save/load (exact & mixed), unlearning, merge & Matryoshka."""
    torch.manual_seed(321)
    key_dim, value_dim = 32, 16
    keys_all = F.normalize(torch.randn(60, key_dim), dim=-1)
    vals_all = torch.randn(60, value_dim)

    cfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim, num_heads=8, coord_dim=6, depths=DEFAULT_DEPTHS)

    # Fit shared router geometry on the full key distribution (so base + domain + package + session share router).
    base_kb = LatticePositionKB(cfg, scopes=("base",))
    base_kb.router.init_from_keys(keys_all)

    # Compile base_kb on items 0..19.
    base_kb.compile_kv_bank(keys_all[:20], vals_all[:20], init_router=False, pcg_refine=True)

    # Create domain_kb on items 20..39 sharing the exact same router.
    domain_kb = LatticePositionKB(cfg, scopes=("domain",))
    domain_kb.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    domain_kb.compile_kv_bank(keys_all[20:40], vals_all[20:40], init_router=False, pcg_refine=True)

    # Create updated_pkg_kb on items 0..19 + package items 40..49 -> extract sparse package delta!
    updated_pkg = LatticePositionKB(cfg, scopes=("base", "pkg"))
    updated_pkg.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    updated_pkg.compile_kv_bank(
        torch.cat((keys_all[:20], keys_all[40:50]), dim=0),
        torch.cat((vals_all[:20], vals_all[40:50]), dim=0),
        init_router=False,
        pcg_refine=True,
    )
    pkg_delta = extract_sparse_delta(updated_pkg, base_kb, metadata={"package": "pkg_alpha"})
    assert pkg_delta.num_touched_nodes > 0

    # Save & reload exact sparse delta (.natlang/weights/lattice_delta.pt style).
    delta_path = tmp_path / ".natlang" / "weights" / "lattice_delta.pt"
    pkg_delta.save(delta_path)
    pkg_delta_reloaded = SparseLatticeDelta.load(delta_path)

    # Apply sparse delta -> matches updated_pkg!
    applied_kb = apply_sparse_delta(base_kb, pkg_delta_reloaded, inplace=False)
    ro_upd = updated_pkg.read(keys_all[40:50])
    ro_app = applied_kb.read(keys_all[40:50])
    assert torch.allclose(ro_app.deep_value, ro_upd.deep_value, atol=1e-4)
    assert float(F.cosine_similarity(ro_app.deep_value, vals_all[40:50], dim=-1).mean().item()) >= 0.95

    # Exact unlearning: subtract_sparse_delta(applied_kb, pkg_delta) restores base_kb identically!
    unlearned_kb = subtract_sparse_delta(applied_kb, pkg_delta_reloaded, inplace=False)
    assert torch.allclose(unlearned_kb.storage.shallow_M, base_kb.storage.shallow_M, atol=1e-5)
    assert torch.allclose(unlearned_kb.storage.shallow_c, base_kb.storage.shallow_c, atol=1e-5)
    ro_base_orig = base_kb.read(keys_all[:20])
    ro_unlearned_base = unlearned_kb.read(keys_all[:20])
    assert torch.allclose(ro_unlearned_base.deep_value, ro_base_orig.deep_value, atol=1e-4)
    # Unlearned package items no longer match their package values (base_kb never had items 40..49).
    ro_unlearned_pkg = unlearned_kb.read(keys_all[40:50])
    ro_base_on_pkg = base_kb.read(keys_all[40:50])
    assert torch.allclose(ro_unlearned_pkg.deep_value, ro_base_on_pkg.deep_value, atol=1e-4)

    # Mixed-precision sparse delta export (bf16 / int8 / int4) shrinks size and preserves delta readout.
    delta_mp_path = tmp_path / ".natlang" / "weights" / "lattice_delta_mixed.pt"
    pkg_delta.save_mixed_precision(delta_mp_path)
    assert delta_mp_path.stat().st_size < delta_path.stat().st_size
    pkg_delta_mp = SparseLatticeDelta.load(delta_mp_path)
    applied_mp = apply_sparse_delta(base_kb, pkg_delta_mp, inplace=False)
    ro_app_mp = applied_mp.read(keys_all[40:50])
    assert float(F.cosine_similarity(ro_app_mp.deep_value, vals_all[40:50], dim=-1).mean().item()) >= 0.93

    # Session delta on items 50..59 (extracted as a true additive delta over base+domain+pkg).
    combined_3 = LatticePositionKB(cfg, scopes=("base", "domain", "pkg"))
    combined_3.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    combined_3.compile_kv_bank(keys_all[:50], vals_all[:50], init_router=False, pcg_refine=True)
    combined_4 = LatticePositionKB(cfg, scopes=("base", "domain", "pkg", "session"))
    combined_4.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    combined_4.compile_kv_bank(keys_all[:60], vals_all[:60], init_router=False, pcg_refine=True)
    session_delta = extract_sparse_delta(combined_4, combined_3, metadata={"session": "s1"})

    # Layered composition: [base_kb, pkg_delta] exact parity + 4-layer [base_kb, domain_delta, pkg_delta, session_delta]!
    domain_upd = LatticePositionKB(cfg, scopes=("base", "domain"))
    domain_upd.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    domain_upd.compile_kv_bank(keys_all[:40], vals_all[:40], init_router=False, pcg_refine=True)
    domain_delta = extract_sparse_delta(domain_upd, base_kb, metadata={"domain": "d1"})
    pkg_delta_on_dom = extract_sparse_delta(combined_3, domain_upd, metadata={"package": "pkg_alpha"})

    base_shallow_snapshot = base_kb.storage.shallow_M.clone()
    layered_exact = LayeredLatticePositionKB([base_kb, pkg_delta_reloaded])
    # Exact linear addition parity: Layered([base_kb, pkg_delta]) == apply_sparse_delta(base_kb, pkg_delta)!
    ro_lay_2 = layered_exact.read(torch.cat((keys_all[:20], keys_all[40:50]), dim=0))
    ro_app_2 = applied_kb.read(torch.cat((keys_all[:20], keys_all[40:50]), dim=0))
    assert torch.allclose(ro_lay_2.deep_value, ro_app_2.deep_value, atol=1e-4)

    layered_4 = LayeredLatticePositionKB(
        [base_kb, domain_delta, pkg_delta_on_dom, session_delta],
        layer_names=["base", "domain", "package", "session"],
    )
    # 4-layer telescoping sum matches combined_4 identically via exact linear readout addition!
    ro_lay_4 = layered_4.read(keys_all[:60])
    ro_comb_4 = combined_4.read(keys_all[:60])
    assert torch.allclose(ro_lay_4.deep_value, ro_comb_4.deep_value, atol=1e-4)
    assert float(F.cosine_similarity(ro_lay_4.deep_value[:20], vals_all[:20], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(ro_lay_4.deep_value[20:40], vals_all[20:40], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(ro_lay_4.deep_value[40:50], vals_all[40:50], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(ro_lay_4.deep_value[50:60], vals_all[50:60], dim=-1).mean().item()) >= 0.95
    # Shared base lattice was NEVER mutated!
    assert torch.equal(base_kb.storage.shallow_M, base_shallow_snapshot)

    # Opaque mass-weighted merge of base_kb + domain_kb.
    merged_kb = merge_mass_weighted(base_kb, domain_kb)
    assert merged_kb.num_records == 40
    assert float(F.cosine_similarity(merged_kb.read(keys_all[:40]).deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.95

    # Full depth-graded mixed-precision KB export (bf16 shallow / int8 mid / int4 deep).
    full_path = tmp_path / "lattice-kb.pt"
    mp_path = tmp_path / "lattice-kb-mixed.pt"
    merged_kb.save(full_path)
    merged_kb.save_mixed_precision(mp_path)
    assert mp_path.stat().st_size < full_path.stat().st_size
    loaded_mp = LatticePositionKB.load(mp_path)
    ro_mp = loaded_mp.read(keys_all[:40])
    assert float(F.cosine_similarity(ro_mp.deep_value, vals_all[:40], dim=-1).mean().item()) >= 0.95

    # Matryoshka depth truncation (d <= 4 tiny dense browser/wllama export, starting at d=1 with no d=0 smudge!).
    mat_kb = merged_kb.export_matryoshka(max_depth=4)
    assert mat_kb.config.depths == (1, 2, 4)
    assert mat_kb.storage.deep_count == 0
    assert mat_kb.storage.overflow_count == 0
    ro_mat = mat_kb.read(keys_all[:40])
    assert bool(ro_mat.hit_mask.any().item())
    assert int(ro_mat.tier_used.max().item()) == 0
    assert float(F.cosine_similarity(ro_mat.combined_value, vals_all[:40], dim=-1).mean().item()) >= 0.85


# ---------------------------------------------------------------------------
# 5. End-to-End PositionMemoryRuntime Integration (Auto-Detect, HyperLoRA, FWEM, /health)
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


def test_position_memory_runtime_lattice_end_to_end_fwem_deltas_and_health(tmp_path: Path) -> None:
    """End-to-end PositionMemoryRuntime with auto-detected lattice-kb.pt, HyperLoRA split, FWEM gate & deltas."""
    from hindsight_kb.models.position_reader import PositionReader

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12

    geom = SimpleNamespace(
        hidden_dim=32,
        ff_dim=actual_ff_dim,
        kv_heads=2,
        head_dim=8,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    layer_types = ("conv", "full_attention", "conv", "full_attention")
    torch.manual_seed(77)
    reader = PositionReader(
        geom,
        layer_types,
        query_layer=2,
        ffn_lora_rank=8,
        ffn_lora_upper_layers=2,
    )
    assert reader.ffn_hyperlora is not None
    reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.8)
    reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.7)

    # Capture real layer-2 queries produced by our tiny LFM2 so lattice entries genuinely hit during native_step!
    ids = torch.tensor([[4, 5, 6, 7]], dtype=torch.long)
    with torch.inference_mode():
        # Run base step and extract query keys matching token states.
        h_in = engine.shared_model.embed(ids)
        q_real = reader.query(h_in).reshape(-1, key_dim)
        # Also include random keys for base bank + a package delta key.
        extra_k = F.normalize(torch.randn(16, key_dim), dim=-1)
        pkg_k = F.normalize(torch.randn(4, key_dim), dim=-1)
        all_bank_k = torch.cat((q_real, extra_k, pkg_k), dim=0)
        all_bank_v = torch.randn(all_bank_k.shape[0], value_dim)

    lcfg = LatticeConfig(key_dim=key_dim, value_dim=value_dim, num_heads=8, coord_dim=6, depths=DEFAULT_DEPTHS)
    base_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    base_lkb.router.init_from_keys(all_bank_k)
    base_lkb.compile_kv_bank(all_bank_k[:20], all_bank_v[:20], init_router=False, pcg_refine=True)

    upd_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    upd_lkb.router.load_state_dict(base_lkb.router.state_dict(), strict=True)
    upd_lkb.compile_kv_bank(all_bank_k, all_bank_v, init_router=False, pcg_refine=True)
    pkg_delta = extract_sparse_delta(upd_lkb, base_lkb, metadata={"package": "pkg_runtime"})
    pkg_delta_path = tmp_path / "pkg_delta.pt"
    pkg_delta.save(pkg_delta_path)

    # Export a standalone lattice directory (NO kb.sqlite present!) to verify auto-detection!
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

    # Attach an FWEM UncertaintyGatedMemoryTokenReader with open gate for testing iterative deepening.
    mtr = UncertaintyGatedMemoryTokenReader(hidden_dim=32, key_dim=key_dim, value_dim=value_dim, tau=0.0)
    with torch.no_grad():
        mtr.uncertainty_gate.bias.fill_(1.2)  # high FWEM uncertainty -> triggers read + deep tiering!
        # Align query_proj to emit a stored key direction so FWEM read hits cleanly.
        mtr.query_proj.weight.zero_()
        mtr.query_proj.bias.copy_(all_bank_k[0])

    pm = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", memory_token_reader=mtr)
    try:
        assert pm.lattice_active is True
        assert pm.kb is None  # SQLiteKB was not needed!

        # 1. Verify native_step and native_step_batch parity with active Lattice + FFN HyperLoRA!
        with torch.inference_mode():
            base_out = native_step(engine.shared_model, ids)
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

            # 2. Verify lookup_split returns uncollapsed slots + shallow/deep values.
            sh_v, dp_v, hit_m, ro = pm.lookup_split(all_bank_k[:4])
            assert ro is not None
            assert ro.slots.shape == (4, len(DEFAULT_DEPTHS), lcfg.head_groups, value_dim)
            assert bool(hit_m.all().item())
            assert torch.equal(pm.ffn_hyperlora_value(dp_v), sh_v)

            # 3. Verify FWEM maybe_read_memory_token wires uncertainty into iterative deepening!
            session = MemoryReadSessionState()
            h_probe = torch.randn(1, 1, 32)
            did_read, mem_tok, gate_score = pm.maybe_read_memory_token(h_probe, state=session)
            assert did_read is True
            assert mem_tok is not None and mem_tok.shape == h_probe.shape
            assert gate_score > 0.5
            assert session.total_reads == 1

            # 4. Verify per-request scoped(deltas=...) & persistent attach_delta(...) do NOT mutate base lattice!
            base_snap = pm.lattice_kb.storage.shallow_M.clone()
            with pm.scoped(deltas=pkg_delta_path):
                v_scoped, hit_scoped = pm.lookup(pkg_k)
                assert bool(hit_scoped.all().item())
                assert float(F.cosine_similarity(v_scoped, all_bank_v[20:], dim=-1).mean().item()) >= 0.95
            # Outside scoped context, base lattice is untouched!
            assert torch.equal(pm.lattice_kb.storage.shallow_M, base_snap)

            dname = pm.attach_delta(pkg_delta_path, name="pkg_alpha")
            assert dname == "pkg_alpha"
            v_att, hit_att = pm.lookup(pkg_k)
            assert bool(hit_att.all().item())
            assert float(F.cosine_similarity(v_att, all_bank_v[20:], dim=-1).mean().item()) >= 0.95

            # 5. Verify /health payload exposes full lattice telemetry!
            health = pm.health_payload()
            assert health["position_memory_active"] is True
            assert health["backend"] == "lattice"
            assert health["lattice_memory_active"] is True
            ltel = health["lattice_memory"]
            for key in (
                "tier0_only_frac",
                "tier1_frac",
                "tier2_frac",
                "hit_rate",
                "miss_abstention_rate",
                "overflow_hits",
                "deep_table_probes",
            ):
                assert key in ltel
            assert ltel["attached_deltas"] == ["pkg_alpha"]
            assert abs((ltel["tier0_only_frac"] + ltel["tier1_frac"] + ltel["tier2_frac"]) - 1.0) < 1e-6

            assert pm.detach_delta("pkg_alpha") is True
            assert pm.health_payload()["lattice_memory"]["attached_deltas"] == []
            assert torch.equal(pm.lattice_kb.storage.shallow_M, base_snap)
    finally:
        engine.attach_position_memory(None)
        pm.close()


def test_auto_detect_lattice_dir_on_the_fly_sqlite_compile_and_overflow_hits(tmp_path: Path) -> None:
    """Verify lattice_kb/ dir auto-detect, lattice_backend=True SQLite compilation, and overflow_hits telemetry."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32,
        ff_dim=actual_ff_dim,
        kv_heads=2,
        head_dim=8,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=2,
        ffn_lora_rank=4,
        ffn_lora_upper_layers=2,
    )

    torch.manual_seed(88)
    keys = F.normalize(torch.randn(16, key_dim), dim=-1)
    vals = torch.randn(16, value_dim)

    # 1. SQLite-only directory compiled on the fly when lattice_backend=True.
    sq_dir = tmp_path / "pm_sqlite_compile"
    sq_dir.mkdir()
    kb_path = sq_dir / "kb.sqlite"
    with SQLiteKB(kb_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals[i], scope="agentic") for i in range(16)])
        reader.save(
            sq_dir / "position-memory.pt",
            decoder_identity="tiny-lfm2@sqlite",
            top_k=4,
            threshold=0.0,
            database_id=skb.database_id,
            generation=skb.generation,
            training_lineage=("t0",),
            extra={"kb": kb_path.name, "index": "exact"},
        )

    pm_compiled = PositionMemoryRuntime.from_dir(sq_dir, engine.shared_model, device="cpu", lattice_backend=True)
    try:
        assert pm_compiled.lattice_active is True
        v_out, h_out = pm_compiled.lookup(keys)
        assert bool(h_out.all().item())
        assert float(F.cosine_similarity(v_out, vals, dim=-1).mean().item()) >= 0.95
    finally:
        pm_compiled.close()

    # 2. Auto-detect `lattice_kb/` directory & verify overflow cache hit telemetry!
    dir_mode = tmp_path / "pm_lattice_subdir"
    dir_mode.mkdir()
    lkb = ingest_kv_tensors(keys, vals, scopes=("agentic",), pcg_refine=True)
    # Explicitly place a high-precision exact entry into the overflow cache and verify Tier-2 overflow hit.
    ov_key = F.normalize(keys[0:1] + 0.01 * torch.randn_like(keys[0:1]), dim=-1)
    ov_val = torch.full((1, value_dim), 7.5)
    lkb.storage.append_overflow(ov_key, ov_val, lkb.router.encode_signature(ov_key))
    lkb.save(dir_mode / "lattice_kb" / "lattice-memory.pt")
    reader.save(
        dir_mode / "position-memory.pt",
        decoder_identity="tiny-lfm2@dir",
        top_k=4,
        threshold=0.0,
        database_id="db-dir",
        generation=1,
        training_lineage=("t0",),
    )

    pm_dir = PositionMemoryRuntime.from_dir(dir_mode, engine.shared_model, device="cpu")
    try:
        assert pm_dir.lattice_active is True
        # High uncertainty forces Tier 2 escalation, hitting the exact overflow cache!
        v_ov, hit_ov = pm_dir.lookup(ov_key, uncertainty=torch.tensor([2.0]))
        assert bool(hit_ov.all().item())
        assert torch.allclose(v_ov, ov_val, atol=1e-5)
        health = pm_dir.health_payload()
        assert health["overflow_hits"] >= 1
        assert health["lattice_memory"]["overflow_hits"] >= 1
    finally:
        pm_dir.close()


# ---------------------------------------------------------------------------
# 10. Learnable Per-Depth Mass Half-Saturation Gate + Drift-Coupled Decay
# ---------------------------------------------------------------------------


def test_learnable_per_depth_mass_half_saturation_gate() -> None:
    torch.manual_seed(17)
    cfg = LatticeConfig(
        key_dim=32,
        value_dim=16,
        num_heads=8,
        head_groups=4,
        coord_dim=6,
        depths=DEFAULT_DEPTHS,
        deep_table_capacity=2048,
    )
    lkb = LatticePositionKB(cfg)
    agg = lkb.slot_aggregator

    # 1. Parameter shape, learnability, and softplus(log_mass_tau) ~= 0.20 at initialization.
    assert agg.log_mass_tau.shape == (len(DEFAULT_DEPTHS),)
    assert agg.log_mass_tau.requires_grad is True
    init_tau = F.softplus(agg.log_mass_tau.detach())
    assert torch.allclose(init_tau, torch.full_like(init_tau, 0.20), atol=1e-5)

    # 2. Exact 0 -> 0, gentle proportional attenuation for faint cells, high influence for mass >= 1.
    num_l = len(DEFAULT_DEPTHS)
    num_g = cfg.head_groups
    probe_masses = torch.tensor([0.0, 0.01, 0.20, 1.0, 5.0], dtype=torch.float32)
    slot_mass = probe_masses.view(-1, 1, 1).expand(-1, num_l, num_g).clone()
    gate = agg.mass_half_saturation_gate(slot_mass)

    # Exact 0 -> 0 abstention invariant.
    assert torch.all(gate[0] == 0.0)
    # Faint cell (mass = 0.01 << 0.20): 0.01 / 0.21 ~= 0.04762.
    assert torch.allclose(gate[1], torch.full_like(gate[1], 0.01 / 0.21), atol=1e-4)
    # Half-saturation point (mass == tau == 0.20): exactly 0.50.
    assert torch.allclose(gate[2], torch.full_like(gate[2], 0.50), atol=1e-4)
    # Well-corroborated cells (mass = 1.0 -> 0.8333, mass = 5.0 -> 0.9615).
    assert torch.allclose(gate[3], torch.full_like(gate[3], 1.0 / 1.20), atol=1e-4)
    assert torch.allclose(gate[4], torch.full_like(gate[4], 5.0 / 5.20), atol=1e-4)
    # Strictly monotone increasing in mass.
    assert bool((gate[1:] > gate[:-1]).all().item())

    # 3. Clean finite non-zero gradients wrt per-depth log_mass_tau (decreasing wrt tau).
    agg.zero_grad(set_to_none=True)
    loss = gate[1:].sum()
    loss.backward()
    assert agg.log_mass_tau.grad is not None
    assert torch.isfinite(agg.log_mass_tau.grad).all()
    assert bool((agg.log_mass_tau.grad < 0.0).all().item())

    # 4. End-to-end readout attenuation when stored cell mass decays, exact 0 at c == 0,
    #    and Matryoshka depth truncation preserves the sliced log_mass_tau parameter.
    keys = F.normalize(torch.randn(16, 32), dim=-1)
    vals = torch.randn(16, 16)
    lkb.compile_kv_bank(keys, vals, init_router=True, pcg_refine=True)
    ro_full = lkb.read(keys[:4], force_max_tier=2, record_telemetry=False)
    full_norm = ro_full.combined_value.norm(dim=-1)
    assert bool(ro_full.hit_mask.all().item())
    assert float(full_norm.mean().item()) > 0.5

    # Faint decayed cells (c *= 0.02, then c *= 0.1 -> 0.002 total) remain non-zero hits
    # and smoothly attenuate toward 0 under m / (m + tau).
    lkb.storage.shallow_c.mul_(0.02)
    lkb.storage.deep_c.mul_(0.02)
    ro_faint = lkb.read(keys[:4], force_max_tier=2, record_telemetry=False)
    faint_norm = ro_faint.combined_value.norm(dim=-1)
    assert bool(ro_faint.hit_mask.all().item())
    assert float(faint_norm.mean().item()) < 0.55 * float(full_norm.mean().item())
    assert float(faint_norm.mean().item()) > 0.0

    lkb.storage.shallow_c.mul_(0.1)
    lkb.storage.deep_c.mul_(0.1)
    ro_very_faint = lkb.read(keys[:4], force_max_tier=2, record_telemetry=False)
    very_faint_norm = ro_very_faint.combined_value.norm(dim=-1)
    assert bool(ro_very_faint.hit_mask.all().item())
    assert float(very_faint_norm.mean().item()) < 0.25 * float(faint_norm.mean().item())
    assert float(very_faint_norm.mean().item()) > 0.0

    # Zero mass -> exact 0.0 readout!
    lkb.storage.shallow_c.zero_()
    lkb.storage.deep_c.zero_()
    ro_zero = lkb.read(keys[:4], force_max_tier=2, record_telemetry=False)
    assert not bool(ro_zero.hit_mask.any().item())
    assert torch.all(ro_zero.combined_value == 0.0)

    # Matryoshka export preserves per-depth log_mass_tau slice.
    with torch.no_grad():
        agg.log_mass_tau.copy_(torch.linspace(-2.0, 0.5, num_l))
    mat = lkb.export_matryoshka(max_depth=4)
    assert mat.slot_aggregator.log_mass_tau.shape == (3,)
    assert torch.allclose(mat.slot_aggregator.log_mass_tau, agg.log_mass_tau[:3])


def test_depth_graded_drift_coupled_decay_and_dead_slot_reclamation() -> None:
    torch.manual_seed(29)
    cfg = LatticeConfig(
        key_dim=32,
        value_dim=16,
        num_heads=8,
        head_groups=4,
        coord_dim=6,
        depths=DEFAULT_DEPTHS,
        deep_table_capacity=4096,
        min_mass=1e-4,
    )
    lkb = LatticePositionKB(cfg)
    keys = F.normalize(torch.randn(48, 32), dim=-1)
    vals = torch.randn(48, 16)
    lkb.compile_kv_bank(keys, vals, init_router=True, pcg_refine=True)
    probe_keys = keys[:16]

    init_shallow_c_sum = float(lkb.storage.shallow_c.sum().item())
    init_deep_c_sum = float(lkb.storage.deep_c.sum().item())
    init_deep_count = lkb.storage.deep_count
    assert init_deep_count > 0

    # 1. First call with prev_paths=None records baseline paths with zero decay.
    paths0, stats0 = lkb.apply_drift_coupled_decay(probe_keys, prev_paths=None, drift_coeff=2.0)
    assert paths0.shape == (16, 3, cfg.num_sigma_points, cfg.num_heads, cfg.coord_dim)
    assert stats0["delta_p"] == 0.0
    assert stats0["reclaimed_deep_slots"] == 0.0
    for d in cfg.depths:
        assert stats0[f"gamma_d{d}"] == pytest.approx(1.0, abs=1e-12)
    assert float(lkb.storage.deep_c.sum().item()) == pytest.approx(init_deep_c_sum, rel=1e-6)

    # 2. Frozen router (no weight change): delta_p == 0 and gamma_d -> 1.0 automatically!
    paths1, stats1 = lkb.apply_drift_coupled_decay(probe_keys, prev_paths=paths0, drift_coeff=2.0)
    assert stats1["delta_p"] == pytest.approx(0.0, abs=1e-7)
    assert stats1["reclaimed_deep_slots"] == 0.0
    for d in cfg.depths:
        assert stats1[f"gamma_d{d}"] == pytest.approx(1.0, abs=1e-6)
    assert lkb.storage.deep_count == init_deep_count

    # 3. Moderate router drift: strictly depth-graded decay gamma_d = exp(-drift_coeff * d * delta_p).
    with torch.no_grad():
        for p in lkb.router.parameters():
            p.add_(0.04 * torch.randn_like(p))
    paths2, stats2 = lkb.apply_drift_coupled_decay(probe_keys, prev_paths=paths1, drift_coeff=2.0)
    delta_p = stats2["delta_p"]
    assert delta_p > 1e-4

    prev_gamma = 1.0
    for d in cfg.depths:
        expected_g = math.exp(-2.0 * float(d) * delta_p)
        assert stats2[f"gamma_d{d}"] == pytest.approx(expected_g, rel=1e-6)
        assert stats2[f"gamma_d{d}"] < prev_gamma
        prev_gamma = stats2[f"gamma_d{d}"]

    shallow_retention = float(lkb.storage.shallow_c.sum().item()) / max(init_shallow_c_sum, 1e-8)
    deep_retention = float(lkb.storage.deep_c.sum().item()) / max(init_deep_c_sum, 1e-8)
    assert shallow_retention > deep_retention + 0.15

    # 4. Larger drift with stronger drift_coeff pushes finest deep slots (d=64/128) below min_mass
    #    while coarser deep slots (d=8) survive; verify dead slots are reclaimed cleanly and
    #    tombstone-free rehashing preserves 100% lookup integrity for all surviving deep keys!
    with torch.no_grad():
        for p in lkb.router.parameters():
            p.add_(0.15 * torch.randn_like(p))
    _, stats3 = lkb.apply_drift_coupled_decay(probe_keys, prev_paths=paths2, drift_coeff=6.0)
    assert stats3["reclaimed_deep_slots"] > 0.0
    assert lkb.storage.deep_count < init_deep_count
    assert int(stats3["live_deep_slots"]) == lkb.storage.deep_count

    # Every unoccupied slot has key sentinel == 0 and zeroed tensors.
    empty_mask = lkb.storage.deep_keys == 0
    assert bool(empty_mask.any().item())
    assert torch.all(lkb.storage.deep_c[empty_mask] == 0.0)
    assert torch.all(lkb.storage.deep_M[empty_mask] == 0.0)
    assert torch.all(lkb.storage.deep_s[empty_mask] == 0.0)
    assert torch.all(lkb.storage.deep_v[empty_mask] == 0.0)

    # Every surviving deep slot has mass >= min_mass and is 100% lookup-able after rehash!
    live_mask = ~empty_mask
    assert bool(live_mask.any().item())
    assert bool((lkb.storage.deep_c[live_mask] >= cfg.min_mass).all().item())
    live_keys = lkb.storage.deep_keys[live_mask]
    found, found_slots = lkb.storage.lookup_deep_keys(live_keys)
    assert bool(found.all().item())
    assert torch.equal(lkb.storage.deep_keys[found_slots], live_keys)
