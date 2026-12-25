"""The SGLang actor front: the fork's packed per-token record and the routing between SGLang and the native engine."""
import base64
import json

import numpy as np
import pytest

from natlang_neuralese.serve.engine import GenerationRequest
from natlang_neuralese.serve.sglang_actor import SglangEngine, decode_record
from natlang_neuralese.serve.chat import RequestError


def record(logp, ids, logps):
    # The fork's layout (layers/sampler.py natlang_capture_top_k): <f4 sampled logp | <i4 ids[K] | <f2 logps[K].
    raw = (np.array([logp], '<f4').tobytes() + np.array(ids, '<i4').tobytes() + np.array(logps, '<f2').tobytes())
    return base64.b64encode(raw).decode()


def test_decode_record_prefix_of_larger_k():
    text = record(-0.25, [7, 3, 9], [-0.25, -1.5, -3.0])
    logp, ids, logps = decode_record(text, 2)
    assert logp == -0.25 and ids.tolist() == [7, 3] and logps.astype(float).tolist() == [-0.25, -1.5]
    with pytest.raises(RequestError):
        decode_record(text, 4)


def test_direct_native_endpoint_metrics_include_failures(monkeypatch):
    import threading
    from natlang_neuralese.serve.engine import Engine
    front = object.__new__(SglangEngine)
    front._sglang_lock = threading.Lock()
    front.native_endpoint_metrics = {}
    monkeypatch.setattr(Engine, 'native_write_text', lambda self, text, **kw: (text, kw))
    assert front.native_write_text('hello', value_type='string', adapters=[]) == (
        'hello', {'value_type': 'string', 'adapters': [], 'context': None, 'producer_kind': None})
    def fail(*args, **kwargs):
        raise ValueError('bad input')
    monkeypatch.setattr(Engine, 'native_init_body', fail)
    with pytest.raises(ValueError, match='bad input'):
        front.native_init_body([], None, 'id', 'text')
    metrics = front.native_endpoint_metrics
    assert metrics['natlang_native_endpoint_requests_total{endpoint="write_text"}'] == 1
    assert metrics['natlang_native_endpoint_completed_total{endpoint="write_text"}'] == 1
    assert metrics['natlang_native_endpoint_requests_total{endpoint="init_body"}'] == 1
    assert metrics['natlang_native_endpoint_failures_total{endpoint="init_body"}'] == 1
    assert metrics['natlang_native_endpoint_seconds_total{endpoint="write_text"}'] >= 0


def test_routing_sends_neuralese_turns_to_native():
    plain = GenerationRequest(messages=[], temperature=1.0, rl_capture=True, rl_top_k=128, adapters=[])
    assert SglangEngine.sglang_unsupported(plain, [('tokens', [1, 2]), ('privileged', [3])]) is None
    # Imported native state, also with a declared same-base adapter-state mode, is served on SGLang.
    assert SglangEngine.sglang_unsupported(plain, [('tokens', [1]), ('native_state', 'b0')]) is None
    moded = GenerationRequest(messages=[], native_state_modes={'b0': 'same-base-adapter-state'})
    assert SglangEngine.sglang_unsupported(moded, [('native_state', 'b0')]) is None
    templated = GenerationRequest(messages=[], template={'call': 'f', 'value': 'write'})
    assert SglangEngine.sglang_unsupported(templated, [('tokens', [1])]) is None


def test_recorded_collector_turns_stay_on_sglang():
    # The collector's graph recorder sets native_recording on every turn; it only asks for the capture.
    recorded = GenerationRequest(messages=[], temperature=1.0, rl_capture=True, native_recording=True)
    assert SglangEngine.sglang_unsupported(recorded, [('tokens', [1, 2])]) is None


@pytest.mark.parametrize('mode', ['text', 'text-twin'])
def test_privileged_text_guidance_is_captured_like_the_native_engine(tmp_path, mode):
    """JOLT+ text guidance on the SGLang path: same rendered prompt, insertion point and receipt as serve/engine.py.

    ``text-twin`` (a student under writer off): nothing enters the sampled prompt; the receipt records the same token
    ids and insertion point on both engines.
    """
    import threading
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.rl.privileged_context import REQUEST_SCHEMA, captured_block
    from natlang_neuralese.serve import load_native_engine
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    front.sglang_banned = sorted(front.role_tokens.ids)
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    request = {'schema': REQUEST_SCHEMA, 'invocation': {'name': 'run-1', 'role': 'root'}, 'mode': mode,
               'custody': {'schema': 'natlang.jolt-privileged-custody/1', 'case_id': 'c', 'split': 'train',
                           'world_sha256': 'd' * 64, 'protected_sha256': 'c' * 64},
               'fallback': 'writer failed', 'selection': {'implementation': 'nl', 'sha256': 'b' * 64},
               'facts': [{'id': 'expected_result:0', 'kind': 'expected_result', 'text': 'The verified result is t6.'}]}
    messages = [{'role': 'system', 'content': 't7'}, {'role': 'user', 'content': 't4 t5'}]
    make = lambda: GenerationRequest(messages=messages, temperature=.9, seed=5, max_tokens=4, rl_capture=True,
                                     rl_top_k=3, privileged_context=request, native_recording=True)
    expected = native.generate(make())['x_natlang_rl_capture']
    sampled = [s['token_id'] for s in expected['samples']]
    front._sglang_generate = lambda body: {'output_ids': sampled,
                                           'meta_info': {'natlang_top_k': [record(-1.0, [t, t + 1, t + 2], [-1.0, -2.0, -3.0])
                                                                           for t in sampled]}}
    actual = front.generate(make())['x_natlang_rl_capture']
    assert actual['prompt'] == expected['prompt'] and actual['privileged'] == expected['privileged']
    block = captured_block({'graph_turn': 'run-1#turn1', 'sampling': actual})
    assert block.insert_at == expected['privileged']['insert_at'] and block.token_ids
    if mode == 'text-twin':
        assert list(block.token_ids) == actual['privileged']['token_ids'] == expected['privileged']['token_ids']
        assert not any(segment.get('privileged') for segment in actual['prompt'])
    assert [s['token_id'] for s in actual['samples']] == sampled and actual['finish_reason'] == expected['finish_reason']


def test_streamed_reply_matches_whole_reply(tmp_path):
    """The collector streams: deltas concatenate to the reply text, and the capture equals the non-streamed one."""
    import threading
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    front.sglang_banned = sorted(front.role_tokens.ids)
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    words = front.tokenizer('t4 t5 t6 t7 t8', add_special_tokens=False)['input_ids']
    tokens = list(words) + [sorted(front.stop_ids)[0]]
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in tokens]
    front._sglang_generate = lambda body: {'output_ids': tokens, 'meta_info': {'natlang_top_k': records}}
    front._sglang_stream = lambda body: iter([{'output_ids': tokens[i:i + 2], 'meta_info': {'natlang_top_k': records[i:i + 2]}}
                                              for i in range(0, len(tokens), 2)])
    messages = [{'role': 'user', 'content': 't4 t5'}]
    make = lambda **extra: GenerationRequest(messages=messages, temperature=1.0, max_tokens=16, rl_capture=True,
                                             rl_top_k=2, native_recording=True, request_id='r', seed=1, **extra)
    whole = front.generate(make())
    deltas = []
    streamed = front.generate(make(on_delta=deltas.append))
    assert ''.join(d['text'] for d in deltas) == front.tokenizer.decode(words, skip_special_tokens=False)
    assert streamed['x_natlang_rl_capture'] == whole['x_natlang_rl_capture']
    assert front.sglang_requests == 2 and front.native_fallbacks == 0


@pytest.mark.parametrize('incremental', ['1', '0'])
def test_streamed_text_decodes_only_the_newest_tokens_and_matches_the_whole_reply(tmp_path, monkeypatch, incremental):
    """A streamed reply's deltas concatenate to the whole decode while the front decodes each token a bounded number of
    times: decoding the whole reply at every 8-token chunk was 57-79% of the front's GIL time at 32-128 collection
    streams (2026-11-24). NATLANG_SGLANG_INCREMENTAL_DETOKENIZE=0 restores the whole-reply decode."""
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    monkeypatch.setenv('NATLANG_SGLANG_INCREMENTAL_DETOKENIZE', incremental)
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    words = front.tokenizer(' '.join(f't{4 + i % 5}' for i in range(400)), add_special_tokens=False)['input_ids']
    decoded = []
    real = front.tokenizer.decode
    monkeypatch.setattr(front.tokenizer, 'decode', lambda ids, **kw: decoded.append(len(ids)) or real(ids, **kw))

    class Request:
        deltas = []
        on_delta = deltas.append

    class Seq:
        items, request = [], Request()
    seq, state = Seq(), {'run': 0, 'text': ''}
    for at in range(0, len(words), 8):
        seq.items.extend(words[at:at + 8])
        front._sglang_emit(seq, state)
    front._sglang_emit(seq, state, final=True)
    assert ''.join(d['text'] for d in Request.deltas) == real(words, skip_special_tokens=False)
    if incremental == '1':
        assert sum(decoded) <= 5 * len(words) and len(Request.deltas) > len(words) // 16
    else:
        assert sum(decoded) > 20 * len(words)


def _span_fixture(tmp_path):
    import threading
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.serve.store import TensorStore
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine, store=TensorStore(tmp_path / 'front-store'))
    front.sglang_export = {'architecture': front.model_config.get('architecture'),
                           'layer_kinds': ['attention' if native.backbone.is_attention(i) else 'finite_convolution'
                                           for i in range(native.backbone.num_layers)],
                           'producer_embedding': {'input_id_offset': native.backbone.embedding_weight.shape[0]}}
    from natlang_neuralese.serve.engine import role_bans
    front.sglang_banned = sorted(role_bans(front.role_tokens))   # as the actor sets them at load
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons, front.sglang_state_writes, front.sglang_capture_dir = {}, 0, None
    roles = front.role_tokens
    word = lambda text: list(front.tokenizer(text, add_special_tokens=False)['input_ids'])

    def capture(ids, start, end, metadata, adapter=None, imports=None):
        # What the fork exports for ids[start:end]: the native forward of the whole sequence with its producing mask,
        # written as a native-state file of the front's metadata (the fork's NatlangCapture writer).
        import os
        import uuid
        import torch
        from natlang_neuralese.model.shared_state import native_step
        from natlang_neuralese.serve.store import write_native_state_file
        inside, mask = False, []
        for token in ids:
            mask.append(inside and token not in (roles.produce_open, roles.produce_close))
            inside = (inside or token == roles.produce_open) and token != roles.produce_close
        with torch.no_grad():
            out = native_step(native.shared_model, torch.tensor([ids]), producing=torch.tensor([mask]))
        rows = slice(start, end)
        tensors = {'token_ids': out['token_ids'][rows], 'embeddings': out['embeddings'][rows],
                   'positions': out['positions'][rows],
                   **{f'layers.{index}.{key}': value[rows] for index, layer in enumerate(out['layers'])
                      for key, value in layer.items() if key != 'kind'}}
        path = os.path.join(front._sglang_scratch(), f'{uuid.uuid4().hex}.safetensors')
        write_native_state_file(path, metadata, tensors)
        return path
    front._sglang_capture = capture
    stored = {'native': [], 'front': []}
    for name, engine in (('native', native), ('front', front)):
        def store(*args, _engine=engine, _name=name, _original=type(engine)._native_store_capture, **kw):
            block, record_ = _original(_engine, *args, **kw)
            stored[_name].append(block.load() if hasattr(block, 'load') else block)   # the front stores a file
            return block, record_
        engine._native_store_capture = store
    return native, front, roles, word, stored


