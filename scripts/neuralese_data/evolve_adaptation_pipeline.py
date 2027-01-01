#!/usr/bin/env python3
"""Close the sample-efficient adaptation training loops for `natlang evolve`.

Consumes converted four-channel `evolve` outputs (`opsd_twins.jsonl`, `kb_curation_rows.jsonl`,
`adaptation_meta_rows.jsonl`) and optional live domain `.natlang/kb/store.json` files with strict
fail-closed held-out exclusion, producing:

1. `opsd_privileged_calls.jsonl` (`natlang.opsd-evolve-call/1`) — exact token-ID per-call student
   and verified-retry rows with strictly non-answer diagnostic facts (`attempt_feedback`, `decisive`)
   ready for `natlang_neuralese.rl.opsd_privileged.twin_sequences()` / `opsd_loss()` (failed attempts
   strictly `verified=False`; verified passing retries `verified=True`).
2. `opsd_repair_segments.jsonl` (`natlang.rollout/1`) — verifier-guided repair rollouts where a
   verified passing retry is paired with the initial attempt's non-answer failure diagnosis, directly
   consumable by `scripts/neuralese_data/tinker_segmented_distill.py`.
3. `hkb_overlay.sqlite` — dual-view `ScopedExperienceKB` SQLite overlay built via
   `TransactionalKBOverlay` (Stage-A text + real neural `PPLXBlockEncoder` / Hindsight-KB writer
   key/mu/log_sigma vectors by default; trigram encoder ONLY under explicit `--test-trigram-encoder`),
   keeping only scope-valid, holdout-cleared, non-negative-lift lessons for HKB / memetic KB guidance.
4. `librarian_curation_sft.jsonl` (`natlang.librarian-sft/1`) — structured KB curation decisions
   (`ADD`, `GRADUATE`, `RETIRE`) for training the Librarian / KB curator.
5. `adaptation-priors.json` — empirical per-method ROI priors (`admissionRate`, `meanPassLift`,
   `liftPer1kTokens`, concise Architect `summary`) optionally synced directly into target domain
   `.natlang/adaptation-priors.json` files.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import gzip


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from typing import Any, Callable, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / 'training' / 'neuralese'), str(REPO_ROOT / 'scripts'), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from natlang_neuralese.compiler.hkb_bridge import HeldAdmission, SCOPE  # noqa: E402
from natlang_neuralese.compiler.kb_overlay import (  # noqa: E402
    TransactionalKBOverlay,
    default_deterministic_text_encoder,
)
from natlang_neuralese.rl.opsd_privileged import OPSD_FACT_KINDS  # noqa: E402

DEFAULT_PPLX_MODEL_ID = 'perplexity-ai/pplx-embed-v2-late-0.6b'
_ANSWER_LEAK_RE = re.compile(r'(?i)\b(expected_answer|gold_solution|ground_truth_patch)\b')


def _hf_hub_cache_roots() -> list[Path]:
    roots: list[Path] = []
    for env_key, suffix in (('HF_HUB_CACHE', ''), ('HF_HOME', 'hub')):
        val = os.environ.get(env_key, '').strip()
        if val:
            p = Path(val) / suffix if suffix else Path(val)
            if p not in roots:
                roots.append(p)
    default_hub = Path.home() / '.cache' / 'huggingface' / 'hub'
    if default_hub not in roots:
        roots.append(default_hub)
    return roots


def discover_cached_pplx_revision(model_id: str = DEFAULT_PPLX_MODEL_ID) -> str | None:
    """Return a locally cached Hugging Face snapshot revision SHA for ``model_id``, or None if absent."""
    repo_dir_name = f"models--{model_id.replace('/', '--')}"
    for hub_root in _hf_hub_cache_roots():
        snaps = hub_root / repo_dir_name / 'snapshots'
        if not snaps.is_dir():
            continue
        candidates = sorted(
            (p for p in snaps.iterdir() if p.is_dir() and (p / 'config.json').is_file()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        if candidates:
            return candidates[0].name
    return None


def _resolve_encoder_device(device: str = 'auto') -> str:
    if device and device != 'auto':
        return str(device)
    try:
        import torch
        if torch.cuda.is_available():
            return 'cuda'
    except Exception:
        pass
    return 'cpu'


def build_neural_hkb_encoder(
    *,
    key_dim: int = 128,
    value_dim: int = 256,
    pplx_model_id: str = DEFAULT_PPLX_MODEL_ID,
    pplx_revision: str | None = None,
    warmstart_dir: Path | None = None,
    writer_checkpoint: Path | None = None,
    device: str = 'auto',
    init_log_sigma: float = -1.4,
) -> tuple[Callable[[str], Any], str, dict[str, Any]]:
    """Construct the live neural Hindsight-KB writer (`PPLXBlockEncoder` + optional trained warmstart/Position-Memory weights).

    Returns ``(encode_fn, writer_identity, meta)`` where ``encode_fn(text) -> (key [Dk], mu [Dv], log_sigma [Dv])``
    in CPU FP32 with L2-normalized ``key`` and unit-RMS ``mu``.
    """
    import torch
    import torch.nn.functional as F
    from natlang_neuralese.compiler import hkb_dependency
    from natlang_neuralese.compiler.variational_kb import clamp_log_sigma, rms_normalize_slots

    hkb_dependency.require()
    from hindsight_kb.integrations.pplx import PPLXBlockEncoder

    resolved_rev = pplx_revision or discover_cached_pplx_revision(pplx_model_id)
    if not resolved_rev:
        raise RuntimeError(
            f'No local cached Hugging Face snapshot found for {pplx_model_id!r} and no --pplx-revision was supplied. '
            'Cache the model locally, pass --pplx-revision, or pass --test-trigram-encoder for offline unit tests only.'
        )

    eff_device = _resolve_encoder_device(device)
    eff_dtype = torch.bfloat16 if eff_device.startswith('cuda') else torch.float32
    use_hf_kernels = eff_device.startswith('cuda')

    writer_enc = PPLXBlockEncoder.from_pretrained(
        revision=resolved_rev,
        model_id=pplx_model_id,
        writer=True,
        value_dim=int(value_dim),
        device=eff_device,
        dtype=eff_dtype,
        use_hf_kernels=use_hf_kernels,
    )
    writer_enc.eval()
    for p in writer_enc.parameters():
        p.requires_grad_(False)

    projection = getattr(writer_enc, 'projection', None)
    if projection is not None and int(projection.out_features) != int(key_dim):
        raise ValueError(
            f'PPLXBlockEncoder key projection is {projection.out_features}-d; overlay requires key_dim={key_dim}'
        )

    log_sigma_head: torch.nn.Module | None = None
    backend = 'pplx-block-encoder'
    writer_identity = f'pplx-embed-v2-late-0.6b:{resolved_rev[:12]}'
    extra_meta: dict[str, Any] = {
        'model_id': pplx_model_id,
        'revision': resolved_rev,
        'device': eff_device,
        'dtype': str(eff_dtype).replace('torch.', ''),
    }

    ckpt_path: Path | None = None
    if writer_checkpoint is not None:
        p = Path(writer_checkpoint).resolve()
        if p.is_dir():
            for cand in ('writer_H.pt', 'position-memory.pt'):
                if (p / cand).is_file():
                    ckpt_path = p / cand
                    break
        elif p.is_file():
            ckpt_path = p
        if ckpt_path is None:
            raise FileNotFoundError(f'Writer checkpoint not found at {writer_checkpoint}')
    elif warmstart_dir is not None:
        cand = Path(warmstart_dir).resolve() / 'writer_H.pt'
        if not cand.is_file():
            raise FileNotFoundError(f'Warmstart writer_H.pt not found in {warmstart_dir}')
        ckpt_path = cand

    if ckpt_path is not None:
        loaded = torch.load(str(ckpt_path), map_location='cpu', weights_only=False)
        state_dict: Mapping[str, Any] | None = None
        if isinstance(loaded, Mapping):
            if isinstance(loaded.get('writer_state_dict'), Mapping):
                state_dict = loaded['writer_state_dict']
            elif isinstance(loaded.get('writer_encoder'), Mapping):
                state_dict = loaded['writer_encoder']
            elif isinstance(loaded.get('writer'), Mapping):
                state_dict = loaded['writer']
            elif all(isinstance(v, torch.Tensor) for v in loaded.values()):
                state_dict = loaded
            if isinstance(loaded.get('log_sigma_head'), Mapping):
                head = torch.nn.Linear(int(value_dim), int(value_dim), dtype=torch.float32)
                head.load_state_dict(loaded['log_sigma_head'], strict=True)
                head.to(eff_device).eval()
                log_sigma_head = head
        if state_dict is not None:
            writer_enc.load_state_dict(state_dict, strict=True)
            ckpt_sha = hashlib.sha256(ckpt_path.read_bytes()).hexdigest()
            backend = 'hkb-position-memory-writer' if 'position-memory' in ckpt_path.name else 'pplx-warmstart-writer'
            writer_identity = f'{backend}:{ckpt_sha[:12]}'
            extra_meta['checkpoint_path'] = str(ckpt_path)
            extra_meta['checkpoint_sha256'] = ckpt_sha

    @torch.no_grad()
    def _encode_neural(text: str) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        clean = str(text or '').strip() or ' '
        blocks = writer_enc.encode_blocks([clean], 'full')
        ks_list = [b.keys.float() for b in blocks if len(b.keys)]
        vs_list = [b.values.float() for b in blocks if b.values is not None and len(b.keys)]
        if not ks_list or not vs_list:
            key = torch.zeros(int(key_dim), dtype=torch.float32)
            key[0] = 1.0
            mu = torch.zeros(int(value_dim), dtype=torch.float32)
            mu[0] = 1.0
            return key, mu, torch.full((int(value_dim),), float(init_log_sigma), dtype=torch.float32)
        ks = torch.cat(ks_list, dim=0)
        vs = torch.cat(vs_list, dim=0)
        salience = torch.linalg.vector_norm(ks, dim=-1).clamp_min(1e-6).log()
        weights = salience.softmax(dim=0)
        k_pooled = F.normalize((weights[:, None] * ks).sum(dim=0), dim=-1)
        v_pooled = (weights[:, None] * vs).sum(dim=0)
        mu = rms_normalize_slots(v_pooled.unsqueeze(0)).squeeze(0)
        if log_sigma_head is not None:
            ls = clamp_log_sigma(log_sigma_head(mu.to(eff_device))).squeeze(0)
        else:
            ls = torch.full((int(value_dim),), float(init_log_sigma), dtype=torch.float32)
        return (
            k_pooled.detach().to(device='cpu', dtype=torch.float32).contiguous(),
            mu.detach().to(device='cpu', dtype=torch.float32).contiguous(),
            ls.detach().to(device='cpu', dtype=torch.float32).contiguous(),
        )

    return _encode_neural, writer_identity, {'backend': backend, **extra_meta}


def resolve_hkb_writer(
    *,
    key_dim: int = 128,
    value_dim: int = 256,
    encoder_mode: str = 'auto',
    test_trigram_encoder: bool = False,
    pplx_model_id: str = DEFAULT_PPLX_MODEL_ID,
    pplx_revision: str | None = None,
    warmstart_dir: Path | None = None,
    writer_checkpoint: Path | None = None,
    encoder_device: str = 'auto',
    encode_fn: Callable[[str], Any] | None = None,
    writer_identity: str | None = None,
) -> tuple[Callable[[str], Any], str, dict[str, Any]]:
    """Resolve the Stage-C HKB overlay writer. Live runs default to real neural `PPLXBlockEncoder` / Hindsight-KB
    weights; the toy trigram encoder is permitted ONLY when explicitly opted in via ``test_trigram_encoder=True``
    or ``encoder_mode='trigram'``.
    """
    if encode_fn is not None:
        wid = str(writer_identity or 'custom-hkb-writer/v1')
        return encode_fn, wid, {'backend': 'custom', 'writer_identity': wid}

    norm_mode = str(encoder_mode or 'auto').strip().lower()
    if test_trigram_encoder or norm_mode == 'trigram':
        wid = str(writer_identity or 'evolve-stage-a-trigram-v1')
        return (
            default_deterministic_text_encoder(key_dim=key_dim, value_dim=value_dim),
            wid,
            {'backend': 'trigram-test-only', 'writer_identity': wid},
        )

    if norm_mode not in ('auto', 'neural', 'pplx', 'position-memory'):
        raise ValueError(
            f'Unsupported HKB encoder_mode {encoder_mode!r}; expected auto, neural, pplx, position-memory, or trigram'
        )

    fn, resolved_id, meta = build_neural_hkb_encoder(
        key_dim=key_dim,
        value_dim=value_dim,
        pplx_model_id=pplx_model_id,
        pplx_revision=pplx_revision,
        warmstart_dir=warmstart_dir,
        writer_checkpoint=writer_checkpoint,
        device=encoder_device,
    )
    wid = str(writer_identity or resolved_id)
    return fn, wid, {**meta, 'writer_identity': wid}


def _first_existing_jsonl(candidates: Sequence[Path]) -> Path | None:
    for cand in candidates:
        if cand.is_file():
            return cand
        gz = cand.with_name(cand.name + '.gz')
        if gz.is_file():
            return gz
    return None


def _iter_jsonl(path: Path | None):
    if path is None or not path.is_file():
        return
    opener = (
        (lambda p: gzip.open(p, 'rt', encoding='utf-8', newline='\n'))
        if path.suffix == '.gz'
        else (lambda p: p.open('r', encoding='utf-8', newline='\n'))
    )
    with opener(path) as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def _load_extra_exclusions(paths: Sequence[Path]) -> set[str]:
    out: set[str] = set()
    for p in paths:
        if not p.is_file():
            continue
        raw = p.read_text(encoding='utf-8').strip()
        if not raw:
            continue
        if raw.startswith(('{', '[')):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = parsed.get('excludedIds') or parsed.get('exclusions') or []
                out |= {str(x) for x in vals if x}
        else:
            out |= {l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith('#')}
    return out


def _is_excluded_ids(ids: Sequence[Any], excluded: set[str]) -> bool:
    return any(str(x) in excluded for x in ids if x)


def _sanitize_facts(raw_facts: Sequence[Mapping[str, Any]]) -> list[dict[str, str]]:
    clean: list[dict[str, str]] = []
    allowed = set(OPSD_FACT_KINDS)
    for f in raw_facts:
        kind = str(f.get('kind') or '')
        if kind not in allowed:
            continue
        text = _ANSWER_LEAK_RE.sub('[redacted]', str(f.get('text') or '').strip())
        if text:
            clean.append({'kind': kind, 'text': text[:1500]})
    return clean


def build_evolve_adaptation_artifacts(
    *,
    run_dirs: Sequence[Path],
    out_dir: Path,
    manifest_paths: Sequence[str] = (),
    exclusion_paths: Sequence[Path] = (),
    sync_priors_to: Sequence[Path] = (),
    min_kb_lift_for_overlay: float = -0.15,
    encoder_mode: str = 'auto',
    test_trigram_encoder: bool = False,
    pplx_model_id: str = DEFAULT_PPLX_MODEL_ID,
    pplx_revision: str | None = None,
    warmstart_dir: Path | None = None,
    writer_checkpoint: Path | None = None,
    encoder_device: str = 'auto',
    encode_fn: Callable[[str], Any] | None = None,
    writer_identity: str | None = None,
    domain_filter: str | None = None,
    write_opsd_calls: bool = True,
    priors_only: bool = False,
) -> dict[str, Any]:
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    excluded, excl_sources = load_held_exclusions(list(manifest_paths) if manifest_paths else None)
    excluded |= _load_extra_exclusions(exclusion_paths)

    counts: dict[str, int] = {
        'opsd_failed_exact_calls': 0,
        'opsd_verified_retry_exact_calls': 0,
        'opsd_repair_episodes': 0,
        'hkb_overlay_entries': 0,
        'hkb_skipped_negative_lift': 0,
        'librarian_sft_rows': 0,
        'librarian_rollouts': 0,
        'adaptation_meta_rows_used': 0,
        'dropped_excluded': 0,
    }

    # 1. OPSD Privileged Call Twins + Verifier-Guided Repair Rollouts
    resolved_writer_identity = str(writer_identity or 'priors-only')
    hkb_encoder_meta: dict[str, Any] = {'backend': 'priors-only', 'writer_identity': resolved_writer_identity}
    if not priors_only:
        seen_calls: set[tuple[str, str, int, bool]] = set()
        seen_repairs: set[tuple[str, str]] = set()
        opsd_calls_path = out_dir / 'opsd_privileged_calls.jsonl'
        if not write_opsd_calls and opsd_calls_path.exists():
            opsd_calls_path.unlink()
        norm_domain_filter = str(domain_filter).strip() if domain_filter else None
        fh_calls = opsd_calls_path.open('w', encoding='utf-8', newline='\n') if write_opsd_calls else None
        try:
            with (out_dir / 'opsd_repair_segments.jsonl').open('w', encoding='utf-8', newline='\n') as fh_repairs:
                for rdir in run_dirs:
                    twin_path = _first_existing_jsonl((
                        Path(rdir) / 'converted' / 'opsd_twins.jsonl',
                        Path(rdir) / 'opsd_twins.jsonl',
                        Path(rdir) / 'evolve-opsd-twins.jsonl',
                    ))
                    for twin in _iter_jsonl(twin_path):
                        if norm_domain_filter:
                            twin_dom = str(twin.get('domain') or '').strip()
                            if twin_dom and twin_dom != norm_domain_filter:
                                continue
                        if twin.get('split') != 'train' or not twin.get('answers_withheld', False):
                            counts['dropped_excluded'] += 1
                            continue
                        task_id = str(twin.get('task_id') or '')
                        source_group = str(twin.get('source_group') or task_id)
                        if _is_excluded_ids((task_id, source_group), excluded):
                            counts['dropped_excluded'] += 1
                            continue
                        facts = _sanitize_facts(twin.get('diagnostic_facts') or ())
                        if not facts:
                            continue
                        fact_texts = [f['text'] for f in facts]
                        failed_id = str(twin.get('failed_attempt_id') or '')
                        retry_id = str(twin.get('verified_retry_attempt_id') or '')

                        # 1a. Exact-ID student (verified=False) & verified retry (verified=True) calls for opsd_privileged.py
                        if fh_calls is not None:
                            for is_verified, key_name, ep_id in (
                                (False, 'student_turns', failed_id),
                                (True, 'verified_retry_turns', retry_id),
                            ):
                                for t in twin.get(key_name) or ():
                                    if bool(t.get('verified', False)) is not is_verified:
                                        # Fail-closed invariant in both directions: failed student turns are NEVER
                                        # verified=True, and unverified retry turns are NEVER emitted as verified=True.
                                        continue
                                    p_ids = t.get('prompt_token_ids')
                                    c_ids = t.get('completion_token_ids')
                                    if not (isinstance(p_ids, list) and p_ids and isinstance(c_ids, list) and c_ids):
                                        continue
                                    tidx = int(t.get('turn_index', 0))
                                    dedup_key = (task_id, ep_id, tidx, is_verified)
                                    if dedup_key in seen_calls:
                                        continue
                                    seen_calls.add(dedup_key)
                                    # Deterministic ~5% source-group-disjoint validation flag for `opsd_privileged.train_t1`.
                                    sg_bucket = int(hashlib.blake2b(source_group.encode('utf-8'), digest_size=2).hexdigest(), 16) % 20
                                    call_row = {
                                        'schema': 'natlang.opsd-call-twin/1',
                                        'source_schema': 'natlang.opsd-evolve-call/1',
                                        'task_id': task_id,
                                        'source_group': source_group,
                                        'domain': twin.get('domain'),
                                        'episode_id': ep_id,
                                        'turn_index': tidx,
                                        'verified': is_verified,
                                        'validation': sg_bucket == 0,
                                        'answers_withheld': True,
                                        'fact_kinds': sorted({f['kind'] for f in facts}),
                                        'facts': fact_texts,
                                        'diagnostic_facts': fact_texts,
                                        'prompt_ids': p_ids,
                                        'completion_ids': c_ids,
                                        'prompt_token_ids': p_ids,
                                        'completion_token_ids': c_ids,
                                    }
                                    fh_calls.write(json.dumps(call_row, ensure_ascii=False) + '\n')
                                    if is_verified:
                                        counts['opsd_verified_retry_exact_calls'] += 1
                                    else:
                                        counts['opsd_failed_exact_calls'] += 1

                        # 1b. Verifier-guided repair rollout for tinker_segmented_distill.py
                        retry_turns = twin.get('verified_retry_turns') or []
                        if retry_turns and retry_id and (task_id, retry_id) not in seen_repairs:
                            seen_repairs.add((task_id, retry_id))
                            diag_block = '\n'.join(f'- [{f["kind"]}] {f["text"]}' for f in facts)
                            diag_note = (
                                'Prior attempt failed verification. Non-answer diagnostic feedback:\n'
                                f'{diag_block}\nUse this diagnosis to avoid repeating the same mistake.'
                            )
                            built_turns: list[dict[str, Any]] = []
                            for rt in retry_turns:
                                if not rt.get('verified'):
                                    continue
                                msgs = list(rt.get('prompt') or ())
                                target = rt.get('target')
                                if not msgs or not isinstance(target, Mapping):
                                    continue
                                # Inject non-answer diagnostic context right after leading system message (matching OPSD placement).
                                insert_idx = 1 if (msgs and msgs[0].get('role') == 'system') else 0
                                conditioned_msgs = [*msgs[:insert_idx], {'role': 'user', 'content': diag_note}, *msgs[insert_idx:]]
                                built_turns.append({
                                    'turn_index': int(rt.get('turn_index', len(built_turns))),
                                    'invocation_role': 'root',
                                    'is_decision_score': False,
                                    'truncated': False,
                                    'messages': conditioned_msgs,
                                    'tools': [],
                                    'target': dict(target),
                                })
                            if built_turns:
                                ep_row = {
                                    'schema': 'natlang.rollout/1',
                                    'source_schema': 'natlang.opsd-repair/1',
                                    'episode_id': f'opsd-repair:{retry_id}',
                                    'workflow_id': f"{twin.get('domain', 'domain')}:opsd-repair:{task_id}",
                                    'task_id': task_id,
                                    'source_group': source_group,
                                    'split': 'train',
                                    'passed': True,
                                    'episode_val_score': 1.0,
                                    'answers_withheld': True,
                                    'turns': built_turns,
                                }
                                fh_repairs.write(json.dumps(ep_row, ensure_ascii=False) + '\n')
                                counts['opsd_repair_episodes'] += 1
        finally:
            if fh_calls is not None:
                fh_calls.close()

        # 2. HKB Dual-View SQLite Overlay + Librarian Curation SFT Rows
        overlay_db = out_dir / 'hkb_overlay.sqlite'
        if overlay_db.exists():
            overlay_db.unlink()
        # Collect unique, holdout-cleared KB entries from live domain stores + curation logs first so
        # `HeldAdmission(known=..., excluded=...)` can fail-closed on every record's task provenance.
        best_entries: dict[tuple[str, str], dict[str, Any]] = {}
        seen_lib: set[tuple[str, str, str]] = set()
        with (
            (out_dir / 'librarian_curation_sft.jsonl').open('w', encoding='utf-8', newline='\n') as fh_lib,
            (out_dir / 'librarian_rollouts.jsonl').open('w', encoding='utf-8', newline='\n') as fh_lib_roll,
        ):
            for rdir in run_dirs:
                rpath = Path(rdir)
                # 2a. Librarian curation rows
                kb_cur_path = _first_existing_jsonl((
                    rpath / 'converted' / 'kb_curation_rows.jsonl',
                    rpath / 'kb_curation_rows.jsonl',
                ))
                for row in _iter_jsonl(kb_cur_path):
                    scope = str(row.get('scope') or '')
                    if not SCOPE.fullmatch(scope):
                        counts['dropped_excluded'] += 1
                        continue
                    tids = [str(x) for x in (row.get('task_ids') or ()) if x]
                    sgrps = [str(x) for x in (row.get('source_groups') or ()) if x]
                    if _is_excluded_ids([*tids, *sgrps], excluded):
                        counts['dropped_excluded'] += 1
                        continue
                    rid = str(row.get('record_id') or '')
                    action = str(row.get('action') or 'ADD')
                    text = str(row.get('text') or '').strip()
                    if not text:
                        continue
                    lkey = (action, scope, rid or text[:80])
                    if lkey not in seen_lib:
                        seen_lib.add(lkey)
                        lib_row = {
                            'schema': 'natlang.librarian-sft/1',
                            'domain': row.get('domain'),
                            'action': action,
                            'scope': scope,
                            'record_id': rid,
                            'text': text,
                            'uses': row.get('uses'),
                            'observed_lift': row.get('observed_lift'),
                            'reason': row.get('reason'),
                            'task_ids': tids,
                            'source_groups': sgrps,
                        }
                        fh_lib.write(json.dumps(lib_row, ensure_ascii=False) + '\n')
                        counts['librarian_sft_rows'] += 1
                        # Also emit a `natlang.rollout/1` segment directly consumable by `tinker_segmented_distill.py`.
                        lift_val = row.get('observed_lift')
                        uses_val = row.get('uses')
                        reason_txt = str(row.get('reason') or '').strip()[:500]
                        prompt_body = (
                            f"Domain: {row.get('domain') or 'software-engineering'}\n"
                            f"Candidate KB scope: {scope}\n"
                            f"Observed uses={uses_val if uses_val is not None else 0}, "
                            f"observedLift={lift_val if lift_val is not None else 0}\n"
                            f"Evidence/reason: {reason_txt or 'verified counterfactual outcome'}\n"
                            "Decide the KB curation action (ADD, GRADUATE, or RETIRE) and output concise JSON."
                        )
                        target_json = json.dumps(
                            {'action': action, 'scope': scope, 'text': text[:600]},
                            ensure_ascii=False,
                            sort_keys=True,
                        )
                        lib_rollout = {
                            'schema': 'natlang.rollout/1',
                            'source_schema': 'natlang.librarian-sft/1',
                            'episode_id': f'librarian:{action}:{rid or counts["librarian_sft_rows"]}',
                            'workflow_id': f"{row.get('domain') or 'domain'}:librarian:{scope}",
                            'task_id': tids[0] if tids else f'lib_{counts["librarian_sft_rows"]}',
                            'source_group': sgrps[0] if sgrps else (tids[0] if tids else 'librarian'),
                            'split': 'train',
                            'passed': True,
                            'episode_val_score': 1.0,
                            'turns': [
                                {
                                    'turn_index': 0,
                                    'invocation_role': 'root',
                                    'is_decision_score': False,
                                    'truncated': False,
                                    'messages': [
                                        {
                                            'role': 'system',
                                            'content': 'You are the NatLang Experience KB Librarian. Curate concise, generalizable, scoped lessons.',
                                        },
                                        {'role': 'user', 'content': prompt_body},
                                    ],
                                    'tools': [],
                                    'target': {'role': 'assistant', 'content': target_json},
                                }
                            ],
                        }
                        fh_lib_roll.write(json.dumps(lib_rollout, ensure_ascii=False) + '\n')
                        counts['librarian_rollouts'] += 1
                    if action in ('ADD', 'GRADUATE') and rid:
                        best_entries[(scope, rid)] = {
                            'record_id': rid,
                            'scope': scope,
                            'kind': 'repair',
                            'text': text,
                            'task_ids': tids,
                            'source_groups': sgrps,
                            'uses': int(row.get('uses') or 0),
                            'observed_lift': float(row.get('observed_lift') or 0.0),
                        }

                # 2b. Live domain `.natlang/kb/store.json` (and package sub-stores)
                store_candidates = [
                    rpath / 'domain' / '.natlang' / 'kb' / 'store.json',
                    rpath / '.natlang' / 'kb' / 'store.json',
                ]
                dom_pkgs = rpath / 'domain' / 'packages'
                if dom_pkgs.is_dir():
                    store_candidates.extend(sorted(dom_pkgs.glob('*/.natlang/kb/store.json')))
                for sp in store_candidates:
                    if not sp.is_file():
                        continue
                    raw = json.loads(sp.read_text(encoding='utf-8'))
                    for e in raw.get('entries') or ():
                        scope = str(e.get('scope') or '')
                        rid = str(e.get('recordId') or '')
                        text = str(e.get('text') or '').strip()
                        if not (rid and text and SCOPE.fullmatch(scope)):
                            continue
                        tids = [str(x) for x in (e.get('taskIds') or ()) if x]
                        sgrps = [str(x) for x in (e.get('sourceGroups') or ()) if x]
                        if _is_excluded_ids([*tids, *sgrps], excluded):
                            counts['dropped_excluded'] += 1
                            continue
                        uses = int(e.get('uses') or 0)
                        lift = float(e.get('observedLift') or 0.0)
                        prev = best_entries.get((scope, rid))
                        if prev is None or uses >= prev['uses']:
                            best_entries[(scope, rid)] = {
                                'record_id': rid,
                                'scope': scope,
                                'kind': str(e.get('kind') or 'repair'),
                                'text': text,
                                'task_ids': tids,
                                'source_groups': sgrps,
                                'uses': uses,
                                'observed_lift': lift,
                            }

        known_task_ids = frozenset(tid for e in best_entries.values() for tid in e['task_ids'])
        admission = HeldAdmission(
            known=known_task_ids,
            excluded=frozenset(excluded),
            excluded_source_groups=frozenset(excluded),
        )
        eligible_overlay_entries = [
            entry
            for entry in best_entries.values()
            if not (entry['uses'] >= 2 and entry['observed_lift'] < min_kb_lift_for_overlay)
        ]
        counts['hkb_skipped_negative_lift'] += len(best_entries) - len(eligible_overlay_entries)
        if eligible_overlay_entries or encode_fn is not None or test_trigram_encoder or encoder_mode == 'trigram':
            resolved_encode_fn, resolved_writer_identity, hkb_encoder_meta = resolve_hkb_writer(
                key_dim=128,
                value_dim=256,
                encoder_mode=encoder_mode,
                test_trigram_encoder=test_trigram_encoder,
                pplx_model_id=pplx_model_id,
                pplx_revision=pplx_revision,
                warmstart_dir=warmstart_dir,
                writer_checkpoint=writer_checkpoint,
                encoder_device=encoder_device,
                encode_fn=encode_fn,
                writer_identity=writer_identity,
            )
        else:
            cached_rev = pplx_revision or discover_cached_pplx_revision(pplx_model_id)
            resolved_writer_identity = str(
                writer_identity
                or (f'pplx-embed-v2-late-0.6b:{cached_rev[:12]}' if cached_rev else 'pplx-embed-v2-late-0.6b:unloaded-empty')
            )
            resolved_encode_fn = default_deterministic_text_encoder(key_dim=128, value_dim=256)
            hkb_encoder_meta = {
                'backend': 'pplx-block-encoder-deferred-empty',
                'writer_identity': resolved_writer_identity,
                'model_id': pplx_model_id,
                'revision': cached_rev,
            }
        overlay = TransactionalKBOverlay(
            parent_kb=None,
            admission=admission,
            writer_identity=resolved_writer_identity,
            encode_fn=resolved_encode_fn,
            allow_shared_scope_writes=True,
            require_task_ids=False,
            work_dir=out_dir,
        )
        try:
            for entry in eligible_overlay_entries:
                overlay.curate(
                    action='ADD_NEW',
                    scope=entry['scope'],
                    lesson_text=entry['text'],
                    kind=entry['kind'],
                    task_ids=entry['task_ids'],
                    source_group=entry['source_groups'][0] if entry['source_groups'] else None,
                    record_id=entry['record_id'],
                )
                counts['hkb_overlay_entries'] += 1

            # Copy the populated overlay SQLite out cleanly before closing temp workspace.
            import sqlite3
            with sqlite3.connect(str(overlay.overlay_kb.kb.path)) as src_c, sqlite3.connect(str(overlay_db)) as dst_c:
                src_c.backup(dst_c)
        finally:
            overlay.close()

    # 3. Empirical Adaptation Method Priors (`adaptation-priors.json`)
    # Track global, per-domain, and per-taskFamily ROI (`admissionRate`, `meanPassLift`, `liftPer1kTokens`)
    # PLUS real paired counterfactual `causal_note_outcomes.jsonl` lift so the Architect never relies
    # on stale global averages or fake 0.0 token efficiency.
    def _new_bucket() -> dict[str, float]:
        return {'total': 0.0, 'admitted': 0.0, 'pass_lift_sum': 0.0, 'score_lift_sum': 0.0, 'token_sum': 0.0}

    method_stats: dict[str, dict[str, float]] = defaultdict(_new_bucket)
    by_domain_stats: dict[str, dict[str, dict[str, float]]] = defaultdict(lambda: defaultdict(_new_bucket))
    by_family_stats: dict[str, dict[str, dict[str, float]]] = defaultdict(lambda: defaultdict(_new_bucket))

    for rdir in run_dirs:
        ap = _first_existing_jsonl((
            Path(rdir) / 'converted' / 'adaptation_meta_rows.jsonl',
            Path(rdir) / 'adaptation_meta_rows.jsonl',
            Path(rdir) / 'exports' / 'adaptation_episodes.jsonl',
            Path(rdir) / 'adaptation_episodes.jsonl',
        ))
        for row in _iter_jsonl(ap):
            if row.get('split') != 'train':
                counts['dropped_excluded'] += 1
                continue
            tid = row.get('task_id') or row.get('taskId')
            sgrp = row.get('source_group') or row.get('sourceGroup')
            if _is_excluded_ids((tid, sgrp), excluded):
                counts['dropped_excluded'] += 1
                continue
            m = str(row.get('method') or 'unknown')
            dom = str(row.get('domain') or '').strip()
            fam = str(row.get('task_family') or row.get('taskFamily') or '').strip()
            admitted = bool(row.get('admitted'))
            if 'pass_lift' in row and row.get('pass_lift') is not None:
                pass_lift = float(row.get('pass_lift') or 0.0)
            else:
                bp = 1.0 if row.get('beforePassed') else 0.0
                ap_v = 1.0 if row.get('afterPassed') else 0.0
                pass_lift = ap_v - bp
            if 'score_lift' in row and row.get('score_lift') is not None:
                score_lift = float(row.get('score_lift') or 0.0)
            elif row.get('afterScore') is not None and row.get('beforeScore') is not None:
                score_lift = float(row['afterScore']) - float(row['beforeScore'])
            else:
                score_lift = pass_lift
            toks = (
                row.get('after_cost_tokens')
                or row.get('afterCostTokens')
                or row.get('before_cost_tokens')
                or row.get('beforeCostTokens')
                or row.get('tokens')
                or 0
            )
            toks_f = max(0.0, float(toks))

            for st in (
                method_stats[m],
                *([by_domain_stats[dom][m]] if dom else []),
                *([by_family_stats[fam][m]] if fam else []),
            ):
                st['total'] += 1.0
                if admitted:
                    st['admitted'] += 1.0
                st['pass_lift_sum'] += pass_lift
                st['score_lift_sum'] += score_lift
                st['token_sum'] += toks_f
            counts['adaptation_meta_rows_used'] += 1

    # Fold real paired counterfactual note outcomes (`causal_note_outcomes.jsonl`) per domain.
    causal_by_domain: dict[str, dict[str, float]] = defaultdict(
        lambda: {'total': 0.0, 'helped': 0.0, 'hurt': 0.0, 'neutral': 0.0, 'delta_sum': 0.0}
    )
    causal_seen: set[tuple[str, str, str]] = set()
    causal_files: list[Path] = []
    for rdir in run_dirs:
        for cand in (
            Path(rdir) / 'causal_note_outcomes.jsonl',
            Path(rdir) / 'exports' / 'causal_note_outcomes.jsonl',
        ):
            if cand.is_file():
                causal_files.append(cand)
    for dom_dir in sync_priors_to:
        cand = Path(dom_dir) / '.natlang' / 'kb' / 'causal_note_outcomes.jsonl'
        if cand.is_file():
            causal_files.append(cand)
    for cf in causal_files:
        for row in _iter_jsonl(cf):
            tid = str(row.get('taskId') or row.get('task_id') or '')
            sgrp = str(row.get('sourceGroup') or row.get('source_group') or '')
            if _is_excluded_ids((tid, sgrp), excluded):
                continue
            nid = str(row.get('noteId') or row.get('note_id') or '')
            dom = str(row.get('domain') or '').strip()
            if not dom:
                ns = str(row.get('namespace') or '')
                if '/domains/' in ns:
                    dom = ns.split('/domains/', 1)[1].split('/', 1)[0]
            dedup_k = (dom, tid, nid)
            if tid and nid and dedup_k in causal_seen:
                continue
            if tid and nid:
                causal_seen.add(dedup_k)
            lbl = str(row.get('label') or 'neutral').strip().lower()
            delta = float(row.get('deltaScore') if row.get('deltaScore') is not None else (row.get('delta_score') or 0.0))
            for key in ('_global', *([dom] if dom else [])):
                cs = causal_by_domain[key]
                cs['total'] += 1.0
                if lbl == 'helped':
                    cs['helped'] += 1.0
                elif lbl == 'hurt':
                    cs['hurt'] += 1.0
                else:
                    cs['neutral'] += 1.0
                cs['delta_sum'] += delta

    def _summarize_methods(
        raw_stats: Mapping[str, Mapping[str, float]],
        prior_stats: Mapping[str, Mapping[str, float]] | None = None,
        shrink_k: float = 5.0,
    ) -> tuple[dict[str, dict[str, Any]], list[str]]:
        all_methods = set(raw_stats.keys()) | (set(prior_stats.keys()) if prior_stats else set())
        out_m: dict[str, dict[str, Any]] = {}
        ordered_keys = sorted(
            all_methods,
            key=lambda mk: -(
                (
                    raw_stats.get(mk, {}).get('admitted', 0.0)
                    + (shrink_k * (prior_stats[mk]['admitted'] / max(prior_stats[mk]['total'], 1.0)) if prior_stats and mk in prior_stats else 0.0)
                )
                / max(raw_stats.get(mk, {}).get('total', 0.0) + (shrink_k if prior_stats and mk in prior_stats else 0.0), 1.0)
            ),
        )
        parts: list[str] = []
        for m in ordered_keys:
            st = raw_stats.get(m, {'total': 0.0, 'admitted': 0.0, 'pass_lift_sum': 0.0, 'score_lift_sum': 0.0, 'token_sum': 0.0})
            tot = int(st['total'])
            adm = int(st['admitted'])
            if prior_stats and m in prior_stats and tot < int(shrink_k):
                pst = prior_stats[m]
                p_rate = pst['admitted'] / max(pst['total'], 1.0)
                p_lift = pst['pass_lift_sum'] / max(pst['total'], 1.0)
                rate = (adm + shrink_k * p_rate) / (tot + shrink_k)
                mean_lift = (st['pass_lift_sum'] + shrink_k * p_lift) / (tot + shrink_k)
            else:
                rate = adm / max(tot, 1)
                mean_lift = st['pass_lift_sum'] / max(tot, 1)
            eff_lift_sum = st['pass_lift_sum'] if abs(st['pass_lift_sum']) > 1e-9 else st['score_lift_sum']
            lift_per_1k = (eff_lift_sum / max(st['token_sum'] / 1000.0, 1.0)) if st['token_sum'] > 0 else 0.0
            out_m[m] = {
                'total': tot,
                'admitted': adm,
                'admissionRate': round(rate, 4),
                'meanPassLift': round(mean_lift, 4),
                'liftPer1kTokens': round(lift_per_1k, 6),
            }
            if tot > 0:
                tok_tag = f', lift/1k={lift_per_1k:.4f}' if st['token_sum'] > 0 else ''
                parts.append(f'{m}: {adm}/{tot} admitted ({round(rate * 100, 1)}%{tok_tag})')
        return out_m, parts

    def _causal_summary(key: str) -> dict[str, Any] | None:
        cs = causal_by_domain.get(key)
        if not cs or cs['total'] <= 0:
            return None
        tot = int(cs['total'])
        helped = int(cs['helped'])
        hurt = int(cs['hurt'])
        neutral = int(cs['neutral'])
        decisive = helped + hurt
        return {
            'total': tot,
            'helped': helped,
            'hurt': hurt,
            'neutral': neutral,
            'meanDelta': round(cs['delta_sum'] / tot, 4),
            'causalHelpRate': round(helped / decisive, 4) if decisive > 0 else None,
        }

    methods_out, summary_parts = _summarize_methods(method_stats)
    by_family_out: dict[str, dict[str, Any]] = {}
    for fam, fstats in sorted(by_family_stats.items()):
        fm, _ = _summarize_methods(fstats)
        if fm:
            by_family_out[fam] = fm

    def _build_priors_payload(domain_name: str | None = None) -> dict[str, Any]:
        if domain_name and domain_name in by_domain_stats:
            dom_methods, dom_parts = _summarize_methods(by_domain_stats[domain_name], prior_stats=method_stats, shrink_k=5.0)
            active_methods = dom_methods
            active_parts = dom_parts or summary_parts
        else:
            active_methods = methods_out
            active_parts = summary_parts
        ckb = _causal_summary(domain_name) if domain_name else _causal_summary('_global')
        if ckb is None:
            ckb = _causal_summary('_global')
        causal_note = ''
        if ckb and (ckb['helped'] + ckb['hurt']) > 0:
            causal_note = f" | paired causal KB: helped={ckb['helped']}, hurt={ckb['hurt']}, meanDelta={ckb['meanDelta']:+.3f}"
        return {
            'schema': 'natlang.adaptation-priors/1',
            'updatedAt': _utc_now_iso(),
            **({'domain': domain_name} if domain_name else {}),
            'methods': active_methods,
            **({'byTaskFamily': by_family_out} if by_family_out else {}),
            **({'causalKb': ckb} if ckb else {}),
            'summary': (
                '; '.join(active_parts)
                + causal_note
                + ' — prefer typed .nl callable folders (with crisp .ts only for exact external mechanics) and causally verified kb.add pointers before broad SKILL.md edits.'
                if active_parts
                else ''
            ),
        }

    priors_payload = _build_priors_payload(None)
    (out_dir / 'adaptation-priors.json').write_text(json.dumps(priors_payload, indent=2) + '\n', encoding='utf-8')
    for dom_dir in sync_priors_to:
        dom_path = Path(dom_dir)
        dom_payload = _build_priors_payload(dom_path.name)
        target = dom_path / '.natlang' / 'adaptation-priors.json'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(dom_payload, indent=2) + '\n', encoding='utf-8')

    summary = {
        'schema': 'natlang.evolve-adaptation-pipeline-summary/1',
        'run_dirs': [str(Path(d).resolve()) for d in run_dirs],
        'out_dir': str(out_dir),
        'exclusion_sources': excl_sources,
        'exclusion_count': len(excluded),
        'hkb_writer_identity': resolved_writer_identity,
        'hkb_encoder': hkb_encoder_meta,
        'counts': counts,
        'adaptation_priors': priors_payload,
    }
    (out_dir / 'pipeline_summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    return summary


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Build OPSD call twins, verifier-guided repair rollouts, dual-view HKB overlay, Librarian SFT, and adaptation priors from evolve runs.'
    )
    parser.add_argument('--run-dir', action='append', type=Path, required=True, help='Evolve run directory (repeatable)')
    parser.add_argument('--out-dir', type=Path, required=True, help='Output directory for adaptation training artifacts')
    parser.add_argument('--manifest', action='append', default=[], help='Held-out manifest.json path(s)')
    parser.add_argument('--exclusions', action='append', type=Path, default=[], help='Additional exclusions.json path(s)')
    parser.add_argument('--sync-priors-to', action='append', type=Path, default=[], help='Domain dir(s) to receive .natlang/adaptation-priors.json')
    parser.add_argument(
        '--encoder-mode',
        choices=('auto', 'neural', 'pplx', 'position-memory', 'trigram'),
        default='auto',
        help='HKB overlay writer backend (default: auto -> real neural PPLXBlockEncoder / Position-Memory writer)',
    )
    parser.add_argument(
        '--test-trigram-encoder',
        action='store_true',
        help='Explicitly opt into the toy deterministic trigram encoder for offline unit tests only',
    )
    parser.add_argument('--pplx-model-id', default=DEFAULT_PPLX_MODEL_ID, help='HF model id for PPLXBlockEncoder')
    parser.add_argument('--pplx-revision', default=None, help='Pinned HF revision SHA for PPLXBlockEncoder (auto-discovered from local HF cache when omitted)')
    parser.add_argument('--warmstart-dir', type=Path, default=None, help='Optional hindsight-kb warmstart directory containing writer_H.pt')
    parser.add_argument('--writer-checkpoint', type=Path, default=None, help='Optional trained Position-Memory / HKB writer checkpoint (.pt or dir)')
    parser.add_argument('--encoder-device', default='auto', help='Device for neural HKB writer (auto, cpu, cuda)')
    parser.add_argument(
        '--priors-only',
        action='store_true',
        help='Only compute and sync adaptation-priors.json (skip writing multi-GB OPSD/HKB/Librarian artifacts)',
    )
    args = parser.parse_args(argv)

    summary = build_evolve_adaptation_artifacts(
        run_dirs=args.run_dir,
        out_dir=args.out_dir,
        manifest_paths=args.manifest,
        exclusion_paths=args.exclusions,
        sync_priors_to=args.sync_priors_to,
        encoder_mode=args.encoder_mode,
        test_trigram_encoder=args.test_trigram_encoder,
        pplx_model_id=args.pplx_model_id,
        pplx_revision=args.pplx_revision,
        warmstart_dir=args.warmstart_dir,
        writer_checkpoint=args.writer_checkpoint,
        encoder_device=args.encoder_device,
        priors_only=args.priors_only,
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
