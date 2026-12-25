"""Focused unit tests for Wave 2 + Owner Directives 4 & 6:
- True Neuralese default (`NATLANG_NEURALESE_SPAN_IN_CONTEXT=0`) and `write-text` `producer_kind` preservation
- SGLang GPU Position-Memory cache-key parity, VRAM double-load skip, `release_native`, `/v1/neuralese/info` health routing
- Live FWEM `UncertaintyGatedMemoryTokenReader` decode reads in both Python native and SGLang `NatlangPositionMemory`
- Live Inkling KB Steering loader (`InklingSteeringBank` + `_CompositeSeedKB`) for JSONL and `codebook-step-*.pt`
- Variational KB `free_bits=0.002` default, seesaw key-space fail-closed guard, and sleep compiler low-DOF empirical weights
"""
from __future__ import annotations

import importlib.util
import json
import sqlite3
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch


REPO_ROOT = Path(__file__).resolve().parents[2]
SGLANG_FORK_PYTHON = REPO_ROOT.parent / "sglang-natlang" / "python"


def _load_script_module(name: str, rel_path: str):
    path = REPO_ROOT / rel_path
    spec = importlib.util.spec_from_file_location(name, str(path))
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_true_neuralese_span_in_context_defaults_to_zero(monkeypatch):
    """Owner Directive 6: 'span' and 'capture' states splice latent KV/conv tensors by default."""
    from natlang_neuralese.serve.engine import Engine

    monkeypatch.delenv("NATLANG_NEURALESE_SPAN_IN_CONTEXT", raising=False)
    monkeypatch.delenv("NATLANG_NEURALESE_CAPTURE_IN_CONTEXT", raising=False)
    monkeypatch.delenv("NATLANG_NEURALESE_TEXT_IN_CONTEXT", raising=False)

    eng = Engine.__new__(Engine)
    eng.store = SimpleNamespace(is_text_write=lambda _id: False)

    span_block = SimpleNamespace(producer_kind="span", adapter_binding=None, derivation=None)
    capture_block = SimpleNamespace(producer_kind="capture", adapter_binding=None, derivation=None)
    legacy_text_block = SimpleNamespace(producer_kind="text", adapter_binding=None, derivation=None)

    assert eng.reads_in_context("s1", span_block) is False
    assert eng.reads_in_context("c1", capture_block) is False
    assert eng.reads_in_context("t1", legacy_text_block) is True

    # Opt-in debug override restores in-context text consumption for 'span'.
    monkeypatch.setenv("NATLANG_NEURALESE_SPAN_IN_CONTEXT", "1")
    assert eng.reads_in_context("s1", span_block) is True
    assert eng.reads_in_context("c1", capture_block) is False


def test_write_text_honors_producer_kind_in_engine_and_sglang_actor():
    """write-text preserves explicit producer_kind (e.g. 'capture') instead of clobbering to 'span'."""
    from natlang_neuralese.serve.engine import Engine
    from natlang_neuralese.serve.sglang_actor import SglangEngine

    seen_engine: list[str | None] = []
    eng = Engine.__new__(Engine)
    eng._native_run = lambda cb, _adapters=None: cb()
    eng._native_write_text_impl = lambda text, value_type=None, **kw: (
        seen_engine.append(kw.get("producer_kind")),
        {"id": "nzs1_ok", "producer_kind": kw.get("producer_kind") or "span"},
    )[1]
    eng.metrics = {}
    eng.native_write_text("hello", value_type="Neuralese<string>", producer_kind="capture")
    assert seen_engine == ["capture"]

    seen_sglang: list[str | None] = []
    sgl = SglangEngine.__new__(SglangEngine)
    sgl._sglang_lock = threading.Lock()
    sgl.native_endpoint_metrics = {}
    sgl.sglang_url = "http://127.0.0.1:9"
    sgl._sglang_write_text = lambda text, value_type=None, context=None, *, producer_kind=None: (
        seen_sglang.append(producer_kind),
        {"id": "nzs1_ok", "producer_kind": producer_kind or "span"},
    )[1]
    sgl.native_write_text("hello", value_type="Neuralese<string>", producer_kind="capture")
    assert seen_sglang == ["capture"]


def test_sglang_release_native_frees_position_memory_and_keeps_lazy_loader():
    """SglangEngine.release_native closes/drops self.position_memory while keeping _position_memory_loader."""
    from natlang_neuralese.serve.sglang_actor import SglangEngine

    closed = {"flag": False}

    class FakePM:
        def close(self):
            closed["flag"] = True

    eng = SglangEngine.__new__(SglangEngine)
    eng._sglang_lock = threading.Lock()
    eng._native_backbone = SimpleNamespace(embedding_weight=torch.zeros(1, dtype=torch.bfloat16))
    eng._native_model = None
    eng.native_ready = True
    eng.shared_model = None
    eng.tokenizer = None
    eng.chat = None
    eng.adapter_cache = None
    eng.prefix_cache = None
    eng.position_memory = FakePM()
    eng._position_memory_loader = {"dir": "/tmp/pm"}
    eng.release_native({"device": "cpu"})

    assert eng.position_memory is None
    assert eng._position_memory_loader == {"dir": "/tmp/pm"}
    assert closed["flag"] is True


