#!/usr/bin/env python3
"""Use ablation of learned-operator states (plans/neuralese/OPERATORS_RESTORE_20261117.md §3.5).

For every consumer chain of `operator_rows.py` (a test split), the consumer's target NLL (nats per target token) with:

* ``actual``: the state computed in-graph from its own producer document (the in-context capture, the pass-through
  `lfm3_fast_train.passthrough_plan`, no gradient);
* ``standalone``: the same reply content written from position 0 (`[produce_open] + span`, the context-free text write engines made before 2026-11-25):
  whether the in-context capture carries more than its tokens;
* ``shuffled``: the state of another case of the same source (a derangement), its span spliced in at the import;
* ``text-cut``: the runtime's text cut of the value instead of any state (`*.test-textcut.pkl`);
* ``inline``: the reply's tokens as ordinary tokens where the state stood, no import and no consume markers: what the
  engines serve by default since 2026-11-23 (``engine.reads_in_context``, receipt ``in-context-text``), i.e. the
  operator's summary read as text.

Reported per source: mean NLL per arm, the paired per-case differences against ``actual`` with a sign-flip
permutation p and a case-bootstrap 95% CI, by seed provenance where the rows record it.

    operator_ablation.py --rows DIR --checkpoint C --base B --out report.json [--limit N] [--sources a/b,...]
"""
from __future__ import annotations

import argparse
import json
import pickle
import random
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import exp0_sft  # noqa: E402
from natlang_neuralese.train import lfm3_fast as lfm3_fast_train  # noqa: E402

ARMS = ('actual', 'standalone', 'shuffled', 'text-cut', 'inline')
COMPRESSION_2X2_ARMS = ('raw', 'header_only', 'evidence_only', 'both')


def with_span(chain, key, span, document):
    """``chain`` with the import ``key``'s placeholder rows replaced by ``span`` (any length) read from ``document``."""
    (at, _), = [item for item in chain['imports'] if item[1] == key]
    old = chain['sources'][key]
    n = old['stop'] - old['start']
    shift = len(span) - n
    ids = np.concatenate([chain['ids'][:at], np.asarray(span, np.int32), chain['ids'][at + n:]])
    segs = [(start + shift if start > at else start, length, row) for start, length, row in chain['segs']]
    imports = [(start + shift if start > at else start, other) for start, other in chain['imports']]
    sources = {**chain['sources'], key: document}
    return {**chain, 'ids': ids, 'segs': segs, 'imports': imports, 'sources': sources}


def span_of(document):
    return document['ids'][document['start']:document['stop']]


def standalone(chain, produce_open):
    out = chain
    for _, key in chain['imports']:
        span = span_of(chain['sources'][key])
        document = {'ids': np.concatenate([np.asarray([produce_open], np.int32), span]), 'start': 1,
                    'stop': 1 + len(span)}
        out = {**out, 'sources': {**out['sources'], key: document}}
    return out


def inline(chain, consume_open, consume_close):
    """``chain`` with every import read in context: its span's tokens stay where they stood, the import and the
    consume markers around it are removed (the serving default `in-context-text` read)."""
    ids = chain['ids']
    drop = set()
    for at, key in chain['imports']:
        source = chain['sources'][key]
        n = source['stop'] - source['start']
        if at < 1 or ids[at - 1] != consume_open or ids[at + n] != consume_close:
            raise ValueError(f"{chain.get('task')}: import {key} is not between consume markers")
        drop.update((at - 1, at + n))
    keep = np.asarray([i for i in range(len(ids)) if i not in drop])
    shift = lambda position: position - sum(1 for d in drop if d < position)
    segs = [(shift(start), length, row) for start, length, row in chain['segs']]
    return {**chain, 'ids': ids[keep], 'segs': segs, 'imports': [], 'sources': {}}


