import copy
import hashlib

import pytest
import torch

from test_native_serving_adapters import engine_fixture
from natlang_neuralese.serve.engine import GenerationRequest
from natlang_neuralese.rl.episode_graph import whole_episode_turns
from natlang_neuralese.rl.native_replay import compile_replay, replay_logps, capture_invocation_actors, prepare_objective, NativePolicyObjective
from natlang_neuralese.model.native_adapters import run_native
from natlang_neuralese.model.native_actor_graph import run_invocation_actors


@pytest.fixture(autouse=True)
def _splice_produced_states(monkeypatch):
    """These tests exercise the exact splice of text-written and produced states (gradients through the state, capture
    occurrences, the splice protocol); engines read both as their tokens in the reader's context by default
    (engine.reads_in_context; covered in test_sglang_actor and test_native_serve), so they opt out here."""
    monkeypatch.setenv('NATLANG_NEURALESE_TEXT_IN_CONTEXT', '0')
    monkeypatch.setenv('NATLANG_NEURALESE_SPAN_IN_CONTEXT', '0')



def test_text_result_writer_replay_preserves_policy_and_consumer_gradient(tmp_path, monkeypatch):
    engine=engine_fixture(tmp_path,'lfm')
    model=engine.shared_model
    with torch.no_grad(): model.adapter.up.weight.normal_(std=.01)
    model.adapter.up.weight.requires_grad_(True)
    roles=engine.role_tokens
    selected=iter([7,2])
    def choose(seq):
        token=next(selected)
        return token,float(seq.logits[0].float().div(seq.request.temperature).log_softmax(-1)[token])
    monkeypatch.setattr(engine,'_native_token',choose)
    writer=engine.generate(GenerationRequest(messages=[{'role':'user','content':'t4 t5'}],temperature=.8,seed=17,max_tokens=8,rl_capture=True))
    result=engine.native_write_text('t5 t6',value_type='Neuralese<string>')
    block=result['id']
    selected=iter([7,2])
    reader=engine.generate(GenerationRequest(messages=[{'role':'user','content':[{'type':'native_state','id':block,'source_occurrence':'w'}, {'type':'text','text':' t8'}]}],temperature=.8,seed=18,max_tokens=8,rl_capture=True))
    wc=writer['x_natlang_rl_capture']; rc=reader['x_natlang_rl_capture']
    rollout={'turns':[{'invocation_id':'producer','messages':[], 'target':'t5 t6','sampling':wc},
                      {'invocation_id':'reader','messages':[], 'target':'x','sampling':rc}],
             'execution_graph':[{'node':'producer#turn1','kind':'model_turn','call_id':'producer'},
               {'node':'reader#turn1','kind':'model_turn','call_id':'reader'},
               {'node':'w','kind':'block_write','turn':'producer#turn1','block':block,'producer':None,
                'source_kind':'typed-text-result','format':'native-state','source_capture':result['source_capture'],
                'native_identity':engine.native_identity,
                'text_body_sha256':hashlib.sha256(b't5 t6').hexdigest(),
                'inputs':[{'node':'producer#turn1','port':'result-source'}]},
               {'node':'r','kind':'block_read','turn':'reader#turn1','block':block,
                'inputs':[{'node':'w','block':block}]}]}
    turns=whole_episode_turns(rollout)
    fetch=lambda key:engine.store.get_native_state(key).block
    replay=compile_replay(turns,identity=engine.native_identity,roles=roles,fetch_block=fetch)
    assert [n.name for n in replay.plan.invocations]==['producer#turn1','w','reader#turn1']
    from natlang_neuralese.rl.privileged_scoring import graph_invocations
    assert [item['name'] for item in graph_invocations(replay,turns,root_calls={'producer'})] == ['producer#turn1','reader#turn1']
    assert len(replay.actions)==len(wc['samples'])+len(rc['samples'])
    actors=capture_invocation_actors(turns,engine.native_identity)
    assert actors['invocations']['w']['native_identity']==engine.native_identity
    def execute():
        values,behavior=replay_logps(model,replay)
        torch.testing.assert_close(values.detach(),behavior,rtol=2e-5,atol=2e-6)
        ids=torch.tensor([[token for n in replay.plan.invocations for token in n.token_ids]],device=next(model.parameters()).device)
        embeddings=model.embed(ids).detach().requires_grad_(True)
        out=model(replay.plan,embeddings=embeddings)
        reader_offset=replay.plan.offsets[2]
        grad=torch.autograd.grad(out['h_final'][:,reader_offset:].float().square().mean(),embeddings)[0]
        assert grad[:,replay.plan.offsets[1]:reader_offset].norm()>0
        assert grad[:,:replay.plan.offsets[1]].norm()==0
    run_native(engine,execute)
    actor_replay=compile_replay(turns,identity=engine.native_identity,roles=roles,fetch_block=fetch,invocation_actors=actors)
    def execute_actors(bank):
        values,behavior=replay_logps(model,actor_replay)
        torch.testing.assert_close(values.detach(),behavior,rtol=2e-5,atol=2e-6)
    run_invocation_actors(engine,list(actors['invocations']),{},execute_actors)
    from natlang_neuralese.serve.native_recorded_graph import compile_recorded_graph
    recorded=[]
    for index,turn in enumerate(turns):
        graph={key:copy.deepcopy(turn[key]) for key in ('graph_turn','written_nodes','read_bindings','written_occurrences','read_occurrences','text_result_writes') if key in turn}
        recorded.append({'native':{'schema':'natlang.native-recorded-turn/1','id':f'receipt-{index}',
            'retry':0,'graph':graph,'kind':'generation','sampling':turn['sampling']}})
    recorded_graph=compile_recorded_graph(recorded,rollout['execution_graph'],identity=engine.native_identity,
                                           roles=roles,fetch_block=fetch)
    assert [node.name for node in recorded_graph.replay.plan.invocations]==['producer#turn1','w','reader#turn1']
    assert recorded_graph.origin_bindings['receipt-0']['text_result_writes']==turns[0]['text_result_writes']
    import json
    from natlang_neuralese.data.native_graph import parse_graph
    episodes=[]
    for sample,reward in enumerate((1,0)):
        row=copy.deepcopy(rollout)
        row.update(task_id='task',sample=sample,split='train',group='group',reward={'quality':reward},
                   policy={'checkpoint_sha256':engine.native_identity['checkpoint_sha256']})
        for turn in row['turns']: turn['replay']={'raw_calls_retained':True}
        episodes.append(row)
    graphs,spec=prepare_objective(episodes,identity=engine.native_identity,roles=roles,fetch_block=fetch)
    assert len(graphs)==2 and len(graphs[0]['nodes'])==3
    assert next(iter(spec['rows'].values()))['text_result_writes'][0]['source_turn']=='producer#turn1'
    # An episode whose writer sampled an empty state keeps its group baseline and contributes no gradient.
    empty=copy.deepcopy(episodes[0]); empty['sample']=2
    capture=next(e for e in empty['execution_graph'] if e['node']=='w')['source_capture']
    capture['payload_stop']=capture['payload_start']
    skipped,skip_spec=prepare_objective([*episodes,empty],identity=engine.native_identity,roles=roles,fetch_block=fetch)
    assert len(skipped)==2 and [(e['sample'],e['nodes']) for e in skip_spec['excluded_episodes']]==[(2,['w'])]
    assert 'excluded_episodes' not in spec
    path=tmp_path/'objective.json'; path.write_text(json.dumps(spec))
    objective=NativePolicyObjective(path)
    example=parse_graph(graphs[0],tokenizer_fingerprint=engine.native_identity['tokenizer_fingerprint'])
    context={'examples':[example], 'row_offsets':{example.id:{'physical_start':0,'external_names':{}}}}
    def train():
        result=model(example.plan,retain_states=False)
        loss,detail=objective(model,result,context)
        loss.backward()
        assert detail['sampled_tokens']==len(wc['samples'])+len(rc['samples'])
        assert model.adapter.up.weight.grad is not None and model.adapter.up.weight.grad.norm()>0
    run_native(engine,train)
    forged=copy.deepcopy(turns); forged[0]['text_result_writes'][0]['text_body_sha256']='0'*64
    with pytest.raises(ValueError,match='text differs'):
        compile_replay(forged,identity=engine.native_identity,roles=roles,fetch_block=fetch)


