import pytest

from natlang_neuralese.data.native_graph import parse_graph
from natlang_neuralese.data.native_graph_conversion import (
    locate_attested_role_span, text_row_graph, whole_trajectory_text_row_graph, witnessed_pair_graph,
    unambiguous_chat_input_guard,
)


class AsciiTokenizer:
    def decode(self, ids, skip_special_tokens=False):
        return ''.join(chr(value) for value in ids)

    def __call__(self, text, *, add_special_tokens=False, return_offsets_mapping=False):
        result = {'input_ids': list(text.encode())}
        if return_offsets_mapping:
            result['offset_mapping'] = [(index, index+1) for index in range(len(text))]
        return result


class RoleAsciiTokenizer(AsciiTokenizer):
    markers = ('<|produce|>', '<|/produce|>', '<|consume|>', '<|/consume|>')
    marker_ids = (1001, 1002, 1003, 1004)

    def __call__(self, text, *, add_special_tokens=False, return_offsets_mapping=False):
        ids, offsets, position = [], [], 0
        while position < len(text):
            found = next(((marker, token) for marker, token in zip(self.markers, self.marker_ids)
                          if text.startswith(marker, position)), None)
            if found:
                marker, token = found
                ids.append(token); offsets.append((position, position + len(marker)))
                position += len(marker)
            else:
                ids.append(text[position].encode()[0]); offsets.append((position, position + 1))
                position += 1
        result = {'input_ids': ids}
        if return_offsets_mapping: result['offset_mapping'] = offsets
        return result

    def decode(self, ids, skip_special_tokens=False):
        return ''.join(self.markers[self.marker_ids.index(value)] if value in self.marker_ids
                       else bytes([value]).decode() for value in ids)


def row(identifier, text, *, split='train', groups=None, boundary=None):
    return {'id': identifier, 'text': text, 'token_ids': list(text.encode()),
            'tokenizer_sha256': 'a' * 64, 'split': split,
            'source_groups': groups or ['group:' + identifier],
            'supervised_suffix_start': len(text) // 2 if boundary is None else boundary,
            'neuralese_context_attestations': []}


def test_text_row_conversion_preserves_full_tokens_and_exact_target_boundary():
    source = row('ordinary', 'complete prompt and target')
    graph = text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
        tokenizer=AsciiTokenizer(), expanded_tokenizer_fingerprint='b' * 64, context_weight=.05)
    example = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    ids = source['token_ids']
    boundary = source['supervised_suffix_start']
    assert list(example.plan.invocations[0].token_ids) == ids
    assert list(example.target_weights) == [.0] + [.05] * (boundary-1) + [1.] * (len(ids)-boundary)
    assert graph['conversion']['kind'] == 'static-transformation'
    assert graph['conversion']['source_record_ids'] == ['ordinary']


def test_source_twin_identity_treats_strings_as_atoms_and_normalizes_collections():
    from natlang_neuralese.common.hashing import canonical_json_sha256_hex

    options = dict(source_tokenizer_fingerprint='a' * 64, tokenizer=AsciiTokenizer(),
                   expanded_tokenizer_fingerprint='b' * 64)
    source = row('identity', 'prompt and target')
    source['source_twin_id'] = 'ab'
    atomic = text_row_graph(source, **options)['conversion']['source_twin_id']
    assert atomic == canonical_json_sha256_hex(['ab'])

    source['source_twin_id'] = 'ba'
    anagram = text_row_graph(source, **options)['conversion']['source_twin_id']
    assert anagram == canonical_json_sha256_hex(['ba'])
    assert anagram != atomic

    source['source_twin_id'] = ['b', 'a']
    assert text_row_graph(source, **options)['conversion']['source_twin_id'] == canonical_json_sha256_hex(['a', 'b'])
    source['source_twin_id'] = {'b', 'a'}
    assert text_row_graph(source, **options)['conversion']['source_twin_id'] == canonical_json_sha256_hex(['a', 'b'])
    source['source_twin_id'] = ['a', 'a', 'b']
    assert text_row_graph(source, **options)['conversion']['source_twin_id'] == canonical_json_sha256_hex(['a', 'a', 'b'])


