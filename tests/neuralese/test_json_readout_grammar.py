"""Structured JSON readout (`response_format` `json_schema`) constrained decoding, exact RL learner replay,
and serving integration across Python native (`serve/http.py`, `serve/engine.py`) and SGLang (`serve/sglang_actor.py`).
"""
from __future__ import annotations

import base64
import collections
import http.client
import json
import sys
import threading
from concurrent.futures import Future
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts/neuralese_data'))
from natlang_neuralese.common import tool_grammar  # noqa: E402
from natlang_neuralese.serve.chat import RequestError  # noqa: E402
from natlang_neuralese.serve.engine import Engine, GenerationRequest, Sequence  # noqa: E402
from natlang_neuralese.serve.http import serve as serve_http  # noqa: E402
from natlang_neuralese.serve.sglang_actor import SglangEngine  # noqa: E402

xgrammar = pytest.importorskip('xgrammar')

LFM3 = Path.home() / ('.cache/huggingface/hub/models--LiquidAI--LFM3-1.7B/snapshots/'
                      '40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd')
needs_lfm3 = pytest.mark.skipif(not (LFM3 / 'tokenizer.json').is_file(), reason='LFM3-1.7B snapshot not cached')

TICKET_SCHEMA = {
    'type': 'object',
    'properties': {
        'category': {'type': 'string', 'enum': ['billing', 'support', 'sales']},
        'urgent': {'type': 'boolean'},
    },
    'required': ['category', 'urgent'],
    'additionalProperties': False,
}
TICKET_RESPONSE_FORMAT = {
    'type': 'json_schema',
    'json_schema': {
        'name': 'ticket_triage',
        'strict': True,
        'schema': TICKET_SCHEMA,
    },
}

SPECIALS = ['<think>', '</think>', '<|im_end|>']


def char_info():
    """Minimal character-level raw vocabulary with think/stop tokens."""
    chars = [chr(c) for c in range(32, 127)] + ['\n', '\t']
    vocab = chars + SPECIALS
    info = xgrammar.TokenizerInfo(
        vocab,
        xgrammar.VocabType.RAW,
        vocab_size=len(vocab) + 5,
        stop_token_ids=[vocab.index('<|im_end|>')],
    )
    return info, vocab, tool_grammar.tokenizer_info_sha256(info)


def encode(text: str, vocab: list[str]) -> list[int]:
    ids, i = [], 0
    while i < len(text):
        special = next((s for s in SPECIALS if text.startswith(s, i)), None)
        ids.append(vocab.index(special or text[i]))
        i += len(special) if special else 1
    return ids


@pytest.fixture(scope='module')
def lfm3_tokenizer_and_info():
    if not (LFM3 / 'tokenizer.json').is_file():
        pytest.skip('LFM3-1.7B snapshot not cached')
    from transformers import AutoTokenizer
    tokenizer = AutoTokenizer.from_pretrained(str(LFM3), local_files_only=True, trust_remote_code=False)
    config = json.loads((LFM3 / 'config.json').read_text())
    generation = LFM3 / 'generation_config.json'
    stops = tool_grammar.eos_ids(config, json.loads(generation.read_text()) if generation.exists() else None)
    info = tool_grammar.tokenizer_info(tokenizer, int(config['vocab_size']), stops)
    sha = tool_grammar.tokenizer_info_sha256(info)
    return tokenizer, info, sha, sorted(stops)[0]


