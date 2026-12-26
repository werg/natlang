"""Comprehensive unit tests for Workstream 2:
  1. Cross-domain Meta-Bank fail-closed `basis_content_sha256` verification + unified cross-domain Meta-Bank + federated HKB
  2. Multi-scope Position-Memory (no `scopes[0]` drop) + per-request `x_natlang_position_memory_scope` filtering
  3. FWEM 4-engine parity (post-`final_norm` additive residual, `h_final` RMS ~1.0, `hidden=None` bypass of layer-11 MatchVerifier,
     `consecutive_reads` reset on text tokens, real chat template, counterfactual filtering + dual-prior anchor loss)
  4. Dec 27 Stage 0 & Stage A pipeline fixes (activation-gb cap, `--max-steps` + `--write-checkpoint`, `--open-goal-mix-check off`,
     val_chains guard, 10 GiB Stage A budget, conditional `HF_HUB_OFFLINE`, explicit env in `sleep_compiler.py`)
  5. `convert_evolve_streams.py` -> `evolve_seesaw_driver.py` schema fixes (snake_case + camelCase, `tools` preservation)
  6. Live RL fixes (fail-closed `reanchor_clean_logprobs`, restricted `contract_verify_bonus`, pass-only `exoskeleton_leverage_bonus`,
     0-pass frontier privileged-hindsight OPSD retry -> `build_opsd_twin_ce_datums`)
  7. `llama.cpp-neuralese` `NATLANG_NEURALESE_SPAN_IN_CONTEXT` True-Neuralese default + C++ `basis_content_sha256` rejection
"""
from __future__ import annotations

import json
import os
import pickle
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace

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

HINDSIGHT_KB_SRC = REPO_ROOT.parent / "hindsight-kb" / "src"
if HINDSIGHT_KB_SRC.is_dir() and str(HINDSIGHT_KB_SRC) not in sys.path:
    sys.path.insert(0, str(HINDSIGHT_KB_SRC))

LLAMA_CPP_DIR = REPO_ROOT.parent / "llama.cpp-neuralese"


# ---------------------------------------------------------------------------
# Item 1: Fail-Closed basis_content_sha256 + Unified Meta-Bank + Federated HKB
# ---------------------------------------------------------------------------


def test_sglang_actor_rejects_mismatched_basis_hash_and_falls_back_to_nnt(tmp_path: Path) -> None:
    from safetensors.torch import save_file
    from natlang_neuralese.model.native_artifact import NativeTensorArtifact
    from natlang_neuralese.serve.engine import GenerationRequest, RequestError
    from natlang_neuralese.serve.sglang_actor import SglangEngine
    from natlang_neuralese.serve.shared_basis_bca import export_sglang_shared_basis

    # Export a shared basis for domain A (gets basis_content_sha256 = sha_A)
    left_a = {"port.hf.model.layers.0.self_attn.o_proj.weight": torch.randn(16, 4)}
    right_a = {"port.hf.model.layers.0.self_attn.o_proj.weight": torch.randn(16, 4)}
    sb_path = tmp_path / "domain_a_shared_basis.safetensors"
    info_a = export_sglang_shared_basis(left_a, right_a, sb_path, basis_id="basis-a")
    sha_a = info_a["basis_content_sha256"]
    sha_b = "b" * 64
    assert sha_b != sha_a

    # Write a core file stamped with domain B's different basis_content_sha256
    pkg_dir = tmp_path / "pkg_b" / ".natlang" / "weights"
    pkg_dir.mkdir(parents=True)
    bad_core = pkg_dir / "shared_basis_core_fp32.safetensors"
    save_file(
        {"layers.0.self_attn.o_proj.C": torch.eye(4, dtype=torch.float32)},
        str(bad_core),
        metadata={"format": "pt", "basis_content_sha256": sha_b},
    )
    good_core = tmp_path / "good_core.safetensors"
    save_file(
        {"layers.0.self_attn.o_proj.C": torch.eye(4, dtype=torch.float32)},
        str(good_core),
        metadata={"format": "pt", "basis_content_sha256": sha_a},
    )

    class _FakeStore:
        def __init__(self) -> None:
            self._items: dict[str, Any] = {}

        def put_native_tensor_artifact(self, artifact, owner=None):
            aid = f"art-{len(self._items) + 1}"
            rec = SimpleNamespace(id=aid, artifact=artifact)
            self._items[aid] = rec
            return rec

        def get_native_tensor_artifact(self, aid: str):
            return self._items.get(aid)

    eng = object.__new__(SglangEngine)
    eng.sglang_shared_basis_path = str(sb_path)
    eng.sglang_shared_basis_slots = 4
    eng.sglang_adapter_slots = 4
    eng.sglang_adapter_rank = 16
    eng.sglang_adapter_targets = {"port.hf.model.layers.0.self_attn.o_proj.weight": {"module": "layers.0.self_attn.o_proj", "offset": 0}}
    eng.sglang_module_rows = {"layers.0.self_attn.o_proj": 16}
    eng.native_identity = {
        "architecture": "lfm3",
        "tokenizer_fingerprint": "d" * 64,
        "checkpoint_sha256": "c" * 64,
        "embedding_weight_sha256": "e" * 64,
    }
    eng.store = _FakeStore()
    eng._sb_files = {}

    # 1. Matching core passes verification cleanly.
    ok_good, reason_good = eng._verify_shared_basis_file_entries([{"id": "x", "shared_basis_cores": str(good_core), "scale": 1.0}])
    assert ok_good is True and reason_good is None

    # 2. Mismatched core FAILS CLOSED in _verify_shared_basis_file_entries AND _sglang_shared_basis_file!
    ok_bad, reason_bad = eng._verify_shared_basis_file_entries([{"id": "x", "shared_basis_cores": str(bad_core), "scale": 1.0}])
    assert ok_bad is False and "basis_content_sha256" in (reason_bad or "")
    with pytest.raises(ValueError, match="basis_content_sha256"):
        eng._sglang_shared_basis_file([{"id": "x", "shared_basis_cores": str(bad_core), "scale": 1.0}])

    # 3. Without a sibling .nnt free-LoRA, _with_adapters fails closed with RequestError('shared-basis-mismatch').
    req_no_fallback = GenerationRequest(
        messages=[{"role": "user", "content": "hi"}],
        adapters=[{"id": "missing-id", "shared_basis_cores": str(bad_core), "scale": 1.0}],
    )
    with pytest.raises(RequestError) as exc_info:
        eng._with_adapters(req_no_fallback, lambda spec: spec)
    assert exc_info.value.code == "shared-basis-mismatch"

    # 4. With a valid free-LoRA artifact in store (or sibling .nnt), _fallback_free_lora_entries resolves cleanly!
    free_art = NativeTensorArtifact(
        "adapter-coefficients",
        eng.native_identity,
        {
            "lora_A.port.hf.model.layers.0.self_attn.o_proj.weight": torch.randn(4, 16),
            "lora_B.port.hf.model.layers.0.self_attn.o_proj.weight": torch.randn(16, 4),
        },
        None,
        {
            "adapter_spec": {
                "schema": "natlang.native-adapter/1",
                "kind": "free-lora",
                "rank": 4,
                "alpha": 4.0,
                "bases": "free-lora-v1",
                "parameter_names": ["port.hf.model.layers.0.self_attn.o_proj.weight"],
            }
        },
    )
    rec = eng.store.put_native_tensor_artifact(free_art)
    fb = eng._fallback_free_lora_entries([{"id": rec.id, "shared_basis_cores": str(bad_core), "scale": 0.75}])
    assert fb == [{"id": rec.id, "scale": 0.75}]


