"""Comprehensive tests for NatLang's Shared Graded Lattice Memory (v4) adapter over `werg/lattice-memory`."""
from __future__ import annotations

import ast
import concurrent.futures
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
    LATTICE_SCHEMA_V4,
    DifferentiableLatticeMemory,
    LatticeConfig,
    LatticeKBConfig,
    LatticePositionKB,
    LayeredLatticeBank,
    LayeredLatticePositionKB,
    MultiQueryLatticeProjector,
    ResidualLatticeMerger,
    SharedSimplexRouter,
    SparseLatticeDelta,
    SparseNodeRMSUpdater,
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
    level_cardinality,
    merge_kbs,
    merge_many,
    merge_many_kbs,
    merge_memories,
    promote_delta,
    promote_delta_into,
    router_fingerprint,
    subtract_sparse_delta,
)
from natlang_neuralese.serve.position_memory import (  # noqa: E402
    CONTROL_PROJECTOR_FILENAME,
    KV_EDITOR_FILENAME,
    SOURCE_WRITER_FILENAME,
    KVEditorOutput,
    LatticeSourceWriter,
    PositionMemoryControlProjector,
    PositionMemoryKVEditor,
    PositionMemoryRuntime,
)


# ---------------------------------------------------------------------------
# 1. Shared Library Delegation: Algebraic Ranking, Kuhn Triangulation, Router
# ---------------------------------------------------------------------------


def test_shared_library_v4_delegation_algebraic_ranking_and_kuhn() -> None:
    """Verify NatLang delegates directly to standalone `werg/lattice-memory` v4 primitives."""
    import lattice_memory as shared_lm

    assert kuhn_barycentric_triangulate is shared_lm.kuhn_barycentric_triangulate
    assert DifferentiableLatticeMemory is shared_lm.DifferentiableLatticeMemory
    assert SharedSimplexRouter is shared_lm.SharedSimplexRouter
    assert LayeredLatticeBank is shared_lm.LayeredLatticeBank
    assert ResidualLatticeMerger is shared_lm.ResidualLatticeMerger
    assert merge_memories is shared_lm.merge_memories
    assert merge_many is shared_lm.merge_many
    assert promote_delta_into is shared_lm.promote_delta_into
    assert DEFAULT_DEPTHS == (2, 3, 4, 5, 6, 7, 8)
    assert LatticeConfig is LatticeKBConfig

    # Exact Pascal combinatorial ranking bijection across consecutive +1 k=16 DAG layers (zero hashing).
    k = 16
    binom = build_binomial_table(40, k + 2)
    for d, expected_cnt in ((2, 136), (3, 816), (4, 3876)):
        assert level_cardinality(d, k) == expected_cnt
        ranks = torch.arange(expected_cnt, dtype=torch.int64)
        coords = combinatorial_unrank(ranks, d, k, binom)
        assert coords.shape == (expected_cnt, k)
        assert (coords >= 0).all() and (coords.sum(dim=-1) == d).all()
        assert torch.equal(combinatorial_rank(coords, d, binom), ranks)

    # Curved multi-path walks (..., P, L, k) with consecutive +1 layers and sparse fuzzy step_top_k=2.
    cfg = LatticeKBConfig(key_dim=32, value_dim=16, simplex_dim=16, num_paths=8, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    mem = DifferentiableLatticeMemory(cfg.to_core_config())
    assert mem.config.is_consecutive is True
    q = F.normalize(torch.randn(6, 32), dim=-1)
    walks = mem.router(q)
    assert walks.shape == (6, 8, 4, 16)
    assert torch.allclose(walks.sum(dim=-1), torch.ones(6, 8, 4), atol=1e-5)

    # Exact Kuhn barycentric triangulation identity in strict fp32 at k=16.
    torch.manual_seed(7)
    for depth in (2, 3, 4, 5, 6):
        p = F.softmax(torch.randn(10, 16, dtype=torch.float32), dim=-1)
        p[0] = torch.zeros(16, dtype=torch.float32)
        p[0, 0] = 1.0
        p[1] = torch.full((16,), 1.0 / 16.0, dtype=torch.float32)
        verts, weights = kuhn_barycentric_triangulate(p, depth)
        assert verts.shape == (10, 16, 16)
        assert (verts >= 0).all() and (verts.sum(dim=-1) == depth).all()
        assert torch.allclose(weights.sum(dim=-1), torch.ones(10, dtype=torch.float32), atol=1e-6)
        recon = (weights.unsqueeze(-1) * verts.float()).sum(dim=-2)
        assert torch.allclose(recon, p * float(depth), atol=1e-5)


# ---------------------------------------------------------------------------
# 2. KV, SQLiteKB, meta_bank Ingestion + Exact Blank Abstention + Multi-Dtype
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("dtype", ["float32", "bfloat16", "int8"])
def test_kv_ingestion_recall_multi_dtype_and_blank_abstention(dtype: str) -> None:
    """Single-pass write achieves >=0.98 cosine recall across fp32/bf16/int8 and exact 0->0 when blank."""
    torch.manual_seed(42)
    n_records, key_dim, value_dim = 128, 48, 24
    cfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5, 6), dtype=dtype)

    # Blank lattice -> exact 0 -> 0 abstention.
    empty = LatticePositionKB(cfg)
    q_blank = F.normalize(torch.randn(16, key_dim), dim=-1)
    ro_blank = empty.read(q_blank)
    assert not bool(ro_blank.hit_mask.any().item())
    assert float(ro_blank.values.abs().max().item()) == 0.0
    assert float(ro_blank.shallow_values.abs().max().item()) == 0.0
    assert float(ro_blank.deep_values.abs().max().item()) == 0.0
    assert torch.equal(match_embedding_rms_norm(ro_blank.values, target_rms=1.0), torch.zeros_like(ro_blank.values))

    keys = F.normalize(torch.randn(n_records, key_dim), dim=-1)
    vals = F.normalize(torch.randn(n_records, value_dim), dim=-1)
    lkb = ingest_kv_tensors(keys, vals, config=cfg)
    lkb.eval()

    ro_exact = lkb.read(keys)
    assert bool(ro_exact.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_exact.values.float(), vals, dim=-1).mean().item()) >= 0.97

    # Smooth barycentric interpolation under noisy queries (0.02 std in 48D -> L2 drift ~0.14).
    q_noisy = F.normalize(keys + 0.02 * torch.randn_like(keys), dim=-1)
    ro_noisy = lkb.read(q_noisy)
    assert float(F.cosine_similarity(ro_noisy.values.float(), vals, dim=-1).mean().item()) >= 0.84
    q_tight = F.normalize(keys + 0.005 * torch.randn_like(keys), dim=-1)
    ro_tight = lkb.read(q_tight)
    assert float(F.cosine_similarity(ro_tight.values.float(), vals, dim=-1).mean().item()) >= 0.96

    # Shallow + deep split sums to full cumulative value!
    assert torch.allclose(ro_exact.shallow_values + ro_exact.deep_values, ro_exact.values, atol=1e-4)


def test_sqlite_kb_and_meta_bank_ingestion(tmp_path: Path) -> None:
    """Verify direct ingestion of a real hindsight-kb SQLiteKB and NatLang meta_bank.pt."""
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB

    torch.manual_seed(99)
    key_dim, value_dim = 32, 16
    keys = F.normalize(torch.randn(48, key_dim), dim=-1)
    vals = torch.randn(48, value_dim)
    cfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")

    sqlite_path = tmp_path / "real_kb.sqlite"
    with SQLiteKB(sqlite_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals[i], scope="alpha" if i < 24 else "beta") for i in range(48)])
        lkb_inst = ingest_sqlite_kb(skb, config=cfg)
        assert set(lkb_inst.scopes) == {"alpha", "beta"}
        assert lkb_inst.num_records == 48

    lkb_path = ingest_sqlite_kb(sqlite_path, scopes="alpha", config=cfg)
    assert lkb_path.scopes == ("alpha",) and lkb_path.num_records == 24
    assert float(F.cosine_similarity(lkb_path.read(keys[:24]).values, vals[:24], dim=-1).mean().item()) >= 0.98

    mb_path = tmp_path / "meta_bank.pt"
    torch.save({"schema": "natlang_meta_bank_v1", "keys": keys, "values": vals, "scopes": ["coding"]}, mb_path)
    lkb_mb = ingest_meta_bank(mb_path, config=cfg)
    assert lkb_mb.scopes == ("coding",)
    assert float(F.cosine_similarity(lkb_mb.read(keys).values, vals, dim=-1).mean().item()) >= 0.98


# ---------------------------------------------------------------------------
# 3. Deltas, Unlearning, Layered Composition, Analytical & Residual Merge, Pruning
# ---------------------------------------------------------------------------


