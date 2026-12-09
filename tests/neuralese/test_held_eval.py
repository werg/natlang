"""Several held sets (plans/semantic-fp/09 B1): held-v3 stays the gate (``grpo.default_held``), every ``held-eval*``
registry role (held-v4, its reservations) is excluded from training by every path (``held_eval.training_exclusion_ids``,
``sft_sources.held_closure``)."""
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / 'scripts/neuralese_data'), str(REPO / 'training/neuralese'), str(REPO)]

from natlang_neuralese.common import data_registry  # noqa: E402
from natlang_neuralese.rl import held_eval  # noqa: E402


def row(i, group, source_groups=(), source_ids=()):
    return {'id': i, 'split': 'train', 'family': 'fam', 'source_groups': list(source_groups),
            'source_ids': list(source_ids), 'curriculum': {'split_group': group, 'rl': {'level': 0, 'family': 'fam'}}}


def pool():
    return [row('v3-held', 'g3'), row('v3-sib', 'g3'),
            row('v4-held', 'g4'), row('v4-sib', 'g4'), row('v4-src', 'gx', source_groups=['g4-source']),
            row('brief', 'ext-unit:x', source_groups=['design-brief-app-004']),
            row('brief-code', 'ext-unit:y', source_ids=['natlang:codebases:codebases/design_briefs/004-org-workbench:repair']),
            row('free', 'g9'), row('free2', 'g10', source_ids=['design_briefs/014-other'])]


def manifest(path, tasks, groups, cases, **extra):
    path.mkdir(parents=True, exist_ok=True)
    cases_path = path / 'cases.jsonl'
    cases_path.write_text(''.join(json.dumps(r) + '\n' for r in cases))
    body = {'schema': held_eval.MANIFEST_SCHEMA, 'tasks': [{'id': t} for t in tasks], 'excluded_split_groups': groups,
            'pool': {'path': str(cases_path), 'sha256': held_eval._sha256(cases_path)},
            'cases': {'path': 'cases.jsonl', 'sha256': held_eval._sha256(cases_path)}, **extra}
    (path / 'manifest.json').write_text(json.dumps(body))
    return path / 'manifest.json'


def reservations(path, **fields):
    path.write_text(json.dumps({'schema': held_eval.RESERVATIONS_SCHEMA, **fields}))
    return path


@pytest.mark.parametrize('field,value', [
    ('case_seconds', 120), ('max_model_requests', 40), ('max_turns', 40),
    ('seed_base', 200), ('cases_sha256', 'other'),
])
def test_strict_comparison_rejects_mismatched_execution(field, value):
    base = {'series': {'key': 'same'}, 'manifest_sha256': 'same', 'cases_sha256': 'pinned',
            'seed_base': 100, 'case_seconds': 60, 'max_model_requests': 20, 'max_turns': 20}
    with pytest.raises(ValueError, match=field.replace('seed_base', 'seed bases')):
        held_eval.compare(base, {**base, field: value}, strict_series=True)


def test_resuming_sealed_held_run_refuses_changed_cases(tmp_path):
    pinned = manifest(tmp_path / 'held', ['t'], ['g'], [row('t', 'g')])
    out = tmp_path / 'run'
    out.mkdir()
    cases = pinned.with_name('cases.jsonl')
    (out / 'run.json').write_text(json.dumps({
        'manifest': str(pinned), 'manifest_sha256': held_eval._sha256(pinned), 'cases': str(cases),
    }))
    (out / 'sealed-queue.jsonl').write_text('')
    cases.write_text(cases.read_text().replace('"fam"', '"bad"'))
    with pytest.raises(ValueError, match='held cases changed'):
        held_eval.run(out)


@pytest.fixture
def held(tmp_path, monkeypatch):
    rows = pool()
    v3 = manifest(tmp_path / 'held-v3', ['v3-held'], ['g3'], [rows[0]])
    res = reservations(tmp_path / 'reservations.json', groups=['design-brief-app-004'],
                       patterns=[r'(?:^|[/:])004-org-workbench(?:$|[/.:])'],
                       share_rules=[{'pattern': '^flagship:', 'share': 0.2, 'seed': 'held-v4-flagship'}])
    v4 = manifest(tmp_path / 'held-v4', ['v4-held'], ['g4'], [{**rows[2], 'source_groups': ['g4-source']}],
                  also_excludes=[{'path': str(v3), 'sha256': held_eval._sha256(v3)},
                                 {'path': str(res), 'sha256': held_eval._sha256(res)}])
    roles = [('held-eval', str(v3)), ('held-eval-semantic-fp', str(v4)), ('held-eval-semantic-fp-reservations', str(res))]
    monkeypatch.setattr(data_registry, 'role_prefix_paths', lambda prefix, repo=None: [r for r in roles if r[0].startswith(prefix)])
    monkeypatch.setattr(data_registry, 'role_path', lambda name, repo=None: dict(roles)[name])
    return SimpleNamespace(v3=v3, v4=v4, res=res, rows=rows)