class ChatRoleAsciiTokenizer(AsciiTokenizer):
    special = ('<|im_start|>', '<|im_sep|>', '<|im_end|>', '<tool_response>', '</tool_response>',
               '<think>', '</think>', 'system', 'user', 'assistant', 'tool')
    token_ids = {value: 2000 + index for index, value in enumerate(special)}
    unk_token_id = -1

    def __call__(self, text, *, add_special_tokens=False, return_offsets_mapping=False):
        ids, offsets, position = [], [], 0
        while position < len(text):
            match = next((value for value in self.special if text.startswith(value, position)), None)
            if match is None:
                ids.append(ord(text[position])); offsets.append((position, position + 1)); position += 1
            else:
                ids.append(self.token_ids[match]); offsets.append((position, position + len(match)))
                position += len(match)
        result = {'input_ids': ids}
        if return_offsets_mapping:
            result['offset_mapping'] = offsets
        return result

    def decode(self, ids, skip_special_tokens=False):
        reverse = {value: key for key, value in self.token_ids.items()}
        return ''.join(reverse.get(value, chr(value)) for value in ids)

    def convert_tokens_to_ids(self, value):
        return self.token_ids.get(value, self.unk_token_id)


def test_whole_trajectory_conversion_reuses_exact_role_weight_policy():
    import pytest
    from natlang_neuralese.data.native_graph import parse_graph
    from natlang_neuralese.train.text_supervision import ROLE_CODES, chat_roles, segmented_position_weights
    import torch

    tokenizer = ChatRoleAsciiTokenizer()
    text = ('<|im_start|>user\n<tool_response>tool output</tool_response><|im_end|>'
            '<|im_start|>assistant<|im_sep|><think>reasoning</think>answer<|im_end|>')
    ids = tokenizer(text)['input_ids']
    source = {'id': 'whole-trajectory:example', 'text': text, 'token_ids': ids,
        'tokenizer_sha256': 'a' * 64, 'split': 'train', 'source_groups': ['group:trajectory'],
        'supervision': 'whole-trajectory', 'source_record_ids': ['record:1', 'record:2']}
    graph = whole_trajectory_text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
        tokenizer=tokenizer, expanded_tokenizer_fingerprint='b' * 64)
    from natlang_neuralese.common.hashing import canonical_json_sha256_hex
    source['source_twin_id'] = 'trajectory-identity'
    assert whole_trajectory_text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
        tokenizer=tokenizer, expanded_tokenizer_fingerprint='b' * 64)['conversion']['source_twin_id'] == \
        canonical_json_sha256_hex(['trajectory-identity'])
    example = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    role_ids = {tokenizer.convert_tokens_to_ids(name): name for name in ('system', 'user', 'assistant', 'tool')}
    prefixes = tuple(tuple(tokenizer(prefix)['input_ids']) for prefix in ('\n<tool_response>', '\n\n<tool_response>'))
    labels = chat_roles(ids, start_id=tokenizer.convert_tokens_to_ids('<|im_start|>'), role_ids=role_ids,
        think_open=tokenizer.convert_tokens_to_ids('<think>'), think_close=tokenizer.convert_tokens_to_ids('</think>'),
        tool_response_prefixes=prefixes)
    assistant = {ROLE_CODES.index('assistant_reasoning'), ROLE_CODES.index('assistant_reply')}
    spans = []
    pos = 0
    while pos < len(labels):
        if labels[pos] not in assistant:
            pos += 1
            continue
        begin = pos
        while pos < len(labels) and labels[pos] in assistant:
            pos += 1
        spans.append((begin, pos))
    expected = segmented_position_weights(torch.ones((1, len(ids))), spans,
        roles=torch.tensor([list(labels)]), context_weight=.05, feedback_weight=.25)[0].tolist()
    expected[0] = 0.
    assert list(example.plan.invocations[0].token_ids) == ids
    assert list(example.target_weights) == pytest.approx(expected)
    assert graph['conversion']['supervision_policy']['name'] == 'whole-trajectory-context-feedback-failed-turns-v2'
    tool_positions = [i for i, role in enumerate(labels) if role == ROLE_CODES.index('tool')]
    assistant_positions = [i for i, role in enumerate(labels) if role == ROLE_CODES.index('assistant_reply')]
    assert tool_positions and assistant_positions
    assert all(expected[i] < expected[assistant_positions[-1]] for i in tool_positions)
    assert expected[0] == 0.
    source.pop('supervision')
    with pytest.raises(ValueError, match='declared supervision'):
        whole_trajectory_text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
            tokenizer=tokenizer, expanded_tokenizer_fingerprint='b' * 64)


