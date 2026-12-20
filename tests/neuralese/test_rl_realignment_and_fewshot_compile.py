"""Fast CPU unit tests for:
  Part 1A: Adaptive priority-pool family spread gating (scripts/neuralese_data/grpo.py)
  Part 1B: Soft function instructions in live RL rollouts (grpo.py + lower_rollout_turns.py)
  Part 2:  End-to-end few-shot live per-program compiler benchmark (scripts/neuralese_data/eval_fewshot_program_compile.py)
"""
from __future__ import annotations

import collections
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/neuralese_data'))
sys.path.insert(0, str(ROOT / 'training/neuralese'))

import eval_fewshot_program_compile as efpc  # noqa: E402
import grpo  # noqa: E402
import lower_rollout_turns as lrt  # noqa: E402


# --------------------------------------------------------------------------- Helpers


def _write_jsonl(path: Path, rows: list[dict]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    return path


def _task_row(
    tid: str,
    family: str,
    *,
    split_group: str | None = None,
    source_groups: list[str] | None = None,
) -> dict:
    curriculum: dict = {'rl': {'qualification': 'qualified'}}
    if split_group is not None:
        curriculum['split_group'] = split_group
    row: dict = {'id': tid, 'family': family, 'split': 'train', 'curriculum': curriculum}
    if source_groups is not None:
        row['source_groups'] = source_groups
    return row


def _held_manifest(tmp_path: Path) -> Path:
    path = tmp_path / 'held-manifest.json'
    path.write_text(json.dumps({'tasks': [], 'excluded_split_groups': []}), encoding='utf-8')
    return path


def _write_group_rewards(work: Path, group_idx: int, task_id: str, family: str, rewards: list[float]) -> Path:
    gdir = work / 'groups' / f'g{group_idx:06d}'
    gdir.mkdir(parents=True, exist_ok=True)
    rows = [
        {
            'task_id': task_id,
            'family': family,
            'group': 0,
            'sample': i,
            'jolt_role': 'student',
            'outcome': 'passed' if r == 1.0 else 'failed',
            'reward': r,
        }
        for i, r in enumerate(rewards)
    ]
    _write_jsonl(gdir / 'rewards.jsonl', rows)
    return gdir


def _pool_args(
    tmp_path: Path,
    main_pool: Path,
    prio_pool: Path,
    held_manifest: Path,
    *,
    priority_adaptive_spread: bool = True,
    priority_adaptive_min_groups: int = 4,
    priority_adaptive_high_pass: float = 0.92,
    priority_adaptive_floor_weight: float = 0.1,
    priority_adaptive_window: int = 20,
    soft_instruction_share: float = 0.0,
) -> SimpleNamespace:
    return SimpleNamespace(
        pool=[str(main_pool)],
        priority_pool=[str(prio_pool)],
        priority_pool_share=1.0,
        priority_adaptive_spread=priority_adaptive_spread,
        priority_adaptive_min_groups=priority_adaptive_min_groups,
        priority_adaptive_high_pass=priority_adaptive_high_pass,
        priority_adaptive_floor_weight=priority_adaptive_floor_weight,
        priority_adaptive_window=priority_adaptive_window,
        soft_instruction_share=soft_instruction_share,
        held_manifest=str(held_manifest),
        exclude_manifest=[],
        task_ids=None,
        exclude_family_regex='',
        exclude_ids=[],
        no_default_errata=True,
        include_unqualified=False,
        seed=20261207,
        explore=0.4,
        explore_order='row',
        explore_wrapper_share=1.0,
        explore_held_weight=1.0,
        explore_shape_cap=0.0,
        pass_rates='',
        pass_band=(0.1, 0.9),
        pass_min_scored=2,
        max_model_requests=32,
        case_seconds=600,
        actor='http://127.0.0.1:9',
        extra_actor=[],
        slots=4,
        actor_store=str(tmp_path / 'actor'),
        memetic_tasks=None,
        memetic_share=0.0,
        teacher_attempts=0,
    )


# --------------------------------------------------------------------------- Part 1A: Adaptive priority-pool gating


def test_priority_adaptive_cli_defaults_and_validation():
    parsed = grpo.build_parser().parse_args(['train', '--work', '/tmp/w', '--checkpoint', '/tmp/c'])
    assert parsed.priority_adaptive_spread is True
    assert parsed.priority_adaptive_min_groups == 2
    assert parsed.priority_adaptive_high_pass == pytest.approx(0.80)
    assert parsed.priority_adaptive_floor_weight == pytest.approx(0.1)
    assert parsed.priority_adaptive_window == 20
    assert parsed.soft_instruction_share == pytest.approx(0.15)
    soft_opt_out = grpo.build_parser().parse_args([
        'train', '--work', '/tmp/w', '--checkpoint', '/tmp/c', '--soft-instruction-share', '0',
    ])
    assert soft_opt_out.soft_instruction_share == 0.0

    opt_out = grpo.build_parser().parse_args([
        'train', '--work', '/tmp/w', '--checkpoint', '/tmp/c',
        '--no-priority-adaptive-spread', '--soft-instruction-share', '0.25',
    ])
    assert opt_out.priority_adaptive_spread is False
    assert grpo.check_soft_instruction_share(opt_out.soft_instruction_share) == pytest.approx(0.25)

    for bad in (-0.1, 1.1, float('nan')):
        with pytest.raises(ValueError):
            grpo.check_soft_instruction_share(bad)
    with pytest.raises(ValueError):
        grpo.resolve_priority_adaptive_config(SimpleNamespace(priority_adaptive_min_groups=0))
    with pytest.raises(ValueError):
        grpo.resolve_priority_adaptive_config(SimpleNamespace(priority_adaptive_high_pass=0.0))
    with pytest.raises(ValueError):
        grpo.resolve_priority_adaptive_config(SimpleNamespace(priority_adaptive_floor_weight=-0.1))
    with pytest.raises(ValueError):
        grpo.resolve_priority_adaptive_config(SimpleNamespace(priority_adaptive_min_groups=6, priority_adaptive_window=4))


def test_priority_family_tracker_transitions_recovery_and_persistence():
    tracker = grpo.PriorityFamilyTracker(min_groups=4, high_pass=0.92, floor_weight=0.1, window=6)

    # Warmup (<4 groups): stays at weight 1.0
    for i in range(3):
        ev = tracker.record('escalate_rl', 8, 8, False, group_key=f'g{i}')
        assert ev is None
        assert tracker.weight('escalate_rl') == pytest.approx(1.0)
        assert tracker.family_info('escalate_rl')['status'] == 'warmup'

    # 4th group at 95%+ -> saturated, weight drops to 0.1, emits transition event
    ev = tracker.record('escalate_rl', 7, 8, True, group_key='g3')
    assert ev is not None and ev['status'] == 'saturated' and ev['weight'] == pytest.approx(0.1)
    assert tracker.weight('escalate_rl') == pytest.approx(0.1)

    # Stuck at 0% pass / 0 spread -> stuck_zero, weight drops to 0.1
    for i in range(4):
        ev = tracker.record('opaque_zero', 0, 8, False, group_key=f'z{i}')
    assert ev is not None and ev['status'] == 'stuck_zero' and ev['weight'] == pytest.approx(0.1)

    # Active family with spread stays at 1.0
    for i in range(4):
        tracker.record('active_fam', 4, 8, True, group_key=f'a{i}')
    assert tracker.family_info('active_fam')['status'] == 'active'
    assert tracker.weight('active_fam') == pytest.approx(1.0)

    # Recovery: once opaque_zero lands a single pass/spread, it un-throttles immediately back to 1.0!
    ev_recover = tracker.record('opaque_zero', 1, 8, True, group_key='z4')
    assert ev_recover is not None and ev_recover['status'] == 'active' and ev_recover['weight'] == pytest.approx(1.0)

    # Serialization + idempotent resume dedup
    saved = tracker.to_dict()
    restored = grpo.PriorityFamilyTracker(min_groups=4, high_pass=0.92, floor_weight=0.1, window=6)
    restored.load_dict(saved)
    assert restored.weight('escalate_rl') == pytest.approx(0.1)
    assert restored.weight('opaque_zero') == pytest.approx(1.0)
    # Replaying an already recorded group_key must be a no-op
    assert restored.record('escalate_rl', 0, 8, True, group_key='g3') is None
    assert restored.family_info('escalate_rl')['groups'] == 4


def test_collector_adaptive_priority_throttles_saturated_and_zero_spread_families(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(
        held_eval_mod,
        'training_exclusion_ids',
        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases),
    )

    held = _held_manifest(tmp_path)
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [_task_row('main-0', 'fam_main')])
    prio_rows = (
        [_task_row(f'esc-{i}', 'escalate_rl') for i in range(40)]
        + [_task_row(f'opq-{i}', 'opaque_zero') for i in range(40)]
        + [_task_row(f'act-{i}', 'active_learn') for i in range(40)]
    )
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', prio_rows)

    work = tmp_path / 'work'
    (work / 'groups').mkdir(parents=True)

    # Seed grpo-v15-like completed groups on disk before collector init (also tests resume reconstruction!)
    for i in range(4):
        _write_group_rewards(work, i, f'esc-{i}', 'escalate_rl', [1.0] * 8)
        _write_group_rewards(work, 10 + i, f'opq-{i}', 'opaque_zero', [0.0] * 8)
        _write_group_rewards(work, 20 + i, f'act-{i}', 'active_learn', [1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0])

    # 1. Adaptive enabled (default): active_learn gets ~83% (1.0 / 1.2) of priority draws; throttled get ~8% each.
    args_on = _pool_args(tmp_path, main_pool, prio_pool, held, priority_adaptive_spread=True)
    tasks, _ = grpo.load_tasks(args_on, work)
    prio_tasks = grpo.load_priority_tasks(args_on, tasks)
    c_on = grpo.Collector(args_on, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=prio_tasks)

    assert c_on.priority_tracker.family_info('escalate_rl')['status'] == 'saturated'
    assert c_on.priority_tracker.family_info('opaque_zero')['status'] == 'stuck_zero'
    assert c_on.priority_tracker.family_info('active_learn')['status'] == 'active'

    counts = collections.Counter(c_on._pick()['family'] for _ in range(600))
    assert counts['active_learn'] / 600 >= 0.75
    assert counts['escalate_rl'] / 600 <= 0.15
    assert counts['opaque_zero'] / 600 <= 0.15
    assert c_on.dynamic['priority_throttled_probes'] > 0

    # Ledger state round-trip preserves exact weights without double-counting disk groups
    saved_state = c_on.priority_family_state()
    c_resumed = grpo.Collector(
        args_on, tasks, work, '0' * 64, tmp_path / 'ts-host',
        priority_tasks=prio_tasks, priority_family_state=saved_state,
    )
    assert c_resumed.priority_tracker.family_info('escalate_rl')['groups'] == 4
    assert c_resumed.priority_tracker.family_info('opaque_zero')['groups'] == 4

    # 2. Opt-out (--no-priority-adaptive-spread): near-uniform round-robin across all 3 families (skipping only the 4
    # individually measured out-of-band tasks in escalate_rl and opaque_zero).
    args_off = _pool_args(tmp_path, main_pool, prio_pool, held, priority_adaptive_spread=False)
    c_off = grpo.Collector(args_off, tasks, work, '0' * 64, tmp_path / 'ts-host', priority_tasks=prio_tasks)
    counts_off = collections.Counter(c_off._pick()['family'] for _ in range(90))
    assert 26 <= counts_off['escalate_rl'] <= 34
    assert 26 <= counts_off['opaque_zero'] <= 34
    assert 26 <= counts_off['active_learn'] <= 34