def test_adapted_text_writer_keeps_its_exact_actor_receipt(tmp_path,monkeypatch):
    from test_native_invocation_actors import adapters
    engine=engine_fixture(tmp_path,'lfm',service_template=True)
    adapter,_=adapters(engine)
    entries=[adapter.id]
    chosen=iter([7,2])
    def choose(seq):
        token=next(chosen)
        return token,float(seq.logits[0].float().div(seq.request.temperature).log_softmax(-1)[token])
    monkeypatch.setattr(engine,'_native_token',choose)
    producer=engine.generate(GenerationRequest(messages=[{'role':'user','content':'t4'}],adapters=entries,
        temperature=.8,seed=3,max_tokens=8,rl_capture=True))
    written=engine.native_write_text('t5 t6',adapters=entries,value_type='Neuralese<string>')
    ident=written['id']; block=engine.store.get_native_state(ident).block
    assert written['source_capture']['adapter_binding']==block.adapter_binding and block.adapter_binding is not None
    chosen=iter([7,2])
    reader=engine.generate(GenerationRequest(messages=[{'role':'user','content':[{'type':'native_state','id':ident,'source_occurrence':'text-write'}, {'type':'text','text':'t8'}]}],
        adapters=entries,temperature=.8,seed=4,max_tokens=8,rl_capture=True))
    rollout={'turns':[{'invocation_id':'p','messages':[],'target':'t5 t6','sampling':producer['x_natlang_rl_capture']},
                       {'invocation_id':'r','messages':[],'target':'x','sampling':reader['x_natlang_rl_capture']}],
        'execution_graph':[{'node':'p#turn1','kind':'model_turn','call_id':'p'},{'node':'r#turn1','kind':'model_turn','call_id':'r'},
            {'node':'text-write','kind':'block_write','turn':'p#turn1','block':ident,'producer':None,'source_kind':'typed-text-result',
             'format':'native-state','native_identity':written['source_capture']['policy'],'source_capture':written['source_capture'],
             'text_body_sha256':hashlib.sha256(b't5 t6').hexdigest(),'inputs':[{'node':'p#turn1','port':'result-source'}]},
            {'node':'read','kind':'block_read','turn':'r#turn1','block':ident,'inputs':[{'node':'text-write','block':ident}]}]}
    turns=whole_episode_turns(rollout)
    actors=capture_invocation_actors(turns,engine.native_identity)
    fetch=lambda key:engine.store.get_native_state(key).block
    replay=compile_replay(turns,identity=engine.native_identity,roles=engine.role_tokens,fetch_block=fetch,invocation_actors=actors)
    def execute(bank):
        logps,behavior=replay_logps(engine.shared_model,replay)
        torch.testing.assert_close(logps.detach(),behavior,rtol=2e-5,atol=3e-6)
    run_invocation_actors(engine,list(actors['invocations']),{name:entries for name in actors['invocations']},execute)
    forged=copy.deepcopy(turns); forged[0]['text_result_writes'][0]['source_capture'].pop('adapter_binding')
    with pytest.raises(ValueError,match='actual adapter binding'):
        capture_invocation_actors(forged,engine.native_identity)


