"""Unit tests for RL rollout context-budget alignment (Item 1) and RL decision-reasoning sample reduction (Item 2)."""
from __future__ import annotations

import collections
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'scripts/neuralese_data'), str(REPO / 'training/neuralese'), str(REPO)]

import grpo  # noqa: E402
from lower_rollout_turns import decision_reasoning_turns, decision_turns, episode_turns  # noqa: E402
from natlang_neuralese.rl import held_eval  # noqa: E402
from natlang_neuralese.rl.task_rollouts import rollout_turns  # noqa: E402
import scripts.run_bonsai_queue as queue_module  # noqa: E402


# ---- Item 1: --rollout-context-tokens alignment -----------------------------------------------------------------------

def test_rollout_context_tokens_auto_aligns_overrides_and_opts_out():
    parser = grpo.build_parser()

    # Default: '0' auto-aligns to --max-sequence-tokens (65536 default, or explicit 57344/49152)
    a_default = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c'])
    assert a_default.rollout_context_tokens == '0'
    assert grpo.resolve_rollout_context_tokens(a_default) == 65536

    a_57k = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c', '--max-sequence-tokens', '57344'])
    assert grpo.resolve_rollout_context_tokens(a_57k) == 57344

    # Never exceeds --context-tokens when --context-tokens is smaller than --max-sequence-tokens
    a_small_actor = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c',
                                       '--max-sequence-tokens', '65536', '--context-tokens', '32768'])
    assert grpo.resolve_rollout_context_tokens(a_small_actor) == 32768

    # Explicit positive override
    a_override = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c',
                                    '--max-sequence-tokens', '65536', '--rollout-context-tokens', '49152'])
    assert grpo.resolve_rollout_context_tokens(a_override) == 49152

    # Opt-out: 'actor' or negative restores full --context-tokens (131072)
    a_actor = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c',
                                 '--max-sequence-tokens', '57344', '--rollout-context-tokens', 'actor'])
    assert grpo.resolve_rollout_context_tokens(a_actor) == 131072
    a_neg = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c',
                               '--max-sequence-tokens', '57344', '--rollout-context-tokens', '-1'])
    assert grpo.resolve_rollout_context_tokens(a_neg) == 131072

    # Invalid values fail cleanly
    with pytest.raises(ValueError, match='--rollout-context-tokens'):
        grpo.resolve_rollout_context_tokens(SimpleNamespace(context_tokens=131072, max_sequence_tokens=65536,
                                                            rollout_context_tokens='bogus'))
    with pytest.raises(ValueError, match='>= 1024'):
        grpo.resolve_rollout_context_tokens(SimpleNamespace(context_tokens=131072, max_sequence_tokens=65536,
                                                            rollout_context_tokens='512'))

    # Standalone held_eval context budget stays untouched at full actor window
    assert held_eval.CONTEXT_TOKENS == 131072


# ---- Item 2: --rl-decision-reasoning-samples & confidence preservation ------------------------------------------------

def _task_row(task_id: str, files: dict[str, str]) -> dict:
    root = next(iter(files))
    return {
        'version': 'natlang.program/2',
        'id': task_id,
        'kind': 'lambda_source',
        'split': 'train',
        'source_ids': [task_id],
        'source_groups': [f'group:{task_id}'],
        'source_revisions': ['rev1'],
        'semantics': {'root': root, 'files': files, 'inputs': {'x': 'hello'}, 'expected': 'a', 'oracle': 'exact'},
    }


