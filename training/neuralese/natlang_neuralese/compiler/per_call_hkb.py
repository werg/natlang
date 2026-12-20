"""Per-call compilation with retrieved experience: ``[z_site, z_kb]`` -> a compiled release (``.nzs`` + ``xs`` cores).

Bridges ``ScopedExperienceKB`` (retrieval, Stage C slots), the Live-KB writer (``PplxWarmstartWriter`` in production; its lookup query),
``CompiledSiteHead`` and an optional ``LearnedBankBasis``: one call site, its retrieved experience and its enclosing
scopes' cores (``C = C_site + C_scope ...``) compile into a ``compiled_site.compile_release`` release, cached by
provenance. The release is the ordinary compiled-site release (header state + GGUF-exportable cores), so serving it is
the compiled-site row of ``docs/ENGINE_PARITY.md``; nothing here adds a serving feature.

The KB's records must have been written by the same writer whose query is used here (one key/value space); the
caller supplies ``exclude_tasks`` (held closures, the call's own task) and the exact compiler and policy identities.
"""
from __future__ import annotations

from collections import OrderedDict
import hashlib
import inspect
import json
import shutil
import time
from dataclasses import dataclass
from pathlib import Path

import torch

from .collapse import provenance_key
from .compiled_site import (
    CompiledSiteHead,
    LearnedBankBasis,
    compile_release,
    compose_site_cores,
    init_block_values,
    init_header_state,
)


@dataclass(frozen=True)
class PerCallCompileRequest:
    site_id: str
    header: str
    messages: list[dict]
    tools: list[dict]
    compiler_sha: str                       # the compiler head's checkpoint identity (no default: provenance)
    policy_sha: str                         # the served policy's checkpoint identity
    scopes: tuple[str, ...] = ('natlang:global',)
    exclude_tasks: tuple[str, ...] = ()
    scope_headers: tuple[str, ...] = ()     # enclosing repo/folder/partial headers composed in C-space
    support_traces: tuple[str, ...] = ()    # optional verified same-site execution trace summaries for support conditioning
    query_text: str | None = None
    max_kb_slots: int = 8
    sample_variational: bool = False        # True during KB-only RL rollouts: sample z ~ N(mu, sigma^2) & record log q
    sample_retrieval: bool = False          # True during KB-only RL rollouts: Plackett-Luce stochastic top-k & log p
    retrieval_temperature: float = 0.25
    sample_seed: int | None = None
    capture_rollout_meta: bool = False      # Lightweight retrieval metadata capture for delayed-outcome KB RL logging


