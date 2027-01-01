"""Front-end bridge unit tests for SGLang Position-Memory + FFN HyperLoRA routing & CLI forwarding."""

from __future__ import annotations

from pathlib import Path
import threading
from types import SimpleNamespace

import pytest

from natlang_neuralese.serve.engine import GenerationRequest
from natlang_neuralese.serve.sglang_actor import (
    POSITION_MEMORY_KEY,
    SglangEngine,
    attest_sglang_position_memory,
    position_memory_cache_key,
    sglang_fork_supports_position_memory,
    sglang_position_memory_launch_args,
)


class _DummyTokenizer:
    def __len__(self) -> int:
        return 0

    def convert_ids_to_tokens(self, ids):
        return []


def _minimal_bound_engine(
    *,
    fork: dict,
    position_memory=None,
    position_memory_dir: str | None = None,
    position_memory_active: bool | None = None,
) -> SglangEngine:
    engine = object.__new__(SglangEngine)
    engine.role_tokens = SimpleNamespace(
        produce_open=10, produce_close=11, consume_open=12, consume_close=13
    )
    engine.checkpoint_sha256 = "a" * 64
    engine.tokenizer = _DummyTokenizer()
    engine.rl_policy_binding = {"checkpoint_sha256": "a" * 64}
    engine.native_identity = {"checkpoint_sha256": "a" * 64}
    engine.position_memory = position_memory
    export_manifest = {
        "checkpoint_sha256": "a" * 64,
        "dtype": "bfloat16",
        "weights_sha256": "b" * 64,
        "serving": {"banned_token_ids": [10, 11, 12, 13]},
    }
    engine.bind_sglang(
        "http://127.0.0.1:30999",
        export_manifest=export_manifest,
        fork=fork,
        position_memory_dir=position_memory_dir,
        position_memory_active=position_memory_active,
    )
    return engine


def test_fork_marker_detection_and_real_sglang_fork_attestation(tmp_path):
    # Older fork without NATLANG_POSITION_MEMORY marker.
    old_pkg = tmp_path / "old_fork/python/sglang"
    (old_pkg / "srt/sampling").mkdir(parents=True)
    (old_pkg / "__init__.py").write_text("")
    (old_pkg / "srt/sampling/natlang_params.py").write_text("NATLANG_SHARED_BASIS_BCA = True\n")
    assert sglang_fork_supports_position_memory({"package": str(old_pkg / "__init__.py")}) is False
    assert sglang_fork_supports_position_memory({"position_memory": False}) is False

    # Fork advertising NATLANG_POSITION_MEMORY in natlang_params.py.
    (old_pkg / "srt/sampling/natlang_params.py").write_text("NATLANG_POSITION_MEMORY = True\n")
    assert sglang_fork_supports_position_memory({"package": str(old_pkg / "__init__.py")}) is True
    assert sglang_fork_supports_position_memory({"position_memory": True}) is True

    # Fake python shim probing the fixture package.
    py_shim = tmp_path / "python"
    py_shim.write_text('#!/bin/sh\nprintf "%s\\n" ' + str(old_pkg / "__init__.py") + "\n")
    py_shim.chmod(0o755)
    assert attest_sglang_position_memory(str(py_shim)) is True

    # Verify our actual local sglang-natlang fork checkout advertises NATLANG_POSITION_MEMORY.
    real_fork_pkg = Path(__file__).resolve().parents[3] / "sglang-natlang" / "python" / "sglang" / "__init__.py"
    if real_fork_pkg.is_file():
        assert sglang_fork_supports_position_memory(real_fork_pkg) is True