def _scripted(native, front, tokens, make):
    """The native engine drawing exactly `tokens`, and the front given the same tokens by SGLang."""
    script = iter(tokens)
    native._native_token = lambda seq: (next(script), -0.5)
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in tokens]
    front._sglang_generate = lambda body: {'output_ids': tokens, 'meta_info': {'natlang_top_k': records}}
    front._sglang_stream = lambda body: iter([{'output_ids': tokens[i:i + 3], 'meta_info': {'natlang_top_k': records[i:i + 3]}}
                                              for i in range(0, len(tokens), 3)])
    return native.generate(make()), front.generate(make())


def _protocol_view(capture):
    samples = [{key: value for key, value in sample.items() if key not in ('logp', 'top_k')} for sample in capture['samples']]
    writes = [{key: value for key, value in write.items() if key not in ('state_id',)} for write in capture['writes']]
    return samples, capture['generated_inputs'], writes, capture['finish_reason']


def _same_reply_and_blocks(actual, expected, stored):
    """The same reply and stored blocks from both engines. A native-state id hashes the block's FP32 tensors, which two
    computation paths need not reproduce bit for bit (BLAS paths differ by CPU), so ids are compared through the blocks."""
    import torch
    strip = lambda content: [{k: v for k, v in part.items() if k != 'id'} if isinstance(part, dict) else part
                             for part in (content if isinstance(content, list) else [content])]
    mine_message, their_message = actual['choices'][0]['message'], expected['choices'][0]['message']
    assert {k: v for k, v in mine_message.items() if k != 'content'} == {k: v for k, v in their_message.items() if k != 'content'}
    assert strip(mine_message['content']) == strip(their_message['content'])
    assert len(stored['front']) == len(stored['native'])
    for mine, theirs in zip(stored['front'], stored['native']):
        assert torch.equal(mine.token_ids, theirs.token_ids) and torch.equal(mine.positions, theirs.positions)
        assert mine.embeddings.dtype == theirs.embeddings.dtype
        assert torch.allclose(mine.embeddings.float(), theirs.embeddings.float())
        for a, b in zip(mine.layers, theirs.layers):
            assert a['kind'] == b['kind'] and a.keys() == b.keys()
            for key in a:
                if key != 'kind':
                    assert a[key].dtype == b[key].dtype and torch.allclose(a[key], b[key], atol=1e-4, rtol=1e-3)


def test_produce_span_follows_the_native_protocol_and_stores_the_same_block(tmp_path):
    import torch
    native, front, roles, word, stored = _span_fixture(tmp_path)
    tokens = (word('t4 t5') + [roles.produce_open] + word('t6 t7 t8') + [roles.produce_close] + word('t4')
              + [roles.produce_open, roles.produce_close] + [sorted(front.stop_ids)[0]])
    make = lambda **extra: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0,
                                             max_tokens=32, rl_capture=True, rl_top_k=2, native_recording=True,
                                             request_id='r', seed=1, **extra)
    expected, actual = _scripted(native, front, tokens, make)
    assert _protocol_view(actual['x_natlang_rl_capture']) == _protocol_view(expected['x_natlang_rl_capture'])
    assert len(stored['front']) == len(stored['native']) == 2 and front.sglang_state_writes == 2
    _same_reply_and_blocks(actual, expected, stored)
    # Streamed: text and native-state deltas in order, the same capture.
    deltas = []
    stored['front'].clear()
    streamed = front.generate(make(on_delta=deltas.append))
    kinds = [next(iter(d)) for d in deltas]
    assert kinds.count('native_state') == 2 and kinds.index('native_state') > 0
    assert _protocol_view(streamed['x_natlang_rl_capture']) == _protocol_view(actual['x_natlang_rl_capture'])


def test_produce_span_capture_file_is_adopted_into_the_store_and_refused_when_wrong(tmp_path):
    """The fork's capture file is the stored block: renamed into the store (nothing left in the capture directory,
    nothing decoded into the front's resident store); a capture that holds other tokens, another identity or no file
    is the front's capture error and leaves no file behind."""
    import os
    from natlang_neuralese.serve.engine import RequestError
    native, front, roles, word, stored = _span_fixture(tmp_path)
    tokens = word('t4') + [roles.produce_open] + word('t6 t7') + [roles.produce_close] + [sorted(front.stop_ids)[0]]
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0, max_tokens=32,
                                     rl_capture=True, rl_top_k=2, native_recording=True, request_id='r', seed=1)
    _, actual = _scripted(native, front, tokens, make)
    (meta,) = actual['native_state']['blocks']
    assert front.store._path(meta['id']).exists() and front.store.resident == 0
    assert not os.listdir(front._sglang_scratch())
    honest = front._sglang_capture
    for lie, error in ((lambda m: {**m, 'text': 'other'}, 'metadata differs'),
                       (lambda m: {**m, 'checkpoint_sha256': 'f' * 64}, 'metadata differs'),
                       (None, 'did not export')):
        def capture(ids, start, end, metadata, adapter=None, imports=None, lie=lie):
            path = honest(ids, start, end, metadata if lie is None else lie(metadata), adapter, imports)
            if lie is None:
                os.unlink(path)
            return path
        front._sglang_capture = capture
        with pytest.raises(RequestError, match=error) as raised:
            _scripted(native, front, tokens, make)
        assert raised.value.code == 'sglang-actor-capture' and not os.listdir(front._sglang_scratch())


@pytest.mark.parametrize('case', ['stop-inside', 'close-without-open', 'nested', 'consume-marker', 'length-inside'])
def test_protocol_failures_match_the_native_engine(tmp_path, case, monkeypatch):
    native, front, roles, word, _ = _span_fixture(tmp_path)
    if case == 'consume-marker':
        # consume markers are banned in every draw (engine.role_bans); a sampled one is reachable with the opt-out
        monkeypatch.setenv('NATLANG_BAN_CONSUME_MARKERS', '0')
        front.sglang_banned = []
    stop = sorted(front.stop_ids)[0]
    tokens, max_tokens = {
        'stop-inside': (word('t4') + [roles.produce_open] + word('t6') + [stop], 32),
        'close-without-open': (word('t4') + [roles.produce_close] + word('t6') + [stop], 32),
        'nested': (word('t4') + [roles.produce_open, roles.produce_open] + word('t6') + [stop], 32),
        'consume-marker': (word('t4') + [roles.consume_open] + word('t6') + [stop], 32),
        'length-inside': (word('t4') + [roles.produce_open] + word('t6 t7'), 4),
    }[case]
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0,
                                     max_tokens=max_tokens, rl_capture=True, rl_top_k=2, native_recording=True,
                                     native_protocol_recovery=True, request_id='r', seed=1)
    expected, actual = _scripted(native, front, tokens, make)
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['protocol_failure'] == theirs['protocol_failure'] and mine['protocol_failure']['code'].startswith('neuralese')
    assert _protocol_view(mine) == _protocol_view(theirs)


def _import_fixture(tmp_path):
    native, front, roles, word, stored = _span_fixture(tmp_path)
    tokens = word('t4') + [roles.produce_open] + word('t6 t7') + [roles.produce_close] + [sorted(front.stop_ids)[0]]
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0, max_tokens=32,
                                     rl_capture=True, rl_top_k=2, native_recording=True, request_id='r', seed=1)
    _scripted(native, front, tokens, make)
    assert stored['native'][0].producer_kind == 'span'
    # the splice path: the same tensors with no producer kind (a contextual or soft state, which splices as stored)
    import dataclasses
    block = dataclasses.replace(stored['native'][0], producer_kind=None)
    block_id = native.store.put_native_state(block).id
    assert front.store.put_native_state(block).id == block_id
    messages = [{'role': 'user', 'content': [{'type': 'text', 'text': 't4 '}, {'type': 'native_state', 'id': block_id},
                                             {'type': 'text', 'text': ' t5'}]}]
    return native, front, roles, word, block, messages


def test_imported_native_state_is_recorded_like_the_native_engine(tmp_path):
    """A turn that imports a produced block: same prompt receipt and imports on both engines; SGLang gets the block's
    positions as placeholders plus the import spec, whose file holds the block's exact tensors."""
    import os
    import torch
    from safetensors.torch import load_file
    native, front, roles, word, block, messages = _import_fixture(tmp_path)
    later = lambda: GenerationRequest(messages=messages, temperature=1.0, max_tokens=8, rl_capture=True, rl_top_k=2,
                                      native_recording=True, request_id='r2', seed=2)
    reply = word('t8') + [sorted(front.stop_ids)[0]]
    script = iter(reply)
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(later())
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in reply]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': reply, 'meta_info': {'natlang_top_k': records}})[1]
    actual = front.generate(later())
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['prompt'] == theirs['prompt'] and actual['native_state']['imports'] == expected['native_state']['imports']
    assert _protocol_view(mine) == _protocol_view(theirs)
    spec, = sent[0]['sampling_params']['custom_params']['natlang_import']
    ids, count = sent[0]['input_ids'], len(block.token_ids)
    assert spec['count'] == count and ids[spec['start'] - 1] == roles.consume_open
    assert ids[spec['start'] + count] == roles.consume_close
    assert all(i >= 2 * native.backbone.embedding_weight.shape[0] for i in ids[spec['start']:spec['start'] + count])
    assert len(ids) == mine['samples'][0]['query_own_position'] + 1 + count  # imported positions are not own positions
    assert spec['path'] == str(front.store._path(messages[0]['content'][1]['id']))   # the stored file itself, no import copy
    assert not [name for name in os.listdir(front._sglang_scratch()) if not name.startswith('adapter-')]
    saved = load_file(spec['path'])
    for index, layer in enumerate(block.layers):
        for name, value in layer.items():
            if name != 'kind':
                assert torch.equal(saved[f'layers.{index}.{name}'], value.cpu())