def shuffled(chains, seed=0):
    """Each chain with every import's state taken from a different chain (a derangement over the list)."""
    order = list(range(len(chains)))
    if len(order) < 2:
        return [None] * len(order)
    rng = random.Random(seed)
    while True:
        rng.shuffle(order)
        if all(i != j for i, j in enumerate(order)):
            break
    out = []
    for chain, donor_index in zip(chains, order):
        donor = chains[donor_index]
        donor_docs = [donor['sources'][key] for _, key in donor['imports']]
        new = chain
        for index, (_, key) in enumerate(chain['imports']):
            document = donor_docs[index % len(donor_docs)]
            new = with_span(new, key, span_of(document), document)
        out.append(new)
    return out


def chain_nll(model, chain, *, adapters=None, trainable_rows=None):
    """Mean NLL per target token of one chain (fast path, pass-through imports, no gradient)."""
    ids, positions, targets, weights, lengths, imports = exp0_sft.row_inputs([chain], 'cuda')
    kw = {k: v for k, v in (('adapters', adapters), ('trainable_rows', trainable_rows)) if v is not None}
    h = lfm3_fast_train.hidden(model, ids, lengths, imports, **kw) if imports is not None or len(lengths) > 1 \
        else lfm3_fast_train.hidden(model, ids, **kw)
    nll = exp0_sft.token_nll(model, h, positions, targets,
                             **({'trainable_rows': trainable_rows} if trainable_rows is not None else {}))
    return float((nll * weights).sum() / weights.sum())


def paired(diffs, rounds=10000, seed=0):
    diffs = np.asarray(diffs, np.float64)
    rng = np.random.default_rng(seed)
    observed = abs(diffs.mean())
    flips = rng.choice([-1., 1.], size=(rounds, len(diffs)))
    p = float(((np.abs((flips * diffs).mean(1)) >= observed).sum() + 1) / (rounds + 1))
    boot = rng.integers(0, len(diffs), size=(rounds, len(diffs)))
    means = diffs[boot].mean(1)
    return {'mean': float(diffs.mean()), 'p': p, 'ci95': [float(np.quantile(means, .025)), float(np.quantile(means, .975))],
            'better_share': float((diffs > 0).mean()), 'n': len(diffs)}


def measure(model, consumers, cuts, role_ids, limit=0, *, adapters=None, trainable_rows=None):
    produce_open, _produce_close, consume_open, consume_close = role_ids
    consumers = consumers[:limit] if limit else consumers
    cut_by_task = {chain['task']: chain for chain in cuts}
    arms = {'actual': consumers, 'standalone': [standalone(c, produce_open) for c in consumers],
            'shuffled': shuffled(consumers), 'text-cut': [cut_by_task.get(c['task']) for c in consumers],
            'inline': [inline(c, consume_open, consume_close) for c in consumers]}
    scores = {arm: [] for arm in ARMS}
    with torch.no_grad():
        for index in range(len(consumers)):
            for arm in ARMS:
                chain = arms[arm][index]
                scores[arm].append(None if chain is None else chain_nll(
                    model, chain, adapters=adapters, trainable_rows=trainable_rows))
    report = {'cases': len(consumers),
              'mean_nll': {arm: float(np.mean([s for s in values if s is not None])) if any(s is not None for s in values)
                           else None for arm, values in scores.items()}}
    for arm in ARMS[1:]:
        pairs = [other - actual for actual, other in zip(scores['actual'], scores[arm]) if other is not None]
        if len(pairs) >= 2:
            report[f'{arm}_minus_actual'] = paired(pairs)
    # What serving reads (inline) against the crisp text cut alone: does the operator's summary help a consumer?
    pairs = [cut - line for line, cut in zip(scores['inline'], scores['text-cut']) if cut is not None and line is not None]
    if len(pairs) >= 2:
        report['text-cut_minus_inline'] = paired(pairs)
    report['per_case'] = [{'task': c['task'], **{arm: scores[arm][i] for arm in ARMS}} for i, c in enumerate(consumers)]
    return report


