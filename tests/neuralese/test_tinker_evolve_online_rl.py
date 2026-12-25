"""Unit tests for live online Docker `evolve_swe` RL support in `scripts/neuralese_data/tinker_rl_loop.py`."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
import urllib.request

import pytest
import tinker

REPO = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO / 'scripts' / 'neuralese_data'
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts'), str(SCRIPTS_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import natlang_neuralese.rl.tinker_rubrics as tr  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    DEFAULT_RUBRIC_MIX,
    TrajectoryRecorder,
    classify_task_rubric,
    parse_rubric_mix,
    score_episode_by_rubric,
    score_evolve_swe_rubric,
)
import tinker_natlang as tn  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402


class _FakeFuture:
    def __init__(self, value):
        self._value = value

    def result(self):
        return self._value


def _make_evolve_task(
    tid: str,
    tmp_path: Path,
    *,
    split: str = 'train',
    source_group: str | None = None,
    task_family: str = 'system-administration',
) -> dict:
    ws = tmp_path / 'ws' / tid
    ver = tmp_path / 'ver' / tid
    ws.mkdir(parents=True, exist_ok=True)
    ver.mkdir(parents=True, exist_ok=True)
    return {
        'id': tid,
        'domain': 'software-engineering',
        'taskFamily': task_family,
        'sourceGroup': source_group or f'src:{tid}',
        'split': split,
        'prompt': f'Fix task {tid} in /app/task_file.',
        'sourceDir': str(ws),
        'verifierDir': str(ver),
        'verifierCommand': 'pytest -q /verifier/test_outputs.py',
        'sandbox': 'docker',
        'dockerImage': 'natlang-swe-py312:v4',
        'containerWorkdir': '/app',
        'tags': ['linux', 'shell'],
    }


def _make_fake_proxy(port: int = 43210, model_label: str = 'tinker://inkling-step-001'):
    """Lightweight stub matching TinkerSamplingProxy's episode capture API without opening a socket."""

    class _StubProxy:
        def __init__(self):
            self.port = port
            self._model_label = model_label
            self._captures: dict[str, list[dict]] = {}
            self.configured: list[str] = []

        def configure_episode(
            self,
            episode_key: str,
            *,
            delegate_children: bool = False,
            explicit_child_only: bool = False,
        ) -> None:
            self.configured.append(episode_key)
            self._captures.setdefault(episode_key, [])

        def get_sampling_client(self):
            return object(), self._model_label

        def episode_server_root(self, episode_key: str) -> str:
            return f'http://127.0.0.1:{self.port}/ep/{episode_key}'

        def episode_url(self, episode_key: str) -> str:
            return f'http://127.0.0.1:{self.port}/ep/{episode_key}/v1/chat/completions'

        def inject_capture(self, episode_key: str, turn: dict) -> None:
            self._captures.setdefault(episode_key, []).append(turn)

        def pop_episode_captures(self, episode_key: str):
            return self._captures.pop(episode_key, []), []

    return _StubProxy()


def test_default_rubric_mix_parse_classify_score_and_partition(tmp_path: Path):
    # Default mix keeps evolve_swe at weight 0.0 so existing runs are 100% unaffected.
    assert DEFAULT_RUBRIC_MIX['evolve_swe'] == 0.0
    assert DEFAULT_RUBRIC_MIX['natlang_grpo'] == 1.0
    assert parse_rubric_mix(None) == {}
    assert set(parse_rubric_mix('all').keys()) == {
        'repo_swe', 'program_authoring', 'delegation_steering', 'counterfactual_lift',
    }

    # Explicit evolve_swe mix and aliases normalize cleanly.
    mix = parse_rubric_mix('evolve_swe=0.5,natlang_grpo=0.3,repo_swe=0.2')
    assert mix == pytest.approx({'evolve_swe': 0.5, 'natlang_grpo': 0.3, 'repo_swe': 0.2})
    assert parse_rubric_mix('evolve=1,terminal_lego=1') == pytest.approx({'evolve_swe': 1.0})

    # Classification detects DomainTaskSpec rows automatically.
    raw_ev = _make_evolve_task('task_00001', tmp_path)
    assert classify_task_rubric(raw_ev) == 'evolve_swe'
    assert classify_task_rubric({'id': 't1', 'rubric_kind': 'evolve_swe'}) == 'evolve_swe'

    # Rubric scoring invariants.
    s_pass = score_evolve_swe_rubric(passed=True, raw_reward=1.0, model_calls=5, call_budget=20)
    assert s_pass.family == 'evolve_swe' and s_pass.passed and not s_pass.timed_out
    assert s_pass.reward == pytest.approx(1.0 + 0.05 * 0.75)

    s_to = score_evolve_swe_rubric(passed=True, raw_reward=1.0, timed_out=True)
    assert s_to.reward == 0.0 and not s_to.passed and s_to.timed_out

    s_crit = score_evolve_swe_rubric(passed=True, raw_reward=1.0, critical_failure=True)
    assert s_crit.reward == 0.0 and not s_crit.passed

    s_part = score_evolve_swe_rubric(passed=False, raw_reward=0.85, reward_mode='bounded-graded', max_partial_credit=0.4)
    assert not s_part.passed and s_part.reward == pytest.approx(0.4)

    s_bin = score_evolve_swe_rubric(passed=False, raw_reward=0.85, reward_mode='binary')
    assert not s_bin.passed and s_bin.reward == 0.0

    _, dispatched = score_episode_by_rubric(
        'evolve_swe',
        scored_row={'outcome': 'task_success', 'reward': {'quality': 1.0, 'graded': 1.0}},
        model_calls=10,
        call_budget=20,
    )
    assert dispatched.family == 'evolve_swe' and dispatched.passed and dispatched.reward == pytest.approx(1.025)

    # Partitioning keeps evolve_swe out of natlang_grpo so evolve specs never hit task_rollouts.
    base_tasks = [{'id': 'grpo_1', 'family': 'math'}, {'id': 'swe_1', 'family': 'repo_swe_bugfix'}, raw_ev]
    buckets = trl.partition_tasks_by_rubric(base_tasks, evolve_tasks=[{'id': 'ev_extra', 'rubric_kind': 'evolve_swe'}])
    ev_ids = {r['id'] for r in buckets['evolve_swe']}
    grpo_ids = {r['id'] for r in buckets['natlang_grpo']}
    assert ev_ids == {'ev_extra', 'task_00001'}
    assert 'task_00001' not in grpo_ids
    assert 'ev_extra' not in grpo_ids
    assert 'grpo_1' in grpo_ids


def test_load_evolve_tasks_json_jsonl_and_held_v2_v3_v4_exclusions(tmp_path: Path):
    # Write a tasks.json (Terminal-Lego format) + a cases.jsonl containing held-v2, held-v3, held-v4,
    # domain-excluded, sanity, holdout, duplicate, and clean train tasks.
    t_ok_1 = _make_evolve_task('task_clean_1', tmp_path, split='train', source_group='sg_clean_1')
    t_held_v2 = _make_evolve_task('held_v2_task', tmp_path, split='train', source_group='sg_ok')
    t_held_v3_sg = _make_evolve_task('task_v3_alias', tmp_path, split='train', source_group='held_v3_group')
    t_held_v4_fam = _make_evolve_task('task_v4_fam', tmp_path, split='train', task_family='held_v4_family')
    t_domain_excl = _make_evolve_task('task_dom_excl', tmp_path, split='train')
    t_holdout_split = _make_evolve_task('task_holdout_split', tmp_path, split='holdout')
    t_sanity_split = _make_evolve_task('task_sanity_split', tmp_path, split='sanity')

    tasks_json = tmp_path / 'tasks.json'
    tasks_json.write_text(
        json.dumps([t_ok_1, t_held_v2, t_held_v3_sg, t_held_v4_fam, t_domain_excl, t_holdout_split, t_sanity_split]),
        encoding='utf-8',
    )

    t_ok_2 = _make_evolve_task('task_clean_2', tmp_path, split='train', source_group='sg_clean_2')
    t_dup = _make_evolve_task('task_clean_1', tmp_path, split='train', source_group='sg_clean_1')
    t_test_split = _make_evolve_task('task_test_split', tmp_path, split='test')
    cases_jsonl = tmp_path / 'cases.jsonl'
    cases_jsonl.write_text(
        '\n'.join(json.dumps(x) for x in [t_ok_2, t_dup, t_test_split]) + '\n',
        encoding='utf-8',
    )

    excl_file = tmp_path / 'exclusions.json'
    excl_file.write_text(json.dumps({'excludedIds': ['task_dom_excl']}), encoding='utf-8')

    held_ids = frozenset({'held_v2_task', 'held_v3_group', 'held_v4_family'})
    loaded = trl.load_evolve_tasks(
        [tasks_json, cases_jsonl],
        excluded=held_ids,
        extra_exclusions_path=excl_file,
        domain='domains/software-engineering',
        image='natlang-swe-py312:v4',
        seed=7,
    )
    assert {r['id'] for r in loaded} == {'task_clean_1', 'task_clean_2'}
    for r in loaded:
        assert r['rubric_kind'] == 'evolve_swe'
        assert r['evolve_spec']['split'] == 'train'
        assert r['evolve_spec']['dockerImage'] == 'natlang-swe-py312:v4'
        assert r['id'] in r['source_groups']


