import torch
import pytest

from natlang_neuralese.compiler.live_kb_writer import NativeLessonKeys
from natlang_neuralese.compiler.native_lesson import NativeLessonCodec
from natlang_neuralese.compiler.native_lesson_training import (
    Call, SCHEMA, candidate_lessons, lesson_step, load_native_lesson_checkpoint, utility_key_loss,
)
from test_native_serving_adapters import engine_fixture, nonzero_adapter


def test_native_lesson_gradients_and_frozen_compiled_baseline(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    engine.shared_model.eval().requires_grad_(False)
    adapter, _ = nonzero_adapter(engine)
    head = engine.native_write_text('t1 t2')['id']
    call = Call([('tok', 1), ('block', head), ('tok', 4)], torch.tensor([4, 8, 9]), 1, head, adapter.id)
    codec, keys = NativeLessonCodec(engine.width, 2), NativeLessonKeys(engine.width)
    stats = lesson_step(engine, call, 't1 t4', ['t13 t15 t17', 't22 t23 t24'], codec, keys,
                        threshold=0.2, min_lift=0.01, selected=1)
    assert len(stats['measured_lift']) == 2
    assert stats['measured_lift'] == pytest.approx([
        stats['null_ce'] - max(s, t) for s, t in zip(stats['native_ce'], stats['text_ce'])])
    assert 0 < stats['loss_kl']
    assert all(p.grad is None for p in engine.shared_model.parameters())
    assert all(p.grad is not None and p.grad.abs().sum() > 0 for p in codec.parameters())
    assert keys.query_head.weight.grad.abs().sum() and keys.key_head.weight.grad.abs().sum()
    path = tmp_path / 'memory.pt'
    torch.save({'schema': SCHEMA, 'native_identity': engine.native_identity, 'compiler_sha': 'frozen',
                'slots': 2, 'codec': codec.state_dict(), 'keys': keys.state_dict(), 'threshold': 0.21}, path)
    restored, new_keys, threshold = load_native_lesson_checkpoint(path, engine, compiler_sha='frozen')
    assert threshold == 0.21
    torch.testing.assert_close(restored.slot_offsets, codec.slot_offsets)
    torch.testing.assert_close(new_keys.encode_record_texts(engine, ['t6']), keys.encode_record_texts(engine, ['t6']))
    with pytest.raises(ValueError, match='procedural compiler'):
        load_native_lesson_checkpoint(path, engine, compiler_sha='other')
    engine.store.close()


def test_calibrated_retrieval_handles_all_negative_and_weighted_positive_calls():
    scores = torch.zeros(3, requires_grad=True)
    utility_key_loss(scores, torch.tensor([-0.2, 0., 0.005]), threshold=0.2, min_lift=0.01).backward()
    assert (scores.grad > 0).all()
    scores.grad = None
    utility_key_loss(scores, torch.tensor([0.3, 0.02, -0.5]), threshold=0.2, min_lift=0.01).backward()
    assert scores.grad[0] < scores.grad[1] < 0 < scores.grad[2]


def test_candidate_mining_excludes_answers_and_source_siblings():
    import random
    row = {'task_id': 'a', 'source_groups': ['A'], 'family': 'build', 'site': 'f', 'experience_text': 'own answer'}
    peers = [row, dict(row, task_id='b', experience_text='source sibling'),
             dict(row, task_id='c', source_groups=[], experience_text='peer lesson'),
             dict(row, task_id='d', source_groups=[], family='art', site='other', experience_text='other lesson'),
             dict(row, task_id='e', source_groups=[], lesson_source_task_id='a', experience_text='derived from own')]
    assert candidate_lessons(row, peers, random.Random(3), 3) == ['peer lesson', 'other lesson']


def test_train_entry_persists_and_resumes_a_real_native_step(tmp_path, monkeypatch):
    import json
    from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig, CompiledSiteHead, state_layout
    from natlang_neuralese.compiler.native_lesson_training import main
    from natlang_neuralese.model.native_adapters import target_parameters
    from scripts.neuralese_data import prepare_privileged_kb_rows

    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    state = engine.native_write_text('t12 t13')['id']
    cfg = CompiledSiteConfig(layout=tuple(state_layout(engine.store.get_native_state(state).block)),
                             targets=tuple(sorted(target_parameters(engine.shared_model)))[:1],
                             rank=2, num_slots=2, value_dim=8, key_dim=8, num_heads=2)
    torch.save({'config': cfg.to_dict(), 'head': CompiledSiteHead(cfg).state_dict()}, tmp_path / 'compiler.pt')
    # Production admission is covered by the prepared-row suite. Avoid loading the
    # machine's external held manifests and training pools for these fixture IDs.
    monkeypatch.setattr(prepare_privileged_kb_rows, 'filter_held_rows', lambda rows, **kw: (rows, set()))
    row = {'site': 's', 'header': 't10 t11', 'messages': [{'role': 'user', 'content': 't4 t10 t11 t15'}],
           'target': {'role': 'assistant', 'content': 't13 t14'}, 'source_kind': 'rollout', 'split': 'train'}
    rows = [dict(row, experience_text=f't24 t{i}', task_id=f'case{i}', key=f'k{i}') for i in range(3)]
    rows.append(dict(row, experience_text='t23 t21', task_id='dev', key='dev', split='dev-unseen'))
    path = tmp_path / 'rows.jsonl'
    path.write_text(''.join(json.dumps(r) + '\n' for r in rows))
    args = ['--rows', str(path), '--out', str(tmp_path / 'out'), '--compiler-state', str(tmp_path / 'compiler.pt'),
            '--checkpoint', str(tmp_path / 'native.pt'), '--base', str(tmp_path / 'base'),
            '--device', 'cpu', '--dtype', 'float32', '--slots', '2']
    assert main(args + ['--steps', '1']) == 0
    assert main(args + ['--steps', '2']) == 0
    release = tmp_path / 'out' / 'native-lesson.pt'
    assert torch.load(release, weights_only=True)['step'] == 2
    report = json.loads((tmp_path / 'out' / 'native-lesson-dev.json').read_text())
    assert report['calls'] == 1 and report['paired_results'][0]['row'] == 'dev'
    codec, keys, _ = load_native_lesson_checkpoint(release, engine)
    assert codec.slot_offsets.abs().sum() > 0
    assert keys.encode_record_texts(engine, ['t14']).shape == (1, 128)
    engine.store.close()
