"""Targeted CPU unit tests for:
  - Part 3: Header compression + operator replay imports on the same calls (`general_train_hook.py`, `operator_ablation.py`).
  - Part 4: Matched Failure->Repair Forking & 3-Way Routing Decision Head pipeline (`matched_repair_fork.py`).
"""
from __future__ import annotations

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
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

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

    uncomp, comp, counts = hook.partition_step_chains([chain_ok, chain_overlap], supports_imports=True)
    assert len(comp) == 1 and comp[0][0]['task'] == 't_imp_ok'
    assert len(uncomp) == 1 and uncomp[0]['task'] == 't_imp_ov'
    assert counts['compiled_with_imports'] == 1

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