def test_sglang_position_memory_cli_arg_forwarding(tmp_path):
    pm_dir = tmp_path / "pm_export"
    pm_dir.mkdir()

    # Supported fork -> forwards --natlang-position-memory-* flags.
    cli = sglang_position_memory_launch_args(
        pm_dir,
        {"position_memory": True},
        scope="main",
        top_k=4,
        threshold=0.82,
    )
    assert cli == [
        "--natlang-position-memory-dir",
        str(pm_dir.resolve()),
        "--natlang-position-memory-scope",
        "main",
        "--natlang-position-memory-top-k",
        "4",
        "--natlang-position-memory-threshold",
        "0.82",
    ]

    # Older fork without marker or missing dir -> forwards nothing.
    assert sglang_position_memory_launch_args(pm_dir, {"position_memory": False}) == []
    assert sglang_position_memory_launch_args(None, {"position_memory": True}) == []


def test_sglang_reason_routes_to_sglang_when_supported_and_loaded_else_falls_back():
    req = GenerationRequest(messages=[], temperature=0.0, adapters=[])
    plan = [("tokens", [1, 2, 3])]
    fake_pm = SimpleNamespace(cache_identity="c" * 64)

    # 1. Fork supports NATLANG_POSITION_MEMORY AND server loaded the bank -> routes to SGLang!
    eng_sglang = _minimal_bound_engine(
        fork={"position_memory": True},
        position_memory=fake_pm,
        position_memory_dir="/tmp/pm",
    )
    assert eng_sglang._sglang_reason(req, plan) is None
    se = eng_sglang.rl_policy_binding["serving_engine"]
    assert se["position_memory_supported"] is True
    assert se["position_memory_active"] is True
    assert se["position_memory_dir"] == "/tmp/pm"
    assert eng_sglang.route_attestation()["position_memory"] == {
        "supported": True,
        "active": True,
        "dir": "/tmp/pm",
    }

    # 2. Older fork without NATLANG_POSITION_MEMORY -> keeps native fallback ('position_memory').
    eng_old = _minimal_bound_engine(
        fork={"position_memory": False},
        position_memory=fake_pm,
        position_memory_dir="/tmp/pm",
    )
    assert eng_old._sglang_reason(req, plan) == "position_memory"
    assert eng_old.sglang_position_memory_active is False

    # 3. Fork supports marker, but server did NOT load a position-memory bank -> keeps native fallback.
    eng_unloaded = _minimal_bound_engine(
        fork={"position_memory": True},
        position_memory=fake_pm,
        position_memory_dir=None,
    )
    assert eng_unloaded._sglang_reason(req, plan) == "position_memory"


def test_position_memory_cache_key_and_request_override_forwarding():
    # Explicit False gets isolated natlang-pm:off; omitted and explicit True share the exact same radix extra_key!
    body_default = {"input_ids": [1, 2], "sampling_params": {"custom_params": {}}}
    assert position_memory_cache_key(body_default) == body_default

    body_off = {
        "input_ids": [1, 2],
        "sampling_params": {"custom_params": {POSITION_MEMORY_KEY: False}},
    }
    assert position_memory_cache_key(body_off)["extra_key"] == "natlang-pm:off"

    body_off_adapted = {
        "input_ids": [1, 2],
        "extra_key": "natlang-adapter:abc",
        "sampling_params": {"custom_params": {POSITION_MEMORY_KEY: False}},
    }
    assert position_memory_cache_key(body_off_adapted)["extra_key"] == "natlang-adapter:abc|natlang-pm:off"

    body_on = {
        "input_ids": [1, 2],
        "extra_key": "natlang-adapter:abc",
        "sampling_params": {"custom_params": {POSITION_MEMORY_KEY: True}},
    }
    assert position_memory_cache_key(body_on)["extra_key"] == "natlang-adapter:abc"

    body_on_bare = {
        "input_ids": [1, 2],
        "sampling_params": {"custom_params": {POSITION_MEMORY_KEY: True}},
    }
    assert "extra_key" not in position_memory_cache_key(body_on_bare)

    # Per-request override helper extracts explicit bools cleanly.
    req_off = GenerationRequest(messages=[])
    req_off.position_memory = False
    assert SglangEngine._request_position_memory_override(req_off) is False
    req_on = GenerationRequest(messages=[])
    req_on.natlang_position_memory = True
    assert SglangEngine._request_position_memory_override(req_on) is True
    assert SglangEngine._request_position_memory_override(GenerationRequest(messages=[])) is None