def test_scheduler_evolve_swe_alongside_other_rubrics_and_strict_max_epochs_resume(tmp_path: Path):
    ev_tasks = [_make_evolve_task(f'ev_{i}', tmp_path) for i in range(3)]
    for t in ev_tasks:
        t['rubric_kind'] = 'evolve_swe'
    grpo_tasks = [{'id': f'grpo_{i}', 'family': 'math'} for i in range(4)]
    swe_tasks = [{'id': f'swe_{i}', 'family': 'repo_swe_fix', 'rubric_kind': 'repo_swe'} for i in range(4)]

    buckets = trl.partition_tasks_by_rubric(grpo_tasks, swe_tasks=swe_tasks, evolve_tasks=ev_tasks)
    mix = parse_rubric_mix('evolve_swe=0.5,natlang_grpo=0.25,repo_swe=0.25')
    sched = trl.RubricBatchScheduler(
        buckets,
        mix,
        seed=17,
        cognitive_contrast_share=0.0,
        bucket_max_epochs={'evolve_swe': 2},
    )

    # Run 12 steps of 4 tasks (48 total draws): evolve_swe MUST stop at strictly 3 tasks * 2 epochs = 6 draws,
    # while natlang_grpo and repo_swe keep filling batches cleanly!
    evolve_counts: dict[str, int] = {}
    other_draws = 0
    for _ in range(12):
        batch = sched.next_batch(4)
        assert len(batch) == 4
        for kind, row in batch:
            if kind == 'evolve_swe':
                evolve_counts[row['id']] = evolve_counts.get(row['id'], 0) + 1
            else:
                other_draws += 1

    assert sum(evolve_counts.values()) == 6
    assert evolve_counts == {'ev_0': 2, 'ev_1': 2, 'ev_2': 2}
    assert other_draws == 42
    assert sched.bucket_exhausted('evolve_swe')
    assert sched.remaining_draws('evolve_swe') == 0

    # Pure evolve_swe mode + exact resume persistence across restart:
    pure_sched = trl.RubricBatchScheduler(
        {'evolve_swe': ev_tasks},
        {'evolve_swe': 1.0},
        seed=23,
        bucket_max_epochs={'evolve_swe': 2},
    )
    b1 = pure_sched.next_batch(4)
    assert len(b1) == 4
    assert pure_sched.remaining_draws('evolve_swe') == 2
    saved = pure_sched.state_dict(step=1)
    assert saved['schema'] == 'natlang.tinker-scheduler-state/1'
    assert saved['bucket_max_epochs'] == {'evolve_swe': 2}
    assert sum(saved['task_visits']['evolve_swe'].values()) == 4

    # Restart into a brand-new scheduler and load saved state -> MUST draw only 2 more, then []!
    resumed = trl.RubricBatchScheduler(
        {'evolve_swe': ev_tasks},
        {'evolve_swe': 1.0},
        seed=23,
        bucket_max_epochs={'evolve_swe': 2},
    )
    assert resumed.load_state_dict(saved) == 1
    assert resumed.remaining_draws('evolve_swe') == 2
    b2 = resumed.next_batch(4)
    assert len(b2) == 2
    assert resumed.bucket_exhausted('evolve_swe')
    assert resumed.next_batch(4) == []
    # Every task seen strictly twice across b1 + b2.
    seen = {}
    for _, row in b1 + b2:
        seen[row['id']] = seen.get(row['id'], 0) + 1
    assert seen == {'ev_0': 2, 'ev_1': 2, 'ev_2': 2}


def test_run_evolve_swe_group_exact_ids_grpo_datums_zero_spread_and_opsd_twins(tmp_path: Path):
    domain_dir = tmp_path / 'domains' / 'software-engineering'
    (domain_dir / '.natlang').mkdir(parents=True, exist_ok=True)
    (domain_dir / 'SKILL.md').write_text('# SWE skill\n', encoding='utf-8')
    (domain_dir / '.natlang' / 'exclusions.json').write_text(
        json.dumps({'excludedIds': ['domain_secret_held']}), encoding='utf-8',
    )

    task_raw = _make_evolve_task('task_lego_001', tmp_path, split='train', source_group='sg_lego_001')
    task_row = {
        **task_raw,
        'rubric_kind': 'evolve_swe',
        'family': task_raw['taskFamily'],
        'source_groups': ['sg_lego_001', 'task_lego_001'],
        'evolve_spec': task_raw,
    }
    proxy = _make_fake_proxy(port=45555, model_label='tinker://inkling-step-010')
    invoked_calls: list[tuple[list[str], dict[str, str]]] = []

    def _make_mock_runner(attempt_outcomes: dict[str, tuple[bool, float, str]]):
        def _fake_run(cmd, *, cwd=None, env=None, capture_output=True, text=True, timeout=None):
            invoked_calls.append((list(cmd), dict(env or {})))
            out_dir = Path(cmd[cmd.index('--out') + 1])
            out_dir.mkdir(parents=True, exist_ok=True)
            ekey = out_dir.parent.name  # e.g. evolve-s00
            passed, reward, vsummary = attempt_outcomes[ekey]
            # Turn 0 full prompt + Turn 1 tokens_delta prompt compaction (matching ts-host compactCaptures!)
            turn0 = {
                'invocation_id': f'call_{ekey}',
                'phase': 'action',
                'context': [{'role': 'user', 'content': 'Fix script permissions.'}],
                'tools_offered': [{'type': 'function', 'function': {'name': 'bash'}}],
                'assistant': {'content': '', 'calls': [{'tool': 'bash', 'arguments': {'command': 'chmod +x run.sh'}}]},
                'model_response': {
                    'finish_reason': 'tool_calls',
                    'rl_sampling': {
                        'schema': 'natlang.tinker-rl-capture/v1',
                        'prompt': [{'kind': 'tokens', 'token_ids': [10, 11, 12, 13]}],
                        'completion_ids': [20, 21, 22],
                        'sampling_logprobs': [-0.3, -0.4, -0.2],
                        'samples': [
                            {'token_id': 20, 'logprob': -0.3},
                            {'token_id': 21, 'logprob': -0.4},
                            {'token_id': 22, 'logprob': -0.2},
                        ],
                    },
                },
            }
            turn1 = {
                'invocation_id': f'call_{ekey}',
                'phase': 'action',
                'context': [
                    {'role': 'user', 'content': 'Fix script permissions.'},
                    {'role': 'assistant', 'content': 'ran chmod'},
                ],
                'tools_offered': [],
                'assistant': {'content': 'Done.'},
                'model_response': {
                    'finish_reason': 'stop',
                    'rl_sampling': {
                        'schema': 'natlang.tinker-rl-capture/v1',
                        'prompt': [{'kind': 'tokens_delta', 'turn': 0, 'keep': 3, 'token_ids': [14, 15]}],
                        'completion_ids': [30, 31],
                        'sampling_logprobs': [-0.15, -0.25],
                    },
                },
            }
            rec = {
                'schema': 'natlang.train.executor/v1',
                'domain': 'software-engineering',
                'taskId': 'task_lego_001',
                'taskFamily': 'system-administration',
                'sourceGroup': 'sg_lego_001',
                'split': 'train',
                'attemptId': f'task_lego_001:a0:{ekey}',
                'attemptIndex': 0,
                'callId': f'call_{ekey}',
                'passed': passed,
                'reward': reward,
                'criticalFailure': False,
                'turns': 2,
                'tokens': 50,
                'milestones': [{'name': 'edited_script', 'status': 'reached'}],
                'verifierSummary': vsummary,
                'workspaceDiff': 'diff --git a/run.sh b/run.sh',
                'trajectory': [turn0, turn1],
                'executionGraph': [],
                'provenance': {'dockerImage': 'natlang-swe-py312:v4'},
            }
            (out_dir / 'executor_trajectories.jsonl').write_text(json.dumps(rec) + '\n', encoding='utf-8')
            return SimpleNamespace(returncode=0, stdout=json.dumps({'passed': int(passed), 'total': 1}), stderr='')
        return _fake_run

    # 1. Mixed group: 2 passing + 2 failing -> positive & negative GRPO advantages + OPSD twins!
    work_dir = tmp_path / 'work_mixed'
    grpo_turns, episodes = trl.run_evolve_swe_group(
        task_row,
        group_id='s0001-t00',
        group_size=4,
        work_dir=work_dir,
        proxy=proxy,
        evolve_domain=domain_dir,
        evolve_image='natlang-swe-py312:v4',
        evolve_max_seconds=240,
        excluded=frozenset({'held_global_1'}),
        temperature=0.8,
        max_workers=2,
        reward_mode='bounded-graded',
        concise_pass_bonus=0.05,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_make_mock_runner({
            'evolve-s00': (True, 1.0, '2 passed in 0.1s'),
            'evolve-s01': (True, 1.0, '2 passed in 0.1s'),
            'evolve-s02': (False, 0.25, 'FAILED test_perm: expected_answer mismatch'),
            'evolve-s03': (False, 0.0, 'FAILED test_exit: rc=1'),
        }),
    )

    # Verify subprocess CLI flags, isolated dirs, and proxy env wiring.
    assert len(invoked_calls) == 4
    seen_domains = set()
    seen_servers = set()
    for cmd, env in invoked_calls:
        assert cmd[0] == 'node'
        assert cmd[2:4] == ['evolve', 'run']
        assert '--rl-capture' in cmd
        assert '--architect' not in cmd
        assert '--no-reference-executor' in cmd
        assert '--consolidate-every' in cmd and cmd[cmd.index('--consolidate-every') + 1] == '0'
        assert cmd[cmd.index('--sandbox') + 1] == 'docker'
        assert cmd[cmd.index('--image') + 1] == 'natlang-swe-py312:v4'
        assert cmd[cmd.index('--max-seconds') + 1] == '240'
        assert '--exclusions' in cmd
        excl_loaded = json.loads(Path(cmd[cmd.index('--exclusions') + 1]).read_text(encoding='utf-8'))
        assert 'held_global_1' in excl_loaded['excludedIds']
        assert 'domain_secret_held' in excl_loaded['excludedIds']
        seen_domains.add(cmd[4])
        seen_servers.add(env['NATLANG_SERVER'])
        assert env['NATLANG_MODEL'] == 'tinker://inkling-step-010'
        assert Path(env['NATLANG_CONFIG_HOME']).is_dir()
    assert len(seen_domains) == 4  # Fresh isolated domain copy per attempt!
    assert len(seen_servers) == 4  # Isolated /ep/<ep_key> endpoint per attempt!

    # Verify delta-expanded exact prompt IDs on turn 1 ([10, 11, 12] + [14, 15]).
    assert len(episodes) == 4
    assert len(grpo_turns) == 8  # 4 attempts * 2 exact-ID turns
    turn1_prompts = [t['prompt_ids'] for t in grpo_turns if len(t['completion_ids']) == 2]
    assert all(p == [10, 11, 12, 14, 15] for p in turn1_prompts)

    # Feed straight into build_grpo_datums (GSPO) and verify advantages!
    datums, stats = tn.build_grpo_datums(
        grpo_turns,
        excluded=frozenset({'held_global_1'}),
        loss_fn='gspo',
        rl_think_weight=1.0,
        tinker_mod=tinker,
    )
    assert stats['groups_with_spread'] == 1
    assert len(datums) == 8
    advs = [float(d.loss_fn_inputs['advantages'].tolist()[-1]) for d in datums]
    # First 4 turns (2 passing episodes) > 0, last 4 turns (2 failing episodes) < 0!
    assert all(a > 0.0 for a in advs[:4])
    assert all(a < 0.0 for a in advs[4:])

    # Archive both natlang.rollout/1 and natlang.opsd-evolve-twin/1!
    rec_path = work_dir / 'recorded-rollouts.jsonl'
    recorder = TrajectoryRecorder(rec_path, excluded_ids=frozenset({'held_global_1'}))
    for ep in episodes:
        assert recorder.record_episode(
            task_id=ep['task_id'],
            turns=ep['turns'],
            score=ep['rubric_score'],
            step=1,
            checkpoint_path='tinker://inkling-step-010',
            source_groups=ep['source_groups'],
        )
    assert recorder.written == 4
    rec_rows = [json.loads(line) for line in rec_path.read_text(encoding='utf-8').splitlines()]
    assert all(r['schema'] == 'natlang.rollout/1' and r['rubric_kind'] == 'evolve_swe' for r in rec_rows)

    twins_path = work_dir / 'evolve-opsd-twins.jsonl'
    n_twins = trl.archive_evolve_opsd_twins(
        episodes,
        twins_path,
        excluded=frozenset({'held_global_1'}),
        step=1,
        checkpoint_path='tinker://inkling-step-010',
    )
    assert n_twins == 2  # One twin per failing attempt paired with the best verified passing sibling!
    twins = [json.loads(line) for line in twins_path.read_text(encoding='utf-8').splitlines()]
    for tw in twins:
        assert tw['schema'] == 'natlang.opsd-evolve-twin/1'
        assert tw['answers_withheld'] is True
        assert tw['split'] == 'train'
        assert all(t['verified'] is False for t in tw['student_turns'])
        assert all(t['verified'] is True for t in tw['verified_retry_turns'])
        assert len(tw['student_turns']) == 2 and len(tw['verified_retry_turns']) == 2
        # Verify answer-leak marker was sanitized out of verifier summary!
        for fact in tw['diagnostic_facts']:
            assert 'expected_answer' not in fact['text']

    # Fail-closed check: excluded task emits 0 twins.
    assert trl.archive_evolve_opsd_twins(
        episodes,
        tmp_path / 'blocked-twins.jsonl',
        excluded=frozenset({'task_lego_001'}),
        step=1,
    ) == 0

    # 2. Zero-spread all-pass group -> 0 GRPO datums and 0 OPSD twins!
    all_pass_turns, all_pass_eps = trl.run_evolve_swe_group(
        task_row,
        group_id='s0002-t00',
        group_size=2,
        work_dir=tmp_path / 'work_all_pass',
        proxy=proxy,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_make_mock_runner({
            'evolve-s00': (True, 1.0, '2 passed'),
            'evolve-s01': (True, 1.0, '2 passed'),
        }),
    )
    ap_datums, ap_stats = tn.build_grpo_datums(
        all_pass_turns, excluded=frozenset(), loss_fn='gspo', rl_think_weight=1.0, tinker_mod=tinker,
    )
    assert ap_datums == [] and ap_stats['groups_with_spread'] == 0
    assert trl.archive_evolve_opsd_twins(all_pass_eps, tmp_path / 'ap-twins.jsonl') == 0

    # 3. Zero-spread all-fail group -> 0 GRPO datums and 0 OPSD twins!
    all_fail_turns, all_fail_eps = trl.run_evolve_swe_group(
        task_row,
        group_id='s0003-t00',
        group_size=2,
        work_dir=tmp_path / 'work_all_fail',
        proxy=proxy,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_make_mock_runner({
            'evolve-s00': (False, 0.0, 'fail'),
            'evolve-s01': (False, 0.0, 'fail'),
        }),
    )
    af_datums, af_stats = tn.build_grpo_datums(
        all_fail_turns, excluded=frozenset(), loss_fn='gspo', rl_think_weight=1.0, tinker_mod=tinker,
    )
    assert af_datums == [] and af_stats['groups_with_spread'] == 0
    assert trl.archive_evolve_opsd_twins(all_fail_eps, tmp_path / 'af-twins.jsonl') == 0