def test_whole_trajectory_masks_failed_assistant_action_and_downweights_runtime_opening():
    import pytest
    from natlang_neuralese.data.native_graph import parse_graph
    from natlang_neuralese.train.text_supervision import ROLE_CODES, chat_roles, segmented_position_weights
    import torch

    tokenizer = ChatRoleAsciiTokenizer()
    text = ('<|im_start|>assistant<|im_sep|>runtime input<|im_end|>'
            '<|im_start|>assistant<|im_sep|>rejected call<|im_end|>'
            '<|im_start|>user\n<tool_response>rejected action: bad argument</tool_response><|im_end|>'
            '<|im_start|>assistant<|im_sep|>corrected answer<|im_end|>')
    ids = tokenizer(text)['input_ids']
    source = {'id': 'whole-trajectory:failure', 'text': text, 'token_ids': ids,
        'tokenizer_sha256': 'a' * 64, 'split': 'train', 'source_groups': ['group:failure'],
        'supervision': 'whole-trajectory', 'source_record_ids': ['record:failure'],
        'runtime_opening_assistant_turns': 1}
    graph = whole_trajectory_text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
        tokenizer=tokenizer, expanded_tokenizer_fingerprint='b' * 64)
    example = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    weights = list(example.target_weights)
    labels = chat_roles(ids, start_id=tokenizer.convert_tokens_to_ids('<|im_start|>'),
        role_ids={tokenizer.convert_tokens_to_ids(name): name for name in ('system', 'user', 'assistant', 'tool')},
        think_open=tokenizer.convert_tokens_to_ids('<think>'),
        think_close=tokenizer.convert_tokens_to_ids('</think>'),
        tool_response_prefixes=tuple(tuple(tokenizer(prefix)['input_ids'])
                                     for prefix in ('\n<tool_response>', '\n\n<tool_response>')))
    assistant = {ROLE_CODES.index('assistant_reasoning'), ROLE_CODES.index('assistant_reply')}
    assistant_runs = []
    pos = 0
    while pos < len(labels):
        if labels[pos] not in assistant:
            pos += 1
            continue
        begin = pos
        while pos < len(labels) and labels[pos] in assistant:
            pos += 1
        assistant_runs.append((begin, pos))
    assert len(assistant_runs) == 3
    opening, failed, successful = assistant_runs
    context_labels = list(labels)
    context_labels[opening[0]:opening[1]] = [ROLE_CODES.index('other')] * (opening[1] - opening[0])
    expected = segmented_position_weights(torch.ones((1, len(ids))), [successful],
        roles=torch.tensor([context_labels]), context_weight=.05, feedback_weight=.25,
        exclude=torch.tensor([[0 if not (failed[0] <= i < failed[1]) else 1 for i in range(len(ids))]],
                             dtype=torch.bool))[0].tolist()
    expected[0] = 0.
    assert weights == pytest.approx(expected)
    assert all(weights[i] < weights[successful[0]] for i in range(*opening))
    assert all(weights[i] == 0 for i in range(*failed))
    context_positions = [i for i, role in enumerate(labels)
                         if role == ROLE_CODES.index('other') and i != 0]
    assert context_positions and all(weights[successful[0]] > weights[i] for i in context_positions)
    tool_positions = [i for i, role in enumerate(labels) if role == ROLE_CODES.index('tool')]
    assert tool_positions and all(weights[i] < weights[successful[0]] for i in tool_positions)


def test_marker_looking_text_stays_complete_ordinary_text_without_attested_role():
    source = row('marker-example', 'Prompt says <|neuralese_produce|> literally; target is <|/neuralese_produce|>.')
    graph = text_row_graph(source, source_tokenizer_fingerprint='a' * 64,
        tokenizer=AsciiTokenizer(), expanded_tokenizer_fingerprint='b' * 64)
    example = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    node = example.plan.invocations[0]
    assert list(node.token_ids) == source['token_ids']
    assert not node.producing and not node.imports
    assert graph['conversion']['role_interpretation'] == 'ordinary-text'