def test_task_uses_decision_confidence_distinguishes_value_only_from_confidence_gated_programs():
    direct_row = _task_row('direct-1', {
        'root.nl': '---\nargs: { x: string }\nreturns: "a" | "b"\nreadout: decision\n---\nPick a or b.\n',
    })
    value_only_decide = _task_row('decide-value-only', {
        'root.nl': '---\nargs: { x: string }\nreturns: string\n---\nconst d = await decide(pick, x); return d.value;\n',
        'root/pick.nl': '---\nargs: { x: string }\nreturns: "a" | "b"\nreadout: decision\n---\nPick.\n',
    })
    conf_floored = _task_row('auth:confidence-floored-routing:w409-p1a-fraud-alerts:test', {
        'settle_alerts.nl': (
            '---\nargs: { alerts: any[] }\nreturns: any\n---\n'
            'const d = await decide(disposition, alert);\n'
            'if (d.confidence >= floors[d.value]) return d.value;\n'
        ),
        'settle_alerts/disposition.nl': '---\nargs: { alert: any }\nreturns: "release" | "block"\nreadout: decision\n---\nDecide.\n',
    })
    probs_reader = _task_row('probs-1', {
        'root.nl': '---\nargs: { x: string }\nreturns: number\n---\nconst d = await decide(pick, x); return d.probabilities[0].probability;\n',
    })
    destructured = _task_row('destruct-1', {
        'root.nl': '---\nargs: { x: string }\nreturns: string\n---\nconst { value, confidence } = await decide(pick, x); return confidence > 0.8 ? value : "other";\n',
    })
    escalate_std = _task_row('esc-1', {
        'root.nl': '---\nargs: { x: string }\nreturns: string\n---\nreturn (await escalate(pick, { to: "teacher", floor: 0.8 })(x)).value;\n',
    })
    sem_filter = _task_row('sf-1', {
        'root.nl': '---\nargs: { items: string[] }\nreturns: string[]\n---\nreturn await semanticFilter(items, "valid");\n',
    })

    assert grpo.task_uses_decision_confidence(direct_row) is False
    assert grpo.task_uses_decision_confidence(value_only_decide) is False
    assert grpo.task_uses_decision_confidence(conf_floored) is True
    assert grpo.task_uses_decision_confidence(probs_reader) is True
    assert grpo.task_uses_decision_confidence(destructured) is True
    assert grpo.task_uses_decision_confidence(escalate_std) is True
    assert grpo.task_uses_decision_confidence(sem_filter) is True

    parser = grpo.build_parser()
    a_default = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c'])
    assert a_default.rl_decision_reasoning_samples == '1'
    assert grpo.resolve_rl_decision_samples(a_default, direct_row) == 1
    assert grpo.resolve_rl_decision_samples(a_default, value_only_decide) == 1
    assert grpo.resolve_rl_decision_samples(a_default, conf_floored) is None   # preserves runtime default 4
    assert grpo.resolve_rl_decision_samples(a_default, probs_reader) is None
    assert grpo.resolve_rl_decision_samples(a_default, escalate_std) is None

    # Opt-out back to runtime default (4) everywhere
    a_optout = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c', '--rl-decision-reasoning-samples', 'default'])
    assert grpo.resolve_rl_decision_samples(a_optout, direct_row) is None
    assert grpo.resolve_rl_decision_samples(a_optout, conf_floored) is None
    a_neg = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c', '--rl-decision-reasoning-samples', '-1'])
    assert grpo.resolve_rl_decision_samples(a_neg, direct_row) is None

    # Explicit numeric overrides
    a_zero = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c', '--rl-decision-reasoning-samples', '0'])
    assert grpo.resolve_rl_decision_samples(a_zero, direct_row) == 0
    a_four = parser.parse_args(['train', '--work', 'w', '--checkpoint', 'c', '--rl-decision-reasoning-samples', '4'])
    assert grpo.resolve_rl_decision_samples(a_four, direct_row) == 4

    with pytest.raises(ValueError, match='--rl-decision-reasoning-samples'):
        grpo.resolve_rl_decision_samples(SimpleNamespace(rl_decision_reasoning_samples='bogus'), direct_row)


