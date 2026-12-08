"""Whole-graph policy admission permits ordinary episodes and preserves writers."""
import copy
import pytest
from natlang_neuralese.rl.episode_graph import validate_model_turn_coverage,validate_rollout_graph,rollout_turn_names


def attach_execution_graph(episodes):
    """Test traces derived from actual tiny-actor captures, not training data."""
    for episode in episodes:
        turns=episode['turns'];names=rollout_turn_names(turns)
        events=[{'node':name,'kind':'model_turn','call_id':turn.get('invocation_id')}
                for name,turn in zip(names,turns)]
        writers={}
        for name,turn in zip(names,turns):
            for index,write in enumerate((turn.get('sampling') or {}).get('writes',[])):
                block=write['state_id'];node=name+f':write:{index}'
                if block in writers:raise ValueError('test fixture needs explicit repeated-writer occurrence evidence')
                writers[block]=node
                events.append({'node':node,'kind':'block_write','turn':name,'block':block})
        for name,turn in zip(names,turns):
            for index,part in enumerate((turn.get('sampling') or {}).get('prompt',[])):
                if part.get('kind')!='native_state':continue
                block=part['id'];events.append({'node':name+f':read:{index}','kind':'block_read',
                    'turn':name,'block':block,'inputs':[{'node':writers.get(block,'external'),'block':block}]})
        episode['execution_graph']=events
    return episodes


def test_ordinary_complete_execution_needs_no_neuralese_or_minimum_nodes():
    assert validate_model_turn_coverage(['one'],[])=={}
    events=[{'node':'one','kind':'model_turn'}]
    assert set(validate_model_turn_coverage(['one'],events))=={'one'}
    validate_rollout_graph({'turns':[{'invocation_id':'one','sampling':{'prompt':[], 'writes':[]}}]})


@pytest.mark.parametrize('identity',[None,'',17,{'invented':'call'}])
def test_missing_invocation_identity_is_not_replaced_with_a_fabricated_namespace(identity):
    with pytest.raises(ValueError,match='actual nonempty invocation identity'):
        rollout_turn_names([{'invocation_id':identity}])


def graph():
    return [{'node':'producer','kind':'model_turn'},{'node':'consumer','kind':'model_turn'},
        {'node':'write','kind':'block_write','turn':'producer','block':'state'},
        {'node':'read','kind':'block_read','turn':'consumer','block':'state',
         'inputs':[{'node':'write','block':'state'}]}]


def test_missing_captured_producer_cannot_be_reclassified_as_external():
    with pytest.raises(ValueError,match='model-turn inventory'):
        validate_model_turn_coverage(['consumer'],graph())
    assert len(validate_model_turn_coverage(['producer','consumer'],graph()))==4


def test_even_unused_ordinary_or_forced_turns_are_part_of_the_episode():
    events=graph()+[{'node':'ordinary','kind':'model_turn'}]
    with pytest.raises(ValueError,match='model-turn inventory'):
        validate_model_turn_coverage(['producer','consumer'],events)


def test_real_external_inputs_remain_valid_without_a_local_producer():
    events=graph()[1:2]+graph()[3:]
    events[1]['inputs'][0]['node']='older-global-writer'
    assert len(validate_model_turn_coverage(['consumer'],events))==2


@pytest.mark.parametrize('change',['writer-block','writer-turn','duplicate','two-sources'])
def test_bad_internal_occurrences_reject(change):
    events=copy.deepcopy(graph())
    if change=='writer-block':events[2]['block']='different-state'
    if change=='writer-turn':events[2]['turn']='missing'
    if change=='duplicate':events.append(events[0])
    if change=='two-sources':events[3]['inputs'].append({'node':'external','block':'state'})
    with pytest.raises(ValueError):validate_model_turn_coverage(['producer','consumer'],events)


def test_neuralese_sampling_requires_the_actual_graph_not_just_detached_cache_bytes():
    with pytest.raises(ValueError,match='actual complete execution graph'):
        validate_rollout_graph({'turns':[{'invocation_id':'consumer','sampling':{
            'prompt':[{'kind':'native_state','id':'state'}]}}]})


@pytest.mark.parametrize('change',['missing-write','changed-read','duplicate-write','duplicate-read'])
def test_graph_events_must_match_actual_state_capture_inventories(change):
    turns=[{'invocation_id':'producer','sampling':{'writes':[{'state_id':'state'}]}},
           {'invocation_id':'consumer','sampling':{'prompt':[{'kind':'native_state','id':'state'}]}}]
    episode=attach_execution_graph([{'turns':turns}])[0]
    if change=='missing-write':turns[0]['sampling']['writes']=[]
    if change=='changed-read':turns[1]['sampling']['prompt'][0]['id']='decoded-different-state'
    if change=='duplicate-write':turns[0]['sampling']['writes']*=2
    if change=='duplicate-read':turns[1]['sampling']['prompt']*=2
    with pytest.raises(ValueError,match='whole-episode'):
        validate_rollout_graph(episode)


def test_explicit_external_same_content_is_not_aliased_to_unrelated_local_writer():
    from test_native_rl_replay import actor_rollout
    from natlang_neuralese.rl.episode_graph import whole_episode_turns
    from natlang_neuralese.rl.native_replay import compile_replay
    _,roles,identity,_,block,actual=actor_rollout('lfm')
    turns=[{'invocation_id':turn['graph_turn'],'messages':[],'target':{},'sampling':turn['sampling']}
           for turn in actual]
    episode=attach_execution_graph([{'turns':turns}])[0]
    for event in episode['execution_graph']:
        if event['kind']=='block_read':event['inputs'][0]['node']='older-outside-episode-writer'
    replay=compile_replay(whole_episode_turns(episode),identity=identity,roles=roles,fetch_block=lambda _:block)
    assert len(replay.plan.invocations)==2
    consumer=next(node for node in replay.plan.invocations if node.name.startswith('consumer'))
    assert consumer.imports[0].source in replay.external_blocks


