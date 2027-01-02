"""Recipe T2: train the site compiler on real calls (``plans/NATLANG_COMPILER.md`` §9.4).

    python -m natlang_neuralese.compiler.run_t2 prepare --collections DIR [DIR ...] [--call-level DIR ...] --out ROWS.jsonl
    python -m natlang_neuralese.compiler.run_t2 train --rows ROWS.jsonl --checkpoint CK --base HF_DIR --out RUN

``prepare`` (no model): the calls of collected rollouts (``collect/*/groups/*/rollouts.jsonl``) whose rendered request
carries a site header (``compiled_site.site_header``) and whose episode succeeded, plus Engine A's verified call-level
teacher answers (``call_level_engine.py teach``: ``DIR/call-level.jsonl.zst``; the teacher's verified answer is the
target, its reasoning is not trained). Tasks excluded from training by ``held_eval.training_exclusion_ids`` (held-v3/v4
and reservations, siblings by split and source group, over the collections' own case rows) are left out; a call-level
row whose task has no case row in the given collections is left out too (fail closed). Calls importing an episode's
native state are left out and counted. Each site keeps at most ``--per-site`` calls; sites are split by a hash of their
header into train sites and unseen dev sites, and every train site leaves its last call (by hash) for dev.

``train``: the frozen policy as the Python native engine (serving dtype); per site the header's text state written in
its real call (cached in RUN/store); one shared ``xs`` adapter basis, learned jointly by default (``LearnedBankBasis``,
``--no-learn-basis`` keeps the weight-SVD basis); ``CompiledSiteHead`` (FP32) trained with AdamW (FP32 masters) on the native graph CE
of the verified reply under the compiled stack, with independent ``kv_drop`` / ``adapter_drop``. A teacher reply's
think block (empty or not) and lead-in, and an own reply's unsampled empty think block, are zero-weight context
(``serve.targets.target_context_end``; ``--no-mask-non-student-context`` opts out). Each row of a batch counts by its
target tokens up to ``--row-token-cap`` (``--loss-weighting rows``: equally). Alongside, by default:
- Live-KB: each row gets slots from related peers (same family or same site; never its own task or a source-group
  sibling), filled by similarity from the writer's key index of the train pool (``--kb-index-every``) where it has too
  few, and unrelated distractors encoded with gradient (``--no-kb-neg-grad``); ``--null-kb-prob`` of rows see
  distractors only (restraint). The writer is hindsight-kb's
  pplx ``H``/``Q`` warm-started from 000000002 (``--writer-backend pplx --warmstart-dir --pplx-revision``; fresh
  ``value_head`` and poolers at ``--lr``, warm encoders at ``--warm-lr``; FP32 masters via MasterAdamW); the embedding
  stand-in (``--writer-backend embed``) runs only on CPU, for unit tests.
- FO-MAML every ``--meta-every`` steps on a multi-call site: inner SGD on ``z_site`` over the support calls, the query
  call's loss at ``z0 + sg(z_K - z0)`` into the encoder, head and basis, plus a Reptile pull.
- Compositional cores every ``--comp-every`` steps: a call compiled as ``C_scope + C_body`` (signature line and
  instructions body compiled separately, summed in the shared basis) with the full header's state residual.
Receipts in RUN: ``train.jsonl`` (one line per step), ``ablation.jsonl`` (base / joint / kv-only / adapter-only /
site-blind mean core / whole shuffled site / shuffled site slots / shuffled KB slots on dev calls of seen and unseen
sites, overall, by source kind and token-weighted: the mandatory shuffled-memory check),
``receipt.json`` (code and hindsight-kb provenance, engine identity, data digest, config, exclusion funnel) and a
compiled release of one dev site (``release/``) for the engine parity check. ``learner-state.pt`` (head, basis, writer,
optimizer, order, RNG) is saved atomically every ``--state-every`` steps and a rerun resumes from it.
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import json
import math
import os
import random
import time
from pathlib import Path

import torch

from .call_query import experience_query_text

RECEIPT_SCHEMA = 'natlang.compiler.t2-receipt/2'
# /3 (2026-11-26): non-student target context masked, token-weighted rows, similarity-filled Live-KB positives with
# distractor gradients. A learner state saved under another objective is not resumed (a head fit to /2 learned one
# global adapter under the wrong objective; T2 restarts from the warm start).
OBJECTIVE = 'unified-compiler-live-kb-maml-compositional/4'


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _jsonl(path, *, skip_corrupt: bool = False, on_corrupt=None):
    p = Path(path)
    if str(p).endswith('.zst'):
        import io
        import zstandard as zstd
        with p.open('rb') as raw:
            try:
                with zstd.ZstdDecompressor().stream_reader(raw) as reader:
                    for line in io.TextIOWrapper(reader, encoding='utf-8', errors='replace' if skip_corrupt else 'strict'):
                        if not line.strip():
                            continue
                        try:
                            yield json.loads(line)
                        except json.JSONDecodeError:
                            if not skip_corrupt:
                                raise
                            if on_corrupt is not None:
                                on_corrupt(str(p))
            except (zstd.ZstdError, EOFError, UnicodeDecodeError):
                if not skip_corrupt:
                    raise
                if on_corrupt is not None:
                    on_corrupt(str(p))
    else:
        with p.open(encoding='utf-8', errors='replace' if skip_corrupt else 'strict') as handle:
            for line in handle:
                if not line.strip():
                    continue
                try:
                    yield json.loads(line)
                except json.JSONDecodeError:
                    if not skip_corrupt:
                        raise
                    if on_corrupt is not None:
                        on_corrupt(str(p))


def _experience_summary(header: str, target: dict) -> str:
    """Compact verified demonstration text encoded by the Live-KB writer."""
    sig = header.splitlines()[0] if header else ''
    content = ''
    if isinstance(target, dict):
        if target.get('content'):
            content = str(target['content'])[:240]
        elif target.get('tool_calls'):
            tc = target['tool_calls'][0]
            fn = tc.get('function', {}) if isinstance(tc, dict) else {}
            content = f"{fn.get('name', '')}({str(fn.get('arguments', ''))[:200]})"
    return f'{sig}\nVerified reply: {content}'.strip()


def native_state_refs(messages) -> list[str]:
    """Collect every ``native_state`` block id referenced inside a call's messages (Neuralese values & compactions)."""
    refs: list[str] = []
    def walk(value):
        if isinstance(value, dict):
            if value.get('type') == 'native_state' and value.get('id'):
                refs.append(str(value['id']))
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)
    walk(messages)
    return list(dict.fromkeys(refs))


def imports_native_state(messages):
    """Whether a call's messages carry a native-state part (an episode's Neuralese value or compaction capture)."""
    return bool(native_state_refs(messages))


def _block_file_exists(store_dir: Path, block_id: str) -> bool:
    if '_' not in block_id:
        return False
    suffix = block_id.split('_', 1)[1]
    return (store_dir / 'blocks' / suffix[:2] / f'{block_id}.safetensors').is_file()


def _scan_group_rollouts(
    group: str,
    valid_cases: set[str],
    excluded: set[str],
    max_prompt_tokens: int,
    store_dir: str | None,
    admit_native_state: bool,
    skip_corrupt: bool,
) -> tuple[dict[str, int], dict[str, list[dict]]]:
    """Scan one collection group's rollouts file into per-site rows and funnel counts."""
    from ..rl.episode_files import group_rollouts
    from .compiled_site import site_binding, site_header, split_compositional_header

    counts = {
        'rollouts': 0, 'corrupt_rollout_lines': 0, 'held_excluded_rollouts': 0,
        'unknown_case_rollouts': 0, 'failed_rollouts': 0, 'calls': 0, 'no_header': 0,
        'imports_native_state': 0, 'admitted_native_state': 0, 'too_long': 0, 'kept_calls': 0,
    }
    by_site: dict[str, list[dict]] = {}
    path = group_rollouts(group)       # raw or compacted (rollouts.jsonl.zst)
    if path is None:
        return counts, by_site

    def _on_corrupt(_p: str) -> None:
        counts['corrupt_rollout_lines'] += 1

    for rollout in _jsonl(path, skip_corrupt=skip_corrupt, on_corrupt=_on_corrupt):
        if not isinstance(rollout, dict) or 'task_id' not in rollout:
            counts['corrupt_rollout_lines'] += 1
            continue
        counts['rollouts'] += 1
        task = rollout['task_id']
        if task not in valid_cases:
            counts['unknown_case_rollouts'] += 1   # no case row to check its held closure: fail closed
            continue
        if task in excluded:
            counts['held_excluded_rollouts'] += 1
            continue
        if rollout.get('outcome') != 'task_success':
            counts['failed_rollouts'] += 1
            continue
        for index, turn in enumerate(rollout.get('turns') or ()):
            counts['calls'] += 1
            sampling = turn.get('sampling') or {}
            header = site_header(turn.get('messages') or [])
            if header is None or not sampling:
                counts['no_header'] += 1
                continue
            state_refs = native_state_refs(turn['messages'])
            resolved_store = None
            if state_refs:
                # Fix #2: admit Neuralese/compacted calls when every referenced block exists on disk (fail-closed if missing).
                candidate_stores = []
                if store_dir:
                    candidate_stores.append(Path(store_dir))
                candidate_stores.append(Path(group).parents[1] / 'actor' / 'store')
                if admit_native_state:
                    for st in candidate_stores:
                        if st.is_dir() and all(_block_file_exists(st, bid) for bid in state_refs):
                            resolved_store = str(st.resolve())
                            break
                if resolved_store is None:
                    counts['imports_native_state'] += 1
                    continue
                counts['admitted_native_state'] += 1
            tokens = sum(len(part.get('token_ids') or ()) for part in sampling.get('prompt') or ())
            if tokens > max_prompt_tokens:
                counts['too_long'] += 1
                continue
            site = _sha(header)
            # Include site in key so multi-round rollouts of the same (task_id, sample, seed, turn)
            # that reach different call sites can never collide across sites in Sites.graphs / KbIndex / ablation.
            key = _sha(json.dumps([site, rollout['task_id'], rollout.get('sample'), rollout.get('seed'), index]))
            sig_hdr, body_hdr = split_compositional_header(header)
            by_site.setdefault(site, []).append({
                'site': site, 'binding': site_binding(header), 'header': header,
                'scope_header': sig_hdr, 'body_header': body_hdr,
                'key': key, 'source_kind': 'rollout',
                'task_id': task, 'family': rollout.get('family') or 'default',
                'source_groups': rollout.get('source_groups') or [],
                'policy': (rollout.get('policy') or {}).get('checkpoint_sha256'),
                'messages': turn['messages'], 'tools': turn.get('tools') or [],
                'target': turn['target'], 'prompt_tokens': tokens,
                **({'native_state_refs': state_refs, 'store_dir': resolved_store} if state_refs else {}),
                'experience_query': experience_query_text(turn, header=header),
                'experience_text': _experience_summary(header, turn['target']),
            })
            counts['kept_calls'] += 1
    return counts, by_site


def prepare(args):
    from concurrent.futures import ProcessPoolExecutor
    from ..rl.held_eval import training_exclusion_ids
    from .compiled_site import site_binding, site_header, split_compositional_header

    groups = sorted({group for pattern in (args.collections or ()) for group in glob.glob(os.path.join(pattern, 'groups', 'g*'))})
    cases = {}
    for group in groups:
        path = Path(group) / 'cases.jsonl'
        if path.exists():
            for row in _jsonl(path):
                cases.setdefault(row['id'], row)
    for extra_cases in (getattr(args, 'cases', None) or ()):
        # case rows, or rows wrapping one (an authored pool's authored.jsonl: {id, task: CASE, ...}); a missing file
        # or a row without a case id fails: held closure is checked over these rows
        for row in _jsonl(extra_cases):
            case = row['task'] if isinstance(row.get('task'), dict) else row
            if not case.get('id'):
                raise ValueError(f'{extra_cases}: a row without a case id')
            cases.setdefault(case['id'], case)

    excluded = training_exclusion_ids(list(cases.values()))
    funnel = {
        'groups': len(groups), 'cases': len(cases), 'excluded_cases': len(excluded),
        'rollouts': 0, 'corrupt_rollout_lines': 0, 'held_excluded_rollouts': 0, 'unknown_case_rollouts': 0, 'failed_rollouts': 0,
        'calls': 0, 'no_header': 0, 'imports_native_state': 0, 'admitted_native_state': 0, 'too_long': 0, 'kept_calls': 0,
        'call_level_rows': 0, 'call_level_unverified': 0, 'call_level_unknown_case': 0,
        'call_level_held_excluded': 0, 'call_level_kept': 0,
    }
    by_site: dict[str, list[dict]] = {}
    skip_corrupt = not bool(getattr(args, 'strict_jsonl', False))
    workers = max(1, int(getattr(args, 'workers', 1) or 1))
    valid_cases = set(cases.keys())
    store_dir_str = str(args.store_dir) if getattr(args, 'store_dir', None) else None
    admit_native_state = bool(getattr(args, 'admit_native_state', True))

    if workers > 1 and len(groups) > 1:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            futs = [
                pool.submit(
                    _scan_group_rollouts, group, valid_cases, excluded,
                    args.max_prompt_tokens, store_dir_str, admit_native_state, skip_corrupt,
                )
                for group in groups
            ]
            results = [f.result() for f in futs]
    else:
        results = [
            _scan_group_rollouts(
                group, valid_cases, excluded,
                args.max_prompt_tokens, store_dir_str, admit_native_state, skip_corrupt,
            )
            for group in groups
        ]

    for counts, group_sites in results:
        for k, v in counts.items():
            funnel[k] += v
        for site, items in group_sites.items():
            by_site.setdefault(site, []).extend(items)

    # Engine A verified call-level teacher answers (the target is the teacher's verified answer, never the policy's)
    for path in (getattr(args, 'call_level', None) or ()):
        path = Path(path)
        for r in _jsonl(path / 'call-level.jsonl.zst' if path.is_dir() else path):
            funnel['call_level_rows'] += 1
            if not r.get('verified'):
                funnel['call_level_unverified'] += 1
                continue
            task = r['task_id']
            if task not in cases:
                # its held closure can only be checked over a real case row (call_level_engine checked it at extract;
                # this run re-checks over the collections it was given): fail closed
                funnel['call_level_unknown_case'] += 1
                continue
            if task in excluded:
                funnel['call_level_held_excluded'] += 1
                continue
            header = site_header(r['messages'])
            if header is None:
                funnel['no_header'] += 1
                continue
            if imports_native_state(r['messages']):
                funnel['imports_native_state'] += 1
                continue
            site = _sha(header)
            sig_hdr, body_hdr = split_compositional_header(header)
            by_site.setdefault(site, []).append({
                'site': site, 'binding': site_binding(header), 'header': header,
                'scope_header': sig_hdr, 'body_header': body_hdr,
                'key': _sha(json.dumps(['call_level', site, r['row_id']])), 'source_kind': 'call_level_teacher',
                'task_id': task, 'family': r.get('family') or 'default', 'source_groups': r.get('source_groups') or [],
                'policy': None, 'teacher': r.get('teacher'), 'messages': r['messages'], 'tools': r.get('tools') or [],
                'target': r['target'], 'prompt_tokens': None,   # no sampled prompt ids: the graph length bounds it
                'experience_query': experience_query_text(r, header=header),
                'experience_text': _experience_summary(header, r['target']),
            })
            funnel['call_level_kept'] += 1
            funnel['kept_calls'] += 1

    rows, sites = [], {'train': 0, 'dev': 0, 'dropped_small': 0}
    for site, calls in sorted(by_site.items()):
        calls = sorted({call['key']: call for call in calls}.values(), key=lambda call: call['key'])[:args.per_site]
        if len(calls) < args.min_per_site:
            sites['dropped_small'] += 1
            continue
        unseen = int(site[:8], 16) % 100 < args.dev_site_percent
        sites['dev' if unseen else 'train'] += 1
        for position, call in enumerate(calls):
            split = 'dev-unseen' if unseen else ('dev-seen' if position == len(calls) - 1 else 'train')
            rows.append({**call, 'split': split})

    if len({row['key'] for row in rows}) != len(rows):
        raise ValueError('prepared T2 rows contain duplicate keys across sites')

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    temporary = out.with_suffix('.tmp')
    with temporary.open('w', encoding='utf-8') as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + '\n')
    os.replace(temporary, out)
    summary = {
        'schema': 'natlang.compiler.t2-rows/2', 'rows': len(rows), 'sites': sites, 'funnel': funnel,
        'splits': {split: sum(1 for row in rows if row['split'] == split) for split in ('train', 'dev-seen', 'dev-unseen')},
        'collections': list(args.collections or ()), 'call_level': [str(p) for p in getattr(args, 'call_level', None) or ()],
        'max_prompt_tokens': args.max_prompt_tokens,
    }
    out.with_suffix('.summary.json').write_text(json.dumps(summary, indent=1, sort_keys=True))
    print(json.dumps(summary, indent=1, sort_keys=True))
    return 0


def _atomic_save(value, path):
    temporary = Path(str(path) + '.tmp')
    torch.save(value, temporary)
    os.replace(temporary, path)


def _write_json(path, value):
    temporary = Path(str(path) + '.tmp')
    temporary.write_text(json.dumps(value, indent=1, sort_keys=True))
    os.replace(temporary, path)


