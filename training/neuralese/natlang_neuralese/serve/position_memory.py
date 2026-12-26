"""Live serving runtime for exported `hindsight-kb` Position-Memory + FFN HyperLoRA artifacts.

Loads a completed `train_position_memory.py` output directory (`position-memory.pt` + its matching
`SQLiteKB`) onto a `natlang` native `SharedStateModel`, wiring per-token `PositionReader` retrieval,
residual/KV edits, and differentiable upper-layer FFN/MLP HyperLoRA (`PositionMemoryFFNHyperLoRA`)
directly into `native_step` and `native_step_batch`, with live hit counters and `/health` diagnostics.
"""
from __future__ import annotations

from collections.abc import Sequence
from contextlib import contextmanager
import contextvars
import os
from pathlib import Path
import sys
import threading
from types import SimpleNamespace
from typing import Any

import torch
import torch.nn.functional as F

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


_ACTIVE_PM_SCOPE: contextvars.ContextVar[str | tuple[str, ...] | None] = contextvars.ContextVar(
    "natlang_position_memory_active_scope", default=None
)


def _normalize_scope_filter(scope: str | Sequence[str] | None) -> tuple[str, ...] | None:
    """Normalize a per-request or load-time scope filter.

    Returns ``None`` for wildcard / all-scopes (``None``, ``""``, ``"*"``, ``"all"``),
    or a deduplicated tuple of concrete scope strings otherwise.
    """
    if scope is None:
        return None
    if isinstance(scope, str):
        raw = [part.strip() for part in scope.split(",") if part.strip()]
    else:
        raw = [str(part).strip() for part in scope if str(part).strip()]
    if not raw or any(s in ("*", "all") for s in raw):
        return None
    return tuple(dict.fromkeys(raw))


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
        loaded_scopes: Sequence[str] | None = None,
        bank_keys: torch.Tensor | None = None,
        bank_values: torch.Tensor | None = None,
        bank_usefulness: torch.Tensor | None = None,
        has_usefulness: bool = False,
        bank_scope_ids: torch.Tensor | None = None,
        scope_to_id: dict[str, int] | None = None,
    ) -> None:
        self.reader = reader
        self.kb = kb
        self._lookup_fn = lookup_fn
        self.directory = directory
        self.checkpoint_path = checkpoint_path
        self.kb_path = kb_path
        self.scope = scope
        self.loaded_scopes: tuple[str, ...] = tuple(loaded_scopes) if loaded_scopes else (scope,)
        self.scope_to_id: dict[str, int] = dict(scope_to_id) if scope_to_id is not None else {
            s: i for i, s in enumerate(self.loaded_scopes)
        }
        self._bank_keys = bank_keys
        self._bank_values = bank_values
        self._bank_usefulness = bank_usefulness
        self._has_usefulness = bool(has_usefulness)
        self._bank_scope_ids = bank_scope_ids
        self.top_k = int(top_k)
        self.threshold = float(threshold)
        self.kb_records = int(kb_records)
        self.decoder_identity = decoder_identity
        self.cache_identity = cache_identity
        self.embedding_rms = None if embedding_rms is None else float(embedding_rms)
        self.memory_token_reader = memory_token_reader
        if self.memory_token_reader is not None and self.embedding_rms is not None:
            # Preserve an explicit trained target_embed_rms (e.g. post-final_norm h_final RMS ~1.0);
            # only bind backbone embedding RMS when the reader's target_embed_rms is unset (< 0).
            if float(self.memory_token_reader.target_embed_rms.item()) < 0.0:
                self.memory_token_reader.set_target_embed_rms(target_rms=self.embedding_rms)
        self._lock = threading.Lock()
        self._total_hits = 0
        self._total_tokens = 0
        self._total_queries = 0
        self._total_memory_token_reads = 0
        self._last_hit_mask_local = threading.local()

    @contextmanager
    def scoped(self, scope: str | Sequence[str] | None):
        """Temporarily bind a per-request Position-Memory scope filter in the current context."""
        norm = _normalize_scope_filter(scope)
        token = _ACTIVE_PM_SCOPE.set(norm)
        try:
            yield
        finally:
            _ACTIVE_PM_SCOPE.reset(token)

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
            req_scopes = _normalize_scope_filter(scope)
            if req_scopes is None:
                selected_scopes = tuple(scopes)
                chosen_scope = scopes[0] if len(scopes) == 1 else "*"
            else:
                missing = [s for s in req_scopes if s not in scopes]
                if missing:
                    raise ValueError(
                        f"Requested position-memory scope {missing!r} not in KB scopes {scopes}"
                    )
                selected_scopes = tuple(req_scopes)
                chosen_scope = selected_scopes[0] if len(selected_scopes) == 1 else ",".join(selected_scopes)

            placeholders = ",".join("?" for _ in selected_scopes)
            kb_records = int(
                kb.conn.execute(
                    f"SELECT count(*) FROM records WHERE scope IN ({placeholders})",
                    selected_scopes,
                ).fetchone()[0]
            )
            if 4 * kb_records * (key_dim + value_dim) > int(resident_max_bytes):
                raise ValueError("Resident Position-Memory KB exceeds memory budget")

            eff_top_k = int(saved["top_k"]) if top_k is None else int(top_k)
            if threshold is not None:
                eff_threshold = float(threshold)
            else:
                meta_threshold = None
                try:
                    from hindsight_kb.recipe.position_memory import read_calibrated_threshold
                    for cand_scope in (chosen_scope, *selected_scopes):
                        meta_threshold, _ = read_calibrated_threshold(kb, scope=cand_scope)
                        if meta_threshold is not None:
                            break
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

            # Load ALL selected scopes into ONE resident bank with per-record scope IDs so
            # multi-scope KBs never silently drop scopes[1:] and per-request filtering is O(1).
            scope_to_id = {s: i for i, s in enumerate(selected_scopes)}
            keys_cpu = torch.empty(kb_records, key_dim, dtype=torch.float32)
            vals_cpu = torch.empty(kb_records, value_dim, dtype=torch.float32)
            use_cpu = torch.ones(kb_records, dtype=torch.float32)
            scope_ids_cpu = torch.empty(kb_records, dtype=torch.int32)
            has_usefulness = False
            with kb.read_snapshot():
                offset = 0
                for sc_name in selected_scopes:
                    sc_idx = scope_to_id[sc_name]
                    for records in kb.iter_records(scope=sc_name):
                        if not records:
                            continue
                        end = offset + len(records)
                        keys_cpu[offset:end] = F.normalize(
                            torch.stack([r.key for r in records]).float(), dim=-1
                        )
                        vals_cpu[offset:end] = torch.stack([r.value for r in records]).float()
                        scope_ids_cpu[offset:end] = sc_idx
                        u_vals = []
                        for r in records:
                            raw_u = r.metadata.get("slot_usefulness") if r.metadata else None
                            if raw_u is not None:
                                has_usefulness = True
                                u_vals.append(float(raw_u))
                            else:
                                u_vals.append(1.0)
                        use_cpu[offset:end] = torch.tensor(u_vals, dtype=torch.float32)
                        offset = end
                if offset < kb_records:
                    keys_cpu = keys_cpu[:offset]
                    vals_cpu = vals_cpu[:offset]
                    use_cpu = use_cpu[:offset]
                    scope_ids_cpu = scope_ids_cpu[:offset]
                    kb_records = offset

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
                if embed_rms is not None and float(mtr.target_embed_rms.item()) < 0.0:
                    mtr.set_target_embed_rms(target_rms=embed_rms)

            cache_identity_fields: dict[str, Any] = {
                "checkpoint_path": str(ckpt_path),
                "database_id": kb.database_id,
                "generation": kb.generation,
                "scope": chosen_scope,
                "loaded_scopes": list(selected_scopes),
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
                loaded_scopes=selected_scopes,
                bank_keys=keys_cpu.to(target_device).contiguous(),
                bank_values=vals_cpu.to(target_device).contiguous(),
                bank_usefulness=use_cpu.to(target_device).contiguous(),
                has_usefulness=has_usefulness,
                bank_scope_ids=scope_ids_cpu.to(target_device).contiguous(),
                scope_to_id=scope_to_id,
            )
            runtime._lookup_fn = runtime._resident_bank_lookup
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

    def _resident_bank_lookup(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
        reader=None,
        scope: str | Sequence[str] | None = None,
    ) -> torch.Tensor:
        """Exact resident top-k cosine search + optional MatchVerifier gating with multi-scope filtering."""
        _ensure_hindsight_kb_importable()
        from hindsight_kb.models.position_reader import _mix_scores, _mix_verified_scores

        flat_q = query.reshape(-1, query.shape[-1])
        flat_h = hidden.reshape(-1, hidden.shape[-1]) if hidden is not None else None
        n_tokens = int(flat_q.shape[0])
        val_dim = int(self._bank_values.shape[1]) if self._bank_values is not None else int(self.kb.value_dim)

        keys = self._bank_keys
        vals = self._bank_values
        use = self._bank_usefulness
        norm_scopes = _normalize_scope_filter(scope)
        if norm_scopes is not None and keys is not None and self._bank_scope_ids is not None:
            allowed_ids = [self.scope_to_id[s] for s in norm_scopes if s in self.scope_to_id]
            if not allowed_ids:
                empty_hits = torch.zeros(n_tokens, dtype=torch.bool, device=query.device)
                self._record_hits(empty_hits)
                return query.new_zeros(*query.shape[:-1], val_dim, dtype=torch.float32)
            if len(allowed_ids) == 1:
                row_mask = self._bank_scope_ids == allowed_ids[0]
            else:
                id_t = torch.tensor(allowed_ids, dtype=self._bank_scope_ids.dtype, device=self._bank_scope_ids.device)
                row_mask = (self._bank_scope_ids.unsqueeze(-1) == id_t).any(dim=-1)
            keys = keys[row_mask]
            vals = vals[row_mask]
            use = use[row_mask] if use is not None else None

        if keys is None or keys.shape[0] == 0 or n_tokens == 0:
            empty_hits = torch.zeros(n_tokens, dtype=torch.bool, device=query.device)
            self._record_hits(empty_hits)
            return query.new_zeros(*query.shape[:-1], val_dim, dtype=torch.float32)

        k_eff = min(self.top_k, int(keys.shape[0]))
        eff_reader = reader if reader is not None else self.reader
        use_verifier = bool(
            eff_reader is not None
            and getattr(eff_reader, "has_trained_verifier", False)
            and flat_h is not None
            and float(self.threshold) >= 0.0
        )
        chunks: list[torch.Tensor] = []
        hit_chunks: list[torch.Tensor] = []
        for offset_q in range(0, n_tokens, 256):
            q = flat_q[offset_q : offset_q + 256]
            qn = F.normalize(q.float(), dim=-1)
            m = int(keys.shape[0])
            if m <= 262144:
                scores, idx = (qn @ keys.T).topk(k_eff, dim=-1)
            else:
                best_s = None
                best_i = None
                for start in range(0, m, 65536):
                    stop = min(start + 65536, m)
                    kp = min(k_eff, stop - start)
                    sp, ip = (qn @ keys[start:stop].T).topk(kp, dim=-1)
                    ip = ip + start
                    if best_s is None:
                        best_s, best_i = sp, ip
                    else:
                        cat_s = torch.cat((best_s, sp), dim=-1)
                        cat_i = torch.cat((best_i, ip), dim=-1)
                        best_s, sel = cat_s.topk(k_eff, dim=-1)
                        best_i = cat_i.gather(-1, sel)
                scores, idx = best_s, best_i
            scores = scores.clamp(-1.0, 1.0)
            if use_verifier:
                h_chunk = flat_h[offset_q : offset_q + 256]
                cand_valid = torch.ones_like(scores, dtype=torch.bool)
                u_cand = use[idx] if (self._has_usefulness and use is not None) else None
                chunks.append(
                    _mix_verified_scores(
                        scores,
                        keys[idx],
                        vals[idx],
                        cand_valid,
                        h_chunk,
                        eff_reader,
                        self.threshold,
                        0.1,
                        slot_usefulness=u_cand,
                        observe_hits=hit_chunks.append,
                    )
                )
            else:
                hit_mask = scores > self.threshold
                hit_chunks.append(hit_mask.any(-1))
                chunks.append(_mix_scores(scores, vals[idx], hit_mask, self.threshold, 0.1))

        all_hits = torch.cat(hit_chunks, dim=0)
        self._record_hits(all_hits)
        return torch.cat(chunks, dim=0).reshape(*query.shape[:-1], val_dim)

    def lookup(
        self,
        query: torch.Tensor,
        *,
        hidden: torch.Tensor | None = None,
        scope: str | Sequence[str] | None = None,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Run live per-token KB retrieval and return ``(retrieved_values, hit_mask_bool)``."""
        self._last_hit_mask_local.mask = None
        eff_scope = scope if scope is not None else _ACTIVE_PM_SCOPE.get()
        if self._bank_keys is not None and self._lookup_fn == self._resident_bank_lookup:
            retrieved = self._resident_bank_lookup(
                query, hidden=hidden, reader=self.reader, scope=eff_scope
            )
        elif getattr(self._lookup_fn, "accepts_context", False):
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
        scope: str | Sequence[str] | None = None,
    ) -> tuple[bool, torch.Tensor | None, float]:
        """Run uncertainty-gated sparse KB memory-token reading when active.

        Returns ``(did_read, memory_token_or_None, gate_score_float)``.
        Passes ``hidden=None`` into KB lookup so post-``final_norm`` layer-24 ``h_final`` is
        never fed into a layer-11 ``MatchVerifier`` (exact 4-engine parity with SGLang, llama.cpp,
        and ``train_fwem_memory_token_reader.py``).
        """
        if self.memory_token_reader is None:
            return False, None, 0.0

        def _mtr_lookup(q: torch.Tensor, *, hidden: torch.Tensor | None = None):
            return self.lookup(q, hidden=None, scope=scope)

        saved_rms = float(self.memory_token_reader.target_embed_rms.item())
        eff_target_rms = None if saved_rms >= 0.0 else self.embedding_rms
        out = self.memory_token_reader(
            hidden,
            _mtr_lookup,
            state=state,
            token_id=token_id,
            target_rms=eff_target_rms,
            force_read=force_read,
        )
        triggered = bool(out["triggered"].any().item())
        hit = bool(out["hit_mask"].any().item())
        score = float(out["gate_score"].detach().float().mean().item())
        if not triggered or not hit:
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
        scope: str | Sequence[str] | None = None,
        burst_per_token: bool = False,
    ) -> tuple[torch.Tensor, Any, int]:
        """Perform mid-generation post-``final_norm`` additive residual memory-token reads before ``lm_head``.

        Aligned across all 4 engines (Python native, SGLang, llama.cpp, and ``train_fwem_memory_token_reader.py``):
        defaults to at most 1 read per decode step (``burst_per_token=False``), tracking ``consecutive_reads``
        across decode tokens and only burning budget when ``hit_mask`` is True. Pass ``burst_per_token=True``
        to opt into multi-read bursts within a single token. Resets ``consecutive_reads`` via
        ``state.record_text_token()`` on non-read decode steps.
        """
        if self.memory_token_reader is None:
            return hidden_last, cache, 0

        session = state if state is not None else MemoryReadSessionState()
        if burst_per_token:
            limit = (
                min(int(max_reads), self.memory_token_reader.max_consecutive_reads)
                if max_reads is not None
                else self.memory_token_reader.max_consecutive_reads
            )
        else:
            limit = 0 if (max_reads is not None and int(max_reads) <= 0) else 1
        h_curr = hidden_last
        reads = 0
        for step_idx in range(limit):
            did_read, mem_token, _ = self.maybe_read_memory_token(
                h_curr,
                state=session,
                token_id=token_id if step_idx == 0 else None,
                force_read=force_read and step_idx == 0,
                scope=scope,
            )
            if not did_read or mem_token is None:
                break
            h_curr = h_curr + mem_token.reshape_as(h_curr).to(
                device=h_curr.device, dtype=h_curr.dtype
            )
            reads += 1
        if reads == 0:
            session.record_text_token()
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
            "loaded_scopes": list(self.loaded_scopes),
            "top_k": self.top_k,
            "threshold": self.threshold,
            "kb_records": self.kb_records,
            "decoder_identity": self.decoder_identity,
        }

    def close(self) -> None:
        if self.kb is not None:
            self.kb.close()
            self.kb = None
