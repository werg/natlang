from types import SimpleNamespace

import pytest
import torch

from natlang_neuralese.compiler.native_lesson import NativeLessonCodec, load_lesson_block, persist_lesson_block
from natlang_neuralese.model.shared_state import native_step, splice_block
from natlang_neuralese.serve.engine import reads_in_context
from test_native_serving_adapters import engine_fixture


def test_native_lesson_survives_restart_and_receives_gradients_from_reader(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    model = engine.shared_model.eval().requires_grad_(False)
    codec = NativeLessonCodec(engine.width, slots=2)
    lesson = codec.encode(engine, 't10 t11 t12 t13')
    assert len(lesson.token_ids) == 2 and lesson.text == ''
    assert not reads_in_context(lesson)
    ids = {name: engine.native_identity[name] for name in
           ('tokenizer_fingerprint', 'checkpoint_sha256', 'embedding_weight_sha256')}

    def read(block):
        cache = native_step(model, torch.tensor([[engine.role_tokens.consume_open]]))['cache']
        cache = splice_block(model, cache, block, **ids)
        h = native_step(model, torch.tensor([[engine.role_tokens.consume_close, 5]]), cache)['h_final']
        return model.logits(h).float()

    logits = read(lesson)
    logits.square().mean().backward()
    assert all(p.grad.abs().sum().item() > 0 for p in codec.parameters())
    assert all(p.grad is None for p in model.parameters())
    db = tmp_path / 'records.sqlite'
    ident = persist_lesson_block(db, lesson)
    assert persist_lesson_block(db, lesson) == ident
    restored = load_lesson_block(db, ident, engine)
    torch.testing.assert_close(read(restored), logits)
    other = codec.encode(engine, 't14 t15 t12 t13')
    assert not torch.allclose(read(other), logits)
    foreign = SimpleNamespace(native_identity={**engine.native_identity, 'checkpoint_sha256': 'e' * 64})
    with pytest.raises(ValueError, match='foreign native state'):
        load_lesson_block(db, ident, foreign)
    with pytest.raises(ValueError, match='invalid native lesson state id'):
        load_lesson_block(db, '../../other', engine)
    file, = (tmp_path / 'records.sqlite.states').glob('*.nzs')
    with file.open('r+b') as out:
        out.seek(-1, 2)
        byte = out.read(1)[0]
        out.seek(-1, 2)
        out.write(bytes([byte ^ 1]))
    with pytest.raises(ValueError):
        load_lesson_block(db, ident, engine)
    engine.store.close()