def test_serve_native_checkpoint_skips_front_cuda_pm_load_when_sglang_fork_supports_pm(tmp_path, monkeypatch, capsys):
    """When --engine sglang and fork supports NATLANG_POSITION_MEMORY, front skips eager CUDA load and emits no hybrid route."""
    serve_mod = _load_script_module("_test_serve_native_checkpoint", "scripts/neuralese_data/serve_native_checkpoint.py")
    monkeypatch.setattr(serve_mod, "_sglang_fork_supports_position_memory", lambda _args: True)

    engine = SimpleNamespace(
        position_memory=None,
        shared_model=None,
        _position_memory_loader=None,
    )
    args = SimpleNamespace(
        engine="sglang",
        device="cpu",
        position_memory_dir=tmp_path / "pm",
        position_memory_kb=None,
        position_memory_top_k=None,
        position_memory_threshold=None,
        position_memory_scope=None,
        position_memory_max_hits=None,
        position_memory_require_exact=False,
    )
    res = serve_mod.load_position_memory_for_engine(engine, args)
    out = capsys.readouterr().out
    assert res is None
    assert engine.position_memory is None
    assert isinstance(engine._position_memory_loader, dict)
    assert engine._position_memory_loader["dir"] == str((tmp_path / "pm").resolve())
    assert "position_memory_sglang_hybrid_route" not in out


def test_fwem_live_decode_memory_token_reads_in_python_native_engine():
    """Owner Directive 4: Engine._native_apply_memory_token_reads executes FWEM memory reads live during decode."""
    from natlang_neuralese.serve.engine import Engine

    calls: list[dict] = []

    class FakePM:
        memory_token_reader_active = True

        def step_with_memory_reads(self, model, hidden_state, cache, *, state, token_id=None):
            calls.append({"token_id": token_id, "state": state})
            return hidden_state * 2.0, {"updated": True}, 1

    eng = Engine.__new__(Engine)
    eng.shared_model = object()
    eng.position_memory = FakePM()
    eng._native_logits = lambda h: torch.ones(1, 8)
    eng.metrics = {"natlang_position_memory_token_reads_total": 0}

    seq = SimpleNamespace(
        request=SimpleNamespace(position_memory=True),
        native_capture_open=False,
        cache={"updated": False},
        logits=torch.zeros(1, 8),
        memory_read_session=None,
        position_memory_token_reads=0,
    )
    hidden = torch.ones(1, 1, 16)
    eng._native_apply_memory_token_reads(seq, {"h_final": hidden}, token_id=42)

    assert len(calls) == 1
    assert calls[0]["token_id"] == 42
    assert seq.cache == {"updated": True}
    assert torch.allclose(seq.logits, torch.ones(1, 8))
    assert seq.position_memory_token_reads == 1
    assert seq.memory_read_session is not None


def test_sglang_natlang_position_memory_fwem_decode_reads_and_kb_fallback():
    """Owner Directive 4 + Wave 2 item 4: SGLang NatlangPositionMemory has knowledge-best.sqlite fallback and runs live FWEM decode reads."""
    if not SGLANG_FORK_PYTHON.is_dir():
        pytest.skip("sglang-natlang checkout not present")
    pm_path = SGLANG_FORK_PYTHON / "sglang/srt/models/natlang_position_memory.py"
    spec = importlib.util.spec_from_file_location("_test_sglang_natlang_pm", pm_path)
    assert spec and spec.loader
    pm_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pm_mod)
    NatlangPositionMemory = pm_mod.NatlangPositionMemory

    # 1. Verify knowledge-best.sqlite fallback exists in loader.
    src = pm_path.read_text(encoding="utf-8")
    assert "knowledge-best.sqlite" in src

    # 2. Verify apply_decode_memory_token_reads fires live when maybe_read_memory_token triggers.
    pm = NatlangPositionMemory.__new__(NatlangPositionMemory)
    pm.memory_token_reader = object()
    pm._memory_read_states = {}
    pm._total_memory_token_reads = 0
    pm._lock = threading.Lock()

    calls = {"count": 0}

    def fake_maybe_read(h_row, *, state=None, token_id=None):
        calls["count"] += 1
        pm._total_memory_token_reads += 1
        return True, torch.full_like(h_row, 2.5), 0.9

    pm.maybe_read_memory_token = fake_maybe_read
    hidden = torch.zeros(2, 4)
    forward_batch = SimpleNamespace(
        req_pool_indices=torch.tensor([3, 7], dtype=torch.int64),
        input_ids=torch.tensor([11, 22], dtype=torch.int64),
    )
    out = pm.apply_decode_memory_token_reads(hidden, forward_batch, token_enabled=None)
    assert calls["count"] == 2
    assert torch.allclose(out, torch.full_like(hidden, 2.5))
    assert pm._total_memory_token_reads == 2
    assert set(pm._memory_read_states.keys()) == {3, 7}