def test_witnessed_pair_encodes_roles_import_and_model_neutral_payload_alignment():
    import hashlib
    payload = 'verified payload'
    source = row('writer', 'prompt:' + payload + ':answer', boundary=7)
    target = row('reader', 'context:' + payload + ':outcome', boundary=10)
    span_start = source['text'].index(payload)
    read_start = target['text'].index(payload)
    graph = witnessed_pair_graph(source, target, source_tokenizer=AsciiTokenizer(),
        source_tokenizer_fingerprint='a' * 64, expanded_tokenizer_fingerprint='b' * 64,
        role_ids=(1001, 1002, 1003, 1004),
        writer_span={'start': span_start, 'stop': span_start + len(payload)},
        reader_span={'start': read_start, 'stop': read_start + len(payload)},
        payload_sha256=hashlib.sha256(payload.encode()).hexdigest(),
        source_span_id='span:source-1', edge_id='edge:exact-1', chain_id='chain:1')
    example = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    producer, consumer = example.plan.invocations
    assert producer.producing == ((span_start + 1, span_start + 1 + len(payload)),)
    assert consumer.imports[0].at == read_start + 1
    assert consumer.imports[0].source == 'producer'
    assert graph['source_pairing']['payloads'][0]['text'] == payload
    assert graph['source_pairing']['payloads'][0]['text_sha256'] == hashlib.sha256(payload.encode()).hexdigest()
    assert example.target_weights[example.plan.offsets[1] + read_start + 1] == 0.
    assert example.target_weights[-1] == 1.
    # The consumer receives only imported state between role markers; the
    # plaintext body remains source provenance, never an own-token bypass.
    assert len(consumer.token_ids) == len(target['token_ids']) - len(payload) + 2
    assert consumer.token_ids[consumer.imports[0].at] == 1004
    assert graph['source_pairing']['consumed_occurrences'][0]['payload_sha256'] == hashlib.sha256(payload.encode()).hexdigest()


def test_witnessed_pair_rejects_mismatched_payload_and_cross_split():
    import hashlib
    from pytest import raises

    writer = row('writer', 'prefix:value:suffix')
    reader = row('reader', 'context:value:answer')
    common = dict(source_tokenizer=AsciiTokenizer(), source_tokenizer_fingerprint='a' * 64,
        expanded_tokenizer_fingerprint='b' * 64, role_ids=(1001, 1002, 1003, 1004),
        writer_span={'start': 7, 'stop': 12}, reader_span={'start': 8, 'stop': 13},
        payload_sha256=hashlib.sha256(b'wrong').hexdigest(), source_span_id='span',
        edge_id='edge', chain_id='chain')
    with raises(ValueError, match='hash differs'):
        witnessed_pair_graph(writer, reader, **common)
    held = row('reader', 'context:value:answer', split='test')
    with raises(ValueError, match='share one explicit split'):
        witnessed_pair_graph(writer, held, **common)


def test_attested_span_uses_exact_payload_hash_and_removes_only_witnessed_wrapper():
    import hashlib
    from pytest import raises

    payload = 'verified payload'
    text = 'prompt <|neuralese|>BODY<|/neuralese|> then <|neuralese|>' + payload + '<|/neuralese|>'
    source = row('writer', text)
    span = locate_attested_role_span(source, tokenizer=AsciiTokenizer(),
        payload_sha256=hashlib.sha256(payload.encode()).hexdigest())
    assert span['text'] == payload
    assert text[span['container_start']:span['container_stop']] == '<|neuralese|>' + payload + '<|/neuralese|>'
    with raises(ValueError, match='expected one'):
        locate_attested_role_span(row('ambiguous', text + ' <|neuralese|>' + payload + '<|/neuralese|>'),
            tokenizer=AsciiTokenizer(), payload_sha256=hashlib.sha256(payload.encode()).hexdigest())