def test_unified_cross_domain_meta_bank_and_federated_hkb(tmp_path: Path) -> None:
    import sleep_compiler as sc
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from natlang_neuralese.model.native_artifact import (
        NativeTensorArtifact,
        encode_native_tensor_artifact,
        native_tensor_artifact_id,
    )
    from safetensors import safe_open

    domains_root = tmp_path / "domains"
    dom_specs = [
        ("software-engineering", "pkg_swe", "domain:software-engineering", "pkg:pkg_swe"),
        ("data-analytics", "pkg_sql", "domain:data-analytics", "pkg:pkg_sql"),
    ]
    target_name = "port.hf.model.layers.0.self_attn.o_proj.weight"
    native_id = {
        "architecture": "lfm3",
        "tokenizer_fingerprint": "d" * 64,
        "checkpoint_sha256": "a" * 64,
        "embedding_weight_sha256": "b" * 64,
    }

    dom_paths: list[Path] = []
    for idx, (dom_name, pkg_name, d_scope, p_scope) in enumerate(dom_specs):
        dom = domains_root / dom_name
        dom_paths.append(dom)
        wdir = dom / "packages" / pkg_name / ".natlang" / "weights"
        wdir.mkdir(parents=True)
        torch.manual_seed(10 + idx)
        art = NativeTensorArtifact(
            "adapter-coefficients",
            native_id,
            {
                f"lora_A.{target_name}": torch.randn(4, 16, dtype=torch.float32),
                f"lora_B.{target_name}": torch.randn(16, 4, dtype=torch.float32),
            },
            None,
            {
                "adapter_spec": {
                    "schema": "natlang.native-adapter/1",
                    "kind": "free-lora",
                    "rank": 4,
                    "alpha": 4.0,
                    "bases": "free-lora-v1",
                    "parameter_names": [target_name],
                }
            },
        )
        raw_nnt = encode_native_tensor_artifact(art)
        art_id = native_tensor_artifact_id(art)
        art_dir = wdir / "artifacts"
        art_dir.mkdir(parents=True, exist_ok=True)
        nnt_path = art_dir / f"{art_id}.nnt"
        nnt_path.write_bytes(raw_nnt)
        (wdir / "manifest.json").write_text(
            json.dumps({"artifact_id": art_id, "artifacts": [{"artifact": art_id}]}) + "\n",
            encoding="utf-8",
        )

        # Build per-domain HKB overlay SQLite with both domain:<d> and pkg:<p> scopes
        hkb_dir = dom / ".natlang" / "hkb"
        hkb_dir.mkdir(parents=True)
        kb = SQLiteKB(hkb_dir / "hkb_overlay.sqlite", key_dim=8, value_dim=12)
        try:
            base_id = idx * 10 + 1
            kb.upsert(
                [
                    Record(base_id, torch.randn(8), torch.randn(12), d_scope, 1.0, 1, 1, {"record_id": f"rec-{dom_name}-d", "text": f"lesson {dom_name}"}),
                    Record(base_id + 1, torch.randn(8), torch.randn(12), p_scope, 1.0, 1, 1, {"record_id": f"rec-{pkg_name}-p", "text": f"lesson {pkg_name}"}),
                ]
            )
        finally:
            kb.close()

    # 1. Unified cross-domain Meta-Bank
    umb = sc.build_unified_cross_domain_meta_bank(domains_root, dom_paths, basis_rank=6)
    assert umb["built"] is True
    assert umb["package_count"] == 2
    sb_path = domains_root / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors"
    assert sb_path.is_file()
    unified_sha = umb["shared_basis_content_sha256"]
    assert unified_sha and len(unified_sha) == 64

    # Every package across ALL domains must have its core stamped with the EXACT unified basis_content_sha256
    for dom_name, pkg_name, _, _ in dom_specs:
        core_path = domains_root / dom_name / "packages" / pkg_name / ".natlang" / "weights" / "shared_basis_core_fp32.safetensors"
        assert core_path.is_file()
        with safe_open(str(core_path), framework="pt", device="cpu") as fh:
            meta = dict(fh.metadata() or {})
        assert meta.get("basis_content_sha256") == unified_sha

    # 2. Federated multi-domain HKB overlay
    fhkb = sc.build_federated_multi_domain_hkb(domains_root, dom_paths)
    assert fhkb["built"] is True
    fed_path = domains_root / ".natlang" / "hkb" / "all_domains_overlay.sqlite"
    assert fed_path.is_file()
    assert set(fhkb["scopes"]) == {
        "domain:software-engineering",
        "domain:data-analytics",
        "pkg:pkg_swe",
        "pkg:pkg_sql",
    }
    assert fhkb["total_records"] >= 4
    kb_fed = SQLiteKB(fed_path, key_dim=8, value_dim=12, readonly=True)
    try:
        assert set(kb_fed.scopes()) == set(fhkb["scopes"])
    finally:
        kb_fed.close()