def test_inkling_steering_bank_loads_jsonl_and_codebook_pt_and_composes_seed_kb(tmp_path):
    """Owner Directive 4: InklingSteeringBank loads JSONL + codebook-step-*.pt, enforces exclude_tasks, and composes with seed_kb."""
    from natlang_neuralese.compiler.t3_server import InklingSteeringBank, _CompositeSeedKB

    # 1. JSONL steering bank with exclude_tasks enforcement.
    jsonl_path = tmp_path / "steering_bank.jsonl"
    rows = [
        {
            "key": [1.0, 0.0, 0.0, 0.0],
            "z_slots": [[0.5, 0.5, 0.0, 0.0]],
            "task_id": "task-excluded",
            "ablation_gain": 0.9,
            "scope": "pkg:alpha",
        },
        {
            "key": [0.95, 0.05, 0.0, 0.0],
            "z_slots": [[0.0, 1.0, 0.0, 0.0]],
            "task_id": "task-allowed",
            "ablation_gain": 0.4,
            "scope": "pkg:alpha",
        },
    ]
    jsonl_path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")

    bank = InklingSteeringBank.from_path(jsonl_path, key_dim=4, value_dim=4)
    assert bank.health_payload()["bank_entries"] == 2

    q = torch.tensor([1.0, 0.0, 0.0, 0.0])
    z, _k, _w, valid, _ls = bank.retrieve_variational_slots(q, exclude_tasks=("task-excluded",), max_slots=2)
    assert z.shape == (1, 1, 4)
    assert bool(valid.all())
    assert torch.allclose(z[0, 0], torch.tensor([0.0, 1.0, 0.0, 0.0]))
    health = bank.health_payload()
    assert health["queries"] == 1
    assert health["hits"] == 1
    assert health["slots_injected"] == 1

    # 2. Codebook checkpoint (.pt) loader.
    ckpt_dir = tmp_path / "inkling_ckpt"
    ckpt_dir.mkdir()
    torch.save(
        {
            "codebook": {
                "weight": torch.tensor([[0.2, 0.4, 0.6, 0.8], [0.8, 0.6, 0.4, 0.2]]),
                "key_weight": torch.tensor([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0]]),
            }
        },
        ckpt_dir / "codebook-step-100.pt",
    )
    pt_bank = InklingSteeringBank.from_path(ckpt_dir, key_dim=4, value_dim=4)
    assert pt_bank.health_payload()["codebook_size"] == 2
    pz, _pk, _pw, pvalid, _pls = pt_bank.retrieve_variational_slots(torch.tensor([1.0, 0.0, 0.0, 0.0]), max_slots=1)
    assert bool(pvalid.all())
    assert torch.allclose(pz[0, 0], torch.tensor([0.2, 0.4, 0.6, 0.8]))

    # 3. _CompositeSeedKB merges primary seed_kb slots with Inkling steering slots.
    class FakePrimaryKB:
        path = str(tmp_path / "seed.sqlite")
        scopes = ("natlang:global",)
        kb = None

        def retrieve_variational_slots(self, _q, **_kw):
            return (
                torch.tensor([[[9.0, 9.0, 9.0, 9.0]]]),
                torch.tensor([[[1.0, 0.0, 0.0, 0.0]]]),
                torch.tensor([[0.99]]),
                torch.tensor([[True]]),
                torch.tensor([[[-1.4, -1.4, -1.4, -1.4]]]),
            )

    composite = _CompositeSeedKB(FakePrimaryKB(), pt_bank)
    mz, _mk, _mw, mvalid, _mls = composite.retrieve_variational_slots(torch.tensor([1.0, 0.0, 0.0, 0.0]), max_slots=2)
    assert mz.shape == (1, 2, 4)
    assert bool(mvalid.all())
    assert torch.allclose(mz[0, 0], torch.tensor([9.0, 9.0, 9.0, 9.0]))
    assert torch.allclose(mz[0, 1], torch.tensor([0.2, 0.4, 0.6, 0.8]))


