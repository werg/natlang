"""natlang ``decide`` readouts as trainable own outputs: graph scores/gradients equal explicit cached execution."""
import copy

import pytest
import torch

from test_shared_state import tiny
from natlang_neuralese.data.native_graph import SCHEMA, parse_graph
from natlang_neuralese.model.shared_state import SharedStateModel, native_step, splice_block, \
    capture_invocation_span, compile_graph, Invocation
from natlang_neuralese.train.decision_supervision import decision_terms
from natlang_neuralese.train.native_graph_loss import packed_graph_loss

FINGERPRINT = '1' * 64
PRODUCER = [2, 3, 4, 5, 6]
PROMPT = [7, 8, 9, 10]
OPTIONS = [[11, 12], [13], [14, 15, 16]]


def test_indexed_decision_labels_bind_source_row_identity():
    from natlang_neuralese.data.native_sources import _row_bindings
    from natlang_neuralese.data.native_graph_schema import indexed_graph_metadata
    first = decision_row(label=0)
    second = decision_row(label=1)
    indexed_first = indexed_graph_metadata(first, tokenizer_fingerprint=FINGERPRINT)
    indexed_second = indexed_graph_metadata(second, tokenizer_fingerprint=FINGERPRINT)
    assert _row_bindings([indexed_first]) != _row_bindings([indexed_second])
    assert _row_bindings([indexed_first]) == _row_bindings([parse_graph(first, tokenizer_fingerprint=FINGERPRINT)])


def model_for(family):
    port = tiny(family)
    vocab = port.embedding_weight.shape[0]
    model = SharedStateModel(port, tuple(range(vocab - 4, vocab)), rank=4)
    torch.nn.init.normal_(model.adapter.up.weight, std=0.03)
    return model


def decision_row(*, label=2, stop_gradient=False, extra_nodes=(), producer=True):
    edge = {'at': 2, 'source': 'producer', 'start': 2, 'stop': 4, **({'stop_gradient': True} if stop_gradient else {})}
    nodes = [{'name': 'producer', 'token_ids': PRODUCER, 'producing': [[2, 4]], 'target_weights': [0.] * 5}] \
        if producer else []
    for index, option in enumerate(OPTIONS):
        nodes.append({'name': f'd:option:{index}', 'token_ids': PROMPT + option,
                      'target_weights': [0.] * (len(PROMPT) + len(option)), **({'imports': [edge]} if producer else {})})
    return {'schema': SCHEMA, 'id': 'decision-row', 'split': 'train', 'source_groups': ['decision-fixture'],
            'tokenizer_fingerprint': FINGERPRINT, 'nodes': nodes + list(extra_nodes),
            'decisions': [{'name': 'd', 'options': [f'd:option:{i}' for i in range(len(OPTIONS))],
                           'prompt_tokens': len(PROMPT), 'label': label, 'label_source': 'exact-oracle'}]}