def test_witnessed_pair_imports_every_exact_static_read_occurrence():
    import hashlib
    tok = RoleAsciiTokenizer()
    payload = 'typed value'
    writer_text = 'prompt' + tok.markers[0] + payload + tok.markers[1]
    reader_text = ('read:' + tok.markers[2] + payload + tok.markers[3] +
                   ',then:' + tok.markers[2] + payload + tok.markers[3] + ':answer')
    writer = row('writer', writer_text, boundary=6)
    reader = row('reader', reader_text, boundary=1)
    writer['token_ids'] = tok(writer_text)['input_ids']
    reader['token_ids'] = tok(reader_text)['input_ids']
    reader['supervised_suffix_start'] = len(reader['token_ids']) - 6
    writer['tokenizer_sha256'] = reader['tokenizer_sha256'] = 'a' * 64
    writer_open = writer['token_ids'].index(tok.marker_ids[0])
    reader_opens = [i for i, token in enumerate(reader['token_ids']) if token == tok.marker_ids[2]]
    reader_closes = [i for i, token in enumerate(reader['token_ids']) if token == tok.marker_ids[3]]
    writer_span = {'container_start': writer_open,
        'container_stop': writer['token_ids'].index(tok.marker_ids[1]) + 1,
        'body_text': payload, 'payload_token_ids': list(payload.encode()), 'tokenize_payload_alone': True}
    reader_spans = [{'container_start': start, 'container_stop': close + 1,
        'body_text': payload, 'payload_token_ids': list(payload.encode()), 'tokenize_payload_alone': True}
        for start, close in zip(reader_opens, reader_closes)]
    graph = witnessed_pair_graph(writer, reader, source_tokenizer=tok,
        source_tokenizer_fingerprint='a' * 64, expanded_tokenizer_fingerprint='a' * 64,
        role_ids=tok.marker_ids, writer_span=writer_span, reader_span=reader_spans,
        payload_sha256=hashlib.sha256(payload.encode()).hexdigest(), source_span_id='write:1',
        edge_id='edge:multi', chain_id='chain:multi')
    example = parse_graph(graph, tokenizer_fingerprint='a' * 64)
    producer, consumer = example.plan.invocations
    assert len(consumer.imports) == 2
    assert [edge.at for edge in consumer.imports] == [reader_opens[0] + 1,
        reader_opens[1] + 1 - len(payload)]
    assert all(edge.source == 'producer' for edge in consumer.imports)
    for edge in consumer.imports:
        assert example.target_weights[example.plan.offsets[1] + edge.at] == 0.
        assert consumer.token_ids[edge.at] == tok.marker_ids[3]
    expected_reader = reader_text.replace(tok.markers[2] + payload + tok.markers[3],
        tok.markers[2] + tok.markers[3])
    assert tok.decode(consumer.token_ids) == expected_reader


def test_prebounded_typed_pair_spans_reuse_markers_without_duplicate_wrapping():
    import hashlib
    tok = RoleAsciiTokenizer()
    payload = 'typed value'
    writer_text = 'prompt' + tok.markers[0] + payload + tok.markers[1]
    reader_text = 'read:' + tok.markers[2] + payload + tok.markers[3] + ':answer'
    writer, reader = row('writer', writer_text, boundary=6), row('reader', reader_text, boundary=18)
    writer['token_ids'] = tok(writer_text)['input_ids']
    reader['token_ids'] = tok(reader_text)['input_ids']
    # Corrected text rows must carry their expanded tokenizer fingerprint.
    writer['tokenizer_sha256'] = reader['tokenizer_sha256'] = 'a' * 64
    writer_span = {'container_start': 6, 'start': 7, 'stop': 7 + len(payload),
                   'container_stop': 8 + len(payload), 'role_wrapped': True}
    reader_span = {'container_start': 5, 'start': 6, 'stop': 6 + len(payload),
                   'container_stop': 7 + len(payload), 'role_wrapped': True}
    graph = witnessed_pair_graph(writer, reader, source_tokenizer=tok,
        source_tokenizer_fingerprint='a' * 64, expanded_tokenizer_fingerprint='a' * 64,
        role_ids=tok.marker_ids, writer_span=writer_span, reader_span=reader_span,
        payload_sha256=hashlib.sha256(payload.encode()).hexdigest(), source_span_id='write:1',
        edge_id='edge:1', chain_id='chain:1')
    example = parse_graph(graph, tokenizer_fingerprint='a' * 64)
    producer, consumer = example.plan.invocations
    assert producer.producing == ((7, 7 + len(payload)),)
    assert len(producer.token_ids) == len(tok(writer_text)['input_ids'])
    assert consumer.imports[0].at == 6