class Sites:
    """Each site's text-initialized header state (and its scope/body part states) and each call's graph row, built
    once and cached in RUN/sites.json (the states themselves live in RUN/store).

    When ``compressed_tokens > 0`` (prompt-compression bottleneck), ``row(row)`` splices a compact
    ``k_eff = min(compressed_tokens, N)``-token zero-initialized stub block in place of the full ``N``-token header
    while ``block(row)`` still returns the full ``N``-token text state for ``HeaderEncoder`` taps and ``full_row(row)``
    builds the unstripped ``N``-token reference graph for ``base_full`` ablation."""

    def __init__(self, engine, run, *, mask_context=True, compressed_tokens: int = 0, divergence_boost: float = 1.0):
        self.engine, self.path, self.mask_context = engine, Path(run) / 'sites.json', mask_context
        self.compressed_tokens = max(0, int(compressed_tokens or 0))
        self.divergence_boost = max(1.0, float(divergence_boost or 1.0))
        self.cache = json.loads(self.path.read_text()) if self.path.exists() else {'states': {}}
        self.cache.setdefault('part_states', {})
        self.cache.setdefault('compressed_states', {})
        self.graphs = {}
        self.full_graphs = {}

    def _row_divergence_kwargs(self, row) -> dict:
        if self.divergence_boost <= 1.0 and row.get('token_weights') is None:
            return {}
        kw: dict = {}
        if row.get('token_weights') is not None:
            kw['token_weights'] = row['token_weights']
        if self.divergence_boost > 1.0:
            kw['divergence_boost'] = self.divergence_boost
            if isinstance(row.get('failed_target'), dict):
                kw['failed_target'] = row['failed_target']
            elif (
                isinstance(row.get('divergence'), dict)
                and row['divergence'].get('granularity') == 'tokenizer'
                and row['divergence'].get('divergence_token_indices')
            ):
                kw['divergence_indices'] = row['divergence']['divergence_token_indices']
        return kw

    def _hydrate_episode_states(self, row):
        """Ensure admitted episode ``native_state`` blocks live in ``engine.store`` before rendering or graph build."""
        refs = row.get('native_state_refs') or ()
        src_store = row.get('store_dir')
        if not refs or not src_store:
            return
        from ..serve.store import read_native_state_file
        src_root = Path(src_store)
        for bid in refs:
            if self.engine.store.get_native_state(bid) is not None:
                continue
            suffix = bid.split('_', 1)[1]
            src_file = src_root / 'blocks' / suffix[:2] / f'{bid}.safetensors'
            if not src_file.is_file():
                raise FileNotFoundError(f'admitted native_state {bid} missing from {src_file}')
            rec = read_native_state_file(src_file, bid)
            self.engine.store.put_native_state(rec.load())

    def state(self, row):
        from .compiled_site import init_header_state
        self._hydrate_episode_states(row)
        ident = self.cache['states'].get(row['site'])
        if ident is None or self.engine.store.get_native_state(ident) is None:
            ident = init_header_state(self.engine, row['messages'], row['tools'], row['header'])
            self.cache['states'][row['site']] = ident
            _write_json(self.path, self.cache)
        return ident

    def compressed_state(self, row):
        """Zero-valued ``k_eff``-token stub state replacing the full ``N``-token header when ``compressed_tokens > 0``."""
        from .compiled_site import make_compressed_stub_block
        if self.compressed_tokens <= 0:
            return self.state(row)
        cache_key = f"{row['site']}:k{self.compressed_tokens}"
        ident = self.cache['compressed_states'].get(cache_key)
        if ident is None or self.engine.store.get_native_state(ident) is None:
            init_block = self.block(row)
            stub = make_compressed_stub_block(init_block, self.compressed_tokens)
            ident = self.engine.store.put_native_state(stub).id
            self.cache['compressed_states'][cache_key] = ident
            _write_json(self.path, self.cache)
        return ident

    def part_block(self, row, text):
        """The text state of one part of the header (its signature line or instructions body), written in the real
        call as the header's own state is (``init_header_state``)."""
        from .compiled_site import init_header_state
        self._hydrate_episode_states(row)
        key = _sha(json.dumps([row['site'], text]))
        ident = self.cache['part_states'].get(key)
        if ident is None or self.engine.store.get_native_state(ident) is None:
            ident = init_header_state(self.engine, row['messages'], row['tools'], text)
            self.cache['part_states'][key] = ident
            _write_json(self.path, self.cache)
        return self.engine.store.get_native_state(ident).block

    def block(self, row):
        return self.engine.store.get_native_state(self.state(row)).block

    def full_row(self, row):
        """Unstripped ``N``-token reference graph (for ``base_full`` ablation in prompt-compression mode)."""
        from .compiled_site import site_graph
        cache_key = (row['site'], row['key'])
        if cache_key not in self.full_graphs:
            state = self.state(row)
            block = self.engine.store.get_native_state(state).block
            graph = site_graph(self.engine, row['messages'], row['tools'], row['target'], row['header'], state,
                               len(block.token_ids), graph_id=f"t2full:{row['site'][:12]}:{row['key']}",
                               source_groups=row['source_groups'] or [row['task_id']],
                               own=row.get('source_kind') == 'rollout', mask_context=self.mask_context,
                               extra_state_ids=row.get('native_state_refs') or (),
                               **self._row_divergence_kwargs(row))
            self.full_graphs[cache_key] = {
                'graph': graph, 'state_id': state, 'stub_block': block,
                'header_tokens': len(block.token_ids), 'compiled_header_tokens': len(block.token_ids),
            }
        return self.full_graphs[cache_key]

    def row(self, row):
        from .compiled_site import site_graph
        cache_key = (row['site'], row['key'])
        if cache_key not in self.graphs:
            init_state = self.state(row)
            init_block = self.engine.store.get_native_state(init_state).block
            header_tokens = len(init_block.token_ids)
            if self.compressed_tokens > 0:
                state = self.compressed_state(row)
                stub_block = self.engine.store.get_native_state(state).block
                compiled_tokens = len(stub_block.token_ids)
            else:
                state = init_state
                stub_block = init_block
                compiled_tokens = header_tokens
            # a rollout's reply is the policy's own sample; a call-level row's is the teacher's (its empty think block
            # and the token after it are context: serve.targets.target_context_end)
            graph = site_graph(self.engine, row['messages'], row['tools'], row['target'], row['header'], state,
                               compiled_tokens, graph_id=f"t2:{row['site'][:12]}:{row['key']}",
                               source_groups=row['source_groups'] or [row['task_id']],
                               own=row.get('source_kind') == 'rollout', mask_context=self.mask_context,
                               extra_state_ids=row.get('native_state_refs') or (),
                               **self._row_divergence_kwargs(row))
            node = graph['nodes'][0]
            target_len = sum(1 for w in node['target_weights'] if w > 0)
            prompt_compiled = max(0, len(node['token_ids']) - target_len) + compiled_tokens
            prompt_full = prompt_compiled + (header_tokens - compiled_tokens)
            self.graphs[cache_key] = {
                'graph': graph,
                'state_id': state,
                'stub_block': stub_block,
                'header_tokens': header_tokens,
                'compiled_header_tokens': compiled_tokens,
                'prompt_tokens_full': prompt_full,
                'prompt_tokens_compiled': prompt_compiled,
            }
        return self.graphs[cache_key]


def _disambiguate_row_keys(rows: list[dict]) -> int:
    """Guarantee globally unique ``row['key']`` across all sites (even for legacy prepared files whose rollout
    keys omitted ``site``), while preserving exact row ordering and leaving non-colliding keys untouched."""
    from collections import Counter
    counts = Counter(row['key'] for row in rows)
    if all(v == 1 for v in counts.values()):
        return 0
    seen: set[str] = set()
    changed = 0
    for row in rows:
        k = row['key']
        if counts[k] > 1:
            cand = _sha(json.dumps([row['site'], k]))
            idx = 0
            while cand in seen:
                idx += 1
                cand = _sha(json.dumps([row['site'], k, idx]))
            row['key'] = cand
            seen.add(cand)
            changed += 1
        else:
            seen.add(k)
    return changed