class PerCallNeuralHKBCompiler:
    """One-pass call-entry compiler: header + retrieved experience + scope cores, cached by provenance key."""

    def __init__(self, engine, head: CompiledSiteHead, *, adapter_id: str, release_root: str | Path,
                 writer=None, scoped_kb=None, seed_kb=None, basis_module: LearnedBankBasis | None = None,
                 native_query_projector=None,
                 immutable_basis: bool = False,
                 max_cache_entries: int = 256,
                 max_header_cache_entries: int = 128,
                 cleanup_evicted_releases: bool = True):
        if (scoped_kb is not None or seed_kb is not None) and writer is None and native_query_projector is None:
            raise ValueError('retrieval needs either a writer or a native_query_projector for the experience KB')
        self.engine = engine
        self.head = head.eval()
        self.adapter_id = adapter_id
        self.release_root = Path(release_root)
        self.release_root.mkdir(parents=True, exist_ok=True)
        self.writer = writer.eval() if writer is not None else None
        self.native_query_projector = native_query_projector.eval() if native_query_projector is not None else None
        self.scoped_kb = scoped_kb
        self.seed_kb = seed_kb
        self.basis_module = basis_module
        self.immutable_basis = bool(immutable_basis)
        self.max_cache_entries = int(max_cache_entries)
        self.max_header_cache_entries = int(max_header_cache_entries)
        self.cleanup_evicted_releases = bool(cleanup_evicted_releases)
        self._cache: OrderedDict[str, dict] = OrderedDict()
        self._header_state_cache: OrderedDict[str, tuple[str, object]] = OrderedDict()
        self._cache_hits = 0
        self._cache_misses = 0
        self._cache_evictions = 0
        self._header_cache_hits = 0
        self._header_cache_misses = 0
        self._cold_compile_ms_total = 0.0
        self._cold_compile_count = 0

    def cache_stats(self) -> dict:
        """Live cache/header-prefill counters for health telemetry and diagnostics."""
        mean_cold_ms = (
            round(self._cold_compile_ms_total / self._cold_compile_count, 3)
            if self._cold_compile_count > 0 else 0.0
        )
        return {
            'cache_hits': int(self._cache_hits),
            'cache_misses': int(self._cache_misses),
            'cache_evictions': int(self._cache_evictions),
            'header_cache_hits': int(self._header_cache_hits),
            'header_cache_misses': int(self._header_cache_misses),
            'mean_cold_compile_ms': mean_cold_ms,
            'active_cache_entries': len(self._cache),
            'active_header_cache_entries': len(self._header_state_cache),
            'max_cache_entries': int(self.max_cache_entries),
            'max_header_cache_entries': int(self.max_header_cache_entries),
        }

    def _maybe_cleanup_release_dir(self, release_dir: str | Path | None) -> None:
        if not release_dir:
            return
        try:
            target = Path(release_dir).resolve()
            root = self.release_root.resolve()
        except OSError:
            return
        if target == root or root not in target.parents:
            return
        for live in self._cache.values():
            live_dir = live.get('releaseDir')
            if live_dir:
                try:
                    if Path(live_dir).resolve() == target:
                        return
                except OSError:
                    continue
        shutil.rmtree(target, ignore_errors=True)

    def _get_or_init_header_state(
        self,
        *,
        site_id: str,
        header: str,
        messages: list[dict],
        tools: list[dict],
        messages_sha: str,
        tools_sha: str,
    ) -> tuple[str, object]:
        header_text_sha = hashlib.sha256(header.encode('utf-8')).hexdigest()
        static_key = hashlib.sha256(json.dumps({
            'site_id': site_id,
            'header_text_sha': header_text_sha,
            'messages_sha': messages_sha,
            'tools_sha': tools_sha,
            'base': self.engine.native_identity,
        }, sort_keys=True).encode('utf-8')).hexdigest()
        cached = self._header_state_cache.get(static_key)
        if cached is not None:
            self._header_state_cache.move_to_end(static_key)
            self._header_cache_hits += 1
            return cached
        self._header_cache_misses += 1
        state_id = init_header_state(self.engine, messages, tools, header, base_only=True) if self.immutable_basis else init_header_state(self.engine, messages, tools, header)
        init_block = self.engine.store.get_native_state(state_id).block
        if self.max_header_cache_entries >= 0:
            self._header_state_cache[static_key] = (state_id, init_block)
            self._header_state_cache.move_to_end(static_key)
            if self.max_header_cache_entries > 0:
                while len(self._header_state_cache) > self.max_header_cache_entries:
                    self._header_state_cache.popitem(last=False)
        return state_id, init_block

    def _kb_generation(self):
        return None if self.scoped_kb is None else self.scoped_kb.provenance()['generation']

    def _seed_kb_identity(self):
        if self.seed_kb is None:
            return None
        return {'path': str(self.seed_kb.path), 'scopes': list(self.seed_kb.scopes)}

    @torch.no_grad()
    def compile_call(self, req: PerCallCompileRequest, *, owner=None) -> dict:
        """Compile one call site with its retrieved experience and scope cores into a cached release.

        When ``req.sample_variational`` or ``req.sample_retrieval`` is set (forward-only KB RL rollout mode),
        bypasses deterministic caching, samples variational slots and/or stochastic retrieval draws, compiles the
        exact sampled latents into the release, and returns ``variationalRollout`` containing exact ``z_sample``,
        ``old_log_q``, ``query_key``, ``candidate_keys``, ``retrieved_indices``, and ``old_ret_log_p``."""
        stochastic = bool(req.sample_variational or req.sample_retrieval)
        messages_sha = hashlib.sha256(
            json.dumps(req.messages, sort_keys=True, ensure_ascii=False).encode('utf-8')
        ).hexdigest()
        tools_sha = hashlib.sha256(
            json.dumps(req.tools, sort_keys=True, ensure_ascii=False).encode('utf-8')
        ).hexdigest()
        identity = {'header': req.header, 'messages_sha': messages_sha, 'tools_sha': tools_sha,
                    'scope_headers': list(req.scope_headers), 'support_traces': list(req.support_traces),
                    'scopes': list(req.scopes),
                    'exclude_tasks': sorted(req.exclude_tasks), 'query': req.query_text, 'max_kb_slots': req.max_kb_slots,
                    'kb_generation': self._kb_generation(), 'seed_kb': self._seed_kb_identity(),
                    'base': self.engine.native_identity}
        if stochastic:
            identity['stochastic'] = {'var': bool(req.sample_variational), 'ret': bool(req.sample_retrieval),
                                      'temp': float(req.retrieval_temperature), 'seed': req.sample_seed}
        header_sha = hashlib.sha256(json.dumps(identity, sort_keys=True).encode('utf-8')).hexdigest()
        key = provenance_key(site_id=req.site_id, header_sha=header_sha, compiler_sha=req.compiler_sha,
                             policy_sha=req.policy_sha)
        if not stochastic and key in self._cache:
            self._cache.move_to_end(key)
            self._cache_hits += 1
            return self._cache[key]
        if not stochastic:
            self._cache_misses += 1
        t_cold = time.perf_counter()
        state_id, init_block = self._get_or_init_header_state(
            site_id=req.site_id,
            header=req.header,
            messages=req.messages,
            tools=req.tools,
            messages_sha=messages_sha,
            tools_sha=tools_sha,
        )
        z_kb = k_kb = w_kb = kb_valid = log_sigma_kb = None
        kb_hits = 0
        variational_rollout: dict | None = None
        if (self.scoped_kb is not None and req.scopes) or self.seed_kb is not None:
            query_text_eff = req.query_text or req.header
            pooled_query_taps: list[list[float]] | None = None
            if self.native_query_projector is not None:
                if getattr(self.native_query_projector, 'tap_source', 'state') != 'state':
                    raise ValueError(
                        f"PerCallNeuralHKBCompiler feeds .nzs state taps, but native_query_projector expects "
                        f"tap_source={self.native_query_projector.tap_source!r}"
                    )
                expected_names = getattr(self.native_query_projector, 'tap_names', ())
                if expected_names and tuple(expected_names) != tuple(self.head.taps):
                    raise ValueError(
                        f'native_query_projector tap_names {expected_names} != head.taps {self.head.taps}'
                    )
                nqp_dev = next(self.native_query_projector.parameters()).device
                from .native_query import call_query_block
                query_block = (call_query_block(self.engine, query_text_eff)
                               if self.native_query_projector.input_text == 'call-query' else init_block)
                init_vals = init_block_values(query_block)
                taps = [init_vals[name].to(device=nqp_dev, dtype=torch.float32).flatten(1)[None] for name in self.head.taps]
                q_vec = self.native_query_projector(taps)[0].detach().cpu()
                if stochastic or req.capture_rollout_meta:
                    pooled_query_taps = [t.mean(dim=1)[0].detach().float().cpu().tolist() for t in taps]
            else:
                q_vec = self.writer.encode_query_texts(self.engine, [query_text_eff])[0].detach().cpu()
            z_parts, k_parts, w_parts, v_parts, ls_parts = [], [], [], [], []
            if self.seed_kb is not None:
                if self.native_query_projector is None and self.writer is not None:
                    from .hkb_bridge import strip_seed_kb_query_boilerplate
                    seed_q_text = strip_seed_kb_query_boilerplate(query_text_eff)
                    seed_q_vec = (
                        q_vec if seed_q_text == query_text_eff
                        else self.writer.encode_query_texts(self.engine, [seed_q_text])[0].detach().cpu()
                    )
                else:
                    seed_q_vec = q_vec
                sz, sk, sw, sv, sls = self.seed_kb.retrieve_variational_slots(
                    seed_q_vec, exclude_tasks=tuple(req.exclude_tasks), max_slots=req.max_kb_slots,
                )
                z_parts.append(sz); k_parts.append(sk); w_parts.append(sw); v_parts.append(sv); ls_parts.append(sls)
            if self.scoped_kb is not None and req.scopes:
                use_var_ret = hasattr(self.scoped_kb, 'retrieve_variational_slots') and (
                    bool(getattr(self.head.config, 'variational_kb', False)) or stochastic or req.capture_rollout_meta
                )
                if use_var_ret:
                    need_cand_pool = bool(req.sample_retrieval or req.capture_rollout_meta)
                    cand_slots = max(int(req.max_kb_slots) * 2, int(req.max_kb_slots) + 4) if need_cand_pool else int(req.max_kb_slots)
                    var_kwargs = {
                        'scopes': list(req.scopes),
                        'exclude_tasks': set(req.exclude_tasks),
                        'max_slots': cand_slots,
                        'normalize': False,
                        'return_meta': True,
                    }
                    if 'model_identity' in inspect.signature(self.scoped_kb.retrieve_variational_slots).parameters:
                        var_kwargs['model_identity'] = req.policy_sha
                    lz, lk, lw, lv, lls, slot_meta = self.scoped_kb.retrieve_variational_slots(q_vec, **var_kwargs)
                    if (stochastic or req.capture_rollout_meta) and bool(lv.any()):
                        from .variational_kb import (
                            gaussian_log_prob,
                            plackett_luce_log_prob,
                            reparameterize,
                            sample_stochastic_retrieval,
                        )
                        n_valid = int(lv[0].sum().item())
                        gen = None
                        if req.sample_seed is not None:
                            gen = torch.Generator(device=lz.device)
                            gen.manual_seed(int(req.sample_seed))
                        cand_keys_valid = lk[0, :n_valid].detach().float().clone()
                        drawn_idx: torch.Tensor | None = None
                        ret_log_p: float | None = None
                        if req.sample_retrieval and n_valid > 0:
                            k_draw = min(int(req.max_kb_slots), n_valid)
                            q_norm = torch.nn.functional.normalize(q_vec.detach().float(), dim=-1)
                            scores = torch.nn.functional.normalize(cand_keys_valid, dim=-1) @ q_norm
                            drawn_idx, lp_ret_t = sample_stochastic_retrieval(
                                scores, k=k_draw, temperature=float(req.retrieval_temperature), generator=gen,
                            )
                            ret_log_p = float(lp_ret_t.item())
                            lz = lz[:, drawn_idx, :]
                            lk = lk[:, drawn_idx, :]
                            lw = lw[:, drawn_idx]
                            lv = lv[:, drawn_idx]
                            lls = lls[:, drawn_idx, :]
                            slot_meta = [slot_meta[int(i)] for i in drawn_idx.tolist()]
                        else:
                            k_keep = min(int(req.max_kb_slots), n_valid)
                            if req.capture_rollout_meta and k_keep > 0:
                                q_norm = torch.nn.functional.normalize(q_vec.detach().float(), dim=-1)
                                scores = torch.nn.functional.normalize(cand_keys_valid, dim=-1) @ q_norm
                                drawn_idx = torch.arange(k_keep, dtype=torch.long, device=scores.device)
                                ret_log_p = float(
                                    plackett_luce_log_prob(
                                        scores, drawn_idx, temperature=float(req.retrieval_temperature)
                                    ).item()
                                )
                            lz = lz[:, :k_keep, :]
                            lk = lk[:, :k_keep, :]
                            lw = lw[:, :k_keep]
                            lv = lv[:, :k_keep]
                            lls = lls[:, :k_keep, :]
                            slot_meta = slot_meta[:k_keep]
                        if req.sample_variational:
                            if gen is not None:
                                eps = torch.randn(lz.shape, dtype=lz.dtype, device=lz.device, generator=gen)
                                z_used = lz + torch.exp(lls) * eps
                                slot_log_q = gaussian_log_prob(z_used, lz, lls)
                            else:
                                z_used, _eps, slot_log_q = reparameterize(lz, lls, sample=True)
                        else:
                            z_used = lz
                            slot_log_q = None
                        rollout_entries = []
                        q_list = q_vec.detach().float().tolist()
                        cand_keys_list = cand_keys_valid.tolist() if (req.sample_retrieval or req.capture_rollout_meta) else None
                        drawn_list = drawn_idx.tolist() if drawn_idx is not None else None
                        entry_ids = [str(m['record_id']) for m in slot_meta if m.get('record_id')]
                        for slot_i, meta_i in enumerate(slot_meta):
                            if not meta_i.get('record_id'):
                                continue
                            entry_rec = {
                                'scope': meta_i['scope'],
                                'record_id': meta_i['record_id'],
                                'sample_variational': bool(req.sample_variational),
                                'z_sample': z_used[0, slot_i].detach().float().cpu().tolist(),
                                'old_log_q': (
                                    float(slot_log_q[0, slot_i].item())
                                    if slot_log_q is not None else None
                                ),
                                'query_key': q_list,
                                'query_text': query_text_eff,
                                'entry_ids': entry_ids,
                            }
                            if pooled_query_taps is not None:
                                entry_rec['query_taps'] = pooled_query_taps
                            if cand_keys_list is not None and drawn_list is not None and ret_log_p is not None:
                                entry_rec['candidate_keys'] = cand_keys_list
                                entry_rec['retrieved_indices'] = drawn_list
                                entry_rec['entry_candidate_idx'] = int(drawn_list[slot_i])
                                entry_rec['old_ret_log_p'] = ret_log_p
                                entry_rec['retrieval_temperature'] = float(req.retrieval_temperature)
                            rollout_entries.append(entry_rec)
                        variational_rollout = {
                            'query_key': q_list,
                            'query_text': query_text_eff,
                            **({'query_taps': pooled_query_taps} if pooled_query_taps is not None else {}),
                            'sample_variational': bool(req.sample_variational),
                            'sample_retrieval': bool(req.sample_retrieval),
                            'retrieval_temperature': float(req.retrieval_temperature),
                            **({'candidate_keys': cand_keys_list} if cand_keys_list is not None else {}),
                            **({'retrieved_indices': drawn_list} if drawn_list is not None else {}),
                            **({'old_ret_log_p': ret_log_p} if ret_log_p is not None else {}),
                            'entry_ids': entry_ids,
                            'entries': rollout_entries,
                        }
                        lz = z_used
                    z_parts.append(lz); k_parts.append(lk); w_parts.append(lw); v_parts.append(lv); ls_parts.append(lls)
                else:
                    uni_kwargs = {
                        'scopes': list(req.scopes),
                        'exclude_tasks': set(req.exclude_tasks),
                        'max_slots': req.max_kb_slots,
                        'normalize': False,
                    }
                    if 'model_identity' in inspect.signature(self.scoped_kb.retrieve_unified_slots).parameters:
                        uni_kwargs['model_identity'] = req.policy_sha
                    lz, lk, lw, lv = self.scoped_kb.retrieve_unified_slots(q_vec, **uni_kwargs)
                    z_parts.append(lz); k_parts.append(lk); w_parts.append(lw); v_parts.append(lv)
                    ls_parts.append(torch.full_like(lz, -1.4))
            if z_parts:
                z_kb = torch.cat(z_parts, dim=1)
                k_kb = torch.cat(k_parts, dim=1)
                w_kb = torch.cat(w_parts, dim=1)
                kb_valid = torch.cat(v_parts, dim=1)
                log_sigma_kb = torch.cat(ls_parts, dim=1) if bool(getattr(self.head.config, 'variational_kb', False)) or self.seed_kb is not None else None
                kb_hits = int(kb_valid.sum().item())
        z_support = w_support = support_valid = None
        support_traces_used = 0
        clean_traces = [str(t).strip() for t in (req.support_traces or ()) if str(t).strip()]
        if clean_traces:
            if self.writer is None:
                raise ValueError(
                    'support_traces were supplied, but this compiler service has no loaded experience writer '
                    '(reconstruct writer from t2 state or pass --t3-pplx-revision / writer)'
                )
            head_dev = next(self.head.parameters()).device
            vs, _ks = self.writer.encode_experience_texts(self.engine, clean_traces)
            z_support = vs.unsqueeze(0).to(device=head_dev, dtype=torch.float32)
            w_support = torch.ones((1, len(clean_traces)), dtype=torch.float32, device=head_dev)
            support_valid = torch.ones((1, len(clean_traces)), dtype=torch.bool, device=head_dev)
            support_traces_used = len(clean_traces)
        extra_cores = None
        scope_writes: list[str] = []
        if req.scope_headers:
            # A scope text that occurs once in the call is written in the call, as training writes it
            # (run_t2.Sites.part_block); an enclosing scope that is not in the call (a repo or folder header) is
            # written alone, a form the compositional step does not train: the release records which each was.
            scope_cores = []
            for text in req.scope_headers:
                try:
                    sid = (init_header_state(self.engine, req.messages, req.tools, text, base_only=True)
                           if self.immutable_basis else init_header_state(self.engine, req.messages, req.tools, text))
                    scope_writes.append('in-call')
                except ValueError:
                    sid = self.engine.native_write_text(text, **({'adapters': []} if self.immutable_basis else {}))['id']
                    scope_writes.append('alone')
                block = self.engine.store.get_native_state(sid).block
                scope_cores.append(self.head(init_block_values(block), kv=False, apply_dropout=False).cores)
            extra_cores = compose_site_cores(*scope_cores)
        out_dir = self.release_root / (f'{key[:16]}-sample' if stochastic else key[:16])
        result = compile_release(
            self.engine, self.head, adapter_id=self.adapter_id, init_block=init_block, basis_module=None if self.immutable_basis else self.basis_module,
            z_support=z_support, w_support=w_support, support_valid=support_valid,
            z_kb=z_kb, k_kb=k_kb, w_kb=w_kb, kb_valid=kb_valid, log_sigma_kb=log_sigma_kb,
            extra_cores=extra_cores, out=out_dir,
            site_id=req.site_id, owner=owner,
            provenance={'cache_key': key, 'compiler_sha': req.compiler_sha, 'policy_sha': req.policy_sha,
                        'scopes': list(req.scopes), 'kb_hits': kb_hits, 'kb_generation': self._kb_generation(),
                        'seed_kb': self._seed_kb_identity(), 'stochastic': stochastic,
                        'support_traces_used': support_traces_used,
                        'compositional_scopes': len(req.scope_headers), 'scope_writes': scope_writes})
        result['cacheKey'] = key
        result['kbHits'] = kb_hits
        result['supportTracesUsed'] = support_traces_used
        result['releaseDir'] = str(out_dir)
        if variational_rollout is not None:
            result['variationalRollout'] = variational_rollout
        cold_ms = (time.perf_counter() - t_cold) * 1000.0
        self._cold_compile_ms_total += cold_ms
        self._cold_compile_count += 1
        if not stochastic:
            self._cache[key] = result
            self._cache.move_to_end(key)
            if self.max_cache_entries > 0:
                while len(self._cache) > self.max_cache_entries:
                    _evicted_key, evicted_res = self._cache.popitem(last=False)
                    self._cache_evictions += 1
                    if self.cleanup_evicted_releases:
                        self._maybe_cleanup_release_dir(evicted_res.get('releaseDir'))
        return result
