"""Targeted CPU unit tests for:
  - Part 3: Header compression + operator replay imports on the same calls (`general_train_hook.py`, `operator_ablation.py`).
  - Part 4: Matched Failure->Repair Forking & 3-Way Routing Decision Head pipeline (`matched_repair_fork.py`).
"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch
from torch import nn

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
TESTS_NEURALESE_DIR = REPO / 'tests' / 'neuralese'
for _p in (str(SCRIPTS_DIR), str(TESTS_NEURALESE_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.compiler.general_train_hook import (  # noqa: E402
    GeneralCompilerHook,
    GeneralCompilerHookConfig,
    GeneralPromptBottleneck,
    detect_header_token_span,
    imports_disjoint_from_span,
    shift_chain_imports,
)
import ingest_tinker_trajectories as itt  # noqa: E402
import matched_repair_fork as mrf  # noqa: E402
import operator_ablation as opab  # noqa: E402
import train_decision_head as tdh  # noqa: E402
import train_inkling_kb_encoder as tikb  # noqa: E402


class _WordTokenizer:
    def __init__(self, words: list[str]):
        self.vocab = list(dict.fromkeys(words))
        self._id = {w: i for i, w in enumerate(self.vocab)}

    def encode(self, text: str, add_special_tokens: bool = False) -> list[int]:
        return [self._id[w] for w in text.split(' ') if w in self._id]

    def decode(self, ids) -> str:
        return ' '.join(self.vocab[int(i)] for i in ids)


class _TinyCausalLM(nn.Module):
    def __init__(self, vocab_size: int, hidden_dim: int):
        super().__init__()
        self.embed = nn.Embedding(vocab_size, hidden_dim)
        self.proj = nn.Linear(hidden_dim, hidden_dim)
        self.lm_head = nn.Linear(hidden_dim, vocab_size, bias=False)
        self.config = SimpleNamespace(hidden_size=hidden_dim)

    def get_input_embeddings(self):
        return self.embed

    def model(self, inputs_embeds: torch.Tensor, use_cache: bool = False):
        seq_len = inputs_embeds.shape[1]
        w = torch.tril(torch.ones((seq_len, seq_len), device=inputs_embeds.device, dtype=inputs_embeds.dtype))
        w = w / w.sum(dim=-1, keepdim=True)
        h = torch.tanh(self.proj(torch.matmul(w, inputs_embeds)))
        return SimpleNamespace(last_hidden_state=h)


# --------------------------------------------------------------------------- Part 3: Header Compression + Operator Replay


def test_shift_chain_imports_and_disjoint_import_header_compression():
    # Header span is [10, 50) (length 40), compressed to k_eff=16 -> delta = -24
    span = (10, 50)
    k_eff = 16
    sources = {
        'pre_doc': {'ids': np.arange(10, dtype=np.int32), 'start': 1, 'stop': 5},    # len 4
        'post_doc': {'ids': np.arange(12, dtype=np.int32), 'start': 2, 'stop': 8},   # len 6
        'touch_doc': {'ids': np.arange(8, dtype=np.int32), 'start': 1, 'stop': 4},   # len 3
        'ov_doc': {'ids': np.arange(12, dtype=np.int32), 'start': 1, 'stop': 9},     # len 8
    }

    # Tuple format: pre-header [2, 6) stays at 2; post-header [50, 53) -> 26; [60, 66) -> 36
    disjoint_tuples = [(2, 'pre_doc'), (50, 'touch_doc'), (60, 'post_doc')]
    assert imports_disjoint_from_span(disjoint_tuples, span, sources=sources) is True
    shifted = shift_chain_imports(disjoint_tuples, span, k_eff, sources=sources)
    assert shifted == [(2, 'pre_doc'), (26, 'touch_doc'), (36, 'post_doc')]

    # Dict format with explicit pos + len
    disjoint_dicts = [{'pos': 2, 'len': 4, 'key': 'pre'}, {'pos': 60, 'len': 6, 'key': 'post'}]
    assert imports_disjoint_from_span(disjoint_dicts, span) is True
    shifted_d = shift_chain_imports(disjoint_dicts, span, k_eff)
    assert shifted_d[0]['pos'] == 2 and shifted_d[1]['pos'] == 36

    # Overlapping imports MUST be rejected!
    for bad in (
        [(8, 'ov_doc')],    # [8, 16) crosses span_start=10
        [(45, 'post_doc')], # [45, 51) crosses span_end=50
        [(20, 'touch_doc')],# strictly inside [10, 50)
    ):
        assert imports_disjoint_from_span(bad, span, sources=sources) is False
        with pytest.raises(ValueError, match='overlaps compressed header span'):
            shift_chain_imports(bad, span, k_eff, sources=sources)


def test_general_compiler_hook_combines_header_compression_with_post_header_imports():
    prompt_text = (
        'sys0 sys1 '
        'You are inside this call: f(x): string Instructions: r1 r2 r3 r4 r5 r6 r7 r8 '
        '\n\nIn eval you can use imp0 imp1 imp2 tail0'
    )
    tok = _WordTokenizer(prompt_text.split(' ') + ['ans0', 'ans1'])
    prompt_ids = tok.encode(prompt_text)
    target_ids = tok.encode('ans0 ans1')
    full_ids = np.asarray(prompt_ids + target_ids, dtype=np.int32)

    span = detect_header_token_span(full_ids, tok, min_header_tokens=4)
    assert span is not None
    start, end = span
    imp_pos = prompt_ids.index(tok._id['imp0'])
    assert imp_pos >= end

    sources = {'ev1': {'ids': np.asarray([0, tok._id['imp0'], tok._id['imp1'], tok._id['imp2']], dtype=np.int32), 'start': 1, 'stop': 4}}
    chain_ok = {
        'ids': full_ids,
        'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
        'imports': [(imp_pos, 'ev1')],
        'sources': sources,
        'task': 't_imp_ok',
    }
    chain_overlap = {
        'ids': full_ids,
        'segs': [(len(prompt_ids), len(target_ids), {'sample': np.asarray(target_ids, dtype=np.int32)})],
        'imports': [(start + 1, 'ev1')],  # overlaps header!
        'sources': sources,
        'task': 't_imp_ov',
    }

    hook = GeneralCompilerHook(
        GeneralCompilerHookConfig(
            hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
            subspace_components=4, site_drop_prob=0.0, min_header_tokens=4, lr=1e-2, allow_imports=True,
        ),
        tok, device='cpu', seed=0,
    )
    # Non-overlapping import chain IS accepted; overlapping import chain IS rejected!
    assert hook.header_span_of(chain_ok) == span
    assert hook.header_span_of(chain_overlap) is None

    chain_fixed = {**chain_ok, 'task': 't_fixed', 'sources': {}}
    uncomp, comp, counts = hook.partition_step_chains([chain_ok, chain_overlap, chain_fixed], supports_imports=True)
    assert len(comp) == 1 and comp[0][0]['task'] == 't_imp_ok'
    assert [c['task'] for c in uncomp] == ['t_imp_ov', 't_fixed']
    assert counts['compiled_with_imports'] == 1
    assert counts['imports_unsupported'] == 1

    # Opt-out allow_imports=False skips importing chains cleanly
    hook_no_imp = GeneralCompilerHook(
        GeneralCompilerHookConfig(
            hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2,
            site_drop_prob=0.0, min_header_tokens=4, allow_imports=False,
        ),
        tok, device='cpu', seed=0,
    )
    assert hook_no_imp.header_span_of(chain_ok) is None

    # backward_compiled_items passes exact shifted imports to forward_with_imports & propagates gradients!
    model = _TinyCausalLM(len(tok.vocab), hidden_dim=16)
    seen_shifted: list[list] = []

    def _fake_forward_with_imports(mdl, new_embeds, shifted_imports, srcs, passthrough=True):
        seen_shifted.append(list(shifted_imports))
        # Verify shifted import position lands exactly at imp_pos - (end - start - 3)
        expected_pos = imp_pos + (3 - (end - start))
        assert shifted_imports == [(expected_pos, 'ev1')]
        return mdl.model(inputs_embeds=new_embeds.unsqueeze(0), use_cache=False).last_hidden_state[0]

    nll, tok_count, summary = hook.backward_compiled_items(
        model, comp, denominator=float(len(target_ids)), forward_with_imports=_fake_forward_with_imports,
    )
    assert len(seen_shifted) == 1
    assert nll > 0.0 and tok_count < len(full_ids)
    assert summary['compiled_with_imports'] == 1.0
    assert summary['skipped_unsupported_imports'] == 0.0
    assert float(hook.module.out_proj.weight.grad.abs().sum()) > 0.0
    assert float(model.proj.weight.grad.abs().sum()) > 0.0

    # Without forward_with_imports on a stub model that cannot handle imports, skips cleanly without crashing
    nll_skip, tok_skip, sum_skip = hook.backward_compiled_items(model, comp, denominator=float(len(target_ids)))
    assert nll_skip == 0.0 and tok_skip == 0 and sum_skip['skipped_unsupported_imports'] == 1.0


def test_operator_ablation_2x2_compression_summary_and_measure_helper():
    # Pure testable summarize_2x2_compression_arms
    cases = [
        {
            'task': 'c1',
            'raw': {'nll': 2.00, 'tokens': 500},
            'header_only': {'nll': 1.95, 'tokens': 380},
            'evidence_only': {'nll': 1.70, 'tokens': 320},
            'both': {'nll': 1.64, 'tokens': 200},
        },
        {
            'task': 'c2',
            'raw': {'nll': 2.20, 'tokens': 600},
            'header_only': {'nll': 2.16, 'tokens': 460},
            'evidence_only': {'nll': 1.85, 'tokens': 390},
            'both': {'nll': 1.80, 'tokens': 250},
        },
        {
            'task': 'c3',
            'raw': {'nll': 1.80, 'tokens': 450},
            'header_only': {'nll': 1.78, 'tokens': 350},
            'evidence_only': {'nll': 1.55, 'tokens': 300},
            'both': {'nll': 1.52, 'tokens': 200},
        },
    ]
    rep = opab.summarize_2x2_compression_arms(cases, rounds=500, seed=7)
    assert rep['cases'] == 3 and rep['paired_cases'] == 3
    assert rep['mean_nll']['raw'] == pytest.approx(2.0)
    assert rep['mean_nll']['both'] == pytest.approx((1.64 + 1.80 + 1.52) / 3.0)
    assert rep['mean_tokens_saved_vs_raw']['header_only'] == pytest.approx((120 + 140 + 100) / 3.0)
    assert rep['mean_tokens_saved_vs_raw']['evidence_only'] == pytest.approx((180 + 210 + 150) / 3.0)
    assert rep['mean_tokens_saved_vs_raw']['both'] == pytest.approx((300 + 350 + 250) / 3.0)
    # Exact stacking deltas
    assert rep['both_minus_evidence_only']['mean'] == pytest.approx((-0.06 - 0.05 - 0.03) / 3.0)
    assert rep['both_minus_header_only']['mean'] == pytest.approx((-0.31 - 0.36 - 0.26) / 3.0)
    assert rep['stacking_interaction'] is not None
    assert abs(rep['stacking_interaction']['mean']) < 0.02

    # End-to-end measure_header_compression_2x2 on CPU with stub model + GeneralPromptBottleneck
    prompt_text = (
        'sys0 sys1 '
        'You are inside this call: g(x): string Instructions: a1 a2 a3 a4 a5 a6 a7 a8 '
        '\n\nIn eval you can use ev0 ev1'
    )
    tok = _WordTokenizer(prompt_text.split(' ') + ['out0', 'out1'])
    p_ids = tok.encode(prompt_text)
    t_ids = tok.encode('out0 out1')
    full_ids = np.asarray(p_ids + t_ids, dtype=np.int32)
    imp_pos = p_ids.index(tok._id['ev0'])
    sources = {'s1': {'ids': np.asarray([0, tok._id['ev0'], tok._id['ev1']], dtype=np.int32), 'start': 1, 'stop': 3}}

    cons_chain = {
        'task': 't_2x2',
        'ids': full_ids,
        'segs': [(len(p_ids), len(t_ids), {'sample': np.asarray(t_ids, dtype=np.int32), 'kind': 'consumer'})],
        'imports': [(imp_pos, 's1')],
        'sources': sources,
    }
    raw_chain = {
        'task': 't_2x2',
        'ids': np.asarray(p_ids + [tok._id['ev0'], tok._id['ev1']] + t_ids, dtype=np.int32),
        'segs': [(len(p_ids) + 2, len(t_ids), {'sample': np.asarray(t_ids, dtype=np.int32), 'kind': 'consumer'})],
        'imports': [],
        'sources': {},
    }
    model = _TinyCausalLM(len(tok.vocab), hidden_dim=16)
    bottleneck = GeneralPromptBottleneck(
        GeneralCompilerHookConfig(hidden_dim=16, compressed_tokens=3, num_slots=4, value_dim=16, num_heads=2, min_header_tokens=4)
    ).eval()

    orig_chain_nll = opab.chain_nll

    def _cpu_chain_nll(mdl, chain, **_kw):
        ids_t = torch.from_numpy(np.asarray(chain['ids'], dtype=np.int64))
        s, l, seg = chain['segs'][0]
        pos = torch.arange(s - 1, s + l - 1, dtype=torch.long)
        tgt = torch.from_numpy(np.asarray(seg['sample'], dtype=np.int64))
        h = mdl.model(inputs_embeds=mdl.get_input_embeddings()(ids_t).unsqueeze(0)).last_hidden_state[0]
        return float(torch.nn.functional.cross_entropy(mdl.lm_head(h[pos]).float(), tgt).item())

    opab.chain_nll = _cpu_chain_nll
    try:
        rep_live = opab.measure_header_compression_2x2(
            model,
            [cons_chain],
            [raw_chain],
            bottleneck,
            tok,
            min_header_tokens=4,
            forward_with_imports=lambda mdl, emb, _imp, _src, passthrough=True: mdl.model(
                inputs_embeds=emb.unsqueeze(0), use_cache=False,
            ).last_hidden_state[0],
        )
    finally:
        opab.chain_nll = orig_chain_nll

    assert rep_live['paired_cases'] == 1
    assert rep_live['mean_tokens']['both'] < rep_live['mean_tokens']['evidence_only']
    assert rep_live['mean_tokens']['header_only'] < rep_live['mean_tokens']['raw']
    assert rep_live['mean_tokens_saved_vs_raw']['both'] > rep_live['mean_tokens_saved_vs_raw']['header_only']


# --------------------------------------------------------------------------- Part 4: Matched Failure->Repair Forking


def _make_failed_rollout(task_id: str, family: str, source_groups: list[str], *, curriculum: dict | None = None, source_ids: list[str] | None = None) -> dict:
    hdr = f'You are inside this call: fix_{family}(path: string): boolean\nInstructions:\nFix failing assertion in {task_id}.\n\nIn eval you can use read_file, write_file.'
    row = {
        'task_id': task_id,
        'family': family,
        'source_groups': source_groups,
        'outcome': 'test_failure',
        'passed': False,
        'reward': {'quality': 0.0, 'graded': 0.0},
        'turns': [
            {
                'messages': [
                    {'role': 'system', 'content': 'You are executing a Natlang function call.'},
                    {'role': 'user', 'content': hdr},
                ],
                'tools': [{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
                'target': {
                    'role': 'assistant',
                    'content': '',
                    'tool_calls': [{'id': 'call_0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"inspect()"}'}}],
                },
            },
            {
                'messages': [
                    {'role': 'system', 'content': 'You are executing a Natlang function call.'},
                    {'role': 'user', 'content': hdr},
                    {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'call_0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"inspect()"}'}}]},
                    {'role': 'tool', 'tool_call_id': 'call_0', 'content': 'File loaded: schema.py'},
                ],
                'tools': [{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
                'target': {
                    'role': 'assistant',
                    'content': '',
                    'tool_calls': [{'id': 'call_1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"bad_patch()"}'}}],
                },
            },
            {
                'messages': [
                    {'role': 'system', 'content': 'You are executing a Natlang function call.'},
                    {'role': 'user', 'content': hdr},
                    {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'call_1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"bad_patch()"}'}}]},
                    {'role': 'tool', 'tool_call_id': 'call_1', 'content': 'AssertionError: retry_backoff_ms must be >= 50'},
                ],
                'tools': [{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
                'target': {'role': 'assistant', 'content': 'giving up'},
            },
        ],
    }
    if curriculum is not None:
        row['curriculum'] = curriculum
    if source_ids is not None:
        row['source_ids'] = source_ids
    return row


def test_matched_repair_fork_select_fork_point_and_held_exclusion_with_metadata(tmp_path: Path):
    rollout = _make_failed_rollout('task_err_1', 'config', ['grp_ok'])
    fp = mrf.select_fork_point(rollout, base_seed=77)
    assert fp is not None
    # Turn 1 emitted call_1 which caused AssertionError in Turn 2 -> fork at turn 1!
    assert fp.fork_turn_index == 1
    assert fp.fork_reason == 'error_tool_result'
    assert 'AssertionError' in fp.failed_error
    assert len(fp.prefix_turns) == 1
    assert fp.header.startswith('You are inside this call: fix_config')
    # Deterministic seed from (base_seed, task_id, episode_key, fork_turn_index)
    assert fp.seed == mrf.select_fork_point(rollout, base_seed=77).seed

    # Passing rollouts are skipped
    passing = {**rollout, 'passed': True, 'outcome': 'task_success', 'reward': {'quality': 1.0}}
    assert mrf.select_fork_point(passing) is None

    # Held exclusion blocks direct held IDs, curriculum.split_group siblings, AND extra_cases-enriched siblings
    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({
        'tasks': [{'id': 'held_direct'}],
        'excluded_split_groups': ['held_sg_99'],
    }), encoding='utf-8')

    r_clean = _make_failed_rollout('clean_t', 'config', ['grp_c'], curriculum={'split_group': 'clean_sg'})
    r_held_direct = _make_failed_rollout('held_direct', 'config', ['grp_h'])
    r_held_sg = _make_failed_rollout('sib_sg', 'config', ['grp_u1'], curriculum={'split_group': 'held_sg_99'})
    r_held_extra = _make_failed_rollout('sib_extra', 'config', ['grp_u2'])
    extra_cases = [{'id': 'sib_extra', 'curriculum': {'split_group': 'held_sg_99'}}]

    def _stub_local(fork, *, seed, kb_lesson=None, injected_repair_turn=None):
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=50, latency_ms=100.0)

    def _stub_inkling(fork, *, seed):
        return {'target': {'role': 'assistant', 'content': 'repair'}, 'completion_tokens': 30, 'latency_ms': 200.0}

    summary = mrf.run_matched_repair_pipeline(
        [r_clean, r_held_direct, r_held_sg, r_held_extra],
        tmp_path / 'held-out',
        local_runner=_stub_local,
        inkling_repair_runner=_stub_inkling,
        held_manifest=manifest,
        extra_cases=extra_cases,
        enrich_from_default_pools=False,
    )
    assert summary['admitted_rollouts'] == 1
    assert summary['forks_evaluated'] == 1
    routing = [json.loads(ln) for ln in (tmp_path / 'held-out' / 'routing-decision-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert [r['task_id'] for r in routing] == ['clean_t']


def test_unmatched_arm_cannot_label_a_repair_and_retrieval_excludes_donors(tmp_path: Path):
    rollout = _make_failed_rollout('target', 'config', ['target-group'])
    fork = mrf.select_fork_point(rollout, base_seed=42)
    assert fork is not None
    lessons = tmp_path / 'lessons.jsonl'
    lessons.write_text(''.join(json.dumps(row) + '\n' for row in [
        {'task_id': 'other', 'family': 'config', 'lesson_source_task_id': 'target', 'text': 'same task'},
        {'task_id': 'other', 'family': 'config', 'lesson_source_groups': ['target-group'], 'text': 'same group'},
        {'task_id': 'other', 'family': 'config', 'lesson_source_ids': ['target'], 'text': 'fallback donor'},
        {'task_id': 'independent', 'family': 'config', 'text': 'disjoint'},
    ]), encoding='utf-8')
    assert mrf.make_jsonl_kb_retriever([lessons])(fork) == 'disjoint'

    def local(*_args, **_kwargs):
        return mrf.ArmOutcome('continue_local', 0.0, False)

    def drifted(*_args, **_kwargs):
        return mrf.ArmOutcome(
            'escalate_inkling', 1.0, True,
            turns=[{'actor_role': 'student', 'target': {'role': 'assistant', 'content': 'solved locally'}}],
            metadata={'prefix_replay_mismatch': True},
        )

    summary = mrf.run_matched_repair_pipeline(
        [rollout], tmp_path / 'out', local_runner=local, escalate_arm_runner=drifted,
        unsafe_skip_held_check=True, enrich_from_default_pools=False,
    )
    assert summary['skipped_unmatched'] == 1
    assert summary['verified_repairs'] == summary['routing_decision_rows'] == 0


def test_matched_repair_fork_3way_counterfactual_writes_all_4_compatible_artifacts(tmp_path: Path):
    """Verify exact prefix+seed matching across all 3 arms, counterfactual filtering, and all 4 artifact schemas."""
    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({'tasks': [{'id': 'held_x'}], 'excluded_split_groups': []}), encoding='utf-8')

    # Three admitted failures spanning all 3 winning routing classes:
    #   - t_local_wins: Arm 0 passes (1.0) -> NOT a verified repair, label=0 (continue_local)
    #   - t_kb_wins: Arm 0 fails (0.0), Arm 1 KB passes cheaply (1.0), Arm 2 passes expensively (1.0) -> verified repair (r2>r0), label=1 (retrieve_kb)
    #   - t_inkling_wins: Arm 0 fails (0.0), Arm 1 KB fails (0.0), Arm 2 Inkling repair -> LFM3 passes (1.0) -> verified repair, label=2 (escalate_inkling)
    r_local = _make_failed_rollout('t_local_wins', 'config', ['grp_1'])
    r_kb = _make_failed_rollout('t_kb_wins', 'config', ['grp_2'])
    r_ink = _make_failed_rollout('t_inkling_wins', 'parser', ['grp_3'])
    r_held = _make_failed_rollout('held_x', 'parser', ['grp_h'])

    recorded_seeds: dict[str, list[tuple[str, int, int]]] = {}

    def _kb_retriever(fork: mrf.ForkPoint) -> str | None:
        return f'Always validate retry_backoff_ms >= 50 for {fork.family}.'

    def _local_runner(fork: mrf.ForkPoint, *, seed: int, kb_lesson: str | None = None, injected_repair_turn=None) -> mrf.ArmOutcome:
        mode = 'arm2_tail' if injected_repair_turn is not None else ('arm1_kb' if kb_lesson else 'arm0_local')
        recorded_seeds.setdefault(fork.task_id, []).append((mode, int(seed), len(fork.fork_messages)))

        if fork.task_id == 't_local_wins':
            return mrf.ArmOutcome(
                arm='continue_local', oracle_reward=1.0, passed=True, tokens=100, latency_ms=200.0,
                turns=[{'messages': fork.fork_messages, 'target': {'role': 'assistant', 'content': 'fixed locally'}}],
                outcome='task_success',
            )
        if fork.task_id == 't_kb_wins':
            if mode == 'arm0_local':
                return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=120, latency_ms=250.0, outcome='test_failure')
            if mode == 'arm1_kb':
                return mrf.ArmOutcome(
                    arm='retrieve_kb', oracle_reward=1.0, passed=True, tokens=130, latency_ms=300.0,
                    turns=[{'messages': fork.fork_messages, 'target': {'role': 'assistant', 'content': 'fixed with kb'}}],
                    outcome='task_success',
                )
            # Arm 2 tail also passes, but total Arm 2 cost (inkling + tail) is much higher than Arm 1 KB!
            return mrf.ArmOutcome(
                arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=200, latency_ms=400.0,
                turns=[{'messages': fork.fork_messages, 'target': {'role': 'assistant', 'content': 'lfm3 finished after repair'}}],
                outcome='task_success',
            )
        # t_inkling_wins: only Arm 2 succeeds!
        if mode == 'arm2_tail':
            assert injected_repair_turn is not None
            return mrf.ArmOutcome(
                arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=90, latency_ms=180.0,
                turns=[{'messages': fork.fork_messages, 'target': {'role': 'assistant', 'content': 'lfm3 finalized repair'}}],
                outcome='task_success',
            )
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=110, latency_ms=220.0, outcome='test_failure')

    def _inkling_repair(fork: mrf.ForkPoint, *, seed: int) -> dict:
        recorded_seeds.setdefault(fork.task_id, []).append(('arm2_inkling', int(seed), len(fork.fork_messages)))
        return {
            'target': {
                'role': 'assistant',
                'content': '<think>Check schema constraint retry_backoff_ms >= 50 before writing patch.</think>Apply guarded patch.',
                'tool_calls': [{'id': 'rep_1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"good_patch(50)"}'}}],
            },
            'prompt_tokens': 250,
            'completion_tokens': 400,
            'latency_ms': 1200.0,
        }

    out_dir = tmp_path / 'matched-out'
    summary = mrf.run_matched_repair_pipeline(
        [r_local, r_kb, r_ink, r_held],
        out_dir,
        local_runner=_local_runner,
        inkling_repair_runner=_inkling_repair,
        kb_retriever=_kb_retriever,
        held_manifest=manifest,
        enrich_from_default_pools=False,
        lambda_tok=1e-4,
        lambda_lat=1e-5,
    )

    # 1. Verify exact same seed & prefix length across ALL arms for every fork!
    assert set(recorded_seeds.keys()) == {'t_local_wins', 't_kb_wins', 't_inkling_wins'}
    for tid, calls in recorded_seeds.items():
        seeds_used = {s for _m, s, _n in calls}
        prefix_lens = {n for _m, _s, n in calls}
        assert len(seeds_used) == 1, f'{tid}: arms must share exact same seed, got {calls}'
        assert len(prefix_lens) == 1, f'{tid}: arms must share exact same prefix, got {calls}'

    # 2. Summary counts & routing label distribution
    assert summary['admitted_rollouts'] == 3
    assert summary['forks_evaluated'] == 3
    assert summary['verified_repairs'] == 2  # t_kb_wins and t_inkling_wins ONLY (t_local_wins had r2 == r0 == 1.0!)
    assert summary['routing_label_counts'] == {'continue_local': 1, 'retrieve_kb': 1, 'escalate_inkling': 1}

    # 3. Artifact 1: repair-episodes.jsonl compatible with ingest_tinker_trajectories.py, teacher <think> masked as context!
    repair_path = out_dir / 'repair-episodes.jsonl'
    parsed_eps = list(itt.iter_recorded_episodes([repair_path]))
    assert [ep['task_id'] for ep in parsed_eps] == ['t_kb_wins', 't_inkling_wins']
    for ep in parsed_eps:
        assert ep['passed'] is True and ep['reward'] == 1.0
        teacher_turns = [t for t in ep['turns'] if t.get('actor_role') == 'teacher']
        assert len(teacher_turns) == 1
        tt = teacher_turns[0]
        assert tt['teacher_reasoning_weight'] == 0.0
        assert tt['reasoning_as_context'] is True
        assert 'retry_backoff_ms >= 50' in tt['teacher_reasoning']
        # <think> tag is stripped out of target['content'] (never trained as target!)
        assert '<think>' not in str(tt['target'].get('content') or '')

    # 4. Artifact 2: privileged-kb-rows.jsonl compatible with train_inkling_kb_encoder.py (require_privileged=True)!
    priv_rows = [json.loads(ln) for ln in (out_dir / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(priv_rows) == 2
    for row in priv_rows:
        msgs = tikb.format_kb_encoding_messages(row, require_privileged=True)
        assert 'Failed attempt pitfall:' in msgs[1]['content']
        assert 'Inkling repair rationale:' in msgs[1]['content']
        assert 'Check schema constraint retry_backoff_ms >= 50' in msgs[1]['content']
        assert row['split'] in ('train', 'dev-seen', 'dev-unseen')
        # Zero leak of Inkling's repair rationale into consumer messages!
        assert all('Check schema constraint retry_backoff_ms >= 50' not in str(m.get('content') or '') for m in row['messages'])

    # 5. Artifact 3: kb-hard-negatives.jsonl triples for contrastive KB key training
    hn_rows = [json.loads(ln) for ln in (out_dir / 'kb-hard-negatives.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(hn_rows) == 2
    for hn in hn_rows:
        assert hn['schema'] == mrf.KB_HARD_NEGATIVE_SCHEMA
        assert hn['query_prefix'].strip()
        assert 'Inkling repair rationale:' in hn['positive_lesson']
        assert 'bad_patch()' in hn['hard_negative_failed_attempt']
        assert 'AssertionError' in hn['hard_negative_failed_attempt']
        assert hn['reward_gain'] > 0.0

    # 6. Artifact 4: routing-decision-rows.jsonl loads cleanly in train_decision_head.py!
    routing_path = out_dir / 'routing-decision-rows.jsonl'
    dec_rows = tdh._load_decision_rows(routing_path)
    assert len(dec_rows) == 3
    by_tid = {r['task_id']: r for r in dec_rows}
    assert by_tid['t_local_wins']['label'] == 0 and by_tid['t_local_wins']['chosen_option'] == 'continue_local'
    assert by_tid['t_kb_wins']['label'] == 1 and by_tid['t_kb_wins']['chosen_option'] == 'retrieve_kb'
    assert by_tid['t_inkling_wins']['label'] == 2 and by_tid['t_inkling_wins']['chosen_option'] == 'escalate_inkling'
    for r in dec_rows:
        assert r['options'] == ['continue_local', 'retrieve_kb', 'escalate_inkling']
        for opt in r['options']:
            assert {'oracle_reward', 'tokens', 'latency_ms', 'extra_tokens', 'extra_latency_ms', 'utility'} <= set(r['provenance'][opt].keys())

    # Convert through train_decision_head._row_to_label_chain on CPU stub tokenizer!
    class _DecisionTok:
        unk_token_id = 0

        def encode(self, text: str, add_special_tokens: bool = False):
            if text in ('A', 'B', 'C', 'D'):
                return [ord(text)]
            return [10 + (ord(ch) % 20) for ch in text[:16]]

    dtok = _DecisionTok()
    alphabet = tdh.build_label_alphabet(dtok, max_options=4)
    chain = tdh._row_to_label_chain(by_tid['t_inkling_wins'], dtok, alphabet, permute=False)
    assert chain['decision']['label'] == 2
    assert len(chain['decision']['options']) == 3


def test_fork_replay_proxy_3arm_routing_accounting_and_divergence_guard():
    """Verify ForkReplayProxy 3-arm routing, verbatim prefix replay, token/latency accounting, and drift guard."""
    import copy
    import time as _time
    import urllib.request

    # Build a 2-prefix-turn ForkPoint (fork_call_idx == 2)
    m0 = [
        {'role': 'system', 'content': 'Base system prompt.'},
        {'role': 'user', 'content': 'Fix retry_backoff_ms bug in schema.py'},
    ]
    t0_target = {
        'role': 'assistant',
        'content': 'Inspecting schema.',
        'reasoning_content': 'Need to read schema.py first.',
        'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"read(0)"}'}}],
    }
    m1 = m0 + [
        {'role': 'assistant', 'content': 'Inspecting schema.', 'tool_calls': t0_target['tool_calls']},
        {'role': 'tool', 'tool_call_id': 'c0', 'content': 'schema.py loaded'},
    ]
    t1_target = {
        'role': 'assistant',
        'content': '',
        'tool_calls': [{'id': 'c1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"check(1)"}'}}],
    }
    m2_fork = m1 + [
        {'role': 'assistant', 'content': '', 'tool_calls': t1_target['tool_calls']},
        {'role': 'tool', 'tool_call_id': 'c1', 'content': 'check(1) -> ready to patch'},
    ]
    fork = mrf.ForkPoint(
        task_id='t_proxy',
        family='config',
        source_groups=('grp_p',),
        source_ids=('src_p',),
        episode_key='ep_p',
        fork_turn_index=2,
        fork_reason='error_tool_result',
        prefix_turns=[
            {'messages': copy.deepcopy(m0), 'tools': [], 'target': copy.deepcopy(t0_target)},
            {'messages': copy.deepcopy(m1), 'tools': [], 'target': copy.deepcopy(t1_target)},
        ],
        fork_messages=copy.deepcopy(m2_fork),
        fork_tools=[{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
        failed_turn={'messages': copy.deepcopy(m2_fork), 'target': {'role': 'assistant', 'content': 'bad'}},
        failed_tail_turns=[],
        failed_outcome='test_failure',
        failed_error='AssertionError',
        seed=1337,
        header='Fix retry_backoff_ms bug in schema.py',
        site='site_p',
        scope='group:config',
    )
    orig_fork_msgs = copy.deepcopy(fork.fork_messages)
    assert fork.fork_call_idx == 2

    def _post(url: str, body: dict) -> dict:
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode('utf-8'))

    def _get(url: str) -> dict:
        with urllib.request.urlopen(url, timeout=10) as resp:
            return json.loads(resp.read().decode('utf-8'))

    # --- Arm 0 (continue_local): calls 0..1 replayed verbatim, calls 2..3 forwarded to LFM3 ---
    lfm_seen_0: list[dict] = []

    def _lfm_fn_0(payload: dict) -> dict:
        _time.sleep(0.005)
        lfm_seen_0.append(copy.deepcopy(payload))
        idx = len(lfm_seen_0)
        return {
            'id': f'lfm-{idx}',
            'object': 'chat.completion',
            'model': payload.get('model', 'lfm3'),
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': f'lfm-turn-{idx}'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 100 + idx, 'completion_tokens': 20 * idx, 'total_tokens': 100 + 21 * idx},
        }

    with mrf.ForkReplayProxy(fork, arm='continue_local', lfm_chat_fn=_lfm_fn_0, lfm_model_id='lfm3-test') as proxy0:
        models_resp = _get(f'{proxy0.base_url}/v1/models')
        assert models_resp['data'][0]['id'] == 'lfm3-test'

        r0 = _post(proxy0.chat_completions_url, {'messages': m0, 'stream': True})
        r1 = _post(proxy0.chat_completions_url, {'messages': m1})
        assert len(lfm_seen_0) == 0  # Zero upstream calls during prefix replay!
        assert r0['choices'][0]['message']['tool_calls'] == t0_target['tool_calls']
        assert r0['choices'][0]['message']['reasoning_content'] == t0_target['reasoning_content']
        assert r0['choices'][0]['message']['content'] == t0_target['content']
        assert r1['choices'][0]['message']['tool_calls'] == t1_target['tool_calls']

        r2 = _post(proxy0.chat_completions_url, {'messages': m2_fork, 'stream': True})
        m3 = m2_fork + [r2['choices'][0]['message'], {'role': 'user', 'content': 'finish'}]
        r3 = _post(proxy0.chat_completions_url, {'messages': m3})
        assert r2['choices'][0]['message']['content'] == 'lfm-turn-1'
        assert r3['choices'][0]['message']['content'] == 'lfm-turn-2'
        assert len(lfm_seen_0) == 2
        assert lfm_seen_0[0]['seed'] == 1337 and lfm_seen_0[0]['stream'] is False
        assert len(proxy0.prefix_replayed) == 2
        assert proxy0.prefix_replay_mismatch is False
        assert [t['actor_role'] for t in proxy0.live_turns] == ['student', 'student']
        assert proxy0.total_completion_tokens == 20 + 40
        assert proxy0.total_prompt_tokens == 101 + 102
        assert proxy0.total_latency_ms > 0.0

    # --- Arm 1 (retrieve_kb): KB lesson injected persistently on EVERY turn call_idx >= fork_call_idx without mutating fork ---
    lfm_seen_1: list[dict] = []

    def _lfm_fn_1(payload: dict) -> dict:
        lfm_seen_1.append(copy.deepcopy(payload))
        return {
            'id': 'lfm-kb',
            'object': 'chat.completion',
            'model': 'lfm3-test',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'kb-assisted'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 140, 'completion_tokens': 35, 'total_tokens': 175},
        }

    lesson_txt = 'Validate retry_backoff_ms >= 50 before saving.'
    with mrf.ForkReplayProxy(fork, arm='retrieve_kb', kb_lesson=lesson_txt, lfm_chat_fn=_lfm_fn_1) as proxy1:
        _post(proxy1.chat_completions_url, {'messages': m0})
        _post(proxy1.chat_completions_url, {'messages': m1})
        assert len(lfm_seen_1) == 0
        _post(proxy1.chat_completions_url, {'messages': m2_fork})
        _post(proxy1.chat_completions_url, {'messages': m2_fork + [{'role': 'assistant', 'content': 'kb-assisted'}, {'role': 'user', 'content': 'next'}]})
        assert len(lfm_seen_1) == 2
        # Fork turn AND post-fork continuation turns have KB lesson cleanly merged into the system prompt; original fork untouched!
        assert lfm_seen_1[0]['messages'][0]['role'] == 'system'
        assert lesson_txt in lfm_seen_1[0]['messages'][0]['content']
        assert lfm_seen_1[0]['seed'] == 1337
        assert lesson_txt in lfm_seen_1[1]['messages'][0]['content']
        assert fork.fork_messages == orig_fork_msgs
        assert proxy1.live_turns[0].get('kb_lesson_injected') is True
        assert proxy1.live_turns[1].get('kb_lesson_injected') is True
        assert [t['actor_role'] for t in proxy1.live_turns] == ['student', 'student']

    # --- Arm 2 (escalate_inkling): ONLY call_idx == 2 goes to Inkling; call_idx 3, 4 handed back to LFM3! ---
    lfm_seen_2: list[dict] = []
    ink_seen_2: list[dict] = []

    def _lfm_fn_2(payload: dict) -> dict:
        _time.sleep(0.005)
        lfm_seen_2.append(copy.deepcopy(payload))
        n = len(lfm_seen_2)
        return {
            'id': f'lfm-tail-{n}',
            'object': 'chat.completion',
            'model': 'lfm3-test',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': f'lfm-finish-{n}'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 160 + n, 'completion_tokens': 25, 'total_tokens': 185 + n},
        }

    def _ink_fn_2(payload: dict) -> dict:
        _time.sleep(0.010)
        ink_seen_2.append(copy.deepcopy(payload))
        return {
            'id': 'ink-repair-1',
            'object': 'chat.completion',
            'model': 'inkling-200',
            'choices': [{
                'index': 0,
                'message': {
                    'role': 'assistant',
                    'content': '<think>Check backoff floor >= 50.</think>Patching safely.',
                    'tool_calls': [{'id': 'rep_c2', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"good_patch(50)"}'}}],
                },
                'finish_reason': 'tool_calls',
            }],
            'usage': {'prompt_tokens': 210, 'completion_tokens': 80, 'total_tokens': 290},
        }

    with mrf.ForkReplayProxy(
        fork,
        arm='escalate_inkling',
        lfm_chat_fn=_lfm_fn_2,
        inkling_chat_fn=_ink_fn_2,
        inkling_model_id='inkling-200',
    ) as proxy2:
        _post(proxy2.chat_completions_url, {'messages': m0})
        _post(proxy2.chat_completions_url, {'messages': m1})
        assert len(ink_seen_2) == 0 and len(lfm_seen_2) == 0

        rep_resp = _post(proxy2.chat_completions_url, {'messages': m2_fork})
        assert len(ink_seen_2) == 1 and len(lfm_seen_2) == 0
        assert ink_seen_2[0]['seed'] == 1337
        assert '<think>' not in str(rep_resp['choices'][0]['message'].get('content') or '')
        assert rep_resp['choices'][0]['message']['tool_calls'][0]['id'] == 'rep_c2'

        m3_after = m2_fork + [
            rep_resp['choices'][0]['message'],
            {'role': 'tool', 'tool_call_id': 'rep_c2', 'content': 'patched ok'},
        ]
        t3_resp = _post(proxy2.chat_completions_url, {'messages': m3_after})
        t4_resp = _post(proxy2.chat_completions_url, {'messages': m3_after + [t3_resp['choices'][0]['message'], {'role': 'user', 'content': 'verify'}]})
        assert len(ink_seen_2) == 1  # Inkling called ONLY ONCE!
        assert len(lfm_seen_2) == 2  # All remaining turns handed back to LFM3!
        assert t3_resp['choices'][0]['message']['content'] == 'lfm-finish-1'
        assert t4_resp['choices'][0]['message']['content'] == 'lfm-finish-2'

        assert [t['actor_role'] for t in proxy2.live_turns] == ['teacher_repair', 'student', 'student']
        assert proxy2.live_turns[0]['teacher_reasoning_weight'] == 0.0
        assert proxy2.live_turns[0]['reasoning_as_context'] is True
        assert 'backoff floor >= 50' in proxy2.repair_rationale
        assert proxy2.total_completion_tokens == 80 + 25 + 25
        assert proxy2.total_prompt_tokens == 210 + 161 + 162
        assert proxy2.total_latency_ms > 0.0

    # --- Prefix divergence guard: mismatched prefix falls back cleanly to LFM3 and records diagnostic ---
    lfm_fb: list[dict] = []
    ink_fb: list[dict] = []

    with mrf.ForkReplayProxy(
        fork,
        arm='escalate_inkling',
        lfm_chat_fn=lambda p: (lfm_fb.append(p) or {
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'fallback'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 50, 'completion_tokens': 10},
        }),
        inkling_chat_fn=lambda p: (ink_fb.append(p) or {
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'should-not-run'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 50, 'completion_tokens': 10},
        }),
    ) as proxy_div:
        _post(proxy_div.chat_completions_url, {'messages': m0})
        # Call 1 drifts in message count (missing tool response!) -> must trigger mismatch + fallback to LFM3
        _post(proxy_div.chat_completions_url, {'messages': m0})
        _post(proxy_div.chat_completions_url, {'messages': m2_fork})
        assert proxy_div.prefix_replay_mismatch is True
        assert len(proxy_div.prefix_replay_mismatches) == 1
        assert proxy_div.prefix_replay_mismatches[0]['reason'] == 'message_count_or_role_mismatch'
        assert len(ink_fb) == 0  # Never corrupt Arm 2 by calling Inkling after prefix divergence!
        assert len(lfm_fb) == 2
        assert all(t.get('prefix_replay_fallback') is True and t['actor_role'] == 'student' for t in proxy_div.live_turns)


def test_make_tinker_inkling_chat_fn_bridges_tinker_sampling_proxy(monkeypatch: pytest.MonkeyPatch):
    """Verify make_tinker_inkling_chat_fn reuses tinker_rl_loop.TinkerSamplingProxy cleanly on CPU."""
    import tinker_rl_loop as trl

    sample_calls: list[dict] = []

    class _FakeFuture:
        def __init__(self, val):
            self._val = val

        def result(self, timeout=None):
            return self._val

    class _FakeSamplingClient:
        def sample(self, mi, *, num_samples: int, sampling_params):
            sample_calls.append({'mi': mi, 'num_samples': num_samples, 'params': sampling_params})
            return _FakeFuture(SimpleNamespace(sequences=[SimpleNamespace(tokens=[11, 12, 13], logprobs=[-0.1, -0.2, -0.3])]))

    fake_tinker = SimpleNamespace(
        types=SimpleNamespace(SamplingParams=lambda **kw: SimpleNamespace(**kw)),
    )
    monkeypatch.setitem(sys.modules, 'tinker', fake_tinker)
    monkeypatch.setattr(
        trl,
        'render_oai_request_to_inkling',
        lambda msgs, tools, renderer: ('fake-mi', [1, 2, 3, 4], 'fake-parser'),
    )
    monkeypatch.setattr(
        trl,
        'parse_inkling_tokens_to_oai_message',
        lambda toks, parser, tok: {
            'role': 'assistant',
            'reasoning_content': 'Use guarded patch.',
            'content': 'Applying fix.',
            'tool_calls': [{'id': 'tk_1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"fix()"}'}}],
        },
    )

    chat_fn = mrf.make_tinker_inkling_chat_fn(
        'tinker://acct2/sampler_weights/rl-step-000200',
        sampling_client=_FakeSamplingClient(),
        renderer=SimpleNamespace(stop=lambda: [99]),
        tokenizer=SimpleNamespace(decode=lambda ids: ''),
    )
    resp = chat_fn({
        'messages': [{'role': 'user', 'content': 'Fix bug'}],
        'seed': 77,
        'temperature': 0.2,
        'max_tokens': 512,
    })
    assert len(sample_calls) == 1
    assert sample_calls[0]['params'].seed == 77
    assert resp['model'] == 'tinker://acct2/sampler_weights/rl-step-000200'
    assert resp['choices'][0]['message']['tool_calls'][0]['id'] == 'tk_1'
    assert resp['choices'][0]['message']['reasoning_content'] == 'Use guarded patch.'
    assert resp['usage'] == {'prompt_tokens': 4, 'completion_tokens': 3, 'total_tokens': 7}


def test_harness_arm_runner_end_to_end_with_stub_bonsai_and_all_4_artifacts(tmp_path: Path):
    """End-to-end CPU integration: ForkReplayProxy + stub run_bonsai_queue.py + real task_rollouts.score -> all 4 artifacts."""
    rollout = _make_failed_rollout('task_oracle_1', 'config', ['grp_oracle'], source_ids=['src_oracle_1'])
    task_row = {
        'id': 'task_oracle_1',
        'family': 'config',
        'split': 'train',
        'source_groups': ['grp_oracle'],
        'source_ids': ['src_oracle_1'],
        'source_revisions': ['rev_1'],
        'semantics': {'root': 'Fix failing assertion in task_oracle_1.'},
    }

    # Stub run_bonsai_queue.py subprocess that makes REAL HTTP requests to ForkReplayProxy and writes real collector results!
    stub_bonsai = tmp_path / 'stub_run_bonsai_queue.py'
    stub_bonsai.write_text(
        '''#!/usr/bin/env python3
import argparse, json, urllib.request
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument('queue')
ap.add_argument('journal')
ap.add_argument('--runtime', required=True)
ap.add_argument('--case-seconds', type=int, default=600)
ap.add_argument('--model-concurrency', type=int, default=1)
ap.add_argument('--server', required=True)
ap.add_argument('--chat-completions-url', required=True)
ap.add_argument('--model-id', required=True)
ap.add_argument('--chat-request-config', required=True)
args = ap.parse_args()

entry = json.loads(Path(args.queue).read_text(encoding='utf-8').splitlines()[0])

# Verify /v1/models is served cleanly
with urllib.request.urlopen(args.server.rstrip('/') + '/v1/models', timeout=10) as r:
    assert r.status == 200

def post(messages):
    req = urllib.request.Request(
        args.chat_completions_url,
        data=json.dumps({'model': args.model_id, 'messages': messages, 'seed': entry['seed'], 'stream': False}).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode('utf-8'))

hdr = 'You are inside this call: fix_config(path: string): boolean\\nInstructions:\\nFix failing assertion in task_oracle_1.\\n\\nIn eval you can use read_file, write_file.'
m0 = [
    {'role': 'system', 'content': 'You are executing a Natlang function call.'},
    {'role': 'user', 'content': hdr},
]
resp0 = post(m0)
msg0 = resp0['choices'][0]['message']
assert msg0['tool_calls'][0]['id'] == 'call_0'

m1 = m0 + [
    {'role': 'assistant', 'content': '', 'tool_calls': msg0['tool_calls']},
    {'role': 'tool', 'tool_call_id': 'call_0', 'content': 'File loaded: schema.py'},
]
resp1 = post(m1)
msg1 = resp1['choices'][0]['message']
tc1_args = (msg1.get('tool_calls') or [{}])[0].get('function', {}).get('arguments', '')

m2 = m1 + [
    {'role': 'assistant', 'content': msg1.get('content') or '', **({'tool_calls': msg1['tool_calls']} if msg1.get('tool_calls') else {})},
    {'role': 'tool', 'tool_call_id': (msg1.get('tool_calls') or [{'id': 'c_none'}])[0]['id'], 'content': 'tool_result:' + tc1_args},
]
resp2 = post(m2)
msg2 = resp2['choices'][0]['message']

accepted = 'good_patch(50)' in tc1_args and 'verified' in (msg2.get('content') or '')
out_path = Path(entry['output'])
out_path.parent.mkdir(parents=True, exist_ok=True)
result_row = {
    'task': {'id': entry['task_id'], 'program_ir': {'id': 'prog_1'}},
    'outcome': {
        'status': 'done',
        'accepted': accepted,
        'checks': {'answer': accepted, 'files': accepted},
        'execution_graph': [],
    },
    'trajectory': [],
}
out_path.write_text(json.dumps(result_row) + '\\n', encoding='utf-8')
Path(args.journal).write_text(
    json.dumps({'event': 'finish', 'key': entry['key'], 'status': 'complete'}) + '\\n',
    encoding='utf-8',
)
''',
        encoding='utf-8',
    )

    lfm_calls: list[dict] = []
    ink_calls: list[dict] = []

    def _lfm_chat(payload: dict) -> dict:
        lfm_calls.append(payload)
        msgs = payload.get('messages') or []
        last_tool = next((str(m.get('content') or '') for m in reversed(msgs) if m.get('role') == 'tool'), '')
        if 'good_patch(50)' in last_tool:
            return {
                'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'verified fix complete'}, 'finish_reason': 'stop'}],
                'usage': {'prompt_tokens': 180, 'completion_tokens': 24, 'total_tokens': 204},
            }
        # Local retry / KB retry without Inkling still emits bad_patch()
        return {
            'choices': [{
                'index': 0,
                'message': {
                    'role': 'assistant',
                    'content': '',
                    'tool_calls': [{'id': 'c_bad', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"bad_patch()"}'}}],
                },
                'finish_reason': 'tool_calls',
            }],
            'usage': {'prompt_tokens': 150, 'completion_tokens': 30, 'total_tokens': 180},
        }

    def _inkling_chat(payload: dict) -> dict:
        ink_calls.append(payload)
        return {
            'choices': [{
                'index': 0,
                'message': {
                    'role': 'assistant',
                    'content': '<think>Must clamp retry_backoff_ms >= 50 before writing.</think>Applying guarded patch.',
                    'tool_calls': [{'id': 'c_rep', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"good_patch(50)"}'}}],
                },
                'finish_reason': 'tool_calls',
            }],
            'usage': {'prompt_tokens': 200, 'completion_tokens': 65, 'total_tokens': 265},
        }

    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({'tasks': [{'id': 'held_other'}], 'excluded_split_groups': []}), encoding='utf-8')

    arm_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=_lfm_chat,
        lfm_model_id='lfm3-stub',
        inkling_chat_fn=_inkling_chat,
        inkling_model_id='tinker://acct2/rl-step-000200',
        extra_cases=[task_row],
        enrich_from_default_pools=False,
        case_seconds=60,
        max_model_requests=10,
        bonsai_script=stub_bonsai,
        runtime_dir=tmp_path,
    )

    # First verify single-arm direct outcomes & actor_role tagging
    fp = mrf.select_fork_point(rollout, base_seed=42)
    assert fp is not None
    arm0 = arm_runner(fp, seed=fp.seed, arm='continue_local')
    arm2 = arm_runner(fp, seed=fp.seed, arm='escalate_inkling')
    assert arm0.outcome == 'semantic_mismatch' and arm0.passed is False and arm0.oracle_reward == 0.0
    assert arm2.outcome == 'task_success' and arm2.passed is True and arm2.oracle_reward == 1.0
    assert [t['actor_role'] for t in arm2.turns] == ['teacher_repair', 'student']
    assert arm2.prompt_tokens == 200 + 180
    assert arm2.completion_tokens == 65 + 24
    assert arm2.tokens == 200 + 65 + 180 + 24
    assert arm2.latency_ms >= arm2.metadata['model_latency_ms']
    assert arm2.metadata['inkling_tokens'] == 65
    assert arm2.metadata['lfm_tail_tokens'] == 24
    assert arm2.metadata['prefix_replayed_calls'] == 1
    assert arm2.metadata['prefix_replay_mismatch'] is False

    # Now run the full 3-way pipeline with make_harness_arm_runner -> ALL 4 artifacts populated!
    out_dir = tmp_path / 'oracle-out'
    summary = mrf.run_matched_repair_pipeline(
        [rollout],
        out_dir,
        local_runner=arm_runner,
        escalate_arm_runner=lambda fork, *, seed: arm_runner(fork, seed=seed, arm='escalate_inkling'),
        kb_retriever=lambda _fork: 'Check retry_backoff_ms >= 50.',
        held_manifest=manifest,
        extra_cases=[task_row],
        enrich_from_default_pools=False,
    )
    assert summary['forks_evaluated'] == 1
    assert summary['verified_repairs'] == 1
    assert summary['privileged_kb_rows'] == 1
    assert summary['kb_hard_negatives'] == 1
    assert summary['routing_decision_rows'] == 1
    assert summary['routing_label_counts'] == {'continue_local': 0, 'retrieve_kb': 0, 'escalate_inkling': 1}

    # Verify all 4 artifacts parse cleanly in downstream loaders
    eps = list(itt.iter_recorded_episodes([out_dir / 'repair-episodes.jsonl']))
    assert len(eps) == 1 and eps[0]['passed'] is True and eps[0]['reward'] == 1.0
    assert [t['actor_role'] for t in eps[0]['turns']] == ['student', 'teacher', 'student']
    assert '<think>' not in str(eps[0]['turns'][1]['target'].get('content') or '')
    assert 'retry_backoff_ms >= 50' in eps[0]['turns'][1]['teacher_reasoning']

    priv = [json.loads(ln) for ln in (out_dir / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(priv) == 1
    msgs = tikb.format_kb_encoding_messages(priv[0], require_privileged=True)
    assert 'Must clamp retry_backoff_ms >= 50' in msgs[1]['content']

    hns = [json.loads(ln) for ln in (out_dir / 'kb-hard-negatives.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(hns) == 1 and hns[0]['reward_gain'] == 1.0 and 'bad_patch()' in hns[0]['hard_negative_failed_attempt']

    dec = tdh._load_decision_rows(out_dir / 'routing-decision-rows.jsonl')
    assert len(dec) == 1 and dec[0]['label'] == 2 and dec[0]['chosen_option'] == 'escalate_inkling'
    assert dec[0]['utilities']['escalate_inkling'] == pytest.approx(dec[0]['provenance']['escalate_inkling']['utility'])
    assert dec[0]['provenance']['escalate_inkling']['oracle_reward'] == 1.0
    assert dec[0]['provenance']['continue_local']['oracle_reward'] == 0.0


def test_backward_checkpoint_curriculum_stepping_context_only_held_exclusion_and_divergence(tmp_path: Path):
    """Verify backward-checkpoint mode: N-1->pass->N-2 stepping, N-1 fail halts advancing, prefix context_only
    marking + ingest_tinker_trajectories skipping, held-set exclusion, and prefix-divergence rejection."""
    from test_ingest_tinker_trajectories import _StubRenderer

    def _make_3turn_rollout(task_id: str, *, passed: bool = True, source_groups: list[str] | None = None, curriculum: dict | None = None) -> dict:
        hdr = f'You are inside this call: solve_{task_id}(path: string): boolean\nInstructions:\nSolve {task_id}.'
        m0 = [
            {'role': 'system', 'content': 'You are executing a Natlang function call.'},
            {'role': 'user', 'content': hdr},
        ]
        tc0 = [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"inspect()"}'}}]
        m1 = m0 + [
            {'role': 'assistant', 'content': '', 'tool_calls': tc0},
            {'role': 'tool', 'tool_call_id': 'c0', 'content': 'inspected state'},
        ]
        tc1 = [{'id': 'c1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"gather()"}'}}]
        m2 = m1 + [
            {'role': 'assistant', 'content': '', 'tool_calls': tc1},
            {'role': 'tool', 'tool_call_id': 'c1', 'content': 'evidence gathered'},
        ]
        row = {
            'schema': 'natlang.rollout/1',
            'task_id': task_id,
            'family': 'config',
            'split': 'train',
            'source_groups': source_groups or [f'grp_{task_id}'],
            'source_ids': [f'src_{task_id}'],
            'outcome': 'task_success' if passed else 'semantic_mismatch',
            'passed': passed,
            'reward': 1.0 if passed else 0.5,
            'turns': [
                {'messages': m0, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc0}, 'actor_role': 'teacher'},
                {'messages': m1, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc1}, 'actor_role': 'teacher'},
                {'messages': m2, 'tools': [], 'target': {'role': 'assistant', 'content': 'final answer' if passed else 'wrong answer'}, 'actor_role': 'teacher'},
            ],
        }
        if curriculum is not None:
            row['curriculum'] = curriculum
        return row

    # 1. Backward stepping on a passing 3-turn trajectory: passes at k=1 (idx=2) -> steps back to k=2 (idx=1) -> fails at k=3 (idx=0)
    r_step = _make_3turn_rollout('task_step', passed=True)
    # 2. Near-miss student failure: fails at k=1 (idx=2) -> stops advancing (never tries k=2 or k=3!)
    r_stop = _make_3turn_rollout('task_stop', passed=False)
    # 3. Prefix-diverged rollout: reports passed=True but first live turn's messages drifted -> MUST be rejected!
    r_div = _make_3turn_rollout('task_div', passed=True)
    # 4. Held task + held split_group sibling -> MUST be excluded fail-closed!
    r_held = _make_3turn_rollout('held_direct', passed=True, source_groups=['grp_h'])
    r_held_sib = _make_3turn_rollout('held_sib', passed=True, source_groups=['grp_sib'], curriculum={'split_group': 'sg_held_99'})

    attempted: dict[str, list[int]] = {}

    def _runner(fork: mrf.ForkPoint, *, seed: int, kb_lesson=None, injected_repair_turn=None) -> mrf.ArmOutcome:
        attempted.setdefault(fork.task_id, []).append(fork.fork_call_idx)
        if fork.task_id == 'task_step':
            # Pass at fork_call_idx 2 (k=1) and 1 (k=2), fail at 0 (k=3)
            if fork.fork_call_idx in (2, 1):
                return mrf.ArmOutcome(
                    arm='continue_local',
                    oracle_reward=1.0,
                    passed=True,
                    tokens=40,
                    latency_ms=80.0,
                    turns=[{
                        'messages': copy.deepcopy(fork.fork_messages),
                        'tools': [],
                        'target': {'role': 'assistant', 'content': f'student_live_from_{fork.fork_call_idx}'},
                    }],
                    outcome='task_success',
                )
            return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=40, latency_ms=80.0, outcome='semantic_mismatch')
        if fork.task_id == 'task_stop':
            return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=35, latency_ms=70.0, outcome='semantic_mismatch')
        # task_div: returns drifted messages at fork_call_idx -> caught by _check_prefix_alignment!
        return mrf.ArmOutcome(
            arm='continue_local',
            oracle_reward=1.0,
            passed=True,
            tokens=30,
            latency_ms=60.0,
            turns=[{
                'messages': [{'role': 'user', 'content': 'TOTALLY DRIFTED PROMPT'}],
                'tools': [],
                'target': {'role': 'assistant', 'content': 'lucky pass'},
            }],
            outcome='task_success',
        )

    manifest = tmp_path / 'held_manifest.json'
    manifest.write_text(json.dumps({
        'tasks': [{'id': 'held_direct'}],
        'excluded_split_groups': ['sg_held_99'],
    }), encoding='utf-8')

    out_dir = tmp_path / 'bc-out'
    summary = mrf.run_backward_checkpoint_pipeline(
        [r_step, r_stop, r_div, r_held, r_held_sib],
        out_dir,
        local_runner=_runner,
        offsets='1,2,3',
        advance_on_pass=True,
        group_size=1,
        held_manifest=manifest,
        enrich_from_default_pools=False,
        base_seed=77,
    )

    # Held tasks were never even attempted
    assert set(attempted.keys()) == {'task_step', 'task_stop', 'task_div'}
    # task_step: k=1 (idx=2) pass -> k=2 (idx=1) pass -> k=3 (idx=0) fail
    assert attempted['task_step'] == [2, 1, 0]
    # task_stop: k=1 (idx=2) fail -> stopped advancing (never tried idx=1 or idx=0!)
    assert attempted['task_stop'] == [2]
    # task_div: k=1 (idx=2) prefix-diverged -> rejected & stopped advancing!
    assert attempted['task_div'] == [2]

    assert summary['schema'] == mrf.BACKWARD_CHECKPOINT_SUMMARY_SCHEMA
    assert summary['admitted_rollouts'] == 3
    assert summary['trajectories_evaluated'] == 3
    assert summary['verified_passes'] == 2
    assert summary['rejected_prefix_divergence'] == 1
    assert summary['failed_attempts'] == 2
    assert summary['passes_by_offset'] == {'1': 1, '2': 1, '3': 0}

    ep_path = out_dir / 'backward-checkpoint-episodes.jsonl'
    exported = [json.loads(ln) for ln in ep_path.read_text(encoding='utf-8').splitlines()]
    assert len(exported) == 2
    assert [(e['task_id'], e['source'], e['backward_offset'], e['fork_call_idx']) for e in exported] == [
        ('task_step', 'backward_checkpoint', 1, 2),
        ('task_step', 'backward_checkpoint', 2, 1),
    ]
    # Prefix turns (< fork_call_idx) MUST be context_only=True & train_target=False; live turns MUST be trainable student!
    for ep in exported:
        fidx = ep['fork_call_idx']
        prefix = ep['turns'][:fidx]
        suffix = ep['turns'][fidx:]
        assert len(prefix) == fidx and len(suffix) >= 1
        for pt in prefix:
            assert pt['context_only'] is True
            assert pt['train_target'] is False
        for st in suffix:
            assert st['context_only'] is False
            assert st['train_target'] is True
            assert st['actor_role'] == 'student'

    # Drop straight into ingest_tinker_trajectories.py: prefix turns skipped cleanly with zero leakage!
    cases_pool = tmp_path / 'cases.jsonl'
    cases_pool.write_text(json.dumps({
        'id': 'task_step', 'family': 'config', 'source_groups': ['grp_task_step'],
        'curriculum': {'split_group': 'sg_clean'},
    }) + '\n', encoding='utf-8')
    ingested_manifest = itt.ingest_tinker_trajectories(
        recorded=[ep_path],
        out_dir=tmp_path / 'ingested-bc',
        held_manifest=manifest,
        cases_pools=[cases_pool],
        use_default_pools=False,
        decision_objective=False,
        val_fraction=0.0,
        register=False,
        renderer=_StubRenderer(),
    )
    assert ingested_manifest['funnel']['selected_pass'] == 2
    # ep0 had 2 prefix turns + 1 live turn; ep1 had 1 prefix turn + 1 live turn => 3 context-only skipped, 2 kept!
    assert ingested_manifest['turns_context_only_skipped'] == 3
    assert ingested_manifest['tokenized']['turns_context_only_skipped'] == 3
    assert ingested_manifest['tokenized']['turns_kept'] == 2

    # When advance_on_pass=False, failure at k=1 still evaluates k=2, and k > N deduplicates fork_call_idx=0
    attempted_all: list[int] = []
    res_no_stop = mrf.run_backward_checkpoint_episode(
        r_stop,
        local_runner=lambda f, *, seed, **kw: (
            attempted_all.append(f.fork_call_idx)
            or mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False)
        ),
        offsets=[1, 2, 3, 4, 5],
        advance_on_pass=False,
        group_size=1,
    )
    assert attempted_all == [2, 1, 0]  # k=4,5 clamped to 0 and deduplicated!
    assert res_no_stop.stopped_on_failure is False

    # CLI parser supports --mode backward-checkpoint and preserves matched-repair default
    ns_default = mrf.parse_args(['--failed-rollouts', str(ep_path), '--out', str(out_dir)])
    assert ns_default.mode == 'matched-repair'
    ns_bc = mrf.parse_args([
        '--mode', 'backward-checkpoint',
        '--rollouts', str(ep_path),
        '--out', str(out_dir),
        '--backward-offsets', '1,2,4',
        '--no-backward-advance-on-pass',
    ])
    assert ns_bc.mode == 'backward-checkpoint'
    assert mrf.parse_backward_offsets(ns_bc.backward_offsets) == [1, 2, 4]
    assert ns_bc.backward_advance_on_pass is False


def test_backward_checkpoint_with_live_fork_replay_proxy_and_oracle_harness(tmp_path: Path):
    """End-to-end CPU verification of backward-checkpoint mode through ForkReplayProxy + make_harness_arm_runner."""
    hdr = 'You are inside this call: fix_bc(path: string): boolean\nInstructions:\nFix bc task.'
    m0 = [
        {'role': 'system', 'content': 'You are executing a Natlang function call.'},
        {'role': 'user', 'content': hdr},
    ]
    tc0 = [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"step0()"}'}}]
    m1 = m0 + [
        {'role': 'assistant', 'content': '', 'tool_calls': tc0},
        {'role': 'tool', 'tool_call_id': 'c0', 'content': 'step0 ok'},
    ]
    tc1 = [{'id': 'c1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"step1()"}'}}]
    m2 = m1 + [
        {'role': 'assistant', 'content': '', 'tool_calls': tc1},
        {'role': 'tool', 'tool_call_id': 'c1', 'content': 'step1 ok'},
    ]
    rollout = {
        'schema': 'natlang.rollout/1',
        'task_id': 'task_bc_oracle',
        'family': 'config',
        'split': 'train',
        'source_groups': ['grp_bc_oracle'],
        'source_ids': ['src_bc_oracle'],
        'outcome': 'task_success',
        'passed': True,
        'reward': 1.0,
        'turns': [
            {'messages': m0, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc0}},
            {'messages': m1, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc1}},
            {'messages': m2, 'tools': [], 'target': {'role': 'assistant', 'content': 'final verified answer'}},
        ],
    }
    task_row = {
        'id': 'task_bc_oracle',
        'family': 'config',
        'split': 'train',
        'source_groups': ['grp_bc_oracle'],
        'source_ids': ['src_bc_oracle'],
        'semantics': {'root': 'Fix bc task.'},
    }

    stub_bonsai = tmp_path / 'stub_bc_bonsai.py'
    stub_bonsai.write_text(
        '''#!/usr/bin/env python3
import argparse, json, urllib.request
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument('queue'); ap.add_argument('journal')
ap.add_argument('--runtime', required=True); ap.add_argument('--case-seconds', type=int, default=600)
ap.add_argument('--model-concurrency', type=int, default=1); ap.add_argument('--server', required=True)
ap.add_argument('--chat-completions-url', required=True); ap.add_argument('--model-id', required=True)
ap.add_argument('--chat-request-config', required=True)
a = ap.parse_args()
entry = json.loads(Path(a.queue).read_text(encoding='utf-8').splitlines()[0])

def post(messages):
    req = urllib.request.Request(
        a.chat_completions_url,
        data=json.dumps({'model': a.model_id, 'messages': messages, 'seed': entry['seed'], 'stream': False}).encode('utf-8'),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode('utf-8'))

hdr = 'You are inside this call: fix_bc(path: string): boolean\\nInstructions:\\nFix bc task.'
m0 = [{'role': 'system', 'content': 'You are executing a Natlang function call.'}, {'role': 'user', 'content': hdr}]
msg0 = post(m0)['choices'][0]['message']
m1 = m0 + [{'role': 'assistant', 'content': '', 'tool_calls': msg0['tool_calls']}, {'role': 'tool', 'tool_call_id': 'c0', 'content': 'step0 ok'}]
msg1 = post(m1)['choices'][0]['message']
m2 = m1 + [{'role': 'assistant', 'content': '', 'tool_calls': msg1['tool_calls']}, {'role': 'tool', 'tool_call_id': 'c1', 'content': 'step1 ok'}]
msg2 = post(m2)['choices'][0]['message']

accepted = 'verified' in (msg2.get('content') or '')
out_p = Path(entry['output'])
out_p.parent.mkdir(parents=True, exist_ok=True)
out_p.write_text(json.dumps({
    'task': {'id': entry['task_id'], 'program_ir': {'id': 'p_bc'}},
    'outcome': {'status': 'done', 'accepted': accepted, 'checks': {'answer': accepted}, 'execution_graph': []},
    'trajectory': [],
}) + '\\n', encoding='utf-8')
Path(a.journal).write_text(json.dumps({'event': 'finish', 'key': entry['key'], 'status': 'complete'}) + '\\n', encoding='utf-8')
''',
        encoding='utf-8',
    )

    lfm_live_calls: list[int] = []

    def _lfm_chat(payload: dict) -> dict:
        msgs = payload.get('messages') or []
        lfm_live_calls.append(len(msgs))
        # At m1 (len 4): emit tc1 so step1 succeeds; at m2 (len 6): emit verified final answer!
        if len(msgs) == 4:
            return {
                'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': '', 'tool_calls': tc1}, 'finish_reason': 'tool_calls'}],
                'usage': {'prompt_tokens': 80, 'completion_tokens': 12, 'total_tokens': 92},
            }
        return {
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'lfm3 verified answer'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 100, 'completion_tokens': 15, 'total_tokens': 115},
        }

    runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=_lfm_chat,
        lfm_model_id='lfm3-bc-test',
        extra_cases=[task_row],
        enrich_from_default_pools=False,
        case_seconds=60,
        max_model_requests=10,
        bonsai_script=stub_bonsai,
        runtime_dir=tmp_path,
    )

    ep_res = mrf.run_backward_checkpoint_episode(
        rollout,
        local_runner=runner,
        offsets=(1, 2),
        advance_on_pass=True,
        group_size=1,
        base_seed=42,
    )
    assert ep_res.max_passed_offset == 2
    assert ep_res.stopped_on_failure is False
    assert len(ep_res.verified_episodes) == 2
    # k=1 replayed 2 prefix turns and made 1 live LFM3 call (len=6); k=2 replayed 1 prefix turn and made 2 live calls (len=4,6)
    assert lfm_live_calls == [6, 4, 6]
    ep_k1, ep_k2 = ep_res.verified_episodes
    assert ep_k1['fork_call_idx'] == 2 and [t['context_only'] for t in ep_k1['turns']] == [True, True, False]
    assert ep_k2['fork_call_idx'] == 1 and [t['context_only'] for t in ep_k2['turns']] == [True, False, False]


def test_harness_arm_runner_and_cli_fail_closed_when_task_metadata_missing(tmp_path: Path):
    """Fail-closed: missing executable task metadata MUST raise ValueError, never silently emit oracle_reward=0.0."""
    rollout = _make_failed_rollout('task_no_meta', 'config', ['grp_missing'])
    fp = mrf.select_fork_point(rollout, base_seed=42)
    assert fp is not None

    # Metadata-only stub (no 'semantics' or 'program_ir') is NOT executable and must fail closed!
    stub_meta_only = {'id': 'task_no_meta', 'curriculum': {'split_group': 'sg_1'}}
    arm_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': ''}}]},
        inkling_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': ''}}]},
        extra_cases=[stub_meta_only],
        enrich_from_default_pools=False,
    )
    with pytest.raises(ValueError, match='Cannot execute oracle-backed matched repair'):
        arm_runner(fp, seed=fp.seed, arm='continue_local')

    # CLI main() without --allow-unscored-http-fallback must also fail closed when task metadata is missing
    rollouts_path = tmp_path / 'failed.jsonl'
    rollouts_path.write_text(json.dumps(rollout) + '\n', encoding='utf-8')
    manifest = tmp_path / 'held.json'
    manifest.write_text(json.dumps({'tasks': [], 'excluded_split_groups': []}), encoding='utf-8')
    with pytest.raises(ValueError, match='Cannot execute oracle-backed matched repair'):
        mrf.main([
            '--failed-rollouts', str(rollouts_path),
            '--out', str(tmp_path / 'cli-out'),
            '--held-manifest', str(manifest),
            '--no-default-pools',
            '--lfm-endpoint', 'http://127.0.0.1:9',
            '--inkling-endpoint', 'http://127.0.0.1:9',
        ])

    # CLI argument parser supports new Tinker sampler + oracle harness flags and explicit opt-out
    ns = mrf.parse_args([
        '--failed-rollouts', str(rollouts_path),
        '--out', str(tmp_path / 'cli-out'),
        '--lfm-endpoint', 'http://127.0.0.1:8080',
        '--inkling-tinker-sampler', 'tinker://acct2/sampler_weights/rl-step-000200',
        '--key-file', str(tmp_path / 'key'),
        '--inkling-base-model', 'thinkingmachines/Inkling-2-Mini:peft:65536:free',
        '--case-seconds', '300',
        '--max-model-requests', '25',
    ])
    assert ns.inkling_tinker_sampler == 'tinker://acct2/sampler_weights/rl-step-000200'
    assert ns.case_seconds == 300
    assert ns.max_model_requests == 25
    assert ns.allow_unscored_http_fallback is False


def test_matched_repair_audit_fixes_crash_held_kb_canonicalization_and_memetic_fn(tmp_path: Path):
    """Targeted tests for [P0] #4, [P1] #5, [P1] #6, [P1] #11, and #13 in matched_repair_fork.py."""
    import urllib.request

    # 1. [P1] #6: make_jsonl_kb_retriever filters held-set leakage via held_manifest, excluded_ids, and source_ids
    lessons_path = tmp_path / 'kb-lessons.jsonl'
    lessons_path.write_text(
        ''.join(json.dumps(r) + '\n' for r in [
            {'task_id': 'held_task_1', 'family': 'config', 'text': 'leaked held task'},
            {'task_id': 'other_1', 'family': 'config', 'lesson_source_task_id': 'held_task_1', 'text': 'leaked held donor'},
            {'task_id': 'other_2', 'family': 'config', 'source_ids': ['held_src_id'], 'text': 'leaked held source_id'},
            {'task_id': 'other_3', 'family': 'config', 'source_ids': ['fork_src_1'], 'text': 'same fork source_id'},
            {'task_id': 'clean_donor', 'family': 'config', 'source_ids': ['clean_src'], 'text': 'safe clean lesson'},
        ]),
        encoding='utf-8',
    )
    manifest = tmp_path / 'held.json'
    manifest.write_text(json.dumps({'tasks': [{'id': 'held_task_1'}], 'excluded_split_groups': []}), encoding='utf-8')
    rollout = _make_failed_rollout('fork_target', 'config', ['grp_fork'], source_ids=['fork_src_1'])
    fork = mrf.select_fork_point(rollout, base_seed=42)
    assert fork is not None

    ret_held = mrf.make_jsonl_kb_retriever(
        [lessons_path],
        excluded_ids={'held_task_1', 'held_src_id'},
        held_manifest=manifest,
        enrich_from_default_pools=False,
    )
    assert ret_held(fork) == 'safe clean lesson'

    # Respects unsafe_skip_held_check=True when caller explicitly opts out (still excludes same-fork source_ids)
    ret_unsafe = mrf.make_jsonl_kb_retriever([lessons_path], unsafe_skip_held_check=True)
    assert ret_unsafe(fork) == 'leaked held task'

    # 2. [P1] #11: _check_prefix_alignment canonicalizes JSON tool_calls args, arm workdirs, and UUIDs;
    #    prompt_logprobs=None/False does NOT return unscored stub during prefix replay!
    exp_msgs = [
        {'role': 'user', 'content': 'Work in /runs/continue_local_abcdef123456/case and id 550e8400-e29b-41d4-a716-446655440000'},
        {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {
            'name': 'eval', 'arguments': '{"b": 2, "a": "/runs/continue_local_abcdef123456/x.py"}',
        }}]},
        {'role': 'tool', 'tool_call_id': 'c0', 'content': 'ok 550e8400-e29b-41d4-a716-446655440000'},
    ]
    act_msgs = [
        {'role': 'user', 'content': 'Work in /runs/escalate_inkling_9876543210ab/case and id 11111111-2222-3333-4444-555555555555'},
        {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {
            'name': 'eval', 'arguments': {'a': '/runs/escalate_inkling_9876543210ab/x.py', 'b': 2},
        }}]},
        {'role': 'tool', 'tool_call_id': 'c0', 'content': 'ok 11111111-2222-3333-4444-555555555555'},
    ]
    assert mrf._check_prefix_alignment(exp_msgs, act_msgs, 1) is None

    with mrf.ForkReplayProxy(
        fork,
        arm='continue_local',
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'live'}}], 'usage': {'completion_tokens': 5}},
    ) as proxy_plp:
        req_false = urllib.request.Request(
            proxy_plp.chat_completions_url,
            data=json.dumps({'messages': fork.prefix_turns[0]['messages'], 'prompt_logprobs': None}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req_false, timeout=5) as resp_false:
            body_false = json.loads(resp_false.read().decode('utf-8'))
        # Replayed the archived tool call instead of returning the empty prompt_logprobs stub!
        assert body_false['id'] == 'chatcmpl-fork-replay-0'
        assert body_false['choices'][0]['message']['tool_calls'][0]['id'] == 'call_0'

    # 3. [P1] #5 + [P0] #4: Subprocess crash (returncode=1) OR empty rewards.jsonl -> available=False, outcome='infrastructure_error';
    #    Arm 2 prefix divergence -> available=False, outcome='prefix_replay_mismatch', never relabels student turn!
    task_row = {
        'id': 'fork_target',
        'family': 'config',
        'split': 'train',
        'source_groups': ['grp_fork'],
        'source_ids': ['fork_src_1'],
        'semantics': {'root': 'Fix bug.'},
    }
    crash_bonsai = tmp_path / 'crash_bonsai.py'
    crash_bonsai.write_text('#!/usr/bin/env python3\nimport sys\nsys.exit(1)\n', encoding='utf-8')
    crash_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'ok'}}], 'usage': {'completion_tokens': 10}},
        inkling_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'rep'}}], 'usage': {'completion_tokens': 10}},
        extra_cases=[task_row],
        enrich_from_default_pools=False,
        bonsai_script=crash_bonsai,
        runtime_dir=tmp_path,
    )
    arm0_crash = crash_runner(fork, seed=fork.seed, arm='continue_local')
    assert arm0_crash.available is False
    assert arm0_crash.outcome == 'infrastructure_error'
    assert arm0_crash.metadata['infrastructure_error'] is True

    # Empty/unscored rewards.jsonl even with returncode=0 MUST also mark available=False, outcome='infrastructure_error'
    empty_bonsai = tmp_path / 'empty_bonsai.py'
    empty_bonsai.write_text('#!/usr/bin/env python3\nimport sys\nsys.exit(0)\n', encoding='utf-8')
    empty_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'ok'}}], 'usage': {'completion_tokens': 10}},
        inkling_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'rep'}}], 'usage': {'completion_tokens': 10}},
        extra_cases=[task_row],
        enrich_from_default_pools=False,
        bonsai_script=empty_bonsai,
        runtime_dir=tmp_path,
    )
    arm0_empty = empty_runner(fork, seed=fork.seed, arm='continue_local')
    assert arm0_empty.available is False
    assert arm0_empty.outcome == 'infrastructure_error'
    assert arm0_empty.metadata['infrastructure_error'] is True

    # Verify a crashed Arm 0 NEVER produces a fake verified repair even if Arm 2 succeeds
    summary_crash = mrf.run_matched_repair_pipeline(
        [rollout],
        tmp_path / 'crash-out',
        local_runner=lambda f, *, seed, **kw: arm0_crash,
        escalate_arm_runner=lambda f, *, seed: mrf.ArmOutcome(
            arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=50, latency_ms=100.0, available=True,
            turns=[{'actor_role': 'teacher_repair', 'target': {'role': 'assistant', 'content': 'fix'}}],
            repair_turn={'actor_role': 'teacher_repair', 'target': {'role': 'assistant', 'content': 'fix'}},
            outcome='task_success',
        ),
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
    )
    assert summary_crash['skipped_unmatched'] == 1
    assert summary_crash['verified_repairs'] == 0
    assert summary_crash['routing_decision_rows'] == 0

    # Arm 2 prefix divergence in make_harness_arm_runner -> available=False, outcome='prefix_replay_mismatch'
    div_bonsai = tmp_path / 'div_bonsai.py'
    div_bonsai.write_text(
        '#!/usr/bin/env python3\n'
        'import argparse, json, urllib.request\n'
        'from pathlib import Path\n'
        'ap = argparse.ArgumentParser()\n'
        'ap.add_argument("queue"); ap.add_argument("journal")\n'
        'ap.add_argument("--runtime"); ap.add_argument("--case-seconds", type=int)\n'
        'ap.add_argument("--model-concurrency", type=int); ap.add_argument("--server")\n'
        'ap.add_argument("--chat-completions-url"); ap.add_argument("--model-id")\n'
        'ap.add_argument("--chat-request-config")\n'
        'a = ap.parse_args()\n'
        'entry = json.loads(Path(a.queue).read_text().splitlines()[0])\n'
        '# Send drifted message at call 0 so prefix diverges and Inkling is NEVER called!\n'
        'req = urllib.request.Request(a.chat_completions_url, data=json.dumps({"messages": [{"role": "user", "content": "DRIFTED"}]}).encode(), headers={"Content-Type": "application/json"}, method="POST")\n'
        'urllib.request.urlopen(req, timeout=5).read()\n'
        'req2 = urllib.request.Request(a.chat_completions_url, data=json.dumps({"messages": [{"role": "user", "content": "DRIFTED-2"}]}).encode(), headers={"Content-Type": "application/json"}, method="POST")\n'
        'urllib.request.urlopen(req2, timeout=5).read()\n'
        'out_p = Path(entry["output"]); out_p.parent.mkdir(parents=True, exist_ok=True)\n'
        'out_p.write_text(json.dumps({"task": {"id": entry["task_id"]}, "outcome": {"status": "done", "accepted": True, "checks": {"answer": True}, "execution_graph": []}, "trajectory": []}) + "\\n")\n'
        'Path(a.journal).write_text(json.dumps({"event": "finish", "key": entry["key"], "status": "complete"}) + "\\n")\n',
        encoding='utf-8',
    )
    ink_called = []
    div_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'student-fallback'}}], 'usage': {'completion_tokens': 12}},
        inkling_chat_fn=lambda p: (ink_called.append(p) or {'choices': [{'message': {'role': 'assistant', 'content': 'ink'}}]}),
        extra_cases=[task_row],
        enrich_from_default_pools=False,
        bonsai_script=div_bonsai,
        runtime_dir=tmp_path,
    )
    arm2_div = div_runner(fork, seed=fork.seed, arm='escalate_inkling')
    assert ink_called == []
    assert arm2_div.repair_turn is None
    assert arm2_div.available is False
    assert arm2_div.outcome == 'prefix_replay_mismatch'
    assert all(t['actor_role'] == 'student' for t in arm2_div.turns)
    assert [t['call_idx'] for t in arm2_div.turns] == sorted(t['call_idx'] for t in arm2_div.turns)

    # 4. #13: lfm_chat_fn without lfm_endpoint works cleanly on memetic task rows!
    raw_mem_spec = tmp_path / 'mem-spec.json'
    raw_mem_spec.write_text(json.dumps({
        'schema': 'natlang.memetic-episode/1',
        'program': {'id': 'p1'},
        'out': None, 'endpoint': None, 'runtime': None, 'sampling_config': None,
        'budget': {'evaluations': 2},
        'eval': {'samples': 1, 'case_seconds': 120, 'max_model_requests': 10, 'max_turns': 10, 'seed_base': 1},
    }), encoding='utf-8')
    mem_task = {
        'id': 'fork_target',
        'family': 'memetic_improve',
        'split': 'train',
        'semantics': {'world': {'kind': 'memetic', 'task': str(raw_mem_spec), 'case_seconds': 7200}},
    }
    mem_runner = mrf.make_harness_arm_runner(
        lfm_chat_fn=lambda _p: {'choices': [{'message': {'role': 'assistant', 'content': 'ok'}}], 'usage': {'completion_tokens': 5}},
        extra_cases=[mem_task],
        enrich_from_default_pools=False,
        case_seconds=240,
        work_dir=tmp_path / 'mem-work',
        bonsai_script=crash_bonsai,
        runtime_dir=tmp_path,
    )
    # Must NOT raise ValueError('... require a native-state endpoint') when binding memetic spec!
    mem_arm = mem_runner(fork, seed=fork.seed, arm='continue_local')
    assert mem_arm.outcome == 'infrastructure_error'
    spec_files = list((tmp_path / 'mem-work').rglob('memetic-spec.json'))
    assert len(spec_files) == 1
    bound_spec = json.loads(spec_files[0].read_text(encoding='utf-8'))
    assert bound_spec['endpoint'].startswith('http://127.0.0.1:')
    assert bound_spec['eval']['case_seconds'] == 60  # max(60, 240 // 5)


