"""Joint path-routed program adapter training on the real native engine (plans/HIERARCHICAL_LORA_TUNING.md §5)."""
import copy
import json

import pytest
import torch

from test_native_serving_adapters import engine_fixture
from natlang_neuralese.model.native_adapters import (create_adapter, resolve_adapters, run_native, target_parameters)
from natlang_neuralese.model.shared_state import Invocation, compile_graph
from natlang_neuralese.tune.trainer import JointTrainer, Recipe

IDENTITY_KEYS = ('architecture', 'checkpoint_sha256', 'embedding_weight_sha256', 'tokenizer_fingerprint')


def manifest_for(engine, families=(), memberships=()):
    tree = [{'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None},
            {'id': 'folder:a', 'level': 'folder', 'path': 'a', 'parent': 'tree:'},
            {'id': 'folder:b', 'level': 'folder', 'path': 'b', 'parent': 'tree:'},
            {'id': 'lambda:x', 'level': 'lambda', 'path': 'a/x.nl', 'parent': 'folder:a'},
            {'id': 'lambda:y', 'level': 'lambda', 'path': 'b/y.nl', 'parent': 'folder:b'}]
    binding = lambda ident, folder, lam: {'id': ident, 'component': 'p::'+lam, 'definitionId': lam, 'contextId': None,
        'origin': 'named', 'ancestry': ['tree:', folder, lam], 'semanticHash': 'h'+ident}
    return {'schema': 'natlang.adapters/v1', 'program': {'id': 'p', 'buildHash': 'b'},
            'base': {key: engine.native_identity[key] for key in IDENTITY_KEYS}, 'tree': tree,
            'bindings': [binding('bx', 'folder:a', 'lambda:x'), binding('by', 'folder:b', 'lambda:y')],
            'artifacts': [], 'families': list(families), 'memberships': list(memberships), 'scales': {},
            'validatedReductions': [], 'fallback': 'base', 'receipts': {}}


def rows_for(engine, binding, count, offset=0):
    fingerprint = engine.native_identity['tokenizer_fingerprint']
    return [{'binding': binding, 'evidence_weight': 1. + index % 2, 'occurrence': f'{binding}-{index}',
             'graph': {'schema': 'natlang.neuralese-native-graph/1', 'id': f'{binding}-{index}', 'split': 'train',
                       'source_groups': [f'{binding}-group'], 'tokenizer_fingerprint': fingerprint,
                       'nodes': [{'name': 'answer', 'token_ids': [4 + (index + offset) % 5, 5, 6 + index % 3, 7, 8],
                                  'target_weights': [0, .1, 1, 1, 1]}]}} for index in range(count)]


def tensors(engine, artifact):
    return engine.store.get_native_tensor_artifact(artifact).artifact.tensors


@pytest.mark.parametrize('parameterization', ['native-subspace', 'free-lora'])
def test_fresh_stack_is_exactly_the_base_model(tmp_path, parameterization):
    engine = engine_fixture(tmp_path, 'lfm')
    trainer = JointTrainer(engine, manifest_for(engine), rows_for(engine, 'bx', 2),
                           Recipe(parameterization=parameterization, steps=0))
    plan = compile_graph([Invocation('answer', (4, 5, 6, 7))])
    model = engine.shared_model
    base = model.logits(model(plan)['h_final']).detach()
    entries = [{'id': trainer.state['node_artifacts'][node], 'scale': 1.} for node in ('tree:', 'folder:a', 'lambda:x')]
    adapted = run_native(engine, lambda: model.logits(model(plan)['h_final']).detach(), entries)
    assert torch.equal(adapted, base)
    if parameterization == 'native-subspace':
        # One canonical basis: every node slices the same artifact, rank by level.
        sources = {engine.store.get_native_tensor_artifact(trainer.state['node_artifacts'][node]).artifact.source_artifact_id
                   for node in trainer.state['node_artifacts']}
        assert len(sources) == 1
        resolved = {node: resolve_adapters(engine, [trainer.state['node_artifacts'][node]])[0] for node in ('tree:', 'lambda:x')}
        name = trainer.target_names[0]
        tree_left, lambda_left = resolved['tree:'][4]['left.'+name], resolved['lambda:x'][4]['left.'+name]
        assert tree_left.shape[-1] == 8 and lambda_left.shape[-1] == 2 and torch.equal(tree_left[..., :2], lambda_left)


@pytest.mark.parametrize('parameterization', ['native-subspace', 'free-lora'])
def test_step_updates_exactly_the_active_path(tmp_path, parameterization):
    engine = engine_fixture(tmp_path, 'lfm')
    trainer = JointTrainer(engine, manifest_for(engine), rows_for(engine, 'bx', 3),
                           Recipe(parameterization=parameterization, batch_rows=3,
                                  optimizer={'name': 'adam', 'learning_rate': 1e-2}))
    before = dict(trainer.state['node_artifacts'])
    record = trainer.step()
    assert record['active_nodes'] == ['folder:a', 'lambda:x', 'tree:'] == record['updated_nodes']
    for node in ('folder:b', 'lambda:y'):
        assert trainer.state['node_artifacts'][node] == before[node] and trainer.state['optimizer_states'][node] is None
    for node in ('tree:', 'folder:a', 'lambda:x'):
        old, new = tensors(engine, before[node]), tensors(engine, trainer.state['node_artifacts'][node])
        changed = [key for key in new if not torch.equal(old[key], new[key])]
        if parameterization == 'free-lora':
            # A gets no gradient while B is zero; B moves.
            assert changed and all(key.startswith('lora_B.') for key in changed)
        else:
            assert len(changed) == len(new)
    assert trainer.state['exposure'] == {f'bx-{index}': 1 for index in range(3)}


def test_one_snapshot_lambda_balanced_gradient_matches_reference(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    rows = rows_for(engine, 'bx', 2) + rows_for(engine, 'by', 1, offset=3)
    recipe = Recipe(batch_rows=3, optimizer={'name': 'sgd', 'learning_rate': 1.},
                    depth_penalty={'tree': 0., 'folder': 0., 'lambda': 0.},
                    level_lr_scale={'tree': 1., 'folder': 1., 'lambda': 1.}, schedule={'kind': 'constant'},
                    anchor_kl=0.0, prox_lambda=0.0, episode_balanced=False, query_gate=False)
    trainer = JointTrainer(engine, manifest_for(engine), rows, recipe)
    ids = dict(trainer.state['node_artifacts'])
    start = {node: tensors(engine, artifact) for node, artifact in ids.items()}
    trainer.step()
    # Reference: independent per-row gradients at the same starting values, weighted mean over lambdas of the
    # mean evidence-weighted row loss.
    from natlang_neuralese.data.native_graph import graph_loss
    from natlang_neuralese.data.native_graph_schema import parse_graph
    expected = {node: {key: torch.zeros_like(value) for key, value in values.items()} for node, values in start.items()}
    for row in rows:
        path = ['tree:', 'folder:a' if row['binding'] == 'bx' else 'folder:b', 'lambda:x' if row['binding'] == 'bx' else 'lambda:y']
        leaves = {ids[node]: {key: value.clone().requires_grad_(True) for key, value in start[node].items()} for node in path}
        example = parse_graph(row['graph'], tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
        weight = row['evidence_weight'] / (2 * (2 if row['binding'] == 'bx' else 1))
        def execute():
            loss, _ = graph_loss(engine.shared_model, example)
            flat = [value for node in path for value in leaves[ids[node]].values()]
            return torch.autograd.grad(loss * weight, flat)
        grads = iter(run_native(engine, execute, [{'id': ids[node], 'scale': 1.} for node in path],
                                leaves=leaves, gradient_precision='fp32'))
        for node in path:
            for key in start[node]:
                expected[node][key] += next(grads)
    for node, artifact in trainer.state['node_artifacts'].items():
        for key, value in tensors(engine, artifact).items():
            torch.testing.assert_close(start[node][key] - value, expected[node][key], rtol=1e-5, atol=1e-7)


def family_setup(engine):
    names = sorted(target_parameters(engine.shared_model))
    family = create_adapter(engine, {'kind': 'xs', 'rank': 2, 'parameter_names': names})
    from dataclasses import replace
    nonzero = engine.store.put_native_tensor_artifact(replace(family.artifact, tensors={
        key: torch.full_like(value, .05) for key, value in family.artifact.tensors.items()}))
    families = [{'family': 'classify', 'version': 'v1', 'artifact': nonzero.id, 'amplitudeHex': (1.).hex()}]
    memberships = [{'binding': 'bx', 'family': 'classify', 'version': 'v1', 'gate': .5}]
    return nonzero, families, memberships


def test_family_gate_trains_projected_while_family_tensors_stay_frozen(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    family, families, memberships = family_setup(engine)
    frozen = {key: value.clone() for key, value in family.artifact.tensors.items()}
    recipe = Recipe(batch_rows=2, tau=.5, a_max=.6, gate_learning_rate=.05)
    trainer = JointTrainer(engine, manifest_for(engine, families, memberships), rows_for(engine, 'bx', 2), recipe)
    key = json.dumps(['bx', 'classify', 'v1'])
    values = []
    for _ in range(3):
        trainer.step()
        values.append(float.fromhex(trainer.state['gates'][key]))
    assert values[0] != .5 and all(0 <= value <= .6 for value in values)
    assert all(torch.equal(frozen[name], value) for name, value in tensors(engine, family.id).items())
    assert trainer.manifest_fragment()['memberships'][0]['gate'] == values[-1]


def test_resume_from_serialized_state_reproduces_the_uninterrupted_run(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    family, families, memberships = family_setup(engine)
    manifest = manifest_for(engine, families, memberships)
    rows = rows_for(engine, 'bx', 3) + rows_for(engine, 'by', 2, offset=1)
    recipe = Recipe(batch_rows=2, optimizer={'name': 'adam', 'learning_rate': 1e-2})
    continuous = JointTrainer(engine, manifest, rows, recipe)
    continuous.run(4)
    interrupted = JointTrainer(engine, manifest, rows, recipe)
    interrupted.run(2)
    resumed = JointTrainer(engine, manifest, rows, recipe, state=json.loads(json.dumps(interrupted.state)))
    resumed.run(2)
    assert resumed.state['node_artifacts'] == continuous.state['node_artifacts']
    assert resumed.state['optimizer_states'] == continuous.state['optimizer_states']
    assert resumed.state['gates'] == continuous.state['gates']
    assert (resumed.state['epoch'], resumed.state['position'], resumed.state['exposure']) == \
           (continuous.state['epoch'], continuous.state['position'], continuous.state['exposure'])
    with pytest.raises(ValueError, match='another manifest'):
        JointTrainer(engine, manifest, rows[:-1], recipe, state=copy.deepcopy(interrupted.state))


def test_build_entry_resumes_from_its_durable_artifacts(tmp_path):
    from natlang_neuralese.tune import build
    (tmp_path / 'fixture').mkdir()
    engine = engine_fixture(tmp_path / 'fixture', 'lfm')
    manifest = manifest_for(engine)
    (tmp_path / 'rows.jsonl').write_text('\n'.join(json.dumps(row) for row in rows_for(engine, 'bx', 2) + rows_for(engine, 'by', 2)))
    (tmp_path / 'manifest.json').write_text(json.dumps(manifest))
    def plan(steps):
        (tmp_path / 'plan.json').write_text(json.dumps({'manifest': 'manifest.json', 'rows': 'rows.jsonl',
            'engine': {'checkpoint': str(tmp_path / 'fixture' / 'native.pt')}, 'recipe': {'steps': steps, 'batch_rows': 2}}))
        return str(tmp_path / 'plan.json')
    assert build.main(['--plan', plan(1), '--out', str(tmp_path / 'resumed')]) == 0
    assert build.main(['--plan', plan(2), '--out', str(tmp_path / 'resumed')]) == 0
    assert build.main(['--plan', plan(2), '--out', str(tmp_path / 'continuous')]) == 0
    results = [json.loads((tmp_path / out / 'result.json').read_text())['receipt'] for out in ('resumed', 'continuous')]
    assert results[0]['artifacts'] == results[1]['artifacts'] and results[0]['step'] == 2
    lambda_x = next(item for item in results[0]['artifacts'] if item['node'] == 'lambda:x')
    tree, folder = (next(item['artifact'] for item in results[0]['artifacts'] if item['node'] == node) for node in ('tree:', 'folder:a'))
    assert lambda_x['requires'] == [tree, folder]
    assert results[0]['exposure']['rows_seen'] == 4


def test_exported_stack_equals_the_native_effective_weights(tmp_path):
    from natlang_neuralese.tune.export import export_peft, load_peft_dense
    from natlang_neuralese.tune.stack import stack_factors
    engine = engine_fixture(tmp_path, 'lfm')
    family, families, memberships = family_setup(engine)
    trainer = JointTrainer(engine, manifest_for(engine, families, memberships), rows_for(engine, 'bx', 2),
                           Recipe(batch_rows=2, optimizer={'name': 'adam', 'learning_rate': 5e-2}))
    trainer.run(2)
    members, bases = trainer.stack_members('bx')
    available = target_parameters(engine.shared_model)
    targets = {name: tuple(available[name].shape) for name in trainer.target_names}
    stack = stack_factors(members, bases, targets)
    # The release stack the runtime sends: family with its gate as scale, then the ancestry.
    entries = [{'id': family.id, 'scale': members[0].scale}] + [
        {'id': trainer.state['node_artifacts'][node], 'scale': 1.} for node in ('tree:', 'folder:a', 'lambda:x')]
    # Forward-only: effective linear weights (handles both factored LoRA wrappers and dense parameter substitution).
    with torch.no_grad():
        def observe_effective():
            by_id = {id(value): name for name, value in target_parameters(engine.shared_model).items()}
            out = {name: value.detach().clone() for name, value in target_parameters(engine.shared_model).items()}
            for module in engine.shared_model.modules():
                if hasattr(module, 'factor_b') and hasattr(module, 'factor_a') and id(module.weight) in by_id:
                    name = by_id[id(module.weight)]
                    out[name] = module.weight.detach() + (module.factor_b.double() @ module.factor_a.double()).to(module.weight)
            return out
        effective = run_native(engine, observe_effective, entries)
    for name in trainer.target_names:
        torch.testing.assert_close(stack[name].dense(targets[name]).double(), (effective[name] - available[name]).double(),
                                   rtol=1e-4, atol=1e-6)
    # Nested subspace nodes sum in one basis: rank at most the largest node's; the separately based family concatenates.
    assert stack[trainer.target_names[0]].rank == 8 + 2
    receipt = export_peft(stack, trainer.targets, tmp_path / 'peft', base_identity=dict(engine.native_identity),
                          base_model_name_or_path='fixture')
    deltas = load_peft_dense(tmp_path / 'peft')
    for name, target in trainer.targets.items():
        torch.testing.assert_close(deltas[target.hf_module].float(), stack[name].dense(targets[name]), rtol=1e-4, atol=1e-6)
    assert set(receipt['module_map']) == set(trainer.target_names)


def test_student_target_tables_cover_the_real_port_inventories(tmp_path):
    from natlang_neuralese.tune.targets import module_map, student_family
    engine = engine_fixture(tmp_path, 'lfm')
    names = sorted(target_parameters(engine.shared_model))
    assert student_family(names) == 'lfm2'
    _targets, kinds = module_map(names)
    assert set(kinds.values()) == {'attention', 'conv-projection', 'mlp'}
    engine.store.close()


def test_supervised_row_loss_reaches_the_producer_through_its_neuralese_edge(tmp_path):
    """Program SFT is whole-graph: a row whose consumer (binding by) imports the Neuralese span its producer (binding
    bx) exported trains the producer's own path from the consumer's loss alone."""
    engine = engine_fixture(tmp_path, 'lfm')
    fingerprint = engine.native_identity['tokenizer_fingerprint']
    graph = {'schema': 'natlang.neuralese-native-graph/1', 'id': 'chain', 'split': 'train', 'source_groups': ['chain'],
             'tokenizer_fingerprint': fingerprint,
             'nodes': [{'name': 'producer', 'token_ids': [4, 5, 6], 'producing': [[1, 3]], 'target_weights': [0, 0, 0]},
                       {'name': 'consumer', 'token_ids': [7, 8, 9], 'target_weights': [0, 0, 1],
                        'imports': [{'at': 1, 'source': 'producer', 'start': 1, 'stop': 3}]}]}
    row = {'binding': 'by', 'bindings': {'producer': 'bx', 'consumer': 'by'}, 'graph': graph, 'occurrence': 'chain'}
    trainer = JointTrainer(engine, manifest_for(engine), [row], Recipe(steps=1, optimizer={'name': 'sgd', 'learning_rate': 1.},
                           depth_penalty={'tree': 0., 'folder': 0., 'lambda': 0.}))
    start = dict(trainer.state['node_artifacts'])
    record = trainer.step()
    # The producer's private nodes receive gradient only through the imported span.
    assert {'folder:a', 'lambda:x'} <= set(record['updated_nodes'])
    for node in ('folder:a', 'lambda:x'):
        old, new = tensors(engine, start[node]), tensors(engine, trainer.state['node_artifacts'][node])
        assert any(not torch.equal(old[key], new[key]) for key in new), node


def test_next_batch_never_duplicates_rows_within_a_batch(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    # 5 rows with batch_rows=4 wraps epoch boundary on step 2; batch_rows=10 > len(rows)=3 caps at 3.
    rows5 = rows_for(engine, 'bx', 5)
    trainer5 = JointTrainer(engine, manifest_for(engine), rows5, Recipe(steps=10, batch_rows=4))
    for _ in range(10):
        batch, epoch, position = trainer5._next_batch()
        assert len(batch) == 4 and len(set(batch)) == 4
        trainer5.state.update(epoch=epoch, position=position)
    rows3 = rows_for(engine, 'bx', 3)
    trainer3 = JointTrainer(engine, manifest_for(engine), rows3, Recipe(steps=4, batch_rows=10))
    for _ in range(4):
        batch, epoch, position = trainer3._next_batch()
        assert len(batch) == 3 and len(set(batch)) == 3
        trainer3.state.update(epoch=epoch, position=position)


def test_episode_balanced_weights_short_and_long_episodes_equally(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    # Episode A has 1 turn; Episode B has 6 turns.
    raw = rows_for(engine, 'bx', 7)
    raw[0]['root'] = 'ep-short'
    raw[0]['evidence_weight'] = 1.0
    for i in range(1, 7):
        raw[i]['root'] = 'ep-long'
        raw[i]['evidence_weight'] = 1.0
    trainer = JointTrainer(engine, manifest_for(engine), raw, Recipe(steps=1, batch_rows=7, episode_balanced=True))
    by_root = {}
    for row in trainer.rows:
        by_root.setdefault(row['root'], []).append(row['evidence_weight'])
    assert by_root['ep-short'] == [pytest.approx(1.0)]
    assert len(by_root['ep-long']) == 6
    assert all(w == pytest.approx(1.0 / 6.0) for w in by_root['ep-long'])
    assert sum(by_root['ep-short']) == pytest.approx(sum(by_root['ep-long']))


def test_anchor_kl_and_prox_lambda_regularize_updates(tmp_path):
    from natlang_neuralese.tune.objective import k2_kl
    # Verify k2_kl helper math directly: 0.5 * (logp_theta - logp_ref)^2
    a = torch.tensor([-1.0, -2.0])
    b = torch.tensor([-1.5, -2.0])
    assert float(k2_kl(a, b)) == pytest.approx(0.5 * (0.25 + 0.0) / 2.0)

    engine = engine_fixture(tmp_path, 'lfm')
    rows = rows_for(engine, 'bx', 2)
    base_recipe = dict(steps=4, batch_rows=2, optimizer={'name': 'adam', 'learning_rate': 5e-2},
                       depth_penalty={'tree': 0., 'folder': 0., 'lambda': 0.},
                       level_lr_scale={'tree': 1., 'folder': 1., 'lambda': 1.}, schedule={'kind': 'constant'})
    t_plain = JointTrainer(engine, manifest_for(engine), rows, Recipe(**base_recipe))
    t_reg = JointTrainer(engine, manifest_for(engine), rows, Recipe(**base_recipe, anchor_kl=2.0, prox_lambda=1.0))

    r_plain = t_plain.run()
    r_reg = t_reg.run()
    # At step 1 (before update), adapters are zero so step-0 anchor_kl and prox_penalty are ~0; later steps > 0.
    assert r_reg[0]['anchor_kl'] == pytest.approx(0.0, abs=1e-6)
    assert r_reg[1]['anchor_kl'] > 0.0
    assert r_reg[0]['prox_penalty'] == pytest.approx(0.0, abs=1e-6)
    assert r_reg[1]['prox_penalty'] > 0.0

    def total_drift(trainer):
        d = 0.0
        for node, art in trainer.state['node_artifacts'].items():
            for v in tensors(engine, art).values():
                d += float(v.float().pow(2).sum())
        return d

    assert total_drift(t_reg) < total_drift(t_plain), 'anchor_kl + prox_lambda must constrain parameter drift'


def test_query_gate_rolls_back_to_step0_on_synthetic_overfit(tmp_path):
    from natlang_neuralese.tune.latent_ttt import split_support_and_query
    engine = engine_fixture(tmp_path, 'lfm')
    fingerprint = engine.native_identity['tokenizer_fingerprint']

    def make_row(group, idx, target_tok):
        return {
            'binding': 'bx', 'evidence_weight': 1.0, 'occurrence': f'{group}-{idx}',
            'root': f'{group}-{idx}', 'component': group,
            'graph': {
                'schema': 'natlang.neuralese-native-graph/1', 'id': f'{group}-{idx}', 'split': 'train',
                'source_groups': [group], 'tokenizer_fingerprint': fingerprint,
                'nodes': [{'name': 'answer', 'token_ids': [4, 5, 6, target_tok], 'target_weights': [0., 0., 0., 1.]}],
            },
        }

    probe = [{'group': f'task-{g}'} for g in range(4)]
    _, qry_g = split_support_and_query(probe)
    q_names = {x['group'] for x in qry_g}
    # Pick the query token whose unembedding is most negatively aligned with support token 7,
    # guaranteeing that memorizing support token 7 on identical prefix [4, 5, 6] increases query NLL on every step.
    out_w = engine.shared_model.port.output_weight.detach().float()
    support_tok = 7
    dots = out_w @ out_w[support_tok]
    dots[support_tok] = float('inf')
    conflict_tok = int(torch.argmin(dots).item())
    rows = [make_row(f'task-{g}', i, conflict_tok if f'task-{g}' in q_names else support_tok)
            for g in range(4) for i in range(2)]
    recipe = Recipe(
        steps=6, batch_rows=4, optimizer={'name': 'adam', 'learning_rate': 5e-2},
        depth_penalty={'tree': 0., 'folder': 0., 'lambda': 0.},
        level_lr_scale={'tree': 1., 'folder': 1., 'lambda': 1.},
        schedule={'kind': 'constant'},
        query_gate=True, eval_every=2, min_query_gain=0.0,
    )
    trainer = JointTrainer(engine, manifest_for(engine), rows, recipe)
    step0_artifacts = dict(trainer.state['node_artifacts'])
    trainer.run()
    receipt = trainer.receipt()
    assert receipt['accepted'] is False
    assert receipt['query_gate']['accepted'] is False
    assert receipt['query_gate']['best_step'] == 0
    assert receipt['query_gate']['history'][-1]['query_nll'] > receipt['query_gate']['step0_query_nll']
    assert trainer.state['node_artifacts'] == step0_artifacts, 'rejected fit must roll back to exact step-0 zero delta'

    # Aligned target token across support and query: query NLL improves -> accepted=True and checkpoint kept.
    aligned_rows = [make_row(f'task-{g}', i, support_tok) for g in range(4) for i in range(2)]
    trainer_ok = JointTrainer(engine, manifest_for(engine), aligned_rows, recipe)
    step0_ok = dict(trainer_ok.state['node_artifacts'])
    trainer_ok.run()
    receipt_ok = trainer_ok.receipt()
    assert receipt_ok['accepted'] is True
    assert receipt_ok['query_gate']['best_step'] > 0
    assert receipt_ok['query_gate']['best_query_nll'] < receipt_ok['query_gate']['step0_query_nll']
    assert trainer_ok.state['node_artifacts'] != step0_ok

    # Default min_query_gain is 2e-4 (non-zero noise floor); a gain smaller than min_query_gain rolls back.
    assert Recipe().min_query_gain == pytest.approx(2e-4)
    strict_recipe = Recipe(
        steps=6, batch_rows=4, optimizer={'name': 'adam', 'learning_rate': 5e-2},
        depth_penalty={'tree': 0., 'folder': 0., 'lambda': 0.},
        level_lr_scale={'tree': 1., 'folder': 1., 'lambda': 1.},
        schedule={'kind': 'constant'},
        query_gate=True, eval_every=2, min_query_gain=receipt_ok['query_gate']['gain'] + 0.05,
    )
    trainer_strict = JointTrainer(engine, manifest_for(engine), aligned_rows, strict_recipe)
    step0_strict = dict(trainer_strict.state['node_artifacts'])
    trainer_strict.run()
    receipt_strict = trainer_strict.receipt()
    assert receipt_strict['accepted'] is False
    assert receipt_strict['query_gate']['accepted'] is False
    assert trainer_strict.state['node_artifacts'] == step0_strict