def _extract_arm_nll_and_tokens(entry, arm):
    """Parse one arm from a 2x2 per-case record: supports float or {'nll': ..., 'tokens': ...}."""
    val = entry.get(arm)
    tok = None
    if isinstance(val, dict):
        nll = None if val.get('nll') is None else float(val['nll'])
        if val.get('tokens') is not None:
            tok = float(val['tokens'])
    else:
        nll = None if val is None else float(val)
    if tok is None:
        tok_map = entry.get('tokens')
        if isinstance(tok_map, dict) and tok_map.get(arm) is not None:
            tok = float(tok_map[arm])
        elif entry.get(f'{arm}_tokens') is not None:
            tok = float(entry[f'{arm}_tokens'])
    return nll, tok


def summarize_2x2_compression_arms(per_case, *, rounds=10000, seed=0):
    """Summarize the paired 2x2 matrix across ``{raw, header_only, evidence_only, both}``.

    Reports mean NLL, mean tokens & tokens saved vs ``raw``, and paired stacking deltas:
      - ``header_only_minus_raw`` (effect of header compression alone)
      - ``evidence_only_minus_raw`` (effect of learned evidence compaction alone)
      - ``both_minus_raw`` (combined effect)
      - ``both_minus_evidence_only`` (incremental NLL change when adding header compression on top of evidence compaction)
      - ``both_minus_header_only`` (incremental NLL change when adding evidence compaction on top of header compression)
      - ``stacking_interaction`` (``(both - evidence_only) - (header_only - raw)``; ~0 = clean additive stacking)
    """
    nlls = {arm: [] for arm in COMPRESSION_2X2_ARMS}
    toks = {arm: [] for arm in COMPRESSION_2X2_ARMS}
    normalized = []
    for idx, entry in enumerate(per_case):
        rec = {'task': entry.get('task', f'case_{idx}')}
        for arm in COMPRESSION_2X2_ARMS:
            nll, tok = _extract_arm_nll_and_tokens(entry, arm)
            nlls[arm].append(nll)
            toks[arm].append(tok)
            rec[arm] = nll
            if tok is not None:
                rec[f'{arm}_tokens'] = tok
        normalized.append(rec)

    def _mean_or_none(vals):
        clean = [v for v in vals if v is not None]
        return float(np.mean(clean)) if clean else None

    mean_nll = {arm: _mean_or_none(nlls[arm]) for arm in COMPRESSION_2X2_ARMS}
    mean_tokens = {arm: _mean_or_none(toks[arm]) for arm in COMPRESSION_2X2_ARMS}

    mean_tokens_saved = {}
    total_tokens_saved = {}
    for arm in ('header_only', 'evidence_only', 'both'):
        saved_pairs = [
            raw_t - arm_t
            for raw_t, arm_t in zip(toks['raw'], toks[arm])
            if raw_t is not None and arm_t is not None
        ]
        mean_tokens_saved[arm] = float(np.mean(saved_pairs)) if saved_pairs else None
        total_tokens_saved[arm] = float(np.sum(saved_pairs)) if saved_pairs else None

    def _paired_diff(lhs_arm, rhs_arm):
        diffs = [
            a - b
            for a, b in zip(nlls[lhs_arm], nlls[rhs_arm])
            if a is not None and b is not None
        ]
        return paired(diffs, rounds=rounds, seed=seed) if len(diffs) >= 1 else None

    interaction_diffs = [
        (b - e) - (h - r)
        for r, h, e, b in zip(nlls['raw'], nlls['header_only'], nlls['evidence_only'], nlls['both'])
        if r is not None and h is not None and e is not None and b is not None
    ]
    paired_cases = len(interaction_diffs)

    return {
        'arms': list(COMPRESSION_2X2_ARMS),
        'cases': len(normalized),
        'paired_cases': paired_cases,
        'mean_nll': mean_nll,
        'mean_tokens': mean_tokens,
        'mean_tokens_saved_vs_raw': mean_tokens_saved,
        'total_tokens_saved_vs_raw': total_tokens_saved,
        'header_only_minus_raw': _paired_diff('header_only', 'raw'),
        'evidence_only_minus_raw': _paired_diff('evidence_only', 'raw'),
        'both_minus_raw': _paired_diff('both', 'raw'),
        'both_minus_evidence_only': _paired_diff('both', 'evidence_only'),
        'both_minus_header_only': _paired_diff('both', 'header_only'),
        'stacking_interaction': (
            paired(interaction_diffs, rounds=rounds, seed=seed) if len(interaction_diffs) >= 1 else None
        ),
        'per_case': normalized,
    }