def test_zero_hardcoded_machine_paths_in_changed_source_files():
    """Guard: zero hardcoded /home/ or /Users/ machine paths in any source file touched by this task."""
    files = [
        REPO / 'training/neuralese/natlang_neuralese/compiler/tinker_steering.py',
        REPO / 'training/neuralese/natlang_neuralese/compiler/general_train_hook.py',
        REPO / 'training/neuralese/natlang_neuralese/rl/tinker_rubrics.py',
        REPO / 'scripts/neuralese_data/train_inkling_kb_encoder.py',
        REPO / 'scripts/neuralese_data/tinker_rl_loop.py',
        REPO / 'scripts/neuralese_data/operator_ablation.py',
        REPO / 'scripts/neuralese_data/matched_repair_fork.py',
    ]
    for path in files:
        text = path.read_text(encoding='utf-8')
        assert '/home/' not in text, f'Hardcoded /home/ path found in {path}'
        assert '/Users/' not in text, f'Hardcoded /Users/ path found in {path}'


def test_choose_routing_target_signed_cost_savings_and_prompt_total_tokens():
    """Verify signed token/latency savings allow cheaper/faster retrieve_kb to beat continue_local at equal reward."""
    # Case 1: Equal reward 1.0, retrieve_kb uses fewer total tokens (prompt + completion) -> retrieve_kb strictly wins!
    arm0 = mrf.ArmOutcome(
        arm='continue_local', oracle_reward=1.0, passed=True,
        prompt_tokens=800, completion_tokens=400, latency_ms=500.0,
    )
    arm1_cheaper = mrf.ArmOutcome(
        arm='retrieve_kb', oracle_reward=1.0, passed=True,
        prompt_tokens=300, completion_tokens=100, latency_ms=500.0,
    )
    arm2 = mrf.ArmOutcome(
        arm='escalate_inkling', oracle_reward=1.0, passed=True,
        prompt_tokens=900, completion_tokens=500, latency_ms=900.0,
    )
    assert arm0.tokens == 1200 and arm1_cheaper.tokens == 400
    idx, opt, utils, dt, dl = mrf.choose_routing_target(arm0, arm1_cheaper, arm2, lambda_tok=1e-4, lambda_lat=1e-5)
    assert idx == 1 and opt == 'retrieve_kb'
    assert dt['retrieve_kb'] == pytest.approx(-800.0)
    assert utils['retrieve_kb'] > utils['continue_local']

    # Opt-out clamp_savings=True restores legacy behavior (tie breaks to continue_local)
    idx_c, opt_c, utils_c, dt_c, _ = mrf.choose_routing_target(
        arm0, arm1_cheaper, arm2, lambda_tok=1e-4, lambda_lat=1e-5, clamp_savings=True,
    )
    assert idx_c == 0 and opt_c == 'continue_local'
    assert dt_c['retrieve_kb'] == pytest.approx(0.0)
    assert utils_c['retrieve_kb'] == pytest.approx(utils_c['continue_local'])

    # Case 2: Equal reward 1.0 and equal total tokens, retrieve_kb has lower latency -> retrieve_kb strictly wins!
    arm1_faster = mrf.ArmOutcome(
        arm='retrieve_kb', oracle_reward=1.0, passed=True,
        prompt_tokens=800, completion_tokens=400, latency_ms=150.0,
    )
    idx_f, opt_f, utils_f, dt_f, dl_f = mrf.choose_routing_target(arm0, arm1_faster, arm2, lambda_tok=1e-4, lambda_lat=1e-5)
    assert idx_f == 1 and opt_f == 'retrieve_kb'
    assert dt_f['retrieve_kb'] == pytest.approx(0.0)
    assert dl_f['retrieve_kb'] == pytest.approx(-350.0)
    assert utils_f['retrieve_kb'] > utils_f['continue_local']