def test_text_written_state_is_read_as_its_tokens_in_the_readers_context(tmp_path, monkeypatch):
    """A state written from text (write-text) is a produce span at the end of its producing call (here, with no call
    given, `Engine.text_producer_messages`), the same on both engines. By default (NATLANG_NEURALESE_SPAN_IN_CONTEXT=0)
    both engines splice the stored latent KV/conv state (`exact-native-state`); NATLANG_NEURALESE_SPAN_IN_CONTEXT=1
    is the opt-in debug override that consumes its exact tokens inline (`in-context-text`, no consume markers).
    A legacy context-free text write ('text' or store-marked pre-header state) still reads in context unless
    NATLANG_NEURALESE_TEXT_IN_CONTEXT=0."""
    import torch
    from natlang_neuralese.model.shared_state import native_step
    native, front, roles, word, stored = _span_fixture(tmp_path)
    front.sglang_url = 'http://fork.invalid'   # the write goes through the fork's capture request (mocked natively)
    front.native_endpoint_metrics = {}
    text = 't6 t7 t9'
    written = front.native_write_text(text, value_type='Neuralese<string>')
    assert native.native_write_text(text, value_type='Neuralese<string>')['id'] == written['id']
    block_id = written['id']
    # Written at the end of its producer call: the rendered call, its (empty) answer opened, produce_open, the text.
    source = written['source_capture']
    document = [token for segment in source['segments'] for token in segment['token_ids']]
    frame = [token for segment in native.rendered_prompt_segments(native.text_producer_messages(text), None)
             for token in segment['token_ids']]
    start, stop = source['payload_start'], source['payload_stop']
    assert document[:len(frame)] == frame and document[start - 1] == roles.produce_open and start > len(frame)
    assert document[start:stop] == native.store.get_native_state(block_id).block.token_ids.tolist()
    assert document[stop:] == [roles.produce_close]
    tokens = list(native.store.get_native_state(block_id).block.token_ids.tolist())
    messages = [{'role': 'user', 'content': [{'type': 'text', 'text': 't4 '}, {'type': 'native_state', 'id': block_id},
                                             {'type': 'text', 'text': ' t5'}]}]
    later = lambda: GenerationRequest(messages=messages, temperature=1.0, max_tokens=8, rl_capture=True, rl_top_k=2,
                                      native_recording=True, request_id='r2', seed=2)
    reply = word('t8') + [sorted(front.stop_ids)[0]]
    seen = []
    script = iter(reply)
    native._native_token = lambda seq: (seen.append(seq.logits.detach().clone()), (next(script), -0.5))[1]
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in reply]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': reply, 'meta_info': {'natlang_top_k': records}})[1]
    # Default: true Neuralese latent state splicing (`exact-native-state`), no plain-text fallback.
    default_native = native.generate(later())
    default_front = front.generate(later())
    assert default_native['native_state']['imports'][0]['mode'] == 'exact-native-state'
    assert default_front['native_state']['imports'][0]['mode'] == 'exact-native-state'
    assert sent[0]['sampling_params']['custom_params']['natlang_import']
    assert not front.reads_in_context(block_id, front.stored_native_state(block_id))
    # Opt-in debug override: NATLANG_NEURALESE_SPAN_IN_CONTEXT=1 reads the span as inline tokens.
    monkeypatch.setenv('NATLANG_NEURALESE_SPAN_IN_CONTEXT', '1')
    seen.clear()
    sent.clear()
    script = iter(reply)
    expected = native.generate(later())
    actual = front.generate(later())
    receipt = {'id': block_id, 'mode': 'in-context-text', 'observed_native_state_id': block_id}
    assert expected['native_state']['imports'] == actual['native_state']['imports'] == [receipt]
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['prompt'] == theirs['prompt'] and _protocol_view(mine) == _protocol_view(theirs)
    assert not [segment for segment in mine['prompt'] if segment['kind'] == 'native_state']
    # The text's tokens stand inline where the state was declared: no consume markers, no imported placeholders.
    ids = sent[0]['input_ids']
    assert roles.consume_open not in ids and roles.consume_close not in ids
    at = next(i for i in range(len(ids)) if ids[i:i + len(tokens)] == tokens)
    assert ids[:at] == word('t4') or ids[at - len(word('t4')):at] == word('t4')
    assert 'natlang_import' not in sent[0]['sampling_params'].get('custom_params', {})
    # The reader's first-token logits are those of the prompt with the text's tokens inline.
    prompt_ids = [token for segment in theirs['prompt'] for token in segment['token_ids']]
    with torch.no_grad():
        inline = native.shared_model.logits(native_step(native.shared_model, torch.tensor([prompt_ids]))['h_final'][:, -1])
    from natlang_neuralese.serve.engine import role_bans
    inline[..., sorted(role_bans(roles))] = float('-inf')   # the draw's logits carry the consume-marker bans
    assert torch.allclose(seen[0].float(), inline.float(), atol=1e-4)
    # The state's header says it is a produce span: an engine with no memory of the write (a restarted front, another
    # engine's store the file was carried to) honors the env override consistently.
    import dataclasses
    stored_block = native.store.get_native_state(block_id).block
    assert stored_block.producer_kind == 'span' and front.stored_native_state(block_id).producer_kind == 'span'
    assert not native.__dict__.get('_text_written_states') and not front.__dict__.get('_text_written_states')
    script = iter(reply)
    assert native.generate(later())['native_state']['imports'][0]['mode'] == 'in-context-text'
    assert front.reads_in_context(block_id, front.stored_native_state(block_id))
    monkeypatch.delenv('NATLANG_NEURALESE_SPAN_IN_CONTEXT')
    # A legacy text write: 'text' reads in context unless NATLANG_NEURALESE_TEXT_IN_CONTEXT=0, and one stored before the
    # header field existed reads in context only where its store marked it.
    legacy_text = native.store.put_native_state(dataclasses.replace(stored_block, producer_kind='text')).id
    assert native.reads_in_context(legacy_text, native.store.get_native_state(legacy_text).block)
    monkeypatch.setenv('NATLANG_NEURALESE_TEXT_IN_CONTEXT', '0')
    assert not native.reads_in_context(legacy_text, native.store.get_native_state(legacy_text).block)
    monkeypatch.delenv('NATLANG_NEURALESE_TEXT_IN_CONTEXT')
    legacy_id = native.store.put_native_state(dataclasses.replace(stored_block, producer_kind=None)).id
    assert legacy_id != block_id
    old = lambda: GenerationRequest(messages=[{'role': 'user', 'content': [
        {'type': 'text', 'text': 't4 '}, {'type': 'native_state', 'id': legacy_id}, {'type': 'text', 'text': ' t5'}]}],
        temperature=1.0, max_tokens=8, rl_capture=True, rl_top_k=2, native_recording=True, request_id='r3', seed=2)
    script = iter(reply)
    assert native.generate(old())['native_state']['imports'][0]['mode'] == 'exact-native-state'
    native._note_text_write(legacy_id)
    script = iter(reply)
    assert native.generate(old())['native_state']['imports'][0]['mode'] == 'in-context-text'


def test_produce_span_is_read_as_its_tokens_in_the_readers_context(tmp_path, monkeypatch):
    """A produce span read by another call splices its stored latent KV/conv state (`exact-native-state`) by default
    on both engines; NATLANG_NEURALESE_SPAN_IN_CONTEXT=1 is the opt-in debug override that consumes its exact tokens
    inline (`in-context-text`, no consume markers, no natlang_import)."""
    native, front, roles, word, stored = _span_fixture(tmp_path)
    tokens = word('t4') + [roles.produce_open] + word('t6 t7') + [roles.produce_close] + [sorted(front.stop_ids)[0]]
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0, max_tokens=32,
                                     rl_capture=True, rl_top_k=2, native_recording=True, request_id='r', seed=1)
    _scripted(native, front, tokens, make)
    block = stored['native'][0]
    assert block.producer_kind == 'span' and stored['front'][0].producer_kind == 'span'
    block_id = native.store.put_native_state(block).id
    assert front.store.put_native_state(block).id == block_id
    span = list(block.token_ids.tolist())
    assert span == word('t6 t7')
    messages = [{'role': 'user', 'content': [{'type': 'text', 'text': 't4 '}, {'type': 'native_state', 'id': block_id},
                                             {'type': 'text', 'text': ' t5'}]}]
    later = lambda: GenerationRequest(messages=messages, temperature=1.0, max_tokens=8, rl_capture=True, rl_top_k=2,
                                      native_recording=True, request_id='r2', seed=2)
    reply = word('t8') + [sorted(front.stop_ids)[0]]
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in reply]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': reply, 'meta_info': {'natlang_top_k': records}})[1]
    script = iter(reply)
    native._native_token = lambda seq: (next(script), -0.5)
    assert native.generate(later())['native_state']['imports'][0]['mode'] == 'exact-native-state'
    assert front.generate(later())['native_state']['imports'][0]['mode'] == 'exact-native-state'
    assert sent[0]['sampling_params']['custom_params']['natlang_import']
    # Opt-in debug override: NATLANG_NEURALESE_SPAN_IN_CONTEXT=1 reads inline as tokens.
    monkeypatch.setenv('NATLANG_NEURALESE_SPAN_IN_CONTEXT', '1')
    sent.clear()
    script = iter(reply)
    expected = native.generate(later())
    actual = front.generate(later())
    receipt = {'id': block_id, 'mode': 'in-context-text', 'observed_native_state_id': block_id}
    assert expected['native_state']['imports'] == actual['native_state']['imports'] == [receipt]
    assert actual['x_natlang_rl_capture']['prompt'] == expected['x_natlang_rl_capture']['prompt']
    ids = sent[0]['input_ids']
    assert roles.consume_open not in ids and roles.consume_close not in ids
    assert any(ids[i:i + len(span)] == span for i in range(len(ids)))
    assert 'natlang_import' not in sent[0]['sampling_params'].get('custom_params', {})