def chain_nll_compressed(
    model,
    chain,
    span,
    bottleneck,
    *,
    adapters=None,
    trainable_rows=None,
    passthrough=True,
    forward_with_imports=None,
    segment_ids=None,
):
    """Mean NLL per target token AND compressed sequence length with header ``span`` compressed via ``bottleneck``.

    Cleanly preserves and shifts post-header Neuralese ``imports`` via ``shift_chain_imports`` so header compression
    and learned evidence compaction run together on the exact same call.
    """
    from natlang_neuralese.compiler.general_train_hook import (
        shift_chain_imports,
        splice_compressed_header_chain,
    )

    device = model.lm_head.weight.device
    embed_layer = model.get_input_embeddings()
    ids_t = torch.from_numpy(np.asarray(chain['ids'], dtype=np.int64)).to(device)
    pos_list, tgt_list, w_list = [], [], []
    for start, length, seg_row in chain['segs']:
        s, l = int(start), int(length)
        pos_list.append(torch.arange(s - 1, s + l - 1, dtype=torch.long, device=device))
        tgt_list.append(torch.from_numpy(np.asarray(seg_row['sample'], dtype=np.int64)).to(device))
        if 'weight' in seg_row:
            w_list.append(torch.from_numpy(np.asarray(seg_row['weight'], dtype=np.float32)).to(device))
        else:
            w_list.append(torch.ones(l, dtype=torch.float32, device=device))
    positions = torch.cat(pos_list)
    targets = torch.cat(tgt_list)
    weights = torch.cat(w_list)

    embeds = embed_layer(ids_t)
    new_embeds, shifted_pos, _coeffs, metrics = splice_compressed_header_chain(
        embeds, positions, span, bottleneck, segment_ids=segment_ids,
    )
    k_eff = int(metrics['compiled_tokens'])
    imports = chain.get('imports') or ()
    sources = chain.get('sources') or {}
    kw = {k: v for k, v in (('adapters', adapters), ('trainable_rows', trainable_rows)) if v is not None}

    if imports:
        shifted_imports = shift_chain_imports(imports, span, k_eff, sources=sources)
        if forward_with_imports is not None:
            h = forward_with_imports(model, new_embeds, shifted_imports, sources, passthrough=passthrough)
        else:
            plan = lfm3_fast_train.passthrough_plan(
                [(0, shifted_imports, sources)],
                int(new_embeds.shape[0]),
                frozen_all=not bool(passthrough),
            )
            if plan['fixed']:
                raise ValueError('chain_nll_compressed does not support fixed stored-state imports without documents')
            lengths = [int(new_embeds.shape[0])]
            embed_parts = [new_embeds]
            for doc_ids in plan['documents']:
                d_t = torch.from_numpy(np.asarray(doc_ids, dtype=np.int64)).to(device)
                embed_parts.append(embed_layer(d_t))
                lengths.append(int(d_t.shape[0]))
            cat_embeds = torch.cat(embed_parts, dim=0)
            imp_tensors = lfm3_fast_train.passthrough_tensors(plan, device)
            h_all = lfm3_fast_train.hidden(
                model, None, lengths=lengths, imports=imp_tensors, inputs_embeds=cat_embeds, **kw,
            )
            h = h_all[: int(new_embeds.shape[0])]
    elif hasattr(getattr(model, 'model', None), 'layers') and hasattr(getattr(model, 'model', None), 'embedding_norm'):
        h = lfm3_fast_train.hidden(model, None, inputs_embeds=new_embeds, **kw)
    else:
        backbone = getattr(model, 'model', model)
        h = backbone(inputs_embeds=new_embeds.unsqueeze(0), use_cache=False).last_hidden_state[0]

    nll = exp0_sft.token_nll(
        model, h, shifted_pos, targets,
        **({'trainable_rows': trainable_rows} if trainable_rows is not None else {}),
    )
    return float((nll * weights).sum() / weights.sum()), int(new_embeds.shape[0])


