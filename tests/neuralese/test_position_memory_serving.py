"""Unit tests for live `--position-memory-dir` serving, FFN HyperLoRA execution, health telemetry, and CLI passthrough."""
from __future__ import annotations

import json
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
import urllib.request

import pytest
import torch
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
from natlang_neuralese.serve.http import serve  # noqa: E402
from natlang_neuralese.serve.position_memory import PositionMemoryRuntime  # noqa: E402
from natlang_neuralese.serve.sglang_actor import SglangEngine  # noqa: E402


def _build_tiny_checkpoint(tmp_path: Path) -> tuple[Path, Path]:
    base = tmp_path / "base"
    base.mkdir()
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
    torch.manual_seed(41)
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
    return base, ckpt


def _export_position_memory_dir(
    out_dir: Path,
    *,
    ff_dim: int = 256,
    ffn_lora_rank: int = 8,
    open_ffn_gates: bool = False,
    open_kv_gates: bool = False,
    threshold: float = -1.0,
) -> Path:
    from hindsight_kb.kb.base import Record
    from hindsight_kb.kb.sqlite import SQLiteKB
    from hindsight_kb.models.position_reader import PositionReader

    out_dir.mkdir(parents=True, exist_ok=True)
    key_dim = 16
    value_dim = 12
    geom = SimpleNamespace(
        hidden_dim=32,
        ff_dim=int(ff_dim),
        kv_heads=2,
        head_dim=8,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    layer_types = ("conv", "full_attention", "conv", "full_attention")
    torch.manual_seed(101)
    reader = PositionReader(
        geom,
        layer_types,
        query_layer=2,
        ffn_lora_rank=ffn_lora_rank,
        ffn_lora_upper_layers=2,
    )
    if open_ffn_gates and reader.ffn_hyperlora is not None:
        reader.ffn_hyperlora.ffn_gate_up.data.fill_(0.8)
        reader.ffn_hyperlora.ffn_gate_down.data.fill_(-0.7)
    if open_kv_gates:
        for g in reader.gates.values():
            g.weight.data.normal_(std=0.25)

    kb_path = out_dir / "kb.sqlite"
    with SQLiteKB(kb_path, key_dim, value_dim) as kb:
        kb.upsert(
            [
                Record(0, torch.randn(key_dim), torch.randn(value_dim), scope="agentic"),
                Record(1, torch.randn(key_dim), torch.randn(value_dim), scope="agentic"),
            ]
        )
        reader.save(
            out_dir / "position-memory.pt",
            decoder_identity="tiny-lfm2@test",
            top_k=2,
            threshold=threshold,
            database_id=kb.database_id,
            generation=kb.generation,
            training_lineage=("t0",),
            extra={"kb": kb_path.name, "index": "exact"},
        )
    return out_dir


def test_position_memory_native_step_batch_and_http_health_end_to_end(tmp_path: Path) -> None:
    """Verify live PositionReader + FFN HyperLoRA execution, step-0 identity, batched parity, and HTTP health."""
    _, ckpt = _build_tiny_checkpoint(tmp_path)
    engine = load_native_engine(str(ckpt), device="cpu", dtype=torch.float32)
    actual_ff_dim = int(engine.shared_model.port.layers[0].feed_forward.w3.out_features)
    pm_zero_dir = _export_position_memory_dir(
        tmp_path / "pm_zero", ff_dim=actual_ff_dim, ffn_lora_rank=8, open_ffn_gates=False
    )
    pm_active_dir = _export_position_memory_dir(
        tmp_path / "pm_active", ff_dim=actual_ff_dim, ffn_lora_rank=8, open_ffn_gates=True
    )
    ids = torch.tensor([[4, 5, 6, 7]], dtype=torch.long)

    with torch.inference_mode():
        base_out = native_step(engine.shared_model, ids)

        # 1. Step-0 zero-init identity in native_step!
        pm_zero = PositionMemoryRuntime.from_dir(pm_zero_dir, engine.shared_model, device="cpu")
        try:
            engine.attach_position_memory(pm_zero)
            zero_out = native_step(engine.shared_model, ids)
            assert torch.equal(zero_out["h_final"], base_out["h_final"])
            assert zero_out["position_memory_hits"] == 4
            assert zero_out["position_memory_tokens"] == 4
        finally:
            engine.attach_position_memory(None)
            pm_zero.close()

        # 2. Active FFN HyperLoRA modifies logits in BOTH native_step and native_step_batch identically!
        pm_active = PositionMemoryRuntime.from_dir(pm_active_dir, engine.shared_model, device="cpu")
        engine.attach_position_memory(pm_active)
        try:
            prefill = native_step(engine.shared_model, ids[:, :3])
            step_one = native_step(engine.shared_model, ids[:, 3:4], prefill["cache"])
            full_active = native_step(engine.shared_model, ids)
            assert (full_active["h_final"] - base_out["h_final"]).abs().max() > 1e-4
            assert torch.allclose(step_one["h_final"], full_active["h_final"][:, 3:4], atol=1e-5)

            batched = native_step_batch(
                engine.shared_model,
                torch.tensor([[7], [7]], dtype=torch.long),
                [prefill["cache"], prefill["cache"]],
            )
            assert len(batched) == 2
            assert torch.allclose(batched[0]["h_final"], step_one["h_final"], atol=1e-5)
            assert batched[0]["position_memory_hits"] == 1
            assert batched[1]["position_memory_tokens"] == 1

            # 3. Live HTTP server exposes /health, /v1/neuralese/info, and chat response metadata!
            engine.start()
            server = serve(engine, "127.0.0.1", 0)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            endpoint = f"http://{server.server_address[0]}:{server.server_address[1]}"
            try:
                def get_json(path: str):
                    with urllib.request.urlopen(endpoint + path, timeout=15) as resp:
                        return json.loads(resp.read())

                health_before = get_json("/health")
                assert health_before["status"] == "ok"
                assert health_before["position_memory_active"] is True
                assert health_before["ffn_lora_active"] is True
                assert health_before["position_memory"]["ffn_lora_rank"] == 8
                hits_before = health_before["position_memory_hits"]

                info = get_json("/v1/neuralese/info")
                assert "native.position-memory" in info["capabilities"]
                assert "native.position-memory.ffn-hyperlora" in info["capabilities"]
                assert info["position_memory"]["position_memory_active"] is True

                req = urllib.request.Request(
                    endpoint + "/v1/chat/completions",
                    data=json.dumps(
                        {
                            "model": engine.model_name,
                            "messages": [{"role": "user", "content": "t4 t5 t6"}],
                            "max_tokens": 3,
                            "temperature": 0.0,
                        }
                    ).encode(),
                    headers={"content-type": "application/json"},
                )
                with urllib.request.urlopen(req, timeout=30) as resp:
                    chat = json.loads(resp.read())

                pm_resp = chat.get("x_natlang_position_memory")
                assert pm_resp is not None
                assert pm_resp["position_memory_active"] is True
                assert pm_resp["ffn_lora_active"] is True
                assert pm_resp["ffn_lora_rank"] == 8
                assert pm_resp["position_memory_hits"] > 0
                assert pm_resp["position_memory_tokens"] >= pm_resp["position_memory_hits"]

                health_after = get_json("/health")
                assert health_after["position_memory_hits"] > hits_before
            finally:
                server.shutdown()
                server.server_close()
                engine.stop()
        finally:
            engine.attach_position_memory(None)
            pm_active.close()


def test_sglang_hybrid_routes_explicitly_and_cli_passthroughs(tmp_path: Path, monkeypatch) -> None:
    """Verify SglangEngine never silently drops position_memory, and CLI scripts wire flags cleanly."""
    import evolve_seesaw_driver
    import launch_evolve_local_adapted
    import serve_native_checkpoint

    # 1. SglangEngine._sglang_reason explicitly routes to native when position_memory is active.
    fake_sglang = object.__new__(SglangEngine)
    fake_sglang.sglang_unsupported = lambda req, plan: None
    fake_sglang.native_default_adapters = None
    fake_sglang.position_memory = object()
    fake_req = SimpleNamespace(adapters=None)
    reason = SglangEngine._sglang_reason(fake_sglang, fake_req, [])
    assert reason is not None and "position_memory" in reason

    # 2. serve_native_checkpoint CLI parser accepts --position-memory-dir.
    parser = serve_native_checkpoint.build_parser()
    parsed = parser.parse_args(
        [
            "--checkpoint",
            str(tmp_path / "ckpt.pt"),
            "--checkpoint-sha256",
            "deadbeef",
            "--position-memory-dir",
            str(tmp_path / "posmem"),
            "--position-memory-top-k",
            "8",
        ]
    )
    assert parsed.position_memory_dir == tmp_path / "posmem"
    assert parsed.position_memory_top_k == 8

    # 3. launch_evolve_local_adapted passes --position-memory-dir and keeps --engine sglang when the
    #    SGLang fork supports GPU Position-Memory, falling back to --engine native on older forks.
    base_args = SimpleNamespace(
        checkpoint=tmp_path / "ckpt.pt",
        checkpoint_sha256="deadbeef",
        base=tmp_path / "base",
        port=8410,
        kv_gb=16,
        max_running=64,
        context=65536,
        adapter_slots=4,
        adapter_rank=48,
        t3_compiler_state=None,
        t3_kb=None,
        t3_kb_index="ivf",
        t3_seed_kb=None,
        t3_native_query_projector=None,
        position_memory_dir=tmp_path / "posmem",
        position_memory_scope="agentic",
        position_memory_threshold=0.4,
        engine="auto",
    )
    monkeypatch.setattr(launch_evolve_local_adapted, "_sglang_fork_supports_position_memory", lambda: True)
    actor_cmd_gpu = launch_evolve_local_adapted.build_actor_command(base_args, tmp_path / "store")
    assert "--engine" in actor_cmd_gpu and actor_cmd_gpu[actor_cmd_gpu.index("--engine") + 1] == "sglang"
    assert "--position-memory-dir" in actor_cmd_gpu and str(tmp_path / "posmem") in actor_cmd_gpu
    assert "--position-memory-scope" in actor_cmd_gpu and "agentic" in actor_cmd_gpu
    assert "--position-memory-threshold" in actor_cmd_gpu and "0.4" in actor_cmd_gpu

    monkeypatch.setattr(launch_evolve_local_adapted, "_sglang_fork_supports_position_memory", lambda: False)
    actor_cmd = launch_evolve_local_adapted.build_actor_command(base_args, tmp_path / "store")
    assert "--engine" in actor_cmd and actor_cmd[actor_cmd.index("--engine") + 1] == "native"
    assert "--position-memory-dir" in actor_cmd and str(tmp_path / "posmem") in actor_cmd

    # Without --position-memory-dir, --engine auto keeps sglang.
    base_args_no_pm = SimpleNamespace(**{**vars(base_args), "position_memory_dir": None})
    actor_cmd_sglang = launch_evolve_local_adapted.build_actor_command(base_args_no_pm, tmp_path / "store")
    assert actor_cmd_sglang[actor_cmd_sglang.index("--engine") + 1] == "sglang"
    assert "--position-memory-dir" not in actor_cmd_sglang

    # 4. evolve_seesaw_driver invokes train_lattice_position_memory.py, drops legacy superposition, and forwards --ffn-lora-rank (default 32, 0 opt-out).
    cmd_default = evolve_seesaw_driver.build_posmem_seesaw_command(
        hindsight_kb_root=tmp_path / "hkb",
        checkpoint=tmp_path / "ckpt.pt",
        data_dir=tmp_path / "data",
        output_dir=tmp_path / "out",
    )
    assert "train_lattice_position_memory.py" in cmd_default[2]
    assert "--superposition-compression-ratio" not in cmd_default
    assert "--ffn-lora-rank" in cmd_default and cmd_default[cmd_default.index("--ffn-lora-rank") + 1] == "32"
    assert "--kv-prefix-tokens" in cmd_default and cmd_default[cmd_default.index("--kv-prefix-tokens") + 1] == "4"
    assert "--num-queries" in cmd_default and cmd_default[cmd_default.index("--num-queries") + 1] == "4"

    cmd_opt_out = evolve_seesaw_driver.build_posmem_seesaw_command(
        hindsight_kb_root=tmp_path / "hkb",
        checkpoint=tmp_path / "ckpt.pt",
        data_dir=tmp_path / "data",
        output_dir=tmp_path / "out",
        ffn_lora_rank=0,
    )
    assert cmd_opt_out[cmd_opt_out.index("--ffn-lora-rank") + 1] == "0"