# ---------------------------------------------------------------------------
# Item 2 & 3: Multi-Scope Position-Memory & FWEM 4-Engine Parity + Trainer
# ---------------------------------------------------------------------------


def _make_multiscope_posmem_dir(base_dir: Path, *, hidden_dim: int = 16, key_dim: int = 8, value_dim: int = 10) -> Path:
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader

    base_dir.mkdir(parents=True, exist_ok=True)
    geom = SimpleNamespace(
        hidden_dim=hidden_dim,
        ff_dim=32,
        kv_heads=2,
        head_dim=4,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    reader = PositionReader(geom, ("conv", "full_attention"), query_layer=0)
    kb_path = base_dir / "knowledge-best.sqlite"
    kb = SQLiteKB(kb_path, key_dim=key_dim, value_dim=value_dim)
    try:
        k_a = torch.zeros(key_dim)
        k_a[0] = 1.0
        v_a = torch.full((value_dim,), 2.0)
        k_b = torch.zeros(key_dim)
        k_b[1] = 1.0
        v_b = torch.full((value_dim,), -3.0)
        kb.upsert([
            Record(1, k_a, v_a, "domain:alpha", 1.0, 1, 1, {}),
            Record(2, k_b, v_b, "domain:beta", 1.0, 1, 1, {}),
        ])
        db_id, db_gen = kb.database_id, kb.generation
    finally:
        kb.close()

    torch.save(
        {
            "reader": reader.state_dict(),
            "kb": "knowledge-best.sqlite",
            "database_id": db_id,
            "generation": db_gen,
            "query_layer": 0,
            "top_k": 2,
            "threshold": 0.5,
            "sliding": False,
            "pre_address_norm": False,
        },
        base_dir / "position-memory.pt",
    )
    return base_dir


def test_position_memory_multiscope_loading_and_per_request_scope_filtering(tmp_path: Path) -> None:
    from natlang_neuralese.serve.position_memory import PositionMemoryRuntime

    pm_dir = _make_multiscope_posmem_dir(tmp_path / "pm")
    fake_cfg = SimpleNamespace(hidden_size=16, intermediate_size=32, num_attention_heads=4, num_key_value_heads=2, head_dim=4, layer_types=("conv", "full_attention"))
    fake_model = SimpleNamespace(
        port=SimpleNamespace(
            hf=SimpleNamespace(config=fake_cfg),
            layers=[],
            num_layers=2,
            embedding_weight=torch.randn(32, 16) * 0.03,
        )
    )

    rt = PositionMemoryRuntime.from_dir(pm_dir, fake_model, device="cpu", scope=None)
    try:
        assert rt.scope == "*"
        assert set(rt.loaded_scopes) == {"domain:alpha", "domain:beta"}
        assert rt.kb_records == 2

        q_a = torch.zeros(1, 8)
        q_a[0, 0] = 1.0
        q_b = torch.zeros(1, 8)
        q_b[0, 1] = 1.0

        # Wildcard lookup hits BOTH scopes!
        val_a, hit_a = rt.lookup(q_a)
        val_b, hit_b = rt.lookup(q_b)
        assert bool(hit_a.item()) is True and float(val_a.mean().item()) > 0.0
        assert bool(hit_b.item()) is True and float(val_b.mean().item()) < 0.0

        # Scoped lookup restricts strictly to the requested scope!
        val_b_under_a, hit_b_under_a = rt.lookup(q_b, scope="domain:alpha")
        assert bool(hit_b_under_a.item()) is False
        assert float(val_b_under_a.abs().max().item()) == 0.0

        # Context manager scoping also works transparently!
        with rt.scoped("domain:beta"):
            val_a_ctx, hit_a_ctx = rt.lookup(q_a)
            val_b_ctx, hit_b_ctx = rt.lookup(q_b)
        assert bool(hit_a_ctx.item()) is False
        assert bool(hit_b_ctx.item()) is True
    finally:
        rt.close()


def test_fwem_consecutive_reads_reset_and_post_final_norm_residual_and_trainer(tmp_path: Path) -> None:
    import train_fwem_memory_token_reader as mtr_train
    from natlang_neuralese.serve.fwem_memory import (
        MemoryReadSessionState,
        UncertaintyGatedMemoryTokenReader,
        save_memory_token_reader,
    )
    from natlang_neuralese.serve.position_memory import PositionMemoryRuntime

    pm_dir = _make_multiscope_posmem_dir(tmp_path / "pm_mtr")
    mtr = UncertaintyGatedMemoryTokenReader(
        hidden_dim=16,
        key_dim=8,
        value_dim=10,
        tau=0.0,
        max_consecutive_reads=2,
        max_total_reads=5,
        target_embed_rms=1.0,  # trained to h_final RMS (~1.0), NOT embed_rms (~0.03)!
    )
    with torch.no_grad():
        mtr.uncertainty_gate.bias.fill_(2.0)
        mtr.query_proj.weight.zero_()
        mtr.query_proj.bias.zero_()
        mtr.query_proj.bias[0] = 1.0
    save_memory_token_reader(mtr, pm_dir)

    fake_cfg = SimpleNamespace(hidden_size=16, intermediate_size=32, num_attention_heads=4, num_key_value_heads=2, head_dim=4, layer_types=("conv", "full_attention"))
    fake_model = SimpleNamespace(
        port=SimpleNamespace(
            hf=SimpleNamespace(config=fake_cfg),
            layers=[],
            num_layers=2,
            embedding_weight=torch.randn(32, 16) * 0.03,
        )
    )

    rt = PositionMemoryRuntime.from_dir(pm_dir, fake_model, device="cpu")
    try:
        # Must preserve trained target_embed_rms=1.0 instead of clobbering with embed_rms (~0.03)!
        assert float(rt.memory_token_reader.target_embed_rms.item()) == pytest.approx(1.0, rel=1e-4)

        h_in = torch.randn(1, 1, 16)
        state = MemoryReadSessionState()
        sentinel_cache = object()

        # Step 1 & 2: two consecutive single-step reads hit max_consecutive_reads=2
        h1, c1, r1 = rt.step_with_memory_reads(fake_model, h_in, sentinel_cache, state=state, max_reads=1)
        assert r1 == 1 and c1 is sentinel_cache and state.consecutive_reads == 1 and state.total_reads == 1
        assert not torch.equal(h1, h_in)
        delta_rms = (h1 - h_in).pow(2).mean(dim=-1).sqrt().item()
        assert delta_rms == pytest.approx(1.0, rel=1e-3)

        h2, c2, r2 = rt.step_with_memory_reads(fake_model, h_in, sentinel_cache, state=state, max_reads=1)
        assert r2 == 1 and c2 is sentinel_cache and state.consecutive_reads == 2 and state.total_reads == 2

        # Step 3: cap hit -> 0 reads -> MUST reset consecutive_reads to 0 (text token emitted)!
        h3, c3, r3 = rt.step_with_memory_reads(fake_model, h_in, sentinel_cache, state=state, max_reads=1)
        assert r3 == 0 and torch.equal(h3, h_in) and state.consecutive_reads == 0 and state.total_reads == 2

        # Step 4: after reset, reads fire again cleanly up to max_total_reads!
        h4, _, r4 = rt.step_with_memory_reads(fake_model, h_in, sentinel_cache, state=state, max_reads=1)
        assert r4 == 1 and state.consecutive_reads == 1 and state.total_reads == 3
    finally:
        rt.close()

    # Verify trainer real chat template, counterfactual filter, h_final RMS & dual-prior anchor loss
    class _ChatTok:
        def apply_chat_template(self, msgs, tokenize=True, add_generation_prompt=False):
            assert tokenize is True and add_generation_prompt is False
            return [101] + [10 + i for i in range(len(msgs) * 4)] + [102]

        def encode(self, text, add_special_tokens=True):
            return [ord(c) % 64 for c in text]

    ids_tmpl = mtr_train.render_messages_with_chat_template(
        _ChatTok(),
        [{"role": "user", "content": "q"}, {"role": "assistant", "content": "a"}],
        max_tokens=32,
    )
    assert ids_tmpl[0] == 101 and ids_tmpl[-1] == 102

    # Fallback tokenizer without apply_chat_template uses <|im_start|> ChatML format (never raw "user: ")
    class _FallbackTok:
        seen: str = ""

        def encode(self, text, add_special_tokens=True):
            self.seen = text
            return [1] * min(len(text), 32)

    fb_tok = _FallbackTok()
    mtr_train.render_messages_with_chat_template(fb_tok, [{"role": "user", "content": "hello"}])
    assert "<|im_start|>user\nhello<|im_end|>" in fb_tok.seen

    # Counterfactual filter keeps only memory-necessary rows
    cf_rows = [
        {"messages": [{"role": "user", "content": "a"}], "pass_with_doc": True, "fail_without_doc": True, "nll_with_doc": 0.2, "nll_without_doc": 1.5},
        {"messages": [{"role": "user", "content": "b"}], "pass_with_doc": True, "fail_without_doc": False, "nll_with_doc": 0.2, "nll_without_doc": 0.21},
    ]
    kept, cf_stats = mtr_train.filter_counterfactual_consumer_records(cf_rows, min_gap_nats=0.1)
    assert len(kept) == 1 and cf_stats["applied"] is True and cf_stats["kept"] == 1

    # Training loop passes hidden=None to lookup_fn, sets target_rms ~ h_final RMS, and computes dual_prior_loss
    seen_hidden_args: list[Any] = []
    head = torch.nn.Linear(16, 24, bias=False)
    batches = [{"hidden": torch.randn(6, 16), "target_ids": torch.randint(0, 24, (6,))}]
    reader_tr = UncertaintyGatedMemoryTokenReader(16, 8, 10)

    def _lookup_check(q, *, hidden=None):
        seen_hidden_args.append(hidden)
        return torch.ones(*q.shape[:-1], 10), torch.ones(q.shape[:-1], dtype=torch.bool)

    summary = mtr_train.train_memory_token_reader_loop(
        reader=reader_tr,
        batches=batches,
        lookup_fn=_lookup_check,
        predict_logits_from_hidden=lambda h: head(h),
        advance_with_memory_token=lambda h, m: h + m,
        steps=4,
        warmup_fixed_reads=2,
        dual_prior_weight=0.25,
    )
    assert all(h is None for h in seen_hidden_args)
    assert 0.01 <= summary["target_rms"] <= 2.0
    assert 0.01 <= summary["final_residual_scale"] <= 0.50
    assert "final_dual_prior_loss" in summary


# ---------------------------------------------------------------------------
# Item 4 & 5: Stage 0/A Pipeline & Schema Fixes
# ---------------------------------------------------------------------------


def test_distill_exp0_sft_cmd_guards_and_gx10_pipeline_plan(tmp_path: Path) -> None:
    import distill_tinker_evolve_to_native as distill
    import run_gx10_externalization_pipeline as pipe
    import sleep_compiler as sc

    # 1. distill_tinker_evolve_to_native: caps activation_gb <= ledger_budget_gb * 0.50,
    #    passes --open-goal-mix-check off, wires --max-steps + --checkpoint-at-max-steps,
    #    and guards --val-chains / --keep-best-val on non-empty val_chains.
    chains_train = tmp_path / "chains_train.pkl"
    chains_val_empty = tmp_path / "chains_val.pkl"
    with chains_train.open("wb") as fh:
        pickle.dump({"chains": [{"ids": [1, 2, 3], "segs": []}]}, fh)
    with chains_val_empty.open("wb") as fh:
        pickle.dump({"chains": []}, fh)

    exp0_cmd, _ = distill.build_gx10_exp0_sft_command(
        python_bin="python3",
        base_model="/tmp/base",
        checkpoint="/tmp/ckpt.pt",
        chains_train=chains_train,
        chains_val=chains_val_empty,
        out_dir=tmp_path / "out",
        activation_gb=56.0,
        ledger_budget_gb=48,
        max_steps=120,
        write_checkpoint=True,
    )
    act_idx = exp0_cmd.index("--activation-gb")
    assert float(exp0_cmd[act_idx + 1]) <= 24.0
    assert "--open-goal-mix-check" in exp0_cmd and exp0_cmd[exp0_cmd.index("--open-goal-mix-check") + 1] == "off"
    assert "--max-steps" in exp0_cmd and exp0_cmd[exp0_cmd.index("--max-steps") + 1] == "120"
    assert "--checkpoint-at-max-steps" in exp0_cmd
    assert "--val-chains" not in exp0_cmd and "--keep-best-val" not in exp0_cmd

    # 2. sleep_compiler._build_ledgered_lora_train_command passes explicit NATLANG_REPO, OMP/MKL, HF_HUB_OFFLINE
    lora_cmd = sc._build_ledgered_lora_train_command(
        pkg="demo",
        dataset_path=tmp_path / "d.jsonl",
        weights_dir=tmp_path / "w",
        dataset_sha256="a" * 64,
        lora_rank=16,
        budget_gb=42.0,
        python_bin="python3",
        base_model="/tmp/base",
        checkpoint="/tmp/ckpt.pt",
    )
    env_pairs = [lora_cmd[i + 1] for i, tok in enumerate(lora_cmd) if tok == "--env"]
    assert any(p.startswith("NATLANG_REPO=") for p in env_pairs)
    assert "OMP_NUM_THREADS=1" in env_pairs
    assert "MKL_NUM_THREADS=1" in env_pairs
    assert "HF_HUB_OFFLINE=1" in env_pairs

    # 3. GX10 pipeline plan: Stage A budget default=10 GiB, unified Meta-Bank + federated HKB wired Stage A->B->C,
    #    --position-memory-scope *, HF_HUB_OFFLINE omitted on Tinker top-K stages, Stage 0 --max-steps wired!
    domains_root = tmp_path / "domains"
    for d in ("software-engineering", "data-analytics"):
        (domains_root / d / "packages").mkdir(parents=True)
    ckpt = tmp_path / "ckpt.pt"
    ckpt.write_bytes(b"ckpt")
    base = tmp_path / "base"
    base.mkdir()
    ap = pipe.build_parser()
    args = ap.parse_args([
        "--stages", "0,A,B,C",
        "--domains-root", str(domains_root),
        "--checkpoint", str(ckpt),
        "--base", str(base),
        "--data-nvme", str(tmp_path),
        "--hindsight-kb-root", str(tmp_path),
        "--out-dir", str(tmp_path / "pipe-out"),
        "--distill-steps", "40",
        "--distill-teacher-sampler", "tinker://teacher/step-1",
        "--dry-run",
    ])
    plan = pipe.build_pipeline_plan(args)
    st0 = next(s for s in plan["stages"] if s["stage"].startswith("0_"))
    sta = next(s for s in plan["stages"] if s["stage"].startswith("A_"))
    stb = next(s for s in plan["stages"] if s["stage"].startswith("B_"))
    stc = next(s for s in plan["stages"] if s["stage"].startswith("C_"))

    # Stage 0: activation-gb <= 24, --max-steps 40 --write-checkpoint, NO HF_HUB_OFFLINE=1 when fetching Tinker top-K
    assert "--max-steps" in st0["cmd"] and "--write-checkpoint" in st0["cmd"]
    assert "HF_HUB_OFFLINE=1" not in st0["cmd"]
    # Stage A: 10.0 GiB coordinator budget, NO HF_HUB_OFFLINE=1 when Tinker top-K enabled
    assert sta["cmd"][sta["cmd"].index("--budget-gb") + 1] == "10.0"
    assert "HF_HUB_OFFLINE=1" not in sta["cmd"]
    # Stage B & C: prefer unified cross-domain Meta-Bank and federated multi-domain HKB overlay + wildcard posmem scope
    expected_fed_hkb = str(domains_root / ".natlang" / "hkb" / "all_domains_overlay.sqlite")
    expected_unified_sb = str(domains_root / ".natlang" / "meta-bank" / "shared_basis_fp32.safetensors")
    assert expected_fed_hkb in stb["cmd"]
    assert expected_unified_sb in stc["with_externalization"]["actor_cmd"]
    assert "--position-memory-scope" in stc["with_externalization"]["actor_cmd"]
    assert stc["with_externalization"]["actor_cmd"][stc["with_externalization"]["actor_cmd"].index("--position-memory-scope") + 1] == "*"


def test_convert_evolve_streams_preserves_tools_and_seesaw_reads_snake_case(tmp_path: Path) -> None:
    import convert_evolve_streams as ces
    import evolve_seesaw_driver as seesaw

    # 1. convert_evolve_streams preserves tools in opsd_twins.jsonl verified_retry_turns
    in_dir = tmp_path / "in"
    out_dir = tmp_path / "out"
    in_dir.mkdir()
    sample_tool = {"type": "function", "function": {"name": "bash", "parameters": {"type": "object"}}}
    fail_row = {
        "attemptId": "att_fail",
        "attemptIndex": 0,
        "taskId": "task_1",
        "sourceGroup": "grp_1",
        "domain": "software-engineering",
        "split": "train",
        "passed": False,
        "reward": 0.0,
        "verifierSummary": "AssertionError: expected 2 got 1",
        "trajectory": [{"context": [{"role": "user", "content": "fix"}], "tools_offered": [sample_tool], "assistantMessage": {"role": "assistant", "content": "try"}}],
    }
    pass_row = {
        "attemptId": "att_pass",
        "attemptIndex": 1,
        "pairedWithAttemptId": "att_fail",
        "taskId": "task_1",
        "sourceGroup": "grp_1",
        "domain": "software-engineering",
        "split": "train",
        "passed": True,
        "reward": 1.0,
        "trajectory": [{"context": [{"role": "user", "content": "fix"}], "tools_offered": [sample_tool], "assistantMessage": {"role": "assistant", "content": "fixed"}}],
    }
    (in_dir / "executor_trajectories.jsonl").write_text(
        json.dumps(fail_row) + "\n" + json.dumps(pass_row) + "\n", encoding="utf-8"
    )
    ces.convert_evolve_exports(in_dir=in_dir, out_dir=out_dir)
    twins = [json.loads(line) for line in (out_dir / "opsd_twins.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(twins) == 1
    assert twins[0]["verified_retry_turns"][0]["tools"] == [sample_tool]

    # 2. evolve_seesaw_driver reads snake_case kb_curation_rows.jsonl (held-out exclusion & negative-lift filter)
    run_dir = tmp_path / "run_snake"
    (run_dir / "converted").mkdir(parents=True)
    kb_rows = [
        # Held-out task_ids (snake_case) -> MUST be excluded!
        {"record_id": "r_held", "scope": "domain:swe", "action": "ADD", "text": "secret held lesson", "task_ids": ["held_task_1"], "source_groups": ["held_grp"], "observed_lift": 0.5},
        # Negative observed_lift (snake_case) -> MUST be filtered out!
        {"record_id": "r_neg", "scope": "domain:swe", "action": "ADD", "text": "harmful negative lesson", "task_ids": ["t_neg"], "source_groups": ["g_neg"], "observed_lift": -0.25},
        # Clean positive rows (snake_case) -> MUST be kept with record_id preserved!
        {"record_id": "r_good_1", "scope": "domain:swe", "action": "ADD", "text": "helpful clean lesson alpha", "task_ids": ["t_good_1"], "source_groups": ["g_good_1"], "observed_lift": 0.4},
        {"record_id": "r_good_2", "scope": "domain:swe", "action": "ADD", "text": "helpful clean lesson beta", "task_ids": ["t_good_2"], "source_groups": ["g_good_2"], "observed_lift": 0.3},
    ]
    (run_dir / "converted" / "kb_curation_rows.jsonl").write_text(
        "\n".join(json.dumps(r) for r in kb_rows) + "\n", encoding="utf-8"
    )
    excl_file = tmp_path / "extra_exclusions.json"
    excl_file.write_text(json.dumps(["held_task_1", "held_grp"]), encoding="utf-8")
    seesaw_out = tmp_path / "seesaw_out"
    ds = seesaw.export_evolve_posmem_splits(
        run_dirs=[run_dir],
        out_dir=seesaw_out,
        extra_exclusions=[excl_file],
    )
    all_rows = []
    for fname in ("sources.jsonl", "held.jsonl"):
        p = seesaw_out / fname
        all_rows.extend(json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip())
    kept_ids = {r["source_id"] for r in all_rows}
    assert "kb:r_held" not in kept_ids
    assert "kb:r_neg" not in kept_ids
    assert "kb:r_good_1" in kept_ids or "kb:r_good_2" in kept_ids
    assert ds["dropped_excluded"] >= 1


# ---------------------------------------------------------------------------
# Item 6: Live RL Re-Anchoring Fail-Closed, Rubrics, & Privileged-Hindsight OPSD
# ---------------------------------------------------------------------------


def test_reanchor_clean_logprobs_fails_closed_and_skips_rl() -> None:
    import tinker_natlang as tn
    import tinker_rl_loop as trl

    class _FakeRenderer:
        def build_generation_prompt(self, msgs, tools=None):
            # Different prompt length when collection steering is present vs stripped
            txt = json.dumps(msgs, sort_keys=True)
            ids = [10] + [20 + (i % 50) for i in range(max(4, len(txt) // 10))]
            return SimpleNamespace(to_ints=lambda: list(ids)), ids

        def stop(self):
            return [2]

    class _FakeTokenizer:
        def decode(self, ids, skip_special_tokens=False):
            return "final answer"

    class _FailingReanchorClient:
        def sample(self, mi, num_samples=1, sampling_params=None, **kwargs):
            seq = SimpleNamespace(tokens=[31, 32, 33], logprobs=[-0.5, -0.4, -0.3], stop_reason="stop")
            return SimpleNamespace(result=lambda timeout=None: SimpleNamespace(sequences=[seq]))

        def compute_logprobs(self, mi, prompt_logprobs_last_n=None):
            raise RuntimeError("tinker timeout during reanchor")

    proxy = trl.TinkerSamplingProxy(
        sampling_client=_FailingReanchorClient(),
        tokenizer=_FakeTokenizer(),
        renderer=_FakeRenderer(),
        model_label="test-model",
    )
    proxy.set_episode_conditioning("ep1", effort="high", delegation="heavy", include_collection_steering=True)

    # Monkeypatch render_oai_request_to_inkling to avoid full tinker SDK dependency in unit test
    orig_render = trl.render_oai_request_to_inkling
    orig_parse = trl.parse_inkling_tokens_to_oai_message
    try:
        trl.render_oai_request_to_inkling = lambda msgs, tools, rend: (SimpleNamespace(), rend.build_generation_prompt(msgs, tools)[1], None)
        trl.parse_inkling_tokens_to_oai_message = lambda toks, parser, tok, **kw: {"role": "assistant", "content": "done"}
        proxy._handle_chat_completion(
            "ep1",
            {"messages": [{"role": "user", "content": "solve task"}], "max_tokens": 16},
        )
    finally:
        trl.render_oai_request_to_inkling = orig_render
        trl.parse_inkling_tokens_to_oai_message = orig_parse

    turns, _ = proxy.pop_episode_captures("ep1")
    assert len(turns) == 1
    t = turns[0]
    assert t.get("reanchor_failed") is True
    assert t.get("skip_rl") is True
    assert t.get("clean_logprobs_reanchored") is not True
    # Must NOT mix clean_prompt_ids with steered comp_logprobs!
    assert t["prompt_ids"] == t["collection_prompt_ids"]
    assert t["prompt_ids"] != t["clean_prompt_ids"]
    assert proxy.consume_reanchor_failed_count() == 1

    # build_grpo_datums must skip skip_rl/reanchor_failed turns and report reanchor_failed_count!
    datums, stats = tn.build_grpo_datums(
        [
            {**t, "task_id": "t1", "group_id": "g1", "reward": 1.0, "passed": True},
            {"task_id": "t1", "group_id": "g1", "prompt_ids": [1, 2], "completion_ids": [3, 4], "sampling_logprobs": [-0.5, -0.5], "reward": 0.0, "passed": False},
        ],
        tinker_mod=SimpleNamespace(),
    )
    assert datums == []
    assert stats["reanchor_failed_count"] == 1


def test_rubrics_contract_verify_post_edit_and_exoskeleton_leverage_bonus() -> None:
    from natlang_neuralese.rl.tinker_rubrics import (
        RubricScore,
        apply_tinker_reward_shaping,
        compute_contract_verify_bonus,
        compute_exoskeleton_leverage_bonus,
        extract_idiomatic_signals,
    )

    def _turn(tool_name: str, args: dict) -> dict:
        return {
            "target": {
                "role": "assistant",
                "tool_calls": [{"function": {"name": tool_name, "arguments": json.dumps(args)}}],
            }
        }

    # 1. Read-only sqlite3 SELECT BEFORE final edit_file must NOT trigger contract_verify_bonus!
    sig_pre_edit = extract_idiomatic_signals([
        _turn("bash", {"cmd": 'sqlite3 app.db "SELECT name FROM sqlite_master"'}),
        _turn("edit_file", {"path": "fix.py", "old": "a", "new": "b"}),
    ])
    assert sig_pre_edit.contract_verify_checks == 0
    assert compute_contract_verify_bonus(sig_pre_edit, passed=True) == 0.0

    # 2. Bare exploratory sqlite3 SELECT with no edits and no output check also must NOT trigger unconditionally!
    sig_bare_sql = extract_idiomatic_signals([
        _turn("bash", {"cmd": 'sqlite3 data.db "SELECT * FROM users LIMIT 5"'}),
    ])
    assert sig_bare_sql.contract_verify_checks == 0

    # 3. sqlite3 SELECT AFTER the final edit_file DOES trigger contract_verify_bonus!
    sig_post_edit = extract_idiomatic_signals([
        _turn("edit_file", {"path": "fix.py", "old": "a", "new": "b"}),
        _turn("bash", {"cmd": 'sqlite3 app.db "SELECT count(*) FROM users"'}),
    ])
    assert sig_post_edit.contract_verify_checks == 1
    assert compute_contract_verify_bonus(sig_post_edit, passed=True) == pytest.approx(0.03)
    assert compute_contract_verify_bonus(sig_post_edit, passed=False) == 0.0

    # 4. Pass-only exoskeleton_leverage_bonus (capped <= 0.04) rewards mounted helpers / askBatch / neuralese_exchanges
    sig_exo = extract_idiomatic_signals(
        [_turn("eval", {"code": "const r = await askBatch(['a', 'b'], {});"})],
        scored_row={"calledProcedures": ["domainHelper"]},
    )
    assert sig_exo.mounted_proc_calls == 1 and sig_exo.ask_batch_calls == 1
    exo_pass = compute_exoskeleton_leverage_bonus(sig_exo, passed=True, cap=0.05)  # hard-capped at 0.04!
    assert 0.0 < exo_pass <= 0.04
    assert compute_exoskeleton_leverage_bonus(sig_exo, passed=False, cap=0.04) == 0.0
    assert compute_exoskeleton_leverage_bonus(sig_exo, passed=True, timed_out=True, cap=0.04) == 0.0

    eps = [
        {
            "passed": True,
            "timed_out": False,
            "reward": 1.0,
            "idiomatic_signals": sig_exo,
            "rubric_score": RubricScore(family="natlang_grpo", reward=1.0, passed=True, timed_out=False, components={"pass": 1.0}),
            "turns": [],
        },
        {
            "passed": False,
            "timed_out": False,
            "reward": 0.0,
            "idiomatic_signals": sig_exo,
            "rubric_score": RubricScore(family="natlang_grpo", reward=0.0, passed=False, timed_out=False, components={"pass": 0.0}),
            "turns": [],
        },
    ]
    apply_tinker_reward_shaping(eps, exoskeleton_leverage_bonus=0.03)
    assert 0.0 < eps[0]["exoskeleton_leverage_bonus"] <= 0.03
    assert eps[1]["exoskeleton_leverage_bonus"] == 0.0
    assert eps[0]["reward"] > 1.0 and eps[1]["reward"] == 0.0


def test_hindsight_privileged_opsd_twin_strips_hindsight_and_feeds_ce() -> None:
    import tinker_rl_loop as trl

    # Simulate a 0-pass frontier group + verified passing privileged-hindsight OPSD retry
    hindsight_msg = (
        f"{trl.PRIVILEGED_HINDSIGHT_OPEN}\nUse sqliteVerifier after editing.\n{trl.PRIVILEGED_HINDSIGHT_CLOSE}\n"
        "Solve the task."
    )
    eps = [
        {
            "task_id": "frontier_task_1",
            "source_groups": ["grp_frontier"],
            "group_id": "g0",
            "full_episode_key": "g0_s0",
            "rubric_kind": "repo_swe",
            "passed": False,
            "timed_out": False,
            "reward": 0.0,
            "turns": [{"prompt": [{"role": "user", "content": "Solve the task."}], "target": {"role": "assistant", "content": "wrong"}}],
        },
        {
            "task_id": "frontier_task_1",
            "source_groups": ["grp_frontier"],
            "group_id": "g0",
            "full_episode_key": "g0_hindsight",
            "rubric_kind": "repo_swe",
            "passed": True,
            "timed_out": False,
            "critical_failure": False,
            "reward": 1.0,
            "hindsight_privileged": True,
            "hindsight_privileged_retry": True,
            "skip_rl": True,
            "turns": [
                {
                    "prompt": [{"role": "system", "content": hindsight_msg}, {"role": "user", "content": "Solve the task."}],
                    "tools": [],
                    "target": {"role": "assistant", "content": "verified fix"},
                    "student_prompt_ids": [1, 2, 3, 4],
                    "completion_token_ids": [5, 6, 7],
                }
            ],
        },
    ]
    twins = trl.collect_evolve_opsd_twins(eps, excluded=frozenset(), step=1)
    assert len(twins) == 1
    tw = twins[0]
    assert tw["hindsight_privileged"] is True
    assert tw["answers_withheld"] is True
    assert tw["provenance"].get("hindsight_privileged") is True
    # Privileged hindsight MUST be stripped from verified_retry_turns prompts!
    retry_prompt_txt = json.dumps(tw["verified_retry_turns"][0]["prompt"])
    assert trl.PRIVILEGED_HINDSIGHT_OPEN not in retry_prompt_txt
    assert tw["verified_retry_turns"][0]["prompt_token_ids"] == [1, 2, 3, 4]


# ---------------------------------------------------------------------------
# Item 7 + Item 1-C++: llama.cpp-neuralese Source & Binary Invariants
# ---------------------------------------------------------------------------


def test_llama_cpp_true_neuralese_default_and_basis_hash_check() -> None:
    native_state_cpp = (LLAMA_CPP_DIR / "tools" / "server" / "server-native-state.cpp").read_text(encoding="utf-8")
    assert 'if (kind == "span") {\n        return env_set("NATLANG_NEURALESE_SPAN_IN_CONTEXT");\n    }' in native_state_cpp

    pm_cpp = (LLAMA_CPP_DIR / "src" / "llama-position-memory.cpp").read_text(encoding="utf-8")
    assert "seq_state->seqs[seq_id].consecutive_reads = 0;" in pm_cpp
    assert "lookup_single(q_norm.data(), nullptr, retrieved.data(), &hit" in pm_cpp

    adapter_cpp = (LLAMA_CPP_DIR / "src" / "llama-adapter.cpp").read_text(encoding="utf-8")
    assert "shared-basis core basis_content_sha256 mismatch" in adapter_cpp
    assert "shared-basis core GGUF basis_content_sha256 mismatch" in adapter_cpp