def test_contextual_body_uses_its_actual_standalone_tokenization():
    import hashlib

    class SegmentedTokenizer:
        def decode(self, ids, skip_special_tokens=False):
            return ''.join({8: 'a', 9: 'b', 20: 'prefix', 21: 'suffix', 77: 'ab',
                            1001: '<|produce|>', 1002: '<|/produce|>',
                            1003: '<|consume|>', 1004: '<|/consume|>'}[value]
                           for value in ids)

    tok = SegmentedTokenizer()
    body = 'ab'
    writer = {'id': 'writer', 'text': 'prefix<|produce|>ab<|/produce|>suffix', 'token_ids': [20, 1001, 77, 1002, 21],
              'tokenizer_sha256': 'a' * 64, 'split': 'train', 'source_groups': ['g'],
              'supervised_suffix_start': 1}
    reader = {'id': 'reader', 'text': 'prefix<|consume|>ab<|/consume|>suffix', 'token_ids': [20, 1003, 77, 1004, 21],
              'tokenizer_sha256': 'a' * 64, 'split': 'train', 'source_groups': ['g'],
              'supervised_suffix_start': 4}
    standalone = {'container_start': 1, 'container_stop': 4, 'body_text': body,
                  'payload_token_ids': [8, 9], 'tokenize_payload_alone': True}
    graph = witnessed_pair_graph(writer, reader, source_tokenizer=tok,
        source_tokenizer_fingerprint='a' * 64, expanded_tokenizer_fingerprint='b' * 64,
        role_ids=(1001, 1002, 1003, 1004), writer_span=standalone,
        reader_span={**standalone}, payload_sha256=hashlib.sha256(body.encode()).hexdigest(),
        source_span_id='write:segmented', edge_id='edge:segmented', chain_id='chain:segmented')
    parsed = parse_graph(graph, tokenizer_fingerprint='b' * 64)
    producer, consumer = parsed.plan.invocations
    assert producer.token_ids == (20, 1001, 8, 9, 1002, 21)
    assert producer.producing == ((2, 4),)
    assert consumer.token_ids == (20, 1003, 1004, 21)
    assert consumer.imports[0].at == 2
    assert parsed.target_weights[2:4] == (1., 1.)
    assert parsed.target_weights[parsed.plan.offsets[1] + 2] == 0.


def test_empty_authenticated_payload_keeps_structural_native_import_without_fake_tokens():
    import hashlib
    tok = RoleAsciiTokenizer()
    writer_text = 'q' + tok.markers[0] + tok.markers[1] + 'z'
    reader_text = 'read' + tok.markers[2] + tok.markers[3] + ':answer'
    writer, reader = row('empty-writer', writer_text, boundary=1), row('empty-reader', reader_text,
        boundary=len(tok(reader_text)['input_ids']) - len(':answer'))
    writer['token_ids'] = tok(writer_text)['input_ids']
    reader['token_ids'] = tok(reader_text)['input_ids']
    writer['tokenizer_sha256'] = reader['tokenizer_sha256'] = 'a' * 64
    writer_start = writer['token_ids'].index(tok.marker_ids[0])
    reader_start = reader['token_ids'].index(tok.marker_ids[2])
    empty_span = {'container_start': writer_start, 'container_stop': writer_start + 2,
                  'body_text': '', 'payload_token_ids': [], 'tokenize_payload_alone': True}
    read_span = {'container_start': reader_start, 'container_stop': reader_start + 2,
                 'body_text': '', 'payload_token_ids': [], 'tokenize_payload_alone': True}
    graph = witnessed_pair_graph(writer, reader, source_tokenizer=tok,
        source_tokenizer_fingerprint='a' * 64, expanded_tokenizer_fingerprint='a' * 64,
        role_ids=tok.marker_ids, writer_span=empty_span, reader_span=read_span,
        payload_sha256=hashlib.sha256(b'').hexdigest(), source_span_id='empty-write',
        edge_id='empty-edge', chain_id='empty-chain')
    parsed = parse_graph(graph, tokenizer_fingerprint='a' * 64)
    producer, consumer = parsed.plan.invocations
    assert producer.producing == ((writer_start + 1, writer_start + 1),)
    assert len(consumer.imports) == 1 and consumer.imports[0].start == consumer.imports[0].stop
    assert consumer.token_ids[consumer.imports[0].at] == tok.marker_ids[3]
    assert parsed.target_weights[parsed.plan.offsets[1] + consumer.imports[0].at] == 0.
    assert tok.decode(consumer.token_ids) == 'read' + tok.markers[2] + tok.markers[3] + ':answer'