def test_the_gate_stays_held_v3_and_every_held_role_is_excluded(held):
    import grpo
    assert grpo.default_held() == str(held.v3)
    assert grpo.held_role_paths() == [str(held.v3), str(held.v4), str(held.res)]
    excluded = held_eval.training_exclusion_ids(held.rows, grpo.default_held())
    # held-v3 and its split group, held-v4 and its split group, a row sharing a source group with a held-v4 case, and
    # the reserved design brief rows (by group and by path)
    assert excluded == {'v3-held', 'v3-sib', 'v4-held', 'v4-sib', 'v4-src', 'brief', 'brief-code'}
    # held-v4's own exclusion carries held-v3 and its reservations (also_excludes), with or without the registry
    assert held_eval.exclusion_ids(held.v4, held.rows) == excluded - {'v4-src'}


def test_a_reservation_needs_the_rows_and_reserves_a_fixed_share_of_flagship_groups(held):
    with pytest.raises(ValueError, match='pass the rows'):
        held_eval.exclusion_ids(held.res)
    rule = {'pattern': '^flagship:', 'share': 0.2, 'seed': 'held-v4-flagship'}
    groups = [f'flagship:pr-shepherd:case-{i}' for i in range(2000)]
    share = sum(held_eval.reservation_share_held(rule, g) for g in groups) / len(groups)
    assert 0.17 < share < 0.23
    spec = json.loads(held.res.read_text())
    flagged = [g for g in groups if held_eval.reservation_share_held(rule, g)]
    assert held_eval.reserved(spec, row('f', flagged[0]))
    assert not held_eval.reserved(spec, row('f', next(g for g in groups if g not in flagged)))
    assert not held_eval.reserved(spec, row('f', 'not-a-flagship:' + flagged[0]))


def test_grpo_selection_never_takes_a_held_v4_sibling_or_a_reserved_row(held):
    import grpo
    args = SimpleNamespace(pool=[str(write(held.v3.parent.parent / 'pool.jsonl', held.rows))], held_manifest=str(held.v3),
                           exclude_manifest=[], task_ids=None, exclude_family_regex=None, exclude_ids=[],
                           no_default_errata=True, seed=1, pass_rates=None, pass_band=(0.1, 0.9), pass_min_scored=1,
                           explore=None, max_model_requests=None, case_seconds=None)
    eligible, excluded = grpo.load_tasks(args)
    # v4-src shares a source group with a held-v4 row: the source-group sibling rule covers the new set too
    assert sorted(r['id'] for r in eligible) == ['free', 'free2'] and excluded == 7


def write(path, rows):
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows))
    return path


def test_sft_held_closure_covers_every_held_role_and_reservations(held):
    import sft_sources
    closure = sft_sources.held_closure(held.v3)
    assert {'v3-held', 'v4-held'} <= closure[0] and 'g4-source' in closure[1]
    assert sft_sources.held_hit('x', ['codebases/design_briefs/004-org-workbench/a.ts'], ['g9'], closure)
    assert sft_sources.held_hit('x', [], ['design-brief-app-004'], closure)
    assert not sft_sources.held_hit('x', ['design_briefs/014-other'], ['g9'], closure)
    tasks = {r['id']: r for r in held.rows}
    assert sft_sources.held_excluded_ids(held.v3, tasks, closure) >= {'v4-held', 'v4-sib', 'v4-src', 'brief', 'brief-code'}


def test_the_live_registry_keeps_held_v3_as_the_gate():
    roles = dict(data_registry.role_prefix_paths('held-eval'))
    assert roles['held-eval'] == data_registry.role_path('held-eval')
    assert roles['held-eval'].endswith('held-v3/manifest.json')
    assert 'held-eval-semantic-fp-reservations' in roles
    assert all(name.startswith('held-eval') for name in roles)


def test_an_authored_held_set_is_pinned_whole_and_refuses_an_exposed_row(tmp_path):
    rows = [{**row(f'h{i}', 'shared' if i < 3 else f'g{i}'), 'split': 'dev' if i % 2 else 'train'} for i in range(6)]
    cases = write(tmp_path / 'cases.jsonl', rows)
    manifest, held = held_eval.build_manifest(cases, avoid=set(), all_rows=True, reject={'h5'})
    # every row but the rejected one, whatever its split or split-group siblings
    assert [t['id'] for t in manifest['tasks']] == ['h0', 'h1', 'h2', 'h3', 'h4'] and len(held) == 5
    with pytest.raises(ValueError, match='exposed'):
        held_eval.build_manifest(cases, avoid=set(), avoid_groups={'shared'}, all_rows=True)