def test_same_base_adapter_state_mode_imports_with_the_native_receipt(tmp_path):
    """A declared same-base adapter-state import: the same receipt (source/target identities, target position) in
    the prompt capture and the imports on both engines, the state spliced through the same placeholders."""
    from natlang_neuralese.serve.engine import RequestError
    native, front, roles, word, block, messages = _import_fixture(tmp_path)
    block_id = messages[0]['content'][1]['id']
    later = lambda modes: GenerationRequest(messages=messages, temperature=1.0, max_tokens=8, rl_capture=True,
                                            rl_top_k=2, native_recording=True, request_id='r2', seed=2,
                                            native_state_modes=modes)
    reply = word('t8') + [sorted(front.stop_ids)[0]]
    script = iter(reply)
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(later({block_id: 'same-base-adapter-state'}))
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in reply]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': reply, 'meta_info': {'natlang_top_k': records}})[1]
    actual = front.generate(later({block_id: 'same-base-adapter-state'}))
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    imports = actual['native_state']['imports']
    assert imports == expected['native_state']['imports'] and imports[0]['mode'] == 'same-base-adapter-state'
    assert imports[0]['adapter_state_consumption']['target_position_start'] == sent[0]['sampling_params'][
        'custom_params']['natlang_import'][0]['start']
    assert mine['prompt'] == theirs['prompt'] and _protocol_view(mine) == _protocol_view(theirs)
    for modes in ({'other': 'same-base-adapter-state'}, {block_id: 'semantic'}):
        try:
            front.generate(later(modes))
        except RequestError as error:
            assert error.code == 'neuralese-native-state-mode'
        else:
            raise AssertionError(f'{modes} was accepted')


def test_forced_teacher_replay_records_like_the_native_engine(tmp_path, monkeypatch):
    """Forced teacher replay on SGLang: the same structural capture (forced samples, no law, teacher receipt, replay
    prompt hash), the same stored producer block, and no SGLang generation besides the span export."""
    import hashlib
    native, front, roles, word, stored = _span_fixture(tmp_path)
    prompt = [{'role': 'user', 'content': 't4 t5'}]
    source = {'schema': 'natlang.teacher-turn-source/1', 'source_path': 'qwen-turns/row-001.jsonl',
              'source_view': 'privileged-hint', 'source_file_sha256': 'f' * 64,
              'source_verification_path': 'qwen-turns/source-verification.json',
              'transfer_receipt_path': 'qwen-turns/transfer-receipt.json', 'invocation_id': 'task/child-1',
              'ordinal': 0, 'turn_sha256': 'a' * 64, 'task_sha256': 'b' * 64,
              'prompt_sha256': hashlib.sha256(json.dumps({'messages': prompt, 'tools': []}, ensure_ascii=False,
                  sort_keys=True, separators=(',', ':')).encode()).hexdigest(),
              'actor': {'model': 'nvidia/Qwen3.6-35B-A3B-NVFP4', 'revision': '1355db6a052410cfd62085d94b58866fd0f2c3c5',
                        'actor_source_path': 'qwen-turns/actor.json', 'actor_source_sha256': 'c' * 64,
                        'execution_identity_path': 'qwen-turns/execution.json', 'execution_identity_sha256': 'e' * 64}}
    marker = 'NATLANGQWENSPAN0123456789END'
    target = {'schema': 'natlang.native-teacher-forced-turn/1', 'source_receipt': source,
              'native_text_spans': [{'path': ['content'], 'marker': marker, 'text': 't6 t7'}],
              'assistant': {'role': 'assistant', 'content': 't8 ' + marker}}
    for engine in (native, front):  # a chat template that renders the reply exactly after its prompt
        def forced_template(messages, tools=None, tokenize=False, add_generation_prompt=False, _engine=engine, **kwargs):
            rendered = ''.join(f"<{m['role']}>{m.get('content', '')}" for m in messages)
            rendered += '<assistant>' if add_generation_prompt else ''
            return _engine.tokenizer(rendered, add_special_tokens=False)['input_ids'] if tokenize else rendered
        monkeypatch.setattr(engine.tokenizer, 'apply_chat_template', forced_template)
    make = lambda: GenerationRequest(messages=prompt, temperature=0.0, max_tokens=64, native_recording=True, rl_capture=True,
                                     forced_message=target, request_id='forced', seed=1)
    assert SglangEngine.sglang_unsupported(make(), [('tokens', [1])]) is None
    expected = native.generate(make())
    front._sglang_generate = lambda body: (_ for _ in ()).throw(AssertionError('forced replay sampled on SGLang'))
    actual = front.generate(make())
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['schema'] == theirs['schema'] == 'natlang.native-teacher-forced-capture/1'
    for key in ('teacher_source_receipt', 'replay_prompt_sha256', 'samples', 'generated_inputs', 'prompt'):
        assert mine[key] == theirs[key], key
    assert all(sample['forced'] is True and sample['logp'] is None for sample in mine['samples'])
    assert _protocol_view(mine) == _protocol_view(theirs)
    _same_reply_and_blocks(actual, expected, stored)
    assert len(stored['front']) == len(stored['native']) == 1
    assert stored['front'][0].text == stored['native'][0].text == 't6 t7'
    short = GenerationRequest(messages=prompt, temperature=0.0, max_tokens=2, native_recording=True, rl_capture=True,
                              forced_message=target, request_id='short', seed=1)
    try:
        front.generate(short)
    except RequestError as error:
        assert error.code == 'forced-message'
    else:
        raise AssertionError('a forced reply beyond max_tokens was accepted')


@pytest.mark.parametrize('case', ['decode', 'write', 'write-continues'])
def test_templated_replies_follow_the_native_engine(tmp_path, case):
    """Templated decode/write on SGLang: the prefix (and a write's open marker) fed after the prompt without samples,
    a write's span stopped at its close and followed by the fed suffix, sampling resumed when the suffix has no stop."""
    native, front, roles, word, stored = _span_fixture(tmp_path)
    stop = sorted(front.stop_ids)[0]
    write = case != 'decode'
    prefix = word('t8 t9')
    suffix = [] if not write else word('t3') + ([stop] if case == 'write' else [])
    sampled = {'decode': word('t6') + [stop], 'write': word('t6 t7') + [roles.produce_close],
               'write-continues': word('t6 t7') + [roles.produce_close] + word('t5') + [stop]}[case]

    def plan(seq):
        if write:
            seq.native_template_value_type = 'string'
        return list(prefix), list(suffix)
    for engine in (native, front):
        engine._native_template_plan = plan
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0, max_tokens=32,
                                     rl_capture=True, rl_top_k=2, native_recording=True, request_id='tpl', seed=1,
                                     template={'call': 'return_result', 'value': 'write' if write else 'decode'})
    script = iter(sampled)
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(make())
    remaining, sent = list(sampled), []

    def generate(body):
        sent.append(body)
        stops, out = set(body['sampling_params']['stop_token_ids']), []
        while remaining and len(out) < body['sampling_params']['max_new_tokens']:
            out.append(remaining.pop(0))
            if out[-1] in stops:
                break
        return {'output_ids': out, 'meta_info': {'natlang_top_k': [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in out]}}
    front._sglang_generate = generate
    actual = front.generate(make())
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert _protocol_view(mine) == _protocol_view(theirs) and mine['prompt'] == theirs['prompt']
    _same_reply_and_blocks(actual, expected, stored)
    assert len(sent) == (2 if case == 'write-continues' else 1)
    first = sent[0]['input_ids']
    assert first[-len(prefix) - write:] == prefix + [roles.produce_open] * write
    assert (roles.produce_close in sent[0]['sampling_params']['stop_token_ids']) == write
    if case == 'write-continues':
        assert sent[1]['input_ids'] == first + word('t6 t7') + [roles.produce_close] + suffix
        assert roles.produce_close not in sent[1]['sampling_params']['stop_token_ids']
    assert len(stored['front']) == len(stored['native']) == int(write)


@pytest.mark.parametrize('streamed', [False, True])
def test_guidance_rewinds_on_sglang_like_the_native_engine(tmp_path, monkeypatch, streamed):
    """A guidance rejection on SGLang: the draw stops, the bookkeeping rewinds as natively, the rewound position is
    drawn alone under its ban, and the capture, rejections and reply match the native engine's."""
    from types import SimpleNamespace
    from natlang_neuralese.serve import guidance
    from natlang_neuralese.serve.guidance import Settings
    native, front, roles, word, stored = _span_fixture(tmp_path)
    stop = sorted(front.stop_ids)[0]

    class RejectOnce:
        def __init__(self, settings):
            self.settings, self.rejections, self.rejected = SimpleNamespace(retries=4), [], False
        def forced_prefix(self):
            return ''
        def check(self, text):
            if not self.rejected and 't7' in text:
                self.rejected = True
                return 'controlled rejection', text.index('t6')
        def rewind(self, offset):
            pass
        def accept(self, offset):
            pass
    monkeypatch.setattr(guidance, 'Guide', RejectOnce)
    t = {name: word(name)[0] for name in ('t4', 't5', 't6', 't7', 't8', 't9')}
    deltas = {'native': [], 'front': []}
    make = lambda name: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0,
                                          max_tokens=32, rl_capture=True, rl_top_k=2, native_recording=True,
                                          request_id='g', seed=1, guidance=Settings(syntax=False),
                                          on_delta=deltas[name].append if streamed else None)
    script = iter([t['t5'], t['t6'], t['t7'], t['t8'], t['t9'], stop])
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(make('native'))
    replies, sent = [[t['t5'], t['t6'], t['t7'], t['t4']], [t['t8']], [t['t9'], stop]], []

    def stream(body):
        sent.append(body)
        for token in replies[len(sent) - 1]:
            yield {'output_ids': [token], 'meta_info': {'natlang_top_k': [record(-0.5, [token, token + 1], [-0.5, -1.5])]}}
    front._sglang_stream = stream
    front._sglang_generate = lambda body: (_ for _ in ()).throw(AssertionError('guided draws stream'))
    actual = front.generate(make('front'))
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert actual['x_natlang_guidance'] == expected['x_natlang_guidance'] and expected['x_natlang_guidance']['rejections']
    assert _protocol_view(mine) == _protocol_view(theirs)
    assert actual['choices'][0]['message'] == expected['choices'][0]['message']
    assert len(sent) == 3 and sent[1]['input_ids'] == sent[0]['input_ids'] + [t['t5']]
    assert sent[1]['sampling_params']['max_new_tokens'] == 1
    assert set(sent[1]['sampling_params']['logit_bias']) == {str(t['t6'])} | {str(x) for x in front.sglang_banned}
    # after the rewound draw only the role bans stay (engine.role_bans)
    assert set(sent[2]['sampling_params'].get('logit_bias') or {}) == {str(x) for x in front.sglang_banned}
    assert sent[2]['input_ids'] == sent[1]['input_ids'] + [t['t8']]
    assert ''.join(d.get('text', '') for d in deltas['front']) == ''.join(d.get('text', '') for d in deltas['native'])
    assert bool(deltas['native']) == streamed