def test_variational_kb_free_bits_default_and_seesaw_fail_closed_on_neural_keys(tmp_path):
    """Wave 2 item 3: VariationalKBConfig.from_dict defaults free_bits to 0.002; seesaw refuses trigram encoding against neural KB keys."""
    from natlang_neuralese.compiler.variational_kb import VariationalKBConfig

    cfg = VariationalKBConfig.from_dict({})
    assert cfg.free_bits == pytest.approx(0.002)

    seesaw = _load_script_module("_test_evolve_seesaw_driver", "scripts/neuralese_data/evolve_seesaw_driver.py")
    kb_path = tmp_path / "hkb_overlay.sqlite"
    con = sqlite3.connect(str(kb_path))
    con.execute("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)")
    con.execute("INSERT INTO meta VALUES ('key_dim', '1024'), ('value_dim', '256')")
    con.execute("CREATE TABLE experience_writer_provenance (writer_identity TEXT)")
    con.execute("INSERT INTO experience_writer_provenance VALUES ('pplx-embed-v1-0.6B')")
    con.execute(
        "CREATE TABLE records (id INTEGER PRIMARY KEY, scope TEXT, key BLOB, value BLOB, metadata TEXT)"
    )
    k_vec = np.random.default_rng(7).standard_normal(1024).astype("<f4")
    k_vec /= np.linalg.norm(k_vec)
    v_vec = np.zeros(256, dtype="<f4")
    meta_json = json.dumps({"natlang_experience": {"record_id": "rec-1", "text": "solve quadratic equation"}})
    con.execute(
        "INSERT INTO records VALUES (1, ?, ?, ?, ?)",
        ("pkg:math", k_vec.tobytes(), v_vec.tobytes(), meta_json),
    )
    con.commit()
    con.close()

    run_dir = tmp_path / "run1"
    run_dir.mkdir()
    out_path = tmp_path / "exported.jsonl"
    summary = seesaw.export_variational_kb_rollouts(
        run_dirs=[run_dir],
        kb_path=kb_path,
        out_path=out_path,
        excluded=set(),
    )
    assert summary["rows"] == 0
    assert summary["reason"] == "writer_key_space_mismatch"


def test_sleep_compiler_low_dof_fit_computes_distinct_empirical_weights(tmp_path):
    """Wave 2 item 3: low-data packages (2..9 episodes) receive distinct empirical package_weights instead of identical mean_coefficients."""
    sleep_mod = _load_script_module("_test_sleep_compiler", "scripts/neuralese_data/sleep_compiler.py")

    for pkg_name, skill_text in (
        ("alpha", "SQLite query indexing database schema migration"),
        ("beta", "Kubernetes pod networking ingress tls cert"),
        ("db-core", "SQLite database schema query migration index"),
        ("k8s-core", "Kubernetes cluster ingress networking pod tls"),
    ):
        d = tmp_path / "packages" / pkg_name
        d.mkdir(parents=True)
        (d / "SKILL.md").write_text(skill_text, encoding="utf-8")

    meta_bank_pt = tmp_path / "meta_bank.pt"
    torch.save(
        {
            "package_coefficients": {
                "db-core": torch.tensor([1.0, 0.0]),
                "k8s-core": torch.tensor([0.0, 1.0]),
            }
        },
        meta_bank_pt,
    )

    by_pkg = {
        "db-core": [{"task_id": "t-db-1", "source_group": "g-db", "mounted_packages": ["db-core", "alpha"]}],
        "k8s-core": [{"task_id": "t-k8s-1", "source_group": "g-k8s", "mounted_packages": ["k8s-core", "beta"]}],
        "alpha": [{"task_id": "t-db-1", "source_group": "g-db", "mounted_packages": ["db-core", "alpha"]}],
        "beta": [{"task_id": "t-k8s-1", "source_group": "g-k8s", "mounted_packages": ["k8s-core", "beta"]}],
    }

    fit_a = sleep_mod._compute_low_dof_package_fit_inputs(
        domain_root=tmp_path,
        pkg="alpha",
        episodes=by_pkg["alpha"],
        by_pkg=by_pkg,
        meta_bank_pt=meta_bank_pt,
    )
    fit_b = sleep_mod._compute_low_dof_package_fit_inputs(
        domain_root=tmp_path,
        pkg="beta",
        episodes=by_pkg["beta"],
        by_pkg=by_pkg,
        meta_bank_pt=meta_bank_pt,
    )
    assert fit_a["fit_mode"] == "episode_affinity_weights"
    assert fit_b["fit_mode"] == "episode_affinity_weights"
    assert fit_a["package_weights"]["db-core"] > fit_a["package_weights"]["k8s-core"]
    assert fit_b["package_weights"]["k8s-core"] > fit_b["package_weights"]["db-core"]
    assert fit_a["package_weights"] != fit_b["package_weights"]