def test_held_eval_finalize_passes_zero_neuralese_bonus_so_score_json_has_no_bonus_episodes(tmp_path, monkeypatch):
    """held_eval.finalize must pass neuralese_bonus=0.0 to task_rollouts.score so non-RL held runs
    never report spurious bonus_episodes in score.json (even if turns carry sampling captures)."""
    import hashlib
    from natlang_neuralese.rl import task_rollouts

    run_dir = tmp_path / 'held_run'
    run_dir.mkdir()
    case = {
        'schema': 'natlang.program/2', 'id': 'held:nl:1', 'split': 'dev', 'family': 'fam',
        'source': 'synthetic', 'source_ids': ['s1'], 'source_groups': ['g1'], 'source_revisions': ['r1'],
        'semantics': {'entry': 'root.nl', 'files': {'root.nl': 'x'}, 'inputs': {}, 'expected': 'ok', 'oracle': 'exact'},
        'curriculum': {'split_group': 'g1', 'rl': {'level': 1, 'family': 'fam'},
                       'reference': {'root': [['return_result', {'status': 'success', 'value': 'ok'}]]}},
    }
    packet_bytes = (json.dumps(case) + '\n').encode()
    (run_dir / 'packet.jsonl').write_bytes(packet_bytes)
    (run_dir / 'preparation.json').write_text(json.dumps({
        'root_mode': 'student', 'packet_sha256': hashlib.sha256(packet_bytes).hexdigest(),
    }))
    entries = task_rollouts.build_queue(
        run_dir / 'packet.jsonl', 1, 2, run_dir, temperature=1.0, case_seconds=60,
        max_model_requests=8, max_turns=4, seed_base=0,
    )
    queue_text = ''.join(json.dumps(e) + '\n' for e in entries)
    (run_dir / 'queue.jsonl').write_text(queue_text)
    (run_dir / 'sealed-queue.jsonl').write_text(queue_text)
    (run_dir / 'workers').mkdir()
    (run_dir / 'workers' / 'w0.journal.jsonl').write_text(''.join(
        json.dumps({
            'event': 'finish', 'key': e['key'], 'status': 'ok', 'elapsed_seconds': 1.2, 'completion_tokens': 20,
        }) + '\n'
        for e in entries
    ))
    # Even a fully captured episode (sample 0) and partially captured episode (sample 1) with real between-call
    # Neuralese exchanges must report 0 bonus_episodes on held eval.
    captured_nl_result = {
        'trajectory': [
            {'phase': 'action', 'invocation_id': 'producer', 'context': [{'role': 'user', 'content': 'q'}],
             'assistant': {'content': 'ok', 'calls': []},
             'model_response': {'raw_calls': [], 'rl_sampling': {
                 'prompt': [{'kind': 'tokens', 'token_ids': [7], 'producing': [False]}],
                 'writes': [{'state_id': 'state'}]}}},
            {'phase': 'action', 'invocation_id': 'consumer', 'context': [{'role': 'user', 'content': 'q'}],
             'assistant': {'content': 'ok', 'calls': []},
             'model_response': {'raw_calls': [], 'rl_sampling': {
                 'prompt': [{'kind': 'tokens', 'token_ids': [8], 'producing': [False]},
                            {'kind': 'native_state', 'id': 'state'}],
                 'writes': []}}},
        ],
        'outcome': {
            'status': 'done', 'accepted': True,
            'execution_graph': [
                {'kind': 'model_turn', 'node': 'producer#turn1', 'call_id': 'producer', 'inputs': []},
                {'kind': 'model_turn', 'node': 'consumer#turn1', 'call_id': 'consumer', 'inputs': []},
                {'kind': 'block_write', 'node': 'writer', 'turn': 'producer#turn1', 'block': 'state', 'inputs': []},
                {'kind': 'block_read', 'node': 'reader', 'turn': 'consumer#turn1', 'block': 'state',
                 'inputs': [{'node': 'writer', 'block': 'state'}]},
            ],
        },
    }
    import copy
    partial_nl_result = copy.deepcopy(captured_nl_result)
    partial_nl_result['trajectory'][0]['model_response'].pop('rl_sampling')
    for entry, payload in zip(entries, (captured_nl_result, partial_nl_result)):
        out_path = run_dir / entry['output']
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload) + '\n')

    monkeypatch.setattr(held_eval, 'record_result', lambda *a, **k: None)
    spec = {
        'policy_id': 'deadbeef' * 8, 'manifest_sha256': 'a' * 64, 'series': {'key': 's'},
        'code': {'git_commit': '0' * 40}, 'endpoint': 'http://127.0.0.1:1', 'tasks': 1, 'samples': 2,
    }
    result = held_eval.finalize(run_dir, spec, started=0.0, complete=False)
    assert result['successes'] == 2
    assert result['neuralese_use_rate'] == pytest.approx(1.0)
    score_json = json.loads((run_dir / 'score.json').read_text())
    assert score_json['neuralese']['bonus'] == 0.0
    assert score_json['neuralese']['bonus_episodes'] == 0
    assert score_json['neuralese']['bonus_total'] == 0.0
    assert score_json['neuralese']['episodes_using_neuralese'] == 2
    assert score_json['neuralese']['exchanges'] == 2
