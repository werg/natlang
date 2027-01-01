"""CPU end-to-end numerical parity test for Shared-Basis LoRA and Position-Memory in llama-server.

Builds a tiny deterministic FP32 LFM3 GGUF (conv + sliding_attention + conv + full_attention) alongside
an exact PyTorch mirror and verifies live `llama-server` HTTP behavior & log-probability parity for:
  1. `/v1/neuralese/info` & `/health` capability/health advertisements (`native.shared_basis_lora`,
     `position_memory`, `native.position-memory`, `native.position-memory.ffn-hyperlora`,
     `native.position-memory.memory-token-reader`).
  2. Shared-Basis LoRA (`--shared-basis` + per-request `x_natlang_adapters` / `lora` `shared_basis_cores`):
     - direct `.safetensors` (fused SGLang `qkv_proj.C` / `gate_up_proj.C` + unfused conv/out/w2)
     - converted `.gguf` core files
     - rectangular (`r_l != r_r`) and square cores
     - linear stacking of multiple cores (`scale_1 * C_1 + scale_2 * C_2`)
     - concurrent multi-sequence batching (base + core A + core B simultaneously, zero cross-talk)
  3. Position-Memory (`--position-memory-dir` with `position-memory.gguf` + optional external `kb.bin`):
     - `PositionReader` (`pre_address_norm`, residual edits on conv layers, KV edits before RoPE on attn layers,
       `embed_rms_target` RMS matching)
     - `MatchVerifier` (`hybrid` mode)
     - `PositionMemoryFFNHyperLoRA` (`apply_up` & `apply_down` on upper layers)
     - FWEM `UncertaintyGatedMemoryTokenReader` on decode steps
     - per-request `x_natlang_position_memory: false` vs `true` toggle + strict boolean validation + hit/read telemetry.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import types
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import numpy as np
import pytest
import torch
import torch.nn.functional as F

_REPO_PARENT = Path(__file__).resolve().parents[2].parent
_LLAMA_CANDIDATES = (
    Path(os.environ["NATLANG_LLAMA_CPP_DIR"]) if os.environ.get("NATLANG_LLAMA_CPP_DIR") else None,
    _REPO_PARENT / "llama.cpp-neuralese",
    Path.home() / "llama.cpp-neuralese",
)
LLAMA_CPP_DIR = next((p for p in _LLAMA_CANDIDATES if p is not None and p.is_dir()), _REPO_PARENT / "llama.cpp-neuralese")
LLAMA_SERVER_BIN = LLAMA_CPP_DIR / "build-cpu" / "bin" / "llama-server"
GGUF_PY_DIR = LLAMA_CPP_DIR / "gguf-py"
_HINDSIGHT_CANDIDATES = (
    Path(os.environ["NATLANG_HINDSIGHT_KB"]) if os.environ.get("NATLANG_HINDSIGHT_KB") else None,
    _REPO_PARENT / "hindsight-kb",
    Path.home() / "hindsight-kb",
)
HINDSIGHT_KB_SRC = next((p for p in _HINDSIGHT_CANDIDATES if p is not None and p.is_dir()), _REPO_PARENT / "hindsight-kb") / "src"

for _p in (GGUF_PY_DIR, LLAMA_CPP_DIR, HINDSIGHT_KB_SRC):
    if _p.is_dir() and str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

gguf = pytest.importorskip("gguf")
from safetensors.torch import save_file  # noqa: E402

from convert_position_memory_to_gguf import export_position_memory_to_gguf  # noqa: E402
from convert_shared_basis_to_gguf import (  # noqa: E402
    convert_shared_basis,
    convert_shared_basis_cores,
)
from hindsight_kb.kb.base import Record  # noqa: E402
from hindsight_kb.kb.sqlite import SQLiteKB  # noqa: E402
from hindsight_kb.models.position_reader import PositionReader  # noqa: E402
from natlang_neuralese.serve.fwem_memory import (  # noqa: E402
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
    compute_embedding_rms_norm,
    save_memory_token_reader,
)


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _http_json(
    url: str,
    payload: dict | None = None,
    *,
    timeout: float = 30.0,
) -> tuple[int, dict]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data is not None else {},
        method="POST" if data is not None else "GET",
    )
    try:
        with urlopen(req, timeout=timeout) as resp:
            return int(resp.status), json.loads(resp.read().decode("utf-8"))
    except HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return int(err.code), body


class _LlamaServerProcess:
    def __init__(self, args: list[str], *, port: int) -> None:
        self.port = port
        self.base_url = f"http://127.0.0.1:{port}"
        env = dict(os.environ)
        env["OMP_NUM_THREADS"] = "1"
        env["MKL_NUM_THREADS"] = "1"
        cmd = [
            str(LLAMA_SERVER_BIN),
            "--host", "127.0.0.1",
            "--port", str(port),
            "--no-webui",
            "--threads", "2",
            "--ctx-size", "256",
            "--batch-size", "64",
            "--ubatch-size", "64",
            "--flash-attn", "off",
            "--cache-type-k", "f32",
            "--cache-type-v", "f32",
            "--no-warmup",
            *args,
        ]
        self.log_file = tempfile.NamedTemporaryFile(mode="w+", prefix="llama_pm_sb_", suffix=".log", delete=False)
        self.proc = subprocess.Popen(
            cmd,
            stdout=self.log_file,
            stderr=subprocess.STDOUT,
            env=env,
        )

    def wait_ready(self, timeout: float = 30.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                self.log_file.flush()
                self.log_file.seek(0)
                raise RuntimeError(f"llama-server exited early ({self.proc.returncode}):\n{self.log_file.read()}")
            try:
                status, body = _http_json(f"{self.base_url}/health", timeout=2.0)
                if status == 200 and body.get("status") == "ok":
                    return
            except Exception:
                pass
            time.sleep(0.1)
        self.log_file.flush()
        self.log_file.seek(0)
        raise TimeoutError(f"llama-server did not become ready:\n{self.log_file.read()}")

    def close(self) -> None:
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=5.0)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=5.0)
        self.log_file.close()
        try:
            os.unlink(self.log_file.name)
        except OSError:
            pass

    def __enter__(self) -> "_LlamaServerProcess":
        self.wait_ready()
        return self

    def __exit__(self, *_exc) -> None:
        self.close()


# ---------------------------------------------------------------------------
# Tiny Deterministic FP32 LFM3 Model + Exact PyTorch Mirror
# ---------------------------------------------------------------------------


def _rms_norm(x: torch.Tensor, weight: torch.Tensor, eps: float) -> torch.Tensor:
    inv = torch.rsqrt(x.float().pow(2).mean(dim=-1, keepdim=True) + eps)
    return (x.float() * inv) * weight.float()


def _apply_neox_rope(
    x: torch.Tensor,  # [T, n_heads, head_dim]
    positions: torch.Tensor,  # [T]
    freq_base: float,
    rope_factors: torch.Tensor | None = None,
) -> torch.Tensor:
    head_dim = x.shape[-1]
    half = head_dim // 2
    idx = torch.arange(0, half, dtype=torch.float32)
    inv_freq = 1.0 / (float(freq_base) ** (2.0 * idx / float(head_dim)))
    if rope_factors is not None:
        inv_freq = inv_freq / rope_factors.float()
    angles = positions.float().unsqueeze(-1) * inv_freq.unsqueeze(0)  # [T, half]
    cos = torch.cos(angles).unsqueeze(1)  # [T, 1, half]
    sin = torch.sin(angles).unsqueeze(1)
    x1 = x[..., :half]
    x2 = x[..., half:]
    return torch.cat((x1 * cos - x2 * sin, x1 * sin + x2 * cos), dim=-1)


class TinyLfm3Fixture:
    """Tiny 4-layer FP32 LFM3 model (conv, sliding_attention, conv, full_attention) + GGUF writer."""

    def __init__(self, seed: int = 1234) -> None:
        self.hidden_dim = 64
        self.ff_dim = 128
        self.n_head = 4
        self.n_head_kv = 2
        self.head_dim = 16
        self.l_cache = 3
        self.n_swa = 16
        self.n_vocab = 64
        self.eps = 1e-5
        self.rope_base_full = 1000000.0
        self.rope_base_swa = 10000.0
        self.layer_types = ("conv", "sliding_attention", "conv", "full_attention")
        self.n_layer = len(self.layer_types)

        g = torch.Generator().manual_seed(seed)

        def _w(*shape: int, scale: float = 0.08) -> torch.Tensor:
            return (torch.randn(shape, generator=g, dtype=torch.float32) * scale).contiguous()

        def _norm(d: int) -> torch.Tensor:
            return (1.0 + 0.05 * torch.randn((d,), generator=g, dtype=torch.float32)).contiguous()

        self.weights: dict[str, torch.Tensor] = {
            "token_embd.weight": _w(self.n_vocab, self.hidden_dim, scale=0.25),
            "output_norm.weight": _norm(self.hidden_dim),
            "output.weight": _w(self.n_vocab, self.hidden_dim, scale=0.20),
            "rope_freqs.weight": torch.ones(self.head_dim // 2, dtype=torch.float32),
        }

        for il, kind in enumerate(self.layer_types):
            p = f"blk.{il}"
            self.weights[f"{p}.attn_norm.weight"] = _norm(self.hidden_dim)
            self.weights[f"{p}.ffn_norm.weight"] = _norm(self.hidden_dim)
            self.weights[f"{p}.ffn_gate.weight"] = _w(self.ff_dim, self.hidden_dim)
            self.weights[f"{p}.ffn_up.weight"] = _w(self.ff_dim, self.hidden_dim)
            self.weights[f"{p}.ffn_down.weight"] = _w(self.hidden_dim, self.ff_dim)
            if kind == "conv":
                self.weights[f"{p}.shortconv.in_proj.weight"] = _w(3 * self.hidden_dim, self.hidden_dim)
                self.weights[f"{p}.shortconv.out_proj.weight"] = _w(self.hidden_dim, self.hidden_dim)
                self.weights[f"{p}.shortconv.conv.weight"] = _w(self.hidden_dim, self.l_cache, scale=0.2)
            else:
                q_dim = self.n_head * self.head_dim
                kv_dim = self.n_head_kv * self.head_dim
                self.weights[f"{p}.attn_q.weight"] = _w(q_dim, self.hidden_dim)
                self.weights[f"{p}.attn_k.weight"] = _w(kv_dim, self.hidden_dim)
                self.weights[f"{p}.attn_v.weight"] = _w(kv_dim, self.hidden_dim)
                self.weights[f"{p}.attn_output.weight"] = _w(self.hidden_dim, q_dim)
                self.weights[f"{p}.attn_gate.weight"] = _w(self.n_head, self.hidden_dim)
                self.weights[f"{p}.attn_q_norm.weight"] = _norm(self.head_dim)
                self.weights[f"{p}.attn_k_norm.weight"] = _norm(self.head_dim)

    def write_gguf(self, path: Path) -> Path:
        writer = gguf.GGUFWriter(str(path), arch="lfm3")
        writer.add_name("tiny-lfm3-parity")
        writer.add_context_length(256)
        writer.add_embedding_length(self.hidden_dim)
        writer.add_block_count(self.n_layer)
        writer.add_feed_forward_length(self.ff_dim)
        writer.add_head_count(self.n_head)
        kv_counts = [0 if k == "conv" else self.n_head_kv for k in self.layer_types]
        writer.add_head_count_kv(kv_counts)
        writer.add_key_length(self.head_dim)
        writer.add_value_length(self.head_dim)
        writer.add_layer_norm_rms_eps(self.eps)
        writer.add_rope_dimension_count(self.head_dim)
        writer.add_rope_freq_base(self.rope_base_full)
        writer.add_float32("lfm3.rope.freq_base_swa", self.rope_base_swa)
        writer.add_uint32("lfm3.shortconv.l_cache", self.l_cache)
        writer.add_uint32("lfm3.attention.sliding_window", self.n_swa)
        writer.add_array(
            "lfm3.attention.sliding_window_pattern",
            [k == "sliding_attention" for k in self.layer_types],
        )

        # Simple 64-token SPM/llama vocab: 0=BOS, 1=EOS, 2..63 = synthetic tokens
        tokens = ["<|startoftext|>", "<|endoftext|>"] + [f"t{i}" for i in range(2, self.n_vocab)]
        tok_types = [gguf.TokenType.CONTROL, gguf.TokenType.CONTROL] + [gguf.TokenType.NORMAL] * (self.n_vocab - 2)
        writer.add_tokenizer_model("llama")
        writer.add_token_list(tokens)
        writer.add_token_scores([0.0] * self.n_vocab)
        writer.add_token_types(tok_types)
        writer.add_bos_token_id(0)
        writer.add_eos_token_id(1)
        writer.add_add_bos_token(False)
        writer.add_add_eos_token(False)

        for name, tensor in self.weights.items():
            writer.add_tensor(name, tensor.numpy())

        writer.write_header_to_file()
        writer.write_kv_data_to_file()
        writer.write_tensors_to_file()
        writer.close()
        return path

    @torch.no_grad()
    def forward(
        self,
        token_ids: list[int],
        *,
        shared_basis: dict[str, tuple[torch.Tensor, torch.Tensor]] | None = None,
        shared_cores: dict[str, torch.Tensor] | None = None,
        pos_mem_reader: PositionReader | None = None,
        pos_mem_lookup=None,
        pos_mem_rich_lookup=None,
        kv_editor=None,
        control_projector=None,
        mtr: UncertaintyGatedMemoryTokenReader | None = None,
        mtr_state: MemoryReadSessionState | None = None,
        mtr_decode_indices: set[int] | None = None,
    ) -> torch.Tensor:
        """Exact FP32 forward pass returning logits [T, n_vocab]."""
        ids = torch.tensor(token_ids, dtype=torch.long)
        T = len(token_ids)
        positions = torch.arange(T, dtype=torch.long)

        def lin(x: torch.Tensor, name: str) -> torch.Tensor:
            y = F.linear(x, self.weights[name])
            if shared_basis is not None and shared_cores is not None and name in shared_basis and name in shared_cores:
                u, v = shared_basis[name]  # u: [out, r_l], v: [in, r_r]
                c = shared_cores[name]     # [r_l, r_r]
                h = x @ v                  # [T, r_r]
                z = h @ c.T                # [T, r_l]
                y = y + (z @ u.T)
            return y

        cur = self.weights["token_embd.weight"][ids].clone()  # [T, hidden_dim]
        pm_retrieved = None
        pm_ffn_z = None
        pm_kv_editor_out = None
        pm_control_deltas: dict[int, torch.Tensor] = {}

        for il, kind in enumerate(self.layer_types):
            if pos_mem_reader is not None and il == pos_mem_reader.query_layer:
                q_pm = pos_mem_reader.query(cur)
                if pos_mem_rich_lookup is not None:
                    pm_retrieved, rich_slots, rich_scores = pos_mem_rich_lookup(
                        q_pm, hidden=cur, reader=pos_mem_reader
                    )
                else:
                    pm_retrieved = pos_mem_lookup(q_pm, hidden=cur, reader=pos_mem_reader)
                    rich_slots = pm_retrieved.unsqueeze(-2)
                    rich_scores = (pm_retrieved.abs().amax(dim=-1, keepdim=True) > 0.0).float()
                if pos_mem_reader.has_ffn_hyperlora:
                    pm_ffn_z = pos_mem_reader.ffn_hyperlora.encode_context(pm_retrieved)
                if kv_editor is not None and rich_slots is not None:
                    pm_kv_editor_out = kv_editor(rich_slots, rich_scores, cur)
                if control_projector is not None and rich_slots is not None:
                    pm_control_deltas = control_projector(rich_slots, rich_scores, cur)

            # Exact 4-channel order matching shared_state.py & sglang:
            # 1) Control Vector FIRST
            if il in pm_control_deltas:
                cur = cur + pm_control_deltas[il]

            # 2) PositionReader residual / KV edits
            pm_kv_edit = None
            if pos_mem_reader is not None and pm_retrieved is not None:
                cur, pm_kv_edit = pos_mem_reader.apply_layer(il, cur, pm_retrieved)

            prev = cur
            p = f"blk.{il}"
            normed = _rms_norm(cur, self.weights[f"{p}.attn_norm.weight"], self.eps)

            if kind == "conv":
                bcx = lin(normed, f"{p}.shortconv.in_proj.weight")
                b, c, x = bcx.chunk(3, dim=-1)
                bx = (b * x).T  # [hidden_dim, T]
                bx_pad = F.pad(bx, (self.l_cache - 1, 0))  # [hidden_dim, T + l_cache - 1]
                k_conv = self.weights[f"{p}.shortconv.conv.weight"]  # [hidden_dim, l_cache]
                conv_out = torch.zeros_like(bx)
                for tap in range(self.l_cache):
                    conv_out = conv_out + k_conv[:, tap : tap + 1] * bx_pad[:, tap : tap + T]
                y = c * conv_out.T
                op_out = lin(y, f"{p}.shortconv.out_proj.weight")
            else:
                q = lin(normed, f"{p}.attn_q.weight").view(T, self.n_head, self.head_dim)
                k = lin(normed, f"{p}.attn_k.weight").view(T, self.n_head_kv, self.head_dim)
                v = lin(normed, f"{p}.attn_v.weight").view(T, self.n_head_kv, self.head_dim)
                q = _rms_norm(q, self.weights[f"{p}.attn_q_norm.weight"], self.eps)
                k = _rms_norm(k, self.weights[f"{p}.attn_k_norm.weight"], self.eps)
                if pm_kv_edit is not None:
                    dk, dv = pm_kv_edit.unbind(1)  # [T, kv_heads, head_dim]
                    k = k + dk
                    v = v + dv
                if pm_kv_editor_out is not None and il in pm_kv_editor_out.delta_k:
                    k = k + pm_kv_editor_out.delta_k[il]
                    v = v + pm_kv_editor_out.delta_v[il]
                fbase = self.rope_base_swa if kind == "sliding_attention" else self.rope_base_full
                rfac = None if kind == "sliding_attention" else self.weights["rope_freqs.weight"]
                q = _apply_neox_rope(q, positions, fbase, rfac)
                k = _apply_neox_rope(k, positions, fbase, rfac)

                # GQA repeat KV
                rep = self.n_head // self.n_head_kv
                k_rep = k.repeat_interleave(rep, dim=1)  # [T, n_head, head_dim]
                v_rep = v.repeat_interleave(rep, dim=1)
                scores = torch.einsum("qhd,khd->hqk", q, k_rep) / math.sqrt(self.head_dim)
                mask = torch.triu(torch.full((T, T), float("-inf")), diagonal=1)
                if kind == "sliding_attention":
                    too_old = (positions[:, None] - positions[None, :]) >= self.n_swa
                    mask = mask.masked_fill(too_old, float("-inf"))
                attn_w = torch.softmax(scores + mask.unsqueeze(0), dim=-1)
                attn_out = torch.einsum("hqk,khd->qhd", attn_w, v_rep)
                # Direct GQA KB KV prefix attention (Channel 2b): post-RoPE, pre-gate & o_proj!
                if pm_kv_editor_out is not None and il in pm_kv_editor_out.prefix_k:
                    pk = pm_kv_editor_out.prefix_k[il].unsqueeze(0)  # [1, T, M, Hkv, hd]
                    pv = pm_kv_editor_out.prefix_v[il].unsqueeze(0)
                    q_bhtd = q.transpose(0, 1).unsqueeze(0)          # [1, Hq, T, hd]
                    prefix_out = kv_editor.attend_prefix(q_bhtd, pk, pv, 1.0 / math.sqrt(self.head_dim))
                    if prefix_out is not None:
                        attn_out = attn_out + prefix_out.squeeze(0).transpose(0, 1)
                gate = torch.sigmoid(lin(normed, f"{p}.attn_gate.weight")).unsqueeze(-1)  # [T, n_head, 1]
                attn_out = (attn_out * gate).reshape(T, self.n_head * self.head_dim)
                op_out = lin(attn_out, f"{p}.attn_output.weight")

            cur = prev + op_out
            ffn_in = _rms_norm(cur, self.weights[f"{p}.ffn_norm.weight"], self.eps)
            up = lin(ffn_in, f"{p}.ffn_up.weight")
            gate_f = lin(ffn_in, f"{p}.ffn_gate.weight")
            if pos_mem_reader is not None and pm_retrieved is not None and pos_mem_reader.has_ffn_layer(il):
                up = up + pos_mem_reader.apply_ffn_up(il, ffn_in, pm_retrieved, z=pm_ffn_z)
            hid = F.silu(gate_f) * up
            ffn_out = lin(hid, f"{p}.ffn_down.weight")
            if pos_mem_reader is not None and pm_retrieved is not None and pos_mem_reader.has_ffn_layer(il):
                ffn_out = ffn_out + pos_mem_reader.apply_ffn_down(il, hid, pm_retrieved, z=pm_ffn_z)
            cur = cur + ffn_out

        cur = _rms_norm(cur, self.weights["output_norm.weight"], self.eps)
        if mtr is not None and mtr_decode_indices:
            embed_rms = compute_embedding_rms_norm(self.weights["token_embd.weight"])
            for idx in sorted(mtr_decode_indices):
                if 0 <= idx < T:
                    out = mtr(
                        cur[idx : idx + 1],
                        # Never feed post-final_norm layer-N hidden states into query-layer MatchVerifier.
                        lambda q, hidden=None: pos_mem_lookup(q, hidden=None, reader=pos_mem_reader),
                        state=mtr_state,
                        token_id=token_ids[idx],
                        target_rms=embed_rms,
                    )
                    if bool(out["triggered"].any().item()):
                        cur[idx] = cur[idx] + out["memory_token"].reshape(-1)
        return lin(cur, "output.weight")


def _extract_next_token_logprobs(resp: dict, n_vocab: int) -> np.ndarray:
    """Extract dense [n_vocab] log-probability vector for the first predicted token from `/completion`."""
    probs_list = resp["completion_probabilities"]
    assert len(probs_list) >= 1
    top = probs_list[0]["top_logprobs"]
    vec = np.full(n_vocab, -1e9, dtype=np.float32)
    for item in top:
        vec[int(item["id"])] = float(item["logprob"])
    return vec


@pytest.mark.skipif(not LLAMA_SERVER_BIN.is_file(), reason="llama-server CPU binary not built")
def test_shared_basis_lora_cpu_parity(tmp_path: Path) -> None:
    fixture = TinyLfm3Fixture(seed=2026)
    model_path = fixture.write_gguf(tmp_path / "tiny_lfm3.gguf")

    # Build a shared basis spanning attention (q,k,v,out,gate), conv (in_proj, out_proj), and FFN (w1, w3, w2),
    # mixing rectangular (r_l=6, r_r=4) and square (r_l=4, r_r=4) ranks.
    g = torch.Generator().manual_seed(777)
    target_specs = [
        ("blk.0.shortconv.in_proj.weight",  "layers.0.conv.in_proj",      6, 4),
        ("blk.0.shortconv.out_proj.weight", "layers.0.conv.out_proj",     4, 4),
        ("blk.1.attn_q.weight",             "layers.1.self_attn.q_proj",  4, 4),
        ("blk.1.attn_k.weight",             "layers.1.self_attn.k_proj",  4, 4),
        ("blk.1.attn_v.weight",             "layers.1.self_attn.v_proj",  4, 4),
        ("blk.1.attn_output.weight",        "layers.1.self_attn.out_proj", 6, 4),
        ("blk.1.attn_gate.weight",          "layers.1.self_attn.gate",    3, 4),
        ("blk.3.ffn_gate.weight",           "layers.3.feed_forward.w1",   4, 4),
        ("blk.3.ffn_up.weight",             "layers.3.feed_forward.w3",   4, 4),
        ("blk.3.ffn_down.weight",           "layers.3.feed_forward.w2",   6, 4),
    ]

    sb_ref: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}
    basis_st: dict[str, torch.Tensor] = {}
    core_a_ref: dict[str, torch.Tensor] = {}
    core_b_ref: dict[str, torch.Tensor] = {}
    core_a_st: dict[str, torch.Tensor] = {}
    core_b_st: dict[str, torch.Tensor] = {}

    for gname, hfname, r_l, r_r in target_specs:
        out_dim, in_dim = fixture.weights[gname].shape
        u = torch.randn((out_dim, r_l), generator=g, dtype=torch.float32) * 0.25
        v = torch.randn((in_dim, r_r), generator=g, dtype=torch.float32) * 0.25
        ca = torch.randn((r_l, r_r), generator=g, dtype=torch.float32) * 0.6
        cb = torch.randn((r_l, r_r), generator=g, dtype=torch.float32) * 0.6
        sb_ref[gname] = (u, v)
        basis_st[f"{hfname}.U"] = u
        basis_st[f"{hfname}.V"] = v
        core_a_ref[gname] = ca
        core_b_ref[gname] = cb
        core_b_st[f"{hfname}.C"] = cb

    # Test SGLang fused core packing (qkv_proj.C + gate_up_proj.C) directly in core_a.safetensors!
    qkv_c = torch.zeros((12, 12), dtype=torch.float32)
    qkv_c[0:4, 0:4] = core_a_ref["blk.1.attn_q.weight"]
    qkv_c[4:8, 4:8] = core_a_ref["blk.1.attn_k.weight"]
    qkv_c[8:12, 8:12] = core_a_ref["blk.1.attn_v.weight"]
    core_a_st["layers.1.self_attn.qkv_proj.C"] = qkv_c

    gu_c = torch.zeros((8, 8), dtype=torch.float32)
    gu_c[0:4, 0:4] = core_a_ref["blk.3.ffn_gate.weight"]
    gu_c[4:8, 4:8] = core_a_ref["blk.3.ffn_up.weight"]
    core_a_st["layers.3.feed_forward.gate_up_proj.C"] = gu_c

    for gname, hfname, _, _ in target_specs:
        if hfname not in (
            "layers.1.self_attn.q_proj",
            "layers.1.self_attn.k_proj",
            "layers.1.self_attn.v_proj",
            "layers.3.feed_forward.w1",
            "layers.3.feed_forward.w3",
        ):
            core_a_st[f"{hfname}.C"] = core_a_ref[gname]

    basis_sha = "a" * 64
    basis_st_path = tmp_path / "basis.safetensors"
    core_a_path = tmp_path / "core_a.safetensors"
    core_b_st_path = tmp_path / "core_b.safetensors"
    bad_core_st_path = tmp_path / "bad_core.safetensors"
    save_file(basis_st, str(basis_st_path), metadata={"format": "pt", "basis_content_sha256": basis_sha})
    save_file(core_a_st, str(core_a_path), metadata={"format": "pt", "basis_content_sha256": basis_sha})
    save_file(core_b_st, str(core_b_st_path), metadata={"format": "pt", "basis_content_sha256": basis_sha})
    save_file(core_b_st, str(bad_core_st_path), metadata={"format": "pt", "basis_content_sha256": "b" * 64})

    basis_gguf = convert_shared_basis(basis_st_path, tmp_path / "shared_basis.gguf", arch="lfm3", alpha=0.0)
    core_b_gguf = convert_shared_basis_cores(core_b_st_path, tmp_path / "core_b.gguf", arch="lfm3")
    bad_core_gguf = convert_shared_basis_cores(bad_core_st_path, tmp_path / "bad_core.gguf", arch="lfm3")

    prompt_ids = [2, 5, 11, 19, 27]
    lp_base_ref = F.log_softmax(fixture.forward(prompt_ids)[-1], dim=-1).numpy()
    lp_a_ref = F.log_softmax(
        fixture.forward(prompt_ids, shared_basis=sb_ref, shared_cores=core_a_ref)[-1], dim=-1
    ).numpy()
    lp_b_ref = F.log_softmax(
        fixture.forward(
            prompt_ids,
            shared_basis=sb_ref,
            shared_cores={k: v * 0.7 for k, v in core_b_ref.items()},
        )[-1],
        dim=-1,
    ).numpy()
    lp_mix_ref = F.log_softmax(
        fixture.forward(
            prompt_ids,
            shared_basis=sb_ref,
            shared_cores={k: 0.6 * core_a_ref[k] + 0.4 * core_b_ref[k] for k in core_a_ref},
        )[-1],
        dim=-1,
    ).numpy()
    # Confirm adapters genuinely move logits substantially
    assert float(np.max(np.abs(lp_a_ref - lp_base_ref))) > 0.05
    assert float(np.max(np.abs(lp_b_ref - lp_base_ref))) > 0.05

    port = _free_port()
    with _LlamaServerProcess(
        ["--model", str(model_path), "--shared-basis", str(basis_gguf), "--parallel", "4"],
        port=port,
    ) as srv:
        # 1. Verify /v1/neuralese/info advertises native.shared_basis_lora
        st, info = _http_json(f"{srv.base_url}/v1/neuralese/info")
        assert st == 200
        assert info["native"]["shared_basis_lora"] is True
        assert "native.shared_basis_lora" in info["capabilities"]

        def run_req(extra: dict) -> np.ndarray:
            status, body = _http_json(
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 1,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    **extra,
                },
            )
            assert status == 200, f"Unexpected HTTP {status}: {body}"
            return _extract_next_token_logprobs(body, fixture.n_vocab)

        # 2. Base parity
        lp_base = run_req({})
        assert float(np.max(np.abs(lp_base - lp_base_ref))) < 1e-3

        # 3. Direct safetensors core (with fused qkv_proj.C + gate_up_proj.C!) via x_natlang_adapters
        lp_a = run_req({"x_natlang_adapters": [{"id": "site_a", "shared_basis_cores": str(core_a_path), "scale": 1.0}]})
        assert float(np.max(np.abs(lp_a - lp_a_ref))) < 1e-3

        # 4. GGUF core via lora[].shared_basis_cores with scale 0.7
        lp_b = run_req({"lora": [{"id": 0, "scale": 0.7, "shared_basis_cores": str(core_b_gguf)}]})
        assert float(np.max(np.abs(lp_b - lp_b_ref))) < 1e-3

        # 5. Linear stack of two cores (0.6 * core_a + 0.4 * core_b)
        lp_mix = run_req({
            "x_natlang_adapters": [
                {"id": "site_a", "shared_basis_cores": str(core_a_path), "scale": 0.6},
                {"id": "site_b", "shared_basis_cores": str(core_b_gguf), "scale": 0.4},
            ]
        })
        assert float(np.max(np.abs(lp_mix - lp_mix_ref))) < 1e-3

        # 5b. Fail-closed basis_content_sha256 verification rejects mismatched .safetensors AND .gguf cores!
        st_bad_st, _ = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 1,
                "x_natlang_adapters": [{"id": "bad_st", "shared_basis_cores": str(bad_core_st_path), "scale": 1.0}],
            },
        )
        assert st_bad_st == 400
        st_bad_gguf, _ = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 1,
                "x_natlang_adapters": [{"id": "bad_gguf", "shared_basis_cores": str(bad_core_gguf), "scale": 1.0}],
            },
        )
        assert st_bad_gguf == 400

        # 6. Concurrent heterogeneous batch (base + core_a + core_b + mix simultaneously)
        specs = [
            ({}, lp_base_ref),
            ({"x_natlang_adapters": [{"id": "a", "shared_basis_cores": str(core_a_path), "scale": 1.0}]}, lp_a_ref),
            ({"lora": [{"id": 0, "scale": 0.7, "shared_basis_cores": str(core_b_gguf)}]}, lp_b_ref),
            ({
                "x_natlang_adapters": [
                    {"id": "a", "shared_basis_cores": str(core_a_path), "scale": 0.6},
                    {"id": "b", "shared_basis_cores": str(core_b_gguf), "scale": 0.4},
                ]
            }, lp_mix_ref),
        ]
        with ThreadPoolExecutor(max_workers=4) as pool:
            futs = [pool.submit(run_req, req) for req, _ in specs]
            for fut, (_, ref) in zip(futs, specs):
                got = fut.result()
                assert float(np.max(np.abs(got - ref))) < 1e-3


@pytest.mark.skipif(not LLAMA_SERVER_BIN.is_file(), reason="llama-server CPU binary not built")
@pytest.mark.parametrize("separate_kb_bin", [False, True])
def test_position_memory_and_fwem_cpu_parity(tmp_path: Path, separate_kb_bin: bool) -> None:
    fixture = TinyLfm3Fixture(seed=4242)
    model_path = fixture.write_gguf(tmp_path / "tiny_lfm3.gguf")

    key_dim = 16
    value_dim = 24
    embed_rms = compute_embedding_rms_norm(fixture.weights["token_embd.weight"])

    geom = types.SimpleNamespace(
        hidden_dim=fixture.hidden_dim,
        ff_dim=fixture.ff_dim,
        kv_heads=fixture.n_head_kv,
        head_dim=fixture.head_dim,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    reader = PositionReader(
        geom,
        fixture.layer_types,
        query_layer=1,
        sliding=True,
        pre_address_norm=True,
        use_match_verifier=True,
        verifier_coarse_threshold=0.1,
        verifier_proj_dim=8,
        verifier_dropout=0.0,
        verifier_mode="hybrid",
        ffn_lora_rank=4,
        ffn_lora_upper_layers=2,
        ffn_lora_context_dim=12,
        embed_rms_target=embed_rms,
    ).eval()

    # Populate deterministic non-zero weights (including gates, verifier, and FFN-HyperLoRA gates!)
    g = torch.Generator().manual_seed(9001)
    with torch.no_grad():
        reader.query_hidden_mean.copy_(torch.randn(fixture.hidden_dim, generator=g) * 0.05)
        for name, p in reader.named_parameters():
            if "ffn_gate" in name:
                p.fill_(0.8)
            elif "gates." in name:
                p.copy_(torch.randn(p.shape, generator=g) * 0.5)
            elif "match_verifier.head.3.bias" in name:
                p.fill_(1.5)  # push verifier prob clearly above threshold on matching keys
            else:
                p.copy_(torch.randn(p.shape, generator=g) * 0.25)
        reader.verifier_trained.fill_(True)

    # Create a real SQLiteKB populated with keys aligned to our prompt's layer-1 hidden states so we get guaranteed hits!
    prompt_ids = [3, 7, 15, 22, 31]
    with torch.no_grad():
        # Capture layer-1 input hidden states from base forward to plant exact matching KB keys
        h0 = fixture.weights["token_embd.weight"][torch.tensor(prompt_ids, dtype=torch.long)]
        # Layer 0 is conv
        normed = _rms_norm(h0, fixture.weights["blk.0.attn_norm.weight"], fixture.eps)
        bcx = F.linear(normed, fixture.weights["blk.0.shortconv.in_proj.weight"])
        b, c, x = bcx.chunk(3, dim=-1)
        bx = (b * x).T
        bx_pad = F.pad(bx, (fixture.l_cache - 1, 0))
        k_conv = fixture.weights["blk.0.shortconv.conv.weight"]
        conv_out = sum(k_conv[:, tap : tap + 1] * bx_pad[:, tap : tap + len(prompt_ids)] for tap in range(fixture.l_cache))
        h1_pre = h0 + F.linear(c * conv_out.T, fixture.weights["blk.0.shortconv.out_proj.weight"])
        ffn_in0 = _rms_norm(h1_pre, fixture.weights["blk.0.ffn_norm.weight"], fixture.eps)
        h1 = h1_pre + F.linear(
            F.silu(F.linear(ffn_in0, fixture.weights["blk.0.ffn_gate.weight"]))
            * F.linear(ffn_in0, fixture.weights["blk.0.ffn_up.weight"]),
            fixture.weights["blk.0.ffn_down.weight"],
        )
        planted_queries = reader.query(h1)  # [T, key_dim]

    pm_dir = tmp_path / ("pm_sep" if separate_kb_bin else "pm_embedded")
    pm_dir.mkdir(parents=True, exist_ok=True)
    kb_path = pm_dir / "kb.sqlite"
    kb = SQLiteKB(kb_path, key_dim, value_dim, index="exact")
    try:
        records: list[Record] = []
        rec_id = 0
        for i in range(len(prompt_ids)):
            records.append(
                Record(
                    id=rec_id,
                    key=planted_queries[i],
                    value=torch.randn(value_dim, generator=g) * 0.8,
                    scope="default",
                    metadata={"slot_usefulness": 0.9 if i % 2 == 0 else 0.7},
                )
            )
            rec_id += 1
        # Add distractor records
        for _ in range(8):
            records.append(
                Record(
                    id=rec_id,
                    key=F.normalize(torch.randn(key_dim, generator=g), dim=-1),
                    value=torch.randn(value_dim, generator=g) * 0.5,
                    scope="default",
                    metadata={"slot_usefulness": 0.5},
                )
            )
            rec_id += 1
        kb.upsert(records)
        db_id, db_gen = kb.database_id, kb.generation
    finally:
        kb.close()

    # Build & save FWEM UncertaintyGatedMemoryTokenReader (tau=-5.0 so it reliably fires on decode!)
    mtr = UncertaintyGatedMemoryTokenReader(
        hidden_dim=fixture.hidden_dim,
        key_dim=key_dim,
        value_dim=value_dim,
        memory_mlp_dim=32,
        tau=-5.0,
        max_consecutive_reads=4,
        max_total_reads=8,
        target_embed_rms=embed_rms,
    ).eval()
    with torch.no_grad():
        for name, p in mtr.named_parameters():
            if "uncertainty_gate.bias" in name:
                p.fill_(1.0)
            else:
                p.copy_(torch.randn(p.shape, generator=g) * 0.2)
    save_memory_token_reader(mtr, pm_dir)

    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm3-parity-sha",
        top_k=3,
        threshold=0.2,
        database_id=db_id,
        generation=db_gen,
    )

    # Export to native GGUF (+ optional separate kb.bin)
    export_position_memory_to_gguf(
        pm_dir,
        separate_kb_bin=separate_kb_bin,
        num_decoder_layers=fixture.n_layer,
        arch="lfm3",
    )
    assert (pm_dir / "position-memory.gguf").is_file()
    if separate_kb_bin:
        assert (pm_dir / "kb.bin").is_file()

    # Compute exact PyTorch reference logprobs for:
    #   (a) Position-Memory disabled (base model)
    #   (b) Position-Memory enabled on prefill (next token 1) AND decode (next token 2 with FWEM MTR)
    from hindsight_kb.models.position_reader import resident_lookup

    kb_ro = SQLiteKB(kb_path, key_dim, value_dim, index="exact", readonly=True)
    try:
        lookup_fn = resident_lookup(
            kb_ro, scope="default", top_k=3, threshold=0.2, device="cpu", max_bytes=16 * 1024 * 1024
        )
    finally:
        kb_ro.close()

    lp_base_ref = F.log_softmax(fixture.forward(prompt_ids)[-1], dim=-1).numpy()
    logits_pm_step0 = fixture.forward(
        prompt_ids,
        pos_mem_reader=reader,
        pos_mem_lookup=lookup_fn,
    )[-1]
    lp_pm_step0_ref = F.log_softmax(logits_pm_step0, dim=-1).numpy()
    # Since the server request passes ignore_eos=True, greedy sampling skips EOS (id=1).
    logits_no_eos = logits_pm_step0.clone()
    logits_no_eos[1] = float("-inf")
    tok0_ref = int(torch.argmax(logits_no_eos).item())

    # Second predicted token (decode step: position = len(prompt_ids), FWEM MTR triggers on this decode row!)
    mtr_state = MemoryReadSessionState()
    logits_pm_step1 = fixture.forward(
        prompt_ids + [tok0_ref],
        pos_mem_reader=reader,
        pos_mem_lookup=lookup_fn,
        mtr=mtr,
        mtr_state=mtr_state,
        mtr_decode_indices={len(prompt_ids)},
    )[-1]
    lp_pm_step1_ref = F.log_softmax(logits_pm_step1, dim=-1).numpy()

    # Confirm Position-Memory & FWEM genuinely alter the distribution
    assert float(np.max(np.abs(lp_pm_step0_ref - lp_base_ref))) > 0.02

    port = _free_port()
    with _LlamaServerProcess(
        ["--model", str(model_path), "--position-memory-dir", str(pm_dir), "--parallel", "2"],
        port=port,
    ) as srv:
        # 1. Verify /v1/neuralese/info and /health
        st, info = _http_json(f"{srv.base_url}/v1/neuralese/info")
        assert st == 200
        assert info["native"]["shared_basis_lora"] is True
        assert "native.position-memory" in info["capabilities"]
        assert "native.position-memory.ffn-hyperlora" in info["capabilities"]
        assert "native.position-memory.memory-token-reader" in info["capabilities"]
        pm_info = info["position_memory"]
        assert pm_info["position_memory_active"] is True
        assert pm_info["ffn_lora_active"] is True
        assert pm_info["ffn_lora_rank"] == 4
        assert pm_info["memory_token_reader_active"] is True
        assert pm_info["kb_records"] == len(prompt_ids) + 8
        assert pm_info["query_layer"] == 1
        assert pm_info["top_k"] == 3
        assert abs(pm_info["threshold"] - 0.2) < 1e-5

        hst, hbody = _http_json(f"{srv.base_url}/health")
        assert hst == 200
        assert hbody["position_memory_active"] is True
        assert "position_memory" in hbody

        # 2. Strict boolean validation on x_natlang_position_memory
        bad_st, _ = _http_json(
            f"{srv.base_url}/completion",
            {"prompt": prompt_ids, "n_predict": 1, "x_natlang_position_memory": "yes"},
        )
        assert bad_st == 400

        # 3. x_natlang_position_memory=False -> exact base model parity, zero hits/reads
        st_off, body_off = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 1,
                "temperature": 0.0,
                "n_probs": fixture.n_vocab,
                "cache_prompt": False,
                "x_natlang_position_memory": False,
            },
        )
        assert st_off == 200, body_off
        lp_off = _extract_next_token_logprobs(body_off, fixture.n_vocab)
        assert float(np.max(np.abs(lp_off - lp_base_ref))) < 1e-3
        pm_tel_off = body_off["x_natlang_position_memory"]
        assert pm_tel_off["position_memory_active"] is False
        assert pm_tel_off["position_memory_hits"] == 0
        assert pm_tel_off["position_memory_tokens"] == 0
        assert pm_tel_off["memory_token_reads"] == 0

        # 4. x_natlang_position_memory=True (2 predicted tokens: step 0 prefill + step 1 decode with FWEM MTR!)
        st_on, body_on = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 2,
                "ignore_eos": True,
                "temperature": 0.0,
                "n_probs": fixture.n_vocab,
                "cache_prompt": False,
                "x_natlang_position_memory": True,
            },
        )
        assert st_on == 200, body_on
        probs_all = body_on["completion_probabilities"]
        assert len(probs_all) == 2

        lp_step0 = np.full(fixture.n_vocab, -1e9, dtype=np.float32)
        for item in probs_all[0]["top_logprobs"]:
            lp_step0[int(item["id"])] = float(item["logprob"])
        lp_step1 = np.full(fixture.n_vocab, -1e9, dtype=np.float32)
        for item in probs_all[1]["top_logprobs"]:
            lp_step1[int(item["id"])] = float(item["logprob"])

        assert float(np.max(np.abs(lp_step0 - lp_pm_step0_ref))) < 2e-3
        assert int(probs_all[0]["id"]) == tok0_ref
        assert float(np.max(np.abs(lp_step1 - lp_pm_step1_ref))) < 2e-3

        pm_tel_on = body_on["x_natlang_position_memory"]
        assert pm_tel_on["position_memory_active"] is True
        assert pm_tel_on["position_memory_hits"] >= len(prompt_ids)
        assert pm_tel_on["position_memory_tokens"] == len(prompt_ids) + 1
        assert pm_tel_on["memory_token_reads"] >= 1
        assert pm_tel_on["ffn_lora_active"] is True
        assert pm_tel_on["ffn_lora_rank"] == 4

        # 5. Concurrent heterogeneous batch (x_natlang_position_memory=False vs True simultaneously)
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_off = pool.submit(
                _http_json,
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 1,
                    "ignore_eos": True,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    "x_natlang_position_memory": False,
                },
            )
            f_on = pool.submit(
                _http_json,
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 2,
                    "ignore_eos": True,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    "x_natlang_position_memory": True,
                },
            )
            st_c_off, b_c_off = f_off.result()
            st_c_on, b_c_on = f_on.result()
        assert st_c_off == 200 and st_c_on == 200
        assert float(np.max(np.abs(_extract_next_token_logprobs(b_c_off, fixture.n_vocab) - lp_base_ref))) < 1e-3
        lp_c_step0 = np.full(fixture.n_vocab, -1e9, dtype=np.float32)
        for item in b_c_on["completion_probabilities"][0]["top_logprobs"]:
            lp_c_step0[int(item["id"])] = float(item["logprob"])
        lp_c_step1 = np.full(fixture.n_vocab, -1e9, dtype=np.float32)
        for item in b_c_on["completion_probabilities"][1]["top_logprobs"]:
            lp_c_step1[int(item["id"])] = float(item["logprob"])
        assert float(np.max(np.abs(lp_c_step0 - lp_pm_step0_ref))) < 2e-3
        assert float(np.max(np.abs(lp_c_step1 - lp_pm_step1_ref))) < 2e-3

        # 6. Global telemetry in /v1/neuralese/info reflects live hits & memory token reads
        _, info_after = _http_json(f"{srv.base_url}/v1/neuralese/info")
        assert info_after["position_memory"]["position_memory_hits"] >= len(prompt_ids)
        assert info_after["position_memory"]["memory_token_reads"] >= 1


@pytest.mark.skipif(not LLAMA_SERVER_BIN.is_file(), reason="llama-server CPU binary not built")
def test_position_memory_lattice_v46_and_four_channel_live_llama_server_parity(tmp_path: Path) -> None:
    """End-to-end live llama-server HTTP numerical parity for Shared Graded Lattice Memory v4.6
    (Q=4 multi-query, variable per-tier widths, INT4 storage, closed-loop neural walker with
    nav_to_step / FiLM / 4-facet micro-experts / ACT early exit, multi-scope banks) +
    PositionMemoryKVEditor (additive KV edits + direct GQA KV prefix) +
    PositionMemoryControlProjector (full-lattice steering vectors) +
    PositionMemoryFFNHyperLoRA + FWEM UncertaintyGatedMemoryTokenReader."""
    from natlang_neuralese.serve.lattice_memory import LatticeKBConfig, LatticePositionKB
    from natlang_neuralese.serve.position_memory import (
        PositionMemoryControlProjector,
        PositionMemoryKVEditor,
    )

    fixture = TinyLfm3Fixture(seed=7331)
    model_path = fixture.write_gguf(tmp_path / "tiny_lfm3_v46.gguf")

    key_dim = 32
    value_dim = 24
    embed_rms = compute_embedding_rms_norm(fixture.weights["token_embd.weight"])

    geom = types.SimpleNamespace(
        hidden_dim=fixture.hidden_dim,
        ff_dim=fixture.ff_dim,
        kv_heads=fixture.n_head_kv,
        head_dim=fixture.head_dim,
        key_dim=key_dim,
        value_dim=value_dim,
    )
    reader = PositionReader(
        geom,
        fixture.layer_types,
        query_layer=1,
        sliding=True,
        pre_address_norm=True,
        ffn_lora_rank=6,
        ffn_lora_upper_layers=2,
        ffn_lora_context_dim=16,
        embed_rms_target=embed_rms,
    ).eval()

    g = torch.Generator().manual_seed(9404)
    with torch.no_grad():
        reader.query_hidden_mean.copy_(torch.randn(fixture.hidden_dim, generator=g) * 0.05)
        for name, p in reader.named_parameters():
            if "ffn_gate" in name:
                p.fill_(0.8)
            elif "gates." in name:
                p.copy_(torch.randn(p.shape, generator=g) * 0.5)
            else:
                p.copy_(torch.randn(p.shape, generator=g) * 0.25)

    # Build v4.6 LatticePositionKB with Q=4 multi-query, variable per-tier widths, INT4 storage,
    # non-zero closed-loop walker weights, and two distinct scope banks ("alpha" & "beta").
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
        seed=88,
    )
    lkb = LatticePositionKB(lcfg, scopes=("alpha", "beta")).eval()
    with torch.no_grad():
        assert lkb.bank.router.nav_to_step is not None
        lkb.bank.router.nav_to_step.weight.copy_(torch.randn(lkb.bank.router.nav_to_step.weight.shape, generator=g) * 0.25)
        lkb.bank.walker.t_down.weight.copy_(torch.randn(lkb.bank.walker.t_down.weight.shape, generator=g) * 0.2)
        lkb.bank.walker.film_proj.weight.copy_(torch.randn(lkb.bank.walker.film_proj.weight.shape, generator=g) * 0.2)
        assert lkb.bank.walker.facet_up is not None
        lkb.bank.walker.facet_up.weight.copy_(torch.randn(lkb.bank.walker.facet_up.weight.shape, generator=g) * 0.2)
        lkb.bank.walker.erase_proj.weight.copy_(torch.randn(lkb.bank.walker.erase_proj.weight.shape, generator=g) * 0.2)
        lkb.bank.walker.halt_proj.weight.copy_(torch.randn(lkb.bank.walker.halt_proj.weight.shape, generator=g) * 0.2)

    # Plant distinct facts into "alpha" and "beta" aligned with prompt layer-1 queries!
    prompt_ids = [4, 9, 17, 25, 33]
    with torch.no_grad():
        h0 = fixture.weights["token_embd.weight"][torch.tensor(prompt_ids, dtype=torch.long)]
        normed = _rms_norm(h0, fixture.weights["blk.0.attn_norm.weight"], fixture.eps)
        bcx = F.linear(normed, fixture.weights["blk.0.shortconv.in_proj.weight"])
        b, c, x = bcx.chunk(3, dim=-1)
        bx = (b * x).T
        bx_pad = F.pad(bx, (fixture.l_cache - 1, 0))
        k_conv = fixture.weights["blk.0.shortconv.conv.weight"]
        conv_out = sum(k_conv[:, tap : tap + 1] * bx_pad[:, tap : tap + len(prompt_ids)] for tap in range(fixture.l_cache))
        h1_pre = h0 + F.linear(c * conv_out.T, fixture.weights["blk.0.shortconv.out_proj.weight"])
        ffn_in0 = _rms_norm(h1_pre, fixture.weights["blk.0.ffn_norm.weight"], fixture.eps)
        h1 = h1_pre + F.linear(
            F.silu(F.linear(ffn_in0, fixture.weights["blk.0.ffn_gate.weight"]))
            * F.linear(ffn_in0, fixture.weights["blk.0.ffn_up.weight"]),
            fixture.weights["blk.0.ffn_down.weight"],
        )
        planted_q = reader.query(h1)  # [T, key_dim]

    lkb.append_kv(planted_q, torch.randn((len(prompt_ids), value_dim), generator=g) * 0.9, scopes="alpha")
    lkb.append_kv(planted_q, torch.randn((len(prompt_ids), value_dim), generator=g) * 0.9, scopes="beta")

    # Channel 2 (KV Editor: additive delta_k/v + M=4 direct GQA KB KV prefix)
    kv_ed = PositionMemoryKVEditor(
        hidden_dim=fixture.hidden_dim,
        value_dim=value_dim,
        num_kv_heads=fixture.n_head_kv,
        head_dim=fixture.head_dim,
        target_layers=(1, 3),
        num_kv_prefix_tokens=4,
        context_dim=32,
    ).eval()
    # Channel 4 (Control Vector Projector: full-lattice steering across layers 1, 2, 3)
    ctrl_proj = PositionMemoryControlProjector(
        hidden_dim=fixture.hidden_dim,
        value_dim=value_dim,
        target_layers=(1, 2, 3),
        context_dim=32,
    ).eval()
    with torch.no_grad():
        for p in kv_ed.parameters():
            p.copy_(torch.randn(p.shape, generator=g) * 0.2)
        kv_ed.kv_gate_k.fill_(0.85)
        kv_ed.kv_gate_v.fill_(0.75)
        assert kv_ed.prefix_gate_k is not None and kv_ed.prefix_gate_v is not None
        kv_ed.prefix_gate_k.fill_(0.65)
        kv_ed.prefix_gate_v.fill_(0.90)
        for p in ctrl_proj.parameters():
            p.copy_(torch.randn(p.shape, generator=g) * 0.2)
        ctrl_proj.control_gates.fill_(0.80)

    # FWEM UncertaintyGatedMemoryTokenReader (tau=-5.0 -> guaranteed trigger on decode)
    mtr = UncertaintyGatedMemoryTokenReader(
        hidden_dim=fixture.hidden_dim,
        key_dim=key_dim,
        value_dim=value_dim,
        memory_mlp_dim=32,
        tau=-5.0,
        max_consecutive_reads=4,
        max_total_reads=8,
        target_embed_rms=embed_rms,
    ).eval()
    with torch.no_grad():
        for name, p in mtr.named_parameters():
            if "uncertainty_gate.bias" in name:
                p.fill_(1.0)
            else:
                p.copy_(torch.randn(p.shape, generator=g) * 0.2)

    # Save full v4.6 bundle & export to GGUF
    pm_dir = tmp_path / "pm_lattice_v46"
    pm_dir.mkdir(parents=True, exist_ok=True)
    reader.save(
        pm_dir / "position-memory.pt",
        decoder_identity="tiny-lfm3-v46-sha",
        top_k=4,
        threshold=0.0,
    )
    lkb.save(pm_dir / "lattice_kb.pt")
    # Reload the exact saved artifact (matching what Python native, SGLang, and GGUF export consume!)
    lkb = LatticePositionKB.load(pm_dir / "lattice_kb.pt", device="cpu").eval()
    kv_ed.save(pm_dir / "kv_editor.pt")
    ctrl_proj.save(pm_dir / "control_projector.pt")
    save_memory_token_reader(mtr, pm_dir)

    export_position_memory_to_gguf(
        pm_dir,
        num_decoder_layers=fixture.n_layer,
        arch="lfm3",
    )
    assert (pm_dir / "position-memory.gguf").is_file()

    def make_rich_lookup(scope: str):
        def _rich(q, hidden=None, reader=None):
            out = lkb.read_multi_query(q, scope=scope, record_telemetry=False)
            slots, scores = out.rich_slots()
            return out.values, slots, scores

        return _rich

    def make_mtr_lookup(scope: str):
        def _plain(q, hidden=None, reader=None):
            return lkb.read_multi_query(q, scope=scope, record_telemetry=False).values

        return _plain

    lp_base_ref = F.log_softmax(fixture.forward(prompt_ids)[-1], dim=-1).numpy()

    def compute_scope_refs(scope: str):
        rich_fn = make_rich_lookup(scope)
        plain_fn = make_mtr_lookup(scope)
        logits0 = fixture.forward(
            prompt_ids,
            pos_mem_reader=reader,
            pos_mem_rich_lookup=rich_fn,
            kv_editor=kv_ed,
            control_projector=ctrl_proj,
        )[-1]
        lp0 = F.log_softmax(logits0, dim=-1).numpy()
        logits_no_eos = logits0.clone()
        logits_no_eos[1] = float("-inf")
        tok0 = int(torch.argmax(logits_no_eos).item())

        mtr_state = MemoryReadSessionState()
        logits1 = fixture.forward(
            prompt_ids + [tok0],
            pos_mem_reader=reader,
            pos_mem_lookup=plain_fn,
            pos_mem_rich_lookup=rich_fn,
            kv_editor=kv_ed,
            control_projector=ctrl_proj,
            mtr=mtr,
            mtr_state=mtr_state,
            mtr_decode_indices={len(prompt_ids)},
        )[-1]
        lp1 = F.log_softmax(logits1, dim=-1).numpy()
        return lp0, tok0, lp1

    lp_alpha_0, tok_alpha_0, lp_alpha_1 = compute_scope_refs("alpha")
    lp_beta_0, tok_beta_0, lp_beta_1 = compute_scope_refs("beta")

    # Sanity: both scopes move logits substantially AND differ from each other!
    assert float(np.max(np.abs(lp_alpha_0 - lp_base_ref))) > 0.05
    assert float(np.max(np.abs(lp_beta_0 - lp_base_ref))) > 0.05
    assert float(np.max(np.abs(lp_alpha_0 - lp_beta_0))) > 0.02

    port = _free_port()
    with _LlamaServerProcess(
        [
            "--model", str(model_path),
            "--position-memory-dir", str(pm_dir),
            "--position-memory-scope", "alpha",
            "--parallel", "3",
        ],
        port=port,
    ) as srv:
        # 1. Verify /v1/neuralese/info & /health advertise full v4.6 capabilities!
        st, info = _http_json(f"{srv.base_url}/v1/neuralese/info")
        assert st == 200
        caps = set(info["capabilities"])
        assert "native.position-memory" in caps
        assert "native.position-memory.lattice" in caps
        assert "native.position-memory.kv-editor" in caps
        assert "native.position-memory.control-projector" in caps
        assert "native.position-memory.ffn-hyperlora" in caps
        assert "native.position-memory.memory-token-reader" in caps

        pm_info = info["position_memory"]
        assert pm_info["backend"] == "lattice"
        assert pm_info["lattice_memory_active"] is True
        assert pm_info["lattice_num_queries"] == 4
        assert pm_info["kv_editor_active"] is True
        assert pm_info["kv_prefix_tokens"] == 4
        assert pm_info["control_projector_active"] is True
        assert pm_info["ffn_lora_active"] is True
        assert pm_info["memory_token_reader_active"] is True

        hst, hbody = _http_json(f"{srv.base_url}/health")
        assert hst == 200
        assert hbody["position_memory"]["backend"] == "lattice"
        assert hbody["position_memory"]["lattice_memory_active"] is True
        assert hbody["position_memory"]["kv_editor_active"] is True
        assert hbody["position_memory"]["control_projector_active"] is True

        def _extract_step_lps(body: dict, step: int) -> np.ndarray:
            vec = np.full(fixture.n_vocab, -1e9, dtype=np.float32)
            for item in body["completion_probabilities"][step]["top_logprobs"]:
                vec[int(item["id"])] = float(item["logprob"])
            return vec

        # 2. Disabled request -> exact base model parity
        st_off, body_off = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 1,
                "temperature": 0.0,
                "n_probs": fixture.n_vocab,
                "cache_prompt": False,
                "x_natlang_position_memory": False,
            },
        )
        assert st_off == 200, body_off
        assert float(np.max(np.abs(_extract_step_lps(body_off, 0) - lp_base_ref))) < 1e-3

        # 3. Default scope ("alpha"): prefill step 0 + decode step 1 (with FWEM MTR!)
        st_a, body_a = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 2,
                "ignore_eos": True,
                "temperature": 0.0,
                "n_probs": fixture.n_vocab,
                "cache_prompt": False,
                "x_natlang_position_memory": True,
                "x_natlang_position_memory_scope": "alpha",
            },
        )
        assert st_a == 200, body_a
        assert float(np.max(np.abs(_extract_step_lps(body_a, 0) - lp_alpha_0))) < 1e-4
        assert int(body_a["completion_probabilities"][0]["id"]) == tok_alpha_0
        assert float(np.max(np.abs(_extract_step_lps(body_a, 1) - lp_alpha_1))) < 1e-4
        assert body_a["x_natlang_position_memory"]["memory_token_reads"] >= 1

        # 4. Per-request scope override ("beta"): prefill step 0 + decode step 1
        st_b, body_b = _http_json(
            f"{srv.base_url}/completion",
            {
                "prompt": prompt_ids,
                "n_predict": 2,
                "ignore_eos": True,
                "temperature": 0.0,
                "n_probs": fixture.n_vocab,
                "cache_prompt": False,
                "x_natlang_position_memory": True,
                "x_natlang_position_memory_scope": "beta",
            },
        )
        assert st_b == 200, body_b
        assert float(np.max(np.abs(_extract_step_lps(body_b, 0) - lp_beta_0))) < 1e-4
        assert int(body_b["completion_probabilities"][0]["id"]) == tok_beta_0
        assert float(np.max(np.abs(_extract_step_lps(body_b, 1) - lp_beta_1))) < 1e-4

        # 5. Concurrent heterogeneous batch (disabled + alpha + beta simultaneously, zero cross-talk!)
        with ThreadPoolExecutor(max_workers=3) as pool:
            f_off = pool.submit(
                _http_json,
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 1,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    "x_natlang_position_memory": False,
                },
            )
            f_a = pool.submit(
                _http_json,
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 2,
                    "ignore_eos": True,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    "x_natlang_position_memory": True,
                    "x_natlang_position_memory_scope": "alpha",
                },
            )
            f_b = pool.submit(
                _http_json,
                f"{srv.base_url}/completion",
                {
                    "prompt": prompt_ids,
                    "n_predict": 2,
                    "ignore_eos": True,
                    "temperature": 0.0,
                    "n_probs": fixture.n_vocab,
                    "cache_prompt": False,
                    "x_natlang_position_memory": True,
                    "x_natlang_position_memory_scope": "beta",
                },
            )
            st_co, b_co = f_off.result()
            st_ca, b_ca = f_a.result()
            st_cb, b_cb = f_b.result()
        assert st_co == 200 and st_ca == 200 and st_cb == 200
        assert float(np.max(np.abs(_extract_step_lps(b_co, 0) - lp_base_ref))) < 1e-4
        assert float(np.max(np.abs(_extract_step_lps(b_ca, 0) - lp_alpha_0))) < 1e-4
        assert float(np.max(np.abs(_extract_step_lps(b_ca, 1) - lp_alpha_1))) < 1e-4
        assert float(np.max(np.abs(_extract_step_lps(b_cb, 0) - lp_beta_0))) < 1e-4
        assert float(np.max(np.abs(_extract_step_lps(b_cb, 1) - lp_beta_1))) < 1e-4