def test_ordinary_row_keeps_historical_binding():
    import hashlib
    import json
    from natlang_neuralese.data.native_sources import _row_bindings
    from natlang_neuralese.model.native_graph_plan import invocation_dict
    row = decision_row()
    row.pop('decisions')
    parsed = parse_graph(row, tokenizer_fingerprint=FINGERPRINT)
    old = {'id': parsed.id, 'groups': parsed.source_groups, 'split': parsed.split,
           'tokenizer': parsed.tokenizer_fingerprint, 'targets': parsed.target_weights,
           'external_names': parsed.plan.external_names, 'external_sizes': parsed.plan.external_sizes,
           'external_states': parsed.external_states,
           'nodes': [{'name': n.name, 'token_ids': n.token_ids, 'imports': list(invocation_dict(n)['imports']),
                      'producing': n.producing, 'logical_producing': n.logical_producing}
                     for n in parsed.plan.invocations]}
    expected = hashlib.sha256(json.dumps(old, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    assert _row_bindings([parsed])[parsed.id] == expected


def cached_scores(model, *, stop_gradient=False):
    """Explicit cached execution: run the producer, splice its state into the consumer cache, score each option
    token by token from the shared prompt cache (the serving `_score_from_cache` law)."""
    from types import SimpleNamespace
    mask = torch.tensor([[False, False, True, True, False]])
    producer = native_step(model, torch.tensor([PRODUCER]), producing=mask)
    structure = model(compile_graph([Invocation('producer', tuple(PRODUCER), producing=((2, 4),))]))
    captured = dict(capture_invocation_span(structure, 'producer', 2, 4))
    captured['layers'] = tuple({key: value[2:4] if key != 'kind' else value for key, value in layer.items()}
                               for layer in producer['layers'])
    captured['embeddings'] = producer['embeddings'][2:4]
    identity = dict(checkpoint_sha256='a' * 64, tokenizer_fingerprint='b' * 64, embedding_weight_sha256='c' * 64)
    block = SimpleNamespace(**captured, **identity, architecture=str(model.port.config.model_type),
                            validate=lambda: None)
    prefix = native_step(model, torch.tensor([PROMPT[:2]]))
    cache = splice_block(model, prefix['cache'], block, stop_gradient=stop_gradient, **identity)
    rest = native_step(model, torch.tensor([PROMPT[2:]]), cache)
    scores = []
    for option in OPTIONS:
        state, logits, score = rest['cache'], model.logits(rest['h_final'][:, -1]), 0.
        for token in option:
            score = score + torch.log_softmax(logits.float(), -1)[0, token]
            step = native_step(model, torch.tensor([[token]]), state)
            state, logits = step['cache'], model.logits(step['h_final'][:, -1])
        scores.append(score)
    return torch.stack(scores)


def graph_loss(model, row):
    example = parse_graph(row, tokenizer_fingerprint=FINGERPRINT)
    hidden = model(example.plan, retain_states=False)['h_final'][0]
    return decision_terms(model, hidden, example)


@pytest.mark.parametrize('family', ['lfm', 'lfm3'])
def test_decision_scores_and_gradients_equal_explicit_cached_execution(family):
    model = model_for(family)
    parameters = tuple(parameter for parameter in model.parameters() if parameter.requires_grad)
    label = 2
    cached = cached_scores(model)
    expected_loss = -torch.log_softmax(cached, 0)[label]
    from natlang_neuralese.train.decision_supervision import option_scores, physical_options
    example = parse_graph(decision_row(label=label), tokenizer_fingerprint=FINGERPRINT)
    hidden = model(example.plan, retain_states=False)['h_final'][0]
    scores = option_scores(model, hidden, physical_options(example, example.decisions[0]))
    torch.testing.assert_close(scores, cached, atol=3e-5, rtol=3e-5)
    loss, count, correct = decision_terms(model, hidden, example)
    assert count == 1 and float(correct) == float(int(cached.argmax()) == label)
    torch.testing.assert_close(loss, expected_loss, atol=3e-5, rtol=3e-5)
    graph = torch.autograd.grad(loss, parameters, allow_unused=True)
    reference = torch.autograd.grad(expected_loss, parameters, allow_unused=True)
    for actual, wanted in zip(graph, reference):
        assert (actual is None) == (wanted is None)
        if actual is not None:
            torch.testing.assert_close(actual, wanted, atol=3e-5, rtol=3e-4)
    # The producer's exported state receives the decision's gradient: stopping it at the import changes the update
    # exactly as stopping it in the cached execution does.
    stopped, _, _ = graph_loss(model, decision_row(label=label, stop_gradient=True))
    stopped_reference = -torch.log_softmax(cached_scores(model, stop_gradient=True), 0)[label]
    stopped_graph = torch.autograd.grad(stopped, parameters, allow_unused=True)
    stopped_cached = torch.autograd.grad(stopped_reference, parameters, allow_unused=True)
    difference = 0.
    for full, cut, cut_reference in zip(graph, stopped_graph, stopped_cached):
        if cut is not None:
            torch.testing.assert_close(cut, cut_reference, atol=3e-5, rtol=3e-4)
        if full is not None:
            difference += float((full - (cut if cut is not None else 0)).norm())
    assert difference > 0
    # The trainer's packed loss is that same decision CE (one invocation of mass 1).
    total, details = packed_graph_loss(model, [example], checkpoint_layers=False)
    torch.testing.assert_close(total, expected_loss, atol=3e-5, rtol=3e-5)
    assert details[0]['decisions']['count'] == 1


def test_decision_counts_as_one_invocation_beside_token_targets_and_under_prefix_sharing():
    model = model_for('lfm')
    answer = {'name': 'answer', 'token_ids': [4, 5, 6, 7, 8], 'target_weights': [0., 0., 1., 1., 1.]}
    mixed = parse_graph(decision_row(extra_nodes=[answer]), tokenizer_fingerprint=FINGERPRINT)
    tokens_only = parse_graph({**decision_row(extra_nodes=[answer]), 'nodes': [answer], 'decisions': None,
                               'id': 'tokens-only'}, tokenizer_fingerprint=FINGERPRINT)
    decision_only = parse_graph(decision_row(), tokenizer_fingerprint=FINGERPRINT)
    with torch.no_grad():
        token_loss, _ = packed_graph_loss(model, [tokens_only], checkpoint_layers=False)
        decision_loss, _ = packed_graph_loss(model, [decision_only], checkpoint_layers=False)
        combined, details = packed_graph_loss(model, [mixed], checkpoint_layers=False)
        torch.testing.assert_close(combined, (token_loss + decision_loss) / 2, atol=2e-6, rtol=2e-6)
        assert details[0]['decisions']['count'] == 1 and details[0]['supervised_tokens'] == 3
        batch, _ = packed_graph_loss(model, [mixed, decision_only], checkpoint_layers=False)
        torch.testing.assert_close(batch, (combined + decision_loss) / 2, atol=2e-6, rtol=2e-6)
        # Shared causal prefixes fold the identical option prompts and reuse readouts; the loss law is unchanged.
        shared, _ = packed_graph_loss(model, [mixed, decision_only], checkpoint_layers=False,
                                      share_causal_prefixes=True, collect_accuracy=False)
        torch.testing.assert_close(shared, batch, atol=2e-6, rtol=2e-6)
        alone, _ = packed_graph_loss(model, [decision_only], checkpoint_layers=False,
                                     share_causal_prefixes=True, collect_accuracy=False)
        torch.testing.assert_close(alone, decision_loss, atol=2e-6, rtol=2e-6)


def test_single_graph_and_packed_training_agree_for_decision_and_mixed_rows():
    from natlang_neuralese.data.native_graph import graph_loss
    model = model_for('lfm')
    answer = {'name':'answer','token_ids':[4,5,6,7,8],'target_weights':[0.,0.,1.,1.,1.]}
    for extra in ((), (answer,)):
        example = parse_graph(decision_row(extra_nodes=extra), tokenizer_fingerprint=FINGERPRINT)
        direct, _ = graph_loss(model, example, checkpoint_layers=False)
        packed, _ = packed_graph_loss(model, [example], checkpoint_layers=False)
        torch.testing.assert_close(direct, packed, atol=2e-6, rtol=2e-6)
        direct_grad = torch.autograd.grad(direct, model.adapter.up.weight, retain_graph=True)[0]
        packed_grad = torch.autograd.grad(packed, model.adapter.up.weight)[0]
        torch.testing.assert_close(direct_grad, packed_grad, atol=2e-6, rtol=2e-6)


@pytest.mark.parametrize('change, message', [
    (lambda row: row['decisions'][0].update(label=3), 'label must index'),
    (lambda row: row['decisions'][0].update(options=['d:option:0']), 'at least two'),
    (lambda row: row['nodes'][2]['target_weights'].__setitem__(4, 1.), 'not token CE targets'),
    (lambda row: row['nodes'][2]['token_ids'].__setitem__(0, 9), 'share one exact prompt'),
    (lambda row: row['nodes'][2].pop('imports'), 'share one exact prompt'),
    (lambda row: row['decisions'][0].update(label_source='teacher-guess'), 'label_source'),
    (lambda row: row['decisions'][0].update(probabilities=[1, 0, 0]), 'exactly one of label or probabilities'),
])
def test_invalid_decisions_are_rejected(change, message):
    row = copy.deepcopy(decision_row())
    change(row)
    with pytest.raises(ValueError, match=message):
        parse_graph(row, tokenizer_fingerprint=FINGERPRINT)


@pytest.mark.parametrize('family', ['lfm'])
def test_converted_rows_and_served_decisions_share_rendering_scores_and_imported_state(tmp_path, family):
    """CPU conversion renders the served prompt/continuations; a served decision with an imported native state
    scores exactly as its graph row with the archived state as an external input."""
    from test_native_serving_adapters import engine_fixture
    from natlang_neuralese.data.decision_graph import decision_graph_row, decision_capture_row, tokenizer_renderer
    from natlang_neuralese.serve.native_learning import decide_native, _decision_render
    engine = engine_fixture(tmp_path, family, service_template=True)
    try:
        fingerprint = engine.model_config['tokenizer_fingerprint']
        renderer = tokenizer_renderer(engine.tokenizer, model_type=engine.backbone.config.model_type,
                                      history_reasoning_policy=engine.model_config.get('history_reasoning_policy'))
        messages, options = [{'role': 'user', 'content': 't4 t5'}], ['t7', 't8 t9']
        row = decision_graph_row(renderer, {'id': 'converted', 'split': 'train', 'source_groups': ['g'],
            'messages': messages, 'options': options, 'label': 1, 'label_source': 'exact-oracle'},
            tokenizer_fingerprint=fingerprint)
        # converted rows render as the engines serve them: split tokenization on (the client's default)
        plan, continuations, alternatives = _decision_render(engine, messages, None, options, split_tokenization=True)
        assert [node['token_ids'][row['decisions'][0]['prompt_tokens']:] for node in row['nodes']] == [
            *continuations, *(ids for alts in alternatives for ids in alts)]
        assert row['nodes'][0]['token_ids'][:row['decisions'][0]['prompt_tokens']] == plan[0][1]
        state = engine.native_write_text('t5 t6')['id']
        native_messages = [{'role': 'user', 'content': [{'type': 'text', 'text': 't4 '},
                            {'type': 'native_state', 'id': state}, {'type': 'text', 'text': ' t7'}]}]
        served = decide_native(engine, {'messages': native_messages, 'options': options, 'native_recording': True})
        capture = served['native_decision_capture']
        graph = decision_capture_row(capture, id='served', split='train', source_groups=['g'], label=0,
                                     label_source='verified-trajectory', tokenizer_fingerprint=fingerprint,
                                     fetch_block=lambda ident: engine.store.get_native_state(ident).block)
        example = parse_graph(graph, tokenizer_fingerprint=fingerprint)
        blocks = {name: engine.store.get_native_state(binding['id']).block
                  for name, binding in graph['external_states'].items()}
        identity = {name: {key: getattr(block, key) for key in ('checkpoint_sha256', 'tokenizer_fingerprint',
                    'embedding_weight_sha256', 'architecture')} for name, block in blocks.items()}
        from natlang_neuralese.train.decision_supervision import option_scores, physical_options
        with torch.no_grad():
            result = engine.shared_model(example.plan, external_blocks=blocks, external_identity=identity,
                                         retain_states=False)
            scores = option_scores(engine.shared_model, result['h_final'][0],
                                   physical_options(example, example.decisions[0]))
        torch.testing.assert_close(scores.float().cpu(), torch.tensor(served['log_probs']), atol=3e-4, rtol=3e-4)
    finally:
        engine.store.close()


@pytest.mark.parametrize('family', ['lfm', 'lfm3'])
@pytest.mark.parametrize('mode', ['score-centered', 'clipped', 'rft'])
def test_sampled_decision_policy_gradient_through_imported_producer_equals_cached_execution(family, mode):
    """RL over a sampled decision: the option-set policy loss through the one graph forward equals the explicit
    cached execution's, including the gradient into the producer whose state the prompt imports."""
    from natlang_neuralese.rl.decision_policy import behavior_log_probs, decision_policy_terms
    from natlang_neuralese.train.decision_supervision import physical_options
    from natlang_neuralese.rl.policy_math import clipped_token_loss
    model = model_for(family)
    parameters = tuple(parameter for parameter in model.parameters() if parameter.requires_grad)
    example = parse_graph(decision_row(), tokenizer_fingerprint=FINGERPRINT)
    served = [-1.3, -0.4, -2.2]  # a mismatched (e.g. quantized) actor's scores: behaviour differs from the learner
    temperature, chosen, advantage = 1.5, 0, 0.7
    action = {'kind': 'decision', 'chosen': chosen, 'temperature': temperature,
              'behavior_logps': behavior_log_probs(served, temperature),
              'options': physical_options(example, example.decisions[0])}
    policy_loss = {'schema': 'score-centered/1', 'k': 8, 'importance': 'none', 'eps': 1e-6} \
        if mode == 'score-centered' else None
    hidden = model(example.plan, retain_states=False)['h_final'][0]
    terms, _ = decision_policy_terms(model, hidden, [action], advantage=advantage,
                                     mode='rft' if mode == 'rft' else 'grpo', policy_loss=policy_loss)
    log_pi = torch.log_softmax(cached_scores(model) / temperature, 0)
    behavior = torch.tensor(action['behavior_logps'])
    if mode == 'rft':
        reference = -log_pi[chosen]
    elif mode == 'clipped':
        reference = clipped_token_loss(log_pi[chosen][None], behavior[chosen][None], advantage)[0]
    else:  # full option support: U = log pi_y - sum_v q_v log pi_v (no tail)
        reference = -advantage * (log_pi[chosen] - (behavior.exp() * log_pi).sum())
    torch.testing.assert_close(terms[0], reference.float(), atol=3e-5, rtol=3e-4)
    actual = torch.autograd.grad(terms.sum(), parameters, allow_unused=True)
    wanted = torch.autograd.grad(reference, parameters, allow_unused=True)
    for a, b in zip(actual, wanted):
        if a is None or b is None:
            assert (a is None or not a.abs().sum()) and (b is None or not b.abs().sum())
            continue
        torch.testing.assert_close(a, b, atol=3e-5, rtol=3e-4)
    assert sum(float(g.abs().sum()) for g in actual if g is not None) > 0


def test_decision_prompt_parity_with_the_typescript_runtime():
    """Python oracle builders author the runtime's exact decision readout prompt (ts-host/src/native/decision.ts)."""
    import json
    import shutil
    import subprocess
    from pathlib import Path
    from natlang_neuralese.data.decision_graph import DECISION_SYSTEM_PROMPT, decision_messages
    module = Path(__file__).resolve().parents[2] / 'ts-host/dist/native/decision.js'
    if not module.exists() or shutil.which('node') is None:
        pytest.skip('ts-host not built')
    values = [True, False, 'red "x"', None, 3, 'é☃']
    script = (f"import {{ DECISION_SYSTEM_PROMPT, decisionPrompt }} from {json.dumps(str(module))};"
              f"const values = {json.dumps(values)};"
              "console.log(JSON.stringify({system: DECISION_SYSTEM_PROMPT, "
              "prompt: decisionPrompt(values.map(v => JSON.stringify(v))), replies: values.map(v => JSON.stringify(v))}));")
    out = json.loads(subprocess.run(['node', '--input-type=module', '-e', script], capture_output=True, text=True,
                                    check=True).stdout)
    opening = [{'role': 'system', 'content': 'call system'}, {'role': 'user', 'content': 'args'}]
    messages, replies = decision_messages(opening, values)
    assert out['system'] == DECISION_SYSTEM_PROMPT and replies == out['replies']
    assert messages == [{'role': 'system', 'content': out['system']}, opening[1], {'role': 'user', 'content': out['prompt']}]


def test_behavior_probe_checks_every_decision_option_before_sgd(monkeypatch):
    from natlang_neuralese.rl import decision_policy
    from natlang_neuralese.rl.native_replay import behavior_logprob_probe
    seen=[]
    def policy(model,hidden,action,*,queries,chunk_tokens=128):
        seen.append([item['query'] for option in queries for item in option])
        return torch.tensor(action['behavior_logps'])
    monkeypatch.setattr(decision_policy,'decision_log_policy',policy)
    def action(n):return {'turn':f'd{n}','chosen':0,'temperature':1.,'option_nodes':[f'{n}:0',f'{n}:1'],
        'behavior_logps':[-.5,-1.], 'options':[[{'query':0,'token_id':3}],[{'query':1,'token_id':4}]]}
    decisions=[action(0),action(1)]
    result=behavior_logprob_probe(None,torch.zeros(3,4),[],graph_id='g',policy={},limit=None,atol=1e-4,
                                  decision_actions=decisions,decision_physical_rows=[2,1])
    assert result['decision_count']==2 and seen==[[2,1],[2,1]]
    def wrong(model,hidden,action,*,queries,chunk_tokens=128):
        return torch.tensor([-.5,-.8] if action['turn']=='d1' else [-.5,-1.])
    monkeypatch.setattr(decision_policy,'decision_log_policy',wrong)
    with pytest.raises(ValueError,match='decision_action=1'):
        behavior_logprob_probe(None,torch.zeros(3,4),[],graph_id='g',policy={},limit=None,atol=1e-4,
                               decision_actions=decisions,decision_physical_rows=[2,1])


def test_sft_decision_backward_neuralese_passthrough_changes_margin_and_flows_producer_gradients(monkeypatch):
    """End-to-end CPU proof for Fix 2:
    1. ``sft_sources.rendered_row`` & ``exp0_sft.chains_of`` preserve ``imports`` + ``producer_docs`` on decision chains
       (with ``NATLANG_SFT_DECISION_PASSTHROUGH=0`` opt-out).
    2. Swapping the producer's emitted Neuralese span changes the parent decision's correct-option margin.
    3. ``exp0_sft.decision_backward`` disables single-pass on importing decisions, appends producer documents, and
       computes non-zero gradients all the way back into the producer-only document/state parameters!
    """
    import sys
    from pathlib import Path
    import numpy as np

    scripts_dir = str(Path(__file__).resolve().parents[2] / 'scripts' / 'neuralese_data')
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import exp0_sft
    import sft_sources

    class _TinyPassthroughLM(torch.nn.Module):
        def __init__(self, vocab: int = 32, dim: int = 12, seed: int = 7):
            super().__init__()
            g = torch.Generator().manual_seed(seed)
            self.embed = torch.nn.Embedding(vocab, dim)
            with torch.no_grad():
                self.embed.weight.copy_(torch.randn(vocab, dim, generator=g) * 0.5)
            # Producer-side state encoder & consumer-side mixer (separate parameters to verify exact grad flow)
            self.producer_state_proj = torch.nn.Linear(dim, dim, bias=False)
            self.consumer_mix = torch.nn.Linear(dim, dim, bias=False)
            self.lm_head = torch.nn.Linear(dim, vocab, bias=False)
            with torch.no_grad():
                self.producer_state_proj.weight.copy_(torch.randn(dim, dim, generator=g) * 0.4)
                self.consumer_mix.weight.copy_(torch.randn(dim, dim, generator=g) * 0.4)
                self.lm_head.weight.copy_(torch.randn(vocab, dim, generator=g) * 0.5)

    seen_calls: list[dict] = []

    def _passthrough_forward(mdl: _TinyPassthroughLM, ids: torch.Tensor, lengths=None, imports=None):
        """Differentiable packed causal forward mirroring ``lfm3_fast.hidden`` pass-through splicing."""
        seen_calls.append({'len_ids': int(len(ids)), 'lengths': list(lengths) if lengths is not None else None,
                           'has_imports': imports is not None})
        doc_lens = list(lengths) if lengths is not None else [int(len(ids))]
        # Stage 1: per-document causal states (including producer documents appended at the end)
        doc_states = []
        for part in ids.split(doc_lens):
            x = mdl.embed(part)
            doc_states.append(mdl.producer_state_proj(torch.cumsum(x, dim=0) / max(1, len(part))))
        state = torch.cat(doc_states, dim=0)
        # Stage 2: splice producer states into consumer imported positions (honoring pass_frozen)
        if imports is not None and 'pass_rows' in imports:
            src = state[imports['pass_source']]
            if 'pass_frozen' in imports:
                src = torch.where(imports['pass_frozen'][:, None], src.detach(), src)
            spliced = state.clone()
            spliced[imports['pass_rows']] = src
        else:
            spliced = state
        # Stage 3: consumer causal mixing over spliced states
        out = []
        for part in spliced.split(doc_lens):
            out.append(part + torch.tanh(mdl.consumer_mix(torch.cumsum(part, dim=0))))
        return torch.cat(out, dim=0)

    # Disjoint token IDs: decision prompt/options use [1..7], producer A uses [12..16], producer B uses [22..26]
    prompt_ids = np.asarray([1, 2, 3, 4, 5], dtype=np.int32)
    option_0 = np.asarray([6], dtype=np.int32)
    option_1 = np.asarray([7], dtype=np.int32)
    producer_a = np.asarray([12, 13, 14, 15, 16], dtype=np.int32)
    producer_b = np.asarray([22, 23, 24, 25, 26], dtype=np.int32)

    decision_dict = {'options': [option_0, option_1], 'label': 0, 'values': ['"yes"', '"no"'], 'label_source': 'verified-trajectory'}
    turn = {
        'invocation_id': 'inv-dec',
        'imports': [(2, 'prod_span')],
        'producer_docs': {'prod_span': {'ids': producer_a, 'start': 1, 'stop': 3}},
    }

    # 1. sft_sources.rendered_row + exp0_sft.chains_of preserve imports & producer_docs on decision chains
    row, _ = sft_sources.rendered_row((prompt_ids, option_0, 0, decision_dict), 'rl-own', 'k0', 0, turn)
    assert row['imports'] == [(2, 'prod_span')]
    assert 'prod_span' in row['sources'] and 'prod_span' in row['producer_docs']
    chains = exp0_sft.chains_of([{'task_id': 't_dec_pt', 'round': 'rl:pt', 'rows': [row]}])
    assert len(chains) == 1
    chain_a = chains[0]
    assert chain_a['imports'] == [(2, 'prod_span')]
    assert 'prod_span' in chain_a['sources']
    assert exp0_sft.mark_decision_objective([chain_a]) == 1
    # Single-pass is disabled on importing decision chain; token count includes both option docs + producer doc
    assert exp0_sft.decision_tokens(chain_a) == (len(prompt_ids) + 1) * 2 + len(producer_a)

    # Build chain_b with a swapped producer Neuralese span (different producer document tokens)
    chain_b = copy.deepcopy(chain_a)
    chain_b['sources'] = {'prod_span': {'ids': producer_b, 'start': 1, 'stop': 3}}
    chain_b['producer_docs'] = {'prod_span': {'ids': producer_b, 'start': 1, 'stop': 3}}

    # 2. Swapping the producer's emitted Neuralese span MUST change the parent decision's correct-option margin!
    model = _TinyPassthroughLM()
    seen_calls.clear()
    with torch.no_grad():
        _, comp_a, rep_a = exp0_sft.decision_backward(
            model, _passthrough_forward, [chain_a], 1.0, 128, 0.0, fast=True, backward=False, single_pass=True,
        )
        _, comp_b, rep_b = exp0_sft.decision_backward(
            model, _passthrough_forward, [chain_b], 1.0, 128, 0.0, fast=True, backward=False, single_pass=True,
        )
    assert comp_a == (len(prompt_ids) + 1) * 2 + len(producer_a)
    assert comp_b == (len(prompt_ids) + 1) * 2 + len(producer_b)
    assert seen_calls[0]['has_imports'] is True
    assert seen_calls[0]['lengths'] == [len(prompt_ids) + 1, len(prompt_ids) + 1, len(producer_a)]
    assert abs(rep_a['margin'] - rep_b['margin']) > 1e-4, (
        f'Swapping producer Neuralese span must change decision margin: {rep_a["margin"]} vs {rep_b["margin"]}'
    )

    # 3. Running exp0_sft.decision_backward computes NON-ZERO gradients into producer-only embedding & state params!
    model.zero_grad()
    loss_pt, _, _ = exp0_sft.decision_backward(
        model, _passthrough_forward, [chain_a], 1.0, 128, 0.0, fast=True, backward=True, passthrough=True,
    )
    assert loss_pt > 0.0
    assert model.embed.weight.grad is not None
    # Tokens [12, 13, 14] ONLY exist in producer_a (up to stop=3), NEVER in decision prompt/options [1..7]!
    prod_tok_grad = float(model.embed.weight.grad[12:15].abs().sum().item())
    unused_tok_grad = float(model.embed.weight.grad[22:27].abs().sum().item())
    assert prod_tok_grad > 1e-5, f'Expected non-zero gradient into producer document tokens, got {prod_tok_grad}'
    assert unused_tok_grad == 0.0
    assert float(model.producer_state_proj.weight.grad.abs().sum().item()) > 1e-5

    # 4. Detached passthrough=False keeps exact same forward margin but blocks gradients to producer-only tokens!
    model.zero_grad()
    _, _, rep_det = exp0_sft.decision_backward(
        model, _passthrough_forward, [chain_a], 1.0, 128, 0.0, fast=True, backward=True, passthrough=False,
    )
    assert rep_det['margin'] == pytest.approx(rep_a['margin'], abs=1e-6)
    assert float(model.embed.weight.grad[12:15].abs().sum().item()) == 0.0

    # 5. NATLANG_SFT_DECISION_PASSTHROUGH=0 opt-out drops imports in rendered_row/chains_of and skips passthrough
    monkeypatch.setenv('NATLANG_SFT_DECISION_PASSTHROUGH', '0')
    row_opt, _ = sft_sources.rendered_row((prompt_ids, option_0, 0, decision_dict), 'rl-own', 'k0', 0, turn)
    assert 'imports' not in row_opt and 'producer_docs' not in row_opt
    chains_opt = exp0_sft.chains_of([{'task_id': 't_dec_pt', 'round': 'rl:pt', 'rows': [row]}])
    assert chains_opt[0]['imports'] == [] and chains_opt[0]['sources'] == {}
    model.zero_grad()
    seen_calls.clear()
    exp0_sft.decision_backward(model, _passthrough_forward, [chain_a], 1.0, 128, 0.0, fast=True, backward=True)
    assert seen_calls[0]['has_imports'] is False
    assert float(model.embed.weight.grad[12:15].abs().sum().item()) == 0.0

