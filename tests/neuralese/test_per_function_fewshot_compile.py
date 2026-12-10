"""Targeted CPU unit tests for full per-function (tree / folder / lambda) few-shot compiler specialization:
  1. task_rollouts.rollout_turns propagates definition_id, function, and definition_source.
  2. native_adapters.lowrank_factors folds same-basis xs adapters inside max_rank with exact numerical & gradient parity.
  3. program_tune.hierarchical_manifest & episode_turns(per_function=True) build tree/folder/lambda bindings + soft texts.
  4. tune.build result.json preserves program, tree, bindings, and scales alongside artifacts & softStates.
  5. eval_fewshot_program_compile wires hierarchical mode, routes via --program-weights (not global x_natlang_adapters),
     computes fused SGLang rank for native-subspace vs free-lora, and falls back cleanly on --no-per-function or missing definition_id.
"""
from __future__ import annotations

import json
import sys
import threading
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

import pytest
import torch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/neuralese_data'))
sys.path.insert(0, str(ROOT / 'training/neuralese'))

import eval_fewshot_program_compile as efpc  # noqa: E402
import program_tune  # noqa: E402
from natlang_neuralese.model.native_adapters import (  # noqa: E402
    create_adapter,
    create_canonical_basis,
    lowrank_factors,
    resolve_adapters,
    target_parameters,
)
from natlang_neuralese.rl.task_rollouts import rollout_turns  # noqa: E402
from natlang_neuralese.serve.store import TensorStore  # noqa: E402


# --------------------------------------------------------------------------- 1. rollout_turns metadata propagation


def test_rollout_turns_propagates_definition_id_function_and_definition_source():
    result = {
        'outcome': {
            'invocation_ledger': [
                {
                    'invocation_id': 'inv-root',
                    'parent_invocation_id': None,
                    'definition_id': '/project/solve.nl',
                    'name': 'solve',
                    'definition_source': '/project/solve.nl',
                },
                {
                    'invocation_id': 'inv-child',
                    'parent_invocation_id': 'inv-root',
                    'definition_id': '/project/solve/classify.nl',
                    'name': 'classify',
                    'host_result': {'definition_source': '/project/solve/classify.nl'},
                },
                {
                    'invocation_id': 'inv-legacy',
                    'parent_invocation_id': 'inv-root',
                },
            ],
        },
        'trajectory': [
            {
                'phase': 'action',
                'invocation_id': 'inv-root',
                'context': [{'role': 'user', 'content': 'root'}],
                'assistant': {'content': 'call child', 'calls': []},
                'model_response': {'raw_calls': []},
            },
            {
                'phase': 'action',
                'invocation_id': 'inv-child',
                'context': [{'role': 'user', 'content': 'child'}],
                'assistant': {'content': 'done', 'calls': []},
                'model_response': {'raw_calls': []},
            },
            {
                'phase': 'action',
                'invocation_id': 'inv-legacy',
                'context': [{'role': 'user', 'content': 'legacy'}],
                'assistant': {'content': 'ok', 'calls': []},
                'model_response': {'raw_calls': []},
            },
        ],
    }
    turns = rollout_turns(result)
    assert len(turns) == 3
    assert turns[0]['function'] == 'solve'
    assert turns[0]['definition_id'] == '/project/solve.nl'
    assert turns[0]['definition_source'] == '/project/solve.nl'
    assert turns[0]['invocation_role'] == 'root'

    assert turns[1]['function'] == 'classify'
    assert turns[1]['definition_id'] == '/project/solve/classify.nl'
    assert turns[1]['definition_source'] == '/project/solve/classify.nl'
    assert turns[1]['invocation_role'] == 'child'

    # Clean fallbacks when fields are absent on legacy ledger entries
    assert turns[2]['function'] == 'unknown'
    assert turns[2]['definition_id'] is None
    assert turns[2]['definition_source'] is None