def test_collector_new_group_sets_aligned_context_and_decision_samples(tmp_path):
    ordinary_row = _task_row('ord-1', {
        'root.nl': '---\nargs: { x: string }\nreturns: "a" | "b"\nreadout: decision\n---\nPick a or b.\n',
    })
    conf_row = _task_row('auth:confidence-floored-routing:case-1', {
        'root.nl': (
            '---\nargs: { x: string }\nreturns: string\n---\n'
            'const d = await decide(pick, x); return d.confidence >= 0.8 ? d.value : "escalate";\n'
        ),
        'root/pick.nl': '---\nargs: { x: string }\nreturns: "a" | "b"\nreadout: decision\n---\nPick.\n',
    })

    def make_collector(rows, **overrides):
        c = grpo.Collector.__new__(grpo.Collector)
        cfg = {
            'actor': 'http://127.0.0.1:9999',
            'context_tokens': 131072,
            'max_sequence_tokens': 57344,
            'rollout_context_tokens': '0',
            'rl_decision_reasoning_samples': '1',
            'memetic_share': 0.0,
            'neuralese_variant_share': 0.0,
            'max_model_requests': 40,
            'memetic_model_requests': 40,
            'group': 2,
            'memetic_group': 2,
            'case_seconds': 600,
            'max_turns': 128,
            'seed_base': 1000,
            **overrides,
        }
        c.args = SimpleNamespace(**cfg)
        c.work = tmp_path / ('work-' + str(overrides.get('rollout_context_tokens', '0')) + '-' + str(overrides.get('rl_decision_reasoning_samples', '1')))
        c.work.mkdir(parents=True, exist_ok=True)
        c.memetic_rows = []
        c.variants = {}
        c.next_group = 0
        c.policy_sha = 'a' * 64
        c.groups = {}
        c.pending = collections.deque()
        c.outstanding = 0
        it = iter(rows)
        c._pick = lambda: next(it)
        c._wave = lambda _tid, _n: None
        return c

    # Default: aligned context (57344), ordinary task gets decision_samples=1, confidence task omits decision_samples
    c = make_collector([ordinary_row, conf_row])
    c._new_group()
    c._new_group()
    g0_entries = [json.loads(line) for line in (c.work / 'groups/g000000/queue.jsonl').read_text().splitlines() if line.strip()]
    g1_entries = [json.loads(line) for line in (c.work / 'groups/g000001/queue.jsonl').read_text().splitlines() if line.strip()]
    assert len(g0_entries) == 2 and all(e['context_tokens'] == 57344 for e in g0_entries)
    assert all(e['decision_samples'] == 1 for e in g0_entries)
    assert len(g1_entries) == 2 and all(e['context_tokens'] == 57344 for e in g1_entries)
    assert all('decision_samples' not in e for e in g1_entries)

    # Opt-out: rollout_context_tokens='actor' restores 131072; rl_decision_reasoning_samples='default' omits decision_samples
    c_opt = make_collector([ordinary_row], rollout_context_tokens='actor', rl_decision_reasoning_samples='default')
    c_opt._new_group()
    opt_entries = [json.loads(line) for line in (c_opt.work / 'groups/g000000/queue.jsonl').read_text().splitlines() if line.strip()]
    assert all(e['context_tokens'] == 131072 for e in opt_entries)
    assert all('decision_samples' not in e for e in opt_entries)


def test_single_sample_reasoned_decision_lowers_with_zero_discarded_non_action_calls():
    close_id = 99
    prompt = [1, 2, 3]
    sampled = [10, 11, close_id, 40]
    reasoning_capture = {
        'schema': 'natlang.native-rl-sampling/2',
        'policy': {'checkpoint_sha256': 'p'},
        'actor_export': {'sha256': 'e'},
        'finish_reason': 'stop',
        'prompt': [{'kind': 'tokens', 'token_ids': prompt, 'producing': [False] * len(prompt)}],
        'sampling_law': {'temperature': 1, 'top_p': 0.95, 'probabilities': 'post-temperature-untruncated'},
        'samples': [{'index': i, 'token_id': t, 'logp': -0.2, 'input_role': 'ordinary', 'terminal': False,
                     'query_own_position': len(prompt) + i} for i, t in enumerate(sampled)],
        'generated_inputs': [{'sample_index': i, 'token_id': t, 'input_role': 'ordinary'} for i, t in enumerate(sampled)],
    }
    scored_prompt = prompt + [10, 11, close_id]
    decision_capture = {
        'schema': 'natlang.native-decision-capture/1',
        'policy': {'checkpoint_sha256': 'p'},
        'actor_export': {'sha256': 'e'},
        'prompt': [{'kind': 'tokens', 'token_ids': scored_prompt, 'producing': [False] * len(scored_prompt)}],
        'continuations': [[50], [51]],
        'decision_sample': {'schema': 'natlang.decision-sample/1', 'log_probs': [-0.1, -2.0], 'chosen': 0,
                            'temperature': 1.0, 'seed': 42},
    }
    trajectory = {'trajectory': [
        {'phase': 'decision_reasoning', 'invocation_id': 'c1', 'context': [],
         'decision_reasoning': {'index': 0, 'samples': 1},
         'assistant': {'content': '"a"', 'reasoning': 'because a', 'calls': []},
         'model_response': {'calls': [], 'raw_calls': [], 'rl_sampling': reasoning_capture}},
        {'phase': 'action', 'invocation_id': 'c1', 'context': [], 'tools_offered': [],
         'decision_reasoning': {'index': 0, 'samples': 1, 'action': True},
         'assistant': {'content': '"a"', 'reasoning': 'because a', 'calls': []},
         'model_response': {'calls': [], 'raw_calls': [], 'text': '"a"', 'rl_sampling': decision_capture}},
    ]}
    turns = rollout_turns(trajectory)
    assert len(turns) == 1
    assert turns[0]['decision_reasoning']['samples'] == 1 and turns[0]['decision_reasoning']['action'] is True
    stats = collections.Counter()
    ep = episode_turns({'turns': turns}, stats)
    dr = decision_reasoning_turns({'turns': turns}, stats, think_close=close_id)
    dt = decision_turns({'turns': turns}, stats)
    assert ep == []
    assert stats['decision_calls'] == 1
    assert stats['decision_reasoning_non_action_calls'] == 0
    assert len(dr) == 1 and dr[0]['sample'].tolist() == [10, 11, close_id]
    assert len(dt) == 1 and dt[0]['chosen'] == 0