@needs_lfm3
def test_json_schema_law_compiles_and_enforces_on_lfm3_tokenizer(lfm3_tokenizer_and_info):
    tokenizer, info, sha, stop_id = lfm3_tokenizer_and_info
    law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha)
    assert law['schema'] == tool_grammar.SCHEMA
    assert law['kind'] == 'structural_tag'
    assert law['tokenizer_info_sha256'] == sha
    assert tool_grammar.validate_law(law) is law
    assert tool_grammar.compile_law(law, info, sha) is not None

    with pytest.raises(ValueError, match='recorded over tokenizer'):
        tool_grammar.compile_law(law, info, '0' * 64)

    def accepts(text: str, active_law=law) -> bool:
        tokens = tokenizer(text, add_special_tokens=False)['input_ids'] + [stop_id]
        matcher = tool_grammar.Matcher(active_law, info)
        for token in tokens:
            mask = matcher.bitmask()
            if not tool_grammar.allowed(mask, token) or not matcher.accept(token):
                return False
        return True

    # Direct JSON, leading whitespace, and optional <think>...</think> + whitespace all accepted
    assert accepts('{"category":"billing","urgent":true}')
    assert accepts('\n{"category":"sales","urgent":false}')
    assert accepts('<think>reasoning</think>\n{"category":"billing","urgent":true}')
    assert accepts('<think>check {braces} and "quotes"</think>\n\n{"category":"support","urgent":false}')
    assert accepts('<think></think>{"category":"billing","urgent":true}')

    # Invalid JSON values and trailing text are rejected/masked out
    assert not accepts('{"category":"invalid","urgent":true}')
    assert not accepts('{"category":"billing"}')
    assert not accepts('{"category":"billing","urgent":"yes"}')
    assert not accepts('{"category":"billing","urgent":true} trailing')
    assert not accepts('<think>unclosed {"category":"billing","urgent":true}')
    assert not accepts('prefix {"category":"billing","urgent":true}')

    # Open-reasoning continuation (when LFM3's default chat template already emitted `<think>`)
    open_law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha, think_tags=('', '</think>'))
    assert accepts('step 1: check ticket</think>\n{"category":"billing","urgent":true}', open_law)
    assert accepts('</think>{"category":"sales","urgent":false}', open_law)
    assert not accepts('{"category":"billing","urgent":true}', open_law)
    assert not accepts('step 1</think>\n{"category":"wrong","urgent":true}', open_law)
    assert not accepts('step 1</think>\n{"category":"billing","urgent":true} extra', open_law)


@needs_lfm3
def test_replay_masks_matches_online_matcher_bit_for_bit_on_lfm3(lfm3_tokenizer_and_info):
    tokenizer, info, sha, stop_id = lfm3_tokenizer_and_info
    law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha)
    for text in (
        '{"category":"billing","urgent":true}',
        '<think>user asked about an invoice</think>\n{"category":"billing","urgent":true}',
    ):
        tokens = tokenizer(text, add_special_tokens=False)['input_ids'] + [stop_id]
        # Step-by-step online matcher bitmasks (as served during generation)
        matcher = tool_grammar.Matcher(law, info)
        online_masks = []
        for token in tokens:
            mask = matcher.bitmask().numpy().copy()
            online_masks.append(mask)
            assert tool_grammar.allowed(torch.from_numpy(mask), token)
            assert matcher.accept(token)

        # Offline learner replay_masks (with tokenizer sha check)
        table, index = tool_grammar.replay_masks(law, tokens, info, sha)
        replayed = np.stack(table)[index]
        assert np.array_equal(replayed, np.stack(online_masks))

    # Replay refuses wrong tokenizer sha or off-grammar tokens
    good_tokens = tokenizer('{"category":"billing","urgent":true}', add_special_tokens=False)['input_ids'] + [stop_id]
    with pytest.raises(ValueError, match='recorded over tokenizer'):
        tool_grammar.replay_masks(law, good_tokens, info, 'f' * 64)
    bad_tokens = tokenizer('{"category":"billing","urgent":true} extra', add_special_tokens=False)['input_ids'] + [stop_id]
    with pytest.raises(ValueError, match='outside its tool grammar'):
        tool_grammar.replay_masks(law, bad_tokens, info, sha)


def test_json_schema_law_rl_lowering_and_head_mask_replay(monkeypatch):
    """A captured json_schema_law reply lowers through lower_rollout_turns -> exp0_sft.law_mask -> lfm3_fast.HeadMask."""
    import exp0_sft
    from lower_rollout_turns import sampled_call

    info, vocab, sha = char_info()
    law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha)
    monkeypatch.setattr(tool_grammar, 'info_from_base', lambda base: (info, sha))
    monkeypatch.setitem(exp0_sft.LAW_BASE, 'path', 'char-vocab')

    reply = encode('<think>ok</think>\n{"category":"billing","urgent":true}<|im_end|>', vocab)
    capture = {
        'prompt': [{'kind': 'tokens', 'token_ids': [1, 2, 3], 'producing': [False] * 3}],
        'samples': [
            {
                'index': i,
                'token_id': t,
                'logp': -0.5,
                'input_role': 'ordinary',
                'terminal': i == len(reply) - 1,
                'query_own_position': 2 + i,
            }
            for i, t in enumerate(reply)
        ],
        'generated_inputs': [
            {'token_id': t, 'input_role': 'ordinary', 'sample_index': i}
            for i, t in enumerate(reply[:-1])
        ],
        'policy': {'checkpoint_sha256': 'p'},
        'sampling_law': {
            'temperature': 1.0,
            'probabilities': 'post-processing-normalized',
            'tool_grammar': law,
        },
    }
    stats = collections.Counter()
    row = sampled_call('inv-json', 0, capture, stats)
    assert stats['tool_grammar_calls'] == 1
    assert row['tool_grammar'] is law

    chains = [{'segs': [(3, len(reply), row)]}]
    mask = exp0_sft.law_mask(chains, info.vocab_size)
    assert mask is not None and mask.rows.tolist() == list(range(len(reply)))
    got_allowed = mask.allowed_table(info.vocab_size, 'cpu')[mask.which]
    want_table, want_index = tool_grammar.replay_masks(law, reply, info, sha)
    want_allowed = tool_grammar.unpack(torch.from_numpy(np.stack(want_table)), info.vocab_size)[want_index]
    assert torch.equal(got_allowed, want_allowed)

    # Verify closing-brace position forbids trailing non-stop tokens (e.g. 'a') and allows '<|im_end|>'
    close_idx = len(encode('<think>ok</think>\n{"category":"billing","urgent":true}', vocab))
    assert not bool(got_allowed[close_idx, vocab.index('a')])
    assert bool(got_allowed[close_idx, vocab.index('<|im_end|>')])