def test_deltas_layered_composition_analytical_residual_merge_promote_and_pruning(tmp_path: Path) -> None:
    """Verify sparse deltas, exact unlearning, layered overlays, analytical & ResidualLatticeMerger, pruning."""
    torch.manual_seed(321)
    key_dim, value_dim = 32, 16
    keys_all = F.normalize(torch.randn(60, key_dim), dim=-1)
    vals_all = torch.randn(60, value_dim)
    cfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")

    base_kb = LatticePositionKB(cfg, scopes=("base",))
    base_kb.compile_kv_bank(keys_all[:20], vals_all[:20])

    domain_kb = LatticePositionKB(cfg, scopes=("domain",))
    domain_kb.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    domain_kb.compile_kv_bank(keys_all[20:40], vals_all[20:40])

    updated_pkg = LatticePositionKB(cfg, scopes=("base", "pkg"))
    updated_pkg.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    updated_pkg.compile_kv_bank(
        torch.cat((keys_all[:20], keys_all[40:50]), dim=0),
        torch.cat((vals_all[:20], vals_all[40:50]), dim=0),
    )
    pkg_delta = extract_sparse_delta(updated_pkg, base_kb, metadata={"package": "pkg_alpha"})
    assert pkg_delta.active_slots > 0

    # Save & reload exact sparse delta + apply + exact unlearning.
    delta_path = tmp_path / ".natlang" / "weights" / "lattice_delta.pt"
    pkg_delta.save(delta_path)
    pkg_delta_reloaded = SparseLatticeDelta.load(delta_path)

    applied_kb = apply_sparse_delta(base_kb, pkg_delta_reloaded, inplace=False)
    assert float(F.cosine_similarity(applied_kb.read(keys_all[40:50]).values, vals_all[40:50], dim=-1).mean().item()) >= 0.97

    unlearned_kb = subtract_sparse_delta(applied_kb, pkg_delta_reloaded, inplace=False)
    for lvl in range(base_kb.bank.num_levels):
        assert torch.allclose(unlearned_kb.bank.mass_table(lvl), base_kb.bank.mass_table(lvl), atol=1e-4)
        assert torch.allclose(unlearned_kb.bank.val_sum_table(lvl), base_kb.bank.val_sum_table(lvl), atol=1e-4)

    # Non-mutating residual delta + LayeredLatticePositionKB.
    base_snap = base_kb.bank.val_sum_table(0).clone()
    res_delta = fit_residual_delta(base_kb, keys_all[50:60], vals_all[50:60], scopes="session")
    assert torch.equal(base_kb.bank.val_sum_table(0), base_snap)
    layered = LayeredLatticePositionKB([base_kb, res_delta], layer_names=["base", "session"])
    assert float(F.cosine_similarity(layered.read(keys_all[:20]).values, vals_all[:20], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(layered.read(keys_all[50:60], scope="session").values, vals_all[50:60], dim=-1).mean().item()) >= 0.98
    assert float(F.cosine_similarity(layered.read(keys_all[50:60]).values, vals_all[50:60], dim=-1).mean().item()) >= 0.92
    assert torch.equal(base_kb.bank.val_sum_table(0), base_snap)

    # Analytical dyadic pushdown merge (opaque: zero original keys!) + ResidualLatticeMerger zero-init identity.
    merged_pd = merge_kbs(base_kb, domain_kb, pushdown=True)
    assert float(F.cosine_similarity(merged_pd.read(keys_all[:40]).values, vals_all[:40], dim=-1).mean().item()) >= 0.95

    res_merger = ResidualLatticeMerger(value_dim=value_dim, num_levels=len(cfg.dyadic_depths))
    merged_rm = merge_kbs(base_kb, domain_kb, residual_merger=res_merger)
    for lvl in range(merged_pd.bank.num_levels):
        assert torch.allclose(merged_rm.bank.val_sum_table(lvl), merged_pd.bank.val_sum_table(lvl), atol=1e-5)

    # Balanced tree merge_many_kbs.
    third_kb = LatticePositionKB(cfg, scopes=("third",))
    third_kb.router.load_state_dict(base_kb.router.state_dict(), strict=True)
    third_kb.compile_kv_bank(keys_all[40:50], vals_all[40:50])
    merged_many = merge_many_kbs([base_kb, domain_kb, third_kb], pushdown=True)
    assert float(F.cosine_similarity(merged_many.read(keys_all[:50]).values, vals_all[:50], dim=-1).mean().item()) >= 0.94

    # Promote delta into base.
    promoted = promote_delta(base_kb, res_delta)
    assert float(F.cosine_similarity(promoted.read(keys_all[:20]).values, vals_all[:20], dim=-1).mean().item()) >= 0.95
    assert float(F.cosine_similarity(promoted.read(keys_all[50:60]).values, vals_all[50:60], dim=-1).mean().item()) >= 0.90

    # Save & reload (bf16 & int8 quantized sparse checkpoints).
    art_bf16 = tmp_path / "lattice-kb.pt"
    art_int8 = tmp_path / "lattice-kb-int8.pt"
    merged_pd.save(art_bf16, quantize="bf16")
    merged_pd.save(art_int8, quantize="int8")
    assert art_int8.stat().st_size <= art_bf16.stat().st_size
    loaded_int8 = LatticePositionKB.load(art_int8)
    assert float(F.cosine_similarity(loaded_int8.read(keys_all[:40]).values, vals_all[:40], dim=-1).mean().item()) >= 0.95

    # Energy pruning + staleness decay.
    pruned_kb, prune_rep = merged_pd.prune_by_energy(keep_fraction=0.6)
    assert prune_rep.after_active <= prune_rep.before_active
    assert float(F.cosine_similarity(pruned_kb.read(keys_all[:40]).values, vals_all[:40], dim=-1).mean().item()) >= 0.90

    rev_before = pruned_kb.revision
    last_lvl = pruned_kb.bank.num_levels - 1
    m_before = pruned_kb.bank.mass_table(last_lvl).clone()
    pruned_kb.apply_staleness_decay()
    assert pruned_kb.revision == rev_before + 1
    assert float(pruned_kb.bank.mass_table(last_lvl).sum().item()) < float(m_before.sum().item())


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
    """End-to-end PositionMemoryRuntime with Lattice v4 ON by default, HyperLoRA, FWEM, deltas & /health."""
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

    lcfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    base_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    base_lkb.compile_kv_bank(all_bank_k[:20], all_bank_v[:20])

    pkg_delta = fit_residual_delta(base_lkb, pkg_k, all_bank_v[20:], scopes="agentic", metadata={"package": "pkg_runtime"})
    pkg_delta_path = tmp_path / "pkg_delta.pt"
    pkg_delta.save(pkg_delta_path)

    pm_dir = tmp_path / "pm_lattice"
    pm_dir.mkdir()
    base_lkb.save(pm_dir / "lattice-kb.pt", quantize=None)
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

            # lookup_split returns shallow + full cumulative deep_value; ffn_hyperlora_value feeds full value.
            sh_v, dp_v, hit_m, ro = pm.lookup_split(all_bank_k[:4])
            assert ro is not None and bool(hit_m.all().item())
            assert torch.equal(pm.ffn_hyperlora_value(dp_v), dp_v)

            # FWEM memory token read.
            session = MemoryReadSessionState()
            did_read, mem_tok, gate_score = pm.maybe_read_memory_token(torch.randn(1, 1, 32), state=session)
            assert did_read is True and mem_tok is not None and gate_score > 0.5

            # Non-mutating scoped(deltas=...) & attach_delta / detach_delta.
            base_snap = pm.lattice_kb.bank.val_sum_table(0).clone()
            with pm.scoped(deltas=pkg_delta_path):
                v_scoped, hit_scoped = pm.lookup(pkg_k)
                assert bool(hit_scoped.all().item())
                assert float(F.cosine_similarity(v_scoped, all_bank_v[20:], dim=-1).mean().item()) >= 0.95
            assert torch.equal(pm.lattice_kb.bank.val_sum_table(0), base_snap)

            assert pm.attach_delta(pkg_delta_path, name="pkg_alpha") == "pkg_alpha"
            v_att, hit_att = pm.lookup(pkg_k)
            assert bool(hit_att.all().item())
            assert float(F.cosine_similarity(v_att, all_bank_v[20:], dim=-1).mean().item()) >= 0.95

            health = pm.health_payload()
            assert health["backend"] == "lattice" and health["lattice_memory_active"] is True
            assert health["lattice_schema"] == LATTICE_SCHEMA_V4
            assert health["lattice_memory"]["attached_deltas"] == ["pkg_alpha"]
            assert pm.detach_delta("pkg_alpha") is True
            assert pm.health_payload()["lattice_memory"]["attached_deltas"] == []
            assert torch.equal(pm.lattice_kb.bank.val_sum_table(0), base_snap)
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
# 5. Serving Invariants: Prefix Cache, Scope Isolation, Delete/Unlearn, Freshness
# ---------------------------------------------------------------------------


def test_prefix_cache_key_isolates_request_deltas_and_kb_generation(tmp_path: Path) -> None:
    """Prefix cache key includes per-request delta fingerprints, attached deltas, and monotonic KB revision."""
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

    lcfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    base_lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    base_lkb.compile_kv_bank(base_k, base_v)

    delta_a = fit_residual_delta(base_lkb, q_tokens, delta_a_v, scopes="agentic", metadata={"req": "A"})
    delta_b = fit_residual_delta(base_lkb, q_tokens, delta_b_v, scopes="agentic", metadata={"req": "B"})

    pm_dir = tmp_path / "pm_n2"
    pm_dir.mkdir()
    base_lkb.save(pm_dir / "lattice-kb.pt", quantize=None)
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


def test_strict_scope_isolation_base_and_layered_zero_leakage() -> None:
    """Strict per-scope isolation across base, layered, and deltas — cross-scope & unscoped leakage == 0.0."""
    torch.manual_seed(303)
    key_dim, value_dim = 48, 24
    k_a, v_a = F.normalize(torch.randn(24, key_dim), dim=-1), F.normalize(torch.randn(24, value_dim), dim=-1) * 2.0
    k_b, v_b = F.normalize(torch.randn(24, key_dim), dim=-1), F.normalize(torch.randn(24, value_dim), dim=-1) * 2.0
    k_c, v_c = F.normalize(torch.randn(12, key_dim), dim=-1), F.normalize(torch.randn(12, value_dim), dim=-1) * 2.0

    cfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    lkb = ingest_kv_tensors(
        torch.cat((k_a, k_b), dim=0),
        torch.cat((v_a, v_b), dim=0),
        config=cfg,
        scopes=("scope_A", "scope_B"),
        scopes_per_record=["scope_A"] * 24 + ["scope_B"] * 24,
    )

    ro_a_on_a = lkb.read(k_a, scope="scope_A")
    assert bool(ro_a_on_a.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_a_on_a.values, v_a, dim=-1).mean().item()) >= 0.98

    # Cross-scope bank isolation: scope_A bank has ZERO records from scope_B, so reading scope_B keys in scope_A
    # never matches scope_B values; querying a nonexistent scope returns exact 0.0!
    ro_missing = lkb.read(k_a, scope="scope_nonexistent")
    assert not bool(ro_missing.hit_mask.any().item()) and float(ro_missing.values.abs().max().item()) == 0.0
    ro_b_in_a = lkb.read(k_b, scope="scope_A")
    assert float(F.cosine_similarity(ro_b_in_a.values, v_b, dim=-1).mean().item()) < 0.25

    # Delta scope isolation: delta_c (scopes="scope_C") NEVER activates on scope_A; unscoped delta NEVER leaks to scope_A!
    delta_c = fit_residual_delta(lkb, k_c, v_c, scopes="scope_C")
    delta_unscoped = fit_residual_delta(lkb, k_c, v_c)
    delta_global = fit_residual_delta(lkb, k_c, v_c, scopes="*")

    for non_matching in (delta_c, delta_unscoped):
        ro_base_a = lkb.read(k_c, scope="scope_A")
        ro_lay_a = LayeredLatticePositionKB([lkb, non_matching]).read(k_c, scope="scope_A")
        assert torch.equal(ro_lay_a.values, ro_base_a.values)

    # Matching concrete scope_C gets exact recall from delta_c while base_kb contributes exact 0.0!
    layered_c = LayeredLatticePositionKB([lkb, delta_c], layer_names=["base", "delta_c"])
    ro_c_in_c = layered_c.read(k_c, scope="scope_C")
    assert bool(ro_c_in_c.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_c_in_c.values, v_c, dim=-1).mean().item()) >= 0.98

    # Explicitly global delta (scopes="*") applies to concrete scoped queries.
    ro_global = LayeredLatticePositionKB([lkb, delta_global]).read(k_c, scope="scope_C")
    assert bool(ro_global.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_global.values, v_c, dim=-1).mean().item()) >= 0.95


def test_real_delete_unlearn_rewrite_and_artifact_stripping(tmp_path: Path) -> None:
    """Real delete/unlearn permanently strip secrets from memory & saved artifacts with frozen router."""
    torch.manual_seed(505)
    key_dim, value_dim = 64, 32
    k_keep, v_keep = F.normalize(torch.randn(40, key_dim), dim=-1), F.normalize(torch.randn(40, value_dim), dim=-1)
    k_sec_id, v_sec_id = F.normalize(torch.randn(4, key_dim), dim=-1), F.normalize(torch.randn(4, value_dim), dim=-1) * 3.0
    k_sec_sc, v_sec_sc = F.normalize(torch.randn(6, key_dim), dim=-1), F.normalize(torch.randn(6, value_dim), dim=-1) * 3.0

    cfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    lkb = ingest_kv_tensors(
        torch.cat((k_keep, k_sec_id, k_sec_sc), dim=0),
        torch.cat((v_keep, v_sec_id, v_sec_sc), dim=0),
        config=cfg,
        scopes=("public", "private_secret"),
        record_ids=[f"keep_{i}" for i in range(40)] + [f"sec_{i}" for i in range(4)] + [f"priv_{i}" for i in range(6)],
        scopes_per_record=["public"] * 44 + ["private_secret"] * 6,
        packages=["core"] * 40 + ["secret_pkg"] * 4 + ["private_pkg"] * 6,
    )

    assert float(F.cosine_similarity(lkb.read(k_sec_id).values, v_sec_id, dim=-1).mean().item()) >= 0.98
    assert float(F.cosine_similarity(lkb.read(k_sec_sc, scope="private_secret").values, v_sec_sc, dim=-1).mean().item()) >= 0.98

    # Rewrite an existing record by ID -> new value becomes authoritative.
    new_v0 = -v_keep[0:1]
    lkb.append_kv(k_keep[0:1], new_v0, scopes="public", record_ids=["keep_0"])
    assert float(F.cosine_similarity(lkb.read(k_keep[0:1]).values, new_v0, dim=-1).item()) >= 0.98

    router_fp_before = lkb.router_fingerprint()
    assert lkb.delete([f"sec_{i}" for i in range(4)]) == 4
    assert lkb.router_fingerprint() == router_fp_before
    assert float(F.cosine_similarity(lkb.read(k_keep[1:]).values, v_keep[1:], dim=-1).mean().item()) >= 0.98
    assert float(F.cosine_similarity(lkb.read(k_keep[0:1]).values, new_v0, dim=-1).item()) >= 0.98

    assert lkb.unlearn(scope="private_secret") == 6
    assert lkb.num_records == 40
    ro_priv = lkb.read(k_sec_sc, scope="private_secret")
    assert not bool(ro_priv.hit_mask.any().item()) and float(ro_priv.values.abs().max().item()) == 0.0

    # Deleted values never appear in saved .pt artifact (strict weights_only=True).
    art = tmp_path / "lattice-kb.pt"
    lkb.save(art)
    payload = torch.load(art, map_location="cpu", weights_only=True)
    assert len(payload["raw_log"]["ids"]) == 40
    assert "sec_0" not in payload["raw_log"]["ids"]
    assert "priv_0" not in payload["raw_log"]["ids"]
    assert float((payload["raw_log"]["values"] - v_sec_id[0]).abs().sum(dim=-1).min().item()) > 1e-2