def test_run_bonsai_queue_validates_and_forwards_context_tokens_and_decision_samples(tmp_path, monkeypatch):
    monkeypatch.setenv('NATLANG_COLLECTOR_SHARED', '0')
    source = tmp_path / 'source.ir.jsonl'
    source.write_text(json.dumps({
        'version': 'natlang.program/2', 'id': 'case-0', 'kind': 'lambda_source',
        'source_layout': {'root': 'case-0.nl', 'subfunctions': {}},
        'semantics': {'root': 'case-0.nl', 'files': {'case-0.nl': 'export default (0)'}},
    }) + '\n')

    # Invalid decision_samples rejected before launching any child
    bad_queue = tmp_path / 'bad.queue.jsonl'
    bad_entry = {
        'key': 'bad', 'source': str(source), 'jobs': str(tmp_path / 'jobs'),
        'output': str(tmp_path / 'out.jsonl'), 'index': 0, 'count': 1, 'seed': 1,
        'log': str(tmp_path / 'bad.log'), 'max_turns': 20, 'decision_samples': -1,
    }
    bad_queue.write_text(json.dumps(bad_entry) + '\n')
    with pytest.raises(ValueError, match='decision_samples must be a nonnegative integer'):
        queue_module.run_queue(bad_queue, tmp_path / 'bad.journal.jsonl', REPO / 'ts-host', seconds=60, model_id='m',
                               server='http://127.0.0.1:9999', chat_completions_url='http://127.0.0.1:9999/v1/chat/completions')

    # Valid entry forwards --context-tokens and --decision-samples
    good_queue = tmp_path / 'good.queue.jsonl'
    good_entry = {
        'key': 'good', 'source': str(source), 'jobs': str(tmp_path / 'jobs-good'),
        'output': str(tmp_path / 'out-good.jsonl'), 'index': 0, 'count': 1, 'seed': 1,
        'log': str(tmp_path / 'good.log'), 'max_turns': 20,
        'context_tokens': 57344, 'decision_samples': 1,
    }
    good_queue.write_text(json.dumps(good_entry) + '\n')
    seen_commands = []
    real_popen = queue_module.subprocess.Popen

    class DoneProc:
        returncode = 0
        pid = 12345
        def poll(self): return 0
        def wait(self, timeout=None): return 0

    def fake_popen(cmd, *args, **kwargs):
        if '--input-type=module' in cmd:
            return real_popen(cmd, *args, **kwargs)
        seen_commands.append(list(cmd))
        return DoneProc()

    monkeypatch.setattr(queue_module.subprocess, 'Popen', fake_popen)
    queue_module.run_queue(good_queue, tmp_path / 'good.journal.jsonl', REPO / 'ts-host', seconds=60, model_id='m',
                           server='http://127.0.0.1:9999',
                           chat_completions_url='http://127.0.0.1:9999/v1/chat/completions',
                           neuralese_server=True)
    assert len(seen_commands) == 1
    cmd = seen_commands[0]
    assert cmd[cmd.index('--context-tokens') + 1] == '57344'
    assert cmd[cmd.index('--decision-samples') + 1] == '1'