def test_http_parses_and_validates_response_format():
    """serve/http.py parses valid response_format onto GenerationRequest and rejects invalid/unsupported ones."""
    captured: list[GenerationRequest] = []

    class StubEngine:
        model_name = 'stub-model'
        default_guidance = None
        tool_call_format = 'xml'
        store = SimpleNamespace(directory=None)

        def template_kwargs(self, value):
            return value

        def submit(self, request: GenerationRequest):
            captured.append(request)
            fut: Future = Future()
            fut.set_result({
                'id': 'chatcmpl-1',
                'object': 'chat.completion',
                'created': 0,
                'model': self.model_name,
                'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': '{"category":"billing","urgent":true}'}, 'finish_reason': 'stop'}],
                'usage': {'prompt_tokens': 4, 'completion_tokens': 4, 'total_tokens': 8},
            })
            return fut

    server = serve_http(StubEngine(), host='127.0.0.1', port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address

        def post_chat(payload):
            conn = http.client.HTTPConnection(host, port, timeout=5)
            try:
                conn.request('POST', '/v1/chat/completions', body=json.dumps(payload).encode(),
                             headers={'content-type': 'application/json'})
                resp = conn.getresponse()
                return resp.status, json.loads(resp.read())
            finally:
                conn.close()

        # Valid json_schema response_format
        status, body = post_chat({
            'messages': [{'role': 'user', 'content': 'classify'}],
            'response_format': TICKET_RESPONSE_FORMAT,
        })
        assert status == 200 and body['choices'][0]['message']['content'] == '{"category":"billing","urgent":true}'
        assert captured[-1].response_format == TICKET_RESPONSE_FORMAT

        # Valid json_object and text
        status, _ = post_chat({'messages': [{'role': 'user', 'content': 'hi'}], 'response_format': {'type': 'json_object'}})
        assert status == 200 and captured[-1].response_format == {'type': 'json_object'}
        status, _ = post_chat({'messages': [{'role': 'user', 'content': 'hi'}], 'response_format': {'type': 'text'}})
        assert status == 200 and captured[-1].response_format == {'type': 'text'}

        # Invalid / unsupported response_format payloads fail clearly with HTTP 400
        for bad_rf, expected_code in (
            ('json_schema', 'bad-request'),
            ({'type': 'json_schema'}, 'bad-request'),
            ({'type': 'json_schema', 'json_schema': {'name': 'x'}}, 'bad-request'),
            ({'type': 'json_schema', 'json_schema': {'name': 'x', 'schema': 'not-a-dict'}}, 'bad-request'),
            ({'type': 'xml_schema'}, 'unsupported-request-field'),
        ):
            status, err = post_chat({'messages': [{'role': 'user', 'content': 'hi'}], 'response_format': bad_rf})
            assert status == 400 and err['error']['code'] == expected_code, (bad_rf, status, err)
    finally:
        server.shutdown()
        server.server_close()


def test_engine_binds_json_schema_law_and_respects_opt_outs(monkeypatch):
    """Engine._tool_grammar_begin binds json_schema_law when tools are empty, respects open <think> and opt-outs."""
    info, vocab, sha = char_info()

    class MiniTokenizer:
        def decode(self, ids, skip_special_tokens=False):
            return ''.join(vocab[i] for i in ids)

    engine = Engine.__new__(Engine)
    engine.tokenizer = MiniTokenizer()
    engine.tool_call_format = 'xml'
    engine.prompt_rendering = 'full'
    engine._tool_grammar_cache = (info, sha)

    # 1. Normal prompt (not ending with <think>): optional <think>...</think> + JSON
    req = GenerationRequest(messages=[{'role': 'user', 'content': 'classify'}], tools=[], response_format=TICKET_RESPONSE_FORMAT)
    seq = Sequence(req, None, prompt_plan=[('tokens', encode('user: classify\nassistant:\n', vocab))])
    engine._tool_grammar_begin(seq)
    assert seq.tool_grammar is not None and seq.tool_grammar_law is not None
    expected_law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha)
    assert seq.tool_grammar_law == expected_law
    # Mask allows '{' and '<think>', forbids 'x'
    logits = torch.zeros(info.vocab_size)
    masked = engine._tool_grammar_mask(seq, logits)
    assert torch.isfinite(masked[vocab.index('{')])
    assert torch.isfinite(masked[vocab.index('<think>')])
    assert torch.isinf(masked[vocab.index('x')]) and masked[vocab.index('x')] < 0

    # 2. Prompt ending with open `<think>` (LFM3 default thinking template): continues reasoning until `</think>` + JSON
    seq_open = Sequence(req, None, prompt_plan=[('tokens', encode('assistant:\n<think>', vocab))])
    engine._tool_grammar_begin(seq_open)
    assert seq_open.tool_grammar_law == tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha, think_tags=('', '</think>'))
    assert seq_open.tool_grammar.sync(encode('thinking</think>\n{"category":"billing","urgent":true}<|im_end|>', vocab))

    # 3. Tools present: tool_call_law takes precedence over response_format
    tools = [{'type': 'function', 'function': {'name': 'ping', 'parameters': {'type': 'object', 'properties': {}}}}]
    req_tools = GenerationRequest(messages=[{'role': 'user', 'content': 'hi'}], tools=tools, response_format=TICKET_RESPONSE_FORMAT)
    seq_tools = Sequence(req_tools, None, prompt_plan=[('tokens', encode('hi', vocab))])
    engine._tool_grammar_begin(seq_tools)
    assert seq_tools.tool_grammar_law == tool_grammar.tool_call_law(tools, 'xml', info, sha)

    # 4. Opt-outs: x_natlang_tool_grammar=False, forced_message, and NATLANG_TOOL_GRAMMAR=0
    seq_opt_req = Sequence(
        GenerationRequest(messages=[{'role': 'user', 'content': 'hi'}], tools=[], response_format=TICKET_RESPONSE_FORMAT, tool_grammar=False),
        None, prompt_plan=[('tokens', encode('hi', vocab))],
    )
    engine._tool_grammar_begin(seq_opt_req)
    assert seq_opt_req.tool_grammar is None and seq_opt_req.tool_grammar_law is None

    seq_forced = Sequence(
        GenerationRequest(messages=[{'role': 'user', 'content': 'hi'}], tools=[], response_format=TICKET_RESPONSE_FORMAT,
                          forced_message={'content': '{}', 'source_receipt': {}}),
        None, prompt_plan=[('tokens', encode('hi', vocab))],
    )
    engine._tool_grammar_begin(seq_forced)
    assert seq_forced.tool_grammar is None and seq_forced.tool_grammar_law is None

    monkeypatch.setenv(tool_grammar.ENV, '0')
    seq_env = Sequence(req, None, prompt_plan=[('tokens', encode('hi', vocab))])
    engine._tool_grammar_begin(seq_env)
    assert seq_env.tool_grammar is None and seq_env.tool_grammar_law is None
    monkeypatch.setenv(tool_grammar.ENV, '1')

    # 5. Uncompilable JSON schema fails clearly with RequestError('bad-response-format')
    bad_schema_req = GenerationRequest(
        messages=[{'role': 'user', 'content': 'hi'}],
        tools=[],
        response_format={'type': 'json_schema', 'json_schema': {'name': 'broken', 'schema': {'$ref': '#/$defs/missing'}}},
    )
    seq_bad = Sequence(bad_schema_req, None, prompt_plan=[('tokens', encode('hi', vocab))])
    with pytest.raises(RequestError) as exc_info:
        engine._tool_grammar_begin(seq_bad)
    assert exc_info.value.code == 'bad-response-format'