# --------------------------------------------------------------------------- Part 1B: Soft function instructions in RL


def test_soft_instruction_share_env_and_passthrough_lowering(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(grpo, 'held_role_paths', lambda: [])
    import natlang_neuralese.rl.held_eval as held_eval_mod
    monkeypatch.setattr(
        held_eval_mod,
        'training_exclusion_ids',
        lambda cases, held_manifest=None, *, extra=(), repo=None: held_eval_mod.exclusion_ids(held_manifest, cases),
    )

    held = _held_manifest(tmp_path)
    main_pool = _write_jsonl(tmp_path / 'main.jsonl', [_task_row('t-0', 'fam_a')])
    prio_pool = _write_jsonl(tmp_path / 'prio.jsonl', [])
    work = tmp_path / 'work'
    (work / 'groups').mkdir(parents=True)

    args_off = _pool_args(tmp_path, main_pool, prio_pool, held, soft_instruction_share=0.0)
    tasks, _ = grpo.load_tasks(args_off, work)
    c_off = grpo.Collector(args_off, tasks, work, '0' * 64, tmp_path / 'ts-host')
    assert 'NATLANG_SOFT_INSTRUCTION_SHARE' not in c_off.env

    args_on = _pool_args(tmp_path, main_pool, prio_pool, held, soft_instruction_share=0.35)
    c_on = grpo.Collector(args_on, tasks, work, '0' * 64, tmp_path / 'ts-host')
    assert c_on.env['NATLANG_SOFT_INSTRUCTION_SHARE'] == '0.35'

    # Verify lower_rollout_turns lowers a soft-instruction block_write into a differentiable passthrough source!
    block_id = 'nzs1_' + 'a' * 52
    episode = {
        'execution_graph': [
            {
                'kind': 'block_write',
                'block': block_id,
                'source_kind': 'soft-instruction',
                'source_capture': {
                    'segments': [{'kind': 'tokens', 'token_ids': [10, 11, 100, 20, 21, 22, 101, 30]}],
                    'payload_start': 3,
                    'payload_stop': 6,
                },
            }
        ],
        'turns': [
            {
                'invocation_id': 'call-1',
                'sampling': {
                    'policy': {'checkpoint_sha256': 'a' * 64},
                    'prompt': [
                        {'kind': 'tokens', 'token_ids': [1, 2], 'producing': [False, False]},
                        {'kind': 'native_state', 'id': block_id, 'token_count': 3},
                        {'kind': 'tokens', 'token_ids': [3], 'producing': [False]},
                    ],
                    'samples': [
                        {'token_id': 42, 'logp': -0.25, 'input_role': 'ordinary'},
                        {'token_id': 43, 'logp': -0.35, 'input_role': 'ordinary'},
                    ],
                },
            }
        ],
    }
    stats = collections.Counter()
    rows = lrt.episode_turns(episode, stats)
    assert len(rows) == 1
    assert stats['soft_instruction_writes'] == 1
    assert stats['passthrough_imports'] == 1
    assert rows[0]['imports'] == [(2, block_id)]
    assert block_id in rows[0]['sources']
    assert rows[0]['sources'][block_id]['start'] == 3 and rows[0]['sources'][block_id]['stop'] == 6


# --------------------------------------------------------------------------- Part 2: Few-shot live per-program compiler benchmark


def test_fewshot_verify_disjoint_sets_fails_closed():
    train = [_task_row('tr-1', 'fam_p', split_group='sg-tr', source_groups=['src-tr'])]
    held = [_task_row('hd-1', 'fam_p', split_group='sg-hd', source_groups=['src-hd'])]
    cross = [_task_row('cr-1', 'fam_other', split_group='sg-cr', source_groups=['src-cr'])]

    ok = efpc.verify_disjoint_sets('prog_p', train, held, cross)
    assert ok['disjoint_verified'] is True

    # Overlapping task ID
    with pytest.raises(ValueError, match='task ID overlap'):
        efpc.verify_disjoint_sets('prog_p', train, [_task_row('tr-1', 'fam_p', split_group='sg-x')], cross)

    # Overlapping split_group
    with pytest.raises(ValueError, match='split_group overlap'):
        efpc.verify_disjoint_sets('prog_p', train, [_task_row('hd-2', 'fam_p', split_group='sg-tr')], cross)

    # Overlapping source_groups
    with pytest.raises(ValueError, match='source_group overlap'):
        efpc.verify_disjoint_sets('prog_p', train, [_task_row('hd-2', 'fam_p', source_groups=['src-tr'])], cross)

    # Cross-program family collision
    with pytest.raises(ValueError, match='shares family'):
        efpc.verify_disjoint_sets('prog_p', train, held, [_task_row('cr-2', 'fam_p')])


def test_fewshot_benchmark_end_to_end_mocked_actor(tmp_path: Path):
    # Prepare 1 target program with K=4 native train episodes + 4 disjoint held test cases + 3 cross-program cases.
    header_msg = (
        'You are inside this call: solve(x: string): string\n\n'
        'Instructions:\nSolve the structured ticket routing task accurately.\n\n'
        'In eval you can use x; the first eval below declares them.'
    )
    train_eps = [
        {
            'task_id': f'tr-{i}',
            'key': f'tr-{i}#0',
            'verified': True,
            'reward': 1.0,
            'turns': [
                {
                    'invocation_id': f'call-{i}',
                    'messages': [
                        {'role': 'system', 'content': 'System prompt'},
                        {'role': 'user', 'content': header_msg},
                    ],
                    'tools': [],
                    'target': {
                        'role': 'assistant',
                        'content': f'answer-{i}',
                        'tool_calls': [{'id': 'c0', 'type': 'function',
                                        'function': {'name': 'return_result', 'arguments': '{"value":"ok"}'}}],
                    },
                }
            ],
        }
        for i in range(4)
    ]
    train_ep_path = _write_jsonl(tmp_path / 'prog_a_train.jsonl', train_eps)
    train_cases = [_task_row(f'tr-{i}', 'fam_ticket', split_group=f'sg-tr-{i}') for i in range(4)]
    held_cases = [_task_row(f'hd-{i}', 'fam_ticket', split_group=f'sg-hd-{i}') for i in range(4)]
    cross_cases = [_task_row(f'cr-{i}', 'fam_unrelated', split_group=f'sg-cr-{i}') for i in range(3)]

    dummy_ckpt = tmp_path / 'checkpoint.pt'
    dummy_ckpt.write_bytes(b'dummy-ckpt-bytes')

    prog = efpc.ProgramSpec(
        program_id='ticket_router',
        family='fam_ticket',
        train_cases=train_cases,
        held_cases=held_cases,
        train_episodes_path=train_ep_path,
        site_id='ticket_router:solve',
    )

    recorded_http: list[tuple[str, str, dict | None]] = []
    uploaded_releases: list[tuple[str, Path]] = []
    runner_calls: list[dict] = []

    def fake_attest(endpoint: str, *, compile_site_url: str | None = None, timeout: float = 30.0) -> dict:
        return {
            'endpoint': endpoint.rstrip('/'),
            'policy_id': 'p' * 64,
            'checkpoint_sha256': efpc.sha256_file_hex(dummy_ckpt),
            'architecture': 'lfm3',
            'capabilities': ['chat', 'native.adapters', 'compiler.compile-site'],
            'native_state_enabled': True,
            'compile_site_url': (compile_site_url or endpoint).rstrip('/'),
            'compile_site_health': {'ok': True, 'supportsRecordSupport': True},
        }

    def fake_http_json(url: str, *, method: str = 'GET', payload: dict | None = None, **kwargs) -> dict:
        recorded_http.append((method, url, payload))
        if url.endswith('/support/record'):
            return {'ok': True, 'recorded': True}
        if url.endswith('/compile-site'):
            return {
                'adapterId': 'nnt1_' + 'b' * 52,
                'nativeStateId': 'nzs1_' + 'c' * 52,
                'cacheKey': 'k' * 64,
            }
        return {'ok': True}

    def fake_tune_build(plan_path: Path, build_out: Path) -> dict:
        plan = json.loads(plan_path.read_text(encoding='utf-8'))
        assert plan['softStates'] is True
        assert plan['recipe']['parameterization'] == 'native-subspace'
        assert plan['recipe']['target_classes'] == ['attention']
        assert plan['recipe']['anchor_kl'] == pytest.approx(0.05)
        assert plan['recipe']['prox_lambda'] == pytest.approx(1e-3)
        assert plan['recipe']['episode_balanced'] is True
        assert plan['recipe']['query_gate'] is True
        assert plan['recipe']['min_query_gain'] == pytest.approx(2e-4)
        assert plan['recipe']['level_lr_scale']['tree'] == pytest.approx(0.25)
        # Verify emitted rows carry extracted texts.instructions so tune.build produces real softStates.
        emitted_rows = [json.loads(line) for line in Path(plan['rows']).read_text(encoding='utf-8').splitlines() if line.strip()]
        assert emitted_rows and all((r.get('texts') or {}).get('instructions') == 'Solve the structured ticket routing task accurately.' for r in emitted_rows)
        build_out.mkdir(parents=True, exist_ok=True)
        (build_out / 'artifacts').mkdir(exist_ok=True)
        (build_out / 'states').mkdir(exist_ok=True)
        res = {
            'schema': 'natlang.tune.build-result/1',
            'accepted': True,
            'artifacts': [{'artifact': 'nnt1_' + 'd' * 52}],
            'softStates': [{'binding': 'program', 'kind': 'instructions', 'state': 'nzs1_' + 'e' * 52}],
            'softStateFiles': {'nzs1_' + 'e' * 52: 'states/' + 'nzs1_' + 'e' * 52 + '.nzs'},
        }
        (build_out / 'result.json').write_text(json.dumps(res), encoding='utf-8')
        return res

    def fake_upload_release(endpoint: str, release_dir: Path) -> dict:
        uploaded_releases.append((endpoint, release_dir))
        res = json.loads((release_dir / 'result.json').read_text(encoding='utf-8'))
        return {
            'release_dir': str(release_dir),
            'result_sha256': 'r' * 64,
            'artifact_ids': [a['artifact'] for a in res['artifacts']],
            'uploaded_artifacts': [a['artifact'] for a in res['artifacts']],
            'soft_states': res['softStates'],
            'uploaded_states': [s['state'] for s in res['softStates']],
        }

    def fake_case_runner(cases, run_dir: Path, **kwargs) -> dict:
        run_dir.mkdir(parents=True, exist_ok=True)
        runner_calls.append({'arm': kwargs['arm'], 'program_id': kwargs['program_id'],
                             'adapters': kwargs['adapters'], 'compile_site_url': kwargs['compile_site_url'],
                             'prompt_states_dir': kwargs.get('prompt_states_dir'),
                             'program_weights_dir': kwargs.get('program_weights_dir'),
                             'match_seeds_from': kwargs['match_seeds_from']})
        arm = kwargs['arm']
        samples = kwargs['samples']
        episodes = []
        for idx, row in enumerate(cases):
            for s in range(samples):
                seed = kwargs['seed_base'] + idx * 100 + s
                if arm == 'baseline' and kwargs['program_id'] == 'ticket_router':
                    passed = (idx % 2 == 0)
                    calls, ptok, ctok = 6, 4800, 720
                elif arm == 'compiled' and kwargs['program_id'] == 'ticket_router':
                    assert kwargs['adapters'] and len(kwargs['adapters']) == 2
                    assert kwargs['compile_site_url'] == 'http://mock-actor:8460'
                    assert kwargs['match_seeds_from'] is not None
                    # binding:'program' soft states MUST route via program_weights_dir, NOT prompt_states_dir!
                    assert kwargs.get('program_weights_dir') is not None
                    assert kwargs.get('prompt_states_dir') is None
                    passed = True
                    calls, ptok, ctok = 3, 2400, 360
                else:
                    # Cross-program regression set: MUST NOT receive target adapters; identical baseline vs after.
                    assert kwargs['adapters'] is None
                    passed = (idx != 1)
                    calls, ptok, ctok = 4, 3000, 400
                episodes.append({
                    'task_id': row['id'],
                    'family': row['family'],
                    'sample': s,
                    'key': f'{row["id"]}#{s}',
                    'root_seed': seed,
                    'outcome': 'passed' if passed else 'failed',
                    'reward': 1.0 if passed else 0.0,
                    'passed': passed,
                    'ran': True,
                    'scored': True,
                    'infra_lost': False,
                    'timed_out': False,
                    'call_count': calls,
                    'prompt_tokens': ptok,
                    'completion_tokens': ctok,
                    'elapsed_seconds': 2.5,
                })
        return {
            'dir': str(run_dir),
            'sealed_queue': str(run_dir / 'sealed-queue.jsonl'),
            'elapsed_seconds': 1.0,
            'episodes': episodes,
            'summary': efpc.aggregate_episode_metrics(episodes),
        }

    out_dir = tmp_path / 'bench_out'
    receipt = efpc.run_benchmark(
        programs=[prog],
        cross_cases=cross_cases,
        endpoint='http://mock-actor:8460',
        out_dir=out_dir,
        compile_mode='both',
        checkpoint=dummy_ckpt,
        samples=2,
        actor_attester=fake_attest,
        case_runner=fake_case_runner,
        http_json=fake_http_json,
        upload_release=fake_upload_release,
        run_tune_build=fake_tune_build,
    )

    # Receipt persisted and schema matches
    receipt_path = out_dir / 'receipt.json'
    assert receipt_path.is_file()
    assert receipt['schema'] == efpc.RECEIPT_SCHEMA

    # KB support overlay recorded for all 4 train episodes + T3 compile-site invoked with held exclusions
    support_posts = [p for m, u, p in recorded_http if m == 'POST' and u.endswith('/support/record')]
    compile_posts = [p for m, u, p in recorded_http if m == 'POST' and u.endswith('/compile-site')]
    assert len(support_posts) == 4
    assert len(compile_posts) == 1
    assert set(compile_posts[0]['excludeTasks']) == {'hd-0', 'hd-1', 'hd-2', 'hd-3'}
    assert len(uploaded_releases) == 1

    # Paired target improvement verified (+0.50 pass rate, -50% calls, -50% prompt & completion tokens, matched seeds)
    target_cmp = receipt['overall_target']
    assert target_cmp['matched_seeds'] is True
    assert target_cmp['before']['pass_rate'] == pytest.approx(0.5)
    assert target_cmp['after']['pass_rate'] == pytest.approx(1.0)
    assert target_cmp['delta_pass_rate'] == pytest.approx(0.5)
    assert target_cmp['delta_call_count_pct'] == pytest.approx(-50.0)
    assert target_cmp['delta_prompt_tokens_pct'] == pytest.approx(-50.0)
    assert target_cmp['delta_completion_tokens_pct'] == pytest.approx(-50.0)
    assert target_cmp['paired_wins'] == 4 and target_cmp['paired_losses'] == 0

    # Cross-program invariance verified (0.0 delta, matched seeds, no target adapters passed)
    assert receipt['cross_program']['invariant'] is True
    assert receipt['cross_program']['comparison']['delta_pass_rate'] == pytest.approx(0.0)
    assert receipt['cross_program']['comparison']['matched_seeds'] is True
    # Config fields recorded in receipt
    assert receipt['config']['parameterization'] == 'native-subspace'
    assert receipt['config']['target_classes'] == ['attention']
    assert receipt['config']['anchor_kl'] == pytest.approx(0.05)
    assert receipt['config']['prox_lambda'] == pytest.approx(1e-3)
    assert receipt['config']['episode_balanced'] is True
    assert receipt['config']['query_gate'] is True
    assert receipt['config']['min_query_gain'] == pytest.approx(2e-4)
    assert receipt['config']['level_lr_scale'] == pytest.approx(0.25)


def test_fewshot_query_gate_rejection_soft_only_and_program_weights_routing(tmp_path: Path):
    # 1. CLI defaults and flag overrides
    parsed = efpc.build_parser().parse_args(['--spec', 's.json', '--endpoint', 'http://e', '--out', 'o'])
    assert parsed.min_train_episodes == 3
    assert parsed.parameterization == 'native-subspace'
    assert parsed.target_classes == 'attention'
    assert parsed.anchor_kl == pytest.approx(0.05)
    assert parsed.prox_lambda == pytest.approx(1e-3)
    assert parsed.episode_balanced is True
    assert parsed.query_gate is True
    assert parsed.min_query_gain == pytest.approx(2e-4)
    assert parsed.level_lr_scale == pytest.approx(0.25)

    overridden = efpc.build_parser().parse_args([
        '--spec', 's.json', '--endpoint', 'http://e', '--out', 'o',
        '--parameterization', 'soft-only', '--target-classes', 'all',
        '--no-episode-balanced', '--no-query-gate', '--min-query-gain', '0.0', '--level-lr-scale', '0.5',
    ])
    assert overridden.parameterization == 'soft-only'
    assert efpc._parse_target_classes(overridden.target_classes) is None
    assert overridden.episode_balanced is False
    assert overridden.query_gate is False
    assert overridden.min_query_gain == pytest.approx(0.0)
    assert overridden.level_lr_scale == pytest.approx(0.5)

    # 2. Query gate rejection: accepted=False -> no upload, no degraded adapter/program_weights attached!
    header_msg = (
        'You are inside this call: solve(x: string): string\n\n'
        'Instructions:\nCompute the route.\n\n'
        'In eval you can use x; the first eval below declares them.'
    )
    train_eps = [
        {
            'task_id': f'tr-{i}', 'verified': True, 'reward': 1.0,
            'turns': [{
                'invocation_id': f'call-{i}',
                'messages': [{'role': 'system', 'content': 'sys'}, {'role': 'user', 'content': header_msg}],
                'tools': [],
                'target': {'role': 'assistant', 'content': 'ok',
                           'tool_calls': [{'id': 'c0', 'type': 'function',
                                           'function': {'name': 'return_result', 'arguments': '{"value":"ok"}'}}]},
            }],
        }
        for i in range(3)
    ]
    train_ep_path = _write_jsonl(tmp_path / 'train.jsonl', train_eps)
    prog = efpc.ProgramSpec(
        program_id='gated_prog', family='fam_gated',
        train_cases=[_task_row(f'tr-{i}', 'fam_gated', split_group=f'sg-tr-{i}') for i in range(3)],
        held_cases=[_task_row(f'hd-{i}', 'fam_gated', split_group=f'sg-hd-{i}') for i in range(2)],
        train_episodes_path=train_ep_path,
    )
    cross_cases = [_task_row('cr-0', 'fam_other', split_group='sg-cr-0')]
    ckpt = tmp_path / 'ckpt.pt'
    ckpt.write_bytes(b'ckpt')

    uploads = []
    seen_compiled = {}

    def fake_attest(endpoint, **_):
        return {'endpoint': endpoint, 'checkpoint_sha256': efpc.sha256_file_hex(ckpt), 'capabilities': ['native.adapters'],
                'native_state_enabled': True, 'compile_site_url': None}

    def rejecting_build(plan_path: Path, build_out: Path) -> dict:
        plan = json.loads(plan_path.read_text(encoding='utf-8'))
        # soft-only sets tree rank = 0
        assert plan['fewshot_parameterization'] == 'soft-only'
        assert plan['recipe']['ranks']['tree'] == 0
        build_out.mkdir(parents=True, exist_ok=True)
        res = {
            'schema': 'natlang.tune.build-result/1',
            'accepted': False,
            'artifacts': [],
            'softStates': [{'binding': 'program', 'kind': 'instructions', 'state': 'nzs1_' + 'x' * 52}],
            'receipt': {'query_gate': {'enabled': True, 'active': True, 'accepted': False, 'best_step': 0}},
        }
        (build_out / 'result.json').write_text(json.dumps(res), encoding='utf-8')
        return res

    def fake_runner(cases, run_dir: Path, **kwargs):
        run_dir.mkdir(parents=True, exist_ok=True)
        if kwargs['arm'] == 'compiled':
            seen_compiled.update(kwargs)
        eps = [{
            'task_id': r['id'], 'family': r['family'], 'sample': 0, 'key': f'{r["id"]}#0',
            'root_seed': 1, 'outcome': 'passed', 'reward': 1.0, 'passed': True, 'ran': True,
            'scored': True, 'infra_lost': False, 'timed_out': False, 'call_count': 2,
            'prompt_tokens': 100, 'completion_tokens': 20, 'elapsed_seconds': 1.0,
        } for r in cases]
        return {'dir': str(run_dir), 'episodes': eps, 'summary': efpc.aggregate_episode_metrics(eps)}

    receipt = efpc.run_benchmark(
        programs=[prog], cross_cases=cross_cases, endpoint='http://mock:8460', out_dir=tmp_path / 'out',
        compile_mode='tune', checkpoint=ckpt, samples=1, parameterization='soft-only',
        actor_attester=fake_attest, case_runner=fake_runner,
        upload_release=lambda e, d: uploads.append((e, d)) or {},
        run_tune_build=rejecting_build,
    )
    assert uploads == [], 'rejected tune.build must not be uploaded to actor'
    assert seen_compiled['adapters'] is None
    assert seen_compiled['program_weights_dir'] is None
    assert seen_compiled['prompt_states_dir'] is None
    tc = receipt['programs']['gated_prog']['compile']['tune_compile']
    assert tc['accepted'] is False and tc['rejected_reason'] == 'query_gate_rejected'