def test_evolve_swe_timeout_recovers_proxy_captures_and_proxy_ep_models_route(tmp_path: Path):
    task_raw = _make_evolve_task('task_to_01', tmp_path)
    task_row = {**task_raw, 'rubric_kind': 'evolve_swe', 'source_groups': ['task_to_01'], 'evolve_spec': task_raw}
    proxy = _make_fake_proxy(port=45556)

    def _run_with_timeout(cmd, *, cwd=None, env=None, capture_output=True, text=True, timeout=None):
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        ep_key = f's0004-t00_{ekey}'
        # Simulate live proxy capture during the attempt before timeout!
        proxy.inject_capture(ep_key, {
            'turn_index': 0,
            'actor_role': 'inkling',
            'invocation_role': 'root',
            'prompt_ids': [1, 2, 3],
            'completion_ids': [4, 5],
            'sampling_logprobs': [-0.2, -0.3],
            'messages': [{'role': 'user', 'content': 'solve'}],
            'assistant_message': {'role': 'assistant', 'content': 'trying'},
            'truncated': False,
        })
        if ekey == 'evolve-s00':
            raise subprocess.TimeoutExpired(cmd=cmd, timeout=10, output=b'', stderr=b'timeout')
        out_dir.mkdir(parents=True, exist_ok=True)
        rec = {
            'schema': 'natlang.train.executor/v1',
            'taskId': 'task_to_01',
            'split': 'train',
            'attemptId': 'pass_01',
            'attemptIndex': 0,
            'passed': True,
            'reward': 1.0,
            'criticalFailure': False,
            'verifierSummary': '1 passed',
            'trajectory': [],  # Also tests fallback to proxy captures when trajectory has no rl_sampling!
        }
        (out_dir / 'executor_trajectories.jsonl').write_text(json.dumps(rec) + '\n', encoding='utf-8')
        return SimpleNamespace(returncode=0, stdout='{"passed":1,"total":1}', stderr='')

    grpo_turns, episodes = trl.run_evolve_swe_group(
        task_row,
        group_id='s0004-t00',
        group_size=2,
        work_dir=tmp_path / 'work_to',
        proxy=proxy,
        evolve_domain=tmp_path / 'nonexistent_domain',
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_run_with_timeout,
    )
    assert len(episodes) == 2
    ep_to, ep_ok = episodes[0], episodes[1]
    assert ep_to['timed_out'] is True and ep_to['reward'] == pytest.approx(-0.10) and not ep_to['passed']
    assert ep_to['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert ep_ok['timed_out'] is False and ep_ok['passed'] is True and ep_ok['reward'] >= 1.0
    assert len(grpo_turns) == 2  # Both timed-out and passing turns recovered from proxy!

    datums, stats = tn.build_grpo_datums(
        grpo_turns, excluded=frozenset(), loss_fn='gspo', rl_think_weight=1.0, tinker_mod=tinker,
    )
    assert stats['groups_with_spread'] == 1 and stats['scored_timed_out_zero'] == 1
    assert len(datums) == 2
    assert float(datums[0].loss_fn_inputs['advantages'].tolist()[-1]) < 0.0
    assert float(datums[1].loss_fn_inputs['advantages'].tolist()[-1]) > 0.0

    # Verify real TinkerSamplingProxy serves GET /ep/<ep_key>/v1/models and /ep/<ep_key>/health cleanly!
    real_proxy = trl.TinkerSamplingProxy(object(), object(), object(), model_label='tinker://test-ep-models')
    real_proxy.start()
    try:
        ep_root = real_proxy.episode_server_root('ep_abc')
        with urllib.request.urlopen(f'{ep_root}/v1/models', timeout=5) as resp:
            models_body = json.loads(resp.read().decode('utf-8'))
        assert models_body['data'][0]['id'] == 'tinker://test-ep-models'
        with urllib.request.urlopen(f'{ep_root}/health', timeout=5) as resp:
            health_body = json.loads(resp.read().decode('utf-8'))
        assert health_body['status'] == 'ok'
    finally:
        real_proxy.stop()


def test_parse_args_evolve_flags_and_defaults():
    args = trl.parse_args(['--work', '/tmp/w'])
    assert args.evolve_tasks is None
    assert args.evolve_domain == 'domains/software-engineering'
    assert args.evolve_image == 'natlang-swe-py312:v4'
    assert args.evolve_max_seconds == 240
    assert args.max_epochs == trl.DEFAULT_EVOLVE_MAX_EPOCHS

    args2 = trl.parse_args([
        '--work', '/tmp/w',
        '--evolve-tasks', 'a.json', 'b.jsonl',
        '--evolve-domain', 'domains/custom',
        '--evolve-image', 'natlang-swe-py312:v5',
        '--evolve-max-seconds', '180',
        '--max-epochs', '3',
        '--rubric-mix', 'evolve_swe=0.6,natlang_grpo=0.4',
    ])
    assert args2.evolve_tasks == ['a.json', 'b.jsonl']
    assert args2.evolve_domain == 'domains/custom'
    assert args2.evolve_image == 'natlang-swe-py312:v5'
    assert args2.evolve_max_seconds == 180
    assert args2.max_epochs == 3

    with pytest.raises(SystemExit):
        trl.parse_args(['--work', '/tmp/w', '--max-epochs', '-1'])
    with pytest.raises(SystemExit):
        trl.parse_args(['--work', '/tmp/w', '--evolve-max-seconds', '0'])


def test_score_evolve_architect_and_nested_kb_bonuses():
    # Timeout, critical failure, and sanity regression all strictly score 0.0.
    for kw in (
        {'timed_out': True},
        {'truncated': True},
        {'critical_failure': True},
        {'sanity_regressed': True},
    ):
        sc = tr.score_evolve_architect_rubric(
            initial_passed=False,
            final_passed=True,
            initial_score=0.0,
            final_score=1.0,
            architect_intervened=True,
            architect_admitted=True,
            changed_files=['packages/sys-archives/tar.ts'],
            applied_kb_count=2,
            transfer_passed=True,
            **kw,
        )
        assert sc.reward == 0.0
        assert sc.passed is False

    # End-to-end Architect repair + admission + modular .ts helper + applied KB + transfer lift.
    # Direct solve MUST STRICTLY dominate fail-then-repair on EVERY combination (with or without transfer).
    sc_direct_no_transfer = tr.score_evolve_architect_rubric(
        initial_passed=True,
        final_passed=True,
        initial_score=1.0,
        final_score=1.0,
        transfer_passed=False,
        completion_tokens=12000,
        token_budget=12000,
        model_calls=30,
        call_budget=30,
    )
    sc_direct_with_transfer = tr.score_evolve_architect_rubric(
        initial_passed=True,
        final_passed=True,
        initial_score=1.0,
        final_score=1.0,
        transfer_passed=True,
        completion_tokens=12000,
        token_budget=12000,
        model_calls=30,
        call_budget=30,
    )
    sc_lift_no_transfer = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=True,
        initial_score=0.0,
        final_score=1.0,
        architect_intervened=True,
        architect_admitted=True,
        changed_files=['packages/sys-archives/tar.ts', '.natlang/kb/store.json'],
        applied_kb_count=2,
        transfer_passed=False,
        completion_tokens=500,
        token_budget=12000,
        model_calls=2,
        call_budget=30,
    )
    sc_lift = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=True,
        initial_score=0.0,
        final_score=1.0,
        architect_intervened=True,
        architect_admitted=True,
        changed_files=['packages/sys-archives/tar.ts', '.natlang/kb/store.json'],
        applied_kb_count=2,
        transfer_passed=True,
        completion_tokens=500,
        token_budget=12000,
        model_calls=6,
        call_budget=30,
    )
    assert sc_lift.passed is True
    assert sc_lift.components['retry_lift'] == pytest.approx(0.60)
    assert sc_lift.components['admitted'] == pytest.approx(0.15)
    assert sc_lift.components['transfer'] == pytest.approx(0.35)
    assert sc_lift.components['architecture'] == pytest.approx(0.10)
    assert sc_lift.components['kb_used'] == pytest.approx(0.04)
    assert sc_lift_no_transfer.reward < 0.95 < 1.0 <= sc_direct_no_transfer.reward
    assert sc_lift.reward < sc_direct_with_transfer.reward

    # Even with an inflated efficiency_bonus_cap, direct pass still strictly dominates fail-then-repair!
    sc_lift_huge_eff = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=True,
        architect_intervened=True,
        architect_admitted=True,
        changed_files=['a.ts'],
        applied_kb_count=3,
        transfer_passed=True,
        completion_tokens=100,
        token_budget=12000,
        efficiency_bonus_cap=0.50,
    )
    assert sc_lift_huge_eff.reward < sc_direct_with_transfer.reward

    # KB credit bonus MUST NOT be awarded on a failing run (even with partial score lift).
    sc_fail_kb = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        initial_score=0.0,
        final_score=0.4,
        architect_intervened=True,
        architect_admitted=False,
        changed_files=['packages/sys-archives/tar.ts'],
        applied_kb_count=4,
    )
    assert sc_fail_kb.passed is False
    assert sc_fail_kb.components['kb_used'] == 0.0
    assert sc_fail_kb.components['architecture'] == 0.0

    # Efficiency bonus rewards completion tokens (primary) with model calls secondary.
    sc_short = tr.score_evolve_swe_rubric(
        passed=True,
        completion_tokens=1000,
        token_budget=10000,
        model_calls=10,
        call_budget=30,
    )
    sc_long = tr.score_evolve_swe_rubric(
        passed=True,
        completion_tokens=9000,
        token_budget=10000,
        model_calls=2,
        call_budget=30,
    )
    assert sc_short.components['efficiency'] > sc_long.components['efficiency']

    # Nested procedure + KB + transfer bonuses in evolve_swe are strictly pass-only.
    sc_pass = tr.score_evolve_swe_rubric(
        passed=True,
        called_procedures=1,
        nested_child_calls=2,
        applied_kb_count=3,
        transfer_passed=True,
    )
    assert sc_pass.components['nested_proc'] == pytest.approx(0.04)
    assert sc_pass.components['kb_used'] == pytest.approx(0.02)
    assert sc_pass.components['transfer'] == pytest.approx(0.15)
    sc_fail = tr.score_evolve_swe_rubric(
        passed=False,
        raw_reward=0.2,
        called_procedures=3,
        nested_child_calls=4,
        applied_kb_count=5,
        transfer_passed=True,
    )
    assert sc_fail.components['nested_proc'] == 0.0
    assert sc_fail.components['kb_used'] == 0.0
    assert sc_fail.components['transfer'] == 0.0