def test_sglang_actor_forwards_json_schema_law_and_records_capture():
    """SglangEngine binds the exact same json_schema_law, forwards structural_tag to SGLang, and records it in RL capture."""
    info, vocab, sha = char_info()
    stop_id = vocab.index('<|im_end|>')

    class MiniTokenizer:
        def decode(self, ids, skip_special_tokens=False):
            return ''.join(vocab[i] for i in ids)

    engine = SglangEngine.__new__(SglangEngine)
    engine.tokenizer = MiniTokenizer()
    engine.model_name = 'sglang-test'
    engine.tool_call_format = 'xml'
    engine.prompt_rendering = 'full'
    engine.context = 2048
    engine.stop_ids = {stop_id}
    engine.role_tokens = SimpleNamespace(produce_open=990, produce_close=991, consume_open=992, consume_close=993)
    engine.sglang_tool_grammar = True
    engine.sglang_export_dir = '/fake/export'
    engine._tool_grammar_export_cache = ('/fake/export', (info, sha))
    engine.sglang_banned = []
    engine.sglang_requests = 0
    engine.sglang_tokens = 0
    engine.sglang_history = None
    engine._sglang_lock = threading.Lock()
    engine.sglang_actor_export = {'kind': 'exact', 'format': 'sglang-hf-bfloat16', 'sha256': 'a' * 64}
    engine.rl_policy_binding = {}
    engine.native_identity = {'checkpoint_sha256': 'c' * 64, 'tokenizer_fingerprint': 't', 'embedding_weight_sha256': 'e', 'architecture': 'lfm3'}
    engine._sglang_seed_honored = lambda: True

    reply_ids = encode('<think>ok</think>\n{"category":"billing","urgent":true}<|im_end|>', vocab)
    # Encode minimal fork top-k records: `<f4 sampled logp | <i4 id[1] | <f2 logp[1]>`
    records = [
        base64.b64encode(
            np.asarray([-0.25], dtype='<f4').tobytes()
            + np.asarray([tid], dtype='<i4').tobytes()
            + np.asarray([-0.25], dtype='<f2').tobytes()
        ).decode('ascii')
        for tid in reply_ids
    ]

    forwarded_bodies = []

    def fake_generate(body):
        forwarded_bodies.append(body)
        return {'output_ids': list(reply_ids), 'meta_info': {'natlang_top_k': list(records)}}

    engine._sglang_generate = fake_generate
    engine._native_template_plan = lambda seq: (None, [])

    req = GenerationRequest(
        messages=[{'role': 'user', 'content': 'classify'}],
        tools=[],
        response_format=TICKET_RESPONSE_FORMAT,
        temperature=0.8,
        rl_capture=True,
        request_id='req-json-1',
    )
    seq = Sequence(req, None, prompt_plan=[('tokens', encode('user: classify\nassistant:\n', vocab))])
    response = engine._sglang_run_bound(seq, adapter=None)

    expected_law = tool_grammar.json_schema_law(TICKET_SCHEMA, info, sha)
    assert len(forwarded_bodies) == 1
    assert forwarded_bodies[0]['sampling_params']['structural_tag'] == expected_law['grammar']
    assert response['choices'][0]['message']['content'] == '{"category":"billing","urgent":true}'
    assert response['choices'][0]['message']['reasoning_content'] == 'ok'

    capture = response['x_natlang_rl_capture']
    assert capture['sampling_law']['tool_grammar'] == expected_law
    # Exact learner replay succeeds with zero off-policy drift on the captured tokens
    captured_tokens = [s['token_id'] for s in capture['samples']]
    table, index = tool_grammar.replay_masks(capture['sampling_law']['tool_grammar'], captured_tokens, info, sha)
    assert len(index) == len(captured_tokens) and len(table) > 0

    # SGLang front refuses an off-grammar token emitted by the backend
    bad_ids = encode('{"category":"wrong","urgent":true}<|im_end|>', vocab)
    bad_records = [
        base64.b64encode(
            np.asarray([-0.25], dtype='<f4').tobytes()
            + np.asarray([tid], dtype='<i4').tobytes()
            + np.asarray([-0.25], dtype='<f2').tobytes()
        ).decode('ascii')
        for tid in bad_ids
    ]
    engine._sglang_generate = lambda body: {'output_ids': list(bad_ids), 'meta_info': {'natlang_top_k': list(bad_records)}}
    seq_bad = Sequence(req, None, prompt_plan=[('tokens', encode('user: classify\nassistant:\n', vocab))])
    with pytest.raises(RequestError) as exc_info:
        engine._sglang_run_bound(seq_bad, adapter=None)
    assert exc_info.value.code == 'tool-grammar'