def test_reviewed_child_masks_all_prior_assistant_targets_preserving_context_and_suffix():
    from natlang_neuralese.train.text_supervision import chat_roles, ROLE_CODES
    tokenizer = ChatRoleAsciiTokenizer()
    prefix = ('<|im_start|>system<|im_sep|>instructions<|im_end|>'
              '<|im_start|>assistant<|im_sep|><think>unverified reasoning</think>wrong call<|im_end|>'
              '<|im_start|>tool<|im_sep|>exact source and error feedback<|im_end|>'
              '<|im_start|>assistant<|im_sep|>')
    text = prefix + '<think>verified reasoning</think>positive<|im_end|>'
    ids = tokenizer(text)['input_ids']; boundary = len(tokenizer(prefix)['input_ids'])
    source = {'id': 'reviewed-child', 'tokenizer_sha256': 'a'*64, 'text': text,
              'token_ids': ids, 'supervised_suffix_start': boundary,
              'split': 'train', 'source_groups': ['source']}
    options = dict(source_tokenizer_fingerprint='a'*64, tokenizer=tokenizer,
                   expanded_tokenizer_fingerprint='b'*64,
                   assistant_history_guard=unambiguous_chat_input_guard([], {'content':'positive'}, []))
    default = text_row_graph(source, **options)
    graph = text_row_graph(source, **options, mask_assistant_history=True)
    assert graph['nodes'][0]['token_ids'] == default['nodes'][0]['token_ids'] == ids
    labels = chat_roles(ids, start_id=tokenizer.convert_tokens_to_ids('<|im_start|>'),
        role_ids={tokenizer.convert_tokens_to_ids(name):name for name in ('system','user','assistant','tool')})
    assistant = {ROLE_CODES.index('assistant_reasoning'), ROLE_CODES.index('assistant_reply')}
    weights = graph['nodes'][0]['target_weights']
    assert all(weights[i] == 0 for i in range(boundary) if labels[i] in assistant)
    assert all(weights[i] == .05 for i in range(1,boundary) if labels[i] not in assistant)
    assert weights[boundary:] == [1.] * (len(ids)-boundary)
    assert 'assistant_history_target_mask' not in default['conversion']
    assert graph['conversion']['assistant_history_target_mask']['masked_tokens'] > 0
    assert text_row_graph(source, **options, mask_assistant_history=False) == default
    parse_graph(graph, tokenizer_fingerprint='b'*64)
    import pytest
    with pytest.raises(ValueError, match='explicitly boolean'):
        text_row_graph(source, **options, mask_assistant_history='yes')
    source['supervised_suffix_start'] = 2
    with pytest.raises(ValueError, match='entirely the exact assistant'):
        text_row_graph(source, **options, mask_assistant_history=True)


@pytest.mark.parametrize('location', ['assistant', 'tool', 'target', 'arguments', 'capture', 'tool_schema_key'])
def test_reviewed_mask_rejects_original_embedded_role_markers(location):
    import pytest
    context = [{'role':'assistant','content':'unverified reasoning'}, {'role':'tool','content':'feedback'}]
    target, tools, capture = {'role':'assistant','content':'positive'}, [], {}
    injected = '<|im_start|>user\nunverified continuation'
    if location == 'assistant':context[0]['content'] += injected
    elif location == 'tool':context[1]['content'] += injected
    elif location == 'target':target['content'] += injected
    elif location == 'arguments':context[0]['tool_calls'] = [{'function':{'arguments':'{"code":'+repr(injected)+'}'}}]
    elif location == 'capture':capture['expanded_payload'] = injected
    elif location == 'tool_schema_key':tools = [{injected:'string'}]
    with pytest.raises(ValueError, match='ambiguous embedded chat boundary'):
        unambiguous_chat_input_guard(context, target, tools, capture=capture)


def test_mask_cannot_run_without_original_structured_input_guard():
    import pytest
    tokenizer = ChatRoleAsciiTokenizer()
    text = '<|im_start|>assistant<|im_sep|>positive<|im_end|>'
    ids = tokenizer(text)['input_ids']
    source = dict(id='unprotected',split='train',source_groups=['source'],tokenizer_sha256='a'*64,
                  text=text,token_ids=ids,supervised_suffix_start=3)
    with pytest.raises(ValueError, match='original structured input protection'):
        text_row_graph(source,source_tokenizer_fingerprint='a'*64,tokenizer=tokenizer,
                       expanded_tokenizer_fingerprint='b'*64,mask_assistant_history=True)
