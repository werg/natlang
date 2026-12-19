"""Tests for converting `natlang evolve` 4-channel exports into RL/OPSD/Architect/KB training streams."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'scripts' / 'neuralese_data'), str(REPO / 'scripts'), str(REPO / 'training' / 'neuralese')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from convert_evolve_streams import convert_evolve_exports  # noqa: E402
from tinker_segmented_distill import extract_segments_from_trajectory  # noqa: E402


def _sample_turn(inv_id: str, prompt_text: str, reply_text: str, *, with_exact_ids: bool = True) -> dict:
    sampling = (
        {
            'prompt': [{'kind': 'tokens', 'token_ids': [1, 10, 20], 'producing': [False, False, False]}],
            'samples': [
                {'index': 0, 'token_id': 30, 'logp': -0.2, 'input_role': 'ordinary', 'terminal': False, 'query_own_position': 3},
                {'index': 1, 'token_id': 31, 'logp': -0.1, 'input_role': 'ordinary', 'terminal': True, 'query_own_position': 4},
            ],
            'generated_inputs': [],
        }
        if with_exact_ids
        else None
    )
    return {
        'phase': 'action',
        'invocation_id': inv_id,
        'context': [{'role': 'user', 'content': prompt_text}],
        'tools_offered': [{'type': 'function', 'function': {'name': 'eval', 'parameters': {'type': 'object'}}}],
        'model_response': {
            'text': reply_text,
            'calls': [['eval', {'code': 'return { ok: true }'}]],
            **({'rl_sampling': sampling} if sampling else {}),
        },
        'assistant': {
            'content': reply_text,
            'reasoning': 'Inspect error and patch carefully.',
            'calls': [{'tool': 'eval', 'arguments': {'code': 'return { ok: true }'}, 'call_id': 'c0'}],
        },
    }


def test_convert_evolve_streams_all_four_channels_and_fail_closed_exclusions(tmp_path: Path):
    in_dir = tmp_path / 'in'
    out_dir = tmp_path / 'out'
    in_dir.mkdir()

    excl = tmp_path / 'exclusions.json'
    excl.write_text(json.dumps({'excludedIds': ['held-task-99', 'held-group-z']}), encoding='utf-8')

    exec_records = [
        # Initial failed attempt on trainable task
        {
            'schema': 'natlang.train.executor/v1',
            'timestamp': '2026-12-15T23:00:00Z',
            'domain': 'software-engineering',
            'taskId': 'task_00001',
            'taskFamily': 'system-administration',
            'sourceGroup': 'grp-a',
            'split': 'train',
            'attemptId': 'task_00001:a0',
            'attemptIndex': 0,
            'modelId': 'lfm-latest',
            'callId': 'call-exec-0',
            'mountedPackages': ['lang-python'],
            'mountedCapabilities': ['pytest'],
            'exercisedCapabilities': ['pytest'],
            'prompt': 'Fix square()',
            'passed': False,
            'reward': 0.0,
            'criticalFailure': False,
            'strongerModelAssisted': False,
            'compiledHit': False,
            'turns': 1,
            'tokens': 100,
            'milestones': [{'name': 'reproduce-failure', 'status': 'ok'}],
            'verifierSummary': 'AssertionError: 10 != 25',
            'trajectory': [_sample_turn('call-exec-0', 'Fix square', 'Trying addition')],
            'executionGraph': [{'kind': 'model_turn', 'node': 'call-exec-0#turn1', 'call_id': 'call-exec-0'}],
        },
        # Verified passing retry paired with initial failure
        {
            'schema': 'natlang.train.executor/v1',
            'timestamp': '2026-12-15T23:01:00Z',
            'domain': 'software-engineering',
            'taskId': 'task_00001',
            'taskFamily': 'system-administration',
            'sourceGroup': 'grp-a',
            'split': 'train',
            'attemptId': 'task_00001:a1',
            'attemptIndex': 1,
            'pairedWithAttemptId': 'task_00001:a0',
            'modelId': 'lfm-latest',
            'callId': 'call-exec-1',
            'mountedPackages': ['lang-python'],
            'mountedCapabilities': ['pytest'],
            'exercisedCapabilities': ['pytest'],
            'prompt': 'Fix square()',
            'passed': True,
            'reward': 1.0,
            'criticalFailure': False,
            'strongerModelAssisted': True,
            'compiledHit': False,
            'turns': 1,
            'tokens': 90,
            'milestones': [{'name': 'minimal-patch', 'status': 'ok'}],
            'verifierSummary': '1 passed',
            'trajectory': [_sample_turn('call-exec-1', 'Fix square', 'Multiply x * x')],
            'executionGraph': [{'kind': 'model_turn', 'node': 'call-exec-1#turn1', 'call_id': 'call-exec-1'}],
        },
        # Excluded holdout task must be dropped fail-closed!
        {
            'schema': 'natlang.train.executor/v1',
            'timestamp': '2026-12-15T23:02:00Z',
            'domain': 'software-engineering',
            'taskId': 'held-task-99',
            'sourceGroup': 'grp-b',
            'split': 'train',
            'attemptId': 'held-task-99:a0',
            'attemptIndex': 0,
            'passed': True,
            'reward': 1.0,
            'criticalFailure': False,
            'strongerModelAssisted': False,
            'compiledHit': False,
            'turns': 1,
            'tokens': 50,
            'milestones': [],
            'verifierSummary': 'ok',
            'trajectory': [_sample_turn('call-held', 'secret', 'secret')],
        },
    ]
    (in_dir / 'executor_trajectories.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in exec_records), encoding='utf-8'
    )

    arch_records = [
        {
            'schema': 'natlang.train.architect/v1',
            'timestamp': '2026-12-15T23:00:30Z',
            'domain': 'software-engineering',
            'taskId': 'task_00001',
            'taskFamily': 'system-administration',
            'sourceGroup': 'grp-a',
            'split': 'train',
            'attemptId': 'task_00001:arch:1',
            'failedAttemptId': 'task_00001:a0',
            'retryAttemptId': 'task_00001:a1',
            'architectModelId': 'gpt-6.3-astra',
            'usedStrongerModel': True,
            'callId': 'call-arch-1',
            'actionKind': 'shared_package_edit',
            'mountedPackages': ['lang-python'],
            'inputSummary': 'AssertionError: 10 != 25',
            'decisionSummary': 'Add arithmetic verification guidance to lang-python SKILL.md',
            'changedFiles': ['packages/lang-python/SKILL.md'],
            'fileDiffs': {'packages/lang-python/SKILL.md': '+Verify operators with unit assertions'},
            'sanityCheckRan': True,
            'admitted': True,
            'reason': 'admitted',
            'tokens': 250,
            'beforeScore': 0.0,
            'afterScore': 1.0,
            'criticalFailure': False,
            'trajectory': [_sample_turn('call-arch-1', 'Diagnose failed attempt', 'Updating SKILL.md', with_exact_ids=False)],
        }
    ]
    (in_dir / 'architect_trajectories.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in arch_records), encoding='utf-8'
    )

    kb_records = [
        {
            'schema': 'natlang.train.kb-curation/v1',
            'timestamp': '2026-12-15T23:01:30Z',
            'domain': 'software-engineering',
            'action': 'ADD',
            'scope': 'pkg:lang-python',
            'recordId': 'rec-1',
            'text': 'Run pytest on failing test before patching',
            'taskIds': ['task_00001'],
            'sourceGroups': ['grp-a'],
        },
        {
            'schema': 'natlang.train.kb-curation/v1',
            'timestamp': '2026-12-15T23:01:31Z',
            'domain': 'software-engineering',
            'action': 'ADD',
            'scope': 'pkg:lang-python',
            'recordId': 'rec-held',
            'text': 'Contaminated lesson',
            'taskIds': ['other'],
            'sourceGroups': ['held-group-z'],
        },
    ]
    (in_dir / 'kb_curation_episodes.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in kb_records), encoding='utf-8'
    )

    adapt_records = [
        {
            'schema': 'natlang.train.adaptation/v1',
            'timestamp': '2026-12-15T23:01:40Z',
            'domain': 'software-engineering',
            'taskId': 'task_00001',
            'sourceGroup': 'grp-a',
            'split': 'train',
            'beforeAttemptId': 'task_00001:a0',
            'afterAttemptId': 'task_00001:a1',
            'method': 'prompt_refactor',
            'targetComponent': 'packages/lang-python/SKILL.md',
            'beforePassed': False,
            'afterPassed': True,
            'beforeScore': 0.0,
            'afterScore': 1.0,
            'beforeCostTokens': 100,
            'afterCostTokens': 90,
            'admitted': True,
        }
    ]
    (in_dir / 'adaptation_episodes.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in adapt_records), encoding='utf-8'
    )

    summary = convert_evolve_exports(in_dir=in_dir, out_dir=out_dir, exclusions_path=excl)
    assert summary['dropped_excluded_or_non_train'] == 2
    assert summary['counts']['executor_rollouts'] == 2
    assert summary['counts']['executor_exact_id_turns'] == 2
    assert summary['counts']['opsd_twins'] == 1
    assert summary['counts']['paired_verified_repairs'] == 1
    assert summary['counts']['architect_distill_traces'] == 1
    assert summary['counts']['kb_curation_rows'] == 1
    assert summary['counts']['adaptation_meta_rows'] == 1

    # Verify OPSD invariant: failed attempt verified=False, paired retry verified=True, exact token IDs preserved!
    twin = json.loads((out_dir / 'opsd_twins.jsonl').read_text(encoding='utf-8').splitlines()[0])
    assert twin['answers_withheld'] is True
    assert twin['student_turns'][0]['verified'] is False
    assert twin['student_turns'][0]['prompt_token_ids'] == [1, 10, 20]
    assert twin['student_turns'][0]['completion_token_ids'] == [30, 31]
    assert twin['verified_retry_turns'][0]['verified'] is True

    # Verify Architect trace is directly consumable by tinker_segmented_distill.py!
    arch_ep = json.loads((out_dir / 'architect_distill_traces.jsonl').read_text(encoding='utf-8').splitlines()[0])
    segs = extract_segments_from_trajectory(arch_ep, min_val_score=0.5)
    assert len(segs) == 1
    assert segs[0].episode_val_score == 1.0
    assert segs[0].teacher_action['tool_calls'][0]['function']['name'] == 'eval'


def test_read_jsonl_preserves_unicode_line_separators(tmp_path: Path):
    in_dir = tmp_path / 'in'
    out_dir = tmp_path / 'out'
    in_dir.mkdir()
    rec = {
        'schema': 'natlang.train.executor/v1',
        'taskId': 'task-u2028',
        'sourceGroup': 'grp-u2028',
        'split': 'train',
        'attemptId': 'a0',
        'attemptIndex': 0,
        'passed': True,
        'reward': 1.0,
        'prompt': 'line1\u2028line2\u2029line3',
        'actions': [],
    }
    # Write literal U+2028/U+2029 inside JSON string (as Node.js JSON.stringify emits).
    (in_dir / 'executor_trajectories.jsonl').write_text(
        json.dumps(rec, ensure_ascii=False) + '\n', encoding='utf-8'
    )
    summary = convert_evolve_exports(in_dir=in_dir, out_dir=out_dir)
    assert summary['counts']['executor_rollouts'] == 1


def test_tinker_token_only_delta_compaction_roundtrip(tmp_path: Path):
    from natlang_neuralese.rl.task_rollouts import expand_captures

    base = list(range(10, 110))
    compact_traj = [
        {
            'phase': 'action',
            'invocation_id': 'inv-1',
            'context': [{'role': 'user', 'content': 'step 0'}],
            'tools_offered': [],
            'assistant': {'content': 'a0', 'calls': []},
            'model_response': {
                'rl_sampling': {
                    'schema': 'natlang.tinker-rl-capture/v1',
                    'prompt': [{'kind': 'tokens', 'token_ids': [*base, 900]}],
                    'samples': [{'token_id': 11, 'logprob': -0.2}],
                }
            },
        },
        {
            'phase': 'action',
            'invocation_id': 'inv-1',
            'context': [{'role': 'user', 'content': 'step 1'}],
            'tools_offered': [],
            'assistant': {'content': 'a1', 'calls': []},
            'model_response': {
                'rl_sampling': {
                    'schema': 'natlang.tinker-rl-capture/v1',
                    'prompt': [{'kind': 'tokens_delta', 'turn': 0, 'keep': 101, 'token_ids': [11, 901]}],
                    'samples': [{'token_id': 12, 'logprob': -0.3}],
                }
            },
        },
    ]
    expanded = expand_captures(compact_traj)
    assert expanded[0]['model_response']['rl_sampling']['prompt_ids'] == [*base, 900]
    assert expanded[1]['model_response']['rl_sampling']['prompt'][0] == {
        'kind': 'tokens',
        'token_ids': [*base, 900, 11, 901],
    }
    assert expanded[1]['model_response']['rl_sampling']['prompt_ids'] == [*base, 900, 11, 901]

    in_dir = tmp_path / 'in_delta'
    out_dir = tmp_path / 'out_delta'
    in_dir.mkdir()
    (in_dir / 'executor_trajectories.jsonl').write_text(
        json.dumps({
            'schema': 'natlang.train.executor/v1',
            'taskId': 'task-delta',
            'sourceGroup': 'grp-delta',
            'split': 'train',
            'attemptId': 'a0',
            'attemptIndex': 0,
            'passed': True,
            'reward': 1.0,
            'prompt': 'hi',
            'trajectory': compact_traj,
        }) + '\n',
        encoding='utf-8',
    )
    summary = convert_evolve_exports(in_dir=in_dir, out_dir=out_dir)
    assert summary['counts']['executor_exact_id_turns'] == 2
    row = json.loads((out_dir / 'executor_rollouts.jsonl').read_text(encoding='utf-8').splitlines()[0])
    assert row['turns'][1]['prompt_token_ids'] == [*base, 900, 11, 901]
    assert row['turns'][1]['completion_token_ids'] == [12]


def test_convert_evolve_streams_preserves_length_truncation_flat_ids_and_snake_case_exclusions():
    import convert_evolve_streams as ces

    assert ces._is_excluded({'split': 'train', 'task_id': 'held_1'}, {'held_1'}) is True
    assert ces._is_excluded({'split': 'train', 'source_group': 'held_sg'}, {'held_sg'}) is True
    assert ces._is_excluded({'split': 'confirm', 'task_id': 'ok'}, set()) is True
    assert ces._is_excluded({'split': 'train', 'task_id': 'ok'}, {'held_1'}) is False

    turns, exact = ces._build_rollout_turns(
        [
            {
                'phase': 'action',
                'context': [{'role': 'user', 'content': 'go'}],
                'tools_offered': [],
                'assistant': {'content': 'cut off', 'calls': []},
                'model_response': {
                    'finish_reason': 'length',
                    'rl_sampling': {'prompt_ids': [1, 2], 'completion_ids': [3, 4]},
                },
            }
        ],
        root_call_id='root1',
    )
    assert exact == 1
    assert turns[0]['truncated'] is True
    assert turns[0]['prompt_token_ids'] == [1, 2]
    assert turns[0]['completion_token_ids'] == [3, 4]