# --------------------------------------------------------------------------- 2. lowrank_factors shared-basis folding


def _tiny_adapter_engine():
    from test_shared_state import tiny
    from natlang_neuralese.model.shared_state import SharedStateModel

    port = tiny('lfm')
    model = SharedStateModel(port, (60, 61, 62, 63), rank=4).eval()
    for p in model.parameters():
        p.requires_grad_(False)
    return SimpleNamespace(
        shared_model=model,
        native_execution_lock=threading.RLock(),
        store=TensorStore(),
        native_identity={
            'checkpoint_sha256': '1' * 64,
            'tokenizer_fingerprint': '2' * 64,
            'embedding_weight_sha256': '3' * 64,
            'architecture': 'lfm',
        },
    )


def _nonzero_xs_on_basis(engine, basis_id: str, name: str, rank: int, seed: int, scale_val: float):
    rec = create_adapter(engine, {'kind': 'xs', 'rank': rank, 'seed': seed, 'parameter_names': [name], 'basis_id': basis_id})
    gen = torch.Generator().manual_seed(seed + 100)
    vals = {k: torch.randn(v.shape, generator=gen, dtype=torch.float32) * scale_val for k, v in rec.artifact.tensors.items()}
    return engine.store.put_native_tensor_artifact(replace(rec.artifact, tensors=vals))


def test_lowrank_factors_folds_same_basis_xs_within_max_rank_and_matches_exact_delta():
    engine = _tiny_adapter_engine()
    try:
        available = target_parameters(engine.shared_model)
        # Pick a 2-D attention weight with min(out, in) >= 8 so ranks 8, 4, 2 fit cleanly
        name = next(k for k, v in available.items() if k.endswith('q_proj.weight') and min(v.shape) >= 8)
        basis = create_canonical_basis(engine, {'max_rank': 8, 'parameter_names': [name]})

        tree_ad = _nonzero_xs_on_basis(engine, basis.id, name, rank=8, seed=1, scale_val=0.05)
        folder_ad = _nonzero_xs_on_basis(engine, basis.id, name, rank=4, seed=2, scale_val=0.07)
        lambda_ad = _nonzero_xs_on_basis(engine, basis.id, name, rank=2, seed=3, scale_val=0.09)

        # Reference: sum of individual deltas (no folding)
        entries_desc = [
            {'id': tree_ad.id, 'scale': 1.0},
            {'id': folder_ad.id, 'scale': 0.75},
            {'id': lambda_ad.id, 'scale': 1.25},
        ]
        individual_deltas = []
        for entry in entries_desc:
            fb, fa = lowrank_factors(resolve_adapters(engine, [entry]))[name]
            individual_deltas.append(fb @ fa)
        expected_delta = sum(individual_deltas)

        # Test both descending [8, 4, 2] and non-monotonic [2, 8, 4] stack orderings
        for entries in (entries_desc, [entries_desc[2], entries_desc[0], entries_desc[1]]):
            resolved = resolve_adapters(engine, entries)
            factors = lowrank_factors(resolved)
            fb, fa = factors[name]
            assert fb.shape[1] == 8, f'expected folded rank max(8,4,2)=8, got {fb.shape[1]}'
            assert fa.shape[0] == 8, f'expected folded rank max(8,4,2)=8, got {fa.shape[0]}'
            fused_delta = fb @ fa
            assert torch.allclose(fused_delta, expected_delta, atol=1e-6, rtol=1e-5)

        # Verify exact autograd gradient parity for all three stacked cores
        leaves = {
            ad.id: {name: ad.artifact.tensors[name].clone().detach().requires_grad_(True)}
            for ad in (tree_ad, folder_ad, lambda_ad)
        }
        probe_out = torch.randn(available[name].shape, dtype=torch.float32)
        fb_grad, fa_grad = lowrank_factors(resolve_adapters(engine, entries_desc, leaves=leaves))[name]
        loss_folded = ((fb_grad @ fa_grad) * probe_out).sum()
        grads_folded = torch.autograd.grad(loss_folded, [leaves[ad.id][name] for ad in (tree_ad, folder_ad, lambda_ad)])

        ref_leaves = {
            ad.id: {name: ad.artifact.tensors[name].clone().detach().requires_grad_(True)}
            for ad in (tree_ad, folder_ad, lambda_ad)
        }
        ref_delta = sum(
            (lambda pair: pair[0] @ pair[1])(lowrank_factors(resolve_adapters(engine, [entry], leaves=ref_leaves))[name])
            for entry in entries_desc
        )
        loss_ref = (ref_delta * probe_out).sum()
        grads_ref = torch.autograd.grad(loss_ref, [ref_leaves[ad.id][name] for ad in (tree_ad, folder_ad, lambda_ad)])
        for g_fold, g_ref in zip(grads_folded, grads_ref):
            assert torch.allclose(g_fold, g_ref, atol=1e-6, rtol=1e-5)

        # Mixing in a free-lora adapter concatenates cleanly (8 + 2 = 10) while still matching exact summed delta
        free_rec = create_adapter(engine, {'kind': 'free-lora', 'rank': 2, 'seed': 7, 'alpha': 2.0, 'parameter_names': [name]})
        gen = torch.Generator().manual_seed(77)
        free_vals = {k: torch.randn(v.shape, generator=gen, dtype=torch.float32) * 0.04 for k, v in free_rec.artifact.tensors.items()}
        free_ad = engine.store.put_native_tensor_artifact(replace(free_rec.artifact, tensors=free_vals))
        fb_free, fa_free = lowrank_factors(resolve_adapters(engine, [{'id': free_ad.id, 'scale': 0.5}]))[name]

        mixed = entries_desc + [{'id': free_ad.id, 'scale': 0.5}]
        fb_mix, fa_mix = lowrank_factors(resolve_adapters(engine, mixed))[name]
        assert fb_mix.shape[1] == 10 and fa_mix.shape[0] == 10
        assert torch.allclose(fb_mix @ fa_mix, expected_delta + fb_free @ fa_free, atol=1e-6, rtol=1e-5)
    finally:
        engine.store.close()


