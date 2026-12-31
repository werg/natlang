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
