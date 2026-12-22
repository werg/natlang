"""Live serving runtime for exported `hindsight-kb` Position-Memory + FFN HyperLoRA artifacts.

Loads a completed `train_position_memory.py` output directory (`position-memory.pt` + its matching
`SQLiteKB`) onto a `natlang` native `SharedStateModel`, wiring per-token `PositionReader` retrieval,
residual/KV edits, and differentiable upper-layer FFN/MLP HyperLoRA (`PositionMemoryFFNHyperLoRA`)
directly into `native_step` and `native_step_batch`, with live hit counters and `/health` diagnostics.
"""
from __future__ import annotations

import os
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
from typing import Any

import torch

from .fwem_memory import (
    MEMORY_TOKEN_READER_FILENAME,
    MemoryReadSessionState,
    UncertaintyGatedMemoryTokenReader,
    compute_embedding_rms_norm,
    load_memory_token_reader,
    match_embedding_rms_norm,
)


def _ensure_hindsight_kb_importable() -> None:
    """Ensure `hindsight_kb` is importable from env or sibling checkout."""
    try:
        import hindsight_kb  # noqa: F401
        return
    except ImportError:
        pass
    candidates: list[Path] = []
    env_root = os.environ.get("NATLANG_HINDSIGHT_KB")
    if env_root:
        candidates.append(Path(env_root) / "src")
        candidates.append(Path(env_root))
    repo_root = Path(__file__).resolve().parents[4]
    candidates.append(repo_root.parent / "hindsight-kb" / "src")
    for cand in candidates:
        if (cand / "hindsight_kb").is_dir():
            s = str(cand)
            if s not in sys.path:
                sys.path.insert(0, s)
            return
    raise ImportError(
        "hindsight_kb package is required for --position-memory-dir; install it or set NATLANG_HINDSIGHT_KB"
    )