def test_multi_stage_text_result_chain_replays_with_end_to_end_gradients(tmp_path, monkeypatch):
    """Multi-stage chain (Producer A -> Neuralese<A> -> Producer B -> Neuralese<B> -> Consumer C):
    Producer B's write-text runs in its producing context which imported state A as a native_state segment.
    Verify logical payload_start/payload_stop, exact replay_logps parity, and non-zero gradients from Consumer C
    all the way back through Producer B's write node AND Producer A's write node."""
    from test_native_serving_adapters import source, CHECKPOINT_SCHEMA, load_native_model, model_state, load_native_engine
    from transformers import AutoConfig, AutoModelForCausalLM
    dtype = source(tmp_path / 'base', 'lfm')
    # 3-layer LFM (conv -> attention -> attention) so attention layer 1 attends to state A and feeds layer 2 K/V of state B.
    cfg = AutoConfig.from_pretrained(tmp_path / 'base')
    cfg.num_hidden_layers = 3
    cfg.layer_types = ['conv', 'full_attention', 'full_attention']
    torch.manual_seed(7)
    AutoModelForCausalLM.from_config(cfg).to(dtype).save_pretrained(tmp_path / 'base')
    model, _, _, config = load_native_model(tmp_path / 'base', device='cpu', dtype=dtype, rank=4)
    checkpoint = tmp_path / 'native.pt'
    torch.save({'schema': CHECKPOINT_SCHEMA, 'model_config': config, **model_state(model)}, checkpoint)
    engine = load_native_engine(str(checkpoint), device='cpu', dtype=dtype)
    model = engine.shared_model
    with torch.no_grad():
        model.adapter.up.weight.normal_(std=.01)
    model.adapter.up.weight.requires_grad_(True)
    roles = engine.role_tokens
    selected = iter([7, 2])
    def choose(seq):
        token = next(selected)
        return token, float(seq.logits[0].float().div(seq.request.temperature).log_softmax(-1)[token])
    monkeypatch.setattr(engine, '_native_token', choose)

    # Stage 1: Producer A runs and writes state_A in context
    prod_a = engine.generate(GenerationRequest(
        messages=[{'role': 'user', 'content': 't4 t5'}], temperature=.8, seed=11, max_tokens=8, rl_capture=True))
    res_a = engine.native_write_text('t5 t6', value_type='Neuralese<string>')
    id_a = res_a['id']
    block_a = engine.store.get_native_state(id_a).block

    # Stage 2: Producer B imports state_A and writes state_B in its producing context (prompt_segments contains native_state!)
    selected = iter([8, 2])
    prod_b = engine.generate(GenerationRequest(
        messages=[{'role': 'user', 'content': [
            {'type': 'native_state', 'id': id_a, 'source_occurrence': 'w_a'},
            {'type': 'text', 'text': ' t9'},
        ]}], temperature=.8, seed=12, max_tokens=8, rl_capture=True))
    bc = prod_b['x_natlang_rl_capture']
    assert any(s.get('kind') == 'native_state' and s.get('id') == id_a for s in bc['prompt'])
    res_b = engine.native_write_text(
        't7 t8', value_type='Neuralese<string>',
        context={'prompt_segments': bc['prompt'],
                 'reply_token_ids': [item['token_id'] for item in bc['generated_inputs']]})
    id_b = res_b['id']
    sc_b = res_b['source_capture']
    # Verify logical coordinates: payload_start counts imported state_A rows!
    own_before_payload = sum(len(s['token_ids']) for s in sc_b['segments'][:3] if s['kind'] == 'tokens')
    assert any(s['kind'] == 'native_state' and s['id'] == id_a and s['token_count'] == len(block_a.token_ids)
               for s in sc_b['segments'])
    assert sc_b['payload_start'] == own_before_payload + len(block_a.token_ids)
    assert sc_b['payload_stop'] == sc_b['payload_start'] + len(engine.store.get_native_state(id_b).block.token_ids)

    # Stage 3: Consumer C imports state_B
    selected = iter([7, 2])
    cons_c = engine.generate(GenerationRequest(
        messages=[{'role': 'user', 'content': [
            {'type': 'native_state', 'id': id_b, 'source_occurrence': 'w_b'},
            {'type': 'text', 'text': ' t10'},
        ]}], temperature=.8, seed=13, max_tokens=8, rl_capture=True))
    ac, cc = prod_a['x_natlang_rl_capture'], cons_c['x_natlang_rl_capture']

    rollout = {
        'turns': [
            {'invocation_id': 'prod_a', 'messages': [], 'target': 't5 t6', 'sampling': ac},
            {'invocation_id': 'prod_b', 'messages': [], 'target': 't7 t8', 'sampling': bc},
            {'invocation_id': 'cons_c', 'messages': [], 'target': 'done', 'sampling': cc},
        ],
        'execution_graph': [
            {'node': 'prod_a#turn1', 'kind': 'model_turn', 'call_id': 'prod_a'},
            {'node': 'prod_b#turn1', 'kind': 'model_turn', 'call_id': 'prod_b'},
            {'node': 'cons_c#turn1', 'kind': 'model_turn', 'call_id': 'cons_c'},
            {'node': 'w_a', 'kind': 'block_write', 'turn': 'prod_a#turn1', 'block': id_a, 'producer': None,
             'source_kind': 'typed-text-result', 'format': 'native-state', 'source_capture': res_a['source_capture'],
             'native_identity': engine.native_identity,
             'text_body_sha256': hashlib.sha256(b't5 t6').hexdigest(),
             'inputs': [{'node': 'prod_a#turn1', 'port': 'result-source'}]},
            {'node': 'r_ab', 'kind': 'block_read', 'turn': 'prod_b#turn1', 'block': id_a,
             'inputs': [{'node': 'w_a', 'block': id_a}]},
            {'node': 'w_b', 'kind': 'block_write', 'turn': 'prod_b#turn1', 'block': id_b, 'producer': None,
             'source_kind': 'typed-text-result', 'format': 'native-state', 'source_capture': sc_b,
             'native_identity': engine.native_identity,
             'text_body_sha256': hashlib.sha256(b't7 t8').hexdigest(),
             'inputs': [{'node': 'prod_b#turn1', 'port': 'result-source'}]},
            {'node': 'r_bc', 'kind': 'block_read', 'turn': 'cons_c#turn1', 'block': id_b,
             'inputs': [{'node': 'w_b', 'block': id_b}]},
        ],
    }
    turns = whole_episode_turns(rollout)
    fetch = lambda key: engine.store.get_native_state(key).block
    replay = compile_replay(turns, identity=engine.native_identity, roles=roles, fetch_block=fetch)
    names = [n.name for n in replay.plan.invocations]
    assert names == ['prod_a#turn1', 'w_a', 'prod_b#turn1', 'w_b', 'cons_c#turn1']
    wb_node = next(n for n in replay.plan.invocations if n.name == 'w_b')
    assert len(wb_node.imports) == 1 and wb_node.imports[0].source == 'w_a'

    def execute():
        values, behavior = replay_logps(model, replay)
        torch.testing.assert_close(values.detach(), behavior, rtol=2e-5, atol=2e-6)
        ids = torch.tensor([[token for n in replay.plan.invocations for token in n.token_ids]],
                           device=next(model.parameters()).device)
        embeddings = model.embed(ids).detach().requires_grad_(True)
        out = model(replay.plan, embeddings=embeddings)
        offsets = {n.name: off for n, off in zip(replay.plan.invocations, replay.plan.offsets)}
        lengths = {n.name: len(n.token_ids) for n in replay.plan.invocations}
        c_off = offsets['cons_c#turn1']
        grad = torch.autograd.grad(out['h_final'][:, c_off:].float().square().mean(), embeddings)[0]
        # Consumer C loss backpropagates through BOTH w_b AND w_a!
        wb_off, wa_off = offsets['w_b'], offsets['w_a']
        assert grad[:, wb_off:wb_off + lengths['w_b']].norm() > 0
        assert grad[:, wa_off:wa_off + lengths['w_a']].norm() > 0
    run_native(engine, execute)