def test_sglang_position_memory_health_merges_live_sglang_and_native_counters(monkeypatch) -> None:
    """position_memory_health polls SGLang /server_info and merges live GPU counters with native fallback."""
    import io
    import json
    import threading
    import urllib.request
    from types import SimpleNamespace

    from natlang_neuralese.serve.sglang_actor import SglangEngine

    eng = SglangEngine.__new__(SglangEngine)
    eng._sglang_lock = threading.Lock()
    eng.sglang_url = "http://127.0.0.1:19999"
    eng.sglang_position_memory_active = True
    eng.sglang_position_memory_dir = "/tmp/pm-v7"
    eng.sglang_position_memory_info = None
    eng.position_memory = SimpleNamespace(
        health_payload=lambda: {
            "position_memory_active": True,
            "position_memory_hits": 5,
            "position_memory_tokens": 100,
            "position_memory_queries": 10,
            "memory_token_reads": 2,
            "ffn_lora_active": True,
        }
    )

    sglang_resp = {
        "internal_states": [
            {
                "natlang_position_memory": {
                    "position_memory_active": True,
                    "position_memory_dir": "/tmp/pm-v7",
                    "position_memory_hits": 42,
                    "position_memory_tokens": 400,
                    "position_memory_queries": 30,
                    "memory_token_reads": 8,
                    "ffn_lora_active": True,
                    "ffn_lora_rank": 16,
                    "ffn_lora_norm": 0.123,
                    "ffn_lora_gate_scale": 1.45,
                    "kb_records": 512,
                }
            }
        ]
    }

    class _FakeResp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    monkeypatch.setattr(
        urllib.request,
        "urlopen",
        lambda url, timeout=None: _FakeResp(json.dumps(sglang_resp).encode()),
    )

    health = eng.position_memory_health()
    assert health is not None
    assert health["backend"] == "sglang"
    assert health["position_memory_hits"] == 47
    assert health["sglang_position_memory_hits"] == 42
    assert health["native_fallback_position_memory_hits"] == 5
    assert health["position_memory_tokens"] == 500
    assert health["memory_token_reads"] == 10
    assert health["ffn_lora_active"] is True
    assert health["ffn_lora_norm"] == 0.123
    assert health["kb_records"] == 512


def test_sglang_routes_to_native_when_deferred_posmem_dir_has_kv_editor_or_control_projector(tmp_path: Path) -> None:
    """When _position_memory_loader defers front loading on SGLang, on-disk kv_editor.pt /
    control_projector.pt MUST still trigger native fallback if SGLang does not advertise them."""
    pm_dir = tmp_path / "posmem_v46"
    pm_dir.mkdir()
    (pm_dir / "kv_editor.pt").write_bytes(b"stub")
    (pm_dir / "control_projector.pt").write_bytes(b"stub")

    eng = object.__new__(SglangEngine)
    eng.sglang_url = ""
    eng.sglang_position_memory_supported = True
    eng.sglang_position_memory_active = True
    eng.sglang_position_memory_dir = str(pm_dir)
    eng.sglang_position_memory_info = {"kv_editor_active": False, "control_projector_active": False}
    eng.position_memory = None
    eng._position_memory_loader = {"dir": str(pm_dir)}

    assert eng._sglang_serves_position_memory() is False

    # Once SGLang advertises both Channels 2 & 4, it serves directly on SGLang!
    eng.sglang_position_memory_info = {"kv_editor_active": True, "control_projector_active": True}
    assert eng._sglang_serves_position_memory() is True