def test_release_native_drops_the_checkpoint_training_state_until_a_native_path_needs_it(tmp_path):
    """After `release_native` neither the model nor the checkpoint's training state (optimizer/EMA tensors that keep
    the checkpoint mmap resident) stays referenced; a native reader reloads both with the exact identity."""
    native, front, roles, word, stored = _span_fixture(tmp_path)
    before = front.native_training_state
    front.release_native({'checkpoint': str(tmp_path / 'native.pt'), 'device': 'cpu'})
    assert front.__dict__['_native_training_state'] is None and front.__dict__['_native_model'] is None
    assert front.native_training_state.keys() == before.keys()
    assert front.__dict__['_native_model'] is not None and front.native_reloads == 1


def test_decide_scores_on_sglang_with_the_native_decision_capture(tmp_path, monkeypatch):
    from natlang_neuralese.serve import native_learning
    from natlang_neuralese.serve.native_learning import decide_native
    native, front, roles, word, block, messages = _import_fixture(tmp_path)
    # The fixture's chat template renders no assistant text, so each option's continuation is its own words here.
    rendered = native_learning.decision_items
    monkeypatch.setattr(native_learning, 'decision_items', lambda renderer, messages, tools, options, open_reply=False, reasoning=None: (
        rendered(renderer, messages, tools, options)[0], [word(option) for option in options]))
    body = {'messages': messages, 'options': ['t6', 't7 t8'], 'native_recording': True}
    expected = decide_native(native, body)
    sent = []

    def generate(request):
        sent.append(request)
        cont = request['input_ids'][request['logprob_start_len'] + 1:]
        return {'meta_info': {'prompt_tokens': len(request['input_ids']), 'cached_tokens': request['logprob_start_len'],
                              'input_token_logprobs': [[None, request['input_ids'][request['logprob_start_len']], None]]
                              + [[-0.25, t, None] for t in cont]}}
    front._sglang_post = generate
    front._sglang_generate = type(front)._sglang_generate.__get__(front)  # the fixture stubs the counted call
    front.sglang_actor_export = {'kind': 'exact', 'format': 'sglang-hf-bfloat16-vendor-projection', 'sha256': 'e' * 64}
    actual = decide_native(front, body)
    capture = dict(actual['native_decision_capture'])
    # SGLang-scored options carry the export, so the learner guards them instead of the exact native probe.
    assert capture.pop('actor_export') == front.sglang_actor_export and 'actor_export' not in expected['native_decision_capture']
    assert capture == expected['native_decision_capture']
    assert actual['tokens'] == expected['tokens'] and actual['native_state_imports'] == expected['native_state_imports']
    assert actual['log_probs'] == [-0.25 * n for n in expected['tokens']]
    assert all(r['sampling_params']['custom_params']['natlang_import'] for r in sent) and front.native_fallbacks == 0
    assert len(sent) == 2, 'each option is scored once (the first warms the radix cache for the others)'
    metrics = front.progress_metrics()  # the radix-cache hit rate is telemetry (docs/ENGINE_PARITY.md)
    assert metrics['natlang_sglang_prompt_tokens_total'] == sum(len(r['input_ids']) for r in sent)
    assert metrics['natlang_sglang_cached_prompt_tokens_total'] == sum(r['logprob_start_len'] for r in sent)
    # A batch scores its items concurrently and keeps their order; an item's failure stays its own.
    from natlang_neuralese.serve.native_learning import decide_many_native
    sent.clear()
    many = decide_many_native(front, {'items': [body, {**body, 'options': ['t7 t8']}, {'messages': messages, 'options': []}]})
    assert many['results'][0]['log_probs'] == actual['log_probs'] and many['results'][1]['tokens'] == [expected['tokens'][1]]
    assert 'error' in many['results'][2] and len(sent) == 3


def test_decisions_warm_the_shared_opening_once_before_scoring(tmp_path, monkeypatch):
    """`cache_messages`: one prefill request of exactly the opening's tokens per distinct opening, sent before any item
    scores an option (concurrent items wait for it), skipped without the hint or when opted out; scores unchanged."""
    import threading
    import time
    from natlang_neuralese.serve import native_learning
    from natlang_neuralese.serve.native_learning import decide_many_native
    from natlang_neuralese.serve.targets import _items, opening_items
    native, front, roles, word, stored = _span_fixture(tmp_path)

    def decision_items(renderer, messages, tools, options, open_reply=False, reasoning=None):  # the prompt as served; each option its own words
        prompt = renderer.render_request(messages, tools)
        return _items(renderer, prompt.segments, prompt.blocks, prompt.escape_nonce), [word(o) for o in options]
    monkeypatch.setattr(native_learning, 'decision_items', decision_items)
    front.sglang_state_grid = 4  # the fixture's openings are a few tokens; LFM3's grid is 256
    sent, lock = [], threading.Lock()

    def generate(request):
        warm = 'logprob_start_len' not in request
        if warm:
            time.sleep(0.05)  # items that do not wait for the warm request would score meanwhile
        with lock:
            sent.append(request)
        if warm:
            return {'meta_info': {'prompt_tokens': len(request['input_ids']), 'cached_tokens': 0}}
        cont = request['input_ids'][request['logprob_start_len'] + 1:]
        return {'meta_info': {'prompt_tokens': len(request['input_ids']), 'cached_tokens': 0,
                              'input_token_logprobs': [[None, request['input_ids'][request['logprob_start_len']], None]]
                              + [[-0.25 * (1 + t % 3), t, None] for t in cont]}}
    front._sglang_post = generate
    front._sglang_generate = type(front)._sglang_generate.__get__(front)
    first, second = ([{'role': 'system', 'content': text}] for text in ('t1 t2 t3 t1 t2 ', 't3 t2 t1 t3 t2 '))
    item = lambda opening, text, **extra: {'messages': opening + [{'role': 'user', 'content': text}],
                                           'continuations': ['t6', 't7 t8'], 'cache_messages': 1, **extra}
    items = [item(first, 't4 t5'), item(first, 't5 t4'), item(second, 't4'), item(first, 't4 t4 t5')]
    warmed = lambda: [r for r in sent if 'logprob_start_len' not in r]

    # The fixture's template appends its generation prompt after any messages, so the opening's rendering is not a
    # token prefix of the prompt: nothing to warm.
    assert all('error' not in result for result in decide_many_native(front, {'items': items})['results'])
    assert not warmed() and len(sent) == 2 * len(items)
    sent.clear()
    front.tokenizer.chat_template = ("{% for message in messages %}{{ message['content'] }}{% endfor %}"
                                     "{% if add_generation_prompt %}assistant:{% endif %}")
    many = decide_many_native(front, {'items': items})
    assert all('error' not in result for result in many['results']), many
    openings = [[value for _, value in opening_items(front, opening, None)] for opening in (first, second)]
    assert sorted(r['input_ids'] for r in warmed()) == sorted(openings), 'one warm request per distinct opening'
    assert all(r['sampling_params']['max_new_tokens'] == 1 and 'return_logprob' not in r for r in warmed())
    assert not any('custom_params' in r['sampling_params'] for r in warmed()), 'an older fork: grid-aligned state'
    for index, request in enumerate(sent):
        if 'logprob_start_len' in request:  # every option scored after its opening's warm request, from that prefix
            opening = next(o for o in openings if request['input_ids'][:len(o)] == o)
            assert any(r['input_ids'] == opening for r in sent[:index] if 'logprob_start_len' not in r)
            assert len(opening) <= request['logprob_start_len']  # the opening is shorter than the prompt
    assert front.progress_metrics()['natlang_sglang_opening_warms_total'] == 2

    # Within the memo's lifetime the same opening is not warmed again; once it lapses it is.
    sent.clear()
    again = decide_many_native(front, {'items': items[:2]})
    assert again == {'results': many['results'][:2]} and not warmed()
    front.sglang_opening_ttl = 0.0
    decide_many_native(front, {'items': items[:1]})
    assert [r['input_ids'] for r in warmed()] == openings[:1]
    # A fork with the NATLANG_TRACK_INPUT_END marker is asked for the state at the opening's exact end.
    sent.clear()
    front.sglang_track_input_end = True
    assert decide_many_native(front, {'items': items[:1]}) == {'results': many['results'][:1]}
    assert [(r['input_ids'], r['sampling_params']['custom_params']) for r in warmed()] == [
        (openings[0], {'natlang_track_input_end': True})]
    assert all('natlang_track_input_end' not in r['sampling_params'].get('custom_params', {})
               for r in sent if 'logprob_start_len' in r)
    front.sglang_track_input_end = False

    # No hint, or opted out: no warm request, the same scores.
    for case in ('no-hint', 'opted-out'):
        sent.clear()
        front.sglang_warm_openings = case != 'opted-out'
        plain = [{key: value for key, value in i.items() if key != 'cache_messages'} if case == 'no-hint' else i
                 for i in items]
        assert decide_many_native(front, {'items': plain}) == many and not warmed(), case
        assert len(sent) == 2 * len(items)
    front.sglang_warm_openings = True

    # An opening shorter than the state grid stores no state on SGLang: nothing to warm.
    sent.clear()
    front.sglang_state_grid = 256
    decide_many_native(front, {'items': items[:1]})
    assert not warmed()

    # A failed warm request is telemetry; the item still scores.
    front.sglang_state_grid, front.sglang_opening_ttl = 4, 60.0
    front.__dict__.pop('_sglang_openings')
    front._sglang_post = lambda request: (_ for _ in ()).throw(RequestError('sglang-actor-backend', 'down')) \
        if 'logprob_start_len' not in request else generate(request)
    assert decide_many_native(front, {'items': items[:1]}) == {'results': many['results'][:1]}
    assert front.progress_metrics()['natlang_sglang_opening_warm_failures_total'] == 1


def _adapters(engine, names):
    """An xs adapter and a free-lora adapter with nonzero factors on `names`."""
    from dataclasses import replace
    from natlang_neuralese.model.native_adapters import create_adapter
    made = []
    for kind, seed in (('xs', 1), ('free-lora', 2)):
        artifact = create_adapter(engine, {'kind': kind, 'rank': 2, 'seed': seed, 'parameter_names': names}).artifact
        generator = __import__('torch').Generator().manual_seed(seed)
        values = {name: __import__('torch').randn(value.shape, generator=generator) * .05 for name, value in artifact.tensors.items()}
        made.append(engine.store.put_native_tensor_artifact(replace(artifact, tensors=values)).id)
    return made