def test_compacted_view_producer_replays_through_native_replay(tmp_path, monkeypatch):
    """Compacted-view producer (#operator-1 external/operator state -> Producer -> Neuralese<T> -> Consumer):
    Producer imports a compacted capture state, writes a typed result in context, and Consumer reads it."""
    engine = engine_fixture(tmp_path, 'lfm')
    model = engine.shared_model
    roles = engine.role_tokens
    # External / compacted view state (e.g. from #operator-1 compaction)
    compacted = engine.native_capture([4, 5, 6], [7, 8, sorted(engine.stop_ids)[0]], value_type='Neuralese<string>')
    view_id = compacted['id']

    selected = iter([8, 2])
    def choose(seq):
        token = next(selected)
        return token, float(seq.logits[0].float().div(seq.request.temperature).log_softmax(-1)[token])
    monkeypatch.setattr(engine, '_native_token', choose)

    prod = engine.generate(GenerationRequest(
        messages=[{'role': 'user', 'content': [
            {'type': 'native_state', 'id': view_id, 'source_occurrence': 'op#1'},
            {'type': 'text', 'text': ' t9'},
        ]}], temperature=.8, seed=21, max_tokens=8, rl_capture=True))
    pc = prod['x_natlang_rl_capture']
    written = engine.native_write_text(
        't5 t6', value_type='Neuralese<string>',
        context={'prompt_segments': pc['prompt'],
                 'reply_token_ids': [item['token_id'] for item in pc['generated_inputs']]})
    res_id = written['id']

    selected = iter([7, 2])
    cons = engine.generate(GenerationRequest(
        messages=[{'role': 'user', 'content': [
            {'type': 'native_state', 'id': res_id, 'source_occurrence': 'w_res'},
            {'type': 'text', 'text': ' t10'},
        ]}], temperature=.8, seed=22, max_tokens=8, rl_capture=True))
    cc = cons['x_natlang_rl_capture']

    rollout = {
        'turns': [
            {'invocation_id': 'prod', 'messages': [], 'target': 't5 t6', 'sampling': pc},
            {'invocation_id': 'cons', 'messages': [], 'target': 'done', 'sampling': cc},
        ],
        'execution_graph': [
            {'node': 'prod#turn1', 'kind': 'model_turn', 'call_id': 'prod'},
            {'node': 'cons#turn1', 'kind': 'model_turn', 'call_id': 'cons'},
            {'node': 'r_view', 'kind': 'block_read', 'turn': 'prod#turn1', 'block': view_id,
             'inputs': [{'node': 'op#1', 'block': view_id}]},
            {'node': 'w_res', 'kind': 'block_write', 'turn': 'prod#turn1', 'block': res_id, 'producer': None,
             'source_kind': 'typed-text-result', 'format': 'native-state', 'source_capture': written['source_capture'],
             'native_identity': engine.native_identity,
             'text_body_sha256': hashlib.sha256(b't5 t6').hexdigest(),
             'inputs': [{'node': 'prod#turn1', 'port': 'result-source'}]},
            {'node': 'r_res', 'kind': 'block_read', 'turn': 'cons#turn1', 'block': res_id,
             'inputs': [{'node': 'w_res', 'block': res_id}]},
        ],
    }
    turns = whole_episode_turns(rollout)
    fetch = lambda key: engine.store.get_native_state(key).block
    replay = compile_replay(turns, identity=engine.native_identity, roles=roles, fetch_block=fetch)
    assert [n.name for n in replay.plan.invocations] == ['prod#turn1', 'w_res', 'cons#turn1']
    w_res = next(n for n in replay.plan.invocations if n.name == 'w_res')
    assert len(w_res.imports) == 1 and w_res.imports[0].source == f'external-{view_id}'

    def execute():
        values, behavior = replay_logps(model, replay)
        torch.testing.assert_close(values.detach(), behavior, rtol=2e-5, atol=2e-6)
    run_native(engine, execute)