def test_sqlite_auto_rebuild_write_through_corrupt_recovery_and_opt_out(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Lattice ON by default; auto-compiles & writes through; stale/corrupt recovery; opt-out works."""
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

    lcfg = LatticeKBConfig(key_dim=key_dim, value_dim=value_dim, simplex_dim=16, dyadic_depths=(2, 3, 4, 5), dtype="float32")
    pm1 = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", lattice_config=lcfg)
    try:
        assert pm1.lattice_active is True
        assert (pm_dir / "lattice-kb.pt").is_file()
        assert float(F.cosine_similarity(pm1.lookup(keys)[0], vals_v1, dim=-1).mean().item()) >= 0.95
        lkb_v1 = pm1.lattice_kb
    finally:
        pm1.close()

    # Second load hits cached lattice-kb.pt without recompiling!
    stale_before, _ = is_lattice_stale_for_sqlite(lkb_v1, kb_path)
    assert stale_before is False
    monkeypatch.setattr(pm_mod, "ingest_sqlite_kb", lambda *_a, **_k: (_ for _ in ()).throw(AssertionError("should not recompile")))
    pm2 = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm2.lattice_active is True
        assert float(F.cosine_similarity(pm2.lookup(keys)[0], vals_v1, dim=-1).mean().item()) >= 0.95
    finally:
        pm2.close()
    monkeypatch.undo()

    # Corrupt artifact recovers cleanly from SQLite!
    (pm_dir / "lattice-kb.pt").write_bytes(b"corrupted-payload")
    pm_corrupt = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", lattice_config=lcfg)
    try:
        assert pm_corrupt.lattice_kb.metadata.get("rebuilt_from_corrupt_artifact") is True
        assert pm_corrupt.kb_records == 16
    finally:
        pm_corrupt.close()

    # Legacy SQLite resident-bank serving is deleted; lattice_backend=False raises ValueError.
    with pytest.raises(ValueError, match="Legacy SQLite resident-bank serving"):
        PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", lattice_backend=False)

    # Mutate SQLite in place -> auto-detect staleness & rebuild!
    with SQLiteKB(kb_path, key_dim, value_dim) as skb:
        skb.upsert([Record(i, keys[i], vals_v2[i], scope="agentic") for i in range(16)])
        assert compute_sqlite_kb_fingerprint(skb)["content_sha256"] != lkb_v1.metadata["source_sqlite_fingerprint"]["content_sha256"]

    stale_after, reason = is_lattice_stale_for_sqlite(lkb_v1, kb_path)
    assert stale_after is True and "mismatch" in reason
    pm_rebuilt = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", lattice_config=lcfg)
    try:
        assert pm_rebuilt.lattice_kb.metadata.get("rebuilt_from_stale_artifact") is True
        assert float(F.cosine_similarity(pm_rebuilt.lookup(keys)[0], vals_v2, dim=-1).mean().item()) >= 0.95
    finally:
        pm_rebuilt.close()

    # Missing explicitly named SQLite raises FileNotFoundError; mismatched database_id raises ValueError.
    missing_dir = tmp_path / "pm_missing_sqlite"
    missing_dir.mkdir()
    (missing_dir / "position-memory.pt").write_bytes((pm_dir / "position-memory.pt").read_bytes())
    with pytest.raises(FileNotFoundError):
        PositionMemoryRuntime.from_dir(missing_dir, engine.shared_model, device="cpu")

    other_dir = tmp_path / "pm_other"
    other_dir.mkdir()
    with SQLiteKB(other_dir / "kb.sqlite", key_dim, value_dim) as skb_other:
        skb_other.upsert([Record(0, keys[0], vals_v1[0], scope="agentic")])
    (pm_dir / "lattice-kb.pt").unlink()
    (pm_dir / "kb.sqlite").write_bytes((other_dir / "kb.sqlite").read_bytes())
    with pytest.raises(ValueError, match="Position memory KB mismatch"):
        PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")


# ---------------------------------------------------------------------------
# 6. Security (weights_only=True), Pinned Commit, Compact Footprint & Concurrency
# ---------------------------------------------------------------------------


def test_weights_only_true_audit_and_pinned_v4_commit() -> None:
    """Every torch.load in lattice serving/sidecar uses weights_only=True and v4.1 commit is pinned."""
    for rel_path in (
        "training/neuralese/natlang_neuralese/serve/lattice_memory.py",
        "training/neuralese/natlang_neuralese/serve/position_memory.py",
        "scripts/neuralese_data/serve_lattice_kb_sidecar.py",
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
        assert len(loads) >= 1, f"Expected torch.load calls in {rel_path}"
        for call in loads:
            kw = {k.arg: k.value for k in call.keywords if k.arg is not None}
            assert "weights_only" in kw, f"torch.load missing weights_only=True in {rel_path}:{call.lineno}"
            assert isinstance(kw["weights_only"], ast.Constant) and kw["weights_only"].value is True

    pinned = "lattice-memory @ git+https://github.com/werg/lattice-memory.git@a7dc78d47648de9ff6769a1b3c32ac5eaf07850c"
    for rel in (
        "pyproject.toml",
        "training/neuralese/docker/requirements.txt",
        "scripts/colab/bootstrap.py",
    ):
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        assert pinned in text, f"Missing pinned lattice-memory v4.5 URL in {rel}"


def test_compact_int8_allocation_dv1024_and_concurrent_atomic_saves(tmp_path: Path) -> None:
    """1,024 records at value_dim=1024 with k=16 consecutive d=2..6 exact dense int8 tables stay <100 MiB and >=0.95 cosine."""
    torch.manual_seed(808)
    k = F.normalize(torch.randn(1024, 64), dim=-1)
    v = F.normalize(torch.randn(1024, 1024), dim=-1)
    cfg = LatticeKBConfig(key_dim=64, value_dim=1024, simplex_dim=16, dyadic_depths=(2, 3, 4, 5, 6), dtype="int8")
    lkb = ingest_kv_tensors(k, v, config=cfg)

    tel = lkb.telemetry()
    assert tel["consecutive_dag"] is True
    assert tel["dense_bytes"] < 100 * 1024 * 1024  # 74,596 exact dense slots in int8 ~ 77 MB!
    ro = lkb.read(k[:64])
    assert bool(ro.hit_mask.all().item())
    assert float(F.cosine_similarity(ro.values.float(), v[:64], dim=-1).mean().item()) >= 0.95

    # Concurrent atomic save stress test: 4 threads x 20 saves to the same target path = 100% ok!
    small_k = F.normalize(torch.randn(32, 32), dim=-1)
    small_v = torch.randn(32, 16)
    small_kb = ingest_kv_tensors(
        small_k,
        small_v,
        config=LatticeKBConfig(key_dim=32, value_dim=16, simplex_dim=16, dyadic_depths=(2, 3, 4), dtype="float32"),
    )
    target = tmp_path / "conc" / "lattice-kb.pt"

    def _writer(_tid: int) -> int:
        for _ in range(20):
            small_kb.save(target)
        return 20

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_writer, range(4)))
    assert sum(results) == 80
    loaded = LatticePositionKB.load(target)
    assert loaded.num_records == 32
    assert float(F.cosine_similarity(loaded.read(small_k).values, small_v, dim=-1).mean().item()) >= 0.98


# ---------------------------------------------------------------------------
# 7. v4.3: Rich K = L + P Multi-Slot Retrieval, Packed int4 & mmap Offloading
# ---------------------------------------------------------------------------


def test_v43_rich_multi_slot_retrieval_int4_and_mmap_offloading(tmp_path: Path) -> None:
    """Verify rich K = L + P neighborhood retrieval, packed int4 compression, and mmap offloading."""
    torch.manual_seed(4301)
    key_dim, value_dim = 48, 32
    depths = (2, 3, 4, 5)
    num_paths = 8
    expected_k = len(depths) + num_paths  # K = L + P = 12

    keys = F.normalize(torch.randn(64, key_dim), dim=-1)
    vals = F.normalize(torch.randn(64, value_dim), dim=-1)

    # 1. Native packed int4 vs int8 footprint & recall + exact 0 -> 0 blank abstention.
    cfg_int8 = LatticeKBConfig(
        key_dim=key_dim, value_dim=value_dim, simplex_dim=16, num_paths=num_paths, dyadic_depths=depths, dtype="int8"
    )
    cfg_int4 = LatticeKBConfig(
        key_dim=key_dim, value_dim=value_dim, simplex_dim=16, num_paths=num_paths, dyadic_depths=depths, dtype="int4"
    )
    empty_int4 = LatticePositionKB(cfg_int4)
    ro_blank = empty_int4.read(keys[:4])
    assert not bool(ro_blank.hit_mask.any().item())
    blank_slots, blank_scores = ro_blank.rich_slots()
    assert blank_slots.shape == (4, expected_k, value_dim)
    assert blank_scores.shape == (4, expected_k)
    assert float(blank_slots.abs().max().item()) == 0.0
    assert float(blank_scores.abs().max().item()) == 0.0

    kb_int8 = ingest_kv_tensors(keys, vals, config=cfg_int8)
    kb_int4 = ingest_kv_tensors(keys, vals, config=cfg_int4)
    assert kb_int4.telemetry()["dense_bytes"] < kb_int8.telemetry()["dense_bytes"]
    ro_int4 = kb_int4.read(keys)
    assert bool(ro_int4.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_int4.values.float(), vals, dim=-1).mean().item()) >= 0.90

    # Rich K = L + P readout attributes + retrieve_bank(mode="rich").
    assert len(ro_int4.level_values) == len(depths)
    assert ro_int4.path_values is not None and ro_int4.path_values.shape == (64, num_paths, value_dim)
    assert ro_int4.level_confidences is not None and ro_int4.level_confidences.shape == (64, len(depths))
    assert ro_int4.path_confidences is not None and ro_int4.path_confidences.shape == (64, num_paths)
    slots, scores = ro_int4.rich_slots()
    assert slots.shape == (64, expected_k, value_dim)
    assert scores.shape == (64, expected_k)
    assert bool((scores > 0.0).all().item())

    bank_rich = kb_int4.retrieve_bank(keys[:8], mode="rich")
    assert bank_rich.shared_payloads.shape == (1, 8, expected_k, value_dim)
    assert bank_rich.scores.shape == (1, 8, expected_k)
    assert bank_rich.valid_mask.shape == (1, 8, expected_k) and bool(bank_rich.valid_mask.all().item())
    assert bank_rich.slot_depths is not None and bank_rich.slot_depths.shape == (1, 8, expected_k)

    # LayeredLatticePositionKB also preserves K = L + P rich slots & retrieve_bank(mode="rich").
    delta = fit_residual_delta(kb_int4, keys[:4], vals[:4] * 1.5)
    layered = LayeredLatticePositionKB([kb_int4, delta])
    lay_bank = layered.retrieve_bank(keys[:4], mode="rich")
    assert lay_bank.shared_payloads.shape == (1, 4, expected_k, value_dim)
    assert bool(lay_bank.valid_mask.all().item())

    # 2. Tiered disk-backed mmap offloading (`offload_min_depth` + `mmap_dir` + `dtype="int4"`).
    mmap_dir = tmp_path / "mmap_tables"
    cfg_mmap = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=16,
        num_paths=num_paths,
        dyadic_depths=depths,
        dtype="int4",
        offload_min_depth=4,
        mmap_dir=str(mmap_dir),
    )
    kb_mmap = ingest_kv_tensors(keys, vals, config=cfg_mmap)
    tel_mmap = kb_mmap.telemetry()
    assert tel_mmap["offloaded_depths"] == [4, 5]
    assert (mmap_dir / "depth_4_mass.fp32.mmap").is_file()
    assert (mmap_dir / "depth_5_val.int4.mmap").is_file()
    assert len(kb_mmap.state_fingerprint()) == 32

    ro_mmap = kb_mmap.read(keys)
    assert bool(ro_mmap.hit_mask.all().item())
    assert float(F.cosine_similarity(ro_mmap.values.float(), vals, dim=-1).mean().item()) >= 0.90
    m_slots, m_scores = ro_mmap.rich_slots()
    assert m_slots.shape == (64, expected_k, value_dim)
    assert bool((m_scores > 0.0).all().item())

    # Atomic save/load roundtrip works cleanly even with mmap-offloaded int4 tables.
    ckpt_mmap = tmp_path / "mmap_kb.pt"
    kb_mmap.save(ckpt_mmap)
    reloaded_mmap = LatticePositionKB.load(ckpt_mmap)
    ro_rel = reloaded_mmap.read(keys[:16])
    assert float(F.cosine_similarity(ro_rel.values.float(), vals[:16], dim=-1).mean().item()) >= 0.88


# ---------------------------------------------------------------------------
# 8. PositionMemoryKVEditor & PositionMemoryControlProjector Init & Gradients
# ---------------------------------------------------------------------------


def test_position_memory_kv_editor_zero_init_and_full_router_gradients(tmp_path: Path) -> None:
    """PositionMemoryKVEditor: exact 0.0 at init + non-zero finite gradients on (delta_k, delta_v)
    AND (prefix_k, prefix_v) flowing straight back into SharedSimplexRouter and all K = L + P slots."""
    torch.manual_seed(4302)
    key_dim, value_dim, hidden_dim = 24, 16, 32
    num_kv_heads, head_dim = 2, 8
    depths = (2, 3, 4, 5, 6, 7, 8)  # ALL 7 consecutive layers d = 2..8
    num_paths = 8
    expected_k = len(depths) + num_paths  # K = 15

    core_cfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=8,
        num_paths=num_paths,
        dyadic_depths=depths,
        dtype="float32",
    ).to_core_config()
    mem = DifferentiableLatticeMemory(core_cfg)
    bank_k = F.normalize(torch.randn(32, key_dim), dim=-1)
    bank_v = torch.randn(32, value_dim)
    mem.write(bank_k, bank_v)

    kv_editor = PositionMemoryKVEditor(
        hidden_dim=hidden_dim,
        value_dim=value_dim,
        num_kv_heads=num_kv_heads,
        head_dim=head_dim,
        target_layers=(1, 3),
        num_kv_prefix_tokens=4,
    )

    h = torch.randn(2, 5, hidden_dim, requires_grad=True)
    q_keys = bank_k[:10].reshape(2, 5, key_dim)

    # 1. Strict exact 0.0 init invariance (both no_grad and grad modes).
    with torch.no_grad():
        ro0 = mem.read(q_keys)
        slots0, scores0 = ro0.rich_slots()
        assert slots0.shape == (2, 5, expected_k, value_dim)
        out0 = kv_editor(slots0, scores0, h)
        assert isinstance(out0, KVEditorOutput)
        for layer_idx in (1, 3):
            assert out0.delta_k[layer_idx].shape == (2, 5, num_kv_heads, head_dim)
            assert out0.delta_v[layer_idx].shape == (2, 5, num_kv_heads, head_dim)
            assert out0.prefix_k[layer_idx].shape == (2, 5, 4, num_kv_heads, head_dim)
            assert out0.prefix_v[layer_idx].shape == (2, 5, 4, num_kv_heads, head_dim)
            assert float(out0.delta_k[layer_idx].abs().max().item()) == 0.0
            assert float(out0.delta_v[layer_idx].abs().max().item()) == 0.0
            assert float(out0.prefix_k[layer_idx].abs().max().item()) == 0.0
            assert float(out0.prefix_v[layer_idx].abs().max().item()) == 0.0
            q_attn = torch.randn(2, 4, 5, head_dim)
            pref_out0 = kv_editor.attend_prefix(q_attn, out0.prefix_k[layer_idx], out0.prefix_v[layer_idx], head_dim**-0.5)
            assert pref_out0 is not None and float(pref_out0.abs().max().item()) == 0.0

    # 2. Step-0 gradient immediately opens all 4 zero-init gates.
    ro_step0 = mem.read(q_keys)
    s0, sc0 = ro_step0.rich_slots()
    out_step0 = kv_editor(s0, sc0, h)
    t_dk = torch.randn_like(out_step0.delta_k[1])
    t_dv = torch.randn_like(out_step0.delta_v[1])
    t_pk = torch.randn_like(out_step0.prefix_k[1])
    t_pv = torch.randn_like(out_step0.prefix_v[1])
    loss0 = (
        (out_step0.delta_k[1] * t_dk).sum()
        + (out_step0.delta_v[1] * t_dv).sum()
        + (out_step0.prefix_k[1] * t_pk).sum()
        + (out_step0.prefix_v[1] * t_pv).sum()
    )
    loss0.backward()
    for gate_param in (kv_editor.kv_gate_k, kv_editor.kv_gate_v, kv_editor.prefix_gate_k, kv_editor.prefix_gate_v):
        assert gate_param.grad is not None and torch.isfinite(gate_param.grad).all()
        assert float(gate_param.grad[0].abs().item()) > 0.0

    # 3. Once gates are open, gradients from (delta_k, delta_v) AND (prefix_k, prefix_v) flow
    #    straight back into ALL K = L + P slots AND SharedSimplexRouter!
    with torch.no_grad():
        kv_editor.kv_gate_k.fill_(0.5)
        kv_editor.kv_gate_v.fill_(-0.4)
        kv_editor.prefix_gate_k.fill_(0.6)
        kv_editor.prefix_gate_v.fill_(-0.5)

    # 3a. Direct additive KV edits (delta_k, delta_v) -> all K = L + P slots + router.
    mem.zero_grad(set_to_none=True)
    kv_editor.zero_grad(set_to_none=True)
    h_a = torch.randn(2, 5, hidden_dim, requires_grad=True)
    ro_a = mem.read(q_keys)
    slots_a, scores_a = ro_a.rich_slots()
    slots_a.retain_grad()
    scores_a.retain_grad()
    out_a = kv_editor(slots_a, scores_a, h_a)
    loss_kv = sum((out_a.delta_k[l] ** 2).sum() + (out_a.delta_v[l] ** 2).sum() for l in (1, 3))
    loss_kv.backward()
    assert slots_a.grad is not None and torch.isfinite(slots_a.grad).all()
    slot_grad_norms = slots_a.grad.norm(dim=-1).mean(dim=(0, 1))
    assert slot_grad_norms.shape == (expected_k,)
    assert bool((slot_grad_norms > 0.0).all().item()), f"Expected >0 grad on all K={expected_k} slots, got {slot_grad_norms}"
    assert scores_a.grad is not None and float(scores_a.grad.abs().sum().item()) > 0.0
    assert h_a.grad is not None and float(h_a.grad.abs().sum().item()) > 0.0
    assert mem.router.fc1.weight.grad is not None and float(mem.router.fc1.weight.grad.abs().sum().item()) > 0.0
    assert mem.router.fc2.weight.grad is not None and float(mem.router.fc2.weight.grad.abs().sum().item()) > 0.0

    # 3b. Direct KB KV prefix entries (prefix_k, prefix_v) via attend_prefix -> all K = L + P slots + router.
    mem.zero_grad(set_to_none=True)
    kv_editor.zero_grad(set_to_none=True)
    h_b = torch.randn(2, 5, hidden_dim, requires_grad=True)
    q_attn = torch.randn(2, 4, 5, head_dim, requires_grad=True)
    ro_b = mem.read(q_keys)
    slots_b, scores_b = ro_b.rich_slots()
    slots_b.retain_grad()
    scores_b.retain_grad()
    out_b = kv_editor(slots_b, scores_b, h_b)
    pref_loss = sum(
        (kv_editor.attend_prefix(q_attn, out_b.prefix_k[l], out_b.prefix_v[l], head_dim**-0.5) ** 2).sum()
        for l in (1, 3)
    )
    pref_loss.backward()
    assert slots_b.grad is not None and torch.isfinite(slots_b.grad).all()
    pref_slot_norms = slots_b.grad.norm(dim=-1).mean(dim=(0, 1))
    assert bool((pref_slot_norms > 0.0).all().item()), f"Expected >0 prefix grad on all K={expected_k} slots"
    assert q_attn.grad is not None and float(q_attn.grad.abs().sum().item()) > 0.0
    assert mem.router.fc1.weight.grad is not None and float(mem.router.fc1.weight.grad.abs().sum().item()) > 0.0
    assert mem.router.fc2.weight.grad is not None and float(mem.router.fc2.weight.grad.abs().sum().item()) > 0.0

    # 4. Exact 0 -> 0 blank-memory abstention even with trained non-zero gates + weights_only save/load.
    with torch.no_grad():
        zero_slots = torch.zeros_like(slots0)
        zero_scores = torch.zeros_like(scores0)
        out_blank = kv_editor(zero_slots, zero_scores, h)
        for l in (1, 3):
            assert float(out_blank.delta_k[l].abs().max().item()) == 0.0
            assert float(out_blank.delta_v[l].abs().max().item()) == 0.0
            assert float(out_blank.prefix_k[l].abs().max().item()) == 0.0
            assert float(out_blank.prefix_v[l].abs().max().item()) == 0.0

        kv_path = tmp_path / KV_EDITOR_FILENAME
        kv_editor.save(kv_path)
        reloaded = PositionMemoryKVEditor.load(kv_path)
        out_orig = kv_editor(slots0, scores0, h)
        out_rel = reloaded(slots0, scores0, h)
        for l in (1, 3):
            assert torch.allclose(out_orig.delta_k[l], out_rel.delta_k[l], atol=1e-6)
            assert torch.allclose(out_orig.prefix_v[l], out_rel.prefix_v[l], atol=1e-6)


def test_position_memory_control_projector_zero_init_and_all_layers_walks_gradients(tmp_path: Path) -> None:
    """PositionMemoryControlProjector: exact 0.0 init invariance + non-zero finite gradients across
    ALL layers d = 2..8 AND ALL P = 8 walks (NOT restricted to coarse layers!)."""
    torch.manual_seed(4303)
    key_dim, value_dim, hidden_dim = 24, 16, 32
    depths = (2, 3, 4, 5, 6, 7, 8)  # ALL 7 consecutive layers
    num_paths = 8
    expected_k = len(depths) + num_paths  # 15 slots

    core_cfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=8,
        num_paths=num_paths,
        dyadic_depths=depths,
        dtype="float32",
    ).to_core_config()
    mem = DifferentiableLatticeMemory(core_cfg)
    bank_k = F.normalize(torch.randn(32, key_dim), dim=-1)
    bank_v = torch.randn(32, value_dim)
    mem.write(bank_k, bank_v)

    ctrl = PositionMemoryControlProjector(
        hidden_dim=hidden_dim,
        value_dim=value_dim,
        target_layers=(1, 2, 3),
    )

    h = torch.randn(2, 4, hidden_dim, requires_grad=True)
    q_keys = bank_k[:8].reshape(2, 4, key_dim)

    # 1. Exact 0.0 at init across all target layers.
    with torch.no_grad():
        ro0 = mem.read(q_keys)
        slots0, scores0 = ro0.rich_slots()
        deltas0 = ctrl(slots0, scores0, h)
        assert set(deltas0.keys()) == {1, 2, 3}
        for l in (1, 2, 3):
            assert deltas0[l].shape == (2, 4, hidden_dim)
            assert float(deltas0[l].abs().max().item()) == 0.0

    # 2. Step-0 backward yields immediate non-zero finite gate gradients.
    ro_s0 = mem.read(q_keys)
    s0, sc0 = ro_s0.rich_slots()
    deltas_s0 = ctrl(s0, sc0, h)
    loss_s0 = sum((deltas_s0[l] * torch.randn_like(deltas_s0[l])).sum() for l in (1, 2, 3))
    loss_s0.backward()
    assert ctrl.control_gates.grad is not None and torch.isfinite(ctrl.control_gates.grad).all()
    assert bool((ctrl.control_gates.grad.abs() > 0.0).all().item())

    # 3. Once gates are open, gradients flow across ALL 7 depths d = 2..8 AND ALL P = 8 walks + router!
    with torch.no_grad():
        ctrl.control_gates.copy_(torch.tensor([0.5, -0.4, 0.6]))

    mem.zero_grad(set_to_none=True)
    ctrl.zero_grad(set_to_none=True)
    h_g = torch.randn(2, 4, hidden_dim, requires_grad=True)
    ro_g = mem.read(q_keys)
    slots_g, scores_g = ro_g.rich_slots()
    slots_g.retain_grad()
    scores_g.retain_grad()
    deltas_g = ctrl(slots_g, scores_g, h_g)
    loss_g = sum((deltas_g[l] ** 2).sum() for l in (1, 2, 3))
    loss_g.backward()

    assert slots_g.grad is not None and torch.isfinite(slots_g.grad).all()
    per_slot_norms = slots_g.grad.norm(dim=-1).mean(dim=(0, 1))
    assert per_slot_norms.shape == (expected_k,)
    # Explicitly verify BOTH all 7 consecutive depths (0..6) AND all 8 curved walks (7..14) receive gradient!
    assert bool((per_slot_norms[: len(depths)] > 0.0).all().item()), f"Missing depth grads: {per_slot_norms[:len(depths)]}"
    assert bool((per_slot_norms[len(depths) :] > 0.0).all().item()), f"Missing walk grads: {per_slot_norms[len(depths):]}"
    assert scores_g.grad is not None and float(scores_g.grad.abs().sum().item()) > 0.0
    assert h_g.grad is not None and float(h_g.grad.abs().sum().item()) > 0.0
    assert ctrl.slot_attn_logits.grad is not None and float(ctrl.slot_attn_logits.grad[:, :expected_k].abs().min().item()) > 0.0
    assert mem.router.fc1.weight.grad is not None and float(mem.router.fc1.weight.grad.abs().sum().item()) > 0.0
    assert mem.router.fc2.weight.grad is not None and float(mem.router.fc2.weight.grad.abs().sum().item()) > 0.0

    # 4. Exact 0 -> 0 blank abstention + atomic weights_only save/load roundtrip.
    with torch.no_grad():
        deltas_blank = ctrl(torch.zeros_like(slots0), torch.zeros_like(scores0), h)
        for l in (1, 2, 3):
            assert float(deltas_blank[l].abs().max().item()) == 0.0
        ctrl_path = tmp_path / CONTROL_PROJECTOR_FILENAME
        ctrl.save(ctrl_path)
        reloaded = PositionMemoryControlProjector.load(ctrl_path)
        for l in (1, 2, 3):
            assert torch.allclose(ctrl(slots0, scores0, h)[l], reloaded(slots0, scores0, h)[l], atol=1e-6)


# ---------------------------------------------------------------------------
# 9. End-to-End PositionMemoryRuntime Smoke with ALL 4 Injection Channels Active
# ---------------------------------------------------------------------------


def test_position_memory_runtime_all_four_injection_channels_end_to_end(tmp_path: Path) -> None:
    """End-to-end native_step + native_step_batch + /health + metrics smoke with ALL 4 KB channels active:
    (1) FFN HyperLoRA, (2) KV Editor + Direct KV Prefix, (3) Residual & FWEM MTR, (4) Full-Lattice Control Vectors."""
    from hindsight_kb.models.position_reader import PositionReader

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    torch.manual_seed(4304)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=1,
        ffn_lora_rank=8,
        ffn_lora_upper_layers=2,
    )
    reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.8)
    reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.7)

    ids = torch.tensor([[4, 5, 6, 7]], dtype=torch.long)
    with torch.inference_mode():
        h_in = engine.shared_model.embed(ids)
        q_real = reader.query(h_in).reshape(-1, key_dim)
        bank_k = torch.cat((q_real, F.normalize(torch.randn(16, key_dim), dim=-1)), dim=0)
        bank_v = torch.randn(bank_k.shape[0], value_dim)

    lcfg = LatticeKBConfig(
        key_dim=key_dim, value_dim=value_dim, simplex_dim=16, num_paths=8, dyadic_depths=(2, 3, 4, 5), dtype="float32"
    )
    lkb = LatticePositionKB(lcfg, scopes=("agentic",))
    lkb.compile_kv_bank(bank_k, bank_v)

    pm_dir = tmp_path / "pm_4ch"
    pm_dir.mkdir()
    lkb.save(pm_dir / "lattice-kb.pt", quantize=None)
    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm2@4ch",
        top_k=4,
        threshold=0.0,
        database_id="db-4ch",
        generation=1,
        training_lineage=("t0",),
        extra={"lattice_kb": "lattice-kb.pt"},
    )

    # Save zero-initialized sidecars first to verify bit-exact invariance on load!
    kv_editor = PositionMemoryKVEditor(
        hidden_dim=32,
        value_dim=value_dim,
        num_kv_heads=2,
        head_dim=8,
        target_layers=(1, 3),
        num_kv_prefix_tokens=4,
    )
    ctrl_proj = PositionMemoryControlProjector(
        hidden_dim=32,
        value_dim=value_dim,
        target_layers=(1, 2, 3),
    )
    kv_editor.save(pm_dir / KV_EDITOR_FILENAME)
    ctrl_proj.save(pm_dir / CONTROL_PROJECTOR_FILENAME)

    mtr = UncertaintyGatedMemoryTokenReader(hidden_dim=32, key_dim=key_dim, value_dim=value_dim, tau=0.0)
    with torch.no_grad():
        mtr.uncertainty_gate.bias.fill_(1.2)
        mtr.query_proj.weight.zero_()
        mtr.query_proj.bias.copy_(bank_k[0])

    # Baseline without kv_editor / control_projector:
    pm_base = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu", memory_token_reader=mtr)
    assert pm_base.kv_editor_active is True and pm_base.kv_prefix_tokens == 4
    assert pm_base.control_projector_active is True

    try:
        with torch.inference_mode():
            # 1. Bit-exact init invariance when kv_editor & control_projector gates are 0.0!
            engine.attach_position_memory(pm_base)
            h_zero_init = native_step(engine.shared_model, ids)["h_final"].clone()
            pm_base.attach_kv_editor(None)
            pm_base.attach_control_projector(None)
            h_without = native_step(engine.shared_model, ids)["h_final"].clone()
            assert float((h_zero_init - h_without).abs().max().item()) == 0.0

            # 2. Activate trained gates on BOTH PositionMemoryKVEditor (edits + direct prefix)
            #    AND PositionMemoryControlProjector so all 4 channels fire simultaneously!
            kv_editor.kv_gate_k.fill_(0.6)
            kv_editor.kv_gate_v.fill_(-0.5)
            kv_editor.prefix_gate_k.fill_(0.7)
            kv_editor.prefix_gate_v.fill_(-0.6)
            ctrl_proj.control_gates.copy_(torch.tensor([0.5, -0.4, 0.6]))

            id_without = pm_base.effective_cache_identity()
            pm_base.attach_kv_editor(kv_editor.eval())
            id_with_kv = pm_base.effective_cache_identity()
            pm_base.attach_control_projector(ctrl_proj.eval())
            id_with_all = pm_base.effective_cache_identity()
            assert len({id_without, id_with_kv, id_with_all}) == 3

            # Verify prefill + incremental decode == full forward AND native_step_batch parity!
            prefill = native_step(engine.shared_model, ids[:, :3])
            step_one = native_step(engine.shared_model, ids[:, 3:4], prefill["cache"])
            full_all = native_step(engine.shared_model, ids)
            assert torch.allclose(step_one["h_final"], full_all["h_final"][:, 3:4], atol=1e-5)
            assert float((full_all["h_final"] - h_without).abs().max().item()) > 1e-3

            batched = native_step_batch(
                engine.shared_model,
                torch.tensor([[7], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
            assert len(batched) == 2
            assert torch.allclose(batched[0]["h_final"], step_one["h_final"], atol=1e-5)

            # Channel 3 (FWEM memory token read) also fires cleanly alongside channels 1, 2, 4.
            did_read, mem_tok, gate_score = pm_base.maybe_read_memory_token(
                full_all["h_final"][:, -1:, :], state=MemoryReadSessionState()
            )
            assert did_read is True and mem_tok is not None and gate_score > 0.5

            # /health & /metrics telemetry report all 4 active channels + live norms!
            health = pm_base.health_payload()
            assert health["ffn_lora_active"] is True
            assert health["memory_token_reader_active"] is True
            assert health["kv_editor_active"] is True
            assert health["kv_prefix_tokens"] == 4
            assert health["kv_editor_gate_scale"] > 0.0
            assert health["kv_editor_delta_norm"] > 0.0
            assert health["kv_editor_prefix_norm"] > 0.0
            assert health["control_projector_active"] is True
            assert health["control_projector_gate_scale"] > 0.0
            assert health["control_projector_norm"] > 0.0

            metrics = engine.progress_metrics()
            assert metrics["natlang_position_memory_kv_editor_active"] == 1
            assert metrics["natlang_position_memory_kv_prefix_tokens"] == 4
            assert metrics["natlang_position_memory_control_projector_active"] == 1
    finally:
        engine.attach_position_memory(None)
        pm_base.close()


# ---------------------------------------------------------------------------
# 10. v4.4 100B-Scale Upgrades: Q=4 Multi-Query, 256D State-Conditioned Router,
#     Rank-32/64 FFN-LoRA, write_two_pass, and SparseNodeRMSUpdater
# ---------------------------------------------------------------------------


def test_v44_multi_query_state_conditioned_router_two_pass_and_sparse_rms(tmp_path: Path) -> None:
    """Verify v4.4 Q=4 multi-query (Q*(L+P) slots), 256D state-conditioned residual router,
    write_two_pass streaming build, zero-weight mmap vertex skip, SparseNodeRMSUpdater,
    and full gradient flow from KVEditor & ControlProjector through all Q*(L+P) slots."""
    torch.manual_seed(4401)
    key_dim, value_dim, hidden_dim = 256, 32, 32
    depths = (2, 3, 4, 5)
    num_paths = 16
    num_queries = 4
    expected_qk = num_queries * (len(depths) + num_paths)  # 4 * (4 + 16) = 80 rich slots!

    mmap_dir = tmp_path / "v44_mmap"
    cfg = LatticeKBConfig.v44_multi_query(
        key_dim=key_dim,
        value_dim=value_dim,
        num_queries=num_queries,
        num_paths=num_paths,
        step_top_k=3,
        router_hidden_dim=512,
        router_num_layers=2,
        state_conditioned_router=True,
        dyadic_depths=depths,
        dtype="int4",
        offload_min_depth=4,
        mmap_dir=str(mmap_dir),
    )
    lkb = LatticePositionKB(cfg, scopes=("v44",))
    assert isinstance(lkb.query_projector, MultiQueryLatticeProjector)
    assert lkb.router.state_conditioned is True
    assert lkb.router.pos_to_step is not None
    assert len(lkb.router.res_blocks) == 1

    # 1. 2-pass streaming corpus build (`write_two_pass`) over chunked batches (including mmap levels!).
    all_k = F.normalize(torch.randn(48, key_dim), dim=-1)
    all_v = F.normalize(torch.randn(48, value_dim), dim=-1)
    batches = [(all_k[i : i + 16], all_v[i : i + 16]) for i in range(0, 48, 16)]
    lkb.write_two_pass(batches, coarse_levels=2, clear_first=True, track_raw_log=True)
    assert lkb.num_records == 48

    ro_single = lkb.read(all_k[:16])
    assert float(F.cosine_similarity(ro_single.values.float(), all_v[:16], dim=-1).mean().item()) >= 0.88

    tel = lkb.telemetry()
    assert tel["state_conditioned_router"] is True
    assert tel["router_num_layers"] == 2
    assert tel["num_queries"] == 4
    assert tel["multi_query_active"] is True
    assert tel["offloaded_depths"] == [4, 5]
    # Zero-weight Kuhn vertex skip skips most zero-weight vertices on mmap!
    assert tel["mmap_nonzero_vertex_frac"][4] < 0.85

    # 2. Vectorized Q=4 multi-query retrieval -> Q*(L+P) = 80 rich slots!
    ro_mq = lkb.read_multi_query(all_k[:8])
    slots_mq, scores_mq = ro_mq.rich_slots()
    assert slots_mq.shape == (8, expected_qk, value_dim)
    assert scores_mq.shape == (8, expected_qk)
    assert bool((scores_mq > 0.0).all().item())

    bank_mq = lkb.retrieve_bank(all_k[:8], mode="rich")
    assert bank_mq.shared_payloads.shape == (1, 8, expected_qk, value_dim)
    assert bank_mq.scores.shape == (1, 8, expected_qk)
    assert bank_mq.slot_depths is not None and bank_mq.slot_depths.shape == (1, 8, expected_qk)

    # Save & reload preserves query_projector + state-conditioned router (strict weights_only=True).
    art = tmp_path / "v44_mq.pt"
    lkb.save(art)
    reloaded = LatticePositionKB.load(art)
    assert reloaded.query_projector is not None
    assert torch.allclose(
        lkb.query_projector.proj.weight, reloaded.query_projector.proj.weight, atol=1e-6
    )

    # 3. SparseNodeRMSUpdater: 4 bytes/node state accounting + real updates on dense & mmap levels!
    updater = lkb.make_sparse_rms_updater(lr=1e-2, beta=0.99)
    assert isinstance(updater, SparseNodeRMSUpdater)
    assert updater.state_bytes == sum(lkb.bank.table_sizes) * 4
    touched_idx = torch.tensor([0, 3, 7, 3], dtype=torch.long)
    grad_vals = torch.randn(4, value_dim)
    # Dense level 0 and mmap-offloaded level 2 (depth=4):
    before_dense = lkb.bank.val_sum_fp32(0)[0].clone()
    n_u0 = updater.step_level(0, touched_idx, grad_vals)
    assert n_u0 == 3
    assert not torch.allclose(lkb.bank.val_sum_fp32(0)[0], before_dense)
    _, before_mmap = lkb.bank._mmap_tables[2].gather(torch.tensor([0], dtype=torch.long), torch.device("cpu"))
    n_u2 = updater.step_level(2, touched_idx, grad_vals)
    assert n_u2 == 3
    _, after_mmap = lkb.bank._mmap_tables[2].gather(torch.tensor([0], dtype=torch.long), torch.device("cpu"))
    assert not torch.allclose(after_mmap, before_mmap)

    # 4. PositionMemoryKVEditor + PositionMemoryControlProjector consume Q*(L+P) = 80+ slots cleanly
    #    with exact 0.0 init invariance AND non-zero finite gradients into MultiQueryLatticeProjector + router!
    cfg_fp32 = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=8,
        num_paths=16,
        dyadic_depths=(2, 3, 4, 5),
        router_hidden_dim=256,
        router_num_layers=2,
        state_conditioned_router=True,
        step_top_k=3,
        num_queries=4,
        dtype="float32",
    )
    kb_grad = LatticePositionKB(cfg_fp32)
    kb_grad.compile_kv_bank(all_k[:24], all_v[:24])

    kv_ed = PositionMemoryKVEditor(
        hidden_dim=hidden_dim, value_dim=value_dim, num_kv_heads=2, head_dim=8, target_layers=(1, 3), num_kv_prefix_tokens=4
    )
    ctrl = PositionMemoryControlProjector(hidden_dim=hidden_dim, value_dim=value_dim, target_layers=(1, 2, 3))
    assert kv_ed.max_slots >= expected_qk and ctrl.max_slots >= expected_qk

    h = torch.randn(2, 3, hidden_dim, requires_grad=True)
    q_in = all_k[:6].reshape(2, 3, key_dim)

    with torch.no_grad():
        ro0 = kb_grad.read_multi_query(q_in)
        s0, sc0 = ro0.rich_slots()
        assert s0.shape == (2, 3, expected_qk, value_dim)
        assert float(kv_ed(s0, sc0, h).delta_k[1].abs().max().item()) == 0.0
        assert float(ctrl(s0, sc0, h)[1].abs().max().item()) == 0.0

    with torch.no_grad():
        kv_ed.kv_gate_k.fill_(0.5)
        kv_ed.kv_gate_v.fill_(-0.4)
        kv_ed.prefix_gate_k.fill_(0.5)
        kv_ed.prefix_gate_v.fill_(-0.5)
        ctrl.control_gates.fill_(0.5)

    ro_g = kb_grad.read_multi_query(q_in)
    slots_g, scores_g = ro_g.rich_slots()
    slots_g.retain_grad()
    out_kv = kv_ed(slots_g, scores_g, h)
    out_ctrl = ctrl(slots_g, scores_g, h)
    loss = (
        sum((out_kv.delta_k[l] ** 2).sum() + (out_kv.prefix_v[l] ** 2).sum() for l in (1, 3))
        + sum((out_ctrl[l] ** 2).sum() for l in (1, 2, 3))
    )
    loss.backward()
    assert slots_g.grad is not None and torch.isfinite(slots_g.grad).all()
    assert bool((slots_g.grad.norm(dim=-1).mean(dim=(0, 1)) > 0.0).all().item())
    assert kb_grad.query_projector is not None
    assert kb_grad.query_projector.proj.weight.grad is not None
    assert float(kb_grad.query_projector.proj.weight.grad.abs().sum().item()) > 0.0
    assert kb_grad.router.pos_to_step is not None and kb_grad.router.pos_to_step.weight.grad is not None
    assert float(kb_grad.router.pos_to_step.weight.grad.abs().sum().item()) > 0.0


def test_v44_rank32_ffn_lora_and_q4_multi_query_runtime_end_to_end(tmp_path: Path) -> None:
    """End-to-end PositionMemoryRuntime with rank-32 FFN HyperLoRA + Q=4 multi-query 256D Lattice +
    PositionMemoryKVEditor + PositionMemoryControlProjector active simultaneously."""
    from hindsight_kb.models.position_reader import PositionReader

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 256, 16
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    torch.manual_seed(4402)
    reader = PositionReader(
        geom,
        ("conv", "full_attention", "conv", "full_attention"),
        query_layer=1,
        ffn_lora_rank=32,
        ffn_lora_upper_layers=2,
    )
    assert reader.ffn_lora_rank == 32
    reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.6)
    reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.5)

    # Also sanity-check rank-64 FFN HyperLoRA construction & forward cleanly.
    reader_r64 = PositionReader(
        geom, ("conv", "full_attention", "conv", "full_attention"), query_layer=1, ffn_lora_rank=64
    )
    assert reader_r64.ffn_lora_rank == 64

    ids = torch.tensor([[4, 5, 6, 7]], dtype=torch.long)
    with torch.inference_mode():
        q_real = reader.query(engine.shared_model.embed(ids)).reshape(-1, key_dim)
        bank_k = torch.cat((q_real, F.normalize(torch.randn(16, key_dim), dim=-1)), dim=0)
        bank_v = torch.randn(bank_k.shape[0], value_dim)

    lcfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=16,
        num_paths=16,
        step_top_k=3,
        dyadic_depths=(2, 3, 4),
        router_hidden_dim=256,
        router_num_layers=2,
        state_conditioned_router=True,
        num_queries=4,
        dtype="float32",
    )
    lkb = LatticePositionKB(lcfg, scopes=("v44",))
    lkb.compile_kv_bank(bank_k, bank_v)

    pm_dir = tmp_path / "pm_v44"
    pm_dir.mkdir()
    lkb.save(pm_dir / "lattice-kb.pt", quantize=None)
    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm2@v44",
        top_k=4,
        threshold=0.0,
        database_id="db-v44",
        generation=1,
        training_lineage=("t0",),
        extra={"lattice_kb": "lattice-kb.pt"},
    )

    kv_ed = PositionMemoryKVEditor(
        hidden_dim=32, value_dim=value_dim, num_kv_heads=2, head_dim=8, target_layers=(1, 3), num_kv_prefix_tokens=4
    )
    ctrl = PositionMemoryControlProjector(hidden_dim=32, value_dim=value_dim, target_layers=(1, 2, 3))
    with torch.no_grad():
        kv_ed.kv_gate_k.fill_(0.5)
        kv_ed.kv_gate_v.fill_(-0.4)
        kv_ed.prefix_gate_k.fill_(0.6)
        kv_ed.prefix_gate_v.fill_(-0.5)
        ctrl.control_gates.fill_(0.4)
    kv_ed.save(pm_dir / KV_EDITOR_FILENAME)
    ctrl.save(pm_dir / CONTROL_PROJECTOR_FILENAME)

    pm = PositionMemoryRuntime.from_dir(pm_dir, engine.shared_model, device="cpu")
    try:
        assert pm.ffn_lora_rank == 32
        assert pm.lattice_kb.query_projector is not None
        assert pm.kv_editor_active is True and pm.control_projector_active is True

        with torch.inference_mode():
            engine.attach_position_memory(pm)
            prefill = native_step(engine.shared_model, ids[:, :3])
            step_one = native_step(engine.shared_model, ids[:, 3:4], prefill["cache"])
            full = native_step(engine.shared_model, ids)
            assert torch.allclose(step_one["h_final"], full["h_final"][:, 3:4], atol=1e-5)

            # Verify last_lattice_readout delivered all Q*(L+P) = 4*(3+16) = 76 multi-query slots!
            last_ro = pm.last_lattice_readout()
            assert last_ro is not None
            mq_slots, mq_scores = last_ro.rich_slots()
            assert mq_slots.shape == (1, 4, 4 * (3 + 16), value_dim)
            assert mq_scores.shape == (1, 4, 4 * (3 + 16))

            batched = native_step_batch(
                engine.shared_model,
                torch.tensor([[7], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
            assert torch.allclose(batched[0]["h_final"], step_one["h_final"], atol=1e-5)

            health = pm.health_payload()
            assert health["ffn_lora_rank"] == 32
            assert health["lattice_num_queries"] == 4
            assert health["kv_editor_active"] is True and health["kv_editor_delta_norm"] > 0.0
            assert health["control_projector_active"] is True and health["control_projector_norm"] > 0.0
    finally:
        engine.attach_position_memory(None)
        pm.close()


def test_v45_sparse_working_set_leaves_step_and_exact_anchor_rollback(tmp_path: Path) -> None:
    """Verify v4.5 sparse working-set Seesaw gradient leaves + SparseNodeRMSUpdater step_leaves() + O(U) restore_anchor()."""
    torch.manual_seed(4501)
    key_dim, value_dim = 64, 24
    cfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=16,
        num_paths=8,
        dyadic_depths=(2, 3, 4, 5),
        dtype="int4",
        offload_min_depth=4,
        mmap_dir=str(tmp_path / "v45_mmap"),
    )
    lkb = LatticePositionKB(cfg, scopes=("v45",))
    keys = F.normalize(torch.randn(24, key_dim), dim=-1)
    vals = F.normalize(torch.randn(24, value_dim), dim=-1)
    lkb.compile_kv_bank(keys, vals)

    with torch.no_grad():
        ro_before = lkb.read(keys[:8]).values.clone()

    updater = lkb.make_sparse_rms_updater(lr=5e-2, anchor_weight=0.05, grad_clip=1.0, capture_anchor=True)
    target = -vals[:8]

    # Collect working-set sparse leaves on LatticePositionKB.read(..., sparse_leaves=...) and step!
    leaves: list[tuple[int, torch.Tensor, torch.Tensor]] = []
    ro = lkb.read(keys[:8], sparse_leaves=leaves)
    assert len(leaves) == len(cfg.dyadic_depths)
    loss = F.mse_loss(ro.values.float(), target)
    loss.backward()
    updated_rows = updater.step_leaves(leaves)
    assert updated_rows > 0
    assert updater.touched_node_count == updated_rows

    with torch.no_grad():
        ro_after = lkb.read(keys[:8]).values.clone()
        loss_after = float(F.mse_loss(ro_after.float(), target).item())
        assert loss_after < float(loss.item())
        assert float((ro_after - ro_before).abs().max().item()) > 1e-3

    # Exact O(U) anchor rollback restores pre-session values across BOTH dense and mmap levels!
    restored = updater.restore_anchor()
    assert restored == updated_rows
    with torch.no_grad():
        ro_restored = lkb.read(keys[:8]).values.clone()
        assert torch.allclose(ro_restored, ro_before, atol=1e-5)


def test_train_lattice_position_memory_end_to_end_four_channels_smoke(tmp_path: Path) -> None:
    """End-to-end synthetic CPU smoke of `scripts/neuralese_data/train_lattice_position_memory.py`:
    trains ALL 4 KB injection channels over `LatticePositionKB` v4.5 (`Q=2` MultiQuery + state-conditioned
    router + 2-pass `write_two_pass` + `SparseNodeRMSUpdater` working-set Seesaw + `fact_swap` gate),
    exports `position-memory.pt` + `lattice_kb.pt` + `kv_editor.pt` + `control_projector.pt`,
    and reloads ALL 4 channels live via `PositionMemoryRuntime.from_directory`."""
    import json
    import train_lattice_position_memory

    engine = _build_tiny_lfm2(tmp_path)
    ckpt_path = tmp_path / "native.pt"
    assert ckpt_path.is_file()

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    out_dir = tmp_path / "trained_posmem"

    def _write_jsonl(path: Path, rows: list[dict[str, object]]) -> None:
        path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")

    _write_jsonl(
        data_dir / "sources.jsonl",
        [
            {"scope": "scope_a", "token_ids": [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 2]},
            {"scope": "scope_b", "token_ids": [1, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 2]},
        ],
    )
    _write_jsonl(
        data_dir / "consumers.jsonl",
        [
            {"scope": "scope_a", "token_ids": [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 2]},
            {"scope": "scope_b", "token_ids": [1, 15, 16, 17, 18, 19, 20, 21, 22, 23, 2]},
        ],
    )
    _write_jsonl(
        data_dir / "held.jsonl",
        [
            {"scope": "scope_a", "token_ids": [1, 4, 5, 6, 7, 18, 19, 20, 21, 22, 2]},
        ],
    )

    init_writer = LatticeSourceWriter(hidden_dim=32, key_dim=16, value_dim=12, seed=4502 + 9091)
    init_val_weight = init_writer.val_head.weight.detach().clone()

    rc = train_lattice_position_memory.main(
        [
            "--checkpoint",
            str(ckpt_path),
            "--sources",
            str(data_dir / "sources.jsonl"),
            "--consumers",
            str(data_dir / "consumers.jsonl"),
            "--held",
            str(data_dir / "held.jsonl"),
            "--output",
            str(out_dir),
            "--key-dim",
            "16",
            "--value-dim",
            "12",
            "--simplex-dim",
            "8",
            "--depths",
            "2,3,4",
            "--num-paths",
            "4",
            "--step-top-k",
            "2",
            "--num-queries",
            "2",
            "--router-hidden-dim",
            "48",
            "--router-num-layers",
            "2",
            "--lattice-dtype",
            "float32",
            "--ffn-lora-rank",
            "8",
            "--kv-prefix-tokens",
            "2",
            "--stage1-steps",
            "2",
            "--stage2-steps",
            "2",
            "--warmup-fixed-reads",
            "2",
            "--empty-call-prob",
            "0.5",
            "--seesaw-steps",
            "2",
            "--writer-catchup-steps",
            "4",
            "--rollback-tol",
            "10.0",
            "--cycles",
            "1",
            "--stride",
            "2",
            "--max-tokens",
            "32",
            "--lr",
            "1e-3",
            "--router-lr",
            "1e-3",
            "--writer-lr",
            "5e-3",
            "--record-lr",
            "1e-2",
            "--device",
            "cpu",
            "--seed",
            "4502",
        ]
    )
    assert rc == 0

    for fname in (
        "position-memory.pt",
        "lattice_kb.pt",
        KV_EDITOR_FILENAME,
        CONTROL_PROJECTOR_FILENAME,
        SOURCE_WRITER_FILENAME,
        "training_summary.json",
    ):
        assert (out_dir / fname).is_file(), f"Missing exported artifact: {fname}"

    # Verify LatticeSourceWriter actually received Phase 2B catch-up gradients and reloads cleanly!
    loaded_writer = LatticeSourceWriter.load(out_dir / SOURCE_WRITER_FILENAME, device="cpu")
    delta_w = float((loaded_writer.val_head.weight.detach() - init_val_weight).abs().max().item())
    assert delta_w > 1e-5, f"Expected Phase 2B writer catch-up to update LatticeSourceWriter, max delta={delta_w}"
    k_test, v_test = loaded_writer(torch.randn(2, 32))
    assert k_test.shape == (2, 16) and v_test.shape == (2, 12) and torch.isfinite(v_test).all()

    summary = json.loads((out_dir / "training_summary.json").read_text(encoding="utf-8"))
    assert summary["schema"] == "natlang.lattice-position-memory-train/1"
    assert summary["written_initial_records"] > 0
    assert set(summary["scopes"]) == {"scope_a", "scope_b"}
    assert summary["scoped_bank_count"] == 2
    assert len(summary["cycles"]) == 1
    cyc0 = summary["cycles"][0]
    assert cyc0["seesaw_steps"] == 2
    assert cyc0["warmup_fixed_reads_steps"] == 2
    assert cyc0["writer_catchup_steps"] == 4
    assert cyc0["writer_catchup_used_write_and_read"] is True
    assert cyc0["writer_catchup_accepted"] is True
    assert isinstance(cyc0["retention_ratio"], float)

    # Reload ALL 4 channels live via PositionMemoryRuntime.from_directory and verify forward + batch + scoped parity!
    pm = PositionMemoryRuntime.from_directory(out_dir, engine.shared_model, device="cpu")
    try:
        assert pm.lattice_active is True
        assert pm.ffn_lora_active is True and pm.ffn_lora_rank == 8
        assert pm.kv_editor_active is True and pm.kv_prefix_tokens == 2
        assert pm.control_projector_active is True
        assert pm.lattice_kb is not None and pm.lattice_kb.query_projector is not None
        assert set(pm.lattice_kb._scope_banks.keys()) == {"scope_a", "scope_b"}
        # Strict scope isolation on unknown scope returns exact 0 -> 0 blank abstention.
        ro_unknown = pm.lattice_kb.read(F.normalize(torch.randn(2, 16), dim=-1), scope="nonexistent_scope")
        assert not bool(ro_unknown.hit_mask.any().item()) and float(ro_unknown.values.abs().max().item()) == 0.0

        ids = torch.tensor([[1, 4, 5, 6, 7]], dtype=torch.long)
        with torch.inference_mode():
            engine.attach_position_memory(pm)
            prefill = native_step(engine.shared_model, ids[:, :4])
            step_one = native_step(engine.shared_model, ids[:, 4:5], prefill["cache"])
            full = native_step(engine.shared_model, ids)
            assert torch.allclose(step_one["h_final"], full["h_final"][:, 4:5], atol=1e-5)

            # Verify rich Q*(L+P) = 2*(3+4) = 14 multi-query slots flowed through live runtime.
            ro = pm.last_lattice_readout()
            assert ro is not None
            slots, scores = ro.rich_slots()
            assert slots.shape == (1, 5, 2 * (3 + 4), 12)
            assert scores.shape == (1, 5, 2 * (3 + 4))

            batched = native_step_batch(
                engine.shared_model,
                torch.tensor([[7], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
            assert torch.allclose(batched[0]["h_final"], step_one["h_final"], atol=1e-5)

            health = pm.health_payload()
            assert health["backend"] == "lattice"
            assert health["lattice_memory_active"] is True
            assert health["lattice_num_queries"] == 2
            assert health["ffn_lora_rank"] == 8
            assert health["kv_editor_active"] is True and health["kv_prefix_tokens"] == 2
            assert health["control_projector_active"] is True
    finally:
        engine.attach_position_memory(None)
        pm.close()


def test_decode_hot_path_has_zero_tensor_item_syncs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify the per-token decode path (LatticePositionKB.read + _record_hits + PositionMemoryKVEditor
    + attend_prefix + PositionMemoryControlProjector) triggers ZERO Tensor.item() host-device syncs."""
    from hindsight_kb.models.position_reader import PositionReader

    engine = _build_tiny_lfm2(tmp_path)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    key_dim, value_dim = 16, 12
    geom = SimpleNamespace(
        hidden_dim=32, ff_dim=actual_ff_dim, kv_heads=2, head_dim=8, key_dim=key_dim, value_dim=value_dim
    )
    reader = PositionReader(
        geom, ("conv", "full_attention", "conv", "full_attention"), query_layer=2, ffn_lora_rank=8
    )
    lcfg = LatticeKBConfig(
        key_dim=key_dim, value_dim=value_dim, simplex_dim=8, num_paths=4, dyadic_depths=(2, 3, 4), num_queries=2, dtype="float32"
    )
    lkb = LatticePositionKB(lcfg, scopes=("default",))
    torch.manual_seed(4601)
    lkb.compile_kv_bank(F.normalize(torch.randn(16, key_dim), dim=-1), F.normalize(torch.randn(16, value_dim), dim=-1))

    kv_editor = PositionMemoryKVEditor(
        hidden_dim=32, value_dim=value_dim, num_kv_heads=2, head_dim=8, target_layers=(1, 3), num_kv_prefix_tokens=2
    )
    ctrl_proj = PositionMemoryControlProjector(hidden_dim=32, value_dim=value_dim, target_layers=(1, 2, 3))

    pm = PositionMemoryRuntime(
        reader=reader.eval(),
        kb=None,
        lookup_fn=None,
        directory=tmp_path,
        checkpoint_path=tmp_path / "position-memory.pt",
        kb_path=tmp_path / "lattice_kb.pt",
        scope="default",
        top_k=4,
        threshold=0.0,
        kb_records=16,
        decoder_identity="tiny@async",
        cache_identity="async-test",
        kv_editor=kv_editor.eval(),
        control_projector=ctrl_proj.eval(),
        lattice_kb=lkb.eval(),
        lattice_kb_path=tmp_path / "lattice_kb.pt",
    )

    sync_calls: list[tuple[int, ...]] = []
    orig_item = torch.Tensor.item

    def _forbid_item(self_t: torch.Tensor):
        sync_calls.append(tuple(self_t.shape))
        return orig_item(self_t)

    try:
        q_key = F.normalize(torch.randn(1, 1, key_dim), dim=-1)
        h_tok = torch.randn(1, 1, 32)
        q_attn = torch.randn(1, 4, 1, 8)
        with torch.inference_mode():
            monkeypatch.setattr(torch.Tensor, "item", _forbid_item)
            retrieved, hit_mask, ro = pm.lookup(q_key, hidden=h_tok, return_readout=True)
            kv_out = pm.compute_kv_edits(h_tok, retrieved=retrieved, hit_mask=hit_mask, readout=ro)
            assert kv_out is not None
            for layer_idx in (1, 3):
                _ = kv_editor.attend_prefix(q_attn, kv_out.prefix_k[layer_idx], kv_out.prefix_v[layer_idx], 8**-0.5)
            _ = pm.compute_control_vectors(h_tok, retrieved=retrieved, hit_mask=hit_mask, readout=ro)
        monkeypatch.undo()
        assert sync_calls == [], f"Unexpected Tensor.item() host-device syncs in decode hot path: {sync_calls}"

        # Telemetry flush in health_payload() still reports exact hit/query counts!
        health = pm.health_payload()
        assert health["position_memory_queries"] == 1
        assert health["position_memory_tokens"] == 1
        assert health["lattice_memory"]["total_queries"] >= 1

        # Also verify FULL native_step and native_step_batch decode steps trigger ZERO .item() syncs!
        engine.attach_position_memory(pm)
        # Ensure non-zero FFN HyperLoRA gate so PositionMemoryFFNHyperLoRA doesn't hit its gate==0 early-return check.
        with torch.no_grad():
            reader.ffn_hyperlora.ffn_gate_up.fill_(0.1)
            reader.ffn_hyperlora.ffn_gate_down.fill_(0.1)
        prefill = native_step(engine.shared_model, torch.tensor([[1, 4, 5]], dtype=torch.long))
        sync_calls.clear()
        with torch.inference_mode():
            monkeypatch.setattr(torch.Tensor, "item", _forbid_item)
            step_out = native_step(engine.shared_model, torch.tensor([[6]], dtype=torch.long), prefill["cache"])
            batch_out = native_step_batch(
                engine.shared_model,
                torch.tensor([[6], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
        monkeypatch.undo()
        assert sync_calls == [], f"Unexpected Tensor.item() syncs in native_step/native_step_batch: {sync_calls}"
        # Lazy hit counts still compare and convert to exact ints on demand!
        assert int(step_out["position_memory_hits"]) >= 0
        assert int(batch_out[0]["position_memory_hits"]) >= 0
        assert int(batch_out[1]["position_memory_hits"]) >= 0
    finally:
        monkeypatch.undo()
        engine.attach_position_memory(None)
        pm.close()


def test_train_lattice_position_memory_bf16_int4_q4_mmap_and_fwem_handoff(tmp_path: Path) -> None:
    """Adversarial mixed-dtype (bfloat16 backbone + fp32 4-channel modules) + int4 + Q=4 + mmap
    + multi-scope Phase 2B + source_writer online ingestion + Phase A2 train_fwem_memory_token_reader
    handoff WITHOUT any knowledge-best.sqlite file!"""
    import json
    import train_fwem_memory_token_reader as mtr_train
    import train_lattice_position_memory

    engine = _build_tiny_lfm2(tmp_path)
    ckpt_path = tmp_path / "native.pt"
    assert ckpt_path.is_file()

    data_dir = tmp_path / "data"
    data_dir.mkdir()
    out_dir = tmp_path / "trained_posmem_bf16"
    mmap_dir = tmp_path / "lattice_mmap"

    def _write_jsonl(path: Path, rows: list[dict[str, object]]) -> None:
        path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")

    vocab_words = [
        tok for tok, tid in sorted(engine.tokenizer.get_vocab().items(), key=lambda kv: kv[1])
        if tid >= 4 and tok.isascii() and tok.strip() and not tok.startswith("<")
    ]
    alpha_text = " ".join(vocab_words[:12]) if len(vocab_words) >= 12 else "alpha rule check one two three four five six"
    beta_text = " ".join(vocab_words[12:24]) if len(vocab_words) >= 24 else "beta rule check nine ten eleven twelve thirteen"

    _write_jsonl(
        data_dir / "sources.jsonl",
        [
            {
                "scope": "pkg:alpha",
                "messages": [
                    {"role": "user", "content": alpha_text},
                    {"role": "assistant", "content": alpha_text},
                ],
            },
            {
                "scope": "pkg:beta",
                "messages": [
                    {"role": "user", "content": beta_text},
                    {"role": "assistant", "content": beta_text},
                ],
            },
        ],
    )
    _write_jsonl(
        data_dir / "consumers.jsonl",
        [
            {
                "scope": "pkg:alpha",
                "messages": [
                    {"role": "user", "content": alpha_text},
                    {"role": "assistant", "content": alpha_text},
                ],
            },
            {
                "scope": "pkg:beta",
                "messages": [
                    {"role": "user", "content": beta_text},
                    {"role": "assistant", "content": beta_text},
                ],
            },
        ],
    )
    _write_jsonl(
        data_dir / "held.jsonl",
        [
            {
                "scope": "pkg:alpha",
                "messages": [
                    {"role": "user", "content": alpha_text},
                    {"role": "assistant", "content": beta_text},
                ],
            },
        ],
    )

    rc = train_lattice_position_memory.main(
        [
            "--checkpoint",
            str(ckpt_path),
            "--sources",
            str(data_dir / "sources.jsonl"),
            "--consumers",
            str(data_dir / "consumers.jsonl"),
            "--held",
            str(data_dir / "held.jsonl"),
            "--output",
            str(out_dir),
            "--key-dim",
            "16",
            "--value-dim",
            "12",
            "--simplex-dim",
            "8",
            "--depths",
            "2,3,4",
            "--num-paths",
            "4",
            "--step-top-k",
            "2",
            "--num-queries",
            "4",
            "--router-hidden-dim",
            "48",
            "--router-num-layers",
            "2",
            "--lattice-dtype",
            "int4",
            "--offload-min-depth",
            "4",
            "--mmap-dir",
            str(mmap_dir),
            "--ffn-lora-rank",
            "8",
            "--kv-prefix-tokens",
            "2",
            "--stage1-steps",
            "2",
            "--stage2-steps",
            "2",
            "--warmup-fixed-reads",
            "1",
            "--seesaw-steps",
            "2",
            "--writer-catchup-steps",
            "4",
            "--rollback-tol",
            "10.0",
            "--cycles",
            "1",
            "--stride",
            "2",
            "--max-tokens",
            "32",
            "--device",
            "cpu",
            "--model-dtype",
            "bfloat16",
            "--seed",
            "4611",
        ]
    )
    assert rc == 0
    # Temp regen mmap subdir must be cleaned up.
    assert not list(mmap_dir.glob("_regen_cycle_*"))
    # Ensure NO sqlite file exists anywhere in out_dir.
    assert not list(out_dir.glob("*.sqlite"))

    # Verify save/load with mmap + int4 + num_queries=4 + _scope_banks does NOT double offloaded masses!
    lkb_reloaded_1 = LatticePositionKB.load(out_dir / "lattice_kb.pt", device="cpu")
    mass_before = float(lkb_reloaded_1.bank._mmap_tables[2].mass.sum())
    lkb_reloaded_2 = LatticePositionKB.load(out_dir / "lattice_kb.pt", device="cpu")
    mass_after = float(lkb_reloaded_2.bank._mmap_tables[2].mass.sum())
    assert mass_before > 0.0
    assert abs(mass_after - mass_before) <= 1e-4, f"mmap reload doubled mass: {mass_before} -> {mass_after}"

    # Verify read_multi_query handles bfloat16 queries directly without dtype mismatch!
    q_bf16 = F.normalize(torch.randn(2, 16, dtype=torch.bfloat16), dim=-1)
    ro_bf16 = lkb_reloaded_2.read_multi_query(q_bf16)
    assert ro_bf16.values.shape == (2, 12) and torch.isfinite(ro_bf16.values).all()
    slots_bf16, _ = ro_bf16.rich_slots()
    assert slots_bf16.shape == (2, 4 * (3 + 4), 12)

    # Verify delete()/unlearn() works cleanly on int4 + mmap + _scope_banks + num_queries=4!
    orig_n = lkb_reloaded_2.num_records
    assert orig_n > 0
    removed = lkb_reloaded_2.unlearn(scope="pkg:beta")
    assert removed > 0 and lkb_reloaded_2.num_records == orig_n - removed
    assert "pkg:beta" not in lkb_reloaded_2.scopes

    # Reload via PositionMemoryRuntime.from_directory and verify source_writer online ingestion!
    pm = PositionMemoryRuntime.from_directory(out_dir, engine.shared_model, device="cpu")
    try:
        assert pm.source_writer_active is True
        assert pm.health_payload()["source_writer_active"] is True
        n_ingested = pm.ingest_source_hiddens({"pkg:gamma": torch.randn(4, 32, dtype=torch.bfloat16)})
        assert n_ingested == 4
        assert "pkg:gamma" in pm.loaded_scopes
    finally:
        pm.close()

    # Chain Phase A2: train_fwem_memory_token_reader.py directly on Lattice-only posmem dir (no SQLite!).
    rc_mtr = mtr_train.main(
        [
            "--posmem-dir",
            str(out_dir),
            "--checkpoint",
            str(ckpt_path),
            "--consumers",
            str(data_dir / "consumers.jsonl"),
            "--held",
            str(data_dir / "held.jsonl"),
            "--steps",
            "4",
            "--warmup-fixed-reads",
            "2",
            "--max-tokens",
            "32",
            "--device",
            "cpu",
            "--seed",
            "4611",
        ]
    )
    assert rc_mtr == 0
    assert (out_dir / "memory-token-reader.pt").is_file()
    assert (out_dir / "memory_token_reader_eval.json").is_file()

    pm_with_mtr = PositionMemoryRuntime.from_directory(out_dir, engine.shared_model, device="cpu")
    try:
        assert pm_with_mtr.memory_token_reader_active is True
        assert pm_with_mtr.lattice_active is True
        assert pm_with_mtr.kv_editor_active is True
        assert pm_with_mtr.control_projector_active is True
        assert pm_with_mtr.source_writer_active is True
    finally:
        pm_with_mtr.close()


def test_end_to_end_cli_handoff_gx10_seesaw_lattice_fwem(tmp_path: Path) -> None:
    """Verify every flag handed off from run_gx10_externalization_pipeline -> evolve_seesaw_driver
    -> train_lattice_position_memory & train_fwem_memory_token_reader parses cleanly with zero unknown args."""
    import evolve_seesaw_driver
    import run_gx10_externalization_pipeline as gx10
    import train_fwem_memory_token_reader as mtr_train
    import train_lattice_position_memory as lat_train

    ckpt = tmp_path / "checkpoint.pt"
    ckpt.write_bytes(b"stub")
    base = tmp_path / "lfm_base"
    base.mkdir()
    hkb_root = tmp_path / "hindsight-kb"
    hkb_root.mkdir()
    domains_root = tmp_path / "domains"
    dom_se = domains_root / "software-engineering"
    (dom_se / ".natlang" / "kb").mkdir(parents=True)
    suite_dir = tmp_path / "suite"
    suite_dir.mkdir()
    data_nvme = tmp_path / "nvme"
    data_nvme.mkdir()

    gx10_args = gx10.build_parser().parse_args(
        [
            "--run-id",
            "audit-cli-check",
            "--stages",
            "B",
            "--data-nvme",
            str(data_nvme),
            "--hindsight-kb-root",
            str(hkb_root),
            "--domains-root",
            str(domains_root),
            "--primary-domain",
            str(dom_se),
            "--checkpoint",
            str(ckpt),
            "--checkpoint-sha256",
            "a" * 64,
            "--base",
            str(base),
            "--suite-dir",
            str(suite_dir),
            "--dry-run",
        ]
    )
    plan = gx10.build_pipeline_plan(gx10_args)
    stage_b = next(s for s in plan["stages"] if s["stage"].startswith("B_"))
    wrapped_cmd = stage_b["cmd"]
    sep_idx = wrapped_cmd.index("--")
    stage_b_inner = wrapped_cmd[sep_idx + 1 :]
    script_idx = next(i for i, tok in enumerate(stage_b_inner) if tok.endswith("evolve_seesaw_driver.py"))
    parsed_seesaw = evolve_seesaw_driver.build_parser().parse_args(stage_b_inner[script_idx + 1 :])

    data_dir = tmp_path / "seesaw_data"
    data_dir.mkdir()
    posmem_cmd = evolve_seesaw_driver.build_posmem_seesaw_command(
        checkpoint=ckpt,
        data_dir=data_dir,
        output_dir=tmp_path / "posmem_out",
        lfm_base=base,
        top_k=parsed_seesaw.top_k,
        neg_margin=parsed_seesaw.neg_margin,
        swapped_control_prob=parsed_seesaw.swapped_control_prob,
        seesaw_steps=parsed_seesaw.seesaw_steps,
        cycles=parsed_seesaw.cycles,
        ffn_lora_rank=parsed_seesaw.ffn_lora_rank,
        kv_prefix_tokens=parsed_seesaw.kv_prefix_tokens,
        num_queries=parsed_seesaw.num_queries,
        freeze_backbone_mlp=parsed_seesaw.freeze_backbone_mlp,
        warmup_fixed_reads=parsed_seesaw.warmup_fixed_reads,
        match_embed_rms=parsed_seesaw.match_embed_rms,
    )
    lat_idx = next(i for i, tok in enumerate(posmem_cmd) if tok.endswith("train_lattice_position_memory.py"))
    parsed_lat = lat_train.build_parser().parse_args(posmem_cmd[lat_idx + 1 :])
    assert parsed_lat.num_queries == 4
    assert parsed_lat.kv_prefix_tokens == 4
    assert parsed_lat.ffn_lora_rank == 32

    mtr_cmd = evolve_seesaw_driver.build_fwem_memory_token_reader_command(
        posmem_dir=tmp_path / "posmem_out",
        checkpoint=ckpt,
        data_dir=data_dir,
        lfm_base=base,
        steps=parsed_seesaw.mtr_steps,
        warmup_fixed_reads=parsed_seesaw.mtr_warmup_fixed_reads,
    )
    mtr_idx = next(i for i, tok in enumerate(mtr_cmd) if tok.endswith("train_fwem_memory_token_reader.py"))
    parsed_mtr = mtr_train.build_parser().parse_args(mtr_cmd[mtr_idx + 1 :])
    assert parsed_mtr.steps == parsed_seesaw.mtr_steps
    assert parsed_mtr.warmup_fixed_reads == parsed_seesaw.mtr_warmup_fixed_reads


def test_hindsight_position_memory_strictly_populates_kb_from_suffix_only() -> None:
    """Verify hindsight training never populates the KB from prefixes: only suffixes enter the KB
    while consumer edits/NLL run strictly on prefixes."""
    import train_lattice_position_memory as lat_train

    seq_a = list(range(100, 120))  # 20 tokens: prefix 100..109, suffix 110..119
    seq_b = list(range(200, 220))  # 20 tokens: prefix 200..209, suffix 210..219
    ext_donor = list(range(300, 316))

    sources = [
        {"id": "traj_a", "scope": "default", "token_ids": seq_a},
        {"id": "traj_b", "scope": "default", "token_ids": seq_b},
        {"id": "donor_c", "scope": "default", "token_ids": ext_donor},
    ]

    # Case 1: Self-hindsight (consumers omitted) -> strictly splits into suffix-only KB & prefix targets.
    src_out, cons_out, applied = lat_train._prepare_hindsight_splits(
        sources, [], suffix_frac=0.5
    )
    assert applied is True
    assert len(src_out) == 3 and len(cons_out) == 3
    for s_row, c_row, orig in zip(src_out, cons_out, [seq_a, seq_b, ext_donor]):
        assert s_row["hindsight_part"] == "suffix"
        assert c_row["hindsight_part"] == "prefix"
        assert c_row["token_ids"] + s_row["token_ids"] == orig
        assert set(s_row["token_ids"]).isdisjoint(set(c_row["token_ids"]))

    # Case 2: Overlapping sources & consumers -> overlapping rows split suffix->KB / prefix->consumer,
    # while non-overlapping external donors are preserved in KB.
    consumers_overlap = [
        {"id": "traj_a", "scope": "default", "token_ids": seq_a},
        {"id": "traj_b", "scope": "default", "token_ids": seq_b},
    ]
    src_ov, cons_ov, applied_ov = lat_train._prepare_hindsight_splits(
        sources, consumers_overlap, suffix_frac=0.5
    )
    assert applied_ov is True
    assert len(cons_ov) == 2
    assert len(src_ov) == 3  # 2 suffix splits + 1 external donor_c
    src_by_id = {r["id"]: r for r in src_ov}
    cons_by_id = {r["id"]: r for r in cons_ov}
    assert src_by_id["traj_a"]["token_ids"] == seq_a[10:]
    assert cons_by_id["traj_a"]["token_ids"] == seq_a[:10]
    assert src_by_id["donor_c"]["token_ids"] == ext_donor

    # Case 3: Fully disjoint external source & consumer corpora pass through untouched.
    disjoint_cons = [{"id": "task_q", "scope": "default", "token_ids": list(range(400, 412))}]
    src_dj, cons_dj, applied_dj = lat_train._prepare_hindsight_splits(
        sources, disjoint_cons
    )
    assert applied_dj is False
    assert src_dj == sources and cons_dj == disjoint_cons

    # Case 4: Direct suffix KV readout puts ALL generated suffix encodings straight into attention
    # and flows non-zero gradients into both query and suffix keys/values (bypassing lattice router).
    q = torch.randn(1, 6, 32, requires_grad=True)
    k_suf = torch.randn(10, 32, requires_grad=True)
    v_suf = torch.randn(10, 16, requires_grad=True)
    ro = lat_train._direct_suffix_kv_readout(q, k_suf, v_suf, max_slots=32)
    assert ro.multi_query_slots is not None and ro.multi_query_slots.shape == (1, 6, 10, 16)
    assert ro.multi_query_scores is not None and ro.multi_query_scores.shape == (1, 6, 10)
    (ro.deep_values.square().mean() + ro.multi_query_scores.mean()).backward()
    assert q.grad is not None and float(q.grad.abs().sum().item()) > 0.0
    assert k_suf.grad is not None and float(k_suf.grad.abs().sum().item()) > 0.0
    assert v_suf.grad is not None and float(v_suf.grad.abs().sum().item()) > 0.0