def test_runtime_primed_writes_validate_while_ordinary_blank_turn_writes_still_reject():
    from natlang_neuralese.rl.episode_graph import is_runtime_primed_write
    source_capture = {'segments': [{'kind': 'tokens', 'token_ids': [1, 2, 3]}], 'payload_start': 1, 'payload_stop': 2}
    for source_kind in ('soft-instruction', 'typed-text-argument'):
        write = {'node': f'{source_kind}#4', 'kind': 'block_write', 'turn': '', 'block': 'primed-state',
                 'source_kind': source_kind, 'source_capture': source_capture, 'inputs': []}
        assert is_runtime_primed_write(write) is True
        events = [
            {'node': 'consumer#turn1', 'kind': 'model_turn', 'call_id': 'consumer'},
            write,
            {'node': 'consumer#5', 'kind': 'block_read', 'turn': 'consumer#turn1', 'block': 'primed-state',
             'inputs': [{'node': write['node'], 'block': 'primed-state'}]},
        ]
        nodes = validate_model_turn_coverage(['consumer#turn1'], events)
        assert write['node'] in nodes

    # Missing source_capture, non-empty unknown turn, or ordinary block_write with turn == '' must still fail closed.
    bad_writes = [
        {'node': 'w1', 'kind': 'block_write', 'turn': '', 'block': 's', 'source_kind': 'soft-instruction'},
        {'node': 'w2', 'kind': 'block_write', 'turn': '', 'block': 's', 'source_kind': 'typed-text-result',
         'source_capture': source_capture},
        {'node': 'w3', 'kind': 'block_write', 'turn': '', 'block': 's'},
        {'node': 'w4', 'kind': 'block_write', 'turn': 'ghost#turn1', 'block': 's', 'source_kind': 'soft-instruction',
         'source_capture': source_capture},
    ]
    for bad in bad_writes:
        assert is_runtime_primed_write(bad) is False
        events = [{'node': 'consumer#turn1', 'kind': 'model_turn'}, bad]
        with pytest.raises(ValueError, match='captured producer/consumer turn'):
            validate_model_turn_coverage(['consumer#turn1'], events)

    # A block_read with turn == '' is never valid even if it references a runtime-primed write.
    primed = {'node': 'soft#4', 'kind': 'block_write', 'turn': '', 'block': 's',
              'source_kind': 'soft-instruction', 'source_capture': source_capture, 'inputs': []}
    bad_read = {'node': 'r1', 'kind': 'block_read', 'turn': '', 'block': 's',
                'inputs': [{'node': 'soft#4', 'block': 's'}]}
    with pytest.raises(ValueError, match='captured producer/consumer turn'):
        validate_model_turn_coverage(['consumer#turn1'],
                                     [{'node': 'consumer#turn1', 'kind': 'model_turn'}, primed, bad_read])


def test_whole_episode_turns_and_native_replay_handle_runtime_primed_soft_instruction():
    from test_native_rl_replay import actor_rollout
    from natlang_neuralese.rl.episode_graph import whole_episode_turns
    from natlang_neuralese.rl.native_replay import compile_replay
    _, roles, identity, _, block, actual = actor_rollout('lfm')
    # Take the consumer turn (the one importing native_state) and bind its read to a runtime-primed soft-instruction block_write.
    consumer_turn = copy.deepcopy(next(
        t for t in actual if any(p.get('kind') == 'native_state' for p in (t.get('sampling') or {}).get('prompt', []))
    ))
    state_id = next(p['id'] for p in consumer_turn['sampling']['prompt'] if p.get('kind') == 'native_state')
    primed_node = 'consumer#4'
    for part in consumer_turn['sampling']['prompt']:
        if part.get('kind') == 'native_state':
            part['source_occurrence'] = primed_node
    episode = {
        'turns': [{'invocation_id': 'consumer', 'messages': [], 'target': {}, 'sampling': consumer_turn['sampling']}],
        'execution_graph': [
            {'node': 'consumer#turn1', 'kind': 'model_turn', 'call_id': 'consumer', 'inputs': []},
            {'node': primed_node, 'kind': 'block_write', 'call_id': 'consumer', 'turn': '', 'block': state_id,
             'producer': 'soft-instruction', 'source_kind': 'soft-instruction', 'source': 'soft-instruction',
             'format': 'native-state',
             'source_capture': {'segments': [{'kind': 'tokens', 'token_ids': [1, 2, 3]}],
                                'payload_start': 1, 'payload_stop': 2},
             'inputs': []},
            {'node': 'consumer#5', 'kind': 'block_read', 'turn': 'consumer#turn1', 'block': state_id,
             'inputs': [{'node': primed_node, 'block': state_id}]},
        ],
    }
    turns = whole_episode_turns(episode)
    assert len(turns) == 1
    assert turns[0]['read_bindings'] == {}
    assert turns[0]['external_read_bindings'] == {state_id: primed_node}
    replay = compile_replay(turns, identity=identity, roles=roles, fetch_block=lambda _: block)
    assert len(replay.plan.invocations) == 1
    assert replay.plan.invocations[0].imports[0].source in replay.external_blocks