def _decoder_geometry_from_shared_model(shared_model, *, key_dim: int, value_dim: int):
    """Extract the `PositionReader` geometry namespace and raw layer types from a `SharedStateModel`."""
    port = shared_model.port
    hf = getattr(port, "hf", None)
    hf_cfg = getattr(hf, "config", None) or getattr(port, "config", None)
    if hf_cfg is None:
        raise ValueError("Cannot infer decoder geometry for PositionReader from shared_model")
    hidden_dim = int(getattr(hf_cfg, "hidden_size"))
    # Prefer the actual live FFN projection width (e.g., Lfm2's `block_auto_adjust_ff_dim` can differ
    # from `config.intermediate_size`), falling back to `config.intermediate_size`.
    ff_dim = 0
    if getattr(port, "layers", None):
        layer0 = port.layers[0]
        ff0 = getattr(layer0, "feed_forward", None) or getattr(layer0, "mlp", None)
        proj0 = getattr(ff0, "w3", None) or getattr(ff0, "up_proj", None)
        if proj0 is not None:
            ff_dim = int(proj0.out_features)
    if ff_dim <= 0:
        ff_dim = int(getattr(hf_cfg, "intermediate_size", 0) or 0)
    num_heads = int(getattr(hf_cfg, "num_attention_heads"))
    kv_heads = int(getattr(hf_cfg, "num_key_value_heads", num_heads))
    head_dim = int(getattr(hf_cfg, "head_dim", None) or (hidden_dim // num_heads))
    raw_layer_types = tuple(
        getattr(hf_cfg, "layer_types", None)
        or getattr(port, "layer_types", None)
        or ()
    )
    if not raw_layer_types:
        raw_layer_types = tuple(
            "full_attention" if port.is_attention(i) else "conv"
            for i in range(int(port.num_layers))
        )
    geometry = SimpleNamespace(
        hidden_dim=hidden_dim,
        ff_dim=ff_dim,
        kv_heads=kv_heads,
        head_dim=head_dim,
        key_dim=int(key_dim),
        value_dim=int(value_dim),
    )
    return geometry, raw_layer_types


class PositionMemoryRuntime:
    """Thread-safe live Position-Memory + FFN HyperLoRA runtime attached to a native serving engine."""

    def __init__(
        self,
        *,
        reader,
        kb,
        lookup_fn,
        directory: Path,
        checkpoint_path: Path,
        kb_path: Path,
        scope: str,
        top_k: int,
        threshold: float,
        kb_records: int,
        decoder_identity: str | None,
        cache_identity: str,
        embedding_rms: float | None = None,
        memory_token_reader: UncertaintyGatedMemoryTokenReader | None = None,
    ) -> None:
        self.reader = reader
        self.kb = kb
        self._lookup_fn = lookup_fn
        self.directory = directory
        self.checkpoint_path = checkpoint_path
        self.kb_path = kb_path
        self.scope = scope
        self.top_k = int(top_k)
        self.threshold = float(threshold)
        self.kb_records = int(kb_records)
        self.decoder_identity = decoder_identity
        self.cache_identity = cache_identity
        self.embedding_rms = None if embedding_rms is None else float(embedding_rms)
        self.memory_token_reader = memory_token_reader
        if self.memory_token_reader is not None and self.embedding_rms is not None:
            self.memory_token_reader.set_target_embed_rms(target_rms=self.embedding_rms)
        self._lock = threading.Lock()
        self._total_hits = 0
        self._total_tokens = 0
        self._total_queries = 0
        self._total_memory_token_reads = 0
        self._last_hit_mask_local = threading.local()

    @classmethod
    def from_dir(
        cls,
        path: str | Path,
        shared_model,
        *,
        device: str | torch.device | None = None,
        scope: str | None = None,
        top_k: int | None = None,
        threshold: float | None = None,
        index: str | None = None,
        resident_max_bytes: int = 2 * 1024**3,
        expected_checkpoint_sha256: str | None = None,
        strict_identity: bool = False,
        memory_token_reader: UncertaintyGatedMemoryTokenReader | None = None,
    ) -> "PositionMemoryRuntime":
        """Load an exported `train_position_memory.py` directory (or `position-memory.pt`) onto `shared_model`."""
        _ensure_hindsight_kb_importable()
        from hindsight_kb.kb.sqlite import SQLiteKB
        from hindsight_kb.models.position_reader import (
            PositionReader,
            _ffn_lora_kwargs_from_saved,
            _verifier_kwargs_from_saved,
            resident_lookup,
        )
        from ..common.hashing import canonical_json_sha256_hex

        try:
            from hindsight_kb.models.position_reader import _fwem_kwargs_from_saved
        except ImportError:
            def _fwem_kwargs_from_saved(_saved: dict) -> dict:
                return {}

        resolved = Path(path).resolve(strict=True)
        if resolved.is_dir():
            ckpt_path = resolved / "position-memory.pt"
            directory = resolved
        else:
            ckpt_path = resolved
            directory = resolved.parent
        if not ckpt_path.is_file():
            raise FileNotFoundError(f"position-memory.pt not found at {ckpt_path}")

        saved = torch.load(ckpt_path, map_location="cpu", weights_only=True)
        if not isinstance(saved, dict) or "reader" not in saved:
            raise ValueError(f"{ckpt_path} is not a valid position-memory.pt export")

        saved_identity = saved.get("decoder_identity")
        if strict_identity and expected_checkpoint_sha256:
            if not saved_identity or expected_checkpoint_sha256 not in str(saved_identity):
                raise ValueError(
                    f"Position memory decoder_identity {saved_identity!r} does not match "
                    f"checkpoint SHA-256 {expected_checkpoint_sha256!r}"
                )

        kb_name = saved.get("kb") or "kb.sqlite"
        kb_path = (directory / kb_name).resolve()
        if not kb_path.is_file():
            for cand_name in ("knowledge-best.sqlite", "kb.sqlite"):
                cand = directory / cand_name
                if cand.is_file():
                    kb_path = cand.resolve()
                    break
            else:
                raise FileNotFoundError(
                    f"Position memory KB SQLite file not found at {kb_path} "
                    f"(or {directory / 'knowledge-best.sqlite'} / {directory / 'kb.sqlite'})"
                )

        # Infer key_dim / value_dim directly from the saved reader weights so SQLiteKB opens with exact dims.
        reader_sd = saved["reader"]
        key_dim = int(reader_sd["address.weight"].shape[0])
        value_dim = None
        for k, v in reader_sd.items():
            if k.startswith("residual.") and k.endswith(".weight"):
                value_dim = int(v.shape[1])
                break
            if k.startswith("kv.") and k.endswith(".weight"):
                value_dim = int(v.shape[1])
                break
        if value_dim is None:
            raise ValueError(f"Could not infer value_dim from {ckpt_path} reader state_dict")

        index_mode = index or str(saved.get("index") or "exact")
        kb = SQLiteKB(kb_path, key_dim, value_dim, index=index_mode, readonly=True)
        try:
            saved_db_id = saved.get("database_id")
            saved_gen = saved.get("generation")
            if saved_db_id is not None and saved_gen is not None:
                if (kb.database_id, kb.generation) != (saved_db_id, saved_gen):
                    raise ValueError(
                        f"Position memory KB mismatch: checkpoint expects {(saved_db_id, saved_gen)!r}, "
                        f"got {(kb.database_id, kb.generation)!r}"
                    )
            scopes = kb.scopes()
            if not scopes:
                raise ValueError(f"Position memory KB {kb_path} contains zero scopes")
            chosen_scope = scope or scopes[0]
            if chosen_scope not in scopes:
                raise ValueError(
                    f"Requested position-memory scope {chosen_scope!r} not in KB scopes {scopes}"
                )
            kb_records = int(
                kb.conn.execute(
                    "SELECT count(*) FROM records WHERE scope=?", (chosen_scope,)
                ).fetchone()[0]
            )

            eff_top_k = int(saved["top_k"]) if top_k is None else int(top_k)
            if threshold is not None:
                eff_threshold = float(threshold)
            else:
                meta_threshold = None
                try:
                    from hindsight_kb.recipe.position_memory import read_calibrated_threshold
                    meta_threshold, _ = read_calibrated_threshold(kb, scope=chosen_scope)
                except Exception:
                    meta_threshold = None
                eff_threshold = (
                    float(meta_threshold)
                    if meta_threshold is not None
                    else float(saved["threshold"])
                )

            geometry, raw_layer_types = _decoder_geometry_from_shared_model(
                shared_model, key_dim=key_dim, value_dim=value_dim
            )
            reader = PositionReader(
                geometry,
                raw_layer_types,
                query_layer=int(saved["query_layer"]),
                sliding=bool(saved.get("sliding", False)),
                pre_address_norm=bool(saved.get("pre_address_norm", False)),
                **_verifier_kwargs_from_saved(saved),
                **_ffn_lora_kwargs_from_saved(saved),
                **_fwem_kwargs_from_saved(saved),
            )
            reader.load_state_dict(reader_sd, strict=True)
            embed_weight = getattr(shared_model.port, "embedding_weight", None)
            target_device = (
                torch.device(device)
                if device is not None
                else embed_weight.device
            )
            reader = reader.to(target_device).requires_grad_(False).eval()
            embed_rms = (
                compute_embedding_rms_norm(embed_weight)
                if embed_weight is not None
                else None
            )

            # Opt-in/auto-enabled FWEM sparse memory-token reader when weights exist in the
            # checkpoint directory (100% backward-compatible with posmem-v5 when absent).
            mtr = memory_token_reader
            if mtr is None:
                inline_mtr = saved.get("memory_token_reader")
                sidecar_mtr = directory / MEMORY_TOKEN_READER_FILENAME
                if isinstance(inline_mtr, dict) and "state_dict" in inline_mtr:
                    mtr = load_memory_token_reader(inline_mtr, device=target_device)
                elif sidecar_mtr.is_file():
                    mtr = load_memory_token_reader(sidecar_mtr, device=target_device)
            if mtr is not None:
                mtr = mtr.to(target_device).requires_grad_(False).eval()
                if embed_rms is not None:
                    mtr.set_target_embed_rms(target_rms=embed_rms)

            cache_identity_fields: dict[str, Any] = {
                "checkpoint_path": str(ckpt_path),
                "database_id": kb.database_id,
                "generation": kb.generation,
                "scope": chosen_scope,
                "top_k": eff_top_k,
                "threshold": eff_threshold,
                "ffn_lora_rank": int(getattr(reader, "ffn_lora_rank", 0)),
                "embed_rms_target": getattr(reader, "embed_rms_target", None),
            }
            if mtr is not None:
                cache_identity_fields["memory_token_reader_active"] = True
            cache_identity = canonical_json_sha256_hex(cache_identity_fields)

            runtime = cls(
                reader=reader,
                kb=kb,
                lookup_fn=None,
                directory=directory,
                checkpoint_path=ckpt_path,
                kb_path=kb_path,
                scope=chosen_scope,
                top_k=eff_top_k,
                threshold=eff_threshold,
                kb_records=kb_records,
                decoder_identity=saved_identity,
                cache_identity=cache_identity,
                embedding_rms=embed_rms,
                memory_token_reader=mtr,
            )
            runtime._lookup_fn = resident_lookup(
                kb,
                scope=chosen_scope,
                top_k=eff_top_k,
                threshold=eff_threshold,
                device=target_device,
                max_bytes=int(resident_max_bytes),
                observe_hits=runtime._record_hits,
            )
            return runtime
        except BaseException:
            kb.close()
            raise

    def _record_hits(self, hit_mask: torch.Tensor) -> None:
        mask_bool = hit_mask.detach().bool()
        self._last_hit_mask_local.mask = mask_bool
        n_tokens = int(mask_bool.numel())
        n_hits = int(mask_bool.sum().item())
        with self._lock:
            self._total_hits += n_hits
            self._total_tokens += n_tokens
            self._total_queries += 1

    def lookup(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Run live per-token KB retrieval and return ``(retrieved_values, hit_mask_bool)``."""
        self._last_hit_mask_local.mask = None
        if getattr(self._lookup_fn, "accepts_context", False):
            retrieved = self._lookup_fn(query, hidden=hidden, reader=self.reader)
        else:
            retrieved = self._lookup_fn(query)
        mask = getattr(self._last_hit_mask_local, "mask", None)
        if mask is None:
            mask = torch.zeros(
                query.shape[:-1], dtype=torch.bool, device=query.device
            )
        else:
            mask = mask.reshape(*query.shape[:-1])
        return retrieved, mask

    @property
    def query_layer(self) -> int:
        return int(self.reader.query_layer)

    @property
    def ffn_lora_rank(self) -> int:
        return int(getattr(self.reader, "ffn_lora_rank", 0))

    @property
    def ffn_lora_active(self) -> bool:
        return bool(getattr(self.reader, "has_ffn_hyperlora", False) and self.ffn_lora_rank > 0)

    @property
    def memory_token_reader_active(self) -> bool:
        return self.memory_token_reader is not None

    def match_memory_rms(
        self,
        memory: torch.Tensor,
        *,
        embedding_weight: torch.Tensor | None = None,
    ) -> torch.Tensor:
        """Match any injected memory vector/token to the attached backbone's embedding RMS norm."""
        if embedding_weight is not None:
            return match_embedding_rms_norm(memory, embedding_weight=embedding_weight)
        if self.embedding_rms is not None:
            return match_embedding_rms_norm(memory, target_rms=self.embedding_rms)
        return memory

    def maybe_read_memory_token(
        self,
        hidden: torch.Tensor,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        force_read: bool = False,
    ) -> tuple[bool, torch.Tensor | None, float]:
        """Run uncertainty-gated sparse KB memory-token reading when active.

        Returns ``(did_read, memory_token_or_None, gate_score_float)``.
        """
        if self.memory_token_reader is None:
            return False, None, 0.0
        out = self.memory_token_reader(
            hidden,
            self.lookup,
            state=state,
            token_id=token_id,
            target_rms=self.embedding_rms,
            force_read=force_read,
        )
        triggered = bool(out["triggered"].any().item())
        score = float(out["gate_score"].detach().float().mean().item())
        if not triggered:
            return False, None, score
        with self._lock:
            self._total_memory_token_reads += 1
        return True, out["memory_token"], score

    def step_with_memory_reads(
        self,
        shared_model,
        hidden_last: torch.Tensor,
        cache,
        *,
        state: MemoryReadSessionState | None = None,
        token_id: int | None = None,
        max_reads: int | None = None,
        force_read: bool = False,
    ) -> tuple[torch.Tensor, Any, int]:
        """Perform mid-generation autoregressive sparse memory-token reads via ``native_step``.

        Feeds each RMS-norm-matched continuous memory token directly as ``embeddings`` into
        ``native_step`` until the uncertainty gate closes or consecutive/total read caps are hit.
        """
        if self.memory_token_reader is None:
            return hidden_last, cache, 0
        from ..model.shared_state import native_step

        session = state if state is not None else MemoryReadSessionState()
        limit = (
            min(int(max_reads), self.memory_token_reader.max_consecutive_reads)
            if max_reads is not None
            else self.memory_token_reader.max_consecutive_reads
        )
        h_curr = hidden_last
        reads = 0
        placeholder_id = torch.zeros((1, 1), dtype=torch.long, device=h_curr.device)
        for step_idx in range(limit):
            did_read, mem_token, _ = self.maybe_read_memory_token(
                h_curr,
                state=session,
                token_id=token_id if step_idx == 0 else None,
                force_read=force_read and step_idx == 0,
            )
            if not did_read or mem_token is None:
                break
            emb = mem_token.reshape(1, 1, -1).to(dtype=shared_model.port.embedding_weight.dtype)
            step_out = native_step(
                shared_model,
                placeholder_id,
                cache,
                embeddings=emb,
                position_memory=self,
            )
            cache = step_out["cache"]
            h_curr = step_out["h_final"][:, -1:, :]
            reads += 1
        return h_curr, cache, reads

    def health_payload(self) -> dict[str, Any]:
        with self._lock:
            hits = int(self._total_hits)
            tokens = int(self._total_tokens)
            queries = int(self._total_queries)
            mem_reads = int(self._total_memory_token_reads)
        ffn_metrics = (
            self.reader.ffn_lora_metrics()
            if hasattr(self.reader, "ffn_lora_metrics")
            else {"ffn_lora_norm": 0.0, "ffn_lora_gate_scale": 0.0}
        )
        return {
            "position_memory_active": True,
            "position_memory_dir": str(self.directory),
            "position_memory_hits": hits,
            "position_memory_tokens": tokens,
            "position_memory_queries": queries,
            "position_memory_hit_rate": (hits / tokens) if tokens > 0 else 0.0,
            "ffn_lora_active": self.ffn_lora_active,
            "ffn_lora_rank": self.ffn_lora_rank,
            "ffn_lora_gate_scale": float(ffn_metrics.get("ffn_lora_gate_scale", 0.0)),
            "ffn_lora_norm": float(ffn_metrics.get("ffn_lora_norm", 0.0)),
            "memory_token_reader_active": self.memory_token_reader_active,
            "memory_token_reads": mem_reads,
            "embedding_rms": self.embedding_rms,
            "embed_rms_target": getattr(self.reader, "embed_rms_target", None),
            "query_layer": self.query_layer,
            "scope": self.scope,
            "top_k": self.top_k,
            "threshold": self.threshold,
            "kb_records": self.kb_records,
            "decoder_identity": self.decoder_identity,
        }

    def close(self) -> None:
        if self.kb is not None:
            self.kb.close()
            self.kb = None