def test_lowrank_factors_reproduce_the_native_effective_deltas(tmp_path):
    import torch
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.model.native_adapters import (_effective_replacements, lowrank_factors, resolve_adapters,
                                                          target_parameters)
    engine = engine_fixture(tmp_path, 'lfm')
    available = target_parameters(engine.shared_model)
    names = [name for name in available if name.endswith(('q_proj.weight', 'v_proj.weight'))][:3]
    xs, free = _adapters(engine, names)
    entries = [{'id': xs, 'scale': .75}, {'id': free, 'scale': 1.5}]
    resolved = resolve_adapters(engine, entries)
    factors = lowrank_factors(resolved)
    float_params = {name: value.float() for name, value in available.items()}
    replacement, _ = _effective_replacements(float_params, resolved, None)
    for name in names:
        factor_b, factor_a = factors[name]
        assert factor_a.shape[0] == 4  # the two rank-2 adapters' ranks concatenated
        torch.testing.assert_close(float_params[name] + factor_b @ factor_a, replacement['model.' + name], atol=1e-6, rtol=1e-5)


def test_adapted_turns_bind_like_the_native_engine_and_pack_module_factors(tmp_path):
    """On SGLang an adapted turn records the native policy identity and adapter binding, and the slot file packs each
    native matrix's factors at its row offset inside the fork module (q|k|v)."""
    import threading
    import torch
    from safetensors.torch import load_file
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.model.native_adapters import lowrank_factors, resolve_adapters, target_parameters
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine, store=native.store)
    available = target_parameters(native.shared_model)
    names = [name for name in available if name.endswith(('q_proj.weight', 'k_proj.weight'))][:2]
    layer = names[0].split('.layers.')[1].split('.')[0]
    q, k = (f'port.hf.model.layers.{layer}.self_attn.{part}_proj.weight' for part in ('q', 'k'))
    targets = {q: {'module': f'layers.{layer}.qkv_proj', 'offset': 0, 'shape': list(available[q].shape)},
               k: {'module': f'layers.{layer}.qkv_proj', 'offset': available[q].shape[0], 'shape': list(available[k].shape)}}
    xs, free = _adapters(native, [q, k])
    entries = [{'id': xs, 'scale': .5}, free]
    front.sglang_banned, front.sglang_capture_dir = [], None
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons, front.sglang_state_writes = {}, 0
    front.sglang_adapter_slots, front.sglang_adapter_rank, front.sglang_adapter_targets = 2, 8, targets
    front.native_target_shapes = {name: tuple(value.shape) for name, value in available.items()}
    front.sglang_module_rows = {f'layers.{layer}.qkv_proj': available[q].shape[0] + 2 * available[k].shape[0]}
    front._adapter_condition = threading.Condition()
    front._adapter_slot_of, front._adapter_slot_users, front._adapter_slot_key = {}, {}, {}
    front._adapter_files, front._adapter_clock = {}, 0
    word = lambda text: list(front.tokenizer(text, add_special_tokens=False)['input_ids'])
    tokens = word('t6 t7') + [sorted(front.stop_ids)[0]]
    make = lambda: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0, max_tokens=8,
                                     rl_capture=True, rl_top_k=2, native_recording=True, request_id='r', seed=1,
                                     adapters=entries)
    assert front._sglang_reason(make(), [('tokens', [1])]) is None
    expected, sent = None, []
    script = iter(tokens)
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(make())
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in tokens]
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': tokens, 'meta_info': {'natlang_top_k': records}})[1]
    actual = front.generate(make())
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['schema'] == theirs['schema'] == 'natlang.native-rl-sampling/3'
    assert mine['policy'] == theirs['policy'] and mine['adapter_binding'] == theirs['adapter_binding']
    spec = sent[0]['sampling_params']['custom_params']['natlang_adapter']
    assert spec['slot'] == 1 and front._adapter_slot_users[1] == 0
    packed = load_file(spec['path'])
    factor_b, factor_a = packed[f'layers.{layer}.qkv_proj.B'], packed[f'layers.{layer}.qkv_proj.A']
    delta = factor_b @ factor_a
    expected_factors = lowrank_factors(resolve_adapters(native, entries))
    for name, offset in ((q, 0), (k, available[q].shape[0])):
        b, a = expected_factors[name]
        torch.testing.assert_close(delta[offset:offset + b.shape[0]], b @ a)
    torch.testing.assert_close(delta[available[q].shape[0] + available[k].shape[0]:], torch.zeros_like(delta[:available[k].shape[0]]))
    front.sglang_adapter_rank = 4  # summed rank 8 in qkv_proj no longer fits: the native engine serves it
    front._adapter_files.clear()
    assert front._sglang_reason(make(), [('tokens', [1])]) == 'adapter rank'


def test_privileged_state_guidance_imports_on_sglang_like_the_native_engine(tmp_path):
    """JOLT+ guidance in import mode (the writer's native state inserted into the teacher's prompt) runs on SGLang:
    same prompt receipt (privileged marks included), guidance receipt and imports as the native engine."""
    from natlang_neuralese.rl.privileged_context import REQUEST_SCHEMA, WRITER_FUNCTION
    native, front, roles, word, block, _ = _import_fixture(tmp_path)
    block_id = native.store.put_native_state(block).id
    request = {'schema': REQUEST_SCHEMA, 'invocation': {'name': 'run-1', 'role': 'root'}, 'mode': 'import',
               'custody': {'schema': 'natlang.jolt-privileged-custody/1', 'case_id': 'c', 'split': 'train',
                           'world_sha256': 'd' * 64, 'protected_sha256': 'c' * 64},
               'selection': {'implementation': 'nl', 'sha256': 'b' * 64},
               'writer': {'function': WRITER_FUNCTION, 'sha256': 'a' * 64}, 'state': {'id': block_id},
               'facts': [{'id': 'expected_result:0', 'kind': 'expected_result', 'text': 'The verified result is t6.'}]}
    messages = [{'role': 'system', 'content': 't7'}, {'role': 'user', 'content': 't4 t5'}]
    make = lambda: GenerationRequest(messages=messages, temperature=.9, seed=5, max_tokens=4, rl_capture=True, rl_top_k=3,
                                     privileged_context=request, native_recording=True, request_id='p')
    reply = word('t8') + [sorted(front.stop_ids)[0]]
    script = iter(reply)
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(make())
    records = [record(-0.5, [t, t + 1, t + 2], [-0.5, -1.5, -2.5]) for t in reply]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': reply, 'meta_info': {'natlang_top_k': records}})[1]
    assert front._sglang_reason(make(), front._prompt_plan(messages, None)) is None
    actual = front.generate(make())
    mine, theirs = actual['x_natlang_rl_capture'], expected['x_natlang_rl_capture']
    assert mine['prompt'] == theirs['prompt'] and mine['privileged'] == theirs['privileged']
    assert any(segment.get('privileged') and segment['kind'] == 'native_state' for segment in mine['prompt'])
    assert actual['native_state']['imports'] == expected['native_state']['imports'] and front.native_fallbacks == 0
    assert sent[0]['sampling_params']['custom_params']['natlang_import']


def test_record_with_the_forks_exact_tail_mass_decodes_and_adds_back_dropped_entries():
    from natlang_neuralese.serve.sglang_actor import record_tail_mass
    plain = record(-0.25, [7, 3, 9], [-0.25, -1.5, -3.0])
    raw = base64.b64decode(plain) + np.array([0.125], '<f4').tobytes()
    text = base64.b64encode(raw).decode()
    logp, ids, logps = decode_record(text, 3)
    assert logp == -0.25 and ids.tolist() == [7, 3, 9] and logps.astype(float).tolist() == [-0.25, -1.5, -3.0]
    assert record_tail_mass(plain, 3) is None and record_tail_mass(text, 3) == pytest.approx(0.125)
    assert record_tail_mass(text, 2) == pytest.approx(0.125 + np.exp(-3.0), rel=1e-3)
    with pytest.raises(RequestError):
        decode_record(text, 4)


def _front(tmp_path):
    import threading
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    front.sglang_banned = sorted(front.role_tokens.ids)
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    return front


@pytest.mark.parametrize('honored', [True, False])
def test_sampling_seed_is_forwarded_and_the_response_records_whether_the_backend_honors_it(tmp_path, honored):
    front = _front(tmp_path)
    front.__dict__['_sglang_seed_support'] = honored
    tokens = list(front.tokenizer('t4 t5', add_special_tokens=False)['input_ids']) + [sorted(front.stop_ids)[0]]
    records = [base64.b64encode(base64.b64decode(record(-0.5, [t, t + 1], [-0.5, -1.5]))
                                + np.array([0.01], '<f4').tobytes()).decode() for t in tokens]
    sent = []
    front._sglang_generate = lambda body: (sent.append(body), {'output_ids': tokens, 'meta_info': {'natlang_top_k': records}})[1]
    response = front.generate(GenerationRequest(messages=[{'role': 'user', 'content': 't4'}], temperature=1.0,
                                                max_tokens=16, rl_capture=True, rl_top_k=2, native_recording=True,
                                                request_id='r', seed=1234))
    body = sent[0]['sampling_params']
    assert body['sampling_seed'] == 1234 and body['custom_params']['natlang_top_k_mass'] is True
    capture = response['x_natlang_rl_capture']
    assert capture['sampling_law']['seed'] == 1234 and 'seed_honored' not in capture['sampling_law']
    assert response['x_natlang_sampling_seed'] == {'seed': 1234, 'honored': honored}
    from natlang_neuralese.common.sampling import top_k_mass
    assert all(top_k_mass(sample['top_k']) == (pytest.approx(0.99), pytest.approx(0.01)) for sample in capture['samples'])


def test_server_info_decides_whether_the_seed_is_honored(tmp_path, monkeypatch):
    import io
    import urllib.request
    front = _front(tmp_path)
    front.sglang_url = 'http://sglang.invalid'
    def serve(payload):
        monkeypatch.setattr(urllib.request, 'urlopen', lambda request, timeout=None: io.BytesIO(json.dumps(payload).encode()))
        front.__dict__.pop('_sglang_seed_support', None)
        return front._sglang_seed_honored()
    assert serve({'enable_deterministic_inference': True}) is True
    assert serve({'server_args': {'enable_deterministic_inference': False}}) is False
    assert serve({'something': 1}) is False
    def down(request, timeout=None):
        raise OSError('down')
    monkeypatch.setattr(urllib.request, 'urlopen', down)
    front.__dict__.pop('_sglang_seed_support', None)
    assert front._sglang_seed_honored() is False


