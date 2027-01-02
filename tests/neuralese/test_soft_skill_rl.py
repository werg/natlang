"""Tests for continuous Neuralese soft-prompt & soft-skill RL driver and sleep_compiler softStates preservation."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / 'scripts' / 'neuralese_data'))

import sleep_compiler  # noqa: E402
import soft_skill_rl  # noqa: E402

SAMPLE_IDENTITY = {
    'architecture': 'lfm3',
    'checkpoint_sha256': 'a' * 64,
    'embedding_weight_sha256': 'b' * 64,
    'tokenizer_fingerprint': 'c' * 64,
}


def _make_fake_domain(tmp_path: Path) -> Path:
    dom = tmp_path / 'demo-domain'
    (dom / 'kernel').mkdir(parents=True)
    (dom / 'kernel' / 'solveTask.nl').write_text(
        '---\ndescription: Solve demo tasks.\nargs:\n  taskPrompt: string\nreturns: string\n---\nSolve carefully.\n',
        encoding='utf-8',
    )
    pkg = dom / 'packages' / 'demo-pkg'
    pkg.mkdir(parents=True)
    (pkg / 'natlang.json').write_text(
        json.dumps({
            'schema': 'natlang.package/v2',
            'name': 'demo-pkg',
            'version': '0.1.0',
            'include': ['SKILL.md', 'analyze.nl'],
            'domainPackage': {'domain': 'demo-domain', 'provides': ['analyze'], 'skill': 'SKILL.md'},
        }),
        encoding='utf-8',
    )
    (pkg / 'SKILL.md').write_text('# Demo Playbook\nAlways verify outputs deterministically.\n', encoding='utf-8')
    (pkg / 'analyze.nl').write_text(
        '---\ndescription: Analyze input.\nargs:\n  x: string\nreturns: string\n---\nAnalyze x.\n',
        encoding='utf-8',
    )
    return dom


def test_prepare_plan_and_group_split_builds_soft_skill_turns_and_rl_rollouts(tmp_path: Path) -> None:
    dom = _make_fake_domain(tmp_path)
    run_dir = tmp_path / 'evolve-run-1'
    run_dir.mkdir(parents=True)
    traj_path = run_dir / 'executor_trajectories.jsonl'
    rows = []
    for idx in range(6):
        rows.append({
            'domain': 'demo-domain',
            'taskId': f'task-{idx}',
            'sourceGroup': f'grp-{idx}',
            'split': 'train',
            'mountedPackages': ['demo-pkg'],
            'passed': True,
            'reward': 1.0,
            'trajectory': [
                {'role': 'user', 'content': f'Solve item {idx}'},
                {'role': 'assistant', 'content': f'Verified solution {idx}'},
            ],
            'nativeEpisode': {
                'task_id': f'task-{idx}',
                'group': f'grp-{idx // 2}',
                'turns': [
                    {'invocation_id': f'inv-{idx}', 'sampling': {'token_ids': [1, 2], 'logprobs': [-0.2, -0.3]}},
                ],
            },
        })
    # Also add a non-train row and a failed unverified turn (should drop from turns, keep in RL rollouts!)
    rows.append({
        'domain': 'demo-domain',
        'taskId': 'held-leak-task',
        'sourceGroup': 'held-grp',
        'split': 'held_eval',
        'mountedPackages': ['demo-pkg'],
        'passed': True,
        'reward': 1.0,
        'trajectory': [
            {'role': 'user', 'content': 'Held task'},
            {'role': 'assistant', 'content': 'Held answer'},
        ],
    })
    rows.append({
        'domain': 'demo-domain',
        'taskId': 'fail-rl-task',
        'sourceGroup': 'grp-0',
        'split': 'train',
        'mountedPackages': ['demo-pkg'],
        'passed': False,
        'reward': 0.0,
        'trajectory': [
            {'role': 'user', 'content': 'Hard task'},
            {'role': 'assistant', 'content': 'Wrong answer'},
        ],
        'nativeEpisode': {
            'task_id': 'fail-rl-task',
            'group': 'grp-0',
            'turns': [
                {'invocation_id': 'inv-fail', 'sampling': {'token_ids': [3, 4], 'logprobs': [-0.5, -0.6]}},
            ],
        },
    })
    traj_path.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')

    work = tmp_path / 'work'
    prep = soft_skill_rl.cmd_prepare(
        soft_skill_rl.build_parser().parse_args([
            'prepare',
            '--domain', str(dom),
            '--package', 'demo-pkg',
            '--run-dir', str(run_dir),
            '--out', str(work),
            '--eval-fraction', '0.33',
        ])
    )
    assert prep['counts']['dropped_non_train'] == 1
    assert prep['trainTurns'] >= 4
    assert prep['evalTurns'] >= 1
    assert prep['trainTurns'] + prep['evalTurns'] == 6
    # Native RL rollouts collect BOTH passing (6) and failing (1) training episodes, then strip
    # any rollouts whose task/group landed in held-out eval_turns (fail-closed anti-leakage).
    assert prep['counts']['rl_rollouts_collected'] == 7
    assert prep['rlRollouts'] >= 1
    assert prep['rlRollouts'] + prep['counts']['dropped_eval_leakage_rollouts'] == 7
    eval_roots_1 = {json.loads(l)['root'] for l in Path(prep['evalTurnsPath']).read_text().splitlines() if l.strip()}
    rl_roots_1 = {json.loads(l)['root'] for l in Path(prep['rlRolloutsPath']).read_text().splitlines() if l.strip()}
    assert eval_roots_1.isdisjoint(rl_roots_1)

    # Verify group disjointness between train and eval splits.
    train_groups = {json.loads(l)['source_group'] for l in Path(prep['trainTurnsPath']).read_text().splitlines() if l.strip()}
    eval_groups = {json.loads(l)['source_group'] for l in Path(prep['evalTurnsPath']).read_text().splitlines() if l.strip()}
    assert train_groups.isdisjoint(eval_groups)

    # Verify each turn includes both instructions AND disclosed SKILL.md for `tune.soft.place_states`.
    sample_turn = json.loads(Path(prep['trainTurnsPath']).read_text().splitlines()[0])
    assert sample_turn['binding'] == 'pkg:demo-domain/demo-pkg'
    assert 'packages/demo-pkg/SKILL.md' in sample_turn['texts']['skills']
    skill_text = sample_turn['texts']['skills']['packages/demo-pkg/SKILL.md']
    assert any(m['role'] == 'tool' and m['content'] == skill_text for m in sample_turn['messages'])

    # Plan generation: rank-0 pure continuous soft-skill RL with proximal trust-region & prefix robustness.
    plan_rep = soft_skill_rl.cmd_plan(
        soft_skill_rl.build_parser().parse_args([
            'plan',
            '--work', str(work),
            '--checkpoint', '/fake/ckpt.pt',
            '--lora-rank', '0',
            '--prox-lambda', '0.08',
            '--soft-prefix-share', '0.5',
            '--rl-mode', 'grpo',
        ])
    )
    plan = json.loads(Path(plan_rep['planPath']).read_text())
    assert plan['softStates'] is True
    assert plan['recipe']['ranks'] == {'tree': 0, 'folder': 0, 'lambda': 0}
    assert plan['recipe']['prox_lambda'] == pytest.approx(0.08)
    assert plan['recipe']['soft_prefix_share'] == pytest.approx(0.5)
    assert plan['recipe']['rl_mode'] == 'grpo'
    assert plan_rep['hasRlRollouts'] is True


def test_paired_nll_report_and_publish_merge_into_weights_dir(tmp_path: Path) -> None:
    # Acceptance gate: must beat BOTH raw text AND primed state by >= min_gain.
    accepted = soft_skill_rl.paired_nll_report(
        {'text': [2.0, 2.2, 1.8], 'primed': [1.95, 2.15, 1.75], 'trained': [1.70, 1.90, 1.55]},
        min_gain=0.05,
    )
    assert accepted['accepted'] is True
    assert accepted['trained_vs_text']['lower_rows'] == 3

    rejected = soft_skill_rl.paired_nll_report(
        {'text': [2.0, 2.0], 'primed': [1.9, 1.9], 'trained': [1.95, 1.95]},
        min_gain=0.01,
    )
    assert rejected['accepted'] is False

    # Publish accepted soft-skill states into a fresh rank-0 weights directory,
    # ensuring unreferenced intermediate `.nzs`/`.nnt` optimizer artifacts are NOT copied.
    dom = _make_fake_domain(tmp_path)
    build = tmp_path / 'build'
    (build / 'states').mkdir(parents=True)
    (build / 'artifacts').mkdir(parents=True)
    sid_instr = 'nzs1_' + '1' * 52
    sid_skill = 'nzs1_' + '2' * 52
    (build / 'states' / f'{sid_instr}.nzs').write_bytes(b'fake-nzs-instructions')
    (build / 'states' / f'{sid_skill}.nzs').write_bytes(b'fake-nzs-skill')
    (build / 'states' / ('nzs1_' + '9' * 52 + '.nzs')).write_bytes(b'stale-step1-intermediate')
    (build / 'artifacts' / ('nnt1_' + '8' * 52 + '.nnt')).write_bytes(b'optimizer-grad-bloat')
    (build / 'result.json').write_text(
        json.dumps({
            'schema': 'natlang.tune.build-result/1',
            'softStates': [
                {'binding': 'pkg:demo-domain/demo-pkg', 'kind': 'instructions', 'state': sid_instr, 'textSha256': 'd' * 64},
                {'binding': 'pkg:demo-domain/demo-pkg', 'kind': 'skill', 'target': 'packages/demo-pkg/SKILL.md', 'state': sid_skill, 'textSha256': 'e' * 64},
            ],
            'receipt': {'base_native_identity': SAMPLE_IDENTITY},
        }),
        encoding='utf-8',
    )
    eval_path = tmp_path / 'eval.json'
    eval_path.write_text(json.dumps(accepted), encoding='utf-8')

    pub = soft_skill_rl.cmd_publish(
        soft_skill_rl.build_parser().parse_args([
            'publish',
            '--domain', str(dom),
            '--package', 'demo-pkg',
            '--build', str(build),
            '--eval-report', str(eval_path),
        ])
    )
    assert pub['published'] is True
    assert pub['soft_state_count'] == 2
    assert pub['preserved_lora_artifacts'] == 0

    wdir = dom / 'packages' / 'demo-pkg' / '.natlang' / 'weights'
    manifest = json.loads((wdir / 'manifest.json').read_text())
    result = json.loads((wdir / 'result.json').read_text())
    assert manifest['schema'] == 'natlang.adapters/v1'
    assert len(manifest['softStates']) == 2
    assert len(result['softStates']) == 2
    assert result['softStateFiles'][sid_skill] == f'states/{sid_skill}.nzs'
    assert (wdir / 'states' / f'{sid_skill}.nzs').is_file()
    assert not (wdir / 'states' / ('nzs1_' + '9' * 52 + '.nzs')).exists()
    assert not list((wdir / 'artifacts').glob('*.nnt')) if (wdir / 'artifacts').exists() else True

    # Refuses publication when held-out eval did NOT accept (unless --force).
    bad_eval = tmp_path / 'eval_bad.json'
    bad_eval.write_text(json.dumps(rejected), encoding='utf-8')
    blocked = soft_skill_rl.cmd_publish(
        soft_skill_rl.build_parser().parse_args([
            'publish',
            '--domain', str(dom),
            '--package', 'demo-pkg',
            '--build', str(build),
            '--eval-report', str(bad_eval),
        ])
    )
    assert blocked['published'] is False
    assert blocked['reason'] == 'heldout_eval_not_accepted'


def test_prepare_strips_eval_group_leakage_from_rl_rollouts(tmp_path: Path) -> None:
    dom = _make_fake_domain(tmp_path)
    run_dir = tmp_path / 'run_leak'
    run_dir.mkdir()
    rows = []
    for idx in range(5):
        tid = f'task-leak-{idx}'
        grp = f'grp-leak-{idx}'
        rows.append({
            'taskId': tid,
            'sourceGroup': grp,
            'mountedPackages': ['demo-pkg'],
            'passed': True,
            'reward': 1.0,
            'messages': [
                {'role': 'user', 'content': f'Solve {tid}'},
                {'role': 'assistant', 'content': f'Solved {tid} cleanly'},
            ],
            'nativeEpisode': {
                'task_id': tid,
                'group': grp,
                'turns': [
                    {
                        'invocation_id': f'inv-{idx}',
                        'sampling': {'token_ids': [1, 2, 3], 'logprobs': [-0.1, -0.2, -0.1]},
                    }
                ],
            },
        })
    (run_dir / 'executor_trajectories.jsonl').write_text(
        ''.join(json.dumps(r) + '\n' for r in rows),
        encoding='utf-8',
    )
    work = tmp_path / 'work_leak'
    prep = soft_skill_rl.cmd_prepare(
        soft_skill_rl.build_parser().parse_args([
            'prepare',
            '--domain', str(dom),
            '--package', 'demo-pkg',
            '--run-dir', str(run_dir),
            '--out', str(work),
            '--eval-fraction', '0.4',
        ])
    )
    eval_rows = [json.loads(l) for l in Path(prep['evalTurnsPath']).read_text().splitlines() if l.strip()]
    rl_rows = [json.loads(l) for l in Path(prep['rlRolloutsPath']).read_text().splitlines() if l.strip()]
    eval_roots = {r['root'] for r in eval_rows}
    rl_roots = {r['root'] for r in rl_rows}
    assert eval_roots, 'expected non-empty eval split'
    assert rl_roots, 'expected non-empty train RL rollouts'
    assert eval_roots.isdisjoint(rl_roots), f'eval leakage into rl_rollouts: {eval_roots & rl_roots}'
    assert prep['counts'].get('dropped_eval_leakage_rollouts', 0) >= len(eval_roots)


def test_prepare_includes_root_skill_and_kernel_nl_and_plan_sets_soft_exploration(tmp_path: Path) -> None:
    dom = _make_fake_domain(tmp_path)
    (dom / 'SKILL.md').write_text('# Root Domain Skill\nUse typed .nl workflows first.\n', encoding='utf-8')
    (dom / 'kernel' / 'verify.nl').write_text(
        '---\ndescription: Verify output.\nargs:\n  out: string\nreturns: string\n---\nCheck output.\n',
        encoding='utf-8',
    )
    run_dir = tmp_path / 'run_root_skill'
    run_dir.mkdir()
    rows = [
        {
            'taskId': f't-root-{i}',
            'sourceGroup': f'g-root-{i}',
            'mountedPackages': ['demo-pkg'],
            'passed': True,
            'reward': 1.0,
            'messages': [
                {'role': 'user', 'content': f'Do task {i}'},
                {'role': 'assistant', 'content': f'Completed task {i}'},
            ],
        }
        for i in range(4)
    ]
    (run_dir / 'executor_trajectories.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
    work = tmp_path / 'work_root'
    prep = soft_skill_rl.cmd_prepare(
        soft_skill_rl.build_parser().parse_args([
            'prepare',
            '--domain', str(dom),
            '--package', 'demo-pkg',
            '--run-dir', str(run_dir),
            '--out', str(work),
        ])
    )
    assert 'SKILL.md' in prep['skillTargets']
    assert 'kernel/verify.nl' in prep['skillTargets']
    assert 'packages/demo-pkg/SKILL.md' in prep['skillTargets']
    sample = json.loads(Path(prep['trainTurnsPath']).read_text().splitlines()[0])
    assert 'SKILL.md' in sample['texts']['skills']
    assert 'packages/demo-pkg/SKILL.md' in sample['texts']['skills']
    plan_rep = soft_skill_rl.cmd_plan(
        soft_skill_rl.build_parser().parse_args([
            'plan',
            '--work', str(work),
            '--checkpoint', '/fake/ckpt.pt',
            '--soft-explore-std', '0.03',
        ])
    )
    plan = json.loads(Path(plan_rep['planPath']).read_text())
    assert plan['exploration'] == {'soft_state_std': pytest.approx(0.03), 'keep_anchor': True}


def test_run_domain_discovers_packages_skips_sparse_and_prunes_intermediates(tmp_path: Path) -> None:
    dom = _make_fake_domain(tmp_path)
    # Add a second package with zero matching turns under strict matching.
    pkg2 = dom / 'packages' / 'empty-pkg'
    pkg2.mkdir(parents=True)
    (pkg2 / 'natlang.json').write_text(
        json.dumps({
            'schema': 'natlang.package/v2',
            'name': 'empty-pkg',
            'version': '0.1.0',
            'include': ['SKILL.md'],
            'domainPackage': {'domain': 'demo-domain', 'provides': ['noop'], 'skill': 'SKILL.md'},
        }),
        encoding='utf-8',
    )
    (pkg2 / 'SKILL.md').write_text('# Empty pkg\n', encoding='utf-8')

    run_dir = tmp_path / 'run_dom'
    run_dir.mkdir()
    rows = [
        {
            'taskId': f't-dom-{i}',
            'sourceGroup': f'g-dom-{i}',
            'mountedPackages': ['demo-pkg'],
            'passed': True,
            'reward': 1.0,
            'messages': [
                {'role': 'user', 'content': f'Do domain task {i}'},
                {'role': 'assistant', 'content': f'Solved domain task {i}'},
            ],
        }
        for i in range(6)
    ]
    (run_dir / 'executor_trajectories.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')

    work = tmp_path / 'work_dom'
    summary = soft_skill_rl.cmd_run_domain(
        soft_skill_rl.build_parser().parse_args([
            'run-domain',
            '--domain', str(dom),
            '--run-dir', str(run_dir),
            '--checkpoint', '/fake/ckpt.pt',
            '--work', str(work),
            '--strict-package-match',
            '--dry-run',
        ])
    )
    assert summary['totalPackages'] == 2
    assert summary['processedPackages'] == 1
    assert summary['results'][0]['package'] == 'demo-pkg'
    # Verify absolute --domain path normalizes to canonical `pkg:demo-domain/demo-pkg` binding!
    dom_plan = json.loads(Path(summary['results'][0]['plan']['planPath']).read_text(encoding='utf-8'))
    assert dom_plan['manifest']['bindings'][0]['id'] == 'pkg:demo-domain/demo-pkg'
    assert summary['skippedPackages'] == [
        {'package': 'empty-pkg', 'reason': 'insufficient_turns', 'trainTurns': 0, 'evalTurns': 0}
    ]
    assert (work / 'domain_soft_skill_summary.json').is_file()

    # Verify intermediate pruning deletes scratch + unreferenced .nnt/.nzs while preserving final state.
    pkg_work = work / 'demo-pkg'
    (pkg_work / 'store_scratch').mkdir(parents=True, exist_ok=True)
    (pkg_work / 'store_scratch' / 'tmp.bin').write_bytes(b'x' * 1024)
    (pkg_work / 'build' / 'states').mkdir(parents=True, exist_ok=True)
    (pkg_work / 'build' / 'artifacts').mkdir(parents=True, exist_ok=True)
    keep_sid = 'nzs1_' + 'a' * 52
    drop_sid = 'nzs1_' + 'b' * 52
    (pkg_work / 'build' / 'states' / f'{keep_sid}.nzs').write_bytes(b'keep-final')
    (pkg_work / 'build' / 'states' / f'{drop_sid}.nzs').write_bytes(b'drop-step0')
    (pkg_work / 'build' / 'artifacts' / 'nnt1_drop.nnt').write_bytes(b'drop-nnt')
    (pkg_work / 'build' / 'result.json').write_text(
        json.dumps({'softStates': [{'state': keep_sid}], 'artifacts': []}),
        encoding='utf-8',
    )
    pruned = soft_skill_rl._prune_build_scratch_and_intermediates(pkg_work)
    assert pruned['removedFiles'] == 3
    assert not (pkg_work / 'store_scratch').exists()
    assert (pkg_work / 'build' / 'states' / f'{keep_sid}.nzs').is_file()
    assert not (pkg_work / 'build' / 'states' / f'{drop_sid}.nzs').exists()
    assert not (pkg_work / 'build' / 'artifacts' / 'nnt1_drop.nnt').exists()