def test_run_evolve_architect_end_to_end_transfer_and_verified_kb(tmp_path: Path):
    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    (domain_dir / '.natlang' / 'exclusions.json').write_text(
        json.dumps({'excludedIds': ['held_secret']}),
        encoding='utf-8',
    )

    task_a = {
        'id': 'task_arch_001',
        'rubric_kind': 'evolve_architect',
        'family': 'sys-archives',
        'source_groups': ['sg_arch_001'],
        'evolve_spec': {
            'id': 'task_arch_001',
            'domain': 'software-engineering',
            'taskFamily': 'sys-archives',
            'sourceGroup': 'sg_arch_001',
            'split': 'train',
            'tags': ['tar', 'bash'],
            'prompt': 'Build reproducible archive.',
            'sourceDir': str(tmp_path / 'src_a'),
        },
    }
    task_b = {
        'id': 'task_arch_002',
        'rubric_kind': 'evolve_swe',
        'family': 'sys-archives',
        'source_groups': ['sg_arch_002'],
        'evolve_spec': {
            'id': 'task_arch_002',
            'domain': 'software-engineering',
            'taskFamily': 'sys-archives',
            'sourceGroup': 'sg_arch_002',
            'split': 'train',
            'tags': ['tar', 'gzip'],
            'prompt': 'Verify gzipped tar archive.',
            'sourceDir': str(tmp_path / 'src_b'),
        },
    }

    partner = trl._select_evolve_transfer_partner(task_a, [task_a, task_b], seed=7)
    assert partner is not None and partner['id'] == 'task_arch_002'

    class _Proxy:
        worker_endpoint = 'http://127.0.0.1:18531'

        def __init__(self) -> None:
            self.delegation: dict[str, bool] = {}
            self.explicit_child_only: dict[str, bool] = {}

        def configure_episode(
            self,
            ep_key: str,
            *,
            delegate_children: bool = False,
            explicit_child_only: bool = False,
        ) -> None:
            self.delegation[ep_key] = delegate_children
            self.explicit_child_only[ep_key] = explicit_child_only

        def get_sampling_client(self):
            return object(), 'tinker://inkling-e2e'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:19999/ep/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            return [
                {
                    'turn_index': 0,
                    'invocation_id': f'exec_{ep_key}',
                    'prompt_ids': [1, 2, 3],
                    'completion_ids': [4, 5],
                    'sampling_logprobs': [-0.2, -0.3],
                    'truncated': False,
                },
                {
                    'turn_index': 1,
                    'invocation_id': f'arch_{ep_key}',
                    'prompt_ids': [1, 2, 3, 6],
                    'completion_ids': [7, 8, 9],
                    'sampling_logprobs': [-0.1, -0.2, -0.15],
                    'truncated': False,
                },
            ], {}

    proxy = _Proxy()
    seen_cmds: list[list[str]] = []
    seen_task_counts: list[int] = []
    verified_kb_out = tmp_path / 'work' / 'evolved-kb' / 'verified_admitted_kb.jsonl'

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        seen_cmds.append(list(cmd))
        tasks_payload = json.loads(Path(cmd[cmd.index('--tasks') + 1]).read_text(encoding='utf-8'))
        seen_task_counts.append(len(tasks_payload))
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        admitted = ekey == 'evolve-s00'
        (out_dir / 'executor_trajectories.jsonl').write_text(
            json.dumps({
                'taskId': 'task_arch_001',
                'attemptIndex': 1 if admitted else 0,
                'passed': admitted,
                'reward': 1.0 if admitted else 0.0,
                'calledProcedures': ['sys_archives.createArchive'] if admitted else [],
                'nestedChildCalls': 1 if admitted else 0,
                'appliedKbIds': ['kb_tar_01'] if admitted else [],
                'activeWeightAdapters': ['domain_swe_lora_v1'],
                'activeSoftStates': ['soft_skill_tar'],
                'verifierSummary': 'ok' if admitted else 'failed',
            }) + '\n',
            encoding='utf-8',
        )
        (out_dir / 'architect_trajectories.jsonl').write_text(
            json.dumps({
                'taskId': 'task_arch_001',
                'admitted': admitted,
                'sanityCheckRan': True,
                'changedFiles': ['packages/sys-archives/tar.ts', '.natlang/kb/store.json'] if admitted else ['SKILL.md'],
                'reason': 'admitted' if admitted else 'sanity regression on task_s0',
            }) + '\n',
            encoding='utf-8',
        )
        (out_dir / 'kb_curation_episodes.jsonl').write_text(
            '\n'.join([
                json.dumps({
                    'action': 'ADD',
                    'scope': 'pkg:sys-archives',
                    'recordId': 'kb_tar_01',
                    'text': 'Use --sort=name and --mtime=@0 for reproducible tar archives.',
                    'observedLift': 1.0,
                    'taskIds': ['task_arch_001'],
                    'sourceGroups': ['sg_arch_001'],
                }),
                json.dumps({
                    'action': 'ADD',
                    'scope': 'pkg:sys-archives',
                    'recordId': 'kb_blocked',
                    'text': 'Should be blocked by held exclusion.',
                    'observedLift': 1.0,
                    'taskIds': ['held_secret'],
                    'sourceGroups': ['held_secret'],
                }),
            ]) + '\n',
            encoding='utf-8',
        )
        stdout_json = {
            'results': [
                {
                    'taskId': 'task_arch_001',
                    'initialPassed': False,
                    'finalPassed': admitted,
                    'initialScore': 0.0,
                    'finalScore': 1.0 if admitted else 0.0,
                    'architectIntervened': True,
                    'architectAdmitted': admitted,
                    'criticalFailure': False,
                    'verifierSummary': 'ok' if admitted else 'sanity regression',
                },
                {
                    'taskId': 'task_arch_002',
                    'initialPassed': admitted,
                    'finalPassed': admitted,
                    'initialScore': 1.0 if admitted else 0.0,
                    'finalScore': 1.0 if admitted else 0.0,
                },
            ],
        }
        return SimpleNamespace(returncode=0, stdout=json.dumps(stdout_json), stderr='')

    turns, eps = trl.run_evolve_swe_group(
        task_a,
        group_id='s0001-t00',
        group_size=2,
        work_dir=tmp_path / 'work',
        proxy=proxy,
        rubric_kind='evolve_architect',
        enable_architect=True,
        architect_rounds=1,
        transfer_task_row=task_b,
        evolve_domain=domain_dir,
        evolve_weights='/tmp/mock-weights',
        evolve_compile_site_url='http://127.0.0.1:18777',
        verified_kb_out=verified_kb_out,
        step=3,
        temperature=0.7,
        max_workers=2,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_fake_sub,
    )

    assert len(seen_cmds) == 2
    assert seen_task_counts == [2, 2]
    assert all(proxy.delegation.values())
    for cmd in seen_cmds:
        assert '--architect' in cmd
        assert '--architect-rounds' in cmd
        assert '--architect-temperature' in cmd
        assert '--weights' in cmd and '/tmp/mock-weights' in cmd
        assert '--compile-site-url' in cmd and 'http://127.0.0.1:18777' in cmd

    assert len(turns) == 4  # 2 episodes * (executor + architect turns from proxy)
    assert len(eps) == 2
    ep_ok, ep_reg = eps[0], eps[1]
    assert ep_ok['rubric_kind'] == 'evolve_architect'
    assert ep_ok['architect_admitted'] is True
    assert ep_ok['transfer_passed'] is True
    assert ep_ok['called_procedures'] == ['sys_archives.createArchive']
    assert ep_ok['nested_child_calls'] == 1
    assert ep_ok['active_weight_adapters'] == ['domain_swe_lora_v1']
    assert ep_ok['active_soft_states'] == ['soft_skill_tar']
    # Fail-then-repair + admitted + modular + KB + transfer + eff: strictly below direct solve with transfer (1.35)!
    assert 1.20 <= ep_ok['reward'] < 1.35
    assert ep_reg['sanity_regressed'] is True
    assert ep_reg['reward'] == 0.0

    # Verified KB persisted cleanly, while held_secret entry was blocked fail-closed!
    kb_lines = [json.loads(l) for l in verified_kb_out.read_text(encoding='utf-8').splitlines() if l.strip()]
    assert [r['recordId'] for r in kb_lines] == ['kb_tar_01']
    assert kb_lines[0]['rl_step'] == 3