def resolve_warmup_schedule(
    steps: int,
    warmup: int,
    kb_warmup_steps: int,
    *,
    allow_unscaled: bool = False,
) -> tuple[int, int, bool]:
    """Scale LR warmup and KB warmup to fit ``steps`` when defaults exceed the run budget.

    Prevents short proofs (e.g. ``--steps 100`` with default ``--warmup 200 --kb-warmup-steps 250``) from
    ending at half LR with the adapter branch still disabled. Set ``allow_unscaled=True`` to opt out.
    """
    n_steps = max(1, int(steps))
    eff_warmup = max(0, int(warmup))
    eff_kb = max(0, int(kb_warmup_steps))
    scaled = False
    if not allow_unscaled and n_steps > 1:
        if eff_warmup >= n_steps:
            eff_warmup = min(eff_warmup, max(1, n_steps // 10))
            scaled = True
        if eff_kb > 0 and eff_kb >= n_steps:
            eff_kb = 0 if n_steps <= 2 else min(eff_kb, max(1, n_steps // 5))
            scaled = True
    return eff_warmup, eff_kb, scaled


def _lr_scale(step: int, warmup: int, total_steps: int) -> float:
    if step < warmup:
        return float(step + 1) / float(max(1, warmup))
    progress = min(1.0, float(step - warmup) / float(max(1, total_steps - warmup)))
    return 0.1 + 0.9 * 0.5 * (1.0 + math.cos(math.pi * progress))


def target_tokens(site):
    """The target weight mass of a site row's graph (its supervised reply tokens)."""
    return float(sum(site['graph']['nodes'][0]['target_weights']))


def row_loss_scales(counts, weighting, cap):
    """Per-row loss scales of one batch (each row's loss is its per-token mean CE). ``tokens``: each row counts by its
    target tokens, at most ``cap`` (0: no cap), so the batch loss is a token mean in which one long trace cannot take
    the whole batch; ``rows``: every row counts equally (a 3-token label as much as a 3,000-token rollout)."""
    if weighting == 'rows':
        return [1. / len(counts)] * len(counts)
    mass = [min(c, cap) if cap else c for c in counts]
    total = sum(mass)
    return [m / total for m in mass] if total > 0 else [1. / len(counts)] * len(counts)


def eval_rng(seed, row):
    """The Live-KB draw of one dev row: seeded by the run seed and the row, so every row sees its own peers and the
    same ones at every eval."""
    return random.Random(_sha(json.dumps([int(seed), row['key']])))


def _means(per_row, arms, rows=None):
    rows = per_row if rows is None else rows
    out = {}
    for arm in arms:
        values = [r[arm] for r in rows if r.get(arm) is not None]
        out[arm] = sum(values) / len(values) if values else None
    return out


def _token_means(per_row, arms):
    out = {}
    for arm in arms:
        pairs = [(r[arm], r['target_tokens']) for r in per_row if r.get(arm) is not None]
        mass = sum(n for _, n in pairs)
        out[arm] = sum(v * n for v, n in pairs) / mass if mass else None
    return out


ABLATION_ARMS = ('base_full', 'base', 'joint', 'joint_no_kb', 'joint_no_support', 'kv_only', 'adapter_only', 'mean_core', 'shuffled', 'shuffled_slots', 'shuffled_kb', 'shuffled_support')


def support_trace_summary(row: dict) -> str:
    """Compact verified execution-trace summary of one call for support-trace conditioning.

    Combines the site signature, a short snippet of the call-specific input/context after the header, and the
    verified action/answer so the compiler receives real behavioral signal beyond static prompt text."""
    header = row.get('header') or ''
    sig = header.splitlines()[0] if header else ''
    user_snippet = ''
    for msg in row.get('messages') or ():
        if msg.get('role') == 'user' and isinstance(msg.get('content'), str):
            body = msg['content'].replace(header, '').strip()
            if body:
                user_snippet = body[:180]
                break
    exp = row.get('experience_text') or _experience_summary(header, row.get('target') or {})
    if user_snippet:
        return f'{sig}\nInput: {user_snippet}\n{exp}'.strip()
    return exp


def build_support_trace_slots(
    engine,
    writer,
    row: dict,
    pool: list[dict],
    *,
    k_support: int = 2,
    rng: random.Random | None = None,
    chosen: list[str] | None = None,
) -> dict[str, torch.Tensor]:
    """Encode 1..``k_support`` verified same-site support trace summaries (strictly disjoint task & source_groups)."""
    if writer is None or int(k_support) <= 0:
        return {}
    from .live_kb_writer import _shares_closure
    cands = [
        cand for cand in pool
        if cand.get('site') == row.get('site') and not _shares_closure(row, cand)
    ]
    if not cands:
        return {}
    if rng is None:
        picks = cands[:int(k_support)]
    elif len(cands) <= int(k_support):
        picks = list(cands)
    else:
        picks = rng.sample(cands, int(k_support))
    if chosen is not None:
        chosen.extend(str(p.get('key', '')) for p in picks)
    texts = [support_trace_summary(p) for p in picks]
    z_sup, _k_sup = writer.encode_experience_texts(engine, texts)
    z_sup = z_sup.unsqueeze(0)                                          # [1, M_sup, d]
    m = z_sup.shape[1]
    device = z_sup.device
    return {
        'z_support': z_sup,
        'w_support': torch.ones((1, m), dtype=torch.float32, device=device),
        'support_valid': torch.ones((1, m), dtype=torch.bool, device=device),
    }


def site_decorrelation_loss(z_sites: list[torch.Tensor], *, var_floor: float = 0.5) -> torch.Tensor | None:
    """VICReg-style batch decorrelation over distinct sites' mean slot vectors ``[1, M, d]``.

    Prevents ``HeaderEncoder`` from collapsing distinct sites to a single global vector (observed in run1 where
    pairwise cosine hit 0.998): penalizes squared off-diagonal cosine similarity between distinct sites and keeps
    per-dimension std above ``var_floor``. Returns None when fewer than 2 distinct sites are present."""
    if len(z_sites) < 2:
        return None
    pooled = torch.cat([z.float().mean(dim=1) for z in z_sites], dim=0)   # [K, d]
    normed = torch.nn.functional.normalize(pooled, dim=-1)
    gram = normed @ normed.t()                                            # [K, K]
    k = gram.shape[0]
    off_mask = ~torch.eye(k, dtype=torch.bool, device=gram.device)
    cos_pen = gram[off_mask].pow(2).mean()
    std = torch.sqrt(pooled.var(dim=0, unbiased=False) + 1e-4)
    var_pen = torch.nn.functional.relu(float(var_floor) - std).mean()
    return cos_pen + var_pen


def mean_site_cosine(encoded_slots: dict) -> float | None:
    """Mean off-diagonal cosine similarity between distinct sites' mean slot vectors (collapse diagnostic)."""
    if len(encoded_slots) < 2:
        return None
    vecs = torch.cat([z.detach().float().mean(dim=1) for z, _ in encoded_slots.values()], dim=0)
    normed = torch.nn.functional.normalize(vecs, dim=-1)
    gram = normed @ normed.t()
    off = ~torch.eye(gram.shape[0], dtype=torch.bool, device=gram.device)
    return float(gram[off].mean())


def _seed_kb_query_text(row: dict) -> str:
    """Query text for ``SeedKnowledgeBase`` with Natlang wrapper boilerplate stripped."""
    from .hkb_bridge import strip_seed_kb_query_boilerplate
    raw = experience_query_text(row)
    return strip_seed_kb_query_boilerplate(raw)


def _merge_seed_kb_slots(seed_kb, writer, engine, row, kb_args: dict, *, max_slots: int = 4, prior_sigma: float = 0.25,
                         precision_ref_sigma: float = 1.0, device: torch.device | str = 'cpu',
                         chosen_out: list | None = None, stats_out: dict | None = None) -> dict:
    """Retrieve pre-embedded 000000002 spatial slots from ``seed_kb`` and prepend them to ``kb_args``."""
    if seed_kb is None or writer is None or int(max_slots) <= 0:
        return kb_args
    query_text = _seed_kb_query_text(row)
    with torch.no_grad():
        q_vec = writer.encode_query_texts(engine, [query_text])[0]
        sz, sk, sw, sv, sls, seed_ids = seed_kb.retrieve_variational_slots(
            q_vec, exclude_tasks=(str(row.get('task_id', '')),),
            max_slots=int(max_slots), device=device, prior_sigma=prior_sigma, return_ids=True,
        )
    has_hit = bool(sv.any())
    if stats_out is not None:
        stats_out['seed_hit'] = has_hit
        if has_hit:
            from .variational_kb import precision_confidence
            valid_ls = sls[0, sv[0]]
            stats_out['seed_mean_sigma'] = float(torch.exp(valid_ls).mean().item())
            stats_out['seed_mean_precision'] = float(
                precision_confidence(valid_ls, ref_sigma=float(precision_ref_sigma)).mean().item()
            )
    if not has_hit:
        return kb_args
    if chosen_out is not None:
        for sid in seed_ids:
            chosen_out.append(f'seed:{sid}')
    if not kb_args or kb_args.get('z_kb') is None or kb_args['z_kb'].shape[1] == 0:
        return {'z_kb': sz, 'k_kb': sk, 'w_kb': sw, 'kb_valid': sv, 'log_sigma_kb': sls}
    merged = {
        'z_kb': torch.cat([sz, kb_args['z_kb'].to(device)], dim=1),
        'k_kb': torch.cat([sk, kb_args['k_kb'].to(device)], dim=1),
        'w_kb': torch.cat([sw, kb_args['w_kb'].to(device)], dim=1),
        'kb_valid': torch.cat([sv, kb_args['kb_valid'].to(device)], dim=1),
    }
    if kb_args.get('log_sigma_kb') is not None:
        merged['log_sigma_kb'] = torch.cat([sls, kb_args['log_sigma_kb'].to(device)], dim=1)
    else:
        default_ls = float(getattr(writer, 'init_log_sigma', -1.4))
        merged['log_sigma_kb'] = torch.cat([sls, torch.full_like(kb_args['z_kb'].to(device), default_ls)], dim=1)
    return merged


def ablation(engine, head, sites, rows, adapter_id, step, others, *, basis_module=None, writer=None, peer_pool=(),
             seed=0, index=None, k_pos=2, k_neg=2, sim_threshold=0.15, temperature=0.05, min_fallback_sim=None,
             seed_kb=None, seed_kb_slots=4, k_support=0):
    """Mean dev CE per arm, overall, by ``source_kind`` and token-weighted.

    - ``base_full`` (when ``compressed_tokens > 0``): the unstripped ``N``-token text state with a zero core (0% token
      savings reference); ``base``: the uncompiled call (or stripped ``k_eff``-token zero state in compressed mode);
      ``joint``: the full compiled stack; ``kv_only`` / ``adapter_only``: one reader half.
    - ``mean_core``: the site-blind control: no state residual and the adapter-only cores averaged over the dev rows,
      the same for every row. A compiler whose ``adapter_only`` does not beat it has learned one global adapter.
    - ``shuffled``: the whole compiled site of another dev site swapped in (its site slots, slot weights and Live-KB
      slots); ``shuffled_slots``: only its site slots (the row keeps its own slot weights and KB).
    - ``shuffled_kb``: another row's Live-KB slots, from a row whose peers differ from this row's own; rows with no
      such row are listed in ``shuffled_kb_unavailable``.
    - ``shuffled_support`` (when ``k_support > 0``): another site's support trace slots swapped in.
    A compiler whose real slots do not beat the shuffled ones is a defect (AGENTS.md: a span that ablation cannot tell
    from shuffled state). Also reports exact header & prompt token savings / compression ratio."""
    from .compiled_site import init_block_values, site_loss
    from .live_kb_writer import build_live_kb_slots, build_live_kb_slots_variational
    head.eval()
    if writer is not None:
        writer.eval()
    compressed_cap = int(getattr(head.config, 'compressed_tokens', 0) or 0)
    use_var_kb = (
        writer is not None
        and bool(getattr(head.config, 'variational_kb', False))
        and bool(getattr(writer, 'variational', False))
    )
    per_row = []
    kb_sigmas: list[float] = []
    kb_precs: list[float] = []
    seed_hits = 0
    seed_total = 0
    seed_sigmas: list[float] = []
    seed_precs: list[float] = []
    prec_ref_sigma = float(getattr(head.config, 'kb_precision_ref_sigma', 1.0))
    with torch.no_grad():
        encoded = {}
        for row in others:
            if row['site'] not in encoded:
                z, _, w, _ = head.encode(init_block_values(sites.block(row)))
                encoded[row['site']] = (z, w)
        kb, peers, kb_args_of = {}, {}, {}
        support_args_of, support_peers = {}, {}
        if writer is not None:
            from .variational_kb import precision_confidence
            for row in rows:
                if int(k_support) > 0:
                    s_chosen: list[str] = []
                    s_args = build_support_trace_slots(
                        engine, writer, row, list(peer_pool), k_support=int(k_support),
                        rng=eval_rng(seed + 17, row), chosen=s_chosen,
                    )
                    if s_args:
                        support_args_of[row['key']] = s_args
                        support_peers[row['key']] = frozenset(s_chosen)
                chosen = []
                if use_var_kb:
                    vb = build_live_kb_slots_variational(
                        engine, writer, row, list(peer_pool), k_pos=k_pos, k_neg=k_neg,
                        temperature=float(temperature),
                        sim_threshold=float(sim_threshold),
                        min_fallback_sim=min_fallback_sim,
                        rng=eval_rng(seed, row), index=index, chosen=chosen, sample=False,
                        prior_sigma=float(getattr(head.config, 'kb_prior_sigma', 0.25)),
                        free_bits=float(getattr(head.config, 'kb_free_bits', 0.002)),
                        max_log_sigma=float(getattr(head.config, 'kb_max_log_sigma', -0.5)),
                    )
                    kb[row['key']] = (vb['z_kb'], vb['k_kb'], vb['w_kb'], vb['kb_valid'])
                    kb_args_of[row['key']] = {
                        'z_kb': vb['z_kb'], 'k_kb': vb['k_kb'], 'w_kb': vb['w_kb'],
                        'kb_valid': vb['kb_valid'], 'log_sigma_kb': vb['log_sigma_kb'],
                    }
                    if vb['z_kb'].shape[1] > 0:
                        kb_sigmas.append(float(torch.exp(vb['log_sigma_kb']).mean().item()))
                        kb_precs.append(float(precision_confidence(
                            vb['log_sigma_kb'], ref_sigma=prec_ref_sigma,
                        ).mean().item()))
                else:
                    tup = build_live_kb_slots(engine, writer, row, list(peer_pool), k_pos=k_pos, k_neg=k_neg,
                                              temperature=float(temperature),
                                              sim_threshold=float(sim_threshold),
                                              min_fallback_sim=min_fallback_sim,
                                              rng=eval_rng(seed, row), index=index, chosen=chosen)
                    kb[row['key']] = tup
                    z, k, w, v = tup
                    kb_args_of[row['key']] = {'z_kb': z, 'k_kb': k, 'w_kb': w, 'kb_valid': v}
                if seed_kb is not None:
                    dev_kb = next(head.parameters()).device
                    s_stats: dict = {}
                    kb_args_of[row['key']] = _merge_seed_kb_slots(
                        seed_kb, writer, engine, row, kb_args_of[row['key']],
                        max_slots=int(seed_kb_slots),
                        prior_sigma=float(getattr(head.config, 'kb_prior_sigma', 0.25)),
                        precision_ref_sigma=prec_ref_sigma,
                        device=dev_kb,
                        chosen_out=chosen,
                        stats_out=s_stats,
                    )
                    seed_total += 1
                    if s_stats.get('seed_hit'):
                        seed_hits += 1
                        seed_sigmas.append(float(s_stats['seed_mean_sigma']))
                        seed_precs.append(float(s_stats['seed_mean_precision']))
                    m_args = kb_args_of[row['key']]
                    if m_args.get('z_kb') is not None:
                        kb[row['key']] = (m_args['z_kb'], m_args['k_kb'], m_args['w_kb'], m_args['kb_valid'])
                peers[row['key']] = frozenset(chosen)
        # the site-blind core: adapter-only cores of every dev row, averaged
        cores = [head(init_block_values(sites.block(row)), kv=False, apply_dropout=False,
                      **support_args_of.get(row['key'], {}),
                      **kb_args_of.get(row['key'], {})).cores for row in rows]
        mean_core = {name: sum(c[name] for c in cores) / len(cores) for name in cores[0]} if cores else None
    unavailable = []
    shuffled_kb_overlap_rows = 0
    for index_row, row in enumerate(rows):
        site = sites.row(row)
        block = sites.block(row)
        rotation = others[index_row + 1:] + others[:index_row + 1]
        other = next((o for o in rotation if o['site'] != row['site']), None)
        kb_args = kb_args_of.get(row['key'], {})
        sup_args = support_args_of.get(row['key'], {})
        common = dict(adapter_id=adapter_id, init_block=block, basis_module=basis_module, apply_dropout=False)
        losses = {
            'base': site_loss(engine, head, site, kv=False, adapter=False, **common),
            'joint': site_loss(engine, head, site, **common, **sup_args, **kb_args),
            'kv_only': site_loss(engine, head, site, adapter=False, **common, **sup_args, **kb_args),
            'adapter_only': site_loss(engine, head, site, kv=False, **common, **sup_args, **kb_args),
        }
        if compressed_cap > 0:
            full_site = sites.full_row(row)
            # Unstripped N-token reference: zero adapter, direct full text state (0% compression).
            from ..serve.native_grad import native_graph_gradient
            zero_cores = {n: torch.zeros(head.config.rank * head.config.rank, device=next(head.parameters()).device)
                          for n in head.config.targets}
            from .compiled_site import compiled_block as _cblk, core_tensors as _ctens, init_block_values as _ibv
            target_dev = getattr(engine, 'device', None) or next(head.parameters()).device
            leaves_ov = {adapter_id: _ctens(engine, adapter_id, zero_cores, device=target_dev)}
            if basis_module is not None:
                leaves_ov[basis_module.basis_id] = basis_module.leaves_dict(device=target_dev)
            full_body = {
                'schema': 'natlang.native-gradient-request/1',
                'native_identity': engine.native_identity,
                'graph': full_site['graph'],
                'invocation_adapters': {'turn': [{'id': adapter_id, 'scale': 1.0}]},
                'adapter_gradient_precision': 'fp32',
                'native_state_modes': {full_site['state_id']: 'same-base-adapter-state'},
            }
            with torch.no_grad():
                losses['base_full'] = native_graph_gradient(
                    engine, full_body, None,
                    evaluation_callback=lambda loss, _g, _m: float(loss.detach()),
                    adapter_leaves_override=leaves_ov,
                    native_state_overrides={full_site['state_id']: _cblk(block, _ibv(block), target_dev)},
                    evaluation_target_specs={'adapter': {'kind': 'adapter', 'id': adapter_id},
                                             'state': {'kind': 'native-state', 'id': full_site['state_id']}},
                )
        else:
            losses['base_full'] = losses['base']
        if mean_core is not None:
            losses['mean_core'] = site_loss(engine, head, site, kv=False, adapter=False, extra_cores=mean_core, **common)
        if other is not None:
            z_other, w_other = encoded[other['site']]
            losses['shuffled_slots'] = site_loss(engine, head, site, z_slots=z_other, **common, **sup_args, **kb_args)
            losses['shuffled'] = site_loss(engine, head, site, z_slots=z_other, slot_weights=w_other, **common,
                                           **support_args_of.get(other['key'], {}), **kb_args_of.get(other['key'], {}))
        if kb_args:
            if kb_args.get('z_kb') is not None and int(kb_args['z_kb'].shape[1]) > 0:
                # Always measure live-parity no-KB arm alongside KB-conditioned joint so dev ablation
                # transparently records kb_lift_nats = without_kb_ce - with_kb_ce.
                losses['joint_no_kb'] = site_loss(engine, head, site, **common, **sup_args)
            row_peers = peers.get(row['key'], frozenset())
            kb_cands = [
                o for o in rotation
                if o['key'] != row['key'] and o['key'] in kb and kb[o['key']][0].shape[1] > 0
            ]
            # Prefer a strictly disjoint peer set so shuffled_kb cannot accidentally leak the row's own peers;
            # fall back to != only if no strictly disjoint donor exists (counted in shuffled_kb_overlap_rows).
            kb_other = next((o for o in kb_cands if peers[o['key']].isdisjoint(row_peers)), None)
            if kb_other is None:
                kb_other = next((o for o in kb_cands if peers[o['key']] != row_peers), None)
                if kb_other is not None:
                    shuffled_kb_overlap_rows += 1
            if kb_other is None:
                unavailable.append(row['key'])
            else:
                losses['shuffled_kb'] = site_loss(engine, head, site, **common, **sup_args, **kb_args_of[kb_other['key']])
        if sup_args:
            # Always measure live-parity no-support arm alongside support-conditioned joint so dev results
            # transparently separate what the compiler gets without support traces vs with them.
            losses['joint_no_support'] = site_loss(engine, head, site, **common, **kb_args)
            sup_other = next((o for o in rotation if o['site'] != row['site'] and o['key'] in support_args_of), None)
            if sup_other is not None:
                losses['shuffled_support'] = site_loss(
                    engine, head, site, **common, **support_args_of[sup_other['key']], **kb_args,
                )
        hdr_toks = int(site.get('header_tokens', len(block.token_ids)))
        cmp_toks = int(site.get('compiled_header_tokens', hdr_toks))
        p_full = int(site.get('prompt_tokens_full', hdr_toks))
        p_cmp = int(site.get('prompt_tokens_compiled', cmp_toks))
        per_row.append({
            'key': row['key'], 'site': row['site'], 'split': row['split'],
            'source_kind': row.get('source_kind'), 'target_tokens': target_tokens(site),
            'header_tokens': hdr_toks, 'compiled_header_tokens': cmp_toks,
            'prompt_tokens_full': p_full, 'prompt_tokens_compiled': p_cmp,
            'kb_peers': sorted(peers.get(row['key'], ())),
            'support_peers': sorted(support_peers.get(row['key'], ())),
            **losses,
        })
    head.train()
    if writer is not None:
        writer.train()
    mean = _means(per_row, ABLATION_ARMS)

    def paired(arm):
        rows_ = [r for r in per_row if r.get(arm) is not None]
        return rows_, (sum(r[arm] - r['joint'] for r in rows_) / len(rows_) if rows_ else None)

    mean_hdr = sum(r['header_tokens'] for r in per_row) / max(1, len(per_row))
    mean_cmp = sum(r['compiled_header_tokens'] for r in per_row) / max(1, len(per_row))
    mean_p_full = sum(r['prompt_tokens_full'] for r in per_row) / max(1, len(per_row))
    mean_p_cmp = sum(r['prompt_tokens_compiled'] for r in per_row) / max(1, len(per_row))
    hdr_saved = mean_hdr - mean_cmp
    p_saved = mean_p_full - mean_p_cmp
    recovery = None
    if mean['base'] is not None and mean['base_full'] is not None and mean['joint'] is not None:
        gap = mean['base'] - mean['base_full']
        if gap > 1e-6:
            recovery = (mean['base'] - mean['joint']) / gap

    out = {'step': step, 'rows': len(rows), 'mean_ce': mean,
           'mean_ce_by_source': {kind: _means(per_row, ABLATION_ARMS, [r for r in per_row if (r['source_kind'] or 'unknown') == kind])
                                 for kind in sorted({r['source_kind'] or 'unknown' for r in per_row})},
           'mean_ce_tokens': _token_means(per_row, ABLATION_ARMS),
           'base_minus_joint': None if mean['joint'] is None else mean['base'] - mean['joint'],
           'base_full_minus_joint': (None if (mean['joint'] is None or mean['base_full'] is None)
                                     else mean['base_full'] - mean['joint']),
           'header_recovery_ratio': recovery,
           'compression': {
               'compressed_tokens_cap': compressed_cap,
               'mean_header_tokens': round(mean_hdr, 2),
               'mean_compiled_tokens': round(mean_cmp, 2),
               'mean_header_tokens_saved': round(hdr_saved, 2),
               'mean_header_compression_ratio': round(mean_hdr / max(1.0, mean_cmp), 4),
               'mean_prompt_tokens_full': round(mean_p_full, 2),
               'mean_prompt_tokens_compiled': round(mean_p_cmp, 2),
               'mean_prompt_tokens_saved': round(p_saved, 2),
               'mean_prompt_savings_pct': round(100.0 * p_saved / max(1.0, mean_p_full), 2),
           },
           'z_site_mean_cos': mean_site_cosine(encoded),
           'kb_mean_sigma': (sum(kb_sigmas) / len(kb_sigmas)) if kb_sigmas else None,
           'kb_mean_precision': (sum(kb_precs) / len(kb_precs)) if kb_precs else None,
           'seed_kb_hit_rate': (float(seed_hits) / float(seed_total)) if seed_total > 0 else None,
           'seed_kb_mean_sigma': (sum(seed_sigmas) / len(seed_sigmas)) if seed_sigmas else None,
           'seed_kb_mean_precision': (sum(seed_precs) / len(seed_precs)) if seed_precs else None,
           'shuffled_kb_unavailable': unavailable,
           'shuffled_kb_overlap_rows': shuffled_kb_overlap_rows}
    for arm in ('shuffled', 'shuffled_slots', 'shuffled_kb', 'shuffled_support', 'mean_core'):
        rows_, delta = paired(arm)
        out[f'{arm}_minus_joint'] = delta
        out[f'joint_beats_{arm}'] = f"{sum(1 for r in rows_ if r['joint'] < r[arm])}/{len(rows_)}"
    no_kb_rows, kb_lift_nats = paired('joint_no_kb')
    out['with_kb_ce'] = (sum(r['joint'] for r in no_kb_rows) / len(no_kb_rows)) if no_kb_rows else None
    out['without_kb_ce'] = (sum(r['joint_no_kb'] for r in no_kb_rows) / len(no_kb_rows)) if no_kb_rows else None
    out['kb_lift_nats'] = kb_lift_nats
    out['kb_lift_positive'] = None if kb_lift_nats is None else bool(kb_lift_nats > 0.0)
    out['joint_beats_no_kb'] = f"{sum(1 for r in no_kb_rows if r['joint'] < r['joint_no_kb'])}/{len(no_kb_rows)}"
    no_sup_rows, support_lift_nats = paired('joint_no_support')
    out['support_rows'] = len(no_sup_rows)
    out['joint_no_support_minus_joint'] = support_lift_nats
    out['support_lift_nats'] = support_lift_nats
    out['with_support_ce'] = (sum(r['joint'] for r in no_sup_rows) / len(no_sup_rows)) if no_sup_rows else None
    out['without_support_ce'] = (sum(r['joint_no_support'] for r in no_sup_rows) / len(no_sup_rows)) if no_sup_rows else None
    out['joint_beats_no_support'] = f"{sum(1 for r in no_sup_rows if r['joint'] < r['joint_no_support'])}/{len(no_sup_rows)}"
    rows_, _ = paired('mean_core')
    out['adapter_only_beats_mean_core'] = f"{sum(1 for r in rows_ if r['adapter_only'] < r['mean_core'])}/{len(rows_)}"
    out['per_row'] = per_row
    return out


def _frozen(*modules):
    """Context: the modules' parameters take no gradient (an inner loop that differentiates only its own leaves)."""
    import contextlib

    @contextlib.contextmanager
    def scope():
        saved = [(p, p.requires_grad) for module in modules if module is not None for p in module.parameters()]
        for p, _ in saved:
            p.requires_grad_(False)
        try:
            yield
        finally:
            for p, flag in saved:
                p.requires_grad_(flag)
    return scope()


def _group_key_set(row: dict) -> set[str]:
    """Return non-empty ``source_groups`` identity keys for ``row`` (sibling-leakage guard)."""
    groups: set[str] = set()
    for g in (row.get('source_groups') or ()):
        s = str(g).strip()
        if s:
            groups.add(s)
    return groups


def _maml_rows_disjoint(query: dict, cand: dict) -> bool:
    """True iff ``query`` and ``cand`` are strictly disjoint in both ``task_id`` and ``source_groups``."""
    if query.get('key') is not None and query.get('key') == cand.get('key'):
        return False
    q_tid = str(query.get('task_id') or '').strip()
    c_tid = str(cand.get('task_id') or '').strip()
    if not q_tid or not c_tid or q_tid == c_tid:
        return False
    q_groups = _group_key_set(query)
    c_groups = _group_key_set(cand)
    if q_groups and c_groups and (q_groups & c_groups):
        return False
    if q_tid in c_groups or c_tid in q_groups:
        return False
    return True


def _eligible_maml_episodes(
    site_calls: list[dict],
    *,
    allow_same_task: bool = False,
) -> list[tuple[dict, list[dict]]]:
    """Build valid ``(query, support)`` FO-MAML episodes for one site.

    When ``allow_same_task=False`` (default), every support call is strictly disjoint from ``query``
    in both ``task_id`` and ``source_groups`` so inner-loop adaptation tests genuine cross-task transfer.
    """
    episodes: list[tuple[dict, list[dict]]] = []
    for q_idx, query in enumerate(site_calls):
        if allow_same_task:
            support = [c for i, c in enumerate(site_calls) if i != q_idx]
        else:
            support = [c for i, c in enumerate(site_calls) if i != q_idx and _maml_rows_disjoint(query, c)]
        if support:
            episodes.append((query, support))
    return episodes


def _filter_cross_task_maml_sites(
    train_by_site: dict[str, list[dict]],
    *,
    allow_same_task: bool = False,
) -> tuple[list[list[dict]], dict]:
    """Filter multi-call training sites to those with >= 1 valid cross-task FO-MAML episode.

    Returns ``(eligible_sites, diagnostics)`` where ``diagnostics`` contains:
    ``maml_sites``, ``maml_sites_total_multicall``, ``maml_sites_single_task_excluded``, and ``maml_allow_same_task``.
    """
    multicall = [calls for calls in train_by_site.values() if len(calls) >= 2]
    if allow_same_task:
        eligible = list(multicall)
    else:
        eligible = [calls for calls in multicall if _eligible_maml_episodes(calls, allow_same_task=False)]
    stats = {
        'maml_sites': len(eligible),
        'maml_sites_total_multicall': len(multicall),
        'maml_sites_single_task_excluded': len(multicall) - len(eligible),
        'maml_allow_same_task': bool(allow_same_task),
    }
    return eligible, stats


def _fo_maml_episode_step(engine, head, sites, site_calls, *, adapter_id, basis_module, inner_steps, inner_lr, prox_lambda,
                          reptile_weight, scale, allow_same_task: bool = False, rng: random.Random | None = None):
    """One FO-MAML + Reptile episode over a multi-call site (``plans/NATLANG_COMPILER.md`` §9.4 part 4).

    By default (``allow_same_task=False``), selects ``query`` among calls that have >= 1 support call strictly
    disjoint in both ``task_id`` and ``source_groups`` (teaching cross-task few-shot adaptation rather than
    same-episode memorization). The inner loop runs SGD on ``z_site`` alone (head and basis frozen) over the mean
    support loss with the proximal pull; the query loss is taken at ``z0 + sg(z_K - z0)``, so its gradient reaches the
    header encoder through ``z0`` and the head and basis directly (first-order meta-gradient), and a Reptile term pulls
    the encoder's ``z0`` toward ``z_K``. Returns the query loss, or ``None`` if no eligible episode exists."""
    from .compiled_site import init_block_values, site_loss
    eligible = _eligible_maml_episodes(site_calls, allow_same_task=allow_same_task)
    if not eligible:
        return None
    chooser = rng if rng is not None else random
    query, support = eligible[chooser.randrange(len(eligible))]
    block = sites.block(query)
    z0 = head.encode(init_block_values(block))[0]
    with _frozen(head, basis_module):
        z_ref = z0.detach().float()
        z = z_ref.clone().requires_grad_(True)
        best_sup = math.inf
        best_z = z_ref.clone()
        for _ in range(int(inner_steps)):
            z.grad = None
            sup_losses = [
                site_loss(engine, head, sites.row(row), adapter_id=adapter_id, init_block=sites.block(row), z_slots=z,
                          basis_module=basis_module, apply_dropout=False, backward=True, scale=1. / len(support))
                for row in support
            ]
            mean_sup = float(sum(sup_losses) / max(1, len(sup_losses)))
            if not math.isfinite(mean_sup):
                break
            if mean_sup <= best_sup:
                best_sup = mean_sup
                best_z = z.detach().clone()
            if prox_lambda > 0.0:
                (0.5 * float(prox_lambda) * (z - z_ref).pow(2).sum()).backward()
            if z.grad is None or not torch.isfinite(z.grad).all():
                break
            torch.nn.utils.clip_grad_norm_([z], 1.0)
            z = (z.detach() - float(inner_lr) * z.grad).requires_grad_(True)
        z_k = best_z if not torch.isfinite(z.detach()).all() else z.detach()
    z_meta = z0 + (z_k - z0.detach())
    q_loss = site_loss(engine, head, sites.row(query), adapter_id=adapter_id, init_block=block, z_slots=z_meta,
                       basis_module=basis_module, apply_dropout=False, backward=True, scale=scale)
    if reptile_weight > 0.0 and math.isfinite(float(q_loss)):
        # the query backward (inside site_loss) freed z0's graph: the Reptile pull re-encodes the header (a small
        # encoder forward) rather than backpropagating through z0 twice (the first version raised here)
        z0_again = head.encode(init_block_values(block))[0]
        (float(reptile_weight) * (z0_again - z_k).pow(2).mean() * scale).backward()
    return q_loss


def _compositional_step(engine, head, sites, row, *, adapter_id, basis_module, scale, kb_args=None):
    """One call compiled as ``C = C_scope + C_body`` (``plans/NATLANG_COMPILER.md`` §4.4): the signature line and the
    instructions body each compiled alone (their text states written in the real call), their cores summed in the
    shared basis, the state residual from the full header. Teaches the head cores that compose. None when the header
    has no body or a part does not occur exactly once in the call."""
    from .compiled_site import init_block_values, site_loss
    if not row['body_header']:
        return None
    try:
        parts = [sites.part_block(row, text) for text in (row['scope_header'], row['body_header'])]
    except ValueError:
        return None
    c_scope, c_body = (head(init_block_values(part), kv=False, apply_dropout=False).cores for part in parts)
    from .compiled_site import compose_site_cores
    return site_loss(engine, head, sites.row(row), adapter_id=adapter_id, init_block=sites.block(row),
                     basis_module=basis_module, adapter=False, extra_cores=compose_site_cores(c_scope, c_body),
                     apply_dropout=False, backward=True, scale=scale, **(kb_args or {}))


def _em_entry_drift_and_repro(
    engine,
    head,
    writer,
    em_kb,
    sites,
    peer_clusters: list[list[dict]],
    *,
    adapter_id: str,
    basis_module,
    rng: random.Random,
    entry_steps: int = 8,
    entry_lr: float = 0.05,
    entry_key_lr: float | None = None,
    prox_lambda: float = 0.05,
    support_batch: int = 4,
    query_batch: int = 2,
    repro_weight: float = 0.5,
    repro_key_weight: float = 0.5,
    repro_converge_tol: float | None = 0.05,
    repro_min_sigma: float = 0.5,
    variational: bool = False,
    prior_kl_beta: float = 1e-2,
    sim_threshold: float = 0.15,
    temperature: float = 0.05,
    max_log_sigma: float = -0.5,
    adapter: bool = True,
    unit_rms_mu: bool | None = None,
    keys_trainable: bool | None = None,
) -> tuple[dict, list[tuple[str, str]]]:
    """Mode-2 EM cycle inside ``run_t2`` using the main loop's SINGLE ``MasterAdamW`` (zero dual-master conflict).

    1. E-step: pick a peer cluster with >= 3 disjoint tasks (1 source + mini-batch of support peers + held-out query
       peers), optimize ``(z_entry, k_entry)`` (and variational ``log_sigma`` when ``variational=True``) across all
       support peers with ``w_kb = softplus((max(q @ k_opt) - sim_threshold) / temperature)`` and proximal/KL anchor,
       persisting ``(new_value, new_key, new_log_sigma)`` to ``em_kb`` strictly when mean held-out query loss improves.
       When ``unit_rms_mu`` is enabled (default in variational mode), re-normalizes ``z_opt`` to unit RMS after each
       inner gradient step so ``z_opt`` stays on the unit-RMS sphere.
    2. M-step: compute differentiable ``reproduction_loss`` (scale-stabilized forward KL when variational, else MSE
       + cosine key loss) over all unreproduced drifted entries and backprop ``repro_weight * loss`` straight into
       ``writer`` so the main single ``optimizer.step()`` updates both ``value_head`` and ``writer_H`` keys.
       Automatically zeros ``repro_key_weight`` when key parameters are frozen (``not keys_trainable``).
    Returns ``(report_dict, pairs_to_mark_reproduced_after_step)``.
    """
    import torch.nn.functional as F
    from .compiled_site import site_loss
    from .hkb_bridge import ExperienceEntry, record_key
    from .hkb_em import reproduction_loss
    from .variational_kb import clamp_log_sigma, kl_divergence, reparameterize, rms_normalize_slots

    e_accepted = False
    e_query_gain = 0.0
    e_drift_norm = 0.0
    e_key_drift = 0.0
    e_sup_n = 0
    e_qry_n = 0
    use_var = bool(variational) and hasattr(writer, 'encode_experience_distribution') and bool(getattr(writer, 'variational', False))
    eff_unit_rms = bool(use_var) if unit_rms_mu is None else bool(unit_rms_mu)
    eff_keys_trainable = _writer_keys_trainable(writer) if keys_trainable is None else bool(keys_trainable)
    eff_repro_key_weight = float(repro_key_weight) if eff_keys_trainable else 0.0

    if peer_clusters:
        from .live_kb_writer import _shares_closure
        cluster = rng.choice(peer_clusters)
        # Partition strictly by disjoint task_id AND disjoint source_groups (zero sibling leakage across gate).
        shuffled = list(cluster)
        rng.shuffle(shuffled)
        disjoint: list[dict] = []
        for cand in shuffled:
            if not any(_shares_closure(cand, kept) for kept in disjoint):
                disjoint.append(cand)
        if len(disjoint) >= 3:
            src_row = disjoint[0]
            remaining = disjoint[1:]
            n_qry = max(1, min(int(query_batch), len(remaining) // 3 or 1))
            qry_rows = remaining[:n_qry]
            sup_rows = remaining[n_qry:n_qry + max(1, int(support_batch))]
            e_sup_n, e_qry_n = len(sup_rows), len(qry_rows)

            src_text = _experience_summary(src_row['header'], src_row['target'])
            scope = f"fn:{src_row['site'][:12]}"
            rid = src_row['key']
            fetched = em_kb.kb.fetch_records([record_key(scope, rid)], scope=scope)
            device = next(head.parameters()).device
            ls0: torch.Tensor | None = None
            if fetched:
                z0 = fetched[0].value.detach().float().to(device)
                k0 = F.normalize(fetched[0].key.detach().float().to(device), dim=-1)
                if use_var:
                    var_info = em_kb.get_entry_variational(scope, rid)
                    if var_info is not None and var_info['log_sigma'] is not None:
                        ls0 = var_info['log_sigma'].detach().float().to(device)
                    else:
                        ls0 = torch.full_like(z0, float(getattr(writer, 'init_log_sigma', -1.4)))
            else:
                with torch.no_grad():
                    if use_var:
                        z_init, ls_init, k_init = writer.encode_experience_distribution(engine, [src_text])
                        ls0 = ls_init[0].detach().float().to(device)
                    else:
                        z_init, k_init = writer.encode_experience_texts(engine, [src_text])
                z0 = z_init[0].detach().float().to(device)
                k0 = F.normalize(k_init[0].detach().float().to(device), dim=-1)
                em_kb.add(ExperienceEntry(
                    record_id=rid, scope=scope, key=k0.cpu(), value=z0.cpu(),
                    text=src_text, task_ids=(str(src_row['task_id']),), strength=1.0,
                    log_sigma=None if ls0 is None else ls0.cpu(),
                ))

            # Precompute detached query blocks for each support/query peer so E-step computes differentiable w_kb(q, k_opt)
            with torch.no_grad():
                sup_q_texts = [experience_query_text(sr) for sr in sup_rows]
                qry_q_texts = [experience_query_text(qr) for qr in qry_rows]
                sup_qs = [F.normalize(qb.detach().float().to(device), dim=-1) for qb in writer.encode_query_blocks(engine, sup_q_texts)]
                qry_qs = [F.normalize(qb.detach().float().to(device), dim=-1) for qb in writer.encode_query_blocks(engine, qry_q_texts)]

            # E-step: freeze head/basis/writer, disable random kv/adapter dropout, optimize (z_opt, k_opt[, ls_opt]).
            with _frozen(head, basis_module, writer):
                v_kb = torch.ones((1, 1), dtype=torch.bool, device=device)

                def _slot_w(k_vec: torch.Tensor, q_blocks: torch.Tensor) -> torch.Tensor:
                    k_unit = F.normalize(k_vec, dim=-1)
                    sim = (q_blocks @ k_unit).max()
                    return F.softplus((sim - float(sim_threshold)) / max(1e-3, float(temperature))).view(1, 1)

                def _mean_query(z_vec: torch.Tensor, k_vec: torch.Tensor, ls_vec: torch.Tensor | None) -> float:
                    k_unit = F.normalize(k_vec, dim=-1).view(1, 1, -1)
                    vals = [
                        site_loss(
                            engine, head, sites.row(qr), adapter_id=adapter_id, init_block=sites.block(qr),
                            basis_module=basis_module, z_kb=z_vec.view(1, 1, -1), k_kb=k_unit,
                            w_kb=_slot_w(k_vec, q_blocks), kb_valid=v_kb,
                            log_sigma_kb=(None if ls_vec is None else ls_vec.view(1, 1, -1)),
                            adapter=adapter, apply_dropout=False, backward=False,
                        )
                        for qr, q_blocks in zip(qry_rows, qry_qs)
                    ]
                    return sum(vals) / len(vals)

                with torch.no_grad():
                    base_q = _mean_query(z0, k0, ls0)
                z_opt = z0.clone().requires_grad_(True)
                k_opt = k0.clone().requires_grad_(True)
                ls_opt = ls0.clone().requires_grad_(True) if (use_var and ls0 is not None) else None
                eff_key_lr = float(entry_lr) * 0.5 if entry_key_lr is None else float(entry_key_lr)
                opt_groups = [
                    {'params': [z_opt], 'lr': float(entry_lr), 'weight_decay': 0.0},
                    {'params': [k_opt], 'lr': eff_key_lr, 'weight_decay': 0.0},
                ]
                if ls_opt is not None:
                    opt_groups.append({'params': [ls_opt], 'lr': float(entry_lr) * 0.5, 'weight_decay': 0.0})
                z_optim = torch.optim.AdamW(opt_groups)
                inv_sup = 1.0 / len(sup_rows)
                for _ in range(max(1, int(entry_steps))):
                    z_optim.zero_grad(set_to_none=True)
                    for sr, q_blocks in zip(sup_rows, sup_qs):
                        # Fresh reparameterized sample & autograd graph per support example (each site_loss calls backward)
                        if use_var and ls_opt is not None:
                            z_step, _eps, _lq = reparameterize(z_opt, ls_opt, sample=True, max_log_sigma=max_log_sigma)
                        else:
                            z_step = z_opt
                        k_unit_step = F.normalize(k_opt, dim=-1).view(1, 1, -1)
                        w_step = _slot_w(k_opt, q_blocks)
                        site_loss(
                            engine, head, sites.row(sr), adapter_id=adapter_id, init_block=sites.block(sr),
                            basis_module=basis_module, z_kb=z_step.view(1, 1, -1), k_kb=k_unit_step, w_kb=w_step,
                            kb_valid=v_kb, log_sigma_kb=(None if ls_opt is None else ls_opt.view(1, 1, -1)),
                            adapter=adapter, apply_dropout=False, backward=True, scale=inv_sup,
                        )
                    anchor = torch.zeros((), dtype=torch.float32, device=device)
                    if prox_lambda > 0.0:
                        k_unit_a = F.normalize(k_opt, dim=-1)
                        anchor = anchor + 0.5 * float(prox_lambda) * (
                            (z_opt - z0).pow(2).sum() + (k_unit_a - k0).pow(2).sum()
                        )
                    if use_var and ls_opt is not None and ls0 is not None and float(prior_kl_beta) > 0.0:
                        anchor = anchor + float(prior_kl_beta) * kl_divergence(
                            z_opt.unsqueeze(0), ls_opt.unsqueeze(0),
                            prior_mu=z0.unsqueeze(0), prior_log_sigma=ls0.unsqueeze(0),
                            max_log_sigma=max_log_sigma, reduction='mean', dim_reduction='mean',
                        )
                    if anchor.requires_grad:
                        anchor.backward()
                    z_optim.step()
                    with torch.no_grad():
                        if eff_unit_rms:
                            z_opt.copy_(rms_normalize_slots(z_opt))
                        k_opt.copy_(F.normalize(k_opt, dim=-1))
                        if ls_opt is not None:
                            ls_opt.copy_(clamp_log_sigma(ls_opt, max_log_sigma=max_log_sigma))
                with torch.no_grad():
                    new_q = _mean_query(z_opt, k_opt, ls_opt)
                e_query_gain = float(base_q - new_q)
                if e_query_gain > 1e-4:
                    k_final = F.normalize(k_opt.detach().cpu(), dim=-1)
                    e_key_drift = float(torch.linalg.vector_norm(k_final - k0.detach().cpu()).item())
                    upd = em_kb.update_entry_payload(
                        scope, rid,
                        new_value=z_opt.detach().cpu(),
                        new_key=k_final,
                        new_log_sigma=(None if ls_opt is None else ls_opt.detach().cpu()),
                        mark_drifted=True,
                    )
                    # Log positive-lift support task views into the rolling changing-view buffer for M-step catchup
                    for sr in sup_rows:
                        em_kb.add_experience_view(
                            scope, rid, _experience_summary(sr['header'], sr['target']),
                            task_id=str(sr['task_id']), lift=e_query_gain,
                        )
                    e_accepted = True
                    e_drift_norm = float(upd['drift_norm'])

    # M-step: backprop changing-view + replay + superposition reproduction loss directly into the single MasterAdamW.
    # Only mark entries reproduced once their per-entry reproduction error falls <= repro_converge_tol.
    r_loss, repro_pairs, r_stats = reproduction_loss(
        writer, engine, em_kb, key_weight=eff_repro_key_weight,
        converge_tol=repro_converge_tol, min_repro_sigma=float(repro_min_sigma), rng=rng,
    )
    if r_loss is not None and float(repro_weight) > 0.0 and r_loss.requires_grad:
        (float(repro_weight) * r_loss).backward()

    return {
        'e_accepted': e_accepted,
        'e_support_tasks': e_sup_n,
        'e_query_tasks': e_qry_n,
        'e_query_gain': round(e_query_gain, 6),
        'e_drift_norm': round(e_drift_norm, 6),
        'e_key_drift': round(e_key_drift, 6),
        'm_entries': int(r_stats['entries']),
        'm_converged': int(r_stats.get('converged', len(repro_pairs))),
        'm_loss': round(float(r_stats['loss']), 6),
        'm_key_weight': eff_repro_key_weight,
        'variational': use_var,
    }, repro_pairs


def _sample_stratified_dev_rows(dev_rows: list[dict], limit: int, rng: random.Random) -> list[dict]:
    """Sample up to ``limit`` dev rows with balanced coverage across ``source_kind`` buckets."""
    if not dev_rows or limit <= 0:
        return []
    if len(dev_rows) <= limit:
        return list(dev_rows)
    buckets: dict[str, list[dict]] = {}
    for row in dev_rows:
        kind = str(row.get('source_kind') or 'unknown')
        buckets.setdefault(kind, []).append(row)
    kinds = sorted(buckets.keys())
    if len(kinds) <= 1:
        return rng.sample(dev_rows, limit)
    for kind in kinds:
        rng.shuffle(buckets[kind])
    chosen: list[dict] = []
    # Guarantee round-robin coverage so smaller source_kinds (e.g. seed_kb_agentic) are always evaluated.
    idx = 0
    while len(chosen) < limit:
        progressed = False
        for kind in kinds:
            if len(chosen) >= limit:
                break
            b = buckets[kind]
            if idx < len(b):
                chosen.append(b[idx])
                progressed = True
        if not progressed:
            break
        idx += 1
    return chosen


def _writer_keys_trainable(writer) -> bool:
    """Whether the writer's retrieval key/query projection parameters have ``requires_grad=True``."""
    if writer is None:
        return False
    # For PplxWarmstartWriter-like modules with writer_encoder / query_encoder, check their key projections
    # (or encoder backbone if projection is absent) so pool_query alone doesn't mask frozen block keys.
    if hasattr(writer, 'writer_encoder') or hasattr(writer, 'query_encoder'):
        proj_params = []
        for enc_name in ('writer_encoder', 'query_encoder'):
            enc = getattr(writer, enc_name, None)
            if enc is None:
                continue
            proj = getattr(enc, 'projection', None)
            if proj is not None:
                proj_params.extend(proj.parameters())
        if proj_params:
            return any(p.requires_grad for p in proj_params)
        val_head = getattr(getattr(writer, 'writer_encoder', None), 'value_head', None)
        val_ids = {id(p) for p in val_head.parameters()} if val_head is not None else set()
        enc_params = []
        for enc_name in ('writer_encoder', 'query_encoder'):
            enc = getattr(writer, enc_name, None)
            if enc is not None:
                enc_params.extend(p for p in enc.parameters() if id(p) not in val_ids)
        if enc_params:
            return any(p.requires_grad for p in enc_params)
    if hasattr(writer, 'key_head_parameters'):
        kh = writer.key_head_parameters()
        if kh:
            return any(p.requires_grad for p in kh)
    return any(p.requires_grad for p in writer.parameters())


def _append_writer_param_groups(
    param_groups: list[dict],
    writer,
    *,
    lr: float,
    warm_lr: float,
    kb_sigma_lr_scale: float = 0.1,
    freeze_key_heads_with_warm: bool = False,
) -> None:
    """Append fresh/sigma/key_head/warm writer optimizer groups; freeze warm_parameters when warm_lr <= 0.

    Tiny key/query projection heads (``writer.key_head_parameters()``) stay trainable even when ``warm_lr <= 0``
    so ``kb_key_nce_loss`` and ``KbIndex`` retrieval remain alive at ~0 extra VRAM unless
    ``freeze_key_heads_with_warm=True`` opts out.
    """
    sigma_w = writer.sigma_parameters() if hasattr(writer, 'sigma_parameters') else []
    sigma_ids = {id(p) for p in sigma_w}
    fresh_w = [p for p in writer.fresh_parameters() if id(p) not in sigma_ids]
    fresh_ids = {id(p) for p in fresh_w}
    key_heads_raw = writer.key_head_parameters() if hasattr(writer, 'key_head_parameters') else []
    key_head_w = [p for p in key_heads_raw if id(p) not in sigma_ids and id(p) not in fresh_ids]
    key_head_ids = {id(p) for p in key_head_w}
    warm_w = [
        p for p in writer.warm_parameters()
        if id(p) not in sigma_ids and id(p) not in fresh_ids and id(p) not in key_head_ids
    ]
    if fresh_w:
        param_groups.append({'params': fresh_w, 'lr': float(lr), 'base_lr': float(lr), 'name': 'writer_fresh'})
    if sigma_w:
        sigma_lr = float(lr) * float(kb_sigma_lr_scale)
        param_groups.append({'params': sigma_w, 'lr': sigma_lr, 'base_lr': sigma_lr, 'name': 'writer_sigma'})
    if key_head_w:
        if float(warm_lr) <= 0.0 and freeze_key_heads_with_warm:
            for p in key_head_w:
                p.requires_grad_(False)
        else:
            key_lr = float(warm_lr) if float(warm_lr) > 0.0 else float(lr) * float(kb_sigma_lr_scale)
            param_groups.append({'params': key_head_w, 'lr': key_lr, 'base_lr': key_lr, 'name': 'writer_key_heads'})
    if warm_w:
        if float(warm_lr) > 0.0:
            param_groups.append({'params': warm_w, 'lr': float(warm_lr), 'base_lr': float(warm_lr), 'name': 'writer_warm'})
        else:
            # Zero warm_lr keeps warm-started 000000002 H/Q backbones frozen (preserves Seed-KB key
            # alignment and avoids allocating ~12 GiB of zero-step FP32 MasterAdamW optimizer states).
            for p in warm_w:
                p.requires_grad_(False)


def train(args):
    from ..common.code_provenance import code_provenance
    from ..common.hashing import sha256_file_hex
    from ..model.native_adapters import target_parameters
    from ..serve import load_native_engine
    from ..serve.store import TensorStore
    from .compiled_site import (
        CompiledSiteConfig, CompiledSiteHead, compile_release, create_compiler_adapter,
        create_learned_compiler_basis, site_loss, state_layout,
    )
    from .live_kb_writer import (KbIndex, LiveExperienceWriter, PplxWarmstartWriter, _engine_embedding_weight,
                                 build_live_kb_slots)

    run = Path(args.out)
    run.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(args.seed)
    random.seed(args.seed)
    rows = list(_jsonl(args.rows))
    _disambiguate_row_keys(rows)
    train_rows = [row for row in rows if row['split'] == 'train']
    dev_rows = [row for row in rows if row['split'] != 'train']
    rng = random.Random(args.seed)
    if getattr(args, 'stratify_dev', True):
        dev_rows = _sample_stratified_dev_rows(dev_rows, int(args.dev_rows), rng)
    else:
        dev_rows = rng.sample(dev_rows, min(len(dev_rows), args.dev_rows)) if dev_rows else []

    # multi-call training sites: cross-task disjoint FO-MAML episodes by default (--allow-same-task-maml opts out)
    train_by_site: dict[str, list[dict]] = {}
    for row in train_rows:
        train_by_site.setdefault(row['site'], []).append(row)
    allow_same_task_maml = bool(getattr(args, 'allow_same_task_maml', False))
    maml_sites, maml_filter_stats = _filter_cross_task_maml_sites(
        train_by_site, allow_same_task=allow_same_task_maml,
    )

    engine = load_native_engine(str(args.checkpoint), base=str(args.base), device=args.device,
                                dtype=getattr(torch, args.dtype), training_state=False)
    engine.store = TensorStore(run / 'store')
    state_path = run / 'learner-state.pt'
    resumed = state_path.exists()
    saved = torch.load(state_path, map_location='cpu', weights_only=False) if resumed else None
    if saved is not None and saved.get('objective') != OBJECTIVE:
        raise ValueError(f"{state_path} was trained under objective {saved.get('objective')!r}, not {OBJECTIVE!r}: "
                         'start a new run directory')

    if getattr(args, 'tap_source', 'state') == 'hidden':
        raise NotImplementedError(
            '--tap-source hidden is not yet wired into run_t2 Sites/site_loss (CompiledSiteHead supports hidden_taps; '
            'use --tap-source state for run_t2 until LFM3 hidden-tap capture is added to Sites)'
        )

    subspace_basis_path = getattr(args, 'subspace_basis', None)
    loaded_subspace = None
    if subspace_basis_path is not None:
        from ..tune.low_dof import FactorSubspaceBasis
        loaded_subspace = FactorSubspaceBasis.load(subspace_basis_path)

    kb_only = bool(getattr(args, 'kb_only', False))
    support_traces_k = max(0, int(getattr(args, 'support_traces', 0) or 0))
    writer_backend = getattr(args, 'writer_backend', 'pplx')
    warmstart_dir = getattr(args, 'warmstart_dir', None)
    has_writer_config = (
        writer_backend == 'embed'
        or resumed
        or (warmstart_dir is not None and bool(getattr(args, 'pplx_revision', None)))
    )
    need_writer = bool(args.live_kb) or (support_traces_k > 0 and has_writer_config)
    eff_div_boost = (
        max(1.0, float(getattr(args, 'divergence_boost', 1.0) or 1.0))
        if bool(getattr(args, 'use_divergence_boost', True))
        else 1.0
    )
    if saved is not None:
        config = CompiledSiteConfig.from_dict(saved['config'])
        adapter_id = saved['adapter_id']
        learn_basis = bool(saved.get('learn_basis', False))
        kb_only = bool(saved.get('kb_only', kb_only))
        sites = Sites(engine, run, mask_context=args.mask_non_student_context,
                      compressed_tokens=int(config.compressed_tokens),
                      divergence_boost=eff_div_boost)
    else:
        compressed_k = max(0, int(getattr(args, 'compressed_tokens', 0) or 0))
        sites = Sites(engine, run, mask_context=args.mask_non_student_context,
                      compressed_tokens=compressed_k, divergence_boost=eff_div_boost)
        targets = tuple(sorted(target_parameters(engine.shared_model)))
        use_var_kb = bool(getattr(args, 'variational_kb', True)) and bool(args.live_kb)
        subspace_k = max(0, int(getattr(args, 'subspace_components', 0) or 0))
        if subspace_k == 0 and loaded_subspace is not None:
            subspace_k = int(loaded_subspace.num_components)
        config = CompiledSiteConfig(
            layout=tuple(state_layout(sites.block(train_rows[0]))),
            targets=targets,
            rank=args.rank,
            adapter_inner_rank=args.inner_rank,
            kv_drop=args.kv_drop,
            adapter_drop=args.adapter_drop,
            state_residual_scale=getattr(args, 'state_residual_scale', 0.1),
            variational_kb=use_var_kb,
            precision_gate=bool(getattr(args, 'precision_gate', True)),
            kb_detach_precision_gate=bool(getattr(args, 'kb_detach_precision_gate', True)),
            kb_kl_beta=float(getattr(args, 'kb_kl_beta', 1e-3)),
            kb_free_bits=float(getattr(args, 'kb_free_bits', 0.002)),
            kb_prior_sigma=float(getattr(args, 'kb_prior_sigma', 0.25)),
            kb_max_log_sigma=float(getattr(args, 'kb_max_log_sigma', -0.5)),
            use_site=(not kb_only),
            normalize_site_slots=bool(getattr(args, 'normalize_site_slots', True)),
            compressed_tokens=compressed_k,
            subspace_components=subspace_k,
            learn_subspace_components=bool(getattr(args, 'learn_subspace_components', True)),
            support_conditioning=(support_traces_k > 0 and need_writer),
        )
        learn_basis = bool(args.learn_basis) and not kb_only
        adapter_id = None

    basis_module = None
    if learn_basis:
        init_factors = list(getattr(args, 'init_basis_factors', None) or ())
        if loaded_subspace is not None and saved is None:
            from .compiled_site import create_learned_compiler_basis_from_subspace
            basis_module = create_learned_compiler_basis_from_subspace(engine, loaded_subspace, config.targets, config.rank)
        elif init_factors and saved is None:
            from .compiled_site import create_learned_compiler_basis_from_factors
            basis_module = create_learned_compiler_basis_from_factors(engine, init_factors, config.targets, config.rank)
        else:
            basis_module = create_learned_compiler_basis(engine, config.targets, config.rank)
        if saved is not None and saved.get('basis') is not None:
            basis_module.load_state_dict(saved['basis'])
            basis_id, adapter_id = basis_module.save_artifact(engine)
            basis_module.basis_id = basis_id
            basis_module.adapter_id = adapter_id
        else:
            adapter_id = basis_module.adapter_id
        basis_module = basis_module.to(args.device)
    elif adapter_id is None:
        adapter_id = create_compiler_adapter(engine, config.targets, config.rank)

    if engine.store.get_native_tensor_artifact(adapter_id) is None:
        raise ValueError('the run store lost its compiler adapter basis; this run cannot resume')

    head = CompiledSiteHead(config).to(args.device)
    if loaded_subspace is not None and saved is None and int(config.subspace_components) > 0:
        head.load_subspace_basis(loaded_subspace)
    writer = None
    if warmstart_dir is not None and writer_backend != 'pplx':
        raise ValueError('--warmstart-dir requires --writer-backend pplx (000000002 weights belong to pplx-embed-v2-late-0.6b)')
    init_log_sigma = float(getattr(args, 'kb_init_log_sigma', -1.4))
    max_log_sigma = float(getattr(config, 'kb_max_log_sigma', -0.5))
    if need_writer:
        if writer_backend == 'pplx':
            pplx_rev = getattr(args, 'pplx_revision', None)
            if not pplx_rev:
                raise ValueError('--writer-backend pplx requires --pplx-revision (pinned HF commit SHA)')
            if warmstart_dir is None and not resumed:
                raise ValueError('--writer-backend pplx starts from 000000002: pass --warmstart-dir (writer_H.pt, query_Q.pt)')
            writer = PplxWarmstartWriter.from_warmstart(
                revision=pplx_rev,
                warmstart_dir=None if resumed else str(warmstart_dir),
                value_dim=config.value_dim,
                key_dim=config.key_dim,
                device=args.device,
                dtype=getattr(torch, args.dtype),
                use_hf_kernels=getattr(args, 'pplx_hf_kernels', None),
                variational=bool(config.variational_kb),
                init_log_sigma=init_log_sigma,
                max_log_sigma=max_log_sigma,
            )
        else:
            # owner 2026-11-26: Stage C never trains on the embedding stand-in; it exists for CPU unit tests
            if str(args.device) != 'cpu':
                raise ValueError('--writer-backend embed is the CPU unit-test stand-in; Stage C trains with --writer-backend pplx')
            embed_dim = int(_engine_embedding_weight(engine).shape[-1])
            writer = LiveExperienceWriter(
                embed_dim, value_dim=config.value_dim, key_dim=config.key_dim,
                variational=bool(config.variational_kb),
                init_log_sigma=init_log_sigma,
                max_log_sigma=max_log_sigma,
            ).to(args.device)
    elif kb_only:
        raise ValueError('--kb-only requires --live-kb')

    freeze_writer = bool(getattr(args, 'freeze_writer', False))
    if writer is not None and freeze_writer:
        for p in writer.parameters():
            p.requires_grad_(False)
        writer.eval()

    seed_kb = None
    seed_kb_path = getattr(args, 'seed_kb', None)
    if seed_kb_path is not None:
        from .hkb_bridge import SeedKnowledgeBase
        seed_kb = SeedKnowledgeBase(
            seed_kb_path,
            scopes=tuple(getattr(args, 'seed_kb_scopes', None) or ('agentic',)),
            key_dim=config.key_dim,
            value_dim=config.value_dim,
            index=str(getattr(args, 'seed_kb_index', 'ivf')),
        )

    # Dual-LR optimizer groups: fresh head/H_val at --lr (2e-4), log_sigma_head at kb_sigma_lr_scale * lr (0.1x),
    # warm-started 000000002 H_key/Q at --warm-lr (2e-5), basis at --basis-lr
    if kb_only:
        for p in head.parameters():
            p.requires_grad_(False)
        kb_head_params = head.kb_only_parameters()
        for p in kb_head_params:
            p.requires_grad_(True)
        param_groups = [{'params': kb_head_params, 'lr': args.lr, 'base_lr': args.lr, 'name': 'head_kb_bridge'}]
    else:
        param_groups = [{'params': list(head.parameters()), 'lr': args.lr, 'base_lr': args.lr, 'name': 'head'}]
    if basis_module is not None:
        param_groups.append({'params': list(basis_module.parameters()), 'lr': args.basis_lr, 'base_lr': args.basis_lr, 'name': 'basis'})
    if writer is not None and not freeze_writer:
        _append_writer_param_groups(
            param_groups,
            writer,
            lr=float(args.lr),
            warm_lr=float(getattr(args, 'warm_lr', 2e-5)),
            kb_sigma_lr_scale=float(getattr(args, 'kb_sigma_lr_scale', 0.1)),
            freeze_key_heads_with_warm=bool(getattr(args, 'freeze_key_heads_with_warm', False)),
        )
    writer_keys_trainable = _writer_keys_trainable(writer) if (writer is not None and not freeze_writer) else False
    # FP32 master weights and moments for every parameter (AGENTS.md "Precision"): the pplx encoders' parameters are
    # BF16, so a plain AdamW would round each 2e-5 update away; MasterAdamW is plain AdamW on FP32 parameters.
    from .hkb_dependency import require as _require_hkb
    _require_hkb()
    from hindsight_kb.recipe.optimizer import MasterAdamW
    optimizer = MasterAdamW(param_groups, weight_decay=args.weight_decay, betas=(.9, .95))

    step, order, position = 0, list(range(len(train_rows))), 0
    if saved is not None:
        head.load_state_dict(saved['head'])
        if writer is not None and saved.get('writer') is not None:
            writer.load_state_dict(saved['writer'])
        optimizer.load_state_dict(saved['optimizer'])
        step, order, position = saved['step'], saved['order'], saved['position']
        torch.set_rng_state(saved['rng']['torch'])
        if torch.cuda.is_available() and saved['rng'].get('cuda') is not None:
            cuda_rng = saved['rng']['cuda']
            if isinstance(cuda_rng, list) and len(cuda_rng) == torch.cuda.device_count():
                torch.cuda.set_rng_state_all(cuda_rng)
        random.setstate(saved['rng']['python'])
        rng.setstate(saved['rng']['run'])   # Live-KB peers, null rows, episode and compositional draws
    else:
        rng.shuffle(order)

    kb_sim_threshold = float(getattr(args, 'kb_sim_threshold', 0.15))
    kb_sim_temp = float(getattr(args, 'kb_sim_temp', 0.05))
    kb_min_fallback_sim = getattr(args, 'kb_min_fallback_sim', None)
    empty_kb_prob = float(getattr(args, 'empty_kb_prob', 0.25))
    kb_key_nce_weight = float(getattr(args, 'kb_key_nce_weight', 0.05))
    kb_key_nce_temp = float(getattr(args, 'kb_key_nce_temp', 0.1))
    seed_kb_key_anchor = float(getattr(args, 'seed_kb_key_anchor', 0.1))
    allow_unselective_kb_lift = bool(getattr(args, 'allow_unselective_kb_lift', False))
    em_repro_min_sigma = float(getattr(args, 'em_repro_min_sigma', 0.5))
    kb_key_nce_dead_warning = bool(
        writer is not None and args.live_kb and not freeze_writer
        and kb_key_nce_weight > 0.0 and not writer_keys_trainable
    )
    if kb_key_nce_dead_warning:
        print(
            f'[t2-warn] kb_key_nce_weight={kb_key_nce_weight} > 0 but writer key/query projections are frozen '
            '(kb_key_nce_loss will have requires_grad=False)',
            flush=True,
        )

    all_params = [p for g in param_groups for p in g['params']]
    receipt = {
        'schema': RECEIPT_SCHEMA, 'code': code_provenance(), 'hindsight_kb': _hkb_provenance(),
        'engine_identity': dict(engine.native_identity), 'checkpoint': str(args.checkpoint),
        'checkpoint_sha256': args.checkpoint_sha256, 'base': str(args.base), 'rows': str(args.rows),
        'rows_sha256': sha256_file_hex(args.rows), 'rows_summary': _summary(args.rows), 'config': config.to_dict(),
        'adapter_id': adapter_id, 'learn_basis': learn_basis, 'live_kb': bool(args.live_kb),
        'maml_sites': maml_filter_stats['maml_sites'],
        'maml_sites_total_multicall': maml_filter_stats['maml_sites_total_multicall'],
        'maml_sites_single_task_excluded': maml_filter_stats['maml_sites_single_task_excluded'],
        'maml_allow_same_task': maml_filter_stats['maml_allow_same_task'],
        'args': {key: str(value) for key, value in vars(args).items() if key != 'func'},
        'parameters': sum(p.numel() for p in all_params),
        'parameter_dtypes': sorted({str(p.dtype) for p in all_params}),
        'resumed_at_step': step if resumed else None,
        'objective': OBJECTIVE,
        'writer_backend': writer_backend if writer is not None else None,
        'writer_warmstart': getattr(writer, 'warmstart', None),
        'writer_keys_trainable': writer_keys_trainable,
        'kb_key_nce_dead_warning': kb_key_nce_dead_warning,
        'target_context': 'masked' if args.mask_non_student_context else 'trained',
        'loss_weighting': {'kind': args.loss_weighting, 'row_token_cap': args.row_token_cap},
        'kb_rule': {
            'index_every': args.kb_index_every, 'neg_grad': args.kb_neg_grad,
            'empty_kb_prob': empty_kb_prob, 'sim_threshold': kb_sim_threshold,
            'sim_temp': kb_sim_temp, 'min_fallback_sim': kb_min_fallback_sim,
        },
    }
    _write_json(run / ('receipt.json' if not resumed else f'receipt-resume-{step}.json'), receipt)
    log = (run / 'train.jsonl').open('a', encoding='utf-8')
    abl = (run / 'ablation.jsonl').open('a', encoding='utf-8')
    best_state_path = run / 'best-compiler-state.pt'
    dev_summary_path = run / 'dev-summary.json'
    best_dev_ce = float('inf')
    best_dev_step: int | None = None
    best_kb_lift_nats: float | None = None
    no_improve_evals = 0
    if best_state_path.exists():
        try:
            prev_best = torch.load(best_state_path, map_location='cpu', weights_only=False)
            if prev_best.get('dev_ce') is not None:
                best_dev_ce = float(prev_best['dev_ce'])
                best_dev_step = prev_best.get('step')
            if prev_best.get('kb_lift_nats') is not None:
                best_kb_lift_nats = float(prev_best['kb_lift_nats'])
        except Exception:
            pass
    early_stop_patience = int(getattr(args, 'early_stop_patience', 3) or 0)
    eff_warmup, kb_warmup_steps, warmup_scaled = resolve_warmup_schedule(
        int(args.steps),
        int(getattr(args, 'warmup', 0) or 0),
        int(getattr(args, 'kb_warmup_steps', 0) or 0),
        allow_unscaled=bool(getattr(args, 'allow_unscaled_warmup', False)),
    )
    freeze_site_during_kb_warmup = bool(getattr(args, 'freeze_site_during_kb_warmup', False))
    if warmup_scaled:
        print(
            f'[t2-warmup] scaled warmup to fit --steps {args.steps}: '
            f'warmup {args.warmup}->{eff_warmup}, kb_warmup_steps {getattr(args, "kb_warmup_steps", 0)}->{kb_warmup_steps}',
            flush=True,
        )
    live_kb_active = bool((writer is not None and args.live_kb) or seed_kb is not None)
    require_positive_kb_lift = bool(getattr(args, 'require_positive_kb_lift', True)) and live_kb_active

    # the writer's keys of the train pool: positives are filled by similarity from it (rebuilt on a resume from the
    # restored writer, refreshed every --kb-index-every steps)
    index = KbIndex(engine, writer, train_rows) if (writer is not None and args.live_kb and args.kb_index_every > 0) else None
    em_every = int(getattr(args, 'em_every', 0) or 0)
    em_start_arg = int(getattr(args, 'em_start_step', -1))
    em_start_step = max(int(eff_warmup), min(50, max(1, int(args.steps) // 2))) if em_start_arg < 0 else em_start_arg
    em_kb = None
    em_peer_clusters: list[list[dict]] = []
    if writer is not None and args.live_kb and em_every > 0:
        from .hkb_bridge import HeldAdmission, ScopedExperienceKB
        em_kb_path = getattr(args, 'em_kb', None) or (run / 'em-kb.sqlite')
        train_task_ids = frozenset(str(r['task_id']) for r in train_rows)
        em_kb = ScopedExperienceKB(
            em_kb_path,
            admission=HeldAdmission(known=train_task_ids, excluded=frozenset()),
            key_dim=config.key_dim,
            value_dim=config.value_dim,
        )
        from .live_kb_writer import _shares_closure
        by_fam: dict[str, list[dict]] = {}
        for r in train_rows:
            by_fam.setdefault(str(r.get('family') or r['site']), []).append(r)

        def _has_disjoint_closure(cluster_rows: list[dict], min_count: int = 3) -> bool:
            kept: list[dict] = []
            for cand in cluster_rows:
                if not any(_shares_closure(cand, k) for k in kept):
                    kept.append(cand)
                    if len(kept) >= min_count:
                        return True
            return False

        em_peer_clusters = [c_rows for c_rows in by_fam.values() if _has_disjoint_closure(c_rows, 3)]

    distill_items: list[dict] = []
    distill_manifest = getattr(args, 'distill_adapters', None)
    if distill_manifest:
        distill_items = json.loads(Path(distill_manifest).read_text(encoding='utf-8'))

    kb_teacher_samples: list = []
    kb_teacher_manifest = getattr(args, 'kb_teacher_manifest', None)
    kb_teacher_flag = getattr(args, 'kb_teacher_distill', None)
    kb_teacher_enabled = bool(kb_teacher_manifest) and (kb_teacher_flag is not False)
    if kb_teacher_enabled:
        from .kb_distill import load_kb_teacher_cache
        kb_teacher_samples = load_kb_teacher_cache(
            kb_teacher_manifest,
            expected_decoder_identity=engine.native_identity,
            allow_unverified_teacher=bool(getattr(args, 'allow_unverified_kb_teacher', False)),
            split='train',
        )
    if kb_teacher_enabled:
        from .kb_distill import index_teacher_rows, resolve_teacher_site
        if not kb_teacher_samples:
            raise ValueError('KB teacher manifest has no training samples')
        kb_teacher_rows = index_teacher_rows(train_rows)

    seed_kb_slots = int(getattr(args, 'seed_kb_slots', 4) or 0)

    # When --seed-kb is active with an unfrozen writer/query_Q, cache step-0 warmstart normalized query vectors
    # on CPU RAM (tiny: ~5 MB per 10k rows, zero extra GPU VRAM) so query_Q cannot rotate out of the frozen IVF space.
    seed_query_anchors: dict[str, torch.Tensor] = {}
    anchor_cache_path = run / 'seed-kb-query-anchors.pt'
    if seed_kb is not None and writer is not None and not freeze_writer and seed_kb_key_anchor > 0.0:
        if anchor_cache_path.is_file():
            seed_query_anchors = torch.load(anchor_cache_path, map_location='cpu', weights_only=True)
        else:
            was_tr = writer.training
            writer.eval()
            with torch.no_grad():
                for r in train_rows:
                    qt = _seed_kb_query_text(r)
                    q_ref = torch.nn.functional.normalize(
                        writer.encode_query_texts(engine, [qt])[0].detach().float().cpu(), dim=-1,
                    )
                    seed_query_anchors[r['key']] = q_ref
            writer.train(was_tr)
            _atomic_save(seed_query_anchors, anchor_cache_path)

    abl_args = dict(basis_module=basis_module, writer=writer, peer_pool=train_rows, seed=args.seed, index=index,
                    k_pos=args.kb_pos, k_neg=args.kb_neg, sim_threshold=kb_sim_threshold,
                    temperature=kb_sim_temp, min_fallback_sim=kb_min_fallback_sim,
                    seed_kb=seed_kb, seed_kb_slots=seed_kb_slots, k_support=support_traces_k)
    if step == 0 and not resumed and dev_rows:
        result = ablation(engine, head, sites, dev_rows, adapter_id, 0, dev_rows, **abl_args)
        sel0 = _evaluate_dev_checkpoint_selection(
            result,
            step=0,
            best_dev_ce=best_dev_ce,
            best_dev_step=best_dev_step,
            best_kb_lift_nats=best_kb_lift_nats,
            no_improve_evals=no_improve_evals,
            kb_warmup_steps=kb_warmup_steps,
            live_kb_active=live_kb_active,
            require_positive_kb_lift=require_positive_kb_lift,
            allow_unselective_kb_lift=allow_unselective_kb_lift,
        )
        result['dev_selection'] = sel0['dev_selection']
        _write_json(dev_summary_path, {'step': 0, **sel0['dev_selection']})
        msg0 = _format_dev_selection_log(0, sel0['dev_selection'], live_kb_active=live_kb_active)
        if msg0:
            print(msg0, flush=True)
        abl.write(json.dumps(result) + '\n'); abl.flush()

    head.train()
    if writer is not None:
        writer.train()
    warned_nce_no_grad = kb_key_nce_dead_warning
    while step < args.steps:
        started = time.time()
        lr_mult = _lr_scale(step, eff_warmup, args.steps)
        for group in optimizer.param_groups:
            group['lr'] = group['base_lr'] * lr_mult
        optimizer.zero_grad(set_to_none=True)
        losses, tokens = [], 0
        maml_loss_val, comp_loss_val = None, None

        batch_rows = []
        for _ in range(args.batch):
            if position == len(order):
                rng.shuffle(order)
                position = 0
            batch_rows.append(train_rows[order[position]])
            position += 1
        batch_sites = [sites.row(row) for row in batch_rows]
        scales = row_loss_scales([target_tokens(site) for site in batch_sites], args.loss_weighting, args.row_token_cap)
        kb_warmup_active = kb_only or (writer is not None and args.live_kb and step < kb_warmup_steps)
        site_frozen_step = kb_only or (kb_warmup_active and freeze_site_during_kb_warmup)
        use_site_step = not site_frozen_step
        skip_null_restraint = (not kb_only) and (writer is not None and args.live_kb and step < kb_warmup_steps)
        use_var_kb = (
            writer is not None
            and args.live_kb
            and bool(getattr(config, 'variational_kb', False))
            and bool(getattr(writer, 'variational', False))
        )
        kb_kl_vals: list[float] = []
        kb_sigma_vals: list[float] = []
        kb_prec_vals: list[float] = []
        kb_nce_vals: list[float] = []
        kb_nce_no_grad_rows = 0
        empty_kb_rows = 0
        seed_anchor_vals: list[float] = []
        seed_hit_count = 0
        seed_row_count = 0
        seed_sigma_vals: list[float] = []
        seed_prec_vals: list[float] = []
        prec_ref_sigma = float(getattr(config, 'kb_precision_ref_sigma', 1.0))
        in_kb_warmup_window = writer is not None and step < kb_warmup_steps
        for row, site, row_scale in zip(batch_rows, batch_sites, scales):
            tokens += len(site['graph']['nodes'][0]['token_ids'])
            sup_args = {}
            if writer is not None and support_traces_k > 0:
                sup_args = build_support_trace_slots(
                    engine, writer, row, train_rows, k_support=support_traces_k, rng=rng,
                )
            kb_args = {}
            kb_enabled_row = (writer is not None and args.live_kb) or (seed_kb is not None and writer is not None)
            # True empty-KB dropout (independent of distractor null_kb_prob): pass zero KB slots (z_kb=None, exact
            # match with eval joint_no_kb) so AdapterReader and state_out cannot use KB presence as a global-adapter
            # carrier. Skipped when site is frozen (kb_only or freeze_site_during_kb_warmup) since KB is the sole channel.
            empty_kb_step = bool(
                kb_enabled_row and use_site_step and empty_kb_prob > 0.0 and (rng.random() < empty_kb_prob)
            )
            if empty_kb_step:
                empty_kb_rows += 1
            elif writer is not None and args.live_kb:
                null_step = False if skip_null_restraint else (rng.random() < args.null_kb_prob)
                if use_var_kb:
                    from .live_kb_writer import build_live_kb_slots_variational, kb_key_nce_loss
                    from .variational_kb import precision_confidence
                    vb = build_live_kb_slots_variational(
                        engine, writer, row, train_rows, k_pos=args.kb_pos, k_neg=args.kb_neg,
                        temperature=kb_sim_temp,
                        sim_threshold=kb_sim_threshold,
                        min_fallback_sim=kb_min_fallback_sim,
                        null_restraint=null_step, rng=rng, index=index, neg_grad=args.kb_neg_grad,
                        sample=True, prior_sigma=float(config.kb_prior_sigma),
                        free_bits=float(config.kb_free_bits),
                        max_log_sigma=max_log_sigma,
                        stochastic_retrieval=bool(getattr(args, 'stochastic_retrieval', False)),
                    )
                    kb_args = {
                        'z_kb': vb['z_kb'], 'k_kb': vb['k_kb'], 'w_kb': vb['w_kb'],
                        'kb_valid': vb['kb_valid'], 'log_sigma_kb': vb['log_sigma_kb'],
                    }
                    if vb['z_kb'].shape[1] > 0:
                        aux_loss = torch.zeros((), dtype=torch.float32, device=vb['z_kb'].device)
                        if float(config.kb_kl_beta) > 0.0 and vb['kl_loss'].requires_grad:
                            aux_loss = aux_loss + float(config.kb_kl_beta) * row_scale * vb['kl_loss']
                        if not freeze_writer and kb_key_nce_weight > 0.0 and not null_step:
                            nce = kb_key_nce_loss(
                                vb['q_blocks'], vb['k_pos'], vb['k_neg'], temperature=kb_key_nce_temp,
                            )
                            if nce is not None:
                                if nce.requires_grad:
                                    # Also train writer.query_pool (when multi-block) so serving encode_query_texts stays aligned
                                    if hasattr(writer, 'query_pool') and hasattr(writer, '_pool_kv') and vb['q_blocks'].shape[0] > 1:
                                        q_pooled, _ = writer._pool_kv(vb['q_blocks'], None, writer.query_pool)
                                        nce_pool = kb_key_nce_loss(
                                            q_pooled.unsqueeze(0), vb['k_pos'], vb['k_neg'], temperature=kb_key_nce_temp,
                                        )
                                        if nce_pool is not None:
                                            nce = 0.75 * nce + 0.25 * nce_pool
                                    aux_loss = aux_loss + kb_key_nce_weight * row_scale * nce
                                    kb_nce_vals.append(float(nce.detach().item()))
                                else:
                                    kb_nce_no_grad_rows += 1
                                    if not warned_nce_no_grad:
                                        warned_nce_no_grad = True
                                        print(
                                            f'[t2-warn step={step + 1}] kb_key_nce_weight={kb_key_nce_weight} > 0 '
                                            'but kb_key_nce_loss has requires_grad=False (writer key/query heads are frozen)',
                                            flush=True,
                                        )
                        if aux_loss.requires_grad:
                            aux_loss.backward(retain_graph=True)
                        kb_kl_vals.append(float(vb['kl_loss'].detach().item()))
                        kb_sigma_vals.append(float(torch.exp(vb['log_sigma_kb'].detach()).mean().item()))
                        kb_prec_vals.append(float(precision_confidence(
                            vb['log_sigma_kb'].detach(), ref_sigma=prec_ref_sigma,
                        ).mean().item()))
                else:
                    z_kb, k_kb, w_kb, v_kb = build_live_kb_slots(
                        engine, writer, row, train_rows, k_pos=args.kb_pos, k_neg=args.kb_neg,
                        temperature=kb_sim_temp,
                        sim_threshold=kb_sim_threshold,
                        min_fallback_sim=kb_min_fallback_sim,
                        null_restraint=null_step, rng=rng, index=index, neg_grad=args.kb_neg_grad,
                    )
                    kb_args = {'z_kb': z_kb, 'k_kb': k_kb, 'w_kb': w_kb, 'kb_valid': v_kb}
                if seed_kb is not None and not null_step:
                    s_stats: dict = {}
                    kb_args = _merge_seed_kb_slots(
                        seed_kb, writer, engine, row, kb_args,
                        max_slots=seed_kb_slots, prior_sigma=float(config.kb_prior_sigma),
                        precision_ref_sigma=prec_ref_sigma,
                        device=args.device, stats_out=s_stats,
                    )
                    seed_row_count += 1
                    if s_stats.get('seed_hit'):
                        seed_hit_count += 1
                        seed_sigma_vals.append(float(s_stats['seed_mean_sigma']))
                        seed_prec_vals.append(float(s_stats['seed_mean_precision']))
                if seed_query_anchors and row['key'] in seed_query_anchors:
                    qt = _seed_kb_query_text(row)
                    q_cur = torch.nn.functional.normalize(writer.encode_query_texts(engine, [qt])[0].float(), dim=-1)
                    q_ref = seed_query_anchors[row['key']].to(device=q_cur.device, dtype=torch.float32)
                    a_loss = 1.0 - (q_cur * q_ref).sum()
                    if a_loss.requires_grad:
                        (seed_kb_key_anchor * row_scale * a_loss).backward()
                    seed_anchor_vals.append(float(a_loss.detach().item()))
            # During dedicated KB-to-position warmup (or --kb-only mode), disable AdapterReader and (when
            # --freeze-site-during-kb-warmup is set) the site-header channel.
            # Also bypass precision_gate during early KB warmup so noisy early slots cannot self-mute.
            losses.append(site_loss(
                engine, head, site, adapter_id=adapter_id, init_block=sites.block(row),
                basis_module=basis_module, **sup_args, **kb_args,
                use_site=use_site_step,
                use_precision_gate=(False if in_kb_warmup_window else None),
                kv=True, adapter=(not kb_warmup_active), apply_dropout=(not kb_warmup_active),
                backward=True, scale=row_scale,
            ))

        # Site-distinctness regularizer across distinct sites in the batch (skipped when site channel is disabled)
        site_var_loss_val = None
        site_var_weight = 0.0 if site_frozen_step else float(getattr(args, 'site_var_weight', 0.05))
        if site_var_weight > 0.0:
            from .compiled_site import init_block_values
            seen_sites = {}
            for row in batch_rows:
                if row['site'] not in seen_sites:
                    seen_sites[row['site']] = head.encode(init_block_values(sites.block(row)))[0]
            reg = site_decorrelation_loss(list(seen_sites.values()))
            if reg is not None:
                (reg * site_var_weight).backward()
                site_var_loss_val = float(reg.detach())

        # FO-MAML episode: z_site meta-trained for few-shot Tier-1.5 refinement
        # Gated whenever site is frozen (kb_only or freeze_site_during_kb_warmup) so z_site cannot collapse with site_var_weight=0.
        if not site_frozen_step and args.meta_every > 0 and maml_sites and (step + 1) % args.meta_every == 0:
            episode_calls = rng.choice(maml_sites)
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            try:
                maml_loss_val = _fo_maml_episode_step(
                    engine, head, sites, episode_calls, adapter_id=adapter_id, basis_module=basis_module,
                    inner_steps=args.meta_inner_steps, inner_lr=args.meta_inner_lr,
                    prox_lambda=args.meta_prox_lambda, reptile_weight=args.reptile_weight,
                    scale=args.meta_weight, allow_same_task=allow_same_task_maml, rng=rng,
                )
            except Exception as exc:
                is_oom = isinstance(exc, torch.cuda.OutOfMemoryError) or 'CUDA out of memory' in str(exc)
                if not is_oom or os.environ.get('NATLANG_MAML_FAIL_ON_OOM') == '1':
                    raise
                print(f'[t2 step={step + 1}] FO-MAML episode OOM skipped: {exc}', flush=True)
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                maml_loss_val = None

        # compositional cores: C_scope + C_body (gated whenever site is frozen to prevent unregularized z_site collapse)
        if not site_frozen_step and args.comp_every > 0 and (step + 1) % args.comp_every == 0:
            comp_row = rng.choice(train_rows)
            comp_kb = {}
            if writer is not None and not (empty_kb_prob > 0.0 and rng.random() < empty_kb_prob):
                if use_var_kb:
                    from .live_kb_writer import build_live_kb_slots_variational
                    cvb = build_live_kb_slots_variational(
                        engine, writer, comp_row, train_rows, k_pos=args.kb_pos, k_neg=args.kb_neg,
                        temperature=kb_sim_temp,
                        sim_threshold=kb_sim_threshold,
                        min_fallback_sim=kb_min_fallback_sim,
                        null_restraint=(rng.random() < args.null_kb_prob), rng=rng, index=index,
                        neg_grad=args.kb_neg_grad, sample=True,
                        prior_sigma=float(config.kb_prior_sigma), free_bits=float(config.kb_free_bits),
                        max_log_sigma=max_log_sigma,
                    )
                    comp_kb = {
                        'z_kb': cvb['z_kb'], 'k_kb': cvb['k_kb'], 'w_kb': cvb['w_kb'],
                        'kb_valid': cvb['kb_valid'], 'log_sigma_kb': cvb['log_sigma_kb'],
                    }
                else:
                    cz, ck, cw, cv = build_live_kb_slots(
                        engine, writer, comp_row, train_rows, k_pos=args.kb_pos, k_neg=args.kb_neg,
                        temperature=kb_sim_temp,
                        sim_threshold=kb_sim_threshold,
                        min_fallback_sim=kb_min_fallback_sim,
                        null_restraint=(rng.random() < args.null_kb_prob), rng=rng, index=index,
                        neg_grad=args.kb_neg_grad,
                    )
                    comp_kb = {'z_kb': cz, 'k_kb': ck, 'w_kb': cw, 'kb_valid': cv}
            comp_loss_val = _compositional_step(
                engine, head, sites, comp_row, adapter_id=adapter_id, basis_module=basis_module,
                scale=args.comp_weight, kb_args=comp_kb,
            )

        distill_loss_val = None
        distill_every = 0 if kb_only else int(getattr(args, 'distill_adapter_every', 4) or 0)
        distill_weight = float(getattr(args, 'distill_adapter_weight', 1.0) or 0.0)
        if distill_items and distill_every > 0 and distill_weight > 0.0 and (step + 1) % distill_every == 0:
            from .compiled_site import adapter_distillation_loss, init_block_values, project_factor_cores
            item = rng.choice(distill_items)
            want_hdr = item.get('header')
            want_fam = item.get('family')
            matches = [
                r for r in train_rows
                if (want_hdr is not None and r.get('header') == want_hdr)
                or (want_fam is not None and r.get('family') == want_fam)
            ]
            if matches and basis_module is not None:
                match = rng.choice(matches)
                left_b = {n: basis_module.left[n.replace('.', '__')].detach() for n in basis_module.targets}
                right_b = {n: basis_module.right[n.replace('.', '__')].detach() for n in basis_module.targets}
                tgt_cores = project_factor_cores(item['factor_dir'], left_b, right_b)
                d_loss = adapter_distillation_loss(head, init_block_values(sites.block(match)), tgt_cores)
                (distill_weight * d_loss).backward()
                distill_loss_val = float(d_loss.detach().item())

        kb_teacher_kl_val = None
        kb_teacher_every = int(getattr(args, 'kb_teacher_every', 2) or 0)
        kb_teacher_kl_w = float(getattr(args, 'kb_teacher_kl_weight', 1.0) or 0.0)
        kb_teacher_ce_w = float(getattr(args, 'kb_teacher_ce_weight', 0.25) or 0.0)
        kb_teacher_temp = float(getattr(args, 'kb_teacher_temperature', 1.5) or 1.5)
        if kb_teacher_samples and kb_teacher_every > 0 and (kb_teacher_kl_w > 0.0 or kb_teacher_ce_w > 0.0) and (step + 1) % kb_teacher_every == 0:
            from .kb_distill import kb_teacher_distill_step
            ksamp = rng.choice(kb_teacher_samples)
            kitem = resolve_teacher_site(engine, sites, ksamp, *kb_teacher_rows)
            kmetrics = kb_teacher_distill_step(
                engine, head, kitem,
                adapter_id=adapter_id, basis_module=basis_module,
                temperature=kb_teacher_temp, kl_weight=kb_teacher_kl_w, ce_weight=kb_teacher_ce_w,
                allow_unverified_teacher=bool(getattr(args, 'allow_unverified_kb_teacher', False)),
                adapter=(not kb_only), apply_dropout=False, backward=True, scale=1.0,
            )
            kb_teacher_kl_val = float(kmetrics['kl_loss'])

        em_report = None
        em_repro_pairs: list[tuple[str, str]] = []
        if em_kb is not None and not freeze_writer and em_every > 0 and (step + 1) >= em_start_step and (step + 1) % em_every == 0:
            em_report, em_repro_pairs = _em_entry_drift_and_repro(
                engine, head, writer, em_kb, sites, em_peer_clusters,
                adapter_id=adapter_id, basis_module=basis_module, rng=rng,
                entry_steps=int(getattr(args, 'em_entry_steps', 8)),
                entry_lr=float(getattr(args, 'em_entry_lr', 0.05)),
                prox_lambda=float(getattr(args, 'em_prox_lambda', 0.05)),
                support_batch=int(getattr(args, 'em_support_batch', 4)),
                query_batch=int(getattr(args, 'em_query_batch', 2)),
                repro_weight=float(getattr(args, 'em_repro_weight', 0.5)),
                repro_key_weight=float(getattr(args, 'em_repro_key_weight', 0.5)),
                repro_converge_tol=(
                    None if float(getattr(args, 'em_repro_converge_tol', 0.05)) <= 0.0
                    else float(getattr(args, 'em_repro_converge_tol', 0.05))
                ),
                repro_min_sigma=em_repro_min_sigma,
                variational=use_var_kb,
                sim_threshold=kb_sim_threshold,
                temperature=kb_sim_temp,
                max_log_sigma=max_log_sigma,
                adapter=(not kb_only),
                keys_trainable=writer_keys_trainable,
            )

        grad_norm = float(torch.nn.utils.clip_grad_norm_(all_params, args.clip))
        optimizer.step()
        step += 1
        if em_kb is not None and em_repro_pairs:
            em_kb.mark_reproduced(em_repro_pairs)

        encoder_grad = sum(float(p.grad.norm()) ** 2 for p in head.encoder.parameters() if p.grad is not None) ** .5
        basis_grad = (
            sum(float(p.grad.norm()) ** 2 for p in basis_module.parameters() if p.grad is not None) ** .5
            if basis_module is not None else 0.0
        )
        writer_grad = (
            sum(float(p.grad.norm()) ** 2 for p in writer.parameters() if p.grad is not None) ** .5
            if writer is not None else 0.0
        )
        log.write(json.dumps({
            'step': step, 'loss': sum(losses) / len(losses), 'losses': losses,
            'loss_tokens': sum(l * c for l, c in zip(losses, scales)), 'row_scales': scales,
            'site_var_loss': site_var_loss_val,
            'maml_loss': maml_loss_val, 'comp_loss': comp_loss_val,
            'distill_adapter_loss': distill_loss_val,
            'kb_teacher_kl_loss': kb_teacher_kl_val,
            'kb_kl_loss': (sum(kb_kl_vals) / len(kb_kl_vals)) if kb_kl_vals else None,
            'kb_mean_sigma': (sum(kb_sigma_vals) / len(kb_sigma_vals)) if kb_sigma_vals else None,
            'kb_mean_precision': (sum(kb_prec_vals) / len(kb_prec_vals)) if kb_prec_vals else None,
            'kb_key_nce_loss': (sum(kb_nce_vals) / len(kb_nce_vals)) if kb_nce_vals else None,
            'kb_key_nce_no_grad_rows': kb_nce_no_grad_rows,
            'empty_kb_rows': empty_kb_rows,
            'seed_kb_hit_rate': (float(seed_hit_count) / float(seed_row_count)) if seed_row_count > 0 else None,
            'seed_kb_mean_sigma': (sum(seed_sigma_vals) / len(seed_sigma_vals)) if seed_sigma_vals else None,
            'seed_kb_mean_precision': (sum(seed_prec_vals) / len(seed_prec_vals)) if seed_prec_vals else None,
            'seed_kb_key_anchor_loss': (sum(seed_anchor_vals) / len(seed_anchor_vals)) if seed_anchor_vals else None,
            'em': em_report,
            'grad_norm': grad_norm, 'encoder_grad_norm': encoder_grad,
            'basis_grad_norm': basis_grad, 'writer_grad_norm': writer_grad,
            'lr': optimizer.param_groups[0]['lr'], 'tokens': tokens,
            'seconds': round(time.time() - started, 3),
            'cuda_peak_gib': (torch.cuda.max_memory_allocated() / 2 ** 30) if torch.cuda.is_available() else None,
        }) + '\n')
        log.flush()

        if step % args.state_every == 0 or step == args.steps:
            _atomic_save({
                'head': head.state_dict(),
                'basis': None if basis_module is None else basis_module.state_dict(),
                'writer': None if writer is None else writer.state_dict(),
                'writer_backend': writer_backend if writer is not None else None,
                'pplx_revision': getattr(args, 'pplx_revision', None) if writer is not None else None,
                'optimizer': optimizer.state_dict(),
                'step': step, 'order': order, 'position': position,
                'config': config.to_dict(), 'adapter_id': adapter_id, 'learn_basis': learn_basis, 'kb_only': kb_only,
                'objective': OBJECTIVE,
                'rng': {
                    'torch': torch.get_rng_state(),
                    'cuda': torch.cuda.get_rng_state_all() if torch.cuda.is_available() else None,
                    'python': random.getstate(),
                    'run': rng.getstate(),
                },
            }, state_path)
        if index is not None and step % args.kb_index_every == 0:
            index = abl_args['index'] = KbIndex(engine, writer, train_rows)
        if dev_rows and (step % args.eval_every == 0 or step == args.steps):
            result = ablation(engine, head, sites, dev_rows, adapter_id, step, dev_rows, **abl_args)
            sel = _evaluate_dev_checkpoint_selection(
                result,
                step=step,
                best_dev_ce=best_dev_ce,
                best_dev_step=best_dev_step,
                best_kb_lift_nats=best_kb_lift_nats,
                no_improve_evals=no_improve_evals,
                kb_warmup_steps=kb_warmup_steps,
                live_kb_active=live_kb_active,
                require_positive_kb_lift=require_positive_kb_lift,
                allow_unselective_kb_lift=allow_unselective_kb_lift,
            )
            best_dev_ce = sel['best_dev_ce']
            best_dev_step = sel['best_dev_step']
            best_kb_lift_nats = sel['best_kb_lift_nats']
            no_improve_evals = sel['no_improve_evals']
            if sel['promote']:
                _atomic_save({
                    'head': head.state_dict(),
                    'basis': None if basis_module is None else basis_module.state_dict(),
                    'writer': None if writer is None else writer.state_dict(),
                    'writer_backend': writer_backend if writer is not None else None,
                    'pplx_revision': getattr(args, 'pplx_revision', None) if writer is not None else None,
                    'step': step,
                    'dev_ce': sel['dev_selection']['dev_ce'],
                    'kb_lift_nats': sel['dev_selection']['kb_lift_nats'],
                    'kb_lift_positive': sel['dev_selection']['kb_lift_positive'],
                    'kb_selectivity_nats': sel['dev_selection']['kb_selectivity_nats'],
                    'with_kb_ce': sel['dev_selection']['with_kb_ce'],
                    'without_kb_ce': sel['dev_selection']['without_kb_ce'],
                    'config': config.to_dict(),
                    'adapter_id': adapter_id,
                    'learn_basis': learn_basis,
                    'objective': OBJECTIVE,
                }, best_state_path)
            if sel['eligible'] or sel['dev_selection']['kb_lift_nats'] is not None:
                result['dev_selection'] = sel['dev_selection']
                _write_json(dev_summary_path, {'step': step, **sel['dev_selection']})
            msg = _format_dev_selection_log(step, sel['dev_selection'], live_kb_active=live_kb_active)
            if msg:
                print(msg, flush=True)
            abl.write(json.dumps(result) + '\n'); abl.flush()
            if early_stop_patience > 0 and step > kb_warmup_steps and no_improve_evals >= early_stop_patience:
                break

    release_step = step
    if getattr(args, 'export_best', True) and best_state_path.exists():
        best_saved = torch.load(best_state_path, map_location='cpu', weights_only=False)
        head.load_state_dict(best_saved['head'])
        if basis_module is not None and best_saved.get('basis') is not None:
            basis_module.load_state_dict(best_saved['basis'])
        if writer is not None and best_saved.get('writer') is not None:
            writer.load_state_dict(best_saved['writer'])
        release_step = int(best_saved.get('step', step))
    elif require_positive_kb_lift and live_kb_active and dev_rows and best_dev_step is None:
        print(
            f'[t2 dev warning] no dev step beat --require-positive-kb-lift gate; '
            f'falling back gracefully to final step={step} weights for release export',
            flush=True,
        )

    release_row = next((row for row in dev_rows if row['split'] == 'dev-seen'), dev_rows[0] if dev_rows else train_rows[0])
    compile_release(
        engine, head, adapter_id=adapter_id, init_block=sites.block(release_row),
        basis_module=basis_module, out=run / 'release',
        site_id=release_row['site'],
        provenance={'receipt': receipt['code'], 'step': release_step, 'row': release_row['key'], 'header': release_row['header']},
    )
    (run / 'release' / 'site-row.json').write_text(json.dumps(release_row))
    if em_kb is not None:
        em_kb.close()
    return 0


def _dev_selection_ce(result: dict) -> float | None:
    """Dev CE metric for best-checkpoint selection and early stopping.

    Prefers real ``rollout`` rows when present so memorizing smaller synthetic ``call_level_teacher``
    rows cannot mask held-out rollout overfitting (DECISIONS 2026-11-29).
    """
    by_src = result.get('mean_ce_by_source') or {}
    rollout = by_src.get('rollout')
    if isinstance(rollout, dict) and rollout.get('joint') is not None:
        return float(rollout['joint'])
    mean_ce = result.get('mean_ce') or {}
    return None if mean_ce.get('joint') is None else float(mean_ce['joint'])


def _dev_selection_kb_ces(result: dict) -> tuple[float | None, float | None]:
    """Extract paired ``(with_kb_ce, without_kb_ce)`` from a dev ablation result.

    Follows the same rollout-first source priority as ``_dev_selection_ce`` when rollout rows include
    both ``joint`` and ``joint_no_kb``; otherwise falls back to top-level ``with_kb_ce`` / ``without_kb_ce``
    or ``mean_ce`` arms (``joint`` vs ``joint_no_kb`` / ``with_kb`` vs ``without_kb``).
    """
    by_src = result.get('mean_ce_by_source') or {}
    rollout = by_src.get('rollout')
    if isinstance(rollout, dict) and rollout.get('joint') is not None and rollout.get('joint_no_kb') is not None:
        return float(rollout['joint']), float(rollout['joint_no_kb'])
    if result.get('with_kb_ce') is not None and result.get('without_kb_ce') is not None:
        return float(result['with_kb_ce']), float(result['without_kb_ce'])
    mean_ce = result.get('mean_ce') or {}
    if mean_ce.get('joint') is not None and mean_ce.get('joint_no_kb') is not None:
        return float(mean_ce['joint']), float(mean_ce['joint_no_kb'])
    if mean_ce.get('with_kb') is not None and mean_ce.get('without_kb') is not None:
        return float(mean_ce['with_kb']), float(mean_ce['without_kb'])
    return None, None


def _dev_selection_kb_lift(result: dict) -> float | None:
    """Dev KB lift in nats (``without_kb_ce - with_kb_ce``; positive means KB reduced CE)."""
    with_kb_ce, without_kb_ce = _dev_selection_kb_ces(result)
    if with_kb_ce is not None and without_kb_ce is not None:
        return float(without_kb_ce - with_kb_ce)
    if result.get('kb_lift_nats') is not None:
        return float(result['kb_lift_nats'])
    return None


def _dev_selection_kb_selectivity(result: dict) -> float | None:
    """Dev KB content selectivity in nats (``shuffled_kb_minus_joint``; positive means real KB beats shuffled KB)."""
    if result.get('shuffled_kb_minus_joint') is not None:
        return float(result['shuffled_kb_minus_joint'])
    mean_ce = result.get('mean_ce') or {}
    if mean_ce.get('joint') is not None and mean_ce.get('shuffled_kb') is not None:
        return float(mean_ce['shuffled_kb'] - mean_ce['joint'])
    return None


def _evaluate_dev_checkpoint_selection(
    result: dict,
    *,
    step: int,
    best_dev_ce: float,
    best_dev_step: int | None,
    best_kb_lift_nats: float | None,
    no_improve_evals: int,
    kb_warmup_steps: int = 0,
    live_kb_active: bool = False,
    require_positive_kb_lift: bool = False,
    allow_unselective_kb_lift: bool = False,
    min_improvement: float = 1e-6,
) -> dict:
    """Evaluate whether a dev ablation step should promote ``best-compiler-state.pt``.

    Always computes and exposes ``kb_lift_nats = without_kb_ce - with_kb_ce``, ``kb_lift_positive``, and
    ``kb_selectivity_nats = shuffled_kb_minus_joint``. When ``require_positive_kb_lift`` is enabled and a live KB is
    active (or ``kb_lift_nats`` was measured), promotion requires lower ``dev_ce``, ``kb_lift_nats > 0.0``, AND
    ``kb_selectivity_nats > 0.0`` (whenever ``shuffled_kb_minus_joint`` was measured and
    ``allow_unselective_kb_lift`` is False) so KB-presence shortcuts cannot pass the KB lift gate.
    """
    dev_ce = _dev_selection_ce(result)
    with_kb_ce, without_kb_ce = _dev_selection_kb_ces(result)
    kb_lift_nats = _dev_selection_kb_lift(result)
    kb_lift_positive = None if kb_lift_nats is None else bool(kb_lift_nats > 0.0)
    kb_selectivity_nats = _dev_selection_kb_selectivity(result)
    kb_selectivity_positive = None if kb_selectivity_nats is None else bool(kb_selectivity_nats > 0.0)
    eligible = dev_ce is not None and step > kb_warmup_steps
    ce_improved = bool(eligible and dev_ce < best_dev_ce - float(min_improvement))
    kb_gate_active = bool(require_positive_kb_lift) and (bool(live_kb_active) or kb_lift_nats is not None)
    kb_lift_ok = True if not kb_gate_active else (kb_lift_nats is not None and kb_lift_nats > 0.0)
    kb_selectivity_ok = (
        True if (not kb_gate_active or bool(allow_unselective_kb_lift) or kb_selectivity_nats is None)
        else bool(kb_selectivity_nats > 0.0)
    )
    kb_gate_ok = bool(kb_lift_ok and kb_selectivity_ok)
    blocked_by_kb_selectivity = bool(ce_improved and kb_lift_ok and not kb_selectivity_ok)
    blocked_by_kb_lift = bool(ce_improved and not kb_gate_ok)
    promote = bool(ce_improved and kb_gate_ok)

    new_best_ce = best_dev_ce
    new_best_step = best_dev_step
    new_best_kb_lift = best_kb_lift_nats
    new_no_improve = no_improve_evals
    if eligible:
        if promote:
            assert dev_ce is not None
            new_best_ce = dev_ce
            new_best_step = step
            new_best_kb_lift = kb_lift_nats
            new_no_improve = 0
        else:
            new_no_improve = no_improve_evals + 1

    dev_selection = {
        'dev_ce': dev_ce,
        'best_dev_ce': None if not math.isfinite(new_best_ce) else new_best_ce,
        'best_dev_step': new_best_step,
        'kb_lift_nats': kb_lift_nats,
        'kb_lift_positive': kb_lift_positive,
        'kb_selectivity_nats': kb_selectivity_nats,
        'kb_selectivity_positive': kb_selectivity_positive,
        'best_kb_lift_nats': new_best_kb_lift,
        'with_kb_ce': with_kb_ce,
        'without_kb_ce': without_kb_ce,
        'require_positive_kb_lift': bool(require_positive_kb_lift),
        'allow_unselective_kb_lift': bool(allow_unselective_kb_lift),
        'blocked_by_kb_lift': blocked_by_kb_lift,
        'blocked_by_kb_selectivity': blocked_by_kb_selectivity,
        'improved': promote,
        'no_improve_evals': new_no_improve,
    }
    return {
        'eligible': eligible,
        'promote': promote,
        'best_dev_ce': new_best_ce,
        'best_dev_step': new_best_step,
        'best_kb_lift_nats': new_best_kb_lift,
        'no_improve_evals': new_no_improve,
        'dev_selection': dev_selection,
    }


def _format_dev_selection_log(step: int, dev_selection: dict, *, live_kb_active: bool = False) -> str | None:
    """Concise human-readable log line for live-KB dev lift visibility and promotion gating."""
    kb_lift = dev_selection.get('kb_lift_nats')
    kb_sel = dev_selection.get('kb_selectivity_nats')
    with_kb = dev_selection.get('with_kb_ce')
    without_kb = dev_selection.get('without_kb_ce')
    if not live_kb_active and kb_lift is None:
        return None
    if with_kb is None or without_kb is None or kb_lift is None:
        if dev_selection.get('blocked_by_kb_lift'):
            return (
                f"[t2 dev step={step}] dev_ce={dev_selection.get('dev_ce')} "
                f"kb_lift_nats=None (live KB lift unmeasured; best-checkpoint promotion BLOCKED by --require-positive-kb-lift)"
            )
        return None
    sign = 'POSITIVE' if kb_lift > 0.0 else 'NON-POSITIVE'
    status = (
        'PROMOTED' if dev_selection.get('improved')
        else ('BLOCKED_BY_KB_LIFT' if dev_selection.get('blocked_by_kb_lift') else 'kept_best')
    )
    sel_part = '' if kb_sel is None else f' kb_selectivity_nats={kb_sel:+.4f}'
    return (
        f"[t2 dev step={step}] with_kb_ce={with_kb:.4f} without_kb_ce={without_kb:.4f} "
        f"kb_lift_nats={kb_lift:+.4f} ({sign}){sel_part} status={status}"
    )


def export_release(args):
    """Export a Mode-P compiled-site release from any saved T2 ``learner-state.pt`` without waiting for step 5,000."""
    from ..common.code_provenance import code_provenance
    from ..serve import load_native_engine
    from ..serve.store import TensorStore
    from .compiled_site import (
        CompiledSiteConfig, CompiledSiteHead, compile_release, create_compiler_adapter,
        create_learned_compiler_basis,
    )
    saved = torch.load(args.state, map_location='cpu', weights_only=False)
    config = CompiledSiteConfig.from_dict(saved['config'])
    rows = list(_jsonl(args.rows))
    row = (next((r for r in rows if r.get('site') == args.site), None)
           if args.site else next((r for r in rows if r.get('split') == 'dev-seen'), rows[0]))
    if row is None:
        raise ValueError(f'site {args.site!r} not found in {args.rows}')
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    engine = load_native_engine(str(args.checkpoint), base=str(args.base), device=args.device,
                                dtype=getattr(torch, args.dtype), training_state=False)
    engine.store = TensorStore(out / 'store')
    sites = Sites(engine, out)
    basis_module = None
    if saved.get('learn_basis') and saved.get('basis') is not None:
        basis_module = create_learned_compiler_basis(engine, config.targets, config.rank)
        basis_module.load_state_dict(saved['basis'])
        basis_id, adapter_id = basis_module.save_artifact(engine)
        basis_module.basis_id, basis_module.adapter_id = basis_id, adapter_id
        basis_module = basis_module.to(args.device)
    else:
        adapter_id = create_compiler_adapter(engine, config.targets, config.rank)
    head = CompiledSiteHead(config).to(args.device)
    head.load_state_dict(saved['head'])
    head.eval()
    result = compile_release(
        engine, head, adapter_id=adapter_id, init_block=sites.block(row),
        basis_module=basis_module, out=out, site_id=row['site'],
        provenance={'code': code_provenance(), 'step': saved.get('step'), 'source_state': str(args.state),
                    'row': row['key'], 'header': row['header']},
    )
    (out / 'site-row.json').write_text(json.dumps(row))
    print(json.dumps({'out': str(out), 'site': row['site'], 'step': saved.get('step'),
                      'softStates': result.get('softStates'), 'artifacts': result.get('artifacts')}, indent=2))
    return 0


def _summary(rows_path):
    path = Path(rows_path).with_suffix('.summary.json')
    return json.loads(path.read_text()) if path.exists() else None


def _hkb_provenance():
    try:
        from .hkb_dependency import provenance
        return provenance()
    except ModuleNotFoundError as error:
        return {'unavailable': str(error)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(required=True)
    p = sub.add_parser('prepare')
    p.add_argument('--collections', nargs='*', default=[], help='collection directories (each with groups/g*/)')
    p.add_argument('--call-level', nargs='*', default=[], help='call_level_engine teach outputs (DIR or its call-level.jsonl.zst)')
    p.add_argument('--cases', nargs='*', default=[], help='more case rows for call-level tasks (case JSONL, or an authored pool\'s authored.jsonl); held closure is checked over them')
    p.add_argument('--out', required=True)
    p.add_argument('--max-prompt-tokens', type=int, default=8192)
    p.add_argument('--per-site', type=int, default=8)
    p.add_argument('--min-per-site', type=int, default=2)
    p.add_argument('--dev-site-percent', type=int, default=10)
    p.add_argument('--store-dir', type=Path, default=None,
                   help='actor native block store directory for admitting Neuralese/compacted native_state calls')
    p.add_argument('--admit-native-state', action=argparse.BooleanOptionalAction, default=True,
                   help='admit calls importing native_state when all referenced block files exist on disk (default: on)')
    p.add_argument('--strict-jsonl', action='store_true', default=False,
                   help='fail instead of skipping and counting truncated/corrupt rollout JSONL lines (default: skip)')
    p.add_argument('--workers', type=int, default=1,
                   help='parallel worker processes for scanning collection groups (default: 1)')
    p.set_defaults(func=prepare)

    t = sub.add_parser('train')
    t.add_argument('--rows', type=Path, required=True)
    t.add_argument('--checkpoint', type=Path, required=True)
    t.add_argument('--checkpoint-sha256', default=None)
    t.add_argument('--base', type=Path, required=True)
    t.add_argument('--out', type=Path, required=True)
    t.add_argument('--device', default='cuda')
    t.add_argument('--dtype', default='bfloat16', help="the frozen policy's serving dtype")
    t.add_argument('--steps', type=int, default=5000)
    t.add_argument('--batch', type=int, default=4)
    t.add_argument('--lr', type=float, default=2e-4)
    t.add_argument('--warm-lr', type=float, default=2e-5)
    t.add_argument('--basis-lr', type=float, default=1e-4)
    t.add_argument('--weight-decay', type=float, default=.01)
    t.add_argument('--warmup', type=int, default=200)
    t.add_argument('--clip', type=float, default=1.)
    t.add_argument('--rank', type=int, default=16)
    t.add_argument('--inner-rank', type=int, default=4)
    t.add_argument('--compressed-tokens', type=int, default=16,
                   help='Prompt-compression bottleneck: replace repeated N-token header with K<=N synthesized latent '
                        'state tokens (default: 16; 0 opts out to legacy full-length residual).')
    t.add_argument('--subspace-components', type=int, default=0,
                   help='Low-DOF subspace prediction: predict c in R^K over shared [K, r, r] component cores instead '
                        'of raw per-target cores (0: legacy AdapterReader V2).')
    t.add_argument('--subspace-basis', type=Path, default=None,
                   help='Optional FactorSubspaceBasis directory (program_tune.py extract-basis) warm-starting both '
                        'LearnedBankBasis and CompiledSiteHead subspace component cores.')
    t.add_argument('--learn-subspace-components', action=argparse.BooleanOptionalAction, default=True,
                   help='Train shared [K, r, r] subspace component cores jointly (--no-learn-subspace-components keeps donor PCA fixed).')
    t.add_argument('--support-traces', type=int, default=3,
                   help='Condition compiler on 1..K verified same-site support trace summaries '
                        '(disjoint task & source_groups; default: 3, safely no-op without same-site peers; 0 opts out).')
    t.add_argument('--kv-drop', type=float, default=0.1)
    t.add_argument('--adapter-drop', type=float, default=0.1)
    t.add_argument('--state-residual-scale', type=float, default=0.1,
                   help='Initial scale of tanh-bounded KV/conv state residual (0: legacy unbounded residual).')
    t.add_argument('--site-var-weight', type=float, default=0.05,
                   help='Batch site-decorrelation/variance regularization weight preventing z_site collapse (0 opts out).')
    t.add_argument('--normalize-site-slots', action=argparse.BooleanOptionalAction, default=True,
                   help='RMS-normalize HeaderEncoder z_site slots to unit RMS matching z_kb (default: on; --no-normalize-site-slots opts out)')
    t.add_argument('--learn-basis', action=argparse.BooleanOptionalAction, default=True)
    t.add_argument('--init-basis-factors', nargs='*', default=[],
                   help='verified Mode-P LoRA factor dirs to warm-start LearnedBankBasis from real adaptation deltas (instead of base weight SVD)')
    t.add_argument('--distill-adapters', type=Path, default=None,
                   help='JSON list of {"family"|"header", "factor_dir"} verified RL LoRAs for 2nd-Futamura adapter distillation')
    t.add_argument('--distill-adapter-every', type=int, default=4)
    t.add_argument('--distill-adapter-weight', type=float, default=1.0)
    t.add_argument('--kb-teacher-manifest', type=Path, default=None,
                   help='Opt-in natlang.kb-distill-teacher/1 JSONL manifest (+ .pt sidecar) for auxiliary KB-teacher KL distillation (default: off)')
    t.add_argument('--kb-teacher-distill', action=argparse.BooleanOptionalAction, default=None,
                   help='Enable/disable KB-teacher distillation hook (defaults to on iff --kb-teacher-manifest is supplied)')
    t.add_argument('--kb-teacher-every', type=int, default=2)
    t.add_argument('--kb-teacher-kl-weight', type=float, default=1.0)
    t.add_argument('--kb-teacher-ce-weight', type=float, default=0.25)
    t.add_argument('--kb-teacher-temperature', type=float, default=1.5)
    t.add_argument('--allow-unverified-kb-teacher', action='store_true', default=False,
                   help='Opt-out: allow KB teachers without positive gains over both controls in --kb-teacher-manifest')
    t.add_argument('--tap-source', choices=('state', 'hidden'), default='state',
                   help='HeaderEncoder input taps: .nzs state rows (default) or LFM3 residual-stream hidden states')
    t.add_argument('--live-kb', action=argparse.BooleanOptionalAction, default=True)
    t.add_argument('--variational-kb', action=argparse.BooleanOptionalAction, default=True,
                   help='Variational (mu, log_sigma) KB bottleneck + VIB KL + Bayesian precision gating (default: on; --no-variational-kb opts out)')
    t.add_argument('--precision-gate', action=argparse.BooleanOptionalAction, default=True,
                   help='Attenuate high-uncertainty KB slots toward null_slot using 1/(1 + mean(sigma^2)/ref^2) (default: on)')
    t.add_argument('--kb-detach-precision-gate', action=argparse.BooleanOptionalAction, default=True,
                   help='Detach log_sigma inside precision_gate so noisy early slots cannot self-mute via CE gradient (default: on)')
    t.add_argument('--kb-kl-beta', type=float, default=1e-3, help='VIB KL weight on variational KB slots')
    t.add_argument('--kb-free-bits', type=float, default=0.002,
                   help='Per-dim KL free bits (nats) preventing posterior collapse (default: 0.002 so kl_dim around prior_sigma=0.25 has live gradient; opt-out: 0.1)')
    t.add_argument('--kb-prior-sigma', type=float, default=0.25, help='Target exploration prior std for unit-RMS VIB KL (opt-out: 1.0)')
    t.add_argument('--kb-init-log-sigma', type=float, default=-1.4, help='Initial log_sigma bias on writer log_sigma_head (default: -1.4)')
    t.add_argument('--kb-max-log-sigma', type=float, default=-0.5, help='Upper clamp on log_sigma during SFT (default: -0.5, sigma<=0.606)')
    t.add_argument('--kb-sigma-lr-scale', type=float, default=0.1, help='LR multiplier on log_sigma_head relative to --lr (default: 0.1)')
    t.add_argument('--kb-sim-threshold', type=float, default=0.15, help='Similarity threshold for softplus KB evidence gate (default: 0.15; opt-out: -0.25)')
    t.add_argument('--kb-sim-temp', type=float, default=0.05,
                   help='Temperature for softplus KB similarity gate (default: 0.05 so sim=0 gives w_kb<=0.05 < null_mass=0.1; opt-out: 0.25)')
    t.add_argument('--kb-min-fallback-sim', type=float, default=None,
                   help='Minimum cosine similarity for KbIndex fallback peer injection when no related peer exists (default: --kb-sim-threshold; opt-out: -1.0)')
    t.add_argument('--freeze-key-heads-with-warm', action='store_true', default=False,
                   help='Opt-out: also freeze tiny writer/query key projection heads when --warm-lr 0 (default: keep key heads trainable so kb_key_nce_loss stays alive)')
    t.add_argument('--kb-key-nce-weight', type=float, default=0.05, help='Contrastive InfoNCE key alignment loss weight (default: 0.05; 0.0 opts out)')
    t.add_argument('--kb-key-nce-temp', type=float, default=0.1, help='InfoNCE temperature for contrastive key alignment (default: 0.1)')
    t.add_argument('--stochastic-retrieval', action=argparse.BooleanOptionalAction, default=False,
                   help='Use Plackett-Luce stochastic top-k retrieval from KbIndex during training/RL exploration')
    t.add_argument('--kb-only', action=argparse.BooleanOptionalAction, default=False,
                   help='Frozen-decoder KB-only learning: freezes HeaderEncoder, AdapterReader, and basis so all gains flow through the variational KB channel')
    t.add_argument('--freeze-writer', action=argparse.BooleanOptionalAction, default=False,
                   help='Keep warm-started 000000002 writer_H / value_head / query_Q frozen so LFM3 aligns directly to the 1,020,503 pre-embedded spatial KB records')
    t.add_argument('--seed-kb', type=Path, default=None,
                   help='Optional pre-embedded 000000002 Hindsight-KB SQLite database (knowledge.sqlite)')
    t.add_argument('--seed-kb-scopes', nargs='+', default=['agentic'],
                   help='Scopes queried from --seed-kb (default: agentic)')
    t.add_argument('--seed-kb-slots', type=int, default=4,
                   help='Number of pre-embedded spatial slots retrieved per call from --seed-kb')
    t.add_argument('--seed-kb-index', choices=('ivf', 'exact'), default='ivf',
                   help='Index backend used by --seed-kb (default: ivf for the 1M-record 000000002 DB)')
    t.add_argument('--seed-kb-key-anchor', type=float, default=0.1,
                   help='Cosine tether weight anchoring unfrozen query_Q to step-0 warmstart keys when --seed-kb is active (default: 0.1; 0.0 opts out)')
    t.add_argument('--writer-backend', choices=('pplx', 'embed'), default='pplx',
                   help='pplx: hindsight-kb PPLXBlockEncoder H/Q warm-started from 000000002 (Stage C); embed: CPU unit-test stand-in')
    t.add_argument('--warmstart-dir', type=Path, default=None, help='directory containing writer_H.pt and query_Q.pt from extract_lfm3_warmstart.py')
    t.add_argument('--pplx-revision', default=None, help='pinned HF commit SHA for perplexity-ai/pplx-embed-v2-late-0.6b')
    t.add_argument('--pplx-hf-kernels', action=argparse.BooleanOptionalAction, default=None,
                   help="the pplx backbone's FLA/causal-conv/Liger kernels (default: on for CUDA, as 000000002 trained)")
    t.add_argument('--kb-pos', type=int, default=2)
    t.add_argument('--kb-neg', type=int, default=2)
    t.add_argument('--kb-warmup-steps', type=int, default=250,
                   help='initial steps focusing exclusively on z_kb -> Mode-P position state residuals (adapter=False, '
                        'site frozen by default, no null restraint) so KB reading warms up before joint training '
                        '(auto-scaled when >= --steps unless --allow-unscaled-warmup; 0: off)')
    t.add_argument('--allow-unscaled-warmup', action='store_true', default=False,
                   help='Opt-out: keep raw --warmup and --kb-warmup-steps even when they exceed --steps')
    t.add_argument('--freeze-site-during-kb-warmup', action=argparse.BooleanOptionalAction, default=False,
                   help='Disable the site-header channel (and gate FO-MAML / compositional steps) during KB warmup '
                        '(default: off so z_site + site_var_weight train from step 1; --freeze-site-during-kb-warmup opts in)')
    t.add_argument('--kb-index-every', type=int, default=250,
                   help="refresh the writer's key index of the train pool every N steps; positives are filled by "
                        'similarity from it where a row has too few same-family/same-site peers (0: no fill)')
    t.add_argument('--kb-neg-grad', action=argparse.BooleanOptionalAction, default=True,
                   help='encode Live-KB distractors with gradient into the writer (--no-kb-neg-grad: without)')
    t.add_argument('--mask-non-student-context', action=argparse.BooleanOptionalAction, default=True,
                   help="a teacher reply's think block (empty or not) and lead-in, and an own reply's unsampled empty "
                        'think block, are zero-weight context (serve.targets.target_context_end)')
    t.add_argument('--divergence-boost', type=float, default=4.0,
                   help='Upweight decisive action-flipping tokens on matched-repair rows carrying failed_target or '
                        'divergence indices (default: 4.0; 1.0 or --no-divergence-boost opts out; no-op on plain rows)')
    t.add_argument('--no-divergence-boost', dest='use_divergence_boost', action='store_false', default=True,
                   help='Opt-out: disable divergence-token upweighting on matched-repair rows')
    t.add_argument('--stratify-dev', action=argparse.BooleanOptionalAction, default=True,
                   help='Stratify --dev-rows evenly across source_kind buckets so seed_kb_agentic is always ablated (--no-stratify-dev opts out)')
    t.add_argument('--loss-weighting', choices=('tokens', 'rows'), default='tokens',
                   help='tokens: each row counts by its target tokens (capped by --row-token-cap); rows: equally')
    t.add_argument('--row-token-cap', type=int, default=512,
                   help='with --loss-weighting tokens, a row counts as at most this many target tokens (0: no cap)')
    t.add_argument('--null-kb-prob', type=float, default=0.2, help='rows that see distractors only (plan: 20%%)')
    t.add_argument('--empty-kb-prob', type=float, default=0.25,
                   help='Probability of dropping all KB slots (z_kb=None, matching eval joint_no_kb) on a training row '
                        'so AdapterReader and state_out cannot use KB presence as a global-adapter carrier (default: 0.25; 0.0 opts out)')
    t.add_argument('--meta-every', type=int, default=4)
    t.add_argument('--meta-inner-steps', type=int, default=2)
    t.add_argument('--meta-inner-lr', type=float, default=0.05)
    t.add_argument('--meta-prox-lambda', type=float, default=0.01)
    t.add_argument('--meta-weight', type=float, default=0.5)
    t.add_argument('--reptile-weight', type=float, default=0.1)
    t.add_argument('--allow-same-task-maml', action='store_true', default=False,
                   help='Opt-out: allow same-task / overlapping-source_group support calls in FO-MAML episodes '
                        '(default: strictly cross-task & source_group disjoint)')
    t.add_argument('--comp-every', type=int, default=4)
    t.add_argument('--comp-weight', type=float, default=0.5)
    t.add_argument('--em-every', type=int, default=16,
                   help='alternating Mode-2 EM cycle (direct KB entry drift + single-optimizer reproduction) every N steps (0: off)')
    t.add_argument('--em-start-step', type=int, default=-1,
                   help='first step at which EM runs (default -1: max(--warmup, 50) so head learns to read z_kb first)')
    t.add_argument('--em-kb', type=Path, default=None, help='optional ScopedExperienceKB SQLite path (default: RUN/em-kb.sqlite)')
    t.add_argument('--em-entry-steps', type=int, default=8)
    t.add_argument('--em-entry-lr', type=float, default=0.05)
    t.add_argument('--em-prox-lambda', type=float, default=0.05)
    t.add_argument('--em-support-batch', type=int, default=4, help='disjoint support peer tasks per E-step')
    t.add_argument('--em-query-batch', type=int, default=2, help='disjoint held-out query peer tasks per E-step')
    t.add_argument('--em-repro-weight', type=float, default=0.5, help='M-step reproduction loss weight in main MasterAdamW step')
    t.add_argument('--em-repro-key-weight', type=float, default=0.5)
    t.add_argument('--em-repro-converge-tol', type=float, default=0.05,
                   help='per-entry reproduction error threshold required before marking a drifted entry reproduced (<=0: mark immediately)')
    t.add_argument('--em-repro-min-sigma', type=float, default=0.5,
                   help='minimum effective sigma floor in variational EM M-step reproduction_loss preventing 1/sigma^2 gradient explosions (default: 0.5; 0.0 opts out)')
    t.add_argument('--dev-rows', type=int, default=24)
    t.add_argument('--eval-every', type=int, default=50)
    t.add_argument('--early-stop-patience', type=int, default=3,
                   help='stop after N consecutive non-improving dev evals post-kb-warmup (0: disable)')
    t.add_argument('--export-best', action=argparse.BooleanOptionalAction, default=True,
                   help='export release/ from best-compiler-state.pt (best held-out rollout/joint dev CE) instead of final step')
    t.add_argument('--require-positive-kb-lift', action=argparse.BooleanOptionalAction, default=True,
                   help='when a live KB is attached, only promote best-compiler-state.pt when dev kb_lift_nats > 0 '
                        'AND shuffled_kb_minus_joint > 0 (default: on when --live-kb is active, graceful fallback if no '
                        'step beats gate; --no-require-positive-kb-lift opts out)')
    t.add_argument('--allow-unselective-kb-lift', action='store_true', default=False,
                   help='Opt-out: allow --require-positive-kb-lift to promote when kb_lift_nats > 0 even if shuffled_kb_minus_joint <= 0')
    t.add_argument('--state-every', type=int, default=100)
    t.add_argument('--seed', type=int, default=0)
    t.set_defaults(func=train)

    er = sub.add_parser('export-release', help='Export a Mode-P compiled-site release from any saved T2 learner-state.pt')
    er.add_argument('--state', type=Path, required=True)
    er.add_argument('--rows', type=Path, required=True)
    er.add_argument('--checkpoint', type=Path, required=True)
    er.add_argument('--base', type=Path, required=True)
    er.add_argument('--out', type=Path, required=True)
    er.add_argument('--site', default=None, help='Optional site hash to export (default: first dev-seen row).')
    er.add_argument('--device', default='cuda')
    er.add_argument('--dtype', default='bfloat16')
    er.set_defaults(func=export_release)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == '__main__':
    raise SystemExit(main())
