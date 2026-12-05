"""Train portable lesson states and their search keys against a frozen procedural compiler.

Run with `python -m natlang_neuralese.compiler.native_lesson_training --help`.
Input rows are verified T2 rollout / teacher calls or its privileged lesson pairs.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import hashlib
from dataclasses import dataclass
from pathlib import Path

import torch
import torch.nn.functional as F

from ..common import stable_softmax
from ..model.native_adapters import run_native
from ..model.shared_state import native_step, splice_block
from ..serve.targets import target_context_end, target_items
from .compiled_site import place_header
from .live_kb_writer import NativeLessonKeys, _engine_embedding_weight
from .native_lesson import NativeLessonCodec

SCHEMA = 'natlang.native-lesson-checkpoint/1'
VERIFIED_KINDS = {'rollout', 'call_level_teacher', 'privileged_redaction', 'sibling_contrastive'}


def load_native_lesson_checkpoint(path, engine, *, compiler_sha=None):
    state = torch.load(path, map_location='cpu', weights_only=True)
    if state.get('schema') != SCHEMA or state.get('native_identity') != engine.native_identity:
        raise ValueError('native lesson checkpoint schema or policy identity mismatch')
    if compiler_sha is not None and state['compiler_sha'] != compiler_sha:
        raise ValueError('native lesson checkpoint was trained against another procedural compiler')
    width = _engine_embedding_weight(engine).shape[-1]
    codec = NativeLessonCodec(width, state['slots']).to(engine.device)
    keys = NativeLessonKeys(width).to(engine.device)
    codec.load_state_dict(state['codec'])
    keys.load_state_dict(state['keys'])
    threshold = float(state['threshold'])
    if not -1. < threshold < 1.:
        raise ValueError('invalid native lesson cosine threshold')
    return codec.eval(), keys.eval(), threshold


def _closure(row, prefix=''):
    task_field = 'lesson_source_task_id' if prefix else 'task_id'
    ids = {str(row.get(task_field) or '')}
    for field in ('source_groups', 'source_ids'):
        ids.update(str(x) for x in row.get(prefix + field) or ())
    return ids - {''}


def _lesson(row):
    return str(row.get('lesson_text') or row.get('kb_experience_text') or row.get('experience_text') or '').strip()


def candidate_lessons(row, peers, rng, count):
    """Offer a paired lesson, a topical peer and random controls. Only lift assigns labels."""
    own = _closure(row)
    result = []
    paired = _lesson(row)
    # An explicit redaction comes from already available input. A sibling pair has a
    # separately checked source. A success row's own verified reply is never its lesson.
    if paired and (row.get('source_kind') == 'privileged_redaction' or (
            row.get('lesson_source_task_id') and own.isdisjoint(_closure(row, 'lesson_')))):
        result.append(paired)
    related, unrelated = [], []
    for peer in peers:
        if not own.isdisjoint(_closure(peer) | _closure(peer, 'lesson_')):
            continue
        text = _lesson(peer)
        if not text or text == paired:
            continue
        bucket = related if peer.get('family') == row.get('family') or peer.get('site') == row.get('site') else unrelated
        bucket.append(text)
    rng.shuffle(related)
    rng.shuffle(unrelated)
    proposed = [*result, *related[:1], *unrelated[:1], *related[1:], *unrelated[1:]]
    return list(dict.fromkeys(proposed))[:count]


def utility_key_loss(scores, lifts, *, threshold, min_lift, temperature=0.1):
    """Train absolute cosine scores around the serving cutoff, including all-negative calls."""
    advantage = lifts.detach() - min_lift
    labels = (advantage > 0).float()
    # Stronger gains and measured harm get larger votes; tiny/zero lifts remain negatives.
    weights = 1. + advantage.abs().clamp(max=1.) / max(min_lift, 0.05)
    terms = F.binary_cross_entropy_with_logits((scores - threshold) / temperature, labels, reduction='none')
    calibrated = (weights * terms).sum() / weights.sum()
    # Among useful records prefer the one whose measured gain exceeds its matched
    # controls. All-negative calls use only the abstention loss above.
    gap = lifts.detach()[:, None] - lifts.detach()[None, :]
    valid = (gap > min_lift) & (advantage[:, None] > 0)
    if not valid.any():
        return calibrated
    pair_weights = gap[valid].clamp(max=1.)
    pair_scores = (scores[:, None] - scores[None, :])[valid] / temperature
    ranking = (F.softplus(-pair_scores) * pair_weights).sum() / pair_weights.sum()
    return calibrated + ranking


@dataclass
class Call:
    prompt: list
    labels: torch.Tensor
    context_lead: int
    header_id: str
    adapter_id: str

    @classmethod
    def from_row(cls, engine, service, row):
        tools = row.get('tools') or []
        release = service.compile_site(site_id=row['site'], header=row['header'], messages=row['messages'], tools=tools)
        sid = release['nativeStateId']
        messages = place_header(row['messages'], row['header'], sid)
        prompt, continuation = target_items(engine, messages, tools, row['target'])
        if any(kind != 'tok' for kind, _ in continuation):
            raise ValueError('native lesson training needs a token continuation')
        ids = [value for _, value in continuation]
        lead = target_context_end(engine.tokenizer, row['target'], ids, own=row.get('source_kind') == 'rollout')
        if lead >= len(ids):
            raise ValueError('no supervised reply tokens for this call')
        return cls(prompt, torch.tensor(ids, device=engine.device), lead, sid, release['adapterId'])

    def logits(self, engine, lesson=None):
        """One consume span for header + native lesson, exactly as served. Align on reply tokens only."""
        cache = None
        pending = []
        last_hidden = None
        model = engine.shared_model

        def flush():
            nonlocal cache, last_hidden
            for start in range(0, len(pending), engine.prefill_tokens):
                ids = torch.tensor([pending[start:start + engine.prefill_tokens]], device=engine.device)
                out = native_step(model, ids, cache)
                cache, last_hidden = out['cache'], out['h_final'][:, -1:]
            pending.clear()

        def splice(block):
            nonlocal cache
            source = (block.adapter_binding or {}).get('base_native_identity') or {
                name: getattr(block, name) for name in engine.native_identity}
            if source != engine.native_identity:
                raise ValueError('recorded call imports a native state from another policy')
            cache = splice_block(model, cache, block, checkpoint_sha256=block.checkpoint_sha256,
                                 tokenizer_fingerprint=block.tokenizer_fingerprint,
                                 embedding_weight_sha256=block.embedding_weight_sha256)

        header_count = 0
        for kind, value in self.prompt:
            if kind == 'tok':
                pending.append(value)
                continue
            if kind not in ('block', 'block_stop'):
                raise ValueError(f'unsupported native lesson prompt item {kind!r}')
            sid = value['id'] if isinstance(value, dict) else value
            pending.append(engine.role_tokens.consume_open)
            flush()
            splice(engine.store.get_native_state(sid).block)
            if sid == self.header_id:
                header_count += 1
                if isinstance(lesson, str):
                    pending.extend(engine.tokenizer(lesson, add_special_tokens=False,
                                                    split_special_tokens=True)['input_ids'])
                elif lesson is not None:
                    splice(lesson)
            pending.append(engine.role_tokens.consume_close)
        if header_count != 1:
            raise ValueError('expected one compiled header in the target call')
        flush()
        # The last prompt hidden predicts the first target; subsequent positions see
        # only earlier gold tokens, including any leading context that carries no loss.
        hidden = [last_hidden]
        for chunk in self.labels[:-1].split(engine.prefill_tokens):
            if chunk.numel():
                out = native_step(model, chunk[None], cache)
                cache = out['cache']
                hidden.append(out['h_final'])
        return model.logits(torch.cat(hidden, dim=1)[0, self.context_lead:])


def lesson_step(engine, call, query, texts, codec, keys, *, threshold, min_lift, selected, update=True):
    """Measure all candidates on the same tokens, then differentiate one real or swapped lesson.

    Margin is bounded by the *text* teacher's own advantage. This makes a naturally helpful
    shuffled lesson a legitimate positive and prevents reward for degrading a distractor.
    """
    if len(set(texts)) != len(texts) or len(texts) < 2:
        raise ValueError('lesson training requires at least two distinct matched candidates')
    binding = [{'id': call.adapter_id, 'scale': 1.0}]
    labels = call.labels[call.context_lead:]
    ce = lambda logits: -stable_softmax.token_logprobs(logits, labels).float().mean()
    with torch.no_grad():
        null = run_native(engine, lambda: ce(call.logits(engine)), binding)
        teacher_ce, native_ce = [], []
        teacher_logits = None
        for index, text in enumerate(texts):
            logits = run_native(engine, lambda: call.logits(engine, text), binding)
            teacher_ce.append(ce(logits))
            if index == selected:
                teacher_logits = logits
            block = codec.encode(engine, text)
            native_ce.append(run_native(engine, lambda: ce(call.logits(engine, block)), binding))
        teacher_ce = torch.stack(teacher_ce)
        native_ce = torch.stack(native_ce)
        # Both the written lesson and its deployed representation must beat silence.
        lift = null - torch.maximum(teacher_ce, native_ce)
        others = [i for i in range(len(texts)) if i != selected]
        # Match the empirical pairwise delta, clipping the control at the null to
        # prevent an accidentally harmful control making the real lesson seem helpful.
        control_text = torch.minimum(null, teacher_ce[others].mean())
        control_native = torch.minimum(null, native_ce[others].mean())
        margin = (control_text - teacher_ce[selected]).clamp(0, 1)

    block = codec.encode(engine, texts[selected])

    def distill():
        student = call.logits(engine, block)
        kl = stable_softmax.forward_kl(student, teacher_logits, reduction='mean')
        loss_ce = ce(student)
        advantage_loss = torch.where(margin > 0, F.relu(loss_ce - control_native + margin), 0.)
        # If text was unhelpful, explicitly penalize a common unearned CE gain.
        excess_gain = torch.where(null - teacher_ce[selected] <= min_lift,
                                 F.relu(torch.minimum(null, teacher_ce[selected]) - loss_ce), 0.)
        loss = kl + advantage_loss + excess_gain
        if update:
            loss.backward()
        return kl.detach()

    kl = run_native(engine, distill, binding)
    q = keys.encode_query_texts(engine, [query])[0]
    scores = keys.encode_record_texts(engine, texts) @ q
    key_loss = utility_key_loss(scores, lift, threshold=threshold, min_lift=min_lift)
    if update:
        key_loss.backward()
    return {'loss_kl': float(kl), 'loss_keys': float(key_loss.detach()), 'null_ce': float(null),
            'text_ce': teacher_ce.tolist(), 'native_ce': native_ce.tolist(), 'measured_lift': lift.tolist(),
            'similarity': scores.detach().tolist(), 'selected': selected}


@torch.no_grad()
def evaluate_dev(engine, service, sites, dev, train_rows, codec, keys, args):
    """Fixed dev calls with train-only donors; report the change after applying the serving cutoff."""
    from .call_query import experience_query_text
    rng = random.Random(args.seed + 1)
    results = []
    for row in rng.sample(dev, len(dev)):
        texts = candidate_lessons(row, train_rows, rng, args.candidates)
        if len(texts) < 2:
            continue
        sites._hydrate_episode_states(row)
        call = Call.from_row(engine, service, row)
        measures = lesson_step(engine, call, experience_query_text(row), texts, codec, keys,
                               threshold=args.threshold, min_lift=args.min_lift, selected=0, update=False)
        scores = measures['similarity']
        best = max(range(len(scores)), key=scores.__getitem__)
        accept = scores[best] > args.threshold
        null, arms = measures['null_ce'], measures['native_ce']
        results.append({'row': row.get('key'), **measures, 'retrieved': best if accept else None,
                        'retrieved_lift': null - arms[best] if accept else 0.,
                        'random_lift': null - sum(arms) / len(arms),
                        'useful_candidate_exists': max(measures['measured_lift']) > args.min_lift})
        if len(results) >= args.dev_calls:
            break
    return {'calls': len(results), 'mean_retrieved_lift': (
            sum(r['retrieved_lift'] for r in results) / len(results) if results else None),
            'abstained': sum(r['retrieved'] is None for r in results), 'paired_results': results}


def train(args):
    from ..common.code_provenance import code_provenance
    from ..common.hashing import sha256_file_hex
    from ..serve.store import TensorStore
    from scripts.neuralese_data.prepare_privileged_kb_rows import filter_held_rows
    from .call_query import experience_query_text
    from .run_t2 import Sites, _atomic_save, _jsonl, _write_json
    from .t3_server import CompiledSiteService

    if (args.steps < 1 or args.slots < 1 or args.candidates < 2 or args.save_every < 1 or args.dev_calls < 0
            or not math.isfinite(args.lr) or args.lr <= 0 or not -1 < args.threshold < 1
            or not math.isfinite(args.min_lift) or args.min_lift < 0):
        raise ValueError('invalid native lesson training settings')

    eligible = [r for r in _jsonl(args.rows) if r.get('split') in ('train', 'dev-seen', 'dev-unseen', 'dev') and r.get('task_id')
            and (r.get('source_kind') in VERIFIED_KINDS or r.get('verified') is True)
            and r.get('verified') is not False and r.get('verification_outcome') != 'failed_negative']
    admitted, _ = filter_held_rows(eligible, held_manifest=args.held_manifest)
    rows = [r for r in admitted if r['split'] == 'train']
    dev = [r for r in admitted if r['split'] != 'train']
    if not rows:
        raise ValueError('no verified, admitted train calls')
    run = Path(args.out)
    run.mkdir(parents=True, exist_ok=True)
    artifact = run / 'native-lesson.pt'
    recipe = {k: getattr(args, k) for k in ('lr', 'min_lift', 'threshold', 'candidates', 'slots', 'seed', 'dtype')}
    recipe['rows_sha'] = sha256_file_hex(args.rows)
    # This digest changes when held reservations remove a previously admitted call.
    recipe['train_keys_sha'] = hashlib.sha256(json.dumps([
        (r.get('task_id'), r.get('key')) for r in rows]).encode()).hexdigest()
    rng = random.Random(args.seed)
    torch.manual_seed(args.seed)
    service = CompiledSiteService.from_t2_state(
        state_path=args.compiler_state, checkpoint=args.checkpoint, base=args.base,
        release_root=run / 'baseline', store=TensorStore(run / 'store'),
        # Only the procedural head and its basis are needed. Skip the legacy external writer.
        load_experience_writer=False, device=args.device, dtype=args.dtype, max_cache_entries=4,
        max_header_cache_entries=4)
    engine = service.compiler.engine
    engine.shared_model.eval().requires_grad_(False)
    service.compiler.head.requires_grad_(False)
    if service.compiler.basis_module is not None:
        service.compiler.basis_module.requires_grad_(False)
    sites = Sites(engine, run)
    width = _engine_embedding_weight(engine).shape[-1]
    codec, keys = NativeLessonCodec(width, args.slots).to(engine.device), NativeLessonKeys(width).to(engine.device)
    optimizer = torch.optim.AdamW([*codec.parameters(), *keys.parameters()], lr=args.lr)
    start = 0
    if artifact.exists():
        saved = torch.load(artifact, map_location='cpu', weights_only=True)
        if (saved.get('recipe') != recipe or saved.get('compiler_sha') != service.compiler_sha
                or saved.get('native_identity') != engine.native_identity or saved.get('schema') != SCHEMA):
            raise ValueError('native lesson resume requires the original training recipe, data, compiler and policy')
        codec.load_state_dict(saved['codec'])
        keys.load_state_dict(saved['keys'])
        optimizer.load_state_dict(saved['optimizer'])
        rng.setstate(saved['rng'])
        start = saved['step']
    provenance = code_provenance()
    for step in range(start + 1, args.steps + 1):
        for row in rng.sample(rows, len(rows)):
            texts = candidate_lessons(row, rows, rng, args.candidates)
            if len(texts) >= 2:
                break
        else:
            raise ValueError('no target has two distinct, task/source-disjoint lesson candidates')
        sites._hydrate_episode_states(row)
        call = Call.from_row(engine, service, row)
        optimizer.zero_grad(set_to_none=True)
        metrics = lesson_step(engine, call, experience_query_text(row), texts, codec, keys,
                              threshold=args.threshold, min_lift=args.min_lift, selected=rng.randrange(len(texts)))
        torch.nn.utils.clip_grad_norm_([*codec.parameters(), *keys.parameters()], 1., error_if_nonfinite=True)
        optimizer.step()
        print(json.dumps({'step': step, 'row': row.get('key'), **metrics}), flush=True)
        if step == args.steps or step % args.save_every == 0:
            _atomic_save({'schema': SCHEMA, 'native_identity': engine.native_identity,
                          'compiler_sha': service.compiler_sha, 'recipe': recipe, 'code': provenance,
                          'slots': args.slots, 'threshold': args.threshold, 'step': step,
                          'codec': codec.state_dict(), 'keys': keys.state_dict(), 'optimizer': optimizer.state_dict(),
                          'rng': rng.getstate()}, artifact)
    if args.dev_calls and dev:
        report = evaluate_dev(engine, service, sites, dev, rows, codec.eval(), keys.eval(), args)
        _write_json(run / 'native-lesson-dev.json', {'step': max(start, args.steps), **report})
        print(json.dumps({k: v for k, v in report.items() if k != 'paired_results'}), flush=True)
    service.close()
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rows', required=True, help='verified T2 training JSONL or JSONL.ZST')
    parser.add_argument('--compiler-state', required=True, help='frozen T2 best-compiler-state.pt')
    parser.add_argument('--checkpoint', required=True, help='native policy checkpoint')
    parser.add_argument('--base', required=True)
    parser.add_argument('--out', required=True, help='run directory; resumes native-lesson.pt when present')
    parser.add_argument('--held-manifest')
    parser.add_argument('--device', default='cuda')
    parser.add_argument('--dtype', default='bfloat16', choices=('bfloat16', 'float32'))
    parser.add_argument('--steps', type=int, default=1000)
    parser.add_argument('--slots', type=int, default=8)
    parser.add_argument('--candidates', type=int, default=3)
    parser.add_argument('--threshold', type=float, default=0.2)
    parser.add_argument('--min-lift', type=float, default=0.01, help='minimum gain in nats per target token')
    parser.add_argument('--lr', type=float, default=2e-4)
    parser.add_argument('--seed', type=int, default=17)
    parser.add_argument('--dev-calls', type=int, default=8, help='paired dev calls evaluated after training (0 skips)')
    parser.add_argument('--save-every', type=int, default=25)
    return train(parser.parse_args(argv))


if __name__ == '__main__':
    raise SystemExit(main())