def test_partition_and_scheduler_evolve_architect_max_epochs():
    evolve_tasks = [
        {'id': f'e{i}', 'rubric_kind': 'evolve_swe', 'source_groups': [f'sg{i}']}
        for i in range(3)
    ]
    mix = tr.parse_rubric_mix('evolve_architect=0.5,evolve_swe=0.5')
    buckets = trl.partition_tasks_by_rubric([], evolve_tasks=evolve_tasks, rubric_mix=mix)
    assert len(buckets['evolve_architect']) == 3
    assert len(buckets['evolve_swe']) == 3
    sched = trl.RubricBatchScheduler(
        buckets,
        mix,
        seed=1,
        bucket_max_epochs={'evolve_swe': 1, 'evolve_architect': 1},
    )
    drawn = []
    for _ in range(10):
        batch = sched.next_batch(2)
        if not batch:
            break
        drawn.extend(batch)
    assert len(drawn) == 6
    assert sched.exhausted_buckets() == {'evolve_swe', 'evolve_architect'}
    # Staggered rotation ensures evolve_architect and evolve_swe do not start on identical task_id.
    assert buckets['evolve_architect'][0]['id'] != buckets['evolve_swe'][0]['id']


def test_chunk_datums_for_fb_respects_datum_and_token_caps():
    class _FakeInput:
        def __init__(self, n: int) -> None:
            self.length = n

    class _FakeDatum:
        def __init__(self, n: int) -> None:
            self.model_input = _FakeInput(n)

    datums = [_FakeDatum(60_000) for _ in range(7)]
    chunks = trl._chunk_datums_for_fb(datums, max_datums=24, max_tokens=150_000)
    # Each 60K datum pairs up to 120K <= 150K (2 per chunk), then 1 remainder -> 4 chunks.
    assert [len(c) for c in chunks] == [2, 2, 2, 1]
    assert sum(len(c) for c in chunks) == 7

    chunks_by_count = trl._chunk_datums_for_fb(datums, max_datums=3, max_tokens=0)
    assert [len(c) for c in chunks_by_count] == [3, 3, 1]

    merged = trl._merge_fb_metrics([
        {'loss': 2.0, 'num_tokens': 100},
        {'loss': 4.0, 'num_tokens': 100},
    ])
    assert merged['loss'] == pytest.approx(3.0)
    assert merged['num_tokens'] == pytest.approx(200.0)


def test_build_grpo_datums_merges_exact_prefix_chains_and_respects_opt_out():
    # Episode A (pass): 3 turns where turn 0 -> turn 1 -> turn 2 extend prefix bit-for-bit,
    # plus turn 3 (separate child/architect call) with a different prefix.
    # Episode B (fail): 1 turn so the group has spread.
    rows = [
        {
            'task_id': 't_merge', 'group_id': 'g1', 'episode_id': 'ep_a',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2, 3],
            'completion_ids': [10, 11],
            'sampling_logprobs': [-0.1, -0.2],
        },
        {
            'task_id': 't_merge', 'group_id': 'g1', 'episode_id': 'ep_a',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2, 3, 10, 11, 99, 98],  # exact prefix + 2-token tool gap
            'completion_ids': [12, 13],
            'sampling_logprobs': [-0.3, -0.4],
        },
        {
            'task_id': 't_merge', 'group_id': 'g1', 'episode_id': 'ep_a',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [1, 2, 3, 10, 11, 99, 98, 12, 13, 97],  # exact prefix + 1-token gap
            'completion_ids': [14],
            'sampling_logprobs': [-0.5],
        },
        {
            'task_id': 't_merge', 'group_id': 'g1', 'episode_id': 'ep_a',
            'reward': 1.0, 'passed': True,
            'prompt_ids': [50, 51],  # non-prefix separate invocation -> stays its own datum
            'completion_ids': [52],
            'sampling_logprobs': [-0.25],
        },
        {
            'task_id': 't_merge', 'group_id': 'g1', 'episode_id': 'ep_b',
            'reward': 0.0, 'passed': False,
            'prompt_ids': [1, 2, 3],
            'completion_ids': [20, 21],
            'sampling_logprobs': [-0.6, -0.7],
        },
    ]

    datums_m, stats_m = tn.build_grpo_datums(rows, loss_fn='gspo', merge_prefix_chains=True)
    assert stats_m['datums_before_merge'] == 5
    assert stats_m['turns_merged'] == 2
    assert stats_m['datums_built'] == 3  # merged ep_a chain + separate ep_a call + ep_b
    assert len(datums_m) == 3

    d0 = datums_m[0]
    targets = list(d0.loss_fn_inputs['target_tokens'].data)
    lps = list(d0.loss_fn_inputs['logprobs'].data)
    advs = list(d0.loss_fn_inputs['advantages'].data)
    mask = list(d0.loss_fn_inputs['sequence_ratio_mask'].data)
    assert targets == [2, 3, 10, 11, 99, 98, 12, 13, 97, 14]
    assert mask == [0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0]
    # Gap tokens (99, 98, 97) carry strictly 0.0 logprob and 0.0 advantage.
    assert lps[4] == 0.0 and lps[5] == 0.0 and lps[8] == 0.0
    assert advs[4] == 0.0 and advs[5] == 0.0 and advs[8] == 0.0
    assert lps[2] == pytest.approx(-0.1)
    assert lps[6] == pytest.approx(-0.3)
    assert lps[9] == pytest.approx(-0.5)
    assert advs[2] > 0.0 and advs[6] == pytest.approx(advs[2]) and advs[9] == pytest.approx(advs[2])

    # Opt-out preserves unmerged 1-datum-per-turn behavior.
    datums_raw, stats_raw = tn.build_grpo_datums(rows, loss_fn='gspo', merge_prefix_chains=False)
    assert stats_raw['turns_merged'] == 0
    assert len(datums_raw) == 5


def test_score_evolve_architect_credits_verified_task2_transfer_repair():
    # Task 1 failed, Task 2 had a verified admitted Architect repair -> partial end-to-end credit (0.625).
    sc_t2 = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        architect_intervened=True,
        architect_admitted=False,
        transfer_passed=True,
        transfer_architect_admitted=True,
    )
    assert sc_t2.reward == pytest.approx(0.625)
    assert sc_t2.passed is False

    # Task 1 failed, Task 2 passed WITHOUT any admitted Architect repair -> still 0.0 (no free credit).
    sc_unadmitted = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        architect_intervened=False,
        architect_admitted=False,
        transfer_passed=True,
        transfer_architect_admitted=False,
    )
    assert sc_unadmitted.reward == 0.0


