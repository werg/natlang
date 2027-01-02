#!/usr/bin/env python3
"""Live Shared Graded Lattice Memory KB Sidecar (v4) for NatLang (`ts-host`).

Provides a fast, bounded-RAM CPU HTTP+JSON sidecar backed by standalone
``werg/lattice-memory`` v4 (``DifferentiableLatticeMemory`` with exact contiguous
dense algebraic-ranked tables, one-shot ``SharedSimplexRouter``, single-pass top-down
residual writes, and analytical dyadic pushdown + optional zero-init
``ResidualLatticeMerger``).

Endpoints:
  GET  /health         — liveness, RSS MB, loaded banks, active slots, kb_hit_rate
  POST /v1/kb/write    — write/upsert/replace KB entries into a domain's lattice
  POST /v1/kb/query    — query a domain's lattice with pre-top-k hygiene + telemetry
  POST /v1/kb/merge    — merge 1+ arena lattices via analytical dyadic pushdown / residual merger
  GET  /v1/kb/stats    — global or per-namespace lattice telemetry & byte accounting
  POST /v1/kb/stats    — same as GET /v1/kb/stats with JSON body
  POST /v1/kb/save     — atomically persist `<domain>/.natlang/kb/lattice_state.pt` (weights_only=True)
  POST /v1/kb/load     — load `<domain>/.natlang/kb/lattice_state.pt` or hydrate `store.json`
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import resource
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from dataclasses import dataclass, field
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Mapping, Sequence

import torch
import torch.nn.functional as F
from lattice_memory import (
    LATTICE_V4_SCHEMA,
    DifferentiableLatticeMemory,
    LatticeConfig,
    LatticeValueWalker,
    ResidualLatticeMerger,
    SharedSimplexRouter,
    SparseDeltaLattice,
    apply_sparse_delta,
    combinatorial_unrank,
    compute_lattice_footprint,
    extract_sparse_delta,
    kuhn_barycentric_triangulate,
    merge_mass_weighted,
    merge_memories,
)
from lattice_memory.compression import SparseLevelData
from lattice_memory.core import _quantize_int8_rows, dequantize_int4_rows, quantize_int4_rows

SIDECAR_VERSION = "4.7.0"
LATTICE_STATE_SCHEMA = "natlang.lattice-kb-state/4.2"
LATTICE_STATE_RELATIVE_PATH = Path(".natlang") / "kb" / "lattice_state.pt"
STORE_JSON_RELATIVE_PATH = Path(".natlang") / "kb" / "store.json"
DEFAULT_BROAD_SCOPE_MIN_SIMILARITY = 0.14
DEFAULT_ROUTER_SEED = 1337
DEFAULT_MERGER_SEED = 2026
DEFAULT_EMBEDDER_SEED = 4242

_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "for",
        "from",
        "has",
        "have",
        "in",
        "into",
        "is",
        "it",
        "its",
        "of",
        "on",
        "or",
        "that",
        "the",
        "their",
        "then",
        "this",
        "to",
        "was",
        "were",
        "will",
        "with",
    }
)

_STEM_RULES: tuple[tuple[str, str, int], ...] = (
    ("ational", "ate", 3),
    ("tional", "tion", 3),
    ("ization", "ize", 3),
    ("iveness", "ive", 3),
    ("fulness", "ful", 3),
    ("ousness", "ous", 3),
    ("ities", "y", 3),
    ("ments", "", 4),
    ("ment", "", 4),
    ("ness", "", 4),
    ("able", "", 4),
    ("ible", "", 4),
    ("ings", "", 4),
    ("ing", "", 3),
    ("ies", "y", 3),
    ("ied", "y", 3),
    ("ed", "", 3),
    ("es", "", 3),
    ("ly", "", 3),
    ("s", "", 4),
)

_TOKEN_RE = re.compile(r"[a-zA-Z0-9_./:-]+")
_CAMEL_RE = re.compile(r"([a-z0-9])([A-Z])")
_EXPERIENCE_SCOPE_RE = re.compile(r"^(?:natlang:global|(?:domain|pkg|group|repo|fn|pit|pit_day):[^\s\0]+)$")
_EPHEMERAL_NAMESPACE_RE = re.compile(
    r"(?:^/tmp/|^/var/tmp/|/natlang-(?:candidate-domain|consolidate|evolve-promote)-"
    r"|/evolve-(?:hindsight-)?s\d+/domain(?:/|$)"
    r"|/hindsight_opsd_async/"
    r"|/groups/s\d+-t\d+/"
    r"|/evolve-single-epoch-stream/[^/]+/[^/]+/domain(?:/|$)"
    r"|/domain_work(?:/|$)"
    r"|^ephemeral:)"
)


def _is_ephemeral_namespace(namespace: str) -> bool:
    return bool(_EPHEMERAL_NAMESPACE_RE.search(namespace or ""))


def _read_sparse_level_rows(
    mem: DifferentiableLatticeMemory, lvl: int, idx: torch.Tensor
) -> tuple[torch.Tensor, torch.Tensor]:
    """Read only ``idx`` rows from ``mem`` at ``lvl`` as fp32 ``(masses, val_sums)`` without full-table dequant."""
    if idx.numel() == 0:
        return (
            torch.empty((0,), dtype=torch.float32, device=idx.device),
            torch.empty((0, mem.config.value_dim), dtype=torch.float32, device=idx.device),
        )
    m_sub = mem.mass_table(lvl)[idx].detach().float()
    raw_v = mem.val_sum_table(lvl)[idx].detach()
    sc_tbl = mem.val_scale_table(lvl)
    if raw_v.dtype == torch.uint8 and sc_tbl is not None:
        v_sub = dequantize_int4_rows(raw_v, sc_tbl[idx].detach(), mem.config.value_dim)
    elif raw_v.dtype == torch.int8 and sc_tbl is not None:
        v_sub = raw_v.float() * sc_tbl[idx].detach().float().unsqueeze(-1)
    else:
        v_sub = raw_v.float()
    return m_sub, v_sub


def _lookup_sorted_sparse(
    sorted_idx: torch.Tensor, values: torch.Tensor, query_idx: torch.Tensor
) -> tuple[torch.Tensor, torch.Tensor]:
    """Look up ``query_idx`` in sorted 1D ``sorted_idx`` -> ``(found_mask, gathered_values)``."""
    if sorted_idx.numel() == 0:
        z_shape = (*query_idx.shape, *values.shape[1:])
        return torch.zeros(query_idx.shape, dtype=torch.bool, device=query_idx.device), torch.zeros(
            z_shape, dtype=values.dtype, device=query_idx.device
        )
    flat_q = query_idx.reshape(-1)
    pos = torch.searchsorted(sorted_idx, flat_q)
    in_bounds = pos < sorted_idx.numel()
    safe_pos = pos.clamp(max=sorted_idx.numel() - 1)
    found = in_bounds & (sorted_idx[safe_pos] == flat_q)
    gathered = values[safe_pos]
    mask_view = found.view(found.shape + (1,) * (values.ndim - 1))
    gathered = torch.where(mask_view, gathered, torch.zeros_like(gathered))
    return found.view(query_idx.shape), gathered.view(*query_idx.shape, *values.shape[1:])


@torch.no_grad()
def _apply_sparse_rows_inplace(
    target: DifferentiableLatticeMemory, delta: SparseDeltaLattice, *, scale: float = 1.0
) -> DifferentiableLatticeMemory:
    """Apply ``SparseDeltaLattice`` strictly on active rows in-place (O(active_slots), <5 MB RAM)."""
    dev = target.level_logits.device
    v_dim = int(target.config.value_dim)
    scale_f = float(scale)
    for lvl, sp in enumerate(delta.levels):
        if sp.indices.numel() == 0:
            continue
        idx = sp.indices.to(dev)
        dm = sp.masses.to(dev).float() * scale_f
        dv = sp.dequantized_val_sums(torch.float32).to(dev) * scale_f
        m_tbl = target.mass_table(lvl)
        v_tbl = target.val_sum_table(lvl)
        sc_tbl = target.val_scale_table(lvl)
        old_m = m_tbl[idx].float()
        raw_v = v_tbl[idx]
        if target.config.is_int4 and sc_tbl is not None:
            old_v = dequantize_int4_rows(raw_v, sc_tbl[idx], v_dim)
        elif target.config.is_int8 and sc_tbl is not None:
            old_v = raw_v.float() * sc_tbl[idx].float().unsqueeze(-1)
        else:
            old_v = raw_v.float()
        new_m = (old_m + dm).clamp(min=0.0)
        new_v = old_v + dv
        m_tbl[idx] = new_m
        if target.config.is_int4:
            q, sc = quantize_int4_rows(new_v)
            v_tbl[idx] = q
            assert sc_tbl is not None
            sc_tbl[idx] = sc
        elif target.config.is_int8:
            q, sc = _quantize_int8_rows(new_v)
            v_tbl[idx] = q
            assert sc_tbl is not None
            sc_tbl[idx] = sc
        else:
            v_tbl[idx] = new_v.to(target.storage_dtype)
    return target


@torch.no_grad()
def _sparse_pushdown_merge(
    mem_a: DifferentiableLatticeMemory,
    mem_b: DifferentiableLatticeMemory,
    *,
    router: SharedSimplexRouter,
    walker: LatticeValueWalker | None = None,
) -> DifferentiableLatticeMemory:
    """Delegate directly to core v4.5 sparse salience-preserving DAG pushdown ``merge_memories``."""
    out = merge_memories(mem_a, mem_b, pushdown=True).to(device="cpu").eval()
    out.router = router
    if walker is not None:
        out.walker = walker
    return out


def _rss_mb() -> float:
    """Return current resident set size in MiB on Linux (fallback to ru_maxrss)."""
    try:
        with open("/proc/self/statm", "r", encoding="utf-8") as f:
            parts = f.read().strip().split()
            if len(parts) >= 2:
                pages = int(parts[1])
                page_size = os.sysconf("SC_PAGE_SIZE")
                return round((pages * page_size) / (1024.0 * 1024.0), 2)
    except Exception:
        pass
    usage = resource.getrusage(resource.RUSAGE_SELF)
    return round(float(usage.ru_maxrss) / 1024.0, 2)


def _stem_word(word: str) -> str:
    w = word.lower()
    if len(w) <= 3:
        return w
    for suffix, repl, min_stem in _STEM_RULES:
        if w.endswith(suffix) and len(w) - len(suffix) >= min_stem:
            return w[: -len(suffix)] + repl
    return w


def _tokenize_for_idf(text: str) -> list[str]:
    """Tokenize text into stemmed content tokens (matching ts-host project-kb semantics)."""
    out: list[str] = []
    for raw in _TOKEN_RE.findall(text or ""):
        split_camel = _CAMEL_RE.sub(r"\1 \2", raw)
        for part in re.split(r"[^a-zA-Z0-9]+", split_camel):
            tok = part.lower().strip()
            if len(tok) < 2 or tok in _STOPWORDS:
                continue
            out.append(_stem_word(tok))
    return out


def _is_valid_scope(scope: Any) -> bool:
    return isinstance(scope, str) and bool(_EXPERIENCE_SCOPE_RE.match(scope))


def _is_broad_scope(scope: str) -> bool:
    return scope == "natlang:global" or scope.startswith("domain:") or scope.startswith("pkg:")


def _entry_matches_mounted_context(
    scope: str,
    *,
    domain: str | None = None,
    active_packages: Sequence[str] | None = None,
) -> bool:
    if scope.startswith("domain:"):
        if not domain:
            return True
        target = scope[len("domain:") :].strip().lower()
        return target == domain.strip().lower()
    if scope.startswith("pkg:"):
        if active_packages is None:
            return True
        pkg_set = {str(p).strip().lower() for p in active_packages if str(p).strip()}
        target = scope[len("pkg:") :].strip().lower()
        return target in pkg_set
    return True


def _normalize_namespace(raw: str | None, domain_root: str | None = None) -> str:
    candidate = (raw or domain_root or "default").strip()
    if not candidate:
        return "default"
    if candidate.startswith("/") or candidate.startswith("./") or candidate.startswith("../"):
        return str(Path(candidate).resolve())
    return candidate


def _resolve_domain_root(namespace: str, domain_root: str | None = None) -> Path | None:
    if domain_root and str(domain_root).strip():
        return Path(str(domain_root).strip()).resolve()
    if namespace.startswith("/"):
        return Path(namespace).resolve()
    return None


def _default_state_path(domain_root: Path | None) -> Path | None:
    if domain_root is None:
        return None
    return domain_root / LATTICE_STATE_RELATIVE_PATH


def _default_store_json_path(domain_root: Path | None) -> Path | None:
    if domain_root is None:
        return None
    return domain_root / STORE_JSON_RELATIVE_PATH


def _compute_entries_digest(entries: Sequence[Mapping[str, Any]]) -> str:
    h = hashlib.sha256()
    for e in sorted(entries, key=lambda x: str(x.get("recordId", ""))):
        h.update(str(e.get("recordId", "")).encode("utf-8"))
        h.update(b"\0")
        h.update(str(e.get("scope", "")).encode("utf-8"))
        h.update(b"\0")
        h.update(str(e.get("text", "")).encode("utf-8"))
        h.update(b"\0")
        h.update(str(e.get("kind", "")).encode("utf-8"))
        h.update(b"\0")
        h.update(f"{float(e.get('weight', 1.0)):.6g}:{float(e.get('observedLift', 0.0)):.6g}".encode("utf-8"))
        h.update(b"\n")
    return h.hexdigest()[:24]


def _normalize_entry(raw: Mapping[str, Any]) -> dict[str, Any] | None:
    scope = str(raw.get("scope", "")).strip()
    text = str(raw.get("text", "")).strip()
    if not _is_valid_scope(scope) or not text:
        return None
    kind = str(raw.get("kind", "repair")).strip()
    if kind not in ("success", "repair", "doc", "guidance"):
        kind = "repair"
    record_id = str(raw.get("recordId") or raw.get("record_id") or "").strip()
    if not record_id:
        digest = hashlib.sha256(f"{scope}\0{kind}\0{text.lower()}".encode("utf-8")).hexdigest()[:12]
        record_id = f"kb_{digest}"
    task_ids = list(
        dict.fromkeys(
            str(x).strip()
            for x in (raw.get("taskIds") or raw.get("task_ids") or [])
            if str(x).strip()
        )
    )
    source_groups = list(
        dict.fromkeys(
            str(x).strip()
            for x in (raw.get("sourceGroups") or raw.get("source_groups") or [])
            if str(x).strip()
        )
    )
    try:
        weight = float(raw.get("weight", 1.0))
        if not math.isfinite(weight) or weight <= 0.0:
            weight = 1.0
    except (TypeError, ValueError):
        weight = 1.0
    try:
        uses = max(0, int(raw.get("uses", 0)))
    except (TypeError, ValueError):
        uses = 0
    try:
        observed_lift = float(raw.get("observedLift", raw.get("observed_lift", 0.0)))
        if not math.isfinite(observed_lift):
            observed_lift = 0.0
    except (TypeError, ValueError):
        observed_lift = 0.0
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    created_at = str(raw.get("createdAt") or raw.get("created_at") or now_iso)
    updated_at = str(raw.get("updatedAt") or raw.get("updated_at") or now_iso)
    entry: dict[str, Any] = {
        "recordId": record_id,
        "scope": scope,
        "kind": kind,
        "text": text,
        "taskIds": task_ids,
        "sourceGroups": source_groups,
        "weight": weight,
        "uses": uses,
        "observedLift": observed_lift,
        "createdAt": created_at,
        "updatedAt": updated_at,
    }
    emb = raw.get("embedding")
    if isinstance(emb, list) and len(emb) >= 8 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in emb):
        entry["embedding"] = [float(v) for v in emb]
    return entry


class HashOrthogonalEmbedder:
    """Fast (<0.5 ms), deterministic CPU text embedder producing unit-L2 vectors.

    Extracts stemmed unigrams, identifier subtokens, word bigrams, and technical
    character 3-4grams, projects via signed feature hashing into ``vocab_buckets``
    followed by a fixed QR-orthogonal projection into ``dim`` (Johnson-Lindenstrauss
    inner-product preservation). Optionally projects external dense vectors if
    supplied by callers or an OpenAI-compatible ``--embedding-url``.
    """

    def __init__(
        self,
        dim: int = 128,
        *,
        vocab_buckets: int = 2048,
        seed: int = DEFAULT_EMBEDDER_SEED,
        embedding_url: str | None = None,
        embedding_model: str = "text-embedding-3-small",
        embedding_api_key: str | None = None,
        embedding_timeout_s: float = 5.0,
        local_embedding_model: str | None = None,
    ) -> None:
        self.dim = int(dim)
        self.vocab_buckets = int(vocab_buckets)
        self.seed = int(seed)
        self.embedding_url = embedding_url.strip() if embedding_url else None
        self.embedding_model = embedding_model
        self.embedding_api_key = embedding_api_key
        self.embedding_timeout_s = float(embedding_timeout_s)
        self._local_model_spec = (local_embedding_model or "").strip() or None
        self._local_tokenizer: Any = None
        self._local_model: Any = None
        self._local_model_name: str | None = None
        self._local_lock = threading.Lock()
        self._local_cache: OrderedDict[str, torch.Tensor] = OrderedDict()
        self._local_cache_cap = 4096
        self._local_load_attempted = False
        if self._local_model_spec and self._local_model_spec.lower() not in ("none", "hash", "off"):
            self._init_local_neural_encoder(self._local_model_spec)

        if self._local_model is not None and self._local_model_name:
            self.backend = f"local_neural:{self._local_model_name}"
            self.is_neural = True
            self.version = f"neural_local_v1_{re.sub(r'[^a-zA-Z0-9._-]+', '_', self._local_model_name)}_d{self.dim}"
        elif self.embedding_url:
            self.backend = f"remote_openai:{self.embedding_model}"
            self.is_neural = True
            self.version = f"neural_remote_v1_{re.sub(r'[^a-zA-Z0-9._-]+', '_', self.embedding_model)}_d{self.dim}"
        else:
            self.backend = "hash_fallback"
            self.is_neural = False
            self.version = f"hash_orth_v1_d{self.dim}_b{self.vocab_buckets}_s{self.seed}"

        gen = torch.Generator(device="cpu").manual_seed(self.seed)
        raw = torch.randn(self.vocab_buckets, self.dim, generator=gen, dtype=torch.float32)
        q, _ = torch.linalg.qr(raw, mode="reduced")
        self._proj: torch.Tensor = q.contiguous()  # (vocab_buckets, dim)
        self._ext_proj_cache: dict[int, torch.Tensor] = {}
        self._ext_lock = threading.Lock()

    @staticmethod
    def _discover_cached_local_embedders() -> list[str]:
        hub = Path.home() / ".cache" / "huggingface" / "hub"
        candidates = (
            ("Qwen/Qwen3-Embedding-0.6B", "models--Qwen--Qwen3-Embedding-0.6B"),
            ("google/embeddinggemma-2", "models--google--embeddinggemma-2"),
            ("perplexity-ai/pplx-embed-v2-late-0.6b", "models--perplexity-ai--pplx-embed-v2-late-0.6b"),
        )
        found: list[str] = []
        for _repo_id, folder in candidates:
            snap_root = hub / folder / "snapshots"
            if snap_root.is_dir():
                snaps = sorted(p for p in snap_root.iterdir() if p.is_dir())
                if snaps:
                    found.append(str(snaps[-1]))
        return found

    def _init_local_neural_encoder(self, spec: str) -> None:
        if self._local_load_attempted:
            return
        self._local_load_attempted = True
        model_paths = self._discover_cached_local_embedders() if spec.lower() == "auto" else [spec]
        if not model_paths:
            return
        try:
            from transformers import AutoModel, AutoTokenizer
        except Exception:
            return
        for model_path in model_paths:
            try:
                tok = AutoTokenizer.from_pretrained(model_path, local_files_only=True, trust_remote_code=True)
                try:
                    mdl = AutoModel.from_pretrained(
                        model_path,
                        local_files_only=True,
                        trust_remote_code=True,
                        dtype=torch.bfloat16,
                    )
                except Exception:
                    mdl = AutoModel.from_pretrained(
                        model_path,
                        local_files_only=True,
                        trust_remote_code=True,
                        dtype=torch.float32,
                    )
                mdl.eval()
                self._local_tokenizer = tok
                self._local_model = mdl
                self._local_model_name = (
                    Path(model_path).parent.parent.name if "snapshots" in str(model_path) else str(model_path)
                )
                return
            except Exception:
                self._local_tokenizer = None
                self._local_model = None
                self._local_model_name = None

    def _try_local_neural_embed(self, texts: Sequence[str]) -> torch.Tensor | None:
        if self._local_model is None or self._local_tokenizer is None or not texts:
            return None
        with self._local_lock:
            out_vecs: list[torch.Tensor | None] = [None] * len(texts)
            uncached_idx: list[int] = []
            uncached_texts: list[str] = []
            for i, txt in enumerate(texts):
                key = txt[:2000]
                cached = self._local_cache.get(key)
                if cached is not None:
                    self._local_cache.move_to_end(key)
                    out_vecs[i] = cached
                else:
                    uncached_idx.append(i)
                    uncached_texts.append(key if key.strip() else " ")
            if uncached_texts:
                try:
                    batch_size = 16
                    for start in range(0, len(uncached_texts), batch_size):
                        chunk_texts = uncached_texts[start : start + batch_size]
                        chunk_idx = uncached_idx[start : start + batch_size]
                        encoded = self._local_tokenizer(
                            chunk_texts,
                            padding=True,
                            truncation=True,
                            max_length=256,
                            return_tensors="pt",
                        )
                        with torch.no_grad():
                            outputs = self._local_model(**encoded)
                            hidden = outputs.last_hidden_state.to(torch.float32)
                            mask = encoded["attention_mask"].unsqueeze(-1).to(torch.float32)
                            pooled = (hidden * mask).sum(dim=1) / mask.sum(dim=1).clamp(min=1.0)
                            projected = self._project_external(pooled)
                        for j, idx in enumerate(chunk_idx):
                            vec = projected[j].detach().cpu()
                            out_vecs[idx] = vec
                            ck = texts[idx][:2000]
                            self._local_cache[ck] = vec
                            while len(self._local_cache) > self._local_cache_cap:
                                self._local_cache.popitem(last=False)
                except Exception:
                    return None
            return torch.stack([v for v in out_vecs if v is not None], dim=0)

    def _project_external(self, vec: torch.Tensor) -> torch.Tensor:
        src_dim = int(vec.shape[-1])
        if src_dim == self.dim:
            return F.normalize(vec.to(torch.float32), dim=-1, eps=1e-8)
        with self._ext_lock:
            proj = self._ext_proj_cache.get(src_dim)
            if proj is None:
                gen = torch.Generator(device="cpu").manual_seed(self.seed ^ (src_dim * 2654435761 & 0xFFFFFFFF))
                if src_dim >= self.dim:
                    q, _ = torch.linalg.qr(torch.randn(src_dim, self.dim, generator=gen), mode="reduced")
                    proj = q.contiguous()
                else:
                    q, _ = torch.linalg.qr(torch.randn(self.dim, src_dim, generator=gen), mode="reduced")
                    proj = q.t().contiguous()
                self._ext_proj_cache[src_dim] = proj
        return F.normalize(vec.to(torch.float32) @ proj, dim=-1, eps=1e-8)

    @staticmethod
    def _hash_feature(feat: str, buckets: int) -> tuple[int, float]:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        val = int.from_bytes(digest, "little")
        bucket = val % buckets
        sign = 1.0 if ((val >> 63) & 1) == 0 else -1.0
        return bucket, sign

    def _featurize_single(self, text: str) -> torch.Tensor:
        counts: dict[str, float] = {}
        raw_tokens = _TOKEN_RE.findall(text or "")
        stems: list[str] = []
        for raw in raw_tokens:
            low = raw.lower()
            if len(low) >= 2 and low not in _STOPWORDS:
                counts[f"r:{low}"] = counts.get(f"r:{low}", 0.0) + 1.0
            split_camel = _CAMEL_RE.sub(r"\1 \2", raw)
            parts = [p.lower() for p in re.split(r"[^a-zA-Z0-9]+", split_camel) if p]
            for part in parts:
                if len(part) < 2 or part in _STOPWORDS:
                    continue
                st = _stem_word(part)
                stems.append(st)
                counts[f"w:{st}"] = counts.get(f"w:{st}", 0.0) + 1.0
                if len(part) >= 4:
                    padded = f"<{part[:18]}>"
                    for i in range(len(padded) - 2):
                        g3 = padded[i : i + 3]
                        counts[f"c3:{g3}"] = counts.get(f"c3:{g3}", 0.0) + 0.35
                    for i in range(len(padded) - 3):
                        g4 = padded[i : i + 4]
                        counts[f"c4:{g4}"] = counts.get(f"c4:{g4}", 0.0) + 0.45

        for i in range(len(stems) - 1):
            bg = f"b:{stems[i]}_{stems[i + 1]}"
            counts[bg] = counts.get(bg, 0.0) + 0.75

        bag = torch.zeros(self.vocab_buckets, dtype=torch.float32)
        if not counts:
            bag[0] = 1.0
            return bag

        buckets = self.vocab_buckets
        for feat, w in counts.items():
            idx, sign = self._hash_feature(feat, buckets)
            tf = 1.0 + math.log(max(w, 1e-6)) if w > 1.0 else w
            bag[idx] += sign * tf
        return bag

    def _try_remote_embed(self, texts: Sequence[str]) -> torch.Tensor | None:
        if not self.embedding_url or not texts:
            return None
        url = self.embedding_url.rstrip("/")
        if not url.endswith("/embeddings"):
            url = f"{url}/embeddings" if url.endswith("/v1") else f"{url}/v1/embeddings"
        payload = json.dumps({"model": self.embedding_model, "input": list(texts)}).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.embedding_api_key:
            headers["Authorization"] = f"Bearer {self.embedding_api_key}"
        req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.embedding_timeout_s) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            rows = sorted(data.get("data", []), key=lambda item: int(item.get("index", 0)))
            if len(rows) != len(texts):
                return None
            mat = torch.tensor([row["embedding"] for row in rows], dtype=torch.float32)
            return self._project_external(mat)
        except Exception:
            return None

    def embed_texts(
        self,
        texts: Sequence[str],
        *,
        precomputed: Sequence[Sequence[float] | None] | None = None,
    ) -> torch.Tensor:
        if not texts:
            return torch.empty((0, self.dim), dtype=torch.float32)
        with torch.no_grad():
            out = torch.empty((len(texts), self.dim), dtype=torch.float32)
            missing_idx: list[int] = []
            for i, text in enumerate(texts):
                ext = precomputed[i] if (precomputed is not None and i < len(precomputed)) else None
                if ext is not None and len(ext) >= 8:
                    out[i] = self._project_external(torch.tensor(ext, dtype=torch.float32))
                else:
                    missing_idx.append(i)
            if missing_idx:
                missing_texts = [texts[i] for i in missing_idx]
                dense = self._try_local_neural_embed(missing_texts)
                if dense is None:
                    dense = self._try_remote_embed(missing_texts)
                if dense is not None:
                    for j, idx in enumerate(missing_idx):
                        out[idx] = dense[j]
                else:
                    bags = torch.stack([self._featurize_single(t) for t in missing_texts], dim=0)
                    vecs = F.normalize(bags @ self._proj, dim=-1, eps=1e-8)
                    for j, idx in enumerate(missing_idx):
                        out[idx] = vecs[j]
            return out

    def embed_scope(self, scope: str) -> torch.Tensor:
        return self.embed_texts([f"scope {scope}"])[0]


_LANG_SIGNAL_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ruby", re.compile(r"\b(?:ruby|rspec|gemfile|rubyEnsureDemo|rubySafeWriter)\b|\.rb\b", re.IGNORECASE)),
    ("cpp", re.compile(r"\b(?:c\+\+|cmake|ctest|g\+\+|clang\+\+|catch2)\b|\.(?:cpp|cc|cxx|hpp)\b", re.IGNORECASE)),
    ("rust", re.compile(r"\b(?:rust|rustc|cargo)\b|\.rs\b", re.IGNORECASE)),
    ("go", re.compile(r"\b(?:golang|go\s+test|go\.mod)\b|\.go\b", re.IGNORECASE)),
    ("java", re.compile(r"\b(?:javac|maven|gradle|junit)\b|\.java\b", re.IGNORECASE)),
    ("python", re.compile(r"\b(?:python|python3|pytest|unittest|pip|def\s+task_func)\b|\.py\b", re.IGNORECASE)),
    ("javascript", re.compile(r"\b(?:javascript|typescript|nodejs|npm\s+test|jest|vitest|package\.json)\b|\.(?:js|mjs|cjs|ts|tsx)\b", re.IGNORECASE)),
)
NEGATIVE_LIFT_SUPPRESS_MIN_USES = 6
NEGATIVE_LIFT_SUPPRESS_THRESHOLD = -0.15


def _has_cross_language_mismatch(query_text: str, entry_text: str) -> bool:
    q_langs = {lang for lang, pat in _LANG_SIGNAL_PATTERNS if pat.search(query_text)}
    if not q_langs or len(q_langs) > 2:
        return False
    e_langs = {lang for lang, pat in _LANG_SIGNAL_PATTERNS if pat.search(entry_text)}
    if not e_langs or len(e_langs) > 2:
        return False
    return q_langs.isdisjoint(e_langs)


def _entry_omega(entry: Mapping[str, Any]) -> float:
    weight = float(entry.get("weight", 1.0))
    uses = int(entry.get("uses", 0))
    lift = float(entry.get("observedLift", 0.0))
    if uses > 0:
        lift_factor = max(0.2, 1.0 + lift * 4.0) if lift < 0.0 else max(0.5, 1.0 + lift * 0.5)
    else:
        lift_factor = 1.0
    return float(min(8.0, max(0.1, weight * lift_factor)))


def _build_idf_scores(
    query: str,
    eligible: Sequence[Mapping[str, Any]],
    *,
    token_cache: dict[str, frozenset[str]] | None = None,
) -> list[float]:
    q_tokens = _tokenize_for_idf(query)
    if not q_tokens or not eligible:
        return [0.0] * len(eligible)
    doc_token_sets: list[frozenset[str]] = []
    df: dict[str, int] = {}
    for entry in eligible:
        rid = str(entry.get("recordId", ""))
        toks = token_cache.get(rid) if (token_cache is not None and rid) else None
        if toks is None:
            toks = frozenset(_tokenize_for_idf(str(entry.get("text", ""))))
            if token_cache is not None and rid:
                token_cache[rid] = toks
        doc_token_sets.append(toks)
        for tok in toks:
            df[tok] = df.get(tok, 0) + 1
    n_docs = len(eligible)

    def _idf(tok: str) -> float:
        if n_docs <= 1:
            return 1.0
        return math.log((n_docs + 1.0) / (df.get(tok, 0) + 1.0)) + 1.0

    q_set = frozenset(q_tokens)
    q_norm_sq = sum(_idf(t) ** 2 for t in q_set)
    if q_norm_sq <= 0.0:
        return [0.0] * len(eligible)
    q_norm = math.sqrt(q_norm_sq)

    scores: list[float] = []
    for d_set in doc_token_sets:
        if not d_set:
            scores.append(0.0)
            continue
        inter = q_set.intersection(d_set)
        if not inter:
            scores.append(0.0)
            continue
        dot = sum(_idf(t) ** 2 for t in inter)
        d_norm = math.sqrt(sum(_idf(t) ** 2 for t in d_set))
        scores.append(dot / max(q_norm * d_norm, 1e-8))
    return scores


def _active_slots(mem: DifferentiableLatticeMemory) -> int:
    return sum(mem.active_slot_counts().values())


@dataclass
class LatticeDomainBank:
    """In-memory Shared Graded Lattice Memory (v4) + KB entry registry for one domain/arena."""

    namespace: str
    domain_root: Path | None
    mem: DifferentiableLatticeMemory
    entries: dict[str, dict[str, Any]] = field(default_factory=dict)
    record_order: list[str] = field(default_factory=list)
    token_sets: dict[str, frozenset[str]] = field(default_factory=dict)
    key_matrix: torch.Tensor = field(default_factory=lambda: torch.empty((0, 128), dtype=torch.float32))
    value_matrix: torch.Tensor = field(default_factory=lambda: torch.empty((0, 128), dtype=torch.float32))
    entries_digest: str = ""
    client_entries_digest: str = ""
    store_json_mtime: float = 0.0
    store_json_size: int = -1
    state_saved_at: float = 0.0
    pinned: bool = False
    ephemeral: bool = False
    total_queries: int = 0
    lattice_hits: int = 0
    total_writes: int = 0
    total_merges: int = 0
    store_resyncs: int = 0
    cumulative_query_ms: float = 0.0
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    last_active_nodes: int = 0
    lock: threading.RLock = field(default_factory=threading.RLock)

    def active_nodes_summary(self) -> dict[str, Any]:
        tel = self.mem.telemetry()
        active_slots = int(tel["active_slots"])
        total_slots = int(tel["total_slots"])
        return {
            "active_nodes": active_slots,
            "active_slots": active_slots,
            "total_slots": total_slots,
            "load_factor": round(active_slots / max(total_slots, 1), 6),
            "active_slots_by_depth": {str(k): int(v) for k, v in tel["active_slots_by_depth"].items()},
            "dtype": str(tel["dtype"]),
        }

    def kb_hit_rate(self) -> float:
        return (self.lattice_hits / self.total_queries) if self.total_queries > 0 else 0.0

    def avg_query_ms(self) -> float:
        return (self.cumulative_query_ms / self.total_queries) if self.total_queries > 0 else 0.0


class LatticeKbSidecarEngine:
    """Thread-safe LRU-bounded engine managing Shared Graded Lattice v4 banks + analytical pushdown merge."""

    def __init__(
        self,
        *,
        config: LatticeConfig | None = None,
        max_banks: int = 32,
        max_ephemeral_banks: int = 6,
        router_seed: int = DEFAULT_ROUTER_SEED,
        merger_seed: int = DEFAULT_MERGER_SEED,
        embedding_url: str | None = None,
        embedding_model: str = "text-embedding-3-small",
        embedding_api_key: str | None = None,
        local_embedding_model: str | None = None,
        causal_outcomes_path: str | Path | None = None,
        torch_threads: int = 1,
    ) -> None:
        torch.set_num_threads(max(1, int(torch_threads)))
        self.started_at = time.time()
        self.max_banks = max(2, int(max_banks))
        self.max_ephemeral_banks = max(1, int(max_ephemeral_banks))
        self.config = config or LatticeConfig(
            key_dim=256,
            value_dim=256,
            simplex_dim=16,
            num_paths=8,
            dyadic_depths=(2, 3, 4, 5, 6, 7),
            alpha=0.05,
            router_temp=0.5,
            router_num_layers=2,
            step_top_k=2,
            dtype="int4",
            seed=int(router_seed),
        )
        self.embedder = HashOrthogonalEmbedder(
            dim=self.config.key_dim,
            embedding_url=embedding_url,
            embedding_model=embedding_model,
            embedding_api_key=embedding_api_key,
            local_embedding_model=local_embedding_model,
        )
        self.causal_outcomes_path: Path | None = (
            Path(causal_outcomes_path).resolve() if causal_outcomes_path else None
        )
        self._causal_outcomes_logged = 0
        self._router_trained = False
        self._router_train_steps = 0
        self._router_eval_vs_bm25: dict[str, Any] | None = None
        self._causal_lock = threading.Lock()

        # Canonical shared SharedSimplexRouter + LatticeValueWalker so all domain/arena lattices
        # share exact algebraic coordinates & neural walker state for merging.
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(int(router_seed))
            self.shared_router = SharedSimplexRouter(self.config).to(device="cpu").eval()
            self.shared_walker = LatticeValueWalker(
                self.config, router_hidden_dim=self.shared_router.hidden_dim
            ).to(device="cpu").eval()
        self.router_fingerprint = self._compute_router_fingerprint(self.shared_router)

        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(int(merger_seed))
            self.residual_merger = ResidualLatticeMerger(
                value_dim=self.config.value_dim,
                num_levels=len(self.config.dyadic_depths),
            ).to(device="cpu").eval()

        self._banks: OrderedDict[str, LatticeDomainBank] = OrderedDict()
        self._ephemeral_banks: OrderedDict[str, LatticeDomainBank] = OrderedDict()
        self._registry_lock = threading.RLock()
        self._global_queries = 0
        self._global_hits = 0
        self._global_writes = 0
        self._global_merges = 0
        self._global_shared_bank_hits = 0
        self._global_store_resyncs = 0

    @staticmethod
    def _compute_router_fingerprint(router: SharedSimplexRouter) -> str:
        h = hashlib.sha256()
        for name, param in sorted(router.state_dict().items()):
            h.update(name.encode("utf-8"))
            h.update(param.detach().cpu().contiguous().numpy().tobytes())
        return h.hexdigest()[:24]

    def _new_memory(self) -> DifferentiableLatticeMemory:
        return (
            DifferentiableLatticeMemory(
                self.config, router=self.shared_router, walker=self.shared_walker
            )
            .to(device="cpu")
            .eval()
        )

    def _all_banks_snapshot(self) -> list[LatticeDomainBank]:
        with self._registry_lock:
            return [*self._banks.values(), *self._ephemeral_banks.values()]

    def _find_bank_by_digest(self, canonical_digest: str) -> LatticeDomainBank | None:
        if not canonical_digest:
            return None
        with self._registry_lock:
            candidates = [*self._banks.values(), *self._ephemeral_banks.values()]
        for bank in candidates:
            if bank.entries_digest == canonical_digest and bank.entries:
                return bank
        return None

    def _evict_one_unpinned_locked(self, mapping: OrderedDict[str, LatticeDomainBank]) -> bool:
        for ns, candidate in list(mapping.items()):
            if not candidate.pinned:
                mapping.pop(ns, None)
                return True
        if mapping:
            mapping.popitem(last=False)
            return True
        return False

    def _get_or_create_bank(
        self,
        namespace: str,
        domain_root: Path | None,
        *,
        ephemeral: bool | None = None,
        pinned: bool = False,
    ) -> LatticeDomainBank:
        is_eph = bool(ephemeral) if ephemeral is not None else (_is_ephemeral_namespace(namespace) and not pinned)
        with self._registry_lock:
            bank = self._banks.get(namespace)
            if bank is not None:
                self._banks.move_to_end(namespace)
                if domain_root is not None and bank.domain_root is None:
                    bank.domain_root = domain_root
                if pinned:
                    bank.pinned = True
                return bank
            eph_bank = self._ephemeral_banks.get(namespace)
            if eph_bank is not None:
                self._ephemeral_banks.move_to_end(namespace)
                if domain_root is not None and eph_bank.domain_root is None:
                    eph_bank.domain_root = domain_root
                return eph_bank

            target_map = self._ephemeral_banks if is_eph else self._banks
            cap = self.max_ephemeral_banks if is_eph else self.max_banks
            while len(target_map) >= cap:
                if not self._evict_one_unpinned_locked(target_map):
                    break
            bank = LatticeDomainBank(
                namespace=namespace,
                domain_root=domain_root,
                mem=self._new_memory(),
                key_matrix=torch.empty((0, self.config.key_dim), dtype=torch.float32),
                value_matrix=torch.empty((0, self.config.value_dim), dtype=torch.float32),
                pinned=pinned,
                ephemeral=is_eph,
            )
            target_map[namespace] = bank
            return bank

    def _embed_entries(self, entries: Sequence[Mapping[str, Any]]) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        if not entries:
            return (
                torch.empty((0, self.config.key_dim), dtype=torch.float32),
                torch.empty((0, self.config.value_dim), dtype=torch.float32),
                torch.empty((0,), dtype=torch.float32),
            )
        texts = [str(e["text"]) for e in entries]
        precomputed = [e.get("embedding") for e in entries]
        keys = self.embedder.embed_texts(texts, precomputed=precomputed)
        # Value vector encodes the entry text + subtle scope anchor so lattice readout separates scopes
        # while maintaining high cosine alignment with query embeddings.
        unique_scopes = list(dict.fromkeys(str(e["scope"]) for e in entries))
        scope_vecs = {s: self.embedder.embed_scope(s) for s in unique_scopes}
        scope_mat = torch.stack([scope_vecs[str(e["scope"])] for e in entries], dim=0)
        values = F.normalize(0.92 * keys + 0.08 * scope_mat, dim=-1, eps=1e-8)
        omegas = torch.tensor([_entry_omega(e) for e in entries], dtype=torch.float32)
        return keys, values, omegas

    def _rebuild_bank_from_entries_locked(self, bank: LatticeDomainBank, entries: Sequence[dict[str, Any]]) -> None:
        bank.mem = self._new_memory()
        bank.entries.clear()
        bank.record_order.clear()
        bank.token_sets.clear()
        if not entries:
            bank.key_matrix = torch.empty((0, self.config.key_dim), dtype=torch.float32)
            bank.value_matrix = torch.empty((0, self.config.value_dim), dtype=torch.float32)
            bank.entries_digest = _compute_entries_digest([])
            bank.updated_at = time.time()
            return
        keys, values, omegas = self._embed_entries(entries)
        with torch.no_grad():
            bank.mem.write(keys, values, weights=omegas)
        for e in entries:
            rid = e["recordId"]
            bank.entries[rid] = e
            bank.record_order.append(rid)
            bank.token_sets[rid] = frozenset(_tokenize_for_idf(e["text"]))
        bank.key_matrix = keys
        bank.value_matrix = values
        bank.entries_digest = _compute_entries_digest(entries)
        bank.client_entries_digest = ""
        now = time.time()
        bank.updated_at = now
        bank.state_saved_at = now

    def _ensure_hydrated_locked(
        self,
        bank: LatticeDomainBank,
        *,
        entries_override: Sequence[Mapping[str, Any]] | None = None,
        entries_digest: str | None = None,
        allow_disk_hydrate: bool = True,
        sync_newer_store_json: bool = True,
    ) -> None:
        # 1. If caller sent explicit entries, compare using the canonical Python entries digest
        #    (never comparing a 64-char TS JSON fingerprint directly against the 24-char Python digest).
        if entries_override is not None:
            normalized = [n for raw in entries_override if (n := _normalize_entry(raw)) is not None]
            canonical_digest = _compute_entries_digest(normalized)
            if canonical_digest != bank.entries_digest or (normalized and not bank.entries):
                self._rebuild_bank_from_entries_locked(bank, normalized)
            if entries_digest:
                bank.client_entries_digest = str(entries_digest)
            return

        # 2. If bank is empty on first access, try loading lattice_state.pt from disk.
        if allow_disk_hydrate and not bank.entries and bank.domain_root is not None:
            state_path = _default_state_path(bank.domain_root)
            if state_path is not None and state_path.is_file():
                try:
                    self._load_state_file_locked(bank, state_path)
                except Exception:
                    pass

        # 3. Check if store.json exists on disk and is newer than the loaded state (or bank still empty).
        #    Uses (mtime, size) + state_saved_at (the persisted timestamp of lattice_state.pt, NOT
        #    load-time wall clock) so stale lattice_state.pt never masks a newer store.json AND
        #    repeated queries with a TS client entries_digest do not thrash disk reads or rebuilds.
        if allow_disk_hydrate and bank.domain_root is not None:
            store_path = _default_store_json_path(bank.domain_root)
            if store_path is not None and store_path.is_file():
                try:
                    st = store_path.stat()
                    mtime = float(st.st_mtime)
                    size = int(st.st_size)
                except OSError:
                    mtime = 0.0
                    size = -1

                disk_changed = (
                    (not bank.entries)
                    or (bank.store_json_size < 0 and mtime > bank.state_saved_at + 1e-6)
                    or (
                        bank.store_json_size >= 0
                        and (abs(mtime - bank.store_json_mtime) > 1e-6 or size != bank.store_json_size)
                    )
                )
                needs_store_sync = (not bank.entries) or (sync_newer_store_json and disk_changed)
                if needs_store_sync:
                    try:
                        raw_store = json.loads(store_path.read_text(encoding="utf-8"))
                        raw_entries = raw_store.get("entries", []) if isinstance(raw_store, dict) else []
                        normalized = [n for raw in raw_entries if (n := _normalize_entry(raw)) is not None]
                        disk_digest = _compute_entries_digest(normalized)
                        if disk_digest != bank.entries_digest or not bank.entries:
                            had_entries = bool(bank.entries)
                            self._rebuild_bank_from_entries_locked(bank, normalized)
                            if had_entries:
                                bank.store_resyncs += 1
                                with self._registry_lock:
                                    self._global_store_resyncs += 1
                        bank.store_json_mtime = mtime
                        bank.store_json_size = size
                        if entries_digest:
                            bank.client_entries_digest = str(entries_digest)
                    except Exception:
                        pass
                else:
                    if bank.store_json_size < 0 and size >= 0:
                        bank.store_json_mtime = mtime
                        bank.store_json_size = size
                    if entries_digest:
                        bank.client_entries_digest = str(entries_digest)

    def _save_state_file_locked(self, bank: LatticeDomainBank, path: Path) -> str:
        path = path.resolve()
        path.parent.mkdir(parents=True, exist_ok=True)
        with torch.no_grad():
            try:
                from natlang_neuralese.serve.lattice_memory import _extract_bank_sparse as _extract_sparse_fn
            except Exception:
                _extract_sparse_fn = extract_sparse_delta
            sparse_payload = _extract_sparse_fn(bank.mem, quantize="bf16").to_payload()
            ordered_entries = [
                {k: v for k, v in bank.entries[rid].items() if k != "embedding"}
                for rid in bank.record_order
                if rid in bank.entries
            ]
            saved_at_ts = time.time()
            payload = {
                "schema": LATTICE_STATE_SCHEMA,
                "lattice_schema": LATTICE_V4_SCHEMA,
                "version": SIDECAR_VERSION,
                "namespace": bank.namespace,
                "router_fingerprint": self.router_fingerprint,
                "embedder_version": self.embedder.version,
                "entries_digest": bank.entries_digest,
                "saved_at": saved_at_ts,
                "config": self.config.to_dict(),
                "level_logits": bank.mem.level_logits.detach().cpu(),
                "sparse_delta": sparse_payload,
                "entries": ordered_entries,
                "key_matrix_fp16": bank.key_matrix.to(torch.float16).cpu(),
                "value_matrix_fp16": bank.value_matrix.to(torch.float16).cpu(),
                "stats": {
                    "total_writes": bank.total_writes,
                    "total_merges": bank.total_merges,
                    "total_queries": bank.total_queries,
                    "lattice_hits": bank.lattice_hits,
                },
            }
        tmp_path = path.parent / f".{path.name}.tmp.{os.getpid()}.{threading.get_ident()}"
        try:
            with open(tmp_path, "wb") as f:
                torch.save(payload, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_path, path)
            bank.state_saved_at = saved_at_ts
        finally:
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
        return str(path)

    def _load_state_file_locked(self, bank: LatticeDomainBank, path: Path) -> dict[str, Any]:
        payload = torch.load(path, map_location="cpu", weights_only=True)
        if not isinstance(payload, dict) or payload.get("schema") != LATTICE_STATE_SCHEMA:
            raise ValueError(f"Unsupported or stale lattice_state schema in {path}: {payload.get('schema') if isinstance(payload, dict) else type(payload).__name__}")
        if payload.get("router_fingerprint") != self.router_fingerprint:
            entries = [n for raw in payload.get("entries", []) if (n := _normalize_entry(raw)) is not None]
            self._rebuild_bank_from_entries_locked(bank, entries)
            return {"loaded_from": str(path), "rebuilt_for_router": True, "entry_count": len(entries)}

        delta = SparseDeltaLattice.from_payload(payload["sparse_delta"], device="cpu")
        mem = self._new_memory()
        with torch.no_grad():
            if isinstance(payload.get("level_logits"), torch.Tensor):
                mem.level_logits.copy_(payload["level_logits"].to(device="cpu"))
            _apply_sparse_rows_inplace(mem, delta, scale=1.0)
        bank.mem = mem
        bank.entries.clear()
        bank.record_order.clear()
        bank.token_sets.clear()
        entries = [n for raw in payload.get("entries", []) if (n := _normalize_entry(raw)) is not None]
        for e in entries:
            bank.entries[e["recordId"]] = e
            bank.record_order.append(e["recordId"])
            bank.token_sets[e["recordId"]] = frozenset(_tokenize_for_idf(e["text"]))
        key_mat = payload.get("key_matrix_fp16")
        val_mat = payload.get("value_matrix_fp16")
        if (
            isinstance(key_mat, torch.Tensor)
            and isinstance(val_mat, torch.Tensor)
            and key_mat.shape == (len(entries), self.config.key_dim)
            and val_mat.shape == (len(entries), self.config.value_dim)
        ):
            bank.key_matrix = key_mat.to(torch.float32)
            bank.value_matrix = val_mat.to(torch.float32)
        else:
            k, v, _ = self._embed_entries(entries)
            bank.key_matrix = k
            bank.value_matrix = v
        bank.entries_digest = str(payload.get("entries_digest") or _compute_entries_digest(entries))
        bank.client_entries_digest = ""
        try:
            file_mtime = float(path.stat().st_mtime)
        except OSError:
            file_mtime = 0.0
        raw_saved_at = payload.get("saved_at")
        if isinstance(raw_saved_at, (int, float)) and math.isfinite(float(raw_saved_at)) and float(raw_saved_at) > 0.0:
            bank.state_saved_at = min(float(raw_saved_at), file_mtime) if file_mtime > 0.0 else float(raw_saved_at)
        else:
            bank.state_saved_at = file_mtime
        bank.store_json_mtime = 0.0
        bank.store_json_size = -1
        stats = payload.get("stats") or {}
        bank.total_writes = int(stats.get("total_writes", bank.total_writes))
        bank.total_merges = int(stats.get("total_merges", bank.total_merges))
        bank.updated_at = time.time()
        return {"loaded_from": str(path), "rebuilt_for_router": False, "entry_count": len(entries)}

    # ------------------------------------------------------------------
    # Public API Operations
    # ------------------------------------------------------------------

    def health(self) -> dict[str, Any]:
        with self._registry_lock:
            persistent_banks = list(self._banks.values())
            ephemeral_banks = list(self._ephemeral_banks.values())
            banks = [*persistent_banks, *ephemeral_banks]
            total_queries = self._global_queries
            total_hits = self._global_hits
            shared_hits = self._global_shared_bank_hits
            store_resyncs = self._global_store_resyncs
        active_nodes_total = 0
        busy_banks = 0
        for bank in banks:
            if bank.lock.acquire(blocking=False):
                try:
                    summary = bank.active_nodes_summary()
                    bank.last_active_nodes = int(summary["active_nodes"])
                    active_nodes_total += bank.last_active_nodes
                finally:
                    bank.lock.release()
            else:
                busy_banks += 1
                active_nodes_total += int(getattr(bank, "last_active_nodes", 0))
        return {
            "ok": True,
            "status": "ok",
            "version": SIDECAR_VERSION,
            "schema": LATTICE_V4_SCHEMA,
            "state_schema": LATTICE_STATE_SCHEMA,
            "dtype": self.config.dtype,
            "key_dim": self.config.key_dim,
            "simplex_dim": self.config.simplex_dim,
            "depths": list(self.config.dyadic_depths),
            "router_num_layers": self.config.router_num_layers,
            "neural_walker": True,
            "scratchpad_dim": self.config.resolved_scratchpad_dim,
            "consecutive_dag": self.config.is_consecutive,
            "pid": os.getpid(),
            "rss_mb": _rss_mb(),
            "loaded_banks": len(banks),
            "persistent_banks": len(persistent_banks),
            "ephemeral_banks": len(ephemeral_banks),
            "busy_banks": busy_banks,
            "max_banks": self.max_banks,
            "max_ephemeral_banks": self.max_ephemeral_banks,
            "active_nodes_total": active_nodes_total,
            "kb_hit_rate": round(total_hits / total_queries, 4) if total_queries > 0 else 0.0,
            "total_queries": total_queries,
            "total_writes": self._global_writes,
            "total_merges": self._global_merges,
            "shared_bank_hits": shared_hits,
            "store_resyncs": store_resyncs,
            "router_fingerprint": self.router_fingerprint,
            "router_trained": self._router_trained,
            "router_train_steps": self._router_train_steps,
            "router_eval_vs_bm25": self._router_eval_vs_bm25,
            "causal_outcomes_logged": self._causal_outcomes_logged,
            "embedder_version": self.embedder.version,
            "embedder_backend": self.embedder.backend,
            "embedder_is_neural": self.embedder.is_neural,
            "uptime_s": round(time.time() - self.started_at, 2),
        }

    def write(self, body: Mapping[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        bank = self._get_or_create_bank(namespace, domain_root)

        replace_all = bool(body.get("replace_all", body.get("replaceAll", False)))
        compact = bool(body.get("compact", True))
        persist = bool(body.get("persist", domain_root is not None or bool(body.get("save_path") or body.get("savePath"))))
        remove_ids = {
            str(x).strip()
            for x in (body.get("remove_ids") or body.get("removeIds") or [])
            if str(x).strip()
        }
        raw_entries = body.get("entries")
        if raw_entries is None and body.get("entry") is not None:
            raw_entries = [body["entry"]]
        raw_entries = raw_entries or []
        incoming = [n for raw in raw_entries if (n := _normalize_entry(raw)) is not None]

        with bank.lock:
            if not replace_all:
                self._ensure_hydrated_locked(bank, allow_disk_hydrate=True)

            if replace_all or remove_ids:
                merged_map: dict[str, dict[str, Any]] = {} if replace_all else dict(bank.entries)
                for rid in remove_ids:
                    merged_map.pop(rid, None)
                for entry in incoming:
                    merged_map[entry["recordId"]] = entry
                self._rebuild_bank_from_entries_locked(bank, list(merged_map.values()))
                written_count = len(incoming)
            elif incoming:
                keys, values, omegas = self._embed_entries(incoming)
                with torch.no_grad():
                    bank.mem.write(keys, values, weights=omegas)

                id_to_idx = {rid: idx for idx, rid in enumerate(bank.record_order)}
                append_keys: list[torch.Tensor] = []
                append_vals: list[torch.Tensor] = []
                for j, entry in enumerate(incoming):
                    rid = entry["recordId"]
                    bank.entries[rid] = entry
                    bank.token_sets[rid] = frozenset(_tokenize_for_idf(entry["text"]))
                    if rid in id_to_idx:
                        idx = id_to_idx[rid]
                        bank.key_matrix[idx] = keys[j]
                        bank.value_matrix[idx] = values[j]
                    else:
                        id_to_idx[rid] = len(bank.record_order)
                        bank.record_order.append(rid)
                        append_keys.append(keys[j])
                        append_vals.append(values[j])
                if append_keys:
                    new_k = torch.stack(append_keys, dim=0)
                    new_v = torch.stack(append_vals, dim=0)
                    bank.key_matrix = torch.cat([bank.key_matrix, new_k], dim=0) if bank.key_matrix.numel() else new_k
                    bank.value_matrix = torch.cat([bank.value_matrix, new_v], dim=0) if bank.value_matrix.numel() else new_v
                bank.entries_digest = _compute_entries_digest([bank.entries[rid] for rid in bank.record_order])
                bank.client_entries_digest = ""
                now_ts = time.time()
                bank.updated_at = now_ts
                bank.state_saved_at = now_ts
                written_count = len(incoming)
            else:
                written_count = 0

            if bank.domain_root is not None:
                store_path = _default_store_json_path(bank.domain_root)
                if store_path is not None and store_path.is_file():
                    try:
                        st = store_path.stat()
                        bank.store_json_mtime = float(st.st_mtime)
                        bank.store_json_size = int(st.st_size)
                    except OSError:
                        pass

            bank.total_writes += written_count
            with self._registry_lock:
                self._global_writes += written_count

            saved_path: str | None = None
            if persist:
                explicit_save = body.get("save_path") or body.get("savePath")
                target_path = Path(str(explicit_save)).resolve() if explicit_save else _default_state_path(bank.domain_root)
                if target_path is not None:
                    saved_path = self._save_state_file_locked(bank, target_path)

            nodes = bank.active_nodes_summary()
            entry_count = len(bank.entries)
            entries_digest = bank.entries_digest

        write_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "ok": True,
            "namespace": namespace,
            "written": written_count,
            "removed": len(remove_ids),
            "entry_count": entry_count,
            "entries_digest": entries_digest,
            "write_ms": write_ms,
            "saved_path": saved_path,
            **nodes,
        }

    def query(self, body: Mapping[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        query_text = str(body.get("query", "")).strip()
        if not query_text:
            raise ValueError("query must be a non-empty string")

        scopes_raw = body.get("scopes")
        scope_set = {str(s).strip() for s in scopes_raw if str(s).strip()} if scopes_raw else None
        domain = body.get("domain")
        active_packages = body.get("activePackages")
        if active_packages is None:
            active_packages = body.get("active_packages")
        repo_sha = body.get("repoSha") or body.get("repo_sha")
        exclude_tasks = {
            str(x).strip()
            for x in (body.get("excludeTasks") or body.get("exclude_tasks") or [])
            if str(x).strip()
        }
        exclude_groups = {
            str(x).strip()
            for x in (body.get("excludeSourceGroups") or body.get("exclude_source_groups") or [])
            if str(x).strip()
        }
        as_of_ts_raw = body.get("as_of_ts", body.get("asOfTs"))
        as_of_ts_val: float | None = None
        if as_of_ts_raw is not None:
            try:
                parsed_as_of = float(as_of_ts_raw)
                if math.isfinite(parsed_as_of):
                    as_of_ts_val = parsed_as_of
            except (TypeError, ValueError):
                as_of_ts_val = None
        top_k = max(1, min(32, int(body.get("topK", body.get("top_k", 6)))))
        min_sim_override = body.get("minSimilarity", body.get("min_similarity"))
        min_sim_override_val = (
            max(0.0, float(min_sim_override))
            if min_sim_override is not None and math.isfinite(float(min_sim_override))
            else None
        )
        entries_override = body.get("entries")
        entries_digest = body.get("entriesDigest") or body.get("entries_digest")
        allow_disk_hydrate = bool(body.get("auto_hydrate", body.get("autoHydrate", True)))
        explicit_ephemeral = body.get("ephemeral")
        is_ephemeral = bool(explicit_ephemeral) if explicit_ephemeral is not None else _is_ephemeral_namespace(namespace)

        # For ephemeral candidate/rollout/eval copies, try content-addressed reuse of an already-loaded
        # bank with the exact same canonical entries_digest so identical copies (e.g. 4 GRPO sibling
        # rollouts or Architect candidate domains) share one lattice read-only with 0 extra RAM and 0 rebuilds.
        shared_bank: LatticeDomainBank | None = None
        if is_ephemeral:
            with self._registry_lock:
                already_loaded = self._ephemeral_banks.get(namespace) or self._banks.get(namespace)
            if already_loaded is None:
                cand_digest = ""
                if entries_override is not None:
                    norm_preview = [n for raw in entries_override if (n := _normalize_entry(raw)) is not None]
                    if norm_preview:
                        cand_digest = _compute_entries_digest(norm_preview)
                elif allow_disk_hydrate and domain_root is not None:
                    store_path = _default_store_json_path(domain_root)
                    if store_path is not None and store_path.is_file():
                        try:
                            raw_store = json.loads(store_path.read_text(encoding="utf-8"))
                            raw_entries = raw_store.get("entries", []) if isinstance(raw_store, dict) else []
                            norm_preview = [n for raw in raw_entries if (n := _normalize_entry(raw)) is not None]
                            if norm_preview:
                                cand_digest = _compute_entries_digest(norm_preview)
                        except Exception:
                            cand_digest = ""
                if cand_digest:
                    shared_bank = self._find_bank_by_digest(cand_digest)

        bank = shared_bank if shared_bank is not None else self._get_or_create_bank(namespace, domain_root, ephemeral=is_ephemeral)
        used_shared_bank = shared_bank is not None
        with bank.lock:
            if not used_shared_bank:
                self._ensure_hydrated_locked(
                    bank,
                    entries_override=entries_override,
                    entries_digest=entries_digest,
                    allow_disk_hydrate=allow_disk_hydrate,
                )

            # 1. Embed query & execute Shared Graded Lattice Memory (v4) read
            q_emb_raw = body.get("queryEmbedding") or body.get("query_embedding")
            q_vec = self.embedder.embed_texts([query_text], precomputed=[q_emb_raw] if q_emb_raw else None)  # (1, D)
            with torch.no_grad():
                ro = bank.mem.read(q_vec, return_details=False)
                lattice_confidence = float(ro.confidence[0].item())
                occupancy = float(ro.occupancy[0].item())
                rec_vec = ro.values[0].float()
                rec_norm = float(rec_vec.norm().item())
                lattice_hit = bool(occupancy > 0.0 and lattice_confidence > 0.0 and rec_norm > 1e-6)
                rec_unit = F.normalize(rec_vec, dim=-1, eps=1e-8) if lattice_hit else q_vec[0]

            # 2. Strict pre-top-k scope & held-out exclusion filtering
            eligible_indices: list[int] = []
            eligible_entries: list[dict[str, Any]] = []
            for idx, rid in enumerate(bank.record_order):
                entry = bank.entries.get(rid)
                if entry is None:
                    continue
                scope = entry["scope"]
                if scope_set is not None:
                    if scope not in scope_set:
                        continue
                else:
                    if not _entry_matches_mounted_context(scope, domain=domain, active_packages=active_packages):
                        continue
                    if repo_sha and scope.startswith("repo:") and scope != f"repo:{repo_sha}":
                        continue
                if exclude_tasks and any(t in exclude_tasks for t in entry["taskIds"]):
                    continue
                if exclude_groups and any(g in exclude_groups for g in entry["sourceGroups"]):
                    continue
                if as_of_ts_val is not None:
                    created_raw = entry.get("createdAt")
                    if created_raw is not None:
                        try:
                            entry_ts = float(created_raw)
                            if math.isfinite(entry_ts) and entry_ts > as_of_ts_val + 1e-6:
                                continue
                        except (TypeError, ValueError):
                            pass
                if (
                    int(entry.get("uses", 0)) >= NEGATIVE_LIFT_SUPPRESS_MIN_USES
                    and float(entry.get("observedLift", 0.0)) <= NEGATIVE_LIFT_SUPPRESS_THRESHOLD
                ):
                    continue
                if _has_cross_language_mismatch(query_text, str(entry.get("text") or "")):
                    continue
                eligible_indices.append(idx)
                eligible_entries.append(entry)

            # 3. Vectorized lattice-readout + direct-embedding + IDF scoring
            scored_hits: list[dict[str, Any]] = []
            if eligible_indices:
                idx_tensor = torch.tensor(eligible_indices, dtype=torch.long)
                with torch.no_grad():
                    elig_vals = bank.value_matrix.index_select(0, idx_tensor)
                    elig_keys = bank.key_matrix.index_select(0, idx_tensor)
                    lattice_cos_vec = torch.clamp(elig_vals @ rec_unit, min=0.0).tolist()
                    embed_cos_vec = torch.clamp(elig_keys @ q_vec[0], min=0.0).tolist()
                idf_vec = _build_idf_scores(query_text, eligible_entries, token_cache=bank.token_sets)

                for i, entry in enumerate(eligible_entries):
                    l_cos = float(lattice_cos_vec[i])
                    e_cos = float(embed_cos_vec[i])
                    idf_s = float(idf_vec[i])
                    direct_sim = max(0.55 * e_cos + 0.45 * idf_s, idf_s)
                    if lattice_hit:
                        # Gate lattice manifold readout by direct query alignment so coarse-cell
                        # neighbors with zero query overlap cannot displace true domain matches,
                        # while lattice-supported entries get strong multi-scale manifold lift.
                        anchor = max(e_cos, idf_s)
                        rel_gate = min(1.0, anchor / 0.18) if anchor > 0.0 else 0.0
                        l_gated = l_cos * rel_gate
                        blended = 0.35 * l_gated + 0.35 * e_cos + 0.30 * idf_s
                        sim = min(1.0, max(blended, direct_sim * (0.85 + 0.25 * l_cos)))
                    else:
                        sim = min(1.0, direct_sim)

                    min_sim = (
                        min_sim_override_val
                        if min_sim_override_val is not None
                        else (DEFAULT_BROAD_SCOPE_MIN_SIMILARITY if _is_broad_scope(entry["scope"]) else 0.0)
                    )
                    if sim < min_sim:
                        continue

                    scope = entry["scope"]
                    scope_boost = (
                        1.15
                        if scope.startswith("fn:")
                        else 1.10
                        if scope.startswith("repo:")
                        else 1.08
                        if scope.startswith("pkg:")
                        else 1.04
                        if scope.startswith("domain:")
                        else 1.0
                    )
                    uses = int(entry.get("uses", 0))
                    obs_lift = float(entry.get("observedLift", 0.0))
                    if uses > 0:
                        lift_boost = max(0.2, 1.0 + obs_lift * 4.0) if obs_lift < 0.0 else max(0.5, 1.0 + obs_lift * 0.25)
                    else:
                        lift_boost = 1.0
                    weight = max(0.05, float(entry.get("weight", 1.0)) * scope_boost * lift_boost)
                    lattice_score = l_cos * (0.5 + 0.5 * lattice_confidence) if lattice_hit else 0.0
                    scored_hits.append(
                        {
                            "recordId": entry["recordId"],
                            "scope": scope,
                            "kind": entry["kind"],
                            "text": entry["text"],
                            "taskIds": list(entry["taskIds"]),
                            "similarity": round(sim, 4),
                            "weight": round(weight, 4),
                            "latticeScore": round(lattice_score, 4),
                            "latticeCosine": round(l_cos, 4),
                            "embedCosine": round(e_cos, 4),
                            "lexicalScore": round(idf_s, 4),
                        }
                    )

                scored_hits.sort(key=lambda h: (-(h["similarity"] * h["weight"]), h["recordId"]))
                scored_hits = scored_hits[:top_k]

            query_ms = (time.perf_counter() - t0) * 1000.0
            bank.total_queries += 1
            if lattice_hit and len(scored_hits) > 0:
                bank.lattice_hits += 1
            bank.cumulative_query_ms += query_ms
            with self._registry_lock:
                self._global_queries += 1
                if lattice_hit and len(scored_hits) > 0:
                    self._global_hits += 1
                if used_shared_bank:
                    self._global_shared_bank_hits += 1

            nodes = bank.active_nodes_summary()
            telemetry = {
                "schema": LATTICE_V4_SCHEMA,
                "kb_hit_rate": round(bank.kb_hit_rate(), 4),
                "lattice_confidence": round(lattice_confidence, 4),
                "occupancy": round(occupancy, 4),
                "lattice_hit": lattice_hit,
                "shared_bank": used_shared_bank,
                "query_ms": round(query_ms, 2),
                "entry_count": len(bank.entries),
                "eligible_count": len(eligible_entries),
                "embedder_backend": self.embedder.backend,
                "embedder_is_neural": self.embedder.is_neural,
                "router_trained": self._router_trained,
                **nodes,
            }

        return {
            "ok": True,
            "namespace": namespace,
            "retrievalMode": "lattice",
            "hits": scored_hits,
            "telemetry": telemetry,
        }

    def record_outcome(self, body: Mapping[str, Any]) -> dict[str, Any]:
        """Apply delayed outcome feedback (e.g. settled trading horizon reward) to retrieved KB entries."""
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        raw_ids = (
            body.get("retrieved_kb_ids")
            or body.get("retrievedKbIds")
            or body.get("record_ids")
            or body.get("recordIds")
            or []
        )
        record_ids = [str(x).strip() for x in raw_ids if str(x).strip()]
        if not record_ids:
            return {"ok": True, "namespace": namespace, "updated": 0}
        raw_reward = body.get("reward")
        passed = body.get("passed")
        if raw_reward is not None and math.isfinite(float(raw_reward)):
            signal = max(-1.0, min(1.0, float(raw_reward)))
        elif passed is not None:
            signal = 0.25 if bool(passed) else -0.25
        else:
            signal = 0.0

        with self._registry_lock:
            bank = self._banks.get(namespace) or self._ephemeral_banks.get(namespace)
        if bank is None:
            bank = self._get_or_create_bank(namespace, domain_root)

        updated = 0
        with bank.lock:
            self._ensure_hydrated_locked(bank, allow_disk_hydrate=True)
            for rid in dict.fromkeys(record_ids):
                entry = bank.entries.get(rid)
                if entry is None:
                    continue
                prev_uses = int(entry.get("uses", 0))
                prev_lift = float(entry.get("observedLift", 0.0))
                new_uses = prev_uses + 1
                alpha = max(0.15, 1.0 / float(new_uses))
                entry["uses"] = new_uses
                entry["observedLift"] = round((1.0 - alpha) * prev_lift + alpha * signal, 6)
                updated += 1
            if updated > 0:
                bank.updated_at = time.time()
                bank.entries_digest = _compute_entries_digest([bank.entries[r] for r in bank.record_order])
        return {
            "ok": True,
            "namespace": namespace,
            "updated": updated,
            "signal": round(signal, 6),
        }

    def record_causal_outcome(self, body: Mapping[str, Any]) -> dict[str, Any]:
        """Record a counterfactual `(query, note, helped/hurt, delta_score)` label for causal KB credit & router training."""
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        query_text = str(body.get("query") or "").strip()
        note_id = str(body.get("note_id") or body.get("noteId") or body.get("record_id") or body.get("recordId") or "").strip()
        if not query_text or not note_id:
            raise ValueError("causal-outcome requires non-empty 'query' and 'note_id'")
        delta_score = float(body.get("delta_score", body.get("deltaScore", 0.0)))
        if not math.isfinite(delta_score):
            delta_score = 0.0
        raw_label = str(body.get("label") or "").strip().lower()
        if raw_label not in ("helped", "hurt", "neutral"):
            raw_label = "helped" if delta_score > 0.01 else ("hurt" if delta_score < -0.01 else "neutral")

        with self._registry_lock:
            bank = self._banks.get(namespace) or self._ephemeral_banks.get(namespace)
        if bank is None:
            bank = self._get_or_create_bank(namespace, domain_root)

        note_text = str(body.get("note_text") or body.get("noteText") or "").strip()
        note_scope = str(body.get("note_scope") or body.get("noteScope") or "").strip()
        updated = 0
        with bank.lock:
            self._ensure_hydrated_locked(bank, allow_disk_hydrate=True)
            entry = bank.entries.get(note_id)
            if entry is not None:
                if not note_text:
                    note_text = str(entry.get("text") or "")
                if not note_scope:
                    note_scope = str(entry.get("scope") or "")
                trials = int(entry.get("causalTrials", 0)) + 1
                helped = int(entry.get("causalHelped", 0)) + (1 if raw_label == "helped" else 0)
                hurt = int(entry.get("causalHurt", 0)) + (1 if raw_label == "hurt" else 0)
                prev_mean = float(entry.get("causalMeanDelta", entry.get("observedLift", 0.0)))
                new_mean = ((prev_mean * (trials - 1)) + delta_score) / float(trials)
                entry["causalTrials"] = trials
                entry["causalHelped"] = helped
                entry["causalHurt"] = hurt
                entry["causalMeanDelta"] = round(new_mean, 6)
                entry["uses"] = max(int(entry.get("uses", 0)) + 1, trials)
                entry["observedLift"] = round(max(-1.0, min(1.0, new_mean)), 6)
                bank.updated_at = time.time()
                bank.entries_digest = _compute_entries_digest([bank.entries[r] for r in bank.record_order])
                updated = 1

        row = {
            "schema": "natlang.causal-note-outcome/1",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "namespace": namespace,
            "query": query_text[:1000],
            "note_id": note_id,
            "note_scope": note_scope,
            "note_text": note_text[:1200],
            "task_id": str(body.get("task_id") or body.get("taskId") or ""),
            "source_group": str(body.get("source_group") or body.get("sourceGroup") or ""),
            "score_with_notes": float(body.get("score_with_notes", body.get("scoreWithNotes", 0.0))),
            "score_without_notes": float(body.get("score_without_notes", body.get("scoreWithoutNotes", 0.0))),
            "delta_score": round(delta_score, 6),
            "label": raw_label,
        }
        target_log = self.causal_outcomes_path
        if target_log is None and domain_root is not None:
            target_log = domain_root / ".natlang" / "kb" / "causal_note_outcomes.jsonl"
        if target_log is not None:
            with self._causal_lock:
                target_log.parent.mkdir(parents=True, exist_ok=True)
                with target_log.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(row, ensure_ascii=False) + "\n")
                self._causal_outcomes_logged += 1
        else:
            with self._causal_lock:
                self._causal_outcomes_logged += 1
        return {
            "ok": True,
            "namespace": namespace,
            "updated": updated,
            "label": raw_label,
            "delta_score": round(delta_score, 6),
            "causal_outcomes_logged": self._causal_outcomes_logged,
            "log_path": str(target_log) if target_log is not None else None,
        }

    def train_router(self, body: Mapping[str, Any]) -> dict[str, Any]:
        """Train SharedSimplexRouter + LatticeValueWalker on causal `(query, note, helped/hurt)` labels and benchmark vs BM25."""
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        steps = max(1, min(200, int(body.get("steps", 30))))
        lr = max(1e-5, min(1e-1, float(body.get("lr", 3e-3))))

        rows: list[dict[str, Any]] = []
        raw_outcomes = body.get("outcomes")
        if isinstance(raw_outcomes, list):
            for item in raw_outcomes:
                if isinstance(item, Mapping):
                    rows.append(dict(item))
        dataset_path_raw = body.get("dataset_path") or body.get("datasetPath")
        candidate_paths: list[Path] = []
        if dataset_path_raw:
            candidate_paths.append(Path(str(dataset_path_raw)).resolve())
        elif domain_root is not None:
            candidate_paths.append(domain_root / ".natlang" / "kb" / "causal_note_outcomes.jsonl")
        elif self.causal_outcomes_path is not None:
            candidate_paths.append(self.causal_outcomes_path)
        elif not rows:
            seen_paths: set[Path] = set()
            for bank in self._all_banks_snapshot():
                if bank.domain_root is not None:
                    p = (bank.domain_root / ".natlang" / "kb" / "causal_note_outcomes.jsonl").resolve()
                    if p not in seen_paths:
                        seen_paths.add(p)
                        candidate_paths.append(p)
        for path in candidate_paths:
            if path.is_file():
                for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        parsed = json.loads(line)
                        if isinstance(parsed, dict):
                            rows.append(parsed)
                    except json.JSONDecodeError:
                        continue

        # Keep informative helped/hurt causal pairs with non-empty query and note text.
        labeled: list[dict[str, Any]] = []
        for r in rows:
            q = str(r.get("query") or "").strip()
            nt = str(r.get("note_text") or r.get("noteText") or "").strip()
            lbl = str(r.get("label") or "").strip().lower()
            delta = float(r.get("delta_score", r.get("deltaScore", 0.0)))
            if not q or not nt:
                continue
            if lbl not in ("helped", "hurt"):
                if delta > 0.01:
                    lbl = "helped"
                elif delta < -0.01:
                    lbl = "hurt"
                else:
                    continue
            labeled.append({
                "query": q,
                "note_id": str(r.get("note_id") or r.get("noteId") or ""),
                "note_text": nt,
                "delta_score": delta,
                "positive": lbl == "helped",
            })

        if len(labeled) < 4:
            return {
                "ok": False,
                "error": f"Need at least 4 helped/hurt causal pairs to train router (found {len(labeled)})",
                "pairs_found": len(labeled),
            }

        # Deterministic 80/20 train/val split by query+note hash.
        train_rows: list[dict[str, Any]] = []
        val_rows: list[dict[str, Any]] = []
        for r in labeled:
            bucket = int(hashlib.sha256(f"{r['query']}|{r['note_text']}".encode("utf-8")).hexdigest()[:8], 16) % 5
            if bucket == 0:
                val_rows.append(r)
            else:
                train_rows.append(r)
        if not val_rows:
            val_rows = train_rows[-max(2, len(train_rows) // 5):]
            train_rows = train_rows[:-len(val_rows)]
        if not train_rows:
            train_rows = list(labeled)

        def _compute_auc(scores: Sequence[float], labels: Sequence[bool]) -> float:
            pos = [s for s, y in zip(scores, labels) if y]
            neg = [s for s, y in zip(scores, labels) if not y]
            if not pos or not neg:
                return 0.5
            wins = 0.0
            for p in pos:
                for n in neg:
                    if p > n:
                        wins += 1.0
                    elif abs(p - n) <= 1e-12:
                        wins += 0.5
            return wins / float(len(pos) * len(neg))

        # Plain BM25/IDF lexical baseline on validation pairs.
        val_entries_fake = [
            {"recordId": f"v{i}", "text": r["note_text"], "scope": "domain:eval"}
            for i, r in enumerate(val_rows)
        ]
        bm25_scores: list[float] = []
        for i, r in enumerate(val_rows):
            s_vec = _build_idf_scores(r["query"], [val_entries_fake[i]])
            bm25_scores.append(float(s_vec[0]) if s_vec else 0.0)
        val_labels = [bool(r["positive"]) for r in val_rows]
        bm25_val_auc = _compute_auc(bm25_scores, val_labels)

        # Embed train + val queries and notes.
        tr_q = self.embedder.embed_texts([r["query"] for r in train_rows])
        tr_n = self.embedder.embed_texts([r["note_text"] for r in train_rows])
        tr_y = torch.tensor([1.0 if r["positive"] else -1.0 for r in train_rows], dtype=torch.float32)
        va_q = self.embedder.embed_texts([r["query"] for r in val_rows])
        va_n = self.embedder.embed_texts([r["note_text"] for r in val_rows])

        # Build a scratch memory populated with the positive training notes so router/walker learn to
        # route helpful queries toward helpful note payloads and suppress harmful ones.
        pos_mask = tr_y > 0
        if not bool(pos_mask.any()):
            return {"ok": False, "error": "Need at least 1 'helped' pair to train router", "pairs_found": len(labeled)}

        train_mem = self._new_memory()
        with torch.no_grad():
            train_mem.write(tr_n[pos_mask], tr_n[pos_mask])

        def _eval_lattice_val() -> tuple[float, float]:
            self.shared_router.eval()
            self.shared_walker.eval()
            with torch.no_grad():
                ro = train_mem.read(va_q, return_details=False)
                pred = F.normalize(ro.values.float(), dim=-1, eps=1e-8)
                sims = (pred * va_n).sum(dim=-1).tolist()
            auc = _compute_auc(sims, val_labels)
            pos_mean = sum(s for s, y in zip(sims, val_labels) if y) / max(1, sum(1 for y in val_labels if y))
            neg_mean = sum(s for s, y in zip(sims, val_labels) if not y) / max(1, sum(1 for y in val_labels if not y))
            return auc, float(pos_mean - neg_mean)

        pre_val_auc, pre_gap = _eval_lattice_val()

        # Snapshot pre-training weights so we can roll back strictly if held-out validation regresses.
        pre_router_sd = {k: v.detach().clone() for k, v in self.shared_router.state_dict().items()}
        pre_walker_sd = {k: v.detach().clone() for k, v in self.shared_walker.state_dict().items()}
        prox_lambda = max(0.0, float(body.get("prox_lambda", 0.05)))
        force_accept = bool(body.get("force_accept", body.get("forceAccept", False)))
        ref_params = [p.detach().clone() for p in list(self.shared_router.parameters()) + list(self.shared_walker.parameters())]

        params = list(self.shared_router.parameters()) + list(self.shared_walker.parameters())
        opt = torch.optim.AdamW(params, lr=lr, weight_decay=1e-3)
        final_loss = 0.0
        best_val_auc = pre_val_auc
        best_gap = pre_gap
        best_router_sd = pre_router_sd
        best_walker_sd = pre_walker_sd
        eval_every = max(1, min(5, steps // 4 if steps >= 4 else 1))

        for step_idx in range(1, steps + 1):
            # Keep write coordinates in sync with updated router weights to prevent write/read drift.
            self.shared_router.eval()
            with torch.no_grad():
                train_mem = self._new_memory()
                train_mem.write(tr_n[pos_mask], tr_n[pos_mask])
            self.shared_router.train()
            self.shared_walker.train()
            opt.zero_grad(set_to_none=True)
            ro = train_mem.read(tr_q, return_details=False)
            pred = F.normalize(ro.values.float(), dim=-1, eps=1e-8)
            cos = (pred * tr_n).sum(dim=-1)
            # Push helped pairs toward +1.0 and hurt pairs below 0.0 with margin + proximal L2 anchor.
            pos_loss = F.relu(0.85 - cos[pos_mask]).mean()
            neg_mask = ~pos_mask
            neg_loss = F.relu(cos[neg_mask] - 0.10).mean() if bool(neg_mask.any()) else torch.tensor(0.0)
            prox_loss = torch.tensor(0.0)
            if prox_lambda > 0.0:
                prox_loss = sum(((p - ref) ** 2).mean() for p, ref in zip(params, ref_params)) / max(1, len(params))
            loss = pos_loss + neg_loss + prox_lambda * prox_loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            final_loss = float(loss.detach().item())

            if step_idx % eval_every == 0 or step_idx == steps:
                self.shared_router.eval()
                self.shared_walker.eval()
                with torch.no_grad():
                    train_mem = self._new_memory()
                    train_mem.write(tr_n[pos_mask], tr_n[pos_mask])
                cand_auc, cand_gap = _eval_lattice_val()
                if (cand_auc > best_val_auc + 1e-6) or (abs(cand_auc - best_val_auc) <= 1e-6 and cand_gap > best_gap + 1e-4):
                    best_val_auc = cand_auc
                    best_gap = cand_gap
                    best_router_sd = {k: v.detach().clone() for k, v in self.shared_router.state_dict().items()}
                    best_walker_sd = {k: v.detach().clone() for k, v in self.shared_walker.state_dict().items()}

        improved = (best_val_auc > pre_val_auc + 1e-6) or (
            abs(best_val_auc - pre_val_auc) <= 1e-6 and best_gap > pre_gap + 1e-4
        )
        accepted = bool(improved or force_accept)
        if accepted:
            self.shared_router.load_state_dict(best_router_sd)
            self.shared_walker.load_state_dict(best_walker_sd)
            post_val_auc, post_gap = best_val_auc, best_gap
        else:
            self.shared_router.load_state_dict(pre_router_sd)
            self.shared_walker.load_state_dict(pre_walker_sd)
            post_val_auc, post_gap = pre_val_auc, pre_gap

        self.shared_router.eval()
        self.shared_walker.eval()

        eval_report = {
            "train_pairs": len(train_rows),
            "val_pairs": len(val_rows),
            "pre_train_val_auc": round(pre_val_auc, 4),
            "post_train_val_auc": round(post_val_auc, 4),
            "bm25_val_auc": round(bm25_val_auc, 4),
            "pre_train_helped_minus_hurt": round(pre_gap, 4),
            "post_train_helped_minus_hurt": round(post_gap, 4),
            "lattice_beats_bm25": bool(post_val_auc >= bm25_val_auc),
            "accepted": accepted,
            "rolled_back": not accepted,
            "final_loss": round(final_loss, 6),
        }
        self._router_eval_vs_bm25 = eval_report

        rebuilt_banks = 0
        if accepted:
            self.router_fingerprint = self._compute_router_fingerprint(self.shared_router)
            self._router_trained = True
            self._router_train_steps += steps
            # Re-index loaded banks under the updated router coordinates so subsequent reads match.
            for b in self._all_banks_snapshot():
                with b.lock:
                    if b.entries:
                        self._rebuild_bank_from_entries_locked(b, [b.entries[rid] for rid in b.record_order])
                        rebuilt_banks += 1

        return {
            "ok": True,
            "namespace": namespace,
            "accepted": accepted,
            "rolled_back": not accepted,
            "router_trained": self._router_trained,
            "router_train_steps": self._router_train_steps,
            "router_fingerprint": self.router_fingerprint,
            "rebuilt_banks": rebuilt_banks,
            "eval_vs_bm25": eval_report,
        }

    def merge(self, body: Mapping[str, Any]) -> dict[str, Any]:
        """Merge 1+ source arena lattices into target via analytical dyadic pushdown (or residual/mass_weighted)."""
        t0 = time.perf_counter()
        target_raw = body.get("target") or body.get("target_root") or body.get("targetRoot") or body.get("namespace")
        if not target_raw:
            raise ValueError("merge requires 'target' (target domain root or namespace)")
        sources_raw = body.get("sources") or body.get("source_roots") or body.get("sourceRoots")
        if not sources_raw and body.get("source"):
            sources_raw = [body["source"]]
        if not sources_raw or not isinstance(sources_raw, list):
            raise ValueError("merge requires non-empty 'sources' list (or 'source')")

        raw_mode = str(body.get("merge_mode") or body.get("mergeMode") or "pushdown").strip().lower()
        merge_mode = "pushdown" if raw_mode == "vcycle" else raw_mode
        if merge_mode not in ("pushdown", "residual", "mass_weighted"):
            raise ValueError(f"Unsupported merge_mode={raw_mode!r}; use 'pushdown', 'residual', or 'mass_weighted'")

        exclude_tasks = {
            str(x).strip()
            for x in (body.get("excludeTasks") or body.get("exclude_tasks") or [])
            if str(x).strip()
        }
        exclude_groups = {
            str(x).strip()
            for x in (body.get("excludeSourceGroups") or body.get("exclude_source_groups") or [])
            if str(x).strip()
        }
        target_entries_override = body.get("target_entries") or body.get("targetEntries")
        source_entries_map = body.get("source_entries_map") or body.get("sourceEntriesMap") or {}
        persist = bool(body.get("persist", True))

        target_ns = _normalize_namespace(str(target_raw), str(target_raw) if str(target_raw).startswith("/") else None)
        target_root = _resolve_domain_root(target_ns, str(target_raw) if str(target_raw).startswith("/") else None)
        target_bank = self._get_or_create_bank(target_ns, target_root)

        source_specs: list[tuple[str, str, LatticeDomainBank]] = []
        for raw_src in sources_raw:
            src_str = str(raw_src).strip()
            if not src_str:
                continue
            src_ns = _normalize_namespace(src_str, src_str if src_str.startswith("/") else None)
            src_root = _resolve_domain_root(src_ns, src_str if src_str.startswith("/") else None)
            if src_ns == target_ns:
                continue
            source_specs.append((src_str, src_ns, self._get_or_create_bank(src_ns, src_root)))

        if not source_specs:
            raise ValueError("merge requires at least one source distinct from target")

        # Snapshot source memories and entries under each source lock before taking target lock.
        source_snapshots: list[tuple[str, DifferentiableLatticeMemory, list[dict[str, Any]], int]] = []
        for orig_key, src_ns, src_bank in source_specs:
            with src_bank.lock:
                src_override = source_entries_map.get(orig_key) or source_entries_map.get(src_ns)
                self._ensure_hydrated_locked(
                    src_bank,
                    entries_override=src_override,
                    allow_disk_hydrate=True,
                    sync_newer_store_json=False,
                )
                src_mem = src_bank.mem.clone_detached()
                src_mem.router = self.shared_router
                src_mem.walker = self.shared_walker
                src_entries = [dict(src_bank.entries[rid]) for rid in src_bank.record_order if rid in src_bank.entries]
                source_snapshots.append((src_ns, src_mem, src_entries, _active_slots(src_mem)))

        per_merge_diags: list[dict[str, Any]] = []
        entries_added = 0
        entries_updated = 0
        skipped_excluded = 0

        with target_bank.lock:
            self._ensure_hydrated_locked(
                target_bank,
                entries_override=target_entries_override,
                allow_disk_hydrate=True,
                sync_newer_store_json=False,
            )
            with torch.no_grad():
                acc_mem = target_bank.mem.clone_detached()
                acc_mem.router = self.shared_router
                acc_mem.walker = self.shared_walker
                acc_slots_before = _active_slots(acc_mem)
                acc_slots = acc_slots_before
                pushed_levels = max(0, acc_mem.num_levels - 1) if merge_mode != "mass_weighted" else 0

                for src_ns, src_mem, src_entries, src_slots in source_snapshots:
                    if src_slots == 0:
                        per_merge_diags.append(
                            {
                                "source": src_ns,
                                "skipped_empty_lattice": True,
                                "active_slots_a": acc_slots,
                                "active_slots_b": 0,
                                "active_slots_merged": acc_slots,
                                "pushed_levels": 0,
                            }
                        )
                    elif acc_slots == 0:
                        acc_mem = src_mem.clone_detached()
                        acc_mem.router = self.shared_router
                        acc_mem.walker = self.shared_walker
                        acc_slots = src_slots
                        per_merge_diags.append(
                            {
                                "source": src_ns,
                                "adopted_into_empty_target": True,
                                "active_slots_a": 0,
                                "active_slots_b": src_slots,
                                "active_slots_merged": acc_slots,
                                "pushed_levels": 0,
                            }
                        )
                    else:
                        slots_a = acc_slots
                        if merge_mode == "residual":
                            acc_mem = self.residual_merger.merge(acc_mem, src_mem)
                        elif merge_mode == "mass_weighted":
                            acc_mem = merge_mass_weighted(acc_mem, src_mem)
                        else:
                            acc_mem = _sparse_pushdown_merge(
                                acc_mem, src_mem, router=self.shared_router, walker=self.shared_walker
                            )
                        acc_mem.router = self.shared_router
                        acc_mem.walker = self.shared_walker
                        acc_slots = _active_slots(acc_mem)
                        per_merge_diags.append(
                            {
                                "source": src_ns,
                                "active_slots_a": slots_a,
                                "active_slots_b": src_slots,
                                "active_slots_merged": acc_slots,
                                "pushed_levels": pushed_levels,
                            }
                        )

                    # Merge entry metadata registry with exclusion hygiene & dedup
                    norm_index = {
                        (e["scope"], re.sub(r"\s+", " ", e["text"]).strip().lower()): rid
                        for rid, e in target_bank.entries.items()
                    }
                    new_entries_to_embed: list[dict[str, Any]] = []
                    updated_rids: list[str] = []
                    for raw_e in src_entries:
                        if exclude_tasks and any(t in exclude_tasks for t in raw_e["taskIds"]):
                            skipped_excluded += 1
                            continue
                        if exclude_groups and any(g in exclude_groups for g in raw_e["sourceGroups"]):
                            skipped_excluded += 1
                            continue
                        norm_k = (raw_e["scope"], re.sub(r"\s+", " ", raw_e["text"]).strip().lower())
                        existing_rid = (
                            raw_e["recordId"]
                            if raw_e["recordId"] in target_bank.entries
                            and target_bank.entries[raw_e["recordId"]]["scope"] == raw_e["scope"]
                            else norm_index.get(norm_k)
                        )
                        if existing_rid is not None:
                            prev = target_bank.entries[existing_rid]
                            merged_tasks = list(dict.fromkeys([*prev["taskIds"], *raw_e["taskIds"]]))
                            merged_groups = list(dict.fromkeys([*prev["sourceGroups"], *raw_e["sourceGroups"]]))
                            raw_newer = str(raw_e.get("updatedAt", "")) > str(prev.get("updatedAt", ""))
                            next_text = raw_e["text"] if (len(raw_e["text"]) > len(prev["text"]) and raw_newer) else prev["text"]
                            next_weight = max(float(prev["weight"]), float(raw_e["weight"]))
                            next_uses = max(int(prev["uses"]), int(raw_e["uses"]))
                            next_lift = (
                                float(raw_e["observedLift"])
                                if (int(raw_e["uses"]) > int(prev["uses"]) or (int(raw_e["uses"]) == int(prev["uses"]) and raw_newer))
                                else float(prev["observedLift"])
                            )
                            changed = (
                                len(merged_tasks) != len(prev["taskIds"])
                                or len(merged_groups) != len(prev["sourceGroups"])
                                or next_text != prev["text"]
                                or next_weight != float(prev["weight"])
                                or next_uses != int(prev["uses"])
                                or next_lift != float(prev["observedLift"])
                            )
                            if changed:
                                text_changed = next_text != prev["text"]
                                target_bank.entries[existing_rid] = {
                                    **prev,
                                    "text": next_text,
                                    "taskIds": merged_tasks,
                                    "sourceGroups": merged_groups,
                                    "weight": next_weight,
                                    "uses": next_uses,
                                    "observedLift": next_lift,
                                    "updatedAt": raw_e["updatedAt"] if raw_newer else prev["updatedAt"],
                                }
                                if text_changed:
                                    updated_rids.append(existing_rid)
                                    target_bank.token_sets[existing_rid] = frozenset(_tokenize_for_idf(next_text))
                                entries_updated += 1
                        else:
                            rid = raw_e["recordId"]
                            target_bank.entries[rid] = dict(raw_e)
                            target_bank.token_sets[rid] = frozenset(_tokenize_for_idf(raw_e["text"]))
                            norm_index[norm_k] = rid
                            new_entries_to_embed.append(target_bank.entries[rid])
                            entries_added += 1

                    # Update key/value matrices for newly added or text-updated entries
                    if updated_rids:
                        id_to_idx = {rid: idx for idx, rid in enumerate(target_bank.record_order)}
                        upd_entries = [target_bank.entries[rid] for rid in updated_rids]
                        uk, uv, _ = self._embed_entries(upd_entries)
                        for j, rid in enumerate(updated_rids):
                            idx = id_to_idx[rid]
                            target_bank.key_matrix[idx] = uk[j]
                            target_bank.value_matrix[idx] = uv[j]
                    if new_entries_to_embed:
                        nk, nv, _ = self._embed_entries(new_entries_to_embed)
                        for e in new_entries_to_embed:
                            target_bank.record_order.append(e["recordId"])
                        target_bank.key_matrix = (
                            torch.cat([target_bank.key_matrix, nk], dim=0) if target_bank.key_matrix.numel() else nk
                        )
                        target_bank.value_matrix = (
                            torch.cat([target_bank.value_matrix, nv], dim=0) if target_bank.value_matrix.numel() else nv
                        )

                # Commit merged v4 DifferentiableLatticeMemory directly into target!
                target_bank.mem = acc_mem

            target_bank.entries_digest = _compute_entries_digest(
                [target_bank.entries[rid] for rid in target_bank.record_order]
            )
            target_bank.client_entries_digest = ""
            target_bank.total_merges += len(source_snapshots)
            now_ts = time.time()
            target_bank.updated_at = now_ts
            target_bank.state_saved_at = now_ts
            if target_bank.domain_root is not None:
                store_path = _default_store_json_path(target_bank.domain_root)
                if store_path is not None and store_path.is_file():
                    try:
                        st = store_path.stat()
                        target_bank.store_json_mtime = float(st.st_mtime)
                        target_bank.store_json_size = int(st.st_size)
                    except OSError:
                        pass
            with self._registry_lock:
                self._global_merges += len(source_snapshots)

            saved_path: str | None = None
            if persist:
                explicit_save = body.get("save_path") or body.get("savePath")
                target_path = Path(str(explicit_save)).resolve() if explicit_save else _default_state_path(target_bank.domain_root)
                if target_path is not None:
                    saved_path = self._save_state_file_locked(target_bank, target_path)

            nodes = target_bank.active_nodes_summary()
            entry_count = len(target_bank.entries)

        merge_diag = {
            "active_slots_before": acc_slots_before,
            "active_slots_after": nodes["active_slots"],
            "total_slots": nodes["total_slots"],
            "pushed_levels": pushed_levels,
            "sources_merged": len(source_snapshots),
            "merge_mode": merge_mode,
        }
        merge_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "ok": True,
            "target": target_ns,
            "sources_merged": [s[0] for s in source_snapshots],
            "merge_mode": merge_mode,
            "entries_added": entries_added,
            "entries_updated": entries_updated,
            "skipped_excluded": skipped_excluded,
            "entry_count": entry_count,
            "merge_ms": merge_ms,
            "saved_path": saved_path,
            "merge_diagnostics": merge_diag,
            "per_merge_diagnostics": per_merge_diags,
            **nodes,
        }

    def save(self, body: Mapping[str, Any]) -> dict[str, Any]:
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        explicit_path = body.get("path") or body.get("save_path") or body.get("savePath")
        target_path = Path(str(explicit_path)).resolve() if explicit_path else _default_state_path(domain_root)
        if target_path is None:
            raise ValueError("save requires 'path' or a filesystem 'domain_root'/'namespace'")
        bank = self._get_or_create_bank(namespace, domain_root)
        with bank.lock:
            saved_path = self._save_state_file_locked(bank, target_path)
            size_bytes = os.path.getsize(saved_path)
            nodes = bank.active_nodes_summary()
            entry_count = len(bank.entries)
        return {
            "ok": True,
            "namespace": namespace,
            "saved_path": saved_path,
            "size_bytes": size_bytes,
            "entry_count": entry_count,
            **nodes,
        }

    def load(self, body: Mapping[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        domain_root_raw = body.get("domain_root") or body.get("domainRoot") or body.get("project_root") or body.get("projectRoot")
        namespace = _normalize_namespace(body.get("namespace"), domain_root_raw)
        domain_root = _resolve_domain_root(namespace, domain_root_raw)
        explicit_path = body.get("path") or body.get("state_path") or body.get("statePath")
        state_path = Path(str(explicit_path)).resolve() if explicit_path else _default_state_path(domain_root)
        hydrate_store_json = bool(body.get("hydrate_store_json", body.get("hydrateStoreJson", True)))
        persist_if_hydrated = bool(body.get("persist_if_hydrated", body.get("persistIfHydrated", False)))
        pin_bank = bool(body.get("pin", False))

        bank = self._get_or_create_bank(namespace, domain_root, pinned=pin_bank)
        loaded_from: str | None = None
        hydrated_from_store = False
        rebuilt_for_router = False
        rebuilt_from_v3 = False
        with bank.lock:
            loaded_state = False
            if state_path is not None and state_path.is_file():
                try:
                    info = self._load_state_file_locked(bank, state_path)
                    loaded_from = info["loaded_from"]
                    rebuilt_for_router = bool(info["rebuilt_for_router"])
                    loaded_state = True
                    # If store.json on disk is newer than the loaded lattice_state.pt, resync automatically.
                    if hydrate_store_json and domain_root is not None:
                        self._ensure_hydrated_locked(bank, allow_disk_hydrate=True, sync_newer_store_json=True)
                except Exception:
                    # Gracefully ignore stale/incompatible v3 lattice_state.pt files and rebuild from store.json!
                    rebuilt_from_v3 = True
                    loaded_state = False
            if not loaded_state:
                if hydrate_store_json and domain_root is not None:
                    store_path = _default_store_json_path(domain_root)
                    if store_path is None or not store_path.is_file():
                        raise FileNotFoundError(f"Neither valid v4 {state_path} nor {store_path} exists")
                    raw_store = json.loads(store_path.read_text(encoding="utf-8"))
                    raw_entries = raw_store.get("entries", []) if isinstance(raw_store, dict) else []
                    normalized = [n for raw in raw_entries if (n := _normalize_entry(raw)) is not None]
                    self._rebuild_bank_from_entries_locked(bank, normalized)
                    st = store_path.stat()
                    bank.store_json_mtime = float(st.st_mtime)
                    bank.store_json_size = int(st.st_size)
                    loaded_from = str(store_path)
                    hydrated_from_store = True
                    if persist_if_hydrated and state_path is not None:
                        self._save_state_file_locked(bank, state_path)
                else:
                    raise FileNotFoundError(f"Lattice v4 state file not found or unreadable: {state_path}")
            nodes = bank.active_nodes_summary()
            entry_count = len(bank.entries)
            entries_digest = bank.entries_digest

        return {
            "ok": True,
            "namespace": namespace,
            "loaded_from": loaded_from,
            "hydrated_from_store": hydrated_from_store,
            "rebuilt_for_router": rebuilt_for_router,
            "rebuilt_from_v3": rebuilt_from_v3,
            "entry_count": entry_count,
            "entries_digest": entries_digest,
            "load_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            **nodes,
        }

    def stats(self, namespace: str | None = None) -> dict[str, Any]:
        if namespace:
            norm_ns = _normalize_namespace(namespace, namespace if namespace.startswith("/") else None)
            with self._registry_lock:
                bank = self._banks.get(norm_ns) or self._ephemeral_banks.get(norm_ns)
            if bank is None:
                return {"ok": True, "namespace": norm_ns, "loaded": False}
            with bank.lock:
                fp = compute_lattice_footprint(bank.mem)
                nodes = bank.active_nodes_summary()
                return {
                    "ok": True,
                    "namespace": norm_ns,
                    "loaded": True,
                    "pinned": bank.pinned,
                    "ephemeral": bank.ephemeral,
                    "entry_count": len(bank.entries),
                    "entries_digest": bank.entries_digest,
                    "kb_hit_rate": round(bank.kb_hit_rate(), 4),
                    "avg_query_ms": round(bank.avg_query_ms(), 2),
                    "total_queries": bank.total_queries,
                    "lattice_hits": bank.lattice_hits,
                    "total_writes": bank.total_writes,
                    "total_merges": bank.total_merges,
                    "store_resyncs": bank.store_resyncs,
                    "byte_accounting": {
                        "dense_bytes": int(fp.dense_bytes),
                        "sparse_bytes": int(fp.sparse_bytes),
                        "total_bytes": int(fp.dense_bytes),
                        "total_megabytes": round(float(fp.dense_bytes) / (1024.0 * 1024.0), 3),
                        "sparsity": round(float(fp.sparsity), 6),
                        "num_records": len(bank.entries),
                    },
                    **nodes,
                }

        with self._registry_lock:
            items = [*self._banks.items(), *self._ephemeral_banks.items()]
            persistent_count = len(self._banks)
            ephemeral_count = len(self._ephemeral_banks)
            shared_hits = self._global_shared_bank_hits
            store_resyncs = self._global_store_resyncs
        banks_summary: dict[str, Any] = {}
        active_nodes_total = 0
        busy_banks = 0
        for ns, bank in items:
            if bank.lock.acquire(blocking=False):
                try:
                    nodes = bank.active_nodes_summary()
                    bank.last_active_nodes = int(nodes["active_nodes"])
                    active_nodes_total += bank.last_active_nodes
                    banks_summary[ns] = {
                        "pinned": bank.pinned,
                        "ephemeral": bank.ephemeral,
                        "busy": False,
                        "entry_count": len(bank.entries),
                        "kb_hit_rate": round(bank.kb_hit_rate(), 4),
                        "avg_query_ms": round(bank.avg_query_ms(), 2),
                        "total_queries": bank.total_queries,
                        "total_writes": bank.total_writes,
                        "total_merges": bank.total_merges,
                        "store_resyncs": bank.store_resyncs,
                        **nodes,
                    }
                finally:
                    bank.lock.release()
            else:
                busy_banks += 1
                cached_nodes = int(getattr(bank, "last_active_nodes", 0))
                active_nodes_total += cached_nodes
                banks_summary[ns] = {
                    "pinned": bank.pinned,
                    "ephemeral": bank.ephemeral,
                    "busy": True,
                    "entry_count": len(bank.entries),
                    "kb_hit_rate": round(bank.kb_hit_rate(), 4),
                    "avg_query_ms": round(bank.avg_query_ms(), 2),
                    "total_queries": bank.total_queries,
                    "total_writes": bank.total_writes,
                    "total_merges": bank.total_merges,
                    "store_resyncs": bank.store_resyncs,
                    "active_nodes": cached_nodes,
                }
        return {
            "ok": True,
            "schema": LATTICE_V4_SCHEMA,
            "rss_mb": _rss_mb(),
            "loaded_banks": len(banks_summary),
            "persistent_banks": persistent_count,
            "ephemeral_banks": ephemeral_count,
            "busy_banks": busy_banks,
            "max_banks": self.max_banks,
            "max_ephemeral_banks": self.max_ephemeral_banks,
            "active_nodes_total": active_nodes_total,
            "kb_hit_rate": round(self._global_hits / self._global_queries, 4) if self._global_queries > 0 else 0.0,
            "total_queries": self._global_queries,
            "total_writes": self._global_writes,
            "total_merges": self._global_merges,
            "shared_bank_hits": shared_hits,
            "store_resyncs": store_resyncs,
            "banks": banks_summary,
        }


class LatticeKbHttpServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address: tuple[str, int], engine: LatticeKbSidecarEngine) -> None:
        self.engine = engine
        super().__init__(server_address, _LatticeKbRequestHandler)


class _LatticeKbRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep stdout clean unless NATLANG_LATTICE_KB_VERBOSE=1
        if os.environ.get("NATLANG_LATTICE_KB_VERBOSE") == "1":
            sys.stderr.write(f"[lattice-kb] {self.address_string()} - {format % args}\n")

    def _send_json(self, status: int, payload: Mapping[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def _read_json_body(self) -> dict[str, Any]:
        length_str = self.headers.get("Content-Length", "0")
        try:
            length = int(length_str)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header") from exc
        if length < 0 or length > 64 * 1024 * 1024:
            raise ValueError(f"Request body too large ({length} bytes)")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON request body must be an object")
        return data

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        engine: LatticeKbSidecarEngine = self.server.engine  # type: ignore[attr-defined]
        try:
            if parsed.path in ("/health", "/v1/health"):
                self._send_json(HTTPStatus.OK, engine.health())
                return
            if parsed.path == "/v1/kb/stats":
                qs = urllib.parse.parse_qs(parsed.query)
                ns = qs.get("namespace", [None])[0]
                self._send_json(HTTPStatus.OK, engine.stats(ns))
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": f"Unknown endpoint: {parsed.path}"})
        except Exception as exc:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)})

    def do_POST(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        engine: LatticeKbSidecarEngine = self.server.engine  # type: ignore[attr-defined]
        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})
            return
        except Exception as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": f"Invalid JSON: {exc}"})
            return

        try:
            if parsed.path == "/v1/kb/write":
                self._send_json(HTTPStatus.OK, engine.write(body))
                return
            if parsed.path == "/v1/kb/query":
                self._send_json(HTTPStatus.OK, engine.query(body))
                return
            if parsed.path == "/v1/kb/outcome":
                self._send_json(HTTPStatus.OK, engine.record_outcome(body))
                return
            if parsed.path == "/v1/kb/causal-outcome":
                self._send_json(HTTPStatus.OK, engine.record_causal_outcome(body))
                return
            if parsed.path == "/v1/kb/train-router":
                self._send_json(HTTPStatus.OK, engine.train_router(body))
                return
            if parsed.path == "/v1/kb/merge":
                self._send_json(HTTPStatus.OK, engine.merge(body))
                return
            if parsed.path == "/v1/kb/save":
                self._send_json(HTTPStatus.OK, engine.save(body))
                return
            if parsed.path == "/v1/kb/load":
                self._send_json(HTTPStatus.OK, engine.load(body))
                return
            if parsed.path == "/v1/kb/stats":
                self._send_json(HTTPStatus.OK, engine.stats(body.get("namespace")))
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": f"Unknown endpoint: {parsed.path}"})
        except FileNotFoundError as exc:
            self._send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": str(exc)})
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": str(exc)})
        except Exception as exc:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"ok": False, "error": str(exc)})


def start_sidecar_server(
    *,
    host: str = "127.0.0.1",
    port: int = 8765,
    engine: LatticeKbSidecarEngine | None = None,
) -> tuple[LatticeKbHttpServer, threading.Thread, str]:
    """Start the HTTP server on a background daemon thread (useful for tests & embedding)."""
    eng = engine or LatticeKbSidecarEngine()
    httpd = LatticeKbHttpServer((host, int(port)), eng)
    actual_host, actual_port = httpd.server_address[:2]
    url = f"http://{actual_host}:{actual_port}"
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True)
    thread.start()
    return httpd, thread, url


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Live Shared Graded Lattice Memory (v4) KB Sidecar for NatLang")
    p.add_argument("--host", default=os.environ.get("NATLANG_LATTICE_KB_HOST", "127.0.0.1"))
    p.add_argument("--port", type=int, default=int(os.environ.get("NATLANG_LATTICE_KB_PORT", "8765")))
    p.add_argument("--max-banks", type=int, default=32, help="Max LRU-cached persistent domain lattice banks in RAM")
    p.add_argument("--max-ephemeral-banks", type=int, default=6, help="Max LRU-cached ephemeral candidate/rollout banks in RAM")
    p.add_argument("--torch-threads", type=int, default=1, help="PyTorch CPU intra-op threads (default 1 for <10ms latency)")
    p.add_argument("--key-dim", type=int, default=256)
    p.add_argument("--num-paths", type=int, default=8)
    p.add_argument("--simplex-dim", type=int, default=16)
    p.add_argument("--depths", default="2,3,4,5,6,7", help="Comma-separated consecutive +1 DAG depths (default 2,3,4,5,6,7)")
    p.add_argument("--router-num-layers", type=int, default=2, help="Residual MLP blocks in SharedSimplexRouter (default 2)")
    p.add_argument("--scratchpad-dim", type=int, default=0, help="LatticeValueWalker scratchpad width (0 -> auto min(value_dim, 256))")
    p.add_argument("--nav-logit-bound", type=float, default=3.0, help="Closed-loop scratchpad-to-router logit bound (default 3.0)")
    p.add_argument("--step-top-k", type=int, default=2, help="Fuzzy +1 step top-k components per layer (default 2)")
    p.add_argument("--dtype", default="int4", choices=("float32", "bfloat16", "float16", "int8", "int4"))
    p.add_argument("--embedding-url", default=os.environ.get("NATLANG_EMBEDDING_URL") or None)
    p.add_argument("--embedding-model", default=os.environ.get("NATLANG_EMBEDDING_MODEL", "text-embedding-3-small"))
    p.add_argument(
        "--local-embedding-model",
        default=os.environ.get("NATLANG_LOCAL_EMBEDDING_MODEL", "auto"),
        help="Local HuggingFace dense embedding model ('auto' discovers cached EmbeddingGemma/Qwen3-Embedding; 'hash' forces hash fallback)",
    )
    p.add_argument(
        "--causal-outcomes-path",
        default=os.environ.get("NATLANG_CAUSAL_NOTE_OUTCOMES_PATH") or None,
        help="Shared JSONL path where counterfactual (query, note, helped/hurt) outcomes are logged (defaults to per-domain .natlang/kb/causal_note_outcomes.jsonl)",
    )
    p.add_argument(
        "--preload-domain",
        action="append",
        default=[],
        help="Optional domain directory to preload/hydrate at startup (repeatable; read-only unless --persist-preload)",
    )
    p.add_argument("--persist-preload", action="store_true", help="Save lattice_state.pt after preloading from store.json")
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    depths = tuple(int(x.strip()) for x in str(args.depths).split(",") if x.strip())
    cfg = LatticeConfig(
        key_dim=args.key_dim,
        value_dim=args.key_dim,
        simplex_dim=args.simplex_dim,
        num_paths=args.num_paths,
        dyadic_depths=depths,
        alpha=0.05,
        router_temp=0.5,
        router_num_layers=args.router_num_layers,
        scratchpad_dim=args.scratchpad_dim,
        nav_logit_bound=args.nav_logit_bound,
        step_top_k=args.step_top_k,
        dtype=args.dtype,
        seed=DEFAULT_ROUTER_SEED,
    )
    engine = LatticeKbSidecarEngine(
        config=cfg,
        max_banks=args.max_banks,
        max_ephemeral_banks=args.max_ephemeral_banks,
        embedding_url=args.embedding_url,
        embedding_model=args.embedding_model,
        embedding_api_key=os.environ.get("NATLANG_EMBEDDING_API_KEY") or os.environ.get("OPENAI_API_KEY"),
        local_embedding_model=args.local_embedding_model,
        causal_outcomes_path=args.causal_outcomes_path,
        torch_threads=args.torch_threads,
    )
    for dom in args.preload_domain:
        dom_path = str(Path(dom).resolve())
        try:
            res = engine.load(
                {
                    "namespace": dom_path,
                    "domain_root": dom_path,
                    "hydrate_store_json": True,
                    "persist_if_hydrated": bool(args.persist_preload),
                    "pin": True,
                }
            )
            print(
                f"[lattice-kb] preloaded {dom_path}: entries={res['entry_count']} "
                f"active_nodes={res['active_nodes']} ({res['load_ms']} ms)",
                flush=True,
            )
        except Exception as exc:
            print(f"[lattice-kb] warning: failed to preload {dom_path}: {exc}", file=sys.stderr, flush=True)

    httpd = LatticeKbHttpServer((args.host, args.port), engine)
    stop_event = threading.Event()

    def _handle_sig(_signum: int, _frame: Any) -> None:
        stop_event.set()
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    h = engine.health()
    print(
        f"[lattice-kb] listening on http://{args.host}:{args.port} "
        f"(pid={h['pid']} rss={h['rss_mb']}MB router={h['router_fingerprint']} "
        f"embedder={h['embedder_version']})",
        flush=True,
    )
    try:
        httpd.serve_forever(poll_interval=0.25)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