def test_backward_checkpoint_group_draws_within_prefix_spread_and_pass_rate_threshold(tmp_path: Path):
    """Verify default group_size=4, deterministic seeds, full spread retention in groups JSONL, and pass_rate gating."""
    def _make_rollout(task_id: str) -> dict:
        hdr = f'You are inside this call: solve_{task_id}(): boolean'
        m0 = [{'role': 'system', 'content': 'Natlang sys.'}, {'role': 'user', 'content': hdr}]
        tc0 = [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"a()"}'}}]
        m1 = m0 + [{'role': 'assistant', 'content': '', 'tool_calls': tc0}, {'role': 'tool', 'tool_call_id': 'c0', 'content': 'ok0'}]
        tc1 = [{'id': 'c1', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"b()"}'}}]
        m2 = m1 + [{'role': 'assistant', 'content': '', 'tool_calls': tc1}, {'role': 'tool', 'tool_call_id': 'c1', 'content': 'ok1'}]
        return {
            'schema': 'natlang.rollout/1',
            'task_id': task_id,
            'family': 'config',
            'split': 'train',
            'source_groups': [f'grp_{task_id}'],
            'outcome': 'task_success',
            'passed': True,
            'reward': 1.0,
            'turns': [
                {'messages': m0, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc0}},
                {'messages': m1, 'tools': [], 'target': {'role': 'assistant', 'content': '', 'tool_calls': tc1}},
                {'messages': m2, 'tools': [], 'target': {'role': 'assistant', 'content': 'done'}},
            ],
        }

    # task_no_adv: 1/4 passes at k=1 -> pass_rate=0.25 < 0.5 -> MUST NOT advance to k=2!
    # task_adv: 2/4 passes at k=1 -> pass_rate=0.50 >= 0.5 -> MUST advance to k=2 (where 0/4 passes stops advancing)!
    r_no_adv = _make_rollout('task_no_adv')
    r_adv = _make_rollout('task_adv')

    seen_calls: dict[str, list[tuple[int, int]]] = {}

    def _group_runner(fork: mrf.ForkPoint, *, seed: int, **kw) -> mrf.ArmOutcome:
        offset = int(fork.fork_reason.split('_')[-1])
        sample_idx = int(seed) - (50 + offset * 1000)
        seen_calls.setdefault(fork.task_id, []).append((offset, int(seed)))
        passed = False
        if fork.task_id == 'task_no_adv' and offset == 1:
            passed = (sample_idx == 0)  # 1/4 passes
        elif fork.task_id == 'task_adv' and offset == 1:
            passed = (sample_idx in (0, 2))  # 2/4 passes -> advances to offset=2
        return mrf.ArmOutcome(
            arm='continue_local',
            oracle_reward=1.0 if passed else 0.0,
            passed=passed,
            prompt_tokens=60,
            completion_tokens=20,
            latency_ms=40.0,
            turns=[{
                'messages': copy.deepcopy(fork.fork_messages),
                'tools': [],
                'target': {'role': 'assistant', 'content': f'ans_{sample_idx}'},
                'logprobs': {'content': [{'token': 'ans', 'logprob': -0.2 - 0.1 * sample_idx}]},
                'seed': int(seed),
            }],
            outcome='task_success' if passed else 'semantic_mismatch',
        )

    out_dir = tmp_path / 'bc-groups-out'
    summary = mrf.run_backward_checkpoint_pipeline(
        [r_no_adv, r_adv],
        out_dir,
        local_runner=_group_runner,
        offsets=(1, 2, 3),
        advance_on_pass=True,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        base_seed=50,
    )

    # Deterministic seeds: base_seed + offset * 1000 + sample_idx
    assert seen_calls['task_no_adv'] == [(1, 1050), (1, 1051), (1, 1052), (1, 1053)]
    assert seen_calls['task_adv'] == [
        (1, 1050), (1, 1051), (1, 1052), (1, 1053),
        (2, 2050), (2, 2051), (2, 2052), (2, 2053),
    ]
    assert summary['group_size'] == 4
    assert summary['advance_pass_rate'] == pytest.approx(0.5)
    assert summary['groups_total'] == 3
    assert summary['groups_with_spread'] == 2
    assert summary['verified_passes'] == 3  # 1 from task_no_adv + 2 from task_adv

    # Verified passes exported to backward-checkpoint-episodes.jsonl for SFT compatibility
    ep_rows = [json.loads(ln) for ln in (out_dir / 'backward-checkpoint-episodes.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(ep_rows) == 3
    assert all(e['passed'] is True for e in ep_rows)

    # ALL attempts (passes AND failures + logprobs/seed) retained in backward-checkpoint-groups.jsonl for GRPO spread!
    grp_rows = [json.loads(ln) for ln in (out_dir / 'backward-checkpoint-groups.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(grp_rows) == 3
    by_key = {(g['task_id'], g['backward_offset']): g for g in grp_rows}

    g_no_adv = by_key[('task_no_adv', 1)]
    assert g_no_adv['schema'] == mrf.BACKWARD_CHECKPOINT_GROUP_SCHEMA
    assert g_no_adv['pass_rate'] == pytest.approx(0.25)
    assert g_no_adv['advanced'] is False
    assert g_no_adv['has_within_prefix_spread'] is True
    assert len(g_no_adv['attempts']) == 4
    assert [a['verified_pass'] for a in g_no_adv['attempts']] == [True, False, False, False]
    assert [a['seed'] for a in g_no_adv['attempts']] == [1050, 1051, 1052, 1053]
    assert all('logprobs' in a['turns'][0] for a in g_no_adv['attempts'])

    g_adv_1 = by_key[('task_adv', 1)]
    assert g_adv_1['pass_rate'] == pytest.approx(0.5)
    assert g_adv_1['advanced'] is True
    assert [a['verified_pass'] for a in g_adv_1['attempts']] == [True, False, True, False]

    g_adv_2 = by_key[('task_adv', 2)]
    assert g_adv_2['pass_rate'] == pytest.approx(0.0)
    assert g_adv_2['advanced'] is False
    assert len(g_adv_2['attempts']) == 4

    # CLI flags default cleanly
    ns = mrf.parse_args(['--mode', 'backward-checkpoint', '--rollouts', str(out_dir / 'backward-checkpoint-episodes.jsonl'), '--out', str(out_dir)])
    assert ns.backward_group_size == 4
    assert ns.backward_advance_pass_rate == pytest.approx(0.5)
    assert ns.allow_degraded_replay is False


def test_prefix_alignment_system_and_assistant_content_and_replay_quarantine(tmp_path: Path):
    """Verify tightened system + assistant content alignment checks and native/decision rollout quarantine vs opt-out."""
    base_msgs = [
        {'role': 'system', 'content': 'System policy v1.'},
        {'role': 'user', 'content': 'Inspect file.'},
        {
            'role': 'assistant',
            'content': 'Reading schema.py now.',
            'tool_calls': [{'id': 'c0', 'type': 'function', 'function': {'name': 'eval', 'arguments': '{"code":"read()"}'}}],
        },
        {'role': 'tool', 'tool_call_id': 'c0', 'content': 'ok'},
    ]
    assert mrf._check_prefix_alignment(base_msgs, copy.deepcopy(base_msgs), 1) is None

    # 1. System message content mismatch MUST be caught
    sys_drift = copy.deepcopy(base_msgs)
    sys_drift[0]['content'] = 'Completely different system prompt!'
    mm_sys = mrf._check_prefix_alignment(base_msgs, sys_drift, 1)
    assert mm_sys is not None and mm_sys['reason'] == 'system_prefix_content_mismatch'

    # Missing system message when expected has one MUST be caught
    sys_missing = copy.deepcopy(base_msgs[1:])
    mm_sys_cnt = mrf._check_prefix_alignment(base_msgs, sys_missing, 1)
    assert mm_sys_cnt is not None and mm_sys_cnt['reason'] == 'system_message_count_mismatch'

    # 2. Assistant text content mismatch MUST be caught when strict_content=True (default), ignored when strict_content=False
    asst_drift = copy.deepcopy(base_msgs)
    asst_drift[2]['content'] = 'Different assistant reasoning text.'
    mm_asst = mrf._check_prefix_alignment(base_msgs, asst_drift, 1)
    assert mm_asst is not None and mm_asst['reason'] == 'assistant_prefix_content_mismatch'
    assert mrf._check_prefix_alignment(base_msgs, asst_drift, 1, strict_content=False) is None

    # 3. classify_rollout_replay_requirements detects text_only, requires_native_state, and requires_decision_scoring
    r_text = _make_failed_rollout('t_text', 'config', ['grp_t'])
    r_native_part = copy.deepcopy(_make_failed_rollout('t_native_part', 'config', ['grp_n1']))
    r_native_part['turns'][0]['messages'][1]['content'] = [
        {'type': 'text', 'text': 'Use state '},
        {'type': 'native_state', 'id': 'nzs1_' + 'a' * 52},
    ]
    r_native_sentinel = copy.deepcopy(_make_failed_rollout('t_native_sent', 'config', ['grp_n2']))
    r_native_sentinel['turns'][1]['messages'][1]['content'] += ' <|neuralese_consume|>abc<|neuralese_end|>'
    r_decision = copy.deepcopy(_make_failed_rollout('t_decision', 'config', ['grp_d']))
    r_decision['turns'][0]['decision_scores'] = {'A': -0.2, 'B': -1.4}

    assert mrf.classify_rollout_replay_requirements(r_text) == 'text_only'
    assert mrf.classify_rollout_replay_requirements(r_native_part) == 'requires_native_state'
    assert mrf.classify_rollout_replay_requirements(r_native_sentinel) == 'requires_native_state'
    assert mrf.classify_rollout_replay_requirements(r_decision) == 'requires_decision_scoring'

    # 4. By default (allow_degraded_replay=False), native & decision rollouts are quarantined in BOTH pipelines!
    evaluated_tids: list[str] = []

    def _stub_local(fork: mrf.ForkPoint, *, seed: int, **kw) -> mrf.ArmOutcome:
        evaluated_tids.append(fork.task_id)
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=40, latency_ms=50.0)

    def _stub_ink(fork: mrf.ForkPoint, *, seed: int) -> dict:
        return {'target': {'role': 'assistant', 'content': 'fix'}, 'prompt_tokens': 20, 'completion_tokens': 10, 'latency_ms': 30.0}

    sum_strict = mrf.run_matched_repair_pipeline(
        [r_text, r_native_part, r_native_sentinel, r_decision],
        tmp_path / 'quarantine-strict',
        local_runner=_stub_local,
        inkling_repair_runner=_stub_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
    )
    assert set(evaluated_tids) == {'t_text'}
    assert sum_strict['replay_mode_counts'] == {
        'text_only': 1,
        'requires_native_state': 2,
        'requires_decision_scoring': 1,
    }
    assert sum_strict['quarantined_degraded_replay'] == 3
    assert sum_strict['quarantined_by_replay_mode'] == {
        'requires_native_state': 2,
        'requires_decision_scoring': 1,
    }
    assert sum_strict['forks_evaluated'] == 1

    # Opt-out allow_degraded_replay=True admits all rollouts cleanly
    evaluated_optout: list[str] = []
    sum_optout = mrf.run_matched_repair_pipeline(
        [r_text, r_native_part, r_decision],
        tmp_path / 'quarantine-optout',
        local_runner=lambda f, *, seed, **kw: (
            evaluated_optout.append(f.task_id)
            or mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=40, latency_ms=50.0)
        ),
        inkling_repair_runner=_stub_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        allow_degraded_replay=True,
    )
    assert set(evaluated_optout) == {'t_text', 't_native_part', 't_decision'}
    assert sum_optout['quarantined_degraded_replay'] == 0
    assert sum_optout['forks_evaluated'] == 3

    # Backward-checkpoint pipeline also quarantines native/decision rollouts by default!
    bc_seen: list[str] = []
    bc_sum = mrf.run_backward_checkpoint_pipeline(
        [r_text, r_native_part, r_decision],
        tmp_path / 'bc-quarantine',
        local_runner=lambda f, *, seed, **kw: (
            bc_seen.append(f.task_id)
            or mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False)
        ),
        offsets=(1,),
        group_size=1,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
    )
    assert bc_seen == ['t_text']
    assert bc_sum['quarantined_degraded_replay'] == 2
    assert bc_sum['replay_mode_counts'] == {
        'text_only': 1,
        'requires_native_state': 1,
        'requires_decision_scoring': 1,
    }
    assert bc_sum['admission_by_replay_mode']['skipped_missing_endpoint'] == 2


def test_exact_decision_scoring_and_native_state_prefix_replay_and_admission_counts(tmp_path: Path):
    """Verify ForkReplayProxy exact decision-scoring & native-state replay, strict alignment rejection,
    /v1/neuralese/native-states/* proxying, and separate admission_by_replay_mode counters."""
    import urllib.request
    from natlang_neuralese.data.decision_graph import DECISION_SYSTEM_PROMPT, decision_prompt

    # 1. Exact decision-scoring replay on /v1/natlang/score + strict order/options/system mismatch detection
    dec_msgs = [
        {'role': 'system', 'content': DECISION_SYSTEM_PROMPT},
        {'role': 'user', 'content': 'Decide routing.'},
        {'role': 'user', 'content': decision_prompt(['"allow"', '"block"'])},
    ]
    fork_dec = mrf.ForkPoint(
        task_id='t_dec_replay',
        family='routing',
        source_groups=('grp_dec',),
        source_ids=(),
        episode_key='ep_dec',
        fork_turn_index=1,
        fork_reason='final_turn',
        prefix_turns=[{
            'messages': dec_msgs,
            'tools': [],
            'target': {'role': 'assistant', 'content': '"block"'},
            'decision': {
                'options': ['"allow"', '"block"'],
                'log_probs': [-2.4, -0.1],
                'chosen_index': 1,
                'chosen_option': '"block"',
                'scored': True,
            },
        }],
        fork_messages=[
            {'role': 'system', 'content': 'Root system'},
            {'role': 'user', 'content': 'Proceed after block.'},
        ],
        fork_tools=[],
        failed_turn={'messages': [{'role': 'system', 'content': 'Root system'}, {'role': 'user', 'content': 'Proceed after block.'}], 'target': {'role': 'assistant', 'content': 'wrong'}},
        failed_tail_turns=[],
        failed_outcome='semantic_mismatch',
        failed_error='wrong',
        seed=7,
        header='Proceed after block.',
        site='site_dec',
        scope='group:routing',
        replay_mode='requires_decision_scoring',
    )

    live_chat_seen: list[dict] = []

    def _fake_lfm(payload):
        live_chat_seen.append(dict(payload))
        return {
            'id': 'live-1',
            'object': 'chat.completion',
            'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'done'}, 'finish_reason': 'stop'}],
            'usage': {'prompt_tokens': 10, 'completion_tokens': 4, 'total_tokens': 14},
        }

    with mrf.ForkReplayProxy(fork_dec, arm='continue_local', lfm_chat_fn=_fake_lfm, enable_decision_replay=True) as proxy:
        # prompt_logprobs=0 (falsy!) during prefix replay MUST be intercepted cleanly without consuming call slot!
        probe_req = urllib.request.Request(
            proxy.chat_completions_url,
            data=json.dumps({
                'messages': dec_msgs + [{'role': 'assistant', 'content': '"allow"'}],
                'prompt_logprobs': 0,
                'add_generation_prompt': False,
                'max_tokens': 1,
            }).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(probe_req, timeout=5.0) as resp:
            pbody = json.loads(resp.read().decode('utf-8'))
        assert 'prompt_logprobs' not in pbody
        assert proxy.call_count == 0  # Slot NOT consumed!

        # Exact aligned /v1/natlang/score replays archived log_probs cleanly
        score_req = urllib.request.Request(
            f'{proxy.base_url}/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"allow"', '"block"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(score_req, timeout=5.0) as resp:
            sbody = json.loads(resp.read().decode('utf-8'))
        assert sbody['results'][0]['log_probs'] == pytest.approx([-2.4, -0.1])
        assert proxy.prefix_replay_mismatch is False
        assert len(proxy.decision_replays) == 1
        assert proxy.decision_replays[0]['chosen_option'] == '"block"'

    # Reversed option ordering MUST fail prefix alignment cleanly!
    with mrf.ForkReplayProxy(fork_dec, arm='continue_local', lfm_chat_fn=_fake_lfm, enable_decision_replay=True) as proxy_bad:
        bad_req = urllib.request.Request(
            f'{proxy_bad.base_url}/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"block"', '"allow"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(bad_req, timeout=5.0) as resp:
            sbad = json.loads(resp.read().decode('utf-8'))
        assert 'error' in sbad['results'][0]
        assert proxy_bad.prefix_replay_mismatch is True
        assert proxy_bad.prefix_replay_mismatches[0]['reason'] == 'decision_order_mismatch'

    # 2. Exact native-state prefix replay + /v1/neuralese/native-states/* serving + ID-mismatch detection
    ns_id = 'nzs1_' + 'b' * 52
    ns_blob = b'NATLANG_NZS_TEST_PAYLOAD'
    ns_msgs = [
        {'role': 'system', 'content': 'Native sys'},
        {'role': 'user', 'content': [{'type': 'text', 'text': 'Read '}, {'type': 'native_state', 'id': ns_id}]},
    ]
    fork_ns = mrf.ForkPoint(
        task_id='t_ns_replay',
        family='native_fam',
        source_groups=('grp_ns',),
        source_ids=(),
        episode_key='ep_ns',
        fork_turn_index=1,
        fork_reason='final_turn',
        prefix_turns=[{
            'messages': ns_msgs,
            'tools': [],
            'target': {'role': 'assistant', 'content': 'produced'},
            'native_state': {'blocks': [{'id': ns_id}]},
        }],
        fork_messages=ns_msgs + [{'role': 'assistant', 'content': 'produced'}, {'role': 'user', 'content': 'next'}],
        fork_tools=[],
        failed_turn={'messages': ns_msgs, 'target': {'role': 'assistant', 'content': 'bad'}},
        failed_tail_turns=[],
        failed_outcome='semantic_mismatch',
        failed_error='bad',
        seed=11,
        header='Native header',
        site='site_ns',
        scope='group:native_fam',
        replay_mode='requires_native_state',
        native_state_ids=(ns_id,),
    )

    with mrf.ForkReplayProxy(
        fork_ns, arm='continue_local', lfm_chat_fn=_fake_lfm, native_state_store={ns_id: ns_blob},
    ) as proxy_ns:
        # GET /v1/neuralese/native-states/<id> returns exact artifact bytes
        with urllib.request.urlopen(f'{proxy_ns.base_url}/v1/neuralese/native-states/{ns_id}', timeout=5.0) as r:
            assert r.read() == ns_blob
        # Replayed prefix turn preserves native_state artifact identity verbatim
        chat_req = urllib.request.Request(
            proxy_ns.chat_completions_url,
            data=json.dumps({'messages': ns_msgs}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(chat_req, timeout=5.0) as r:
            cresp = json.loads(r.read().decode('utf-8'))
        assert cresp['native_state'] == {'blocks': [{'id': ns_id}]}
        assert proxy_ns.prefix_replay_mismatch is False

    # Wrong native_state_id in messages MUST trigger native_state_id_mismatch!
    wrong_ns_msgs = copy.deepcopy(ns_msgs)
    wrong_ns_msgs[1]['content'][1]['id'] = 'nzs1_' + 'c' * 52
    mm_ns = mrf._check_prefix_alignment(ns_msgs, wrong_ns_msgs, 0)
    assert mm_ns is not None and mm_ns['reason'] == 'native_state_id_mismatch'

    # 3. Separate admission_by_replay_mode counters across text_only, native_state, decision_scoring, skipped_unaligned, skipped_missing_endpoint
    r_text = _make_failed_rollout('t_adm_text', 'config', ['g_t'])
    r_dec = copy.deepcopy(_make_failed_rollout('t_adm_dec', 'config', ['g_d']))
    r_dec['turns'][0]['decision_scores'] = {'"yes"': -0.1, '"no"': -2.0}
    r_ns = copy.deepcopy(_make_failed_rollout('t_adm_ns', 'config', ['g_n']))
    r_ns['turns'][0]['messages'][1]['content'] = [{'type': 'native_state', 'id': ns_id}]
    r_unaligned = _make_failed_rollout('t_adm_unaligned', 'config', ['g_u'])

    def _cap_local(fork: mrf.ForkPoint, *, seed: int, **kw) -> mrf.ArmOutcome:
        if fork.task_id == 't_adm_unaligned':
            return mrf.ArmOutcome(
                arm='continue_local', oracle_reward=0.0, passed=False, available=False,
                outcome='prefix_replay_mismatch', metadata={'prefix_replay_mismatch': True},
            )
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=40, latency_ms=20.0)

    def _cap_ink(fork: mrf.ForkPoint, *, seed: int) -> dict:
        return {'target': {'role': 'assistant', 'content': 'repaired_action'}, 'prompt_tokens': 10, 'completion_tokens': 5, 'latency_ms': 10.0}

    # Enable decision replay ONLY (no native-state endpoint): text_only + decision_scoring admitted, native skipped_missing_endpoint, unaligned skipped_unaligned!
    sum_partial = mrf.run_matched_repair_pipeline(
        [r_text, r_dec, r_ns, r_unaligned],
        tmp_path / 'adm-partial',
        local_runner=_cap_local,
        inkling_repair_runner=_cap_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        enable_decision_replay=True,
        enable_native_state_replay=False,
    )
    assert sum_partial['admission_by_replay_mode'] == {
        'text_only': 1,
        'native_state': 0,
        'decision_scoring': 1,
        'skipped_unaligned': 1,
        'skipped_missing_endpoint': 1,
        'skipped_missing_decision_scores': 0,
    }

    # Enable BOTH decision + native-state replay: all 3 aligned modes counted separately!
    sum_all = mrf.run_matched_repair_pipeline(
        [r_text, r_dec, r_ns, r_unaligned],
        tmp_path / 'adm-all',
        local_runner=_cap_local,
        inkling_repair_runner=_cap_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        enable_decision_replay=True,
        enable_native_state_replay=True,
    )
    assert sum_all['admission_by_replay_mode'] == {
        'text_only': 1,
        'native_state': 1,
        'decision_scoring': 1,
        'skipped_unaligned': 1,
        'skipped_missing_endpoint': 0,
        'skipped_missing_decision_scores': 0,
    }


def test_contrastive_divergence_weighted_kb_pairs_and_same_site_hard_negatives(tmp_path: Path):
    """Verify matched-repair pipeline emits 4-tuple contrastive KB rows with same-site sibling rule-flip
    hard negatives and exact divergence-token indices/weights marking action-flipping tokens."""
    # Two disjoint tasks sharing the exact same call-site header (same site!), plus a third on a distinct site.
    shared_header = 'def classify_policy(record): decide allow or block based on threshold.'

    def _single_turn_failure(tid: str, fam: str, grp: str, header: str, failed_content: str) -> dict:
        return {
            'task_id': tid,
            'family': fam,
            'source_groups': [grp],
            'split': 'train',
            'passed': False,
            'outcome': 'semantic_mismatch',
            'reward': 0.0,
            'turns': [{
                'messages': [
                    {'role': 'system', 'content': 'Judge policy.'},
                    {'role': 'user', 'content': header},
                ],
                'tools': [],
                'target': {'role': 'assistant', 'content': failed_content},
            }],
        }

    r1 = _single_turn_failure('t_site_a1', 'policy', 'grp_a1', shared_header, 'status: allow region: us-east')
    r2 = _single_turn_failure('t_site_a2', 'policy', 'grp_a2', shared_header, 'status: block region: eu-west')
    r3 = _single_turn_failure('t_site_b1', 'other_fam', 'grp_b1', 'def unique_site(x): compute.', 'return 1')

    repairs = {
        't_site_a1': 'status: block region: us-east',  # flipped ONLY "block"!
        't_site_a2': 'status: allow region: eu-west',  # flipped ONLY "allow"!
        't_site_b1': 'return 42',
    }

    def _local_runner(fork: mrf.ForkPoint, *, seed: int, kb_lesson=None, injected_repair_turn=None) -> mrf.ArmOutcome:
        if injected_repair_turn is not None:
            return mrf.ArmOutcome(arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=60, latency_ms=40.0)
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=60, latency_ms=40.0)

    def _ink_runner(fork: mrf.ForkPoint, *, seed: int) -> dict:
        return {
            'target': {'role': 'assistant', 'content': f'<think>Flip rule for {fork.task_id}</think>{repairs[fork.task_id]}'},
            'prompt_tokens': 20,
            'completion_tokens': 12,
            'latency_ms': 25.0,
        }

    out_dir = tmp_path / 'contrastive-out'
    summary = mrf.run_matched_repair_pipeline(
        [r1, r2, r3],
        out_dir,
        local_runner=_local_runner,
        inkling_repair_runner=_ink_runner,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        divergence_boost=5.0,
    )
    assert summary['verified_repairs'] == 3
    assert summary['kb_contrastive_rows'] == 3
    c_rows = [json.loads(ln) for ln in (out_dir / 'kb-contrastive-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(c_rows) == 3

    by_tid = {r['task_id']: r for r in c_rows}
    # Same-site disjoint pair MUST cross-pair each other's lesson as hard_negative_same_site_lesson!
    assert by_tid['t_site_a1']['site'] == by_tid['t_site_a2']['site']
    assert by_tid['t_site_a1']['hard_negative_kind'] == 'same_site_sibling_lesson'
    assert by_tid['t_site_a2']['hard_negative_kind'] == 'same_site_sibling_lesson'
    assert by_tid['t_site_a1']['hard_negative_same_site_lesson'] == by_tid['t_site_a2']['positive_matched_repair_lesson']
    assert by_tid['t_site_a1']['null_no_lesson'] == ''
    # Singleton site falls back cleanly to counterfactual rule-flip hard negative
    assert by_tid['t_site_b1']['hard_negative_kind'] == 'same_site_counterfactual_rule_flip'

    # Divergence weights MUST highlight the exact flipped token ("block" at index 2 of ['status', ':', 'block', 'region', ':', 'us', '-', 'east'])
    div_a1 = by_tid['t_site_a1']['divergence']
    assert div_a1['action_flipped'] is True
    assert div_a1['divergence_token_indices'] == [2]
    assert div_a1['divergence_token_weights'][2] == pytest.approx(5.0)
    assert div_a1['divergence_token_weights'][0] == pytest.approx(1.0)
    assert by_tid['t_site_a1']['failed_target']['content'] == 'status: allow region: us-east'

    # privileged-kb-rows.jsonl also carries failed_target, divergence, and contrastive_lessons for run_t2.py!
    priv_rows = [json.loads(ln) for ln in (out_dir / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    priv_a1 = next(r for r in priv_rows if r['task_id'] == 't_site_a1')
    assert priv_a1['failed_target']['content'] == 'status: allow region: us-east'
    assert priv_a1['divergence_token_indices'] == [2]
    assert priv_a1['contrastive_lessons']['null_no_lesson'] == ''


def test_self_lesson_zero_target_leak_and_cross_document_transfer_pairing(tmp_path: Path):
    """Fix 3A:
    1. By default (include_repair_action=False), self-row kb_experience_text omits verbatim 'Verified repair action:'
       so it contains ONLY the failed pitfall + abstract Inkling rationale (zero target answer leakage!).
    2. pair_cross_document_transfer_rows pairs verified Document A (WITH its concrete repair strategy) onto strictly
       task_id-disjoint and source_groups-disjoint Document B at the same site/family, emitting kb-transfer-rows.jsonl.
    3. --include-repair-action-in-self-lesson cleanly opts back into legacy self-row action inclusion.
    """
    shared_hdr = 'You are inside this call: patch_schema(cfg: string): boolean\nInstructions:\nValidate timeout.'

    def _fail(tid: str, fam: str, sgs: list[str], hdr: str, bad: str) -> dict:
        return {
            'task_id': tid,
            'family': fam,
            'source_groups': sgs,
            'split': 'train',
            'passed': False,
            'outcome': 'semantic_mismatch',
            'reward': 0.0,
            'turns': [{
                'messages': [
                    {'role': 'system', 'content': 'Execute call.'},
                    {'role': 'user', 'content': hdr},
                ],
                'tools': [],
                'target': {'role': 'assistant', 'content': bad},
            }],
        }

    # doc_a and doc_b share site & are strictly disjoint -> MUST pair for cross-doc transfer!
    # doc_a_sib shares source_group 'sg_shared' with doc_a -> MUST NEVER transfer with doc_a!
    # doc_other_fam is on a different site & family -> MUST NOT pair with doc_a/doc_b!
    r_a = _fail('doc_a', 'schema', ['sg_shared'], shared_hdr, 'bad_alpha()')
    r_a_sib = _fail('doc_a_sib', 'schema', ['sg_shared'], shared_hdr, 'bad_alpha_sib()')
    r_b = _fail('doc_b', 'schema', ['sg_disjoint'], shared_hdr, 'bad_beta()')
    r_other = _fail('doc_other', 'unrelated', ['sg_other'], 'You are inside this call: other(): boolean', 'bad_other()')

    repair_map = {
        'doc_a': ('<think>Clamp timeout >= 100ms before save.</think>', 'SECRET_TARGET_ACTION_ALPHA_999'),
        'doc_a_sib': ('<think>Clamp timeout >= 100ms for sibling.</think>', 'SECRET_TARGET_ACTION_SIB_888'),
        'doc_b': ('<think>Enforce positive timeout bound.</think>', 'SECRET_TARGET_ACTION_BETA_777'),
        'doc_other': ('<think>Use default fallback.</think>', 'SECRET_TARGET_ACTION_OTHER_666'),
    }

    def _local(fork: mrf.ForkPoint, *, seed: int, kb_lesson=None, injected_repair_turn=None) -> mrf.ArmOutcome:
        if injected_repair_turn is not None:
            return mrf.ArmOutcome(arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=50, latency_ms=20.0)
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=50, latency_ms=20.0)

    def _ink(fork: mrf.ForkPoint, *, seed: int) -> dict:
        rat, act = repair_map[fork.task_id]
        return {
            'target': {'role': 'assistant', 'content': f'{rat}{act}'},
            'prompt_tokens': 20,
            'completion_tokens': 15,
            'latency_ms': 10.0,
        }

    out_default = tmp_path / 'no-leak-default'
    summary = mrf.run_matched_repair_pipeline(
        [r_a, r_a_sib, r_b, r_other],
        out_default,
        local_runner=_local,
        inkling_repair_runner=_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
    )
    assert summary['include_repair_action_in_self_lesson'] is False
    assert summary['privileged_kb_rows'] == 4
    assert summary['kb_transfer_rows'] == 3  # doc_a<-doc_b, doc_a_sib<-doc_b, doc_b<-doc_a (doc_other has no disjoint same-site/family peer)

    # 1. Self-rows MUST NOT leak their own verbatim target repair action!
    priv_rows = [json.loads(ln) for ln in (out_default / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    for row in priv_rows:
        tid = row['task_id']
        _rat, secret_target = repair_map[tid]
        kb_txt = row['kb_experience_text']
        assert 'Failed attempt pitfall:' in kb_txt
        assert 'Inkling repair rationale:' in kb_txt
        assert 'Verified repair action:' not in kb_txt
        assert secret_target not in kb_txt, f'Self-row {tid} leaked verbatim target {secret_target} into kb_experience_text!'
        assert row['target']['content'] == secret_target

    # 2. Cross-document transfer rows carry donor's concrete repair action & strict task_id/source_groups disjointness!
    t_rows = [json.loads(ln) for ln in (out_default / 'kb-transfer-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(t_rows) == 3
    by_target = {r['task_id']: r for r in t_rows}
    assert set(by_target.keys()) == {'doc_a', 'doc_a_sib', 'doc_b'}
    for target_tid, trow in by_target.items():
        donor_tid = trow['transfer_source_task_id']
        assert donor_tid != target_tid
        assert not (set(trow['source_groups']) & set(trow['transfer_source_groups']))
        assert trow['schema'] == mrf.KB_TRANSFER_SCHEMA
        assert trow['transfer_match_kind'] == 'same_site'
        assert trow['lesson_source_task_id'] == donor_tid
        # Donor's concrete repair strategy IS included, while target's own secret answer is NOT in kb_experience_text!
        _, donor_act = repair_map[donor_tid]
        _, target_act = repair_map[target_tid]
        assert f'Verified repair action: {donor_act}' in trow['kb_experience_text']
        assert target_act not in trow['kb_experience_text']
    # Specifically, doc_a and doc_a_sib share sg_shared so neither can donate to the other — both MUST receive doc_b!
    assert by_target['doc_a']['transfer_source_task_id'] == 'doc_b'
    assert by_target['doc_a_sib']['transfer_source_task_id'] == 'doc_b'
    assert by_target['doc_b']['transfer_source_task_id'] in ('doc_a', 'doc_a_sib')

    # 3. Opt-out include_repair_action_in_self_lesson=True (and CLI flag) restores self-row action text
    out_opt = tmp_path / 'self-action-optout'
    sum_opt = mrf.run_matched_repair_pipeline(
        [r_a],
        out_opt,
        local_runner=_local,
        inkling_repair_runner=_ink,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        include_repair_action_in_self_lesson=True,
    )
    assert sum_opt['include_repair_action_in_self_lesson'] is True
    priv_opt = json.loads((out_opt / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines()[0])
    assert 'Verified repair action: SECRET_TARGET_ACTION_ALPHA_999' in priv_opt['kb_experience_text']

    ns_default = mrf.parse_args(['--failed-rollouts', str(out_default / 'repair-episodes.jsonl'), '--out', str(tmp_path / 'cli1')])
    ns_opt = mrf.parse_args([
        '--failed-rollouts', str(out_default / 'repair-episodes.jsonl'), '--out', str(tmp_path / 'cli2'),
        '--include-repair-action-in-self-lesson', '--allow-synthetic-decision-scores',
    ])
    assert ns_default.include_repair_action_in_self_lesson is False
    assert ns_default.allow_synthetic_decision_scores is False
    assert ns_opt.include_repair_action_in_self_lesson is True
    assert ns_opt.allow_synthetic_decision_scores is True


def test_missing_decision_scores_fail_closed_and_synthetic_opt_in_marks_provenance(tmp_path: Path):
    """Fix 3B:
    1. _extract_archived_decision_replay returns score_provenance='archived_exact' when real scores exist,
       'missing_scores' with log_probs=None by default when scores are absent (NEVER fabricating [0, -20]!),
       and 'synthetic_label_only' only when allow_synthetic_decision_scores=True.
    2. ForkReplayProxy fails closed on /v1/natlang/score when prefix archived decision lacks real scores,
       and stamps score_provenance transparently on both exact and synthetic opt-in replays.
    3. run_matched_repair_pipeline fails closed into admission_by_replay_mode['skipped_missing_decision_scores']
       by default and marks score_provenance='synthetic_label_only' transparently across receipts when opted in.
    """
    import urllib.request
    from natlang_neuralese.data.decision_graph import DECISION_SYSTEM_PROMPT, decision_prompt

    dec_msgs = [
        {'role': 'system', 'content': DECISION_SYSTEM_PROMPT},
        {'role': 'user', 'content': 'Decide policy.'},
        {'role': 'user', 'content': decision_prompt(['"allow"', '"block"'])},
    ]
    turn_exact = {
        'messages': dec_msgs,
        'tools': [],
        'target': {'role': 'assistant', 'content': '"block"'},
        'decision': {'options': ['"allow"', '"block"'], 'log_probs': [-1.8, -0.2], 'chosen_index': 1, 'scored': True},
    }
    turn_missing = {
        'messages': dec_msgs,
        'tools': [],
        'target': {'role': 'assistant', 'content': '"block"'},
        'decision': {'options': ['"allow"', '"block"'], 'chosen_index': 1, 'scored': True},
    }

    # 1. _extract_archived_decision_replay provenance separation
    ex = mrf._extract_archived_decision_replay(turn_exact)
    assert ex is not None
    assert ex['score_provenance'] == 'archived_exact'
    assert ex['log_probs'] == pytest.approx([-1.8, -0.2])

    miss = mrf._extract_archived_decision_replay(turn_missing)
    assert miss is not None
    assert miss['score_provenance'] == 'missing_scores'
    assert miss['log_probs'] is None

    synth = mrf._extract_archived_decision_replay(turn_missing, allow_synthetic_decision_scores=True)
    assert synth is not None
    assert synth['score_provenance'] == 'synthetic_label_only'
    assert synth['log_probs'] == pytest.approx([-20.0, 0.0])

    # 2. ForkReplayProxy fails closed on missing scores by default; succeeds with synthetic_label_only when opted in
    fork_missing = mrf.ForkPoint(
        task_id='t_miss_dec',
        family='routing',
        source_groups=('grp_m',),
        source_ids=(),
        episode_key='ep_m',
        fork_turn_index=1,
        fork_reason='final_turn',
        prefix_turns=[turn_missing],
        fork_messages=[{'role': 'system', 'content': 'Root'}, {'role': 'user', 'content': 'Continue'}],
        fork_tools=[],
        failed_turn={'messages': [{'role': 'system', 'content': 'Root'}, {'role': 'user', 'content': 'Continue'}],
                     'target': {'role': 'assistant', 'content': 'wrong'}},
        failed_tail_turns=[],
        failed_outcome='semantic_mismatch',
        failed_error='wrong',
        seed=9,
        header='Continue',
        site='site_m',
        scope='group:routing',
        replay_mode='requires_decision_scoring',
    )

    def _fake_lfm(_payload):
        return {'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'ok'}, 'finish_reason': 'stop'}]}

    with mrf.ForkReplayProxy(fork_missing, arm='continue_local', lfm_chat_fn=_fake_lfm, enable_decision_replay=True) as p_strict:
        req = urllib.request.Request(
            f'{p_strict.base_url}/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"allow"', '"block"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=5.0) as r:
            body = json.loads(r.read().decode('utf-8'))
        assert 'error' in body['results'][0]
        assert body['results'][0]['score_provenance'] == 'missing_scores'
        assert p_strict.missing_decision_scores is True
        assert p_strict.prefix_replay_mismatch is True
        assert p_strict.prefix_replay_mismatches[0]['reason'] == 'missing_decision_scores'

    with mrf.ForkReplayProxy(
        fork_missing, arm='continue_local', lfm_chat_fn=_fake_lfm,
        enable_decision_replay=True, allow_synthetic_decision_scores=True,
    ) as p_opt:
        req = urllib.request.Request(
            f'{p_opt.base_url}/v1/natlang/score',
            data=json.dumps({'items': [{'messages': dec_msgs, 'continuations': ['"allow"', '"block"']}]}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=5.0) as r:
            body = json.loads(r.read().decode('utf-8'))
        assert body['results'][0]['log_probs'] == pytest.approx([-20.0, 0.0])
        assert body['results'][0]['score_provenance'] == 'synthetic_label_only'
        assert p_opt.missing_decision_scores is False
        assert p_opt.prefix_replay_mismatch is False
        assert p_opt.decision_replays[0]['score_provenance'] == 'synthetic_label_only'

    # 3. run_matched_repair_pipeline fails closed into skipped_missing_decision_scores by default
    r_exact = copy.deepcopy(_make_failed_rollout('t_dec_exact', 'routing', ['g_ex']))
    r_exact['turns'][0] = copy.deepcopy(turn_exact)
    r_miss = copy.deepcopy(_make_failed_rollout('t_dec_missing', 'routing', ['g_ms']))
    r_miss['turns'][0] = copy.deepcopy(turn_missing)

    def _local_pass_on_repair(fork, *, seed, kb_lesson=None, injected_repair_turn=None):
        if injected_repair_turn is not None:
            return mrf.ArmOutcome(arm='escalate_inkling', oracle_reward=1.0, passed=True, tokens=40, latency_ms=20.0)
        return mrf.ArmOutcome(arm='continue_local', oracle_reward=0.0, passed=False, tokens=40, latency_ms=20.0)

    def _ink_fix(fork, *, seed):
        return {'target': {'role': 'assistant', 'content': '<think>Fix route.</think>fixed'}, 'prompt_tokens': 10, 'completion_tokens': 5, 'latency_ms': 10.0}

    sum_strict = mrf.run_matched_repair_pipeline(
        [r_exact, r_miss],
        tmp_path / 'dec-strict',
        local_runner=_local_pass_on_repair,
        inkling_repair_runner=_ink_fix,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        enable_decision_replay=True,
    )
    assert sum_strict['allow_synthetic_decision_scores'] is False
    assert sum_strict['skipped_missing_decision_scores'] == 1
    assert sum_strict['admission_by_replay_mode']['decision_scoring'] == 1
    assert sum_strict['admission_by_replay_mode']['skipped_missing_decision_scores'] == 1
    assert sum_strict['decision_score_provenance_counts'] == {
        'archived_exact': 1,
        'synthetic_label_only': 0,
        'missing_scores': 1,
    }
    routing_strict = [json.loads(ln) for ln in (tmp_path / 'dec-strict' / 'routing-decision-rows.jsonl').read_text(encoding='utf-8').splitlines()]
    assert [r['task_id'] for r in routing_strict] == ['t_dec_exact']
    assert routing_strict[0]['score_provenance'] == 'archived_exact'

    # Opt-in allow_synthetic_decision_scores=True admits t_dec_missing AND transparently marks synthetic_label_only in receipts!
    sum_opt = mrf.run_matched_repair_pipeline(
        [r_exact, r_miss],
        tmp_path / 'dec-optin',
        local_runner=_local_pass_on_repair,
        inkling_repair_runner=_ink_fix,
        unsafe_skip_held_check=True,
        enrich_from_default_pools=False,
        enable_decision_replay=True,
        allow_synthetic_decision_scores=True,
    )
    assert sum_opt['allow_synthetic_decision_scores'] is True
    assert sum_opt['skipped_missing_decision_scores'] == 0
    assert sum_opt['admission_by_replay_mode']['decision_scoring'] == 2
    assert sum_opt['admission_by_replay_mode']['skipped_missing_decision_scores'] == 0
    assert sum_opt['decision_score_provenance_counts'] == {
        'archived_exact': 1,
        'synthetic_label_only': 1,
        'missing_scores': 0,
    }
    routing_opt = {
        r['task_id']: r for r in (json.loads(ln) for ln in (tmp_path / 'dec-optin' / 'routing-decision-rows.jsonl').read_text(encoding='utf-8').splitlines())
    }
    assert routing_opt['t_dec_exact']['score_provenance'] == 'archived_exact'
    assert routing_opt['t_dec_missing']['score_provenance'] == 'synthetic_label_only'
    priv_opt = {
        r['task_id']: r for r in (json.loads(ln) for ln in (tmp_path / 'dec-optin' / 'privileged-kb-rows.jsonl').read_text(encoding='utf-8').splitlines())
    }
    assert priv_opt['t_dec_missing']['counterfactual']['score_provenance'] == 'synthetic_label_only'