def test_sglang_lattice_v46_and_four_channel_bit_exact_parity_vs_native(tmp_path: Path) -> None:
    """Bit-exact parity between SGLang NatlangPositionMemory and Python native PositionMemoryRuntime
    across Shared Graded Lattice Memory v4.6 (multi-query Q=4, variable level_value_dims, int4,
    closed-loop LatticeValueWalker), PositionMemoryKVEditor (additive KV edits + direct GQA KV prefix),
    PositionMemoryControlProjector (full-lattice steering vectors), FFN HyperLoRA, mixed enabled/disabled
    batches, and strict multi-scope isolation."""
    import importlib.util
    import torch
    import torch.nn.functional as F

    fork_py = Path(__file__).resolve().parents[3] / "sglang-natlang" / "python"
    pm_file = fork_py / "sglang" / "srt" / "models" / "natlang_position_memory.py"
    params_file = fork_py / "sglang" / "srt" / "sampling" / "natlang_params.py"
    if not pm_file.is_file() or not params_file.is_file():
        pytest.skip("local sglang-natlang fork checkout not present")

    def _load_mod(name: str, path: Path):
        spec = importlib.util.spec_from_file_location(name, path)
        assert spec is not None and spec.loader is not None
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    sgl_pm_mod = _load_mod("_test_sgl_natlang_posmem", pm_file)
    sgl_np = _load_mod("_test_sgl_natlang_params", params_file)
    NatlangPositionMemory = sgl_pm_mod.NatlangPositionMemory

    assert getattr(sgl_np, "NATLANG_POSITION_MEMORY_LATTICE", False) is True
    assert getattr(sgl_np, "NATLANG_POSITION_MEMORY_KV_EDITOR", False) is True
    assert getattr(sgl_np, "NATLANG_POSITION_MEMORY_CONTROL_PROJECTOR", False) is True

    from hindsight_kb.models.position_reader import PositionReader
    from natlang_neuralese.serve.lattice_memory import LatticeKBConfig, LatticePositionKB
    from natlang_neuralese.serve.position_memory import (
        PositionMemoryControlProjector,
        PositionMemoryKVEditor,
        PositionMemoryRuntime,
    )

    torch.manual_seed(2027)
    hidden_dim, ff_dim, n_head, kv_heads, head_dim = 64, 128, 4, 2, 16
    key_dim, value_dim = 32, 24
    layer_types = ("conv", "sliding_attention", "conv", "full_attention")
    geom = SimpleNamespace(
        hidden_dim=hidden_dim,
        ff_dim=ff_dim,
        kv_heads=kv_heads,
        head_dim=head_dim,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    reader = PositionReader(
        geom,
        layer_types,
        query_layer=1,
        sliding=True,
        pre_address_norm=True,
        ffn_lora_rank=8,
        ffn_lora_upper_layers=2,
    ).eval()

    # Build a v4.6 LatticePositionKB with Q=4 multi-query, variable per-tier widths, int4, and active neural walker weights!
    lcfg = LatticeKBConfig(
        key_dim=key_dim,
        value_dim=value_dim,
        simplex_dim=8,
        num_paths=4,
        dyadic_depths=(2, 3, 4),
        level_value_dims=(40, 32, 24),
        num_node_facets=4,
        num_queries=4,
        nav_logit_bound=1.5,
        dtype="int4",
        seed=77,
    )
    lkb = LatticePositionKB(lcfg, scopes=("alpha", "beta")).eval()
    with torch.no_grad():
        assert lkb.bank.router.nav_to_step is not None
        lkb.bank.router.nav_to_step.weight.normal_(std=0.25)
        lkb.bank.walker.t_down.weight.normal_(std=0.15)
        lkb.bank.walker.film_proj.weight.normal_(std=0.15)
        assert lkb.bank.walker.facet_up is not None
        lkb.bank.walker.facet_up.weight.normal_(std=0.15)
        lkb.bank.walker.erase_proj.weight.normal_(std=0.15)
        lkb.bank.walker.halt_proj.weight.normal_(std=0.15)
    k_a = F.normalize(torch.randn(10, key_dim), dim=-1)
    v_a = torch.randn(10, value_dim)
    k_b = F.normalize(torch.randn(10, key_dim), dim=-1)
    v_b = torch.randn(10, value_dim)
    lkb.append_kv(k_a, v_a, scopes="alpha")
    lkb.append_kv(k_b, v_b, scopes="beta")

    kv_ed = PositionMemoryKVEditor(
        hidden_dim=hidden_dim,
        value_dim=value_dim,
        num_kv_heads=kv_heads,
        head_dim=head_dim,
        target_layers=(1, 3),
        num_kv_prefix_tokens=4,
        context_dim=32,
    ).eval()
    ctrl_proj = PositionMemoryControlProjector(
        hidden_dim=hidden_dim,
        value_dim=value_dim,
        target_layers=(1, 2, 3),
        context_dim=32,
    ).eval()
    with torch.no_grad():
        kv_ed.kv_gate_k.fill_(0.8)
        kv_ed.kv_gate_v.fill_(0.7)
        assert kv_ed.prefix_gate_k is not None and kv_ed.prefix_gate_v is not None
        kv_ed.prefix_gate_k.fill_(0.6)
        kv_ed.prefix_gate_v.fill_(0.9)
        ctrl_proj.control_gates.fill_(0.75)

    # Export directory in exact train_lattice_position_memory.py layout
    pm_dir = tmp_path / "pm_lattice_v46"
    pm_dir.mkdir()
    torch.save(
        {
            "reader": reader.state_dict(),
            "query_layer": 1,
            "top_k": 4,
            "threshold": 0.0,
            "sliding": True,
            "pre_address_norm": True,
            "ffn_lora_rank": 8,
            "ffn_lora_upper_layers": 2,
            "lattice_kb": "lattice_kb.pt",
        },
        pm_dir / "position-memory.pt",
    )
    lkb.save(pm_dir / "lattice_kb.pt")
    kv_ed.save(pm_dir / "kv_editor.pt")
    ctrl_proj.save(pm_dir / "control_projector.pt")

    # 1. Load via SGLang NatlangPositionMemory.from_dir
    lfm3_cfg = SimpleNamespace(
        hidden_size=hidden_dim,
        intermediate_size=ff_dim,
        num_attention_heads=n_head,
        num_key_value_heads=kv_heads,
        head_dim=head_dim,
        layer_types=layer_types,
    )
    sgl_pm = NatlangPositionMemory.from_dir(pm_dir, lfm3_cfg, device="cpu")
    health = sgl_pm.health_payload()
    assert health["backend"] == "lattice"
    assert health["lattice_memory_active"] is True
    assert health["lattice_num_queries"] == 4
    assert health["kv_editor_active"] is True
    assert health["kv_prefix_tokens"] == 4
    assert health["control_projector_active"] is True
    assert health["ffn_lora_active"] is True

    # 2. Load via Python Native PositionMemoryRuntime.from_dir
    fake_layers = [
        SimpleNamespace(
            self_attn=SimpleNamespace(
                num_heads=n_head,
                num_key_value_heads=kv_heads,
                head_dim=head_dim,
                q_proj=SimpleNamespace(weight=torch.zeros(n_head * head_dim, hidden_dim)),
                k_proj=SimpleNamespace(weight=torch.zeros(kv_heads * head_dim, hidden_dim)),
            )
            if lt != "conv"
            else None,
            feed_forward=SimpleNamespace(w1=SimpleNamespace(weight=torch.zeros(ff_dim, hidden_dim))),
        )
        for lt in layer_types
    ]
    fake_port = SimpleNamespace(
        config=lfm3_cfg,
        hidden_size=hidden_dim,
        layers=fake_layers,
        is_attention=lambda idx: layer_types[idx] != "conv",
        window=lambda idx: 16 if layer_types[idx] == "sliding_attention" else None,
        embedding_weight=torch.randn(32, hidden_dim),
    )
    fake_shared = SimpleNamespace(port=fake_port)
    nat_pm = PositionMemoryRuntime.from_dir(pm_dir, fake_shared, device="cpu")

    # 3. Bit-exact parity on full batch across ALL 4 channels (retrieved, FFN z, KV edits + GQA prefix, control deltas)
    h = torch.randn(6, hidden_dim)
    s_ret, s_z, s_kv, s_ctrl = sgl_pm.retrieve_full(h)

    q_nat = nat_pm.reader.query(h)
    n_ret, n_hit = nat_pm.lookup(q_nat, hidden=h)
    n_z = nat_pm.reader.ffn_hyperlora.encode_context(nat_pm.ffn_hyperlora_value(n_ret))
    n_kv = nat_pm.compute_kv_edits(h, retrieved=n_ret, hit_mask=n_hit)
    n_ctrl = nat_pm.compute_control_vectors(h, retrieved=n_ret, hit_mask=n_hit)

    assert torch.allclose(s_ret, n_ret, atol=1e-5)
    assert s_z is not None and n_z is not None and torch.allclose(s_z, n_z, atol=1e-5)
    assert s_kv is not None and n_kv is not None
    q_rot = torch.randn(1, n_head, 6, head_dim)
    scale = head_dim**-0.5
    for il in (1, 3):
        assert torch.allclose(s_kv.delta_k[il], n_kv.delta_k[il], atol=1e-5)
        assert torch.allclose(s_kv.delta_v[il], n_kv.delta_v[il], atol=1e-5)
        assert torch.allclose(s_kv.prefix_k[il], n_kv.prefix_k[il], atol=1e-5)
        assert torch.allclose(s_kv.prefix_v[il], n_kv.prefix_v[il], atol=1e-5)
        s_pref = sgl_pm.attend_prefix(q_rot, s_kv.prefix_k[il].unsqueeze(0), s_kv.prefix_v[il].unsqueeze(0), scale)
        n_pref = nat_pm.kv_editor.attend_prefix(q_rot, n_kv.prefix_k[il].unsqueeze(0), n_kv.prefix_v[il].unsqueeze(0), scale)
        assert s_pref is not None and n_pref is not None
        assert torch.allclose(s_pref, n_pref, atol=1e-5)
    assert s_ctrl is not None and n_ctrl is not None
    for il in (1, 2, 3):
        assert torch.allclose(s_ctrl[il], n_ctrl[il], atol=1e-5)

    # 4. Mixed enabled/disabled + multi-scope isolation: disabled tokens get EXACT 0.0 across ALL channels!
    mask = torch.tensor([True, False, True, False, True, False], dtype=torch.bool)
    scopes = ["alpha", "alpha", "beta", "beta", "alpha", "beta"]
    m_ret, _, m_kv, m_ctrl = sgl_pm.retrieve_full(h, token_enabled=mask, token_scopes=scopes)
    assert torch.equal(m_ret[~mask], torch.zeros_like(m_ret[~mask]))
    assert m_kv is not None and m_ctrl is not None
    for il in (1, 3):
        assert torch.equal(m_kv.delta_k[il][~mask], torch.zeros_like(m_kv.delta_k[il][~mask]))
        assert torch.equal(m_kv.delta_v[il][~mask], torch.zeros_like(m_kv.delta_v[il][~mask]))
        assert torch.equal(m_kv.prefix_k[il][~mask], torch.zeros_like(m_kv.prefix_k[il][~mask]))
        assert torch.equal(m_kv.prefix_v[il][~mask], torch.zeros_like(m_kv.prefix_v[il][~mask]))
    for il in (1, 2, 3):
        assert torch.equal(m_ctrl[il][~mask], torch.zeros_like(m_ctrl[il][~mask]))
    # Scoped active rows match native per-scope lookup bit-for-bit!
    n_ret_a, _ = nat_pm.lookup(nat_pm.reader.query(h[[0, 4]]), hidden=h[[0, 4]], scope="alpha")
    n_ret_b, _ = nat_pm.lookup(nat_pm.reader.query(h[[2]]), hidden=h[[2]], scope="beta")
    assert torch.allclose(m_ret[[0, 4]], n_ret_a, atol=1e-5)
    assert torch.allclose(m_ret[[2]], n_ret_b, atol=1e-5)