def test_top_p_is_forwarded_to_sglang_and_declared_in_the_sampling_law(tmp_path, monkeypatch):
    """Top-p (common.sampling): SGLang draws from the nucleus and its record stays the untruncated logp, so the capture
    names the law; the native engine draws from the same nucleus; a reply whose path did not apply the requested top_p
    is refused, never recorded under it."""
    import threading
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.serve import load_native_engine
    native = engine_fixture(tmp_path, 'lfm')
    front = load_native_engine(str(tmp_path / 'native.pt'), device='cpu', dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    front.sglang_banned = sorted(front.role_tokens.ids)
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    tokens = list(front.tokenizer('t4 t5', add_special_tokens=False)['input_ids']) + [sorted(front.stop_ids)[0]]
    bodies = []
    def generate(body):
        bodies.append(body)
        return {'output_ids': tokens, 'meta_info': {'natlang_top_k': [record(-0.5, [t], [-0.5]) for t in tokens]}}
    front._sglang_generate = generate
    make = lambda **extra: GenerationRequest(messages=[{'role': 'user', 'content': 't4 t5'}], temperature=1.0,
                                             max_tokens=16, rl_capture=True, request_id='r', seed=1, **extra)
    law = front.generate(make(top_p=.95))['x_natlang_rl_capture']['sampling_law']
    assert bodies[-1]['sampling_params']['top_p'] == .95
    assert law['top_p'] == .95 and law['probabilities'] == 'post-temperature-untruncated' and law['temperature'] == 1.0
    law = front.generate(make())['x_natlang_rl_capture']['sampling_law']
    assert 'top_p' not in bodies[-1]['sampling_params']
    assert 'top_p' not in law and law['probabilities'] == 'post-processing-normalized'
    greedy = front.generate(GenerationRequest(messages=[{'role': 'user', 'content': 't4'}], top_p=.95, max_tokens=4))
    assert 'top_p' not in bodies[-1]['sampling_params'] and greedy['choices']
    # the native engine: the same law, the draw from the nucleus (the tiny random model may draw a produce marker:
    # a recorded protocol failure still declares its law)
    law = native.generate(make(top_p=.5, native_recording=True, native_protocol_recovery=True)
                          )['x_natlang_rl_capture']['sampling_law']
    assert law['top_p'] == .5 and law['probabilities'] == 'post-temperature-untruncated'
    # a path that sampled without the requested nucleus refuses the reply
    consume = SglangEngine._sglang_consume
    def forgetful(self, seq, *args):
        seq.nucleus_applied = None
        return consume(self, seq, *args)
    monkeypatch.setattr(SglangEngine, '_sglang_consume', forgetful)
    with pytest.raises(RequestError, match='not sampled with the requested top_p'):
        front.generate(make(top_p=.95))


@pytest.mark.parametrize('opened', [True, False])
def test_guided_open_reasoning_streams_on_sglang_like_the_native_engine(tmp_path, opened):
    """Fork a6401bbd3 on SGLang: reasoning the generation prompt opened reaches the client while SGLang still draws,
    the rejected call never does, and the deltas, capture and reply equal the native engine's."""
    import threading
    from test_native_guidance import LEXICAL, THINK, actor
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.serve.guidance import Settings
    native = actor(tmp_path, 'lfm', lexical=True, words=LEXICAL + THINK)
    front = load_native_engine(str(tmp_path / 'actor.pt'), dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    from natlang_neuralese.serve.engine import role_bans
    front.sglang_banned = sorted(role_bans(front.role_tokens))   # as the actor sets them at load
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    stop = sorted(front.stop_ids)[0]
    for engine in (native, front):
        engine._prompt_plan = lambda messages, tools, template_kwargs=None: [('tokens', [9] + ([6] if opened else []))]
    deltas = {'native': [], 'front': []}
    make = lambda name: GenerationRequest(messages=[{'role': 'user', 'content': 't9'}], temperature=1.0, max_tokens=16,
                                          rl_capture=True, rl_top_k=2, native_recording=True, request_id='g', seed=1,
                                          guidance=Settings(tools=['good'], syntax=False), on_delta=deltas[name].append)
    script = iter([10, 11, 7, 4, 5, stop])
    native._native_token = lambda seq: (next(script), -0.5)
    expected = native.generate(make('native'))
    replies, sent, seen = [[10, 11, 7, 4, 8], [5], [stop]], [], []

    def stream(body):
        sent.append(body)
        for token in replies[len(sent) - 1]:
            seen.append(list(deltas['front']))  # what the client had when SGLang drew this token
            yield {'output_ids': [token], 'meta_info': {'natlang_top_k': [record(-0.5, [token, token + 1], [-0.5, -1.5])]}}
    front._sglang_stream = stream
    actual = front.generate(make('front'))
    assert actual['x_natlang_guidance'] == expected['x_natlang_guidance']
    assert actual['x_natlang_guidance']['rejections'][0]['reason'] == 'unknown-tool'
    assert _protocol_view(actual['x_natlang_rl_capture']) == _protocol_view(expected['x_natlang_rl_capture'])
    assert actual['choices'][0]['message'] == expected['choices'][0]['message']
    assert deltas['front'] == deltas['native']
    assert seen[3] == ([{'reasoning': 't10'}, {'reasoning': ' t11'}] if opened else [])  # before the reply is final
    assert seen[-1] == seen[3] and not any('[bad(' in str(delta) for delta in deltas['front'])
    assert any('reasoning' in delta for delta in deltas['front']) == opened


@pytest.mark.parametrize('opened', [True, False])
def test_unguided_stream_announces_open_reasoning_on_sglang_like_the_native_engine(tmp_path, opened):
    """An unguided streamed reply on SGLang announces open reasoning as the native engine does, so the HTTP stream
    sends its reasoning as `reasoning_content` and the rest as content without the closing tag."""
    import threading
    from concurrent.futures import Future
    from types import SimpleNamespace
    from test_native_guidance import LEXICAL, THINK, actor, _split, _stream_chunks
    from natlang_neuralese.serve import load_native_engine
    native = actor(tmp_path, 'lfm', lexical=True, words=LEXICAL + THINK)
    front = load_native_engine(str(tmp_path / 'actor.pt'), dtype=native.backbone.embedding_weight.dtype,
                               engine_class=SglangEngine)
    from natlang_neuralese.serve.engine import role_bans
    front.sglang_banned = sorted(role_bans(front.role_tokens))   # as the actor sets them at load
    front._sglang_lock, front.sglang_requests, front.sglang_tokens, front.native_fallbacks = threading.Lock(), 0, 0, 0
    front.native_fallback_reasons = {}
    stop = sorted(front.stop_ids)[0]
    for engine in (native, front):
        engine._prompt_plan = lambda messages, tools, template_kwargs=None: [('tokens', [9] + ([6] if opened else []))]
    tokens = [10, 11, 7, 12, stop]
    records = [record(-0.5, [t, t + 1], [-0.5, -1.5]) for t in tokens]
    front._sglang_stream = lambda body: iter([{'output_ids': tokens[i:i + 2], 'meta_info': {'natlang_top_k': records[i:i + 2]}}
                                              for i in range(0, len(tokens), 2)])
    script = iter(tokens)
    native._native_token = lambda seq: (next(script), -0.5)
    deltas = {'native': [], 'front': []}
    make = lambda name: GenerationRequest(messages=[{'role': 'user', 'content': 't9'}], temperature=1.0, max_tokens=16,
                                          request_id='u', seed=1, on_delta=deltas[name].append)
    expected, actual = native.generate(make('native')), front.generate(make('front'))
    assert actual['choices'][0]['message'] == expected['choices'][0]['message']
    for name in ('native', 'front'):
        assert (deltas[name][0] == {'reasoning_open': True}) == opened
        assert ''.join(d.get('text', '') for d in deltas[name]).replace(' ', '') == 't10t11</think>t12'

    def submit(request):  # the front's deltas and reply through the HTTP stream
        future = Future()
        for item in deltas['front']:
            request.on_delta(item)
        future.set_result(actual)
        return future
    chunks = _stream_chunks(SimpleNamespace(model_name='m', tool_call_format='xml', submit=submit, template_kwargs=lambda value: value),
                            {'messages': [{'role': 'user', 'content': 't9'}], 'temperature': 1.0})
    reasoning, content = _split(chunks)
    if opened:
        assert ''.join(reasoning).strip() == 't10 t11' and content.strip() == 't12'
    else:
        assert not reasoning and content.strip() == 't10 t11 </think> t12'


def test_in_place_update_is_named_in_every_capture():
    # The capture's ``policy`` names the native engine's start checkpoint; an in-place update (grpo.py) is the served policy.
    import threading
    front = object.__new__(SglangEngine)
    front._sglang_lock = threading.Lock()
    front.sglang_actor_export = {'kind': 'exact', 'format': 'sglang-hf', 'sha256': 'a' * 64}
    front.rl_policy_binding = {'checkpoint_sha256': 'b' * 64, 'serving_engine': {}, 'actor_export': {}}
    assert front._served_policy() is None
    front.rebind_in_place('c' * 64, 'd' * 64, version=3)
    assert front._served_policy() == {'version': 3, 'policy_id': 'c' * 64, 'weights_sha256': 'd' * 64,
                                      'tensor_identity': None,
                                      'native_engine': 'start checkpoint (not updated in place)'}
    assert front.sglang_actor_export['sha256'] == 'd' * 64 and front.rl_policy_binding['start_checkpoint_sha256'] == 'b' * 64


def test_sglang_requests_run_on_threads_that_end_with_them():
    """No long-lived worker pool: torch's CPU allocator (mimalloc on aarch64) keeps each idle thread's freed tensor pages,
    so a pool that spread requests over hundreds of idle workers grew the front ~0.8 GB/h. Every request's thread (and a
    score's fan-out threads) ends with the request; a fan-out failure reaches the caller."""
    import threading
    front = object.__new__(SglangEngine)
    front._ids = iter(range(100))
    front._prompt_plan = lambda messages, tools, template_kwargs=None: [('tokens', [1, 2])]
    front._routes_native = lambda request, plan: False
    front._append_only = lambda request, plan: plan
    seen = []

    def run(seq):
        seen.append(threading.current_thread())
        return {'id': seq.request.request_id}
    front._sglang_run = run
    futures = [front.submit(GenerationRequest(messages=[])) for _ in range(8)]
    assert sorted(future.result(timeout=10)['id'] for future in futures) == sorted(f'chatcmpl-{i}' for i in range(8))
    assert len(seen) == 8 and threading.main_thread() not in seen
    for thread in seen:
        thread.join(timeout=10)
        assert not thread.is_alive()
    assert not [t for t in threading.enumerate() if t.name.startswith('sglang-actor')]
    assert SglangEngine._map_threads(lambda x: x * x, [1, 2, 3]) == [1, 4, 9]
    with pytest.raises(ValueError, match='bad option'):
        SglangEngine._map_threads(lambda x: (_ for _ in ()).throw(ValueError('bad option')) if x == 2 else x, [1, 2, 3])
    assert not [t for t in threading.enumerate() if t.name.startswith('sglang-actor')]


def test_capture_after_an_imported_state_matches_the_native_engine(tmp_path):
    """An operator call under its soft prompt state: the front sends the fork one capture request whose imported state
    rows are placeholders replaced by the stored state (`natlang_import`), and the stored capture equals the native
    engine's capture in the same context."""
    import torch
    from natlang_neuralese.model.shared_state import native_step, splice_block
    native, front, roles, word, stored = _span_fixture(tmp_path)
    soft = native.native_write_text('t20 t21 t22')['id']
    block = native.store.get_native_state(soft).block
    front.store.put_native_state(block)
    requests = []

    def capture(ids, start, end, metadata, adapter=None, imports=None):
        # The fork's import: rows [start, start + count) of the sequence are the stored state, not their ids.
        requests.append({'ids': list(ids), 'start': start, 'end': end, 'imports': imports})
        (spliced,) = imports
        cache = native_step(native.shared_model, torch.tensor([ids[:spliced['start']]]))['cache']
        cache = splice_block(native.shared_model, cache, block, checkpoint_sha256=block.checkpoint_sha256,
                             tokenizer_fingerprint=block.tokenizer_fingerprint,
                             embedding_weight_sha256=block.embedding_weight_sha256)
        after = spliced['start'] + spliced['count']
        cache = native_step(native.shared_model, torch.tensor([ids[after:start]]), cache)['cache']
        out = native_step(native.shared_model, torch.tensor([ids[start:end]]), cache, producing=True)
        import os, uuid
        from natlang_neuralese.serve.store import write_native_state_file
        tensors = {'token_ids': out['token_ids'], 'embeddings': out['embeddings'], 'positions': out['positions'],
                   **{f'layers.{index}.{key}': value for index, layer in enumerate(out['layers'])
                      for key, value in layer.items() if key != 'kind'}}
        path = os.path.join(front._sglang_scratch(), f'{uuid.uuid4().hex}.safetensors')
        write_native_state_file(path, metadata, tensors)
        return path
    front._sglang_capture = capture
    front.native_state_enabled = native.native_state_enabled = True
    segments = [{'kind': 'tokens', 'token_ids': word('t4') + [roles.consume_open]}, {'kind': 'native_state', 'id': soft},
                {'kind': 'tokens', 'token_ids': [roles.consume_close] + word('t5')}]
    reply = word('t6 t7') + [sorted(front.stop_ids)[0]]
    expected = native.native_capture(None, reply, prompt_segments=segments)
    actual = front._sglang_native_capture(None, reply, None, None, segments)
    (request,) = requests
    count = len(block.token_ids)
    assert request['imports'] == [{'path': request['imports'][0]['path'], 'start': len(word('t4')) + 1, 'count': count}]
    assert request['start'] == len(word('t4')) + 1 + count + 1 + len(word('t5')) + 1
    assert actual['source_capture']['segments'] == expected['source_capture']['segments']
    assert (actual['source_capture']['payload_start'], actual['source_capture']['payload_stop']) == \
        (expected['source_capture']['payload_start'], expected['source_capture']['payload_stop'])
    mine, theirs = stored['front'][-1], stored['native'][-1]
    assert mine.producer_kind == theirs.producer_kind == 'capture'   # spliced when read (engine.reads_in_context)
    for index, (a, b) in enumerate(zip(mine.layers, theirs.layers)):
        for key in a:
            if key != 'kind':
                torch.testing.assert_close(a[key], b[key], rtol=1e-5, atol=1e-6, msg=f'layer {index} {key}')


def test_init_body_runs_on_sglang_and_matches_the_native_engine(tmp_path):
    """A contextual body initialization (`native-states/init-body`) under an imported state: the front sends the fork
    one capture request through the body (the native model stays released), and stores the native engine's block with
    the same source capture. The text after the body is recorded but not computed (it cannot change the body's state)."""
    import dataclasses
    import torch
    from natlang_neuralese.model.shared_state import native_step, splice_block
    native, front, roles, word, stored = _span_fixture(tmp_path)
    front.native_state_enabled = native.native_state_enabled = True
    front.sglang_url = 'http://sglang.invalid'
    soft = native.native_write_text('t20 t21 t22')['id']
    block = dataclasses.replace(native.store.get_native_state(soft).block, producer_kind=None)   # spliced, not inline
    soft = native.store.put_native_state(block).id
    assert front.store.put_native_state(block).id == soft
    placeholder = native.native_write_text('t30')['id']
    front.store.put_native_state(native.store.get_native_state(placeholder).block)
    requests = []

    def capture(ids, start, end, metadata, adapter=None, imports=None):
        requests.append({'ids': list(ids), 'start': start, 'end': end, 'imports': imports})
        (spliced,) = imports
        cache = native_step(native.shared_model, torch.tensor([ids[:spliced['start']]]))['cache']
        cache = splice_block(native.shared_model, cache, block, checkpoint_sha256=block.checkpoint_sha256,
                             tokenizer_fingerprint=block.tokenizer_fingerprint,
                             embedding_weight_sha256=block.embedding_weight_sha256)
        after = spliced['start'] + spliced['count']
        cache = native_step(native.shared_model, torch.tensor([ids[after:start]]), cache)['cache']
        out = native_step(native.shared_model, torch.tensor([ids[start:end]]), cache, producing=True)
        import os, uuid
        from natlang_neuralese.serve.store import write_native_state_file
        tensors = {'token_ids': out['token_ids'], 'embeddings': out['embeddings'], 'positions': out['positions'],
                   **{f'layers.{index}.{key}': value for index, layer in enumerate(out['layers'])
                      for key, value in layer.items() if key != 'kind'}}
        path = os.path.join(front._sglang_scratch(), f'{uuid.uuid4().hex}.safetensors')
        write_native_state_file(path, metadata, tensors)
        return path
    front._sglang_capture = capture
    front.native_endpoint_metrics = {}
    messages = [{'role': 'user', 'content': [{'type': 'text', 'text': 't4 '}, {'type': 'native_state', 'id': soft},
                                             {'type': 'text', 'text': ' t5 '}, {'type': 'native_state', 'id': placeholder},
                                             {'type': 'text', 'text': ' t6'}]}]
    expected = native.native_init_body(messages, None, placeholder, 't7 t8', value_type='Neuralese<string>')
    front.release_native({'checkpoint': str(tmp_path / 'native.pt'), 'device': 'cpu'})
    front._ensure_native = lambda: pytest.fail('init-body on SGLang reloaded the native model')
    actual = front.native_init_body(messages, None, placeholder, 't7 t8', value_type='Neuralese<string>')
    assert front.__dict__.get('_native_model') is None   # no native reload
    assert front.native_endpoint_metrics['natlang_native_endpoint_completed_total{endpoint="init_body_sglang"}'] == 1
    (request,) = requests
    assert request['end'] == len(request['ids']) and request['ids'][request['start'] - 1] == roles.produce_open
    assert actual['init'] == expected['init'] and actual['gate'] == expected['gate'] is None
    assert actual['source_text_sha256'] == expected['source_text_sha256']
    drop = lambda capture: {k: v for k, v in capture.items() if k != 'policy'}
    assert drop(actual['source_capture']) == drop(expected['source_capture'])
    # init-body uses logical payload_start / payload_stop (matching _capture_result / grammarCapture) and records token_count
    assert actual['source_capture']['payload_start'] == request['start']
    assert actual['source_capture']['payload_stop'] == request['end']
    native_segs = [s for s in actual['source_capture']['segments'] if s['kind'] == 'native_state']
    assert len(native_segs) == 1 and native_segs[0]['token_count'] == len(block.token_ids)
    assert actual['native_state']['type'] == expected['native_state']['type'] == 'Neuralese<string>'
    mine, theirs = stored['front'][-1], stored['native'][-1]
    assert torch.equal(mine.token_ids, theirs.token_ids) and torch.equal(mine.positions, theirs.positions)
    assert mine.producer_kind is None and theirs.producer_kind is None
    for index, (a, b) in enumerate(zip(mine.layers, theirs.layers)):
        for key in a:
            if key != 'kind':
                torch.testing.assert_close(a[key], b[key], rtol=1e-5, atol=1e-6, msg=f'layer {index} {key}')


def test_adapted_requests_get_their_own_sglang_prefix_namespace(monkeypatch):
    """SGLang reuses a cached prefix on token ids + extra_key only: each adapter stack names its own extra_key, so a
    prompt state computed under one stack (or none) never serves a request with another; base requests keep none."""
    import io
    from natlang_neuralese.serve import sglang_actor as S
    base = {'input_ids': [1, 2], 'sampling_params': {'custom_params': {'natlang_top_k': 1}}}
    assert S.adapter_cache_key(base) is base
    adapted = {'input_ids': [1, 2], 'sampling_params': {'custom_params': {S.ADAPTER_KEY: {'slot': 1, 'id': 'abc', 'path': 'p'}}}}
    assert S.adapter_cache_key(adapted)['extra_key'] == 'natlang-adapter:abc'
    assert S.adapter_cache_key({**adapted, 'extra_key': 'x'})['extra_key'] == 'x|natlang-adapter:abc'
    monkeypatch.setenv('NATLANG_SGLANG_ADAPTER_CACHE_KEY', '0')
    assert 'extra_key' not in S.adapter_cache_key(adapted)
    monkeypatch.delenv('NATLANG_SGLANG_ADAPTER_CACHE_KEY')
    sent = []
    monkeypatch.setattr(S.urllib.request, 'urlopen', lambda request, timeout=None: (
        sent.append(json.loads(request.data)), io.BytesIO(b'{"meta_info": {}}'))[1])
    front = S.SglangEngine.__new__(S.SglangEngine)
    front.sglang_url = 'http://x'
    front._sglang_post(adapted)
    assert sent[0]['extra_key'] == 'natlang-adapter:abc'