def measure_header_compression_2x2(
    model,
    consumers,
    cuts,
    bottleneck,
    tokenizer,
    *,
    limit=0,
    min_header_tokens=8,
    adapters=None,
    trainable_rows=None,
    forward_with_imports=None,
):
    """Evaluate paired 2x2 matrix across {raw, header_only, evidence_only, both} on consumer chains."""
    from natlang_neuralese.compiler.general_train_hook import (
        build_header_segment_ids,
        detect_header_span_and_split,
        imports_disjoint_from_span,
    )

    body_only = bool(getattr(getattr(bottleneck, 'config', None), 'compress_body_only', False))
    device = model.lm_head.weight.device
    consumers = consumers[:limit] if limit else consumers
    cut_by_task = {chain['task']: chain for chain in cuts}
    per_case = []
    with torch.no_grad():
        for cons in consumers:
            task = cons['task']
            raw_chain = cut_by_task.get(task)
            rec = {'task': task}

            if raw_chain is not None:
                rec['raw'] = {
                    'nll': chain_nll(model, raw_chain, adapters=adapters, trainable_rows=trainable_rows),
                    'tokens': int(len(raw_chain['ids'])),
                }
                raw_det = detect_header_span_and_split(
                    raw_chain['ids'], tokenizer, min_header_tokens=min_header_tokens, compress_body_only=body_only,
                )
                raw_span = None if raw_det is None else raw_det[0]
                raw_rel = None if raw_det is None else raw_det[1]
                raw_first_seg = min((int(s) for s, _, _ in raw_chain.get('segs') or ()), default=0)
                if raw_span is not None and raw_first_seg > raw_span[1]:
                    raw_seg = (
                        build_header_segment_ids(raw_span[1] - raw_span[0], raw_rel, device=device)
                        if raw_rel is not None and raw_rel > 0
                        else None
                    )
                    h_nll, h_toks = chain_nll_compressed(
                        model, raw_chain, raw_span, bottleneck,
                        adapters=adapters, trainable_rows=trainable_rows,
                        forward_with_imports=forward_with_imports,
                        segment_ids=raw_seg,
                    )
                    rec['header_only'] = {'nll': h_nll, 'tokens': h_toks}

            rec['evidence_only'] = {
                'nll': chain_nll(model, cons, adapters=adapters, trainable_rows=trainable_rows),
                'tokens': int(len(cons['ids'])),
            }
            ev_det = detect_header_span_and_split(
                cons['ids'], tokenizer, min_header_tokens=min_header_tokens, compress_body_only=body_only,
            )
            ev_span = None if ev_det is None else ev_det[0]
            ev_rel = None if ev_det is None else ev_det[1]
            ev_first_seg = min((int(s) for s, _, _ in cons.get('segs') or ()), default=0)
            if (
                ev_span is not None
                and ev_first_seg > ev_span[1]
                and imports_disjoint_from_span(cons.get('imports'), ev_span, sources=cons.get('sources'))
            ):
                ev_seg = (
                    build_header_segment_ids(ev_span[1] - ev_span[0], ev_rel, device=device)
                    if ev_rel is not None and ev_rel > 0
                    else None
                )
                b_nll, b_toks = chain_nll_compressed(
                    model, cons, ev_span, bottleneck,
                    adapters=adapters, trainable_rows=trainable_rows,
                    forward_with_imports=forward_with_imports,
                    segment_ids=ev_seg,
                )
                rec['both'] = {'nll': b_nll, 'tokens': b_toks}

            per_case.append(rec)
    return summarize_2x2_compression_arms(per_case)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--rows', required=True, help='operator_rows.py output directory')
    parser.add_argument('--checkpoint', required=True)
    parser.add_argument('--base', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--sources', help='comma list of <operator>/<source> (default: every test file)')
    parser.add_argument('--limit', type=int, default=0, help='consumer chains per source')
    parser.add_argument('--header-compression-2x2', action='store_true', default=False,
                        help='Also measure the paired 2x2 matrix {raw, header_only, evidence_only, both}')
    parser.add_argument('--compiler-hook-state', default=None,
                        help='Saved GeneralCompilerHook checkpoint (.pt) for --header-compression-2x2')
    args = parser.parse_args()
    rows = Path(args.rows)
    manifest = json.loads((rows / 'manifest.json').read_text())
    role_ids = manifest['role_ids']
    from natlang_neuralese.train.lfm3_learner import load_effective_policy
    model, state, learner = load_effective_policy(args.checkpoint, args.base, device='cuda', dtype=torch.bfloat16)
    if state and sorted(k for k in state['interface_state'] if k.startswith('adapter.')):
        raise SystemExit('the pass-through embeds producer spans with the embedding: a producer adapter is not modelled')
    adapters = learner.bundles if learner is not None else None
    trainable_rows = learner.trainable_rows if learner is not None else None

    bottleneck = None
    tokenizer = None
    if args.header_compression_2x2:
        if not args.compiler_hook_state:
            raise SystemExit('--header-compression-2x2 requires --compiler-hook-state PATH')
        from transformers import AutoTokenizer
        from natlang_neuralese.compiler.general_train_hook import (
            GeneralCompilerHookConfig,
            GeneralPromptBottleneck,
        )
        saved_hook = torch.load(args.compiler_hook_state, map_location='cpu', weights_only=False)
        hook_cfg = GeneralCompilerHookConfig.from_dict(dict(saved_hook['config']))
        bottleneck = GeneralPromptBottleneck(hook_cfg).to(model.lm_head.weight.device).eval()
        bottleneck.load_state_dict(saved_hook['module'])
        tokenizer = AutoTokenizer.from_pretrained(str(args.base), trust_remote_code=False)

    wanted = set(args.sources.split(',')) if args.sources else None
    report = {'rows': str(rows), 'checkpoint': args.checkpoint, 'sources': {}}
    for name, entry in sorted(manifest['sources'].items()):
        files = entry.get('files') or {}
        if 'test' not in files or (wanted and name not in wanted):
            continue
        chains = pickle.load(open(files['test']['path'], 'rb'))['chains']
        consumers = [c for c in chains if c['segs'][0][2].get('kind') == 'consumer']
        cuts = pickle.load(open(files['test-textcut']['path'], 'rb'))['chains'] if 'test-textcut' in files else []
        src_report = measure(model, consumers, cuts, role_ids, args.limit,
                             adapters=adapters, trainable_rows=trainable_rows)
        if args.header_compression_2x2 and bottleneck is not None:
            src_report['header_compression_2x2'] = measure_header_compression_2x2(
                model, consumers, cuts, bottleneck, tokenizer,
                limit=args.limit,
                min_header_tokens=bottleneck.config.min_header_tokens,
                adapters=adapters, trainable_rows=trainable_rows,
            )
        report['sources'][name] = src_report
        summary = {k: v for k, v in src_report.items() if k != 'per_case'}
        print(json.dumps({name: summary}), flush=True)
    Path(args.out).write_text(json.dumps(report, indent=1) + '\n')


if __name__ == '__main__':
    main()