# --------------------------------------------------------------------------- 3. hierarchical_manifest & episode_turns


def _turn(inv_id: str, instructions: str, *, def_id: str | None = None, def_source: str | None = None, fn: str | None = None):
    msg = (
        f'You are inside this call: {fn or "solve"}(x: string): string\n\n'
        f'Instructions:\n{instructions}\n\n'
        'In eval you can use x; the first eval below declares them.'
    )
    out = {
        'invocation_id': inv_id,
        'messages': [{'role': 'system', 'content': 'sys'}, {'role': 'user', 'content': msg}],
        'tools': [],
        'target': {
            'role': 'assistant',
            'content': 'ok',
            'tool_calls': [{'id': f'c_{inv_id}', 'type': 'function', 'function': {'name': 'return_result', 'arguments': '{"value":"ok"}'}}],
        },
    }
    if def_id is not None:
        out['definition_id'] = def_id
    if def_source is not None:
        out['definition_source'] = def_source
    if fn is not None:
        out['function'] = fn
    return out


def test_hierarchical_manifest_and_episode_turns_per_function():
    turns = [
        _turn('c0', 'Coordinate the triage workflow.', def_id='solve', def_source='/project/solve.nl', fn='solve'),
        _turn('c1', 'Classify billing vs tech tickets.', def_id='solve/triage/classify', def_source='/project/solve/triage/classify.nl', fn='classify'),
        _turn('c2', 'Ad-hoc fallback step.', def_id=None, def_source=None, fn='unknown'),
    ]

    # Default per_function=False keeps flat 'program' binding everywhere
    flat_rows, _ = program_tune.episode_turns('task-1', 'sample:k', turns)
    assert all(r['binding'] == 'program' for r in flat_rows)

    # per_function=True tags valid definition_id turns with deterministic lambda bindings, keeps per-function instructions
    pf_rows, _ = program_tune.episode_turns('task-1', 'sample:k', turns, per_function=True)
    assert len(pf_rows) == 3
    assert pf_rows[0]['binding'] == program_tune.binding_id_for_definition('solve')
    assert pf_rows[0]['texts']['instructions'] == 'Coordinate the triage workflow.'
    assert pf_rows[1]['binding'] == program_tune.binding_id_for_definition('solve/triage/classify')
    assert pf_rows[1]['texts']['instructions'] == 'Classify billing vs tech tickets.'
    assert pf_rows[2]['binding'] == 'program'
    assert pf_rows[2]['texts']['instructions'] == 'Ad-hoc fallback step.'

    base = {'checkpoint_sha256': 'a' * 64}
    m = program_tune.hierarchical_manifest('ticket_fam', base, pf_rows)
    nodes = {n['id']: n for n in m['tree']}
    assert set(nodes) == {'tree:', 'folder:solve', 'folder:solve/triage', 'lambda:solve', 'lambda:solve/triage/classify'}
    assert nodes['tree:'] == {'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None}
    assert nodes['folder:solve'] == {'id': 'folder:solve', 'level': 'folder', 'path': 'solve', 'parent': 'tree:'}
    assert nodes['folder:solve/triage'] == {'id': 'folder:solve/triage', 'level': 'folder', 'path': 'solve/triage', 'parent': 'folder:solve'}
    assert nodes['lambda:solve']['parent'] == 'tree:'
    assert nodes['lambda:solve/triage/classify']['parent'] == 'folder:solve/triage'

    bindings = {b['id']: b for b in m['bindings']}
    assert 'program' in bindings and bindings['program']['ancestry'] == ['tree:']
    assert bindings['fn:solve']['definitionId'] == 'solve'
    assert bindings['fn:solve']['ancestry'] == ['tree:', 'lambda:solve']
    assert bindings['fn:solve/triage/classify']['definitionId'] == 'solve/triage/classify'
    assert bindings['fn:solve/triage/classify']['ancestry'] == ['tree:', 'folder:solve', 'folder:solve/triage', 'lambda:solve/triage/classify']

    # Fallback when no turn carries a valid definition_id
    flat_m = program_tune.hierarchical_manifest('ticket_fam', base, [_turn('c0', 'Only text.')])
    assert flat_m == program_tune.manifest('ticket_fam', base)


# --------------------------------------------------------------------------- 4. tune.build result.json hierarchy preservation


def test_tune_build_preserves_hierarchical_tree_and_bindings_in_result_json(tmp_path: Path):
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.tune import build as tune_build

    eng_dir = tmp_path / 'eng'
    eng_dir.mkdir()
    engine = engine_fixture(eng_dir, 'lfm', service_template=True)
    ckpt = eng_dir / 'native.pt'
    try:
        def _tok_turn(inv_id: str, instr: str, def_id: str, def_source: str, fn: str) -> dict:
            return {
                'invocation_id': inv_id,
                'definition_id': def_id,
                'definition_source': def_source,
                'function': fn,
                'messages': [{'role': 'user', 'content': f't4 {instr} t5'}],
                'tools': [],
                'target': {'role': 'assistant', 'content': 't6 t7'},
                'texts': {'instructions': instr},
            }

        turns = [
            _tok_turn('c0', 't20 t21 t22', 'solve', '/project/solve.nl', 'solve'),
            _tok_turn('c1', 't23 t24 t25', 'solve/classify', '/project/solve/classify.nl', 'classify'),
        ]
        rows, _ = program_tune.episode_turns('t0', 'sample:0', turns, per_function=True)
        rows_path = tmp_path / 'rows.jsonl'
        rows_path.write_text(''.join(json.dumps(r) + '\n' for r in rows), encoding='utf-8')
        manifest = program_tune.hierarchical_manifest('fam_hier', dict(engine.native_identity), rows)
        plan = {
            'manifest': manifest,
            'engine': {'checkpoint': str(ckpt), 'device': 'cpu', 'dtype': 'float32'},
            'student': {'checkpoint': str(ckpt)},
            'rows': str(rows_path),
            'softStates': True,
            'recipe': {
                'parameterization': 'native-subspace',
                'ranks': {'tree': 2, 'folder': 2, 'lambda': 1},
                'target_classes': ['attention'],
                'optimizer': {'name': 'adam', 'learning_rate': 1e-4},
                'batch_rows': 2,
                'prompt_weight': 0.0,
                'soft_prefix_share': 0.0,
                'seed': 0,
                'steps': 1,
            },
            'exports': [],
        }
        plan_path = tmp_path / 'plan.json'
        plan_path.write_text(json.dumps(plan), encoding='utf-8')
        out_dir = tmp_path / 'build'
        rc = tune_build.main(['--plan', str(plan_path), '--out', str(out_dir)])
        assert rc == 0
        res = json.loads((out_dir / 'result.json').read_text(encoding='utf-8'))
        assert res['schema'] == 'natlang.tune.build-result/1'
        assert res['program'] == manifest['program']
        assert res['tree'] == manifest['tree']
        assert res['bindings'] == manifest['bindings']
        art_nodes = {a['node'] for a in res['artifacts']}
        assert art_nodes == {'tree:', 'folder:solve', 'lambda:solve', 'lambda:solve/classify'}
        soft_bindings = {s['binding'] for s in res['softStates']}
        assert soft_bindings == {'fn:solve', 'fn:solve/classify'}
    finally:
        engine.store.close()


# --------------------------------------------------------------------------- 5. eval_fewshot_program_compile integration


def _task_row(tid: str, family: str) -> dict:
    return {'id': tid, 'family': family, 'split': 'train', 'curriculum': {'split_group': tid}}


def test_eval_fewshot_per_function_cli_ranks_routing_and_fallbacks(tmp_path: Path):
    # CLI defaults & overrides
    parsed = efpc.build_parser().parse_args(['--spec', 's.json', '--endpoint', 'http://e', '--out', 'o'])
    assert parsed.per_function is True
    assert parsed.folder_rank == 4
    assert parsed.lambda_rank == 2

    overridden = efpc.build_parser().parse_args([
        '--spec', 's.json', '--endpoint', 'http://e', '--out', 'o',
        '--no-per-function', '--folder-rank', '6', '--lambda-rank', '3',
    ])
    assert overridden.per_function is False
    assert overridden.folder_rank == 6
    assert overridden.lambda_rank == 3

    # SGLang fused slot rank math: native-subspace folds to max(8,4,2)=8 -> 24; free-lora sums to 14 -> 42
    assert efpc.required_sglang_adapter_rank(
        8, parameterization='native-subspace', target_classes='attention', per_function=True, folder_rank=4, lambda_rank=2
    ) == 24
    assert efpc.required_sglang_adapter_rank(
        8, parameterization='free-lora', target_classes='attention', per_function=True, folder_rank=4, lambda_rank=2
    ) == 42
    assert efpc.required_sglang_adapter_rank(
        8, parameterization='soft-only', target_classes='attention', per_function=True, folder_rank=4, lambda_rank=2
    ) == 0

    ckpt = tmp_path / 'ckpt.pt'
    ckpt.write_bytes(b'fewshot-ckpt')
    ckpt_sha = efpc.sha256_file_hex(ckpt)

    hier_eps = [
        {
            'task_id': f'tr-{i}',
            'verified': True,
            'reward': 1.0,
            'turns': [
                _turn(f'r-{i}', 'Root triage plan.', def_id='solve', def_source='/project/solve.nl', fn='solve'),
                _turn(f'c-{i}', 'Classify ticket.', def_id='solve/classify', def_source='/project/solve/classify.nl', fn='classify'),
            ],
        }
        for i in range(3)
    ]
    hier_ep_path = tmp_path / 'hier_train.jsonl'
    hier_ep_path.write_text(''.join(json.dumps(e) + '\n' for e in hier_eps), encoding='utf-8')

    spec = efpc.ProgramSpec(
        program_id='router_hier',
        family='fam_router',
        train_cases=[_task_row(f'tr-{i}', 'fam_router') for i in range(3)],
        held_cases=[_task_row('hd-0', 'fam_router')],
        train_episodes_path=hier_ep_path,
    )
    cross = [_task_row('cr-0', 'fam_other')]

    seen_plans: list[dict] = []
    seen_compiled_runner: list[dict] = []

    def fake_attest(endpoint, **_):
        return {
            'endpoint': endpoint,
            'checkpoint_sha256': ckpt_sha,
            'serving_engine': 'sglang',
            'sglang_adapter_slots': 8,
            'sglang_adapter_rank': 32,
            'capabilities': ['chat', 'native.adapters'],
            'native_state_enabled': True,
            'compile_site_url': None,
        }

    def fake_build(plan_path: Path, build_out: Path) -> dict:
        plan = json.loads(plan_path.read_text(encoding='utf-8'))
        seen_plans.append(plan)
        build_out.mkdir(parents=True, exist_ok=True)
        res = {
            'schema': 'natlang.tune.build-result/1',
            'accepted': True,
            'program': plan['manifest']['program'],
            'tree': plan['manifest']['tree'],
            'bindings': plan['manifest']['bindings'],
            'artifacts': [
                {'node': node['id'], 'artifact': f'nnt1_{idx}' + 'a' * 51}
                for idx, node in enumerate(plan['manifest']['tree'])
            ],
            'softStates': [
                {'binding': b['id'], 'kind': 'instructions', 'state': f'nzs1_{idx}' + 'b' * 51}
                for idx, b in enumerate(plan['manifest']['bindings'])
                if b['id'] != 'program' or len(plan['manifest']['bindings']) == 1
            ],
        }
        (build_out / 'result.json').write_text(json.dumps(res), encoding='utf-8')
        return res

    def fake_upload(endpoint: str, release_dir: Path) -> dict:
        res = json.loads((release_dir / 'result.json').read_text(encoding='utf-8'))
        return {
            'release_dir': str(release_dir),
            'result_sha256': 'r' * 64,
            'artifact_ids': [a['artifact'] for a in res['artifacts']],
            'uploaded_artifacts': [a['artifact'] for a in res['artifacts']],
            'soft_states': res['softStates'],
            'uploaded_states': [s['state'] for s in res['softStates']],
        }

    def fake_runner(cases, run_dir: Path, **kwargs) -> dict:
        run_dir.mkdir(parents=True, exist_ok=True)
        if kwargs['arm'] == 'compiled':
            seen_compiled_runner.append(kwargs)
        eps = [{
            'task_id': r['id'], 'family': r['family'], 'sample': 0, 'key': f'{r["id"]}#0',
            'root_seed': 1, 'outcome': 'passed', 'reward': 1.0, 'passed': True, 'ran': True,
            'scored': True, 'infra_lost': False, 'timed_out': False, 'call_count': 2,
            'prompt_tokens': 200, 'completion_tokens': 20, 'elapsed_seconds': 1.0,
        } for r in cases]
        return {'dir': str(run_dir), 'episodes': eps, 'summary': efpc.aggregate_episode_metrics(eps)}

    # Mode A: per_function=True with hierarchical turns -> multi-level plan, routed via program_weights_dir, NOT global adapters!
    receipt_hier = efpc.run_benchmark(
        programs=[spec],
        cross_cases=cross,
        endpoint='http://mock:18530',
        out_dir=tmp_path / 'out_hier',
        compile_mode='tune',
        checkpoint=ckpt,
        samples=1,
        per_function=True,
        rank=8,
        folder_rank=4,
        lambda_rank=2,
        actor_attester=fake_attest,
        case_runner=fake_runner,
        upload_release=fake_upload,
        run_tune_build=fake_build,
    )
    assert seen_plans[-1]['recipe']['ranks'] == {'tree': 8, 'folder': 4, 'lambda': 2}
    assert {n['id'] for n in seen_plans[-1]['manifest']['tree']} == {'tree:', 'folder:solve', 'lambda:solve', 'lambda:solve/classify'}
    assert seen_compiled_runner[-1]['adapters'] is None, 'hierarchical tune.build artifacts must NOT be dumped into global x_natlang_adapters'
    assert seen_compiled_runner[-1]['program_weights_dir'] == tmp_path / 'out_hier' / 'compile' / 'router_hier' / 'tune' / 'build'
    assert receipt_hier['config']['per_function'] is True
    assert receipt_hier['config']['folder_rank'] == 4
    assert receipt_hier['config']['lambda_rank'] == 2
    assert receipt_hier['programs']['router_hier']['compile']['tune_compile']['hierarchical'] is True

    # Mode B: --no-per-function -> flat tree-only plan, ranks folder=0/lambda=0, flat adapter attached globally
    efpc.run_benchmark(
        programs=[spec],
        cross_cases=cross,
        endpoint='http://mock:18530',
        out_dir=tmp_path / 'out_flat',
        compile_mode='tune',
        checkpoint=ckpt,
        samples=1,
        per_function=False,
        rank=8,
        folder_rank=4,
        lambda_rank=2,
        actor_attester=fake_attest,
        case_runner=fake_runner,
        upload_release=fake_upload,
        run_tune_build=fake_build,
    )
    assert seen_plans[-1]['recipe']['ranks'] == {'tree': 8, 'folder': 0, 'lambda': 0}
    assert len(seen_plans[-1]['manifest']['tree']) == 1
    assert seen_compiled_runner[-1]['adapters'] and len(seen_compiled_runner[-1]['adapters']) == 1

    # Mode C: per_function=True, turns lack definition_id -> automatic graceful fallback to flat tree-only
    no_def_eps = [
        {'task_id': f'tr-{i}', 'verified': True, 'reward': 1.0, 'turns': [_turn(f'r-{i}', 'Plain task.')]}
        for i in range(3)
    ]
    no_def_path = tmp_path / 'no_def_train.jsonl'
    no_def_path.write_text(''.join(json.dumps(e) + '\n' for e in no_def_eps), encoding='utf-8')
    spec_nodef = efpc.ProgramSpec(
        program_id='router_nodef',
        family='fam_router',
        train_cases=[_task_row(f'tr-{i}', 'fam_router') for i in range(3)],
        held_cases=[_task_row('hd-0', 'fam_router')],
        train_episodes_path=no_def_path,
    )
    receipt_nodef = efpc.run_benchmark(
        programs=[spec_nodef],
        cross_cases=cross,
        endpoint='http://mock:18530',
        out_dir=tmp_path / 'out_nodef',
        compile_mode='tune',
        checkpoint=ckpt,
        samples=1,
        per_function=True,
        rank=8,
        folder_rank=4,
        lambda_rank=2,
        actor_attester=fake_attest,
        case_runner=fake_runner,
        upload_release=fake_upload,
        run_tune_build=fake_build,
    )
    assert seen_plans[-1]['recipe']['ranks'] == {'tree': 8, 'folder': 0, 'lambda': 0}
    assert len(seen_plans[-1]['manifest']['tree']) == 1
    assert receipt_nodef['programs']['router_nodef']['compile']['tune_compile']['hierarchical'] is False
    assert seen_compiled_runner[-1]['adapters'] and len(seen_compiled_runner[-1]['adapters']) == 1