def test_evolve_swe_transfer_pair_truncation_does_not_erase_verified_task1_pass(tmp_path: Path):
    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    task1 = {
        'id': 'task_pass_t1',
        'rubric_kind': 'evolve_swe',
        'family': 'lang-python',
        'source_groups': ['sg_t1'],
        'evolve_spec': {
            'id': 'task_pass_t1', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 1', 'sourceDir': str(tmp_path / 's1'),
        },
    }
    task2 = {
        'id': 'task_trunc_t2',
        'rubric_kind': 'evolve_swe',
        'family': 'lang-python',
        'source_groups': ['sg_t2'],
        'evolve_spec': {
            'id': 'task_trunc_t2', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 2', 'sourceDir': str(tmp_path / 's2'),
        },
    }

    class _TruncProxy:
        def configure_episode(
            self,
            ep_key: str,
            *,
            delegate_children: bool = False,
            explicit_child_only: bool = False,
        ) -> None:
            pass

        def get_sampling_client(self):
            return object(), 'tinker://inkling-trunc-test'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:19998/ep/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            # Turn 0 (Task 1) clean; Turn 1 (Task 2) hit max_tokens truncated=True!
            return [
                {'turn_index': 0, 'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2], 'truncated': False},
                {'turn_index': 1, 'prompt_ids': [5, 6], 'completion_ids': [7, 8], 'sampling_logprobs': [-0.2, -0.3], 'truncated': True},
            ], {}

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        t1_pass = ekey == 'evolve-s00'
        (out_dir / 'executor_trajectories.jsonl').write_text(
            json.dumps({
                'taskId': 'task_pass_t1', 'attemptIndex': 0,
                'passed': t1_pass, 'reward': 1.0 if t1_pass else 0.3,
                'verifierSummary': 'Independent Docker verifier passed.' if t1_pass else 'failed',
            }) + '\n',
            encoding='utf-8',
        )
        return SimpleNamespace(
            returncode=0,
            stdout=json.dumps({'results': [
                {'taskId': 'task_pass_t1', 'initialPassed': t1_pass, 'finalPassed': t1_pass, 'initialScore': 1.0 if t1_pass else 0.3, 'finalScore': 1.0 if t1_pass else 0.3},
                {'taskId': 'task_trunc_t2', 'initialPassed': False, 'finalPassed': False},
            ]}),
            stderr='',
        )

    turns, eps = trl.run_evolve_swe_group(
        task1,
        group_id='s0005-t02',
        group_size=2,
        work_dir=tmp_path / 'work',
        proxy=_TruncProxy(),
        transfer_task_row=task2,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_fake_sub,
    )
    # Verified Task-1 pass survives Task-2 truncation; truncated Task-1 failure still strictly scores 0.0!
    assert eps[0]['passed'] is True
    assert eps[0]['timed_out'] is False
    assert eps[0]['reward'] >= 1.0
    assert eps[1]['passed'] is False
    assert eps[1]['timed_out'] is True
    assert eps[1]['reward'] == pytest.approx(-0.10)
    datums, stats = tn.build_grpo_datums(turns, loss_fn='gspo')
    assert stats['groups_with_spread'] == 1
    assert len(datums) > 0


def test_resume_counters_and_external_checkpoints_persist_across_restart(tmp_path: Path):
    rec_path = tmp_path / 'recorded-rollouts.jsonl'
    rec1 = TrajectoryRecorder(rec_path, excluded_ids=frozenset())
    sc = tr.RubricScore(family='evolve_swe', reward=1.0, passed=True, timed_out=False, components={'base': 1.0})
    assert rec1.record_episode(task_id='t1', turns=[], score=sc, step=1)
    assert rec1.record_episode(task_id='t2', turns=[], score=sc, step=2)
    assert rec1.written == 2
    assert rec1.session_written == 2

    # Resumed recorder starts from existing JSONL line count rather than resetting to 0!
    rec2 = TrajectoryRecorder(rec_path, excluded_ids=frozenset())
    assert rec2.written == 2
    assert rec2.session_written == 0
    assert rec2.record_episode(task_id='t3', turns=[], score=sc, step=11)
    assert rec2.written == 3
    assert rec2.session_written == 1

    twins_path = tmp_path / 'evolve-opsd-twins.jsonl'
    assert trl._count_jsonl_lines(twins_path) == 0
    twins_path.write_text('{"id": 1}\n\n{"id": 2}\n', encoding='utf-8')
    assert trl._count_jsonl_lines(twins_path) == 2

    (tmp_path / 'latest.json').write_text(json.dumps({
        'external_path': 'tinker://run/external_weights/rl-external-000010',
        'remote_external_weights': [
            'tinker://run/external_weights/rl-external-000005',
            'tinker://run/external_weights/rl-external-000010',
        ],
    }), encoding='utf-8')
    ext_list, ext_cur = trl.load_persisted_external_checkpoints(tmp_path)
    assert ext_list == [
        'tinker://run/external_weights/rl-external-000005',
        'tinker://run/external_weights/rl-external-000010',
    ]
    assert ext_cur == 'tinker://run/external_weights/rl-external-000010'


def test_evolve_architect_task2_repair_survives_intermediate_truncation_and_reports_component(tmp_path: Path):
    sc_t2 = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        architect_intervened=True,
        architect_admitted=False,
        transfer_passed=True,
        transfer_architect_admitted=True,
    )
    assert sc_t2.reward == pytest.approx(0.625)
    assert sc_t2.components['transfer_repair'] == pytest.approx(0.625)

    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    task1 = {
        'id': 'arch_t1',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_arch_t1'],
        'evolve_spec': {
            'id': 'arch_t1', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 1', 'sourceDir': str(tmp_path / 's1'),
        },
    }
    task2 = {
        'id': 'arch_t2',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_arch_t2'],
        'evolve_spec': {
            'id': 'arch_t2', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 2', 'sourceDir': str(tmp_path / 's2'),
        },
    }

    class _RepairTruncProxy:
        def configure_episode(self, ep_key: str, *, delegate_children: bool = False, explicit_child_only: bool = False) -> None:
            pass

        def get_sampling_client(self):
            return object(), 'tinker://inkling-arch-t2'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:19997/ep/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            return [
                {'turn_index': 0, 'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2], 'truncated': True},
                {'turn_index': 1, 'prompt_ids': [5, 6], 'completion_ids': [7, 8], 'sampling_logprobs': [-0.2, -0.3], 'truncated': False},
            ], []

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        t2_repaired = ekey == 'evolve-s00'
        (out_dir / 'executor_trajectories.jsonl').write_text(
            json.dumps({'taskId': 'arch_t1', 'attemptIndex': 0, 'passed': False, 'reward': 0.0}) + '\n',
            encoding='utf-8',
        )
        if t2_repaired:
            (out_dir / 'architect_trajectories.jsonl').write_text(
                json.dumps({'taskId': 'arch_t2', 'admitted': True, 'changedFiles': ['helpers/fix.ts']}) + '\n',
                encoding='utf-8',
            )
        return SimpleNamespace(
            returncode=0,
            stdout=json.dumps({'results': [
                {'taskId': 'arch_t1', 'initialPassed': False, 'finalPassed': False, 'initialScore': 0.0, 'finalScore': 0.0},
                {'taskId': 'arch_t2', 'initialPassed': False, 'finalPassed': t2_repaired, 'architectAdmitted': t2_repaired},
            ]}),
            stderr='',
        )

    turns, eps = trl.run_evolve_swe_group(
        task1,
        group_id='s0010-t00',
        group_size=2,
        work_dir=tmp_path / 'work',
        proxy=_RepairTruncProxy(),
        rubric_kind='evolve_architect',
        enable_architect=True,
        transfer_task_row=task2,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_fake_sub,
    )
    assert eps[0]['timed_out'] is False
    assert eps[0]['reward'] == pytest.approx(0.625)
    assert eps[1]['timed_out'] is True
    assert eps[1]['reward'] == 0.0
    datums, stats = tn.build_grpo_datums(turns, loss_fn='gspo')
    assert stats['groups_with_spread'] == 1
    assert len(datums) > 0


def test_evolve_swe_task2_subprocess_timeout_does_not_erase_verified_task1_retry_pass(tmp_path: Path):
    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    task1 = {
        'id': 't1_retry',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_t1_r'],
        'evolve_spec': {
            'id': 't1_retry', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 1', 'sourceDir': str(tmp_path / 's1'),
        },
    }
    task2 = {
        'id': 't2_hang',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_t2_h'],
        'evolve_spec': {
            'id': 't2_hang', 'domain': 'software-engineering',
            'split': 'train', 'prompt': 'Solve task 2', 'sourceDir': str(tmp_path / 's2'),
        },
    }

    class _Proxy:
        def configure_episode(self, ep_key: str, *, delegate_children: bool = False, explicit_child_only: bool = False) -> None:
            pass

        def get_sampling_client(self):
            return object(), 'tinker://inkling-t2-timeout'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:19996/ep/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            return [
                {'turn_index': 0, 'prompt_ids': [1, 2], 'completion_ids': [3, 4], 'sampling_logprobs': [-0.1, -0.2], 'truncated': False},
            ], []

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        if ekey == 'evolve-s00':
            # Task 1 failed on attempt 0, Architect admitted repair, retry attempt 1 PASSED, then Task 2 timed out!
            (out_dir / 'executor_trajectories.jsonl').write_text(
                json.dumps({'taskId': 't1_retry', 'attemptIndex': 0, 'passed': False, 'reward': 0.0}) + '\n'
                + json.dumps({'taskId': 't1_retry', 'attemptIndex': 1, 'passed': True, 'reward': 1.0}) + '\n',
                encoding='utf-8',
            )
            (out_dir / 'architect_trajectories.jsonl').write_text(
                json.dumps({'taskId': 't1_retry', 'admitted': True, 'changedFiles': ['helpers/x.ts']}) + '\n',
                encoding='utf-8',
            )
        raise subprocess.TimeoutExpired(cmd=cmd, timeout=timeout)

    turns, eps = trl.run_evolve_swe_group(
        task1,
        group_id='s0011-t00',
        group_size=2,
        work_dir=tmp_path / 'work',
        proxy=_Proxy(),
        rubric_kind='evolve_architect',
        enable_architect=True,
        transfer_task_row=task2,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'main.js',
        subprocess_run_fn=_fake_sub,
    )
    # Sample 0's verified retry pass on Task 1 survives Task 2's subprocess timeout (strictly < 0.95 direct solve)!
    assert eps[0]['initial_passed'] is False
    assert eps[0]['passed'] is True
    assert eps[0]['timed_out'] is False
    assert 0.80 <= eps[0]['reward'] < 0.95
    assert eps[1]['passed'] is False
    assert eps[1]['timed_out'] is True
    assert eps[1]['reward'] == pytest.approx(-0.10)


def test_merge_fb_metrics_sums_colon_sum_and_weights_scalar_means():
    merged = trl._merge_fb_metrics(
        [
            {'loss:sum': 100.0, 'loss:mean': 2.0, 'num_tokens': 1000},
            {'loss:sum': 10.0, 'loss:mean': 6.0, 'num_tokens': 100},
        ],
        chunk_weights=[1000.0, 100.0],
    )
    assert merged['loss:sum'] == pytest.approx(110.0)
    assert merged['num_tokens'] == pytest.approx(1100.0)
    assert merged['loss:mean'] == pytest.approx((2.0 * 1000.0 + 6.0 * 100.0) / 1100.0)


def test_parse_inkling_fallback_rejects_missing_closing_braces_and_parses_complete_prefix_json():
    # Cut-off JSON missing closing braces MUST NOT be silently repaired into rewarded tool_calls!
    raw_all_missing = (
        '<|message_model|><|content_invoke_tool_json|>'
        '{"name":"bash","args":{"cmd":"ls"<|end_message|>'
    )
    parsed = trl._parse_inkling_raw_text_fallback(raw_all_missing)
    assert parsed is None or not parsed.get('tool_calls')

    # Complete, balanced JSON with recipient prefix parses cleanly without brace fabrication.
    raw_prefix_complete = (
        '<|message_model|>return_result<|content_invoke_tool_json|>'
        '{"status":"success","value":{"ok":true}}<|end_message|>'
    )
    parsed2 = trl._parse_inkling_raw_text_fallback(raw_prefix_complete)
    assert parsed2 is not None
    assert parsed2['tool_calls'][0]['function']['name'] == 'return_result'
    assert json.loads(parsed2['tool_calls'][0]['function']['arguments']) == {'status': 'success', 'value': {'ok': True}}


def test_proxy_record_captures_false_avoids_unbounded_per_episode_state():
    proxy = trl.TinkerSamplingProxy(
        sampling_client=object(),
        renderer=object(),
        tokenizer=object(),
        record_captures=False,
    )
    for i in range(5):
        ep = f'ep-{i}'
        assert proxy._next_turn_index(ep) == 0
        assert proxy._classify_invocation_role(ep, {}, [{'role': 'user', 'content': f'hi {i}'}]) == 'root'
    assert proxy._turn_counters == {}
    assert proxy._root_signatures == {}
    assert proxy._captures == {}


def test_scheduler_max_epochs_caps_cognitive_contrasts_and_resets_visits_on_load():
    cog = [
        {'id': 'c1a', 'family': 'math', 'contrast_id': 'pair1', 'contrast_branch': 'a'},
        {'id': 'c1b', 'family': 'math', 'contrast_id': 'pair1', 'contrast_branch': 'b'},
    ]
    base = [{'id': 'b1', 'family': 'math'}]
    buckets = trl.partition_tasks_by_rubric(base, cognitive_tasks=cog)
    sched = trl.RubricBatchScheduler(
        buckets,
        {'natlang_grpo': 1.0},
        seed=5,
        cognitive_contrast_share=1.0,
        bucket_max_epochs={'natlang_grpo': 1, 'cognitive_contrasts': 1},
    )
    drawn = sched.next_batch(10)
    # Each task drawn at most once across both buckets despite cognitive_contrast_share=1.0!
    assert len(drawn) <= 3
    counts: dict[str, int] = {}
    for _, row in drawn:
        counts[row['id']] = counts.get(row['id'], 0) + 1
    assert all(v <= 1 for v in counts.values())

    saved_empty = {
        'schema': 'natlang.tinker-scheduler-state/1',
        'step': 0,
        'cursors': {'natlang_grpo': 0, 'cognitive_contrasts': 0},
        'task_visits': {},
        'pending_contrast_partners': [],
    }
    sched.load_state_dict(saved_empty)
    assert sched.task_visits['natlang_grpo'] == {}
    assert sched.task_visits['cognitive_contrasts'] == {}


def test_evolve_architect_keeps_neuralese_active_and_architect_turns_trainable_with_populated_hint_bank(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    from tml_renderers import chat as tr_chat, tinker as tr_tinker
    from tml_renderers.renderers import Inkling2

    monkeypatch.setattr(trl, '_probe_native_state_endpoint_alive', lambda *_a, **_kw: True)

    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    task_row = {
        'id': 'arch_live_1',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_arch_live_1'],
        'evolve_spec': {
            'id': 'arch_live_1',
            'domain': 'software-engineering',
            'split': 'train',
            'prompt': 'Fix module',
            'sourceDir': str(tmp_path / 'src1'),
        },
    }
    renderer = Inkling2()
    arch_msgs = [
        {'role': 'system', 'content': 'You are inside this call: evolveDomainArchitect(taskPrompt)'},
        {'role': 'user', 'content': 'Inspect the failed attempt and edit KB.'},
    ]
    full_ml = tr_chat.MessageList.from_openai_chat_dicts(arch_msgs + [{'role': 'assistant', 'content': 'done'}])
    ex = renderer.render_for_sft(full_ml)[0]
    mi_full, _ = tr_tinker.training_example_to_tinker_model_input_and_weights(ex)
    full_toks = [int(t) for c in mi_full.chunks for t in c.tokens]
    _, p_ids, _ = trl.render_oai_request_to_inkling(arch_msgs, None, renderer)
    comp_toks = full_toks[len(p_ids):]

    class _FakeSampler:
        def sample(self, _mi, num_samples=1, sampling_params=None):
            _ = (num_samples, sampling_params)
            seq = SimpleNamespace(tokens=comp_toks, logprobs=[-0.1] * len(comp_toks), stop_reason='stop')
            return SimpleNamespace(result=lambda timeout=None: SimpleNamespace(sequences=[seq]))

    proxy = trl.TinkerSamplingProxy(
        _FakeSampler(),
        renderer,
        renderer.tokenizer,
        model_label='tinker://test',
        native_state_endpoint='http://127.0.0.1:9999',
    )
    proxy.port = 18080
    observed_configs: list[dict] = []

    def _fake_run(cmd, *, cwd=None, env=None, capture_output=True, text=True, timeout=None):
        _ = (cwd, capture_output, text, timeout)
        cfg_file = Path(env['NATLANG_CONFIG_HOME']) / 'config.json'
        assert cfg_file.is_file(), 'Expected config.json enabling neuraleseServer when proxy has native_state_endpoint'
        observed_configs.append(json.loads(cfg_file.read_text(encoding='utf-8')))
        # Simulate an on-policy evolveDomainArchitect turn hitting the proxy while hindsight_hints is populated!
        ep_key = env['NATLANG_SERVER'].rsplit('/ep/', 1)[1]
        proxy._handle_chat_completion(ep_key, {'messages': arch_msgs})
        out_dir = Path(cmd[cmd.index('--out') + 1])
        out_dir.mkdir(parents=True, exist_ok=True)
        return SimpleNamespace(
            returncode=0,
            stdout=json.dumps({
                'results': [{
                    'taskId': 'arch_live_1',
                    'initialPassed': False,
                    'finalPassed': True,
                    'initialScore': 0.0,
                    'finalScore': 1.0,
                    'architectIntervened': True,
                    'architectAdmitted': True,
                }],
            }),
            stderr='',
        )

    fake_cli = tmp_path / 'cli.js'
    fake_cli.write_text('', encoding='utf-8')
    grpo_turns, eps = trl.run_evolve_swe_group(
        task_row,
        group_id='g_arch_train',
        group_size=1,
        work_dir=tmp_path / 'work',
        proxy=proxy,
        rubric_kind='evolve_architect',
        enable_architect=True,
        evolve_domain=domain_dir,
        evolve_cli_path=fake_cli,
        hindsight_hints=[{'hint_text': 'Check imports before running pytest.'}],
        subprocess_run_fn=_fake_run,
    )
    assert len(observed_configs) == 1
    assert observed_configs[0]['profiles']['tinker-native']['neuraleseServer'] is True
    # Architect turn MUST remain trainable in grpo_turns even with populated hindsight hints!
    assert len(grpo_turns) == 1
    assert len(eps) == 1 and eps[0]['passed'] is True


def test_score_evolve_architect_no_change_failure_earns_zero():
    """Failing non-transfer architect episodes MUST earn 0.0 (never 0.02), whether or not they edited files."""
    sc_no_change = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        initial_score=0.0,
        final_score=0.0,
        architect_intervened=True,
        architect_admitted=False,
        changed_files=(),
    )
    sc_tried_and_failed = tr.score_evolve_architect_rubric(
        initial_passed=False,
        final_passed=False,
        initial_score=0.0,
        final_score=0.0,
        architect_intervened=True,
        architect_admitted=False,
        changed_files=('packages/sys-archives/tar.ts',),
    )
    assert sc_no_change.passed is False
    assert sc_no_change.reward == 0.0
    assert sc_tried_and_failed.reward == 0.0
    assert sc_no_change.reward <= sc_tried_and_failed.reward


def test_evolve_architect_retains_architect_and_retry_turns_and_splits_phase_credit(tmp_path: Path):
    """On-policy architect & retry_executor turns MUST remain trainable in GRPO, and phase credit assignment
    MUST ensure failed initial_executor attempts NEVER receive positive advantage from Architect repair."""
    ep_cfg = {'hindsight_retry_only': True, 'rubric_kind': 'evolve_architect'}
    msgs = [{'role': 'system', 'content': 'Domain prompt'}, {'role': 'user', 'content': 'Solve task'}]
    assert trl._should_inject_privileged_hindsight({'x_natlang_phase': 'architect'}, msgs, ep_cfg) is False
    assert trl._should_inject_privileged_hindsight({'x_natlang_phase': 'retry_executor'}, msgs, ep_cfg) is False
    assert trl._should_inject_privileged_hindsight({'x_natlang_phase': 'initial_executor'}, msgs, ep_cfg) is False

    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    task_row = {
        'id': 'arch_phase_1',
        'rubric_kind': 'evolve_architect',
        'family': 'lang-python',
        'source_groups': ['sg_arch_phase_1'],
        'evolve_spec': {
            'id': 'arch_phase_1',
            'domain': 'software-engineering',
            'split': 'train',
            'prompt': 'Fix module',
            'sourceDir': str(tmp_path / 'src_p1'),
        },
    }

    class _PhaseProxy:
        def configure_episode(self, ep_key: str, *, delegate_children: bool = False, explicit_child_only: bool = False) -> None:
            pass

        def get_sampling_client(self):
            return object(), 'tinker://inkling-phase'

        def episode_server_root(self, ep_key: str) -> str:
            return f'http://127.0.0.1:19995/ep/{ep_key}'

        def pop_episode_captures(self, ep_key: str):
            # s00: direct pass (initial_executor only)
            # s01: failed initial -> architect repaired -> retry passed
            # s02: failed initial -> architect failed -> retry failed
            if ep_key.endswith('evolve-s00'):
                return [
                    {'turn_index': 0, 'phase': 'initial_executor', 'prompt_ids': [1, 2], 'completion_ids': [10, 11], 'sampling_logprobs': [-0.1, -0.1], 'truncated': False},
                ], []
            return [
                {'turn_index': 0, 'phase': 'initial_executor', 'prompt_ids': [1, 2], 'completion_ids': [20, 21], 'sampling_logprobs': [-0.2, -0.2], 'truncated': False},
                {'turn_index': 1, 'phase': 'architect', 'prompt_ids': [5, 6], 'completion_ids': [30, 31], 'sampling_logprobs': [-0.15, -0.15], 'truncated': False},
                {'turn_index': 2, 'phase': 'retry_executor', 'prompt_ids': [7, 8], 'completion_ids': [40, 41], 'sampling_logprobs': [-0.12, -0.12], 'truncated': False},
            ], []

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        out_dir = Path(cmd[cmd.index('--out') + 1])
        ekey = out_dir.parent.name
        if ekey == 'evolve-s00':
            res = {'taskId': 'arch_phase_1', 'initialPassed': True, 'finalPassed': True, 'initialScore': 1.0, 'finalScore': 1.0}
        elif ekey == 'evolve-s01':
            res = {'taskId': 'arch_phase_1', 'initialPassed': False, 'finalPassed': True, 'initialScore': 0.0, 'finalScore': 1.0, 'architectIntervened': True, 'architectAdmitted': True}
        else:
            res = {'taskId': 'arch_phase_1', 'initialPassed': False, 'finalPassed': False, 'initialScore': 0.0, 'finalScore': 0.0, 'architectIntervened': True, 'architectAdmitted': False}
        return SimpleNamespace(returncode=0, stdout=json.dumps({'results': [res]}), stderr='')

    turns, eps = trl.run_evolve_swe_group(
        task_row,
        group_id='g_phase',
        group_size=3,
        work_dir=tmp_path / 'work_phase',
        proxy=_PhaseProxy(),
        rubric_kind='evolve_architect',
        enable_architect=True,
        evolve_domain=domain_dir,
        evolve_cli_path=tmp_path / 'cli.js',
        subprocess_run_fn=_fake_sub,
    )
    # Direct pass (s00) MUST strictly dominate fail-then-repair (s01) even after reward shaping!
    assert eps[0]['reward'] > eps[1]['reward'] > eps[2]['reward']

    # s01's failed initial_executor turn MUST have reward=0.0, passed=False (NOT s01's repair reward!)
    s01_init = [t for t in turns if t['episode_id'].endswith('evolve-s01') and t.get('phase') == 'initial_executor']
    s01_arch = [t for t in turns if t['episode_id'].endswith('evolve-s01') and t.get('phase') in ('architect', 'retry_executor')]
    assert len(s01_init) == 1 and s01_init[0]['reward'] == 0.0 and s01_init[0]['passed'] is False
    assert len(s01_arch) == 2 and all(t['reward'] > 0.70 and t['passed'] is True for t in s01_arch)

    datums, stats = tn.build_grpo_datums(turns, loss_fn='gspo', rl_think_weight=1.0, merge_prefix_chains=False, tinker_mod=tinker)
    assert stats['groups_with_spread'] == 1
    assert len(datums) == 7  # 1 (s00) + 3 (s01) + 3 (s02)
    adv_by_idx = [float(d.loss_fn_inputs['advantages'].tolist()[-1]) for d in datums]
    # d[0]=s00 init (>0), d[1]=s01 init (<0!), d[2]=s01 arch (>0!), d[3]=s01 retry (>0!),
    # d[4]=s02 init (<0!), d[5]=s02 arch (<0!), d[6]=s02 retry (<0!)
    assert adv_by_idx[0] > 0.0
    assert adv_by_idx[1] < 0.0
    assert adv_by_idx[2] > 0.0 and adv_by_idx[3] > 0.0
    assert adv_by_idx[4] < 0.0 and adv_by_idx[5] < 0.0 and adv_by_idx[6] < 0.0

    # Even when NO episode passes initially (only s01 repairs vs s02 fails), s01's failed initial turn MUST get 0 datums (never >0)!
    turns_no_direct = [t for t in turns if not t['episode_id'].endswith('evolve-s00')]
    d_nd, _ = tn.build_grpo_datums(turns_no_direct, loss_fn='gspo', rl_think_weight=1.0, merge_prefix_chains=False, tinker_mod=tinker)
    # Only the 4 architect/retry turns (s01 > 0, s02 < 0) train; both failed initial turns have zero spread and are skipped!
    assert len(d_nd) == 4
    nd_advs = [float(d.loss_fn_inputs['advantages'].tolist()[-1]) for d in d_nd]
    assert nd_advs[0] > 0.0 and nd_advs[1] > 0.0 and nd_advs[2] < 0.0 and nd_advs[3] < 0.0


def test_evolve_architect_shaping_preserves_direct_pass_dominance_over_repair():
    sc_direct = tr.score_evolve_architect_rubric(
        initial_passed=True, final_passed=True, transfer_passed=False,
        completion_tokens=12000, token_budget=12000, model_calls=30, call_budget=30,
    )
    sc_repair = tr.score_evolve_architect_rubric(
        initial_passed=False, final_passed=True, architect_intervened=True, architect_admitted=True,
        changed_files=['packages/a.ts'], applied_kb_count=2, transfer_passed=False,
        completion_tokens=500, token_budget=12000, model_calls=2, call_budget=30,
    )
    sc_fail = tr.score_evolve_architect_rubric(initial_passed=False, final_passed=False)
    eps = [
        {'rubric_kind': 'evolve_architect', 'initial_passed': True, 'passed': True, 'timed_out': False,
         'reward': sc_direct.reward, 'rubric_score': sc_direct, 'model_calls': 25, 'completion_tokens': 9000,
         'idiomatic_signals': tr.IdiomaticSignals(bash_calls=3).to_dict(), 'turns': []},
        {'rubric_kind': 'evolve_architect', 'initial_passed': False, 'passed': True, 'timed_out': False,
         'reward': sc_repair.reward, 'rubric_score': sc_repair, 'model_calls': 2, 'completion_tokens': 300,
         'idiomatic_signals': tr.IdiomaticSignals(natlang_eval_calls=3, rlm_primitive_calls=2).to_dict(), 'turns': []},
        {'rubric_kind': 'evolve_architect', 'initial_passed': False, 'passed': False, 'timed_out': False,
         'reward': sc_fail.reward, 'rubric_score': sc_fail, 'model_calls': 5, 'completion_tokens': 1000, 'turns': []},
    ]
    tr.apply_tinker_reward_shaping(eps, concise_pass_bonus=0.05, idiomatic_bonus=0.05, max_total_shaping_bonus=0.15)
    assert eps[0]['reward'] > eps[1]['reward']
    assert eps[1]['reward'] <= 0.94 + 1e-6


def test_evolve_respects_native_sandbox_git_vs_docker(tmp_path: Path):
    domain_dir = tmp_path / 'domain'
    (domain_dir / '.natlang').mkdir(parents=True)
    seen_sandboxes: list[str] = []

    def _fake_sub(cmd, *, cwd, env, capture_output, text, timeout):
        seen_sandboxes.append(cmd[cmd.index('--sandbox') + 1])
        return SimpleNamespace(returncode=0, stdout='{"results":[{"initialPassed":true,"finalPassed":true}]}', stderr='')

    git_task = {
        'id': 'git_native_task',
        'rubric_kind': 'evolve_swe',
        'source_groups': ['sg_git'],
        'evolve_spec': {
            'id': 'git_native_task',
            'domain': 'software-engineering',
            'split': 'train',
            'sandbox': 'git',
            'prompt': 'Fix python bug in git repo.',
            'sourceDir': str(tmp_path / 'src_git'),
        },
    }
    docker_task = {
        'id': 'docker_native_task',
        'rubric_kind': 'evolve_swe',
        'source_groups': ['sg_doc'],
        'evolve_spec': {
            'id': 'docker_native_task',
            'domain': 'software-engineering',
            'split': 'train',
            'sandbox': 'docker',
            'prompt': 'Fix container service.',
            'sourceDir': str(tmp_path / 'src_doc'),
        },
    }
    proxy = _make_fake_proxy()
    for t in (git_task, docker_task):
        trl.run_evolve_swe_group(
            t,
            group_id=f"g_{t['id']}",
            group_size=1,
            work_dir=tmp_path / f"w_{t['id']}",
            proxy=proxy,
            evolve_domain=domain_dir,
            evolve_image='natlang-swe-py312:v4',
            evolve_cli_path=tmp_path / 'cli.js',
            subprocess_run_fn=_fake_sub,
        )
    assert seen_sandboxes == ['git', 'docker']


def test_high_turn_context_rot_penalty_idiomatic_eval_with_bash_and_all_pass_gating():
    # 1. High-turn context-rot (>=20 turns non-passing) triggers budget_exhaustion_penalty in mixed group.
    rot_group = [
        {'passed': True, 'timed_out': False, 'outcome': 'task_success', 'reward': 1.0, 'model_calls': 4, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'high_turn_context_rot', 'reward': 0.0, 'model_calls': 22, 'turns': []},
        {'passed': False, 'timed_out': False, 'outcome': 'task_failure', 'reward': 0.0, 'model_calls': 5, 'turns': []},
    ]
    tr.apply_tinker_reward_shaping(rot_group, budget_exhaustion_penalty=0.10)
    assert rot_group[0]['reward'] == pytest.approx(1.0)
    assert rot_group[1]['reward'] == pytest.approx(-0.10)
    assert rot_group[1]['budget_exhaustion_penalty'] == pytest.approx(0.10)
    assert rot_group[2]['reward'] == pytest.approx(0.0)

    # 2. Idiomatic signals count read_file/write_file/RLM primitives and stop zeroing eval bonus when bash_calls > 0.
    turns = [
        {
            'invocation_role': 'root',
            'target': {
                'tool_calls': [
                    {'function': {'name': 'read_file', 'arguments': '{"path":"app.py"}'}},
                    {'function': {'name': 'eval', 'arguments': json.dumps({'code': 'const x = await spawnInspector("logs"); return await compressOutput(x);'})}},
                    {'function': {'name': 'write_file', 'arguments': '{"path":"app.py","content":"ok"}'}},
                    {'function': {'name': 'bash', 'arguments': '{"command":"pytest -q"}'}},
                ],
            },
        },
    ]
    sig = tr.extract_idiomatic_signals(turns, scored_row={'called_procedures_count': 1})
    assert sig.file_tool_calls == 2
    assert sig.rlm_primitive_calls == 2
    assert sig.natlang_eval_calls == 1
    assert sig.bash_calls == 1
    assert sig.mounted_proc_calls == 1
    bonus = tr.compute_idiomatic_bonus(sig, passed=True, cap=0.05)
    assert bonus > 0.02

    # 3. ALL_PASS_GATED_RUBRIC_BONUSES strips nested_proc and kb_used on all-pass groups.
    assert 'nested_proc' in tr.ALL_PASS_GATED_RUBRIC_BONUSES
    assert 'kb_used' in tr.ALL_PASS_GATED_RUBRIC_BONUSES
    sc_a = tr.score_evolve_swe_rubric(passed=True, called_procedures=1, applied_kb_count=2)
    sc_b = tr.score_evolve_swe_rubric(passed=True, called_procedures=0, applied_kb_count=0)
    all_pass = [
        {'passed': True, 'timed_out': False, 'reward': sc_a.reward, 'rubric_score': sc_a, 'turns': []},
        {'passed': True, 'timed_out': False, 'reward': sc_b.reward, 'rubric_score': sc_b, 'turns': []},
    ]
    tr.apply_tinker_reward_shaping(all_pass)
    assert all_pass[0]['reward'] == pytest.approx(1.0)
    assert all_pass[1]['reward'] == pytest.approx(1.0)


