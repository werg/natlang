import torch

from natlang_neuralese.compiler.call_query import experience_query_text
from natlang_neuralese.rl.task_rollouts import rollout_turns


def test_captured_call_entry_query_survives_rollout_conversion():
    query = 'inspect: Check record\nArgs: x="X"\nContext: chain=root\nPrior error: E32'
    result = {
        'outcome': {'invocation_ledger': [{'invocation_id': 'a', 'experience_query': query}]},
        'trajectory': [{'phase': 'action', 'invocation_id': 'a', 'context': [], 'assistant': {'content': 'answer'}}],
    }
    turn, = rollout_turns(result)
    assert experience_query_text(turn, header='static') == query


def test_archived_calls_only_recover_host_opening_arguments():
    header = 'You are inside this call: inspect(x: string): string\n\nInstructions:\nCheck record'
    messages = [
        {'role': 'user', 'content': header},
        {'role': 'assistant', 'tool_calls': [{'id': 'scope_0'}]},
        {'role': 'tool', 'tool_call_id': 'scope_0', 'content': 'x: string = "X"\nDeclared x for the rest of this call.'},
        {'role': 'tool', 'content': 'later answer = SECRET'},
    ]
    assert experience_query_text({'messages': messages}, header=header) == 'inspect: Check record\nArgs: x="X"'
    messages[2]['content'] = 'x: string = \nalpha\nbeta\nDeclared x for the rest of this call.'
    assert experience_query_text({'messages': messages}, header=header).endswith('Args: x=alpha beta')
    assert experience_query_text({'messages': messages[:1] + messages[3:]}, header=header) == 'inspect: Check record'


def test_native_projector_taps_change_with_call_query(tmp_path):
    from test_t3_full_loop import _tiny_lfm3_engine
    from natlang_neuralese.compiler.compiled_site import init_block_values
    from natlang_neuralese.compiler.native_query import call_query_block

    engine = _tiny_lfm3_engine(tmp_path)
    left = init_block_values(call_query_block(engine, 'Inspect\nArgs: x= t5'))
    right = init_block_values(call_query_block(engine, 'Inspect\nArgs: x= t7'))
    assert any(not torch.equal(left[key].mean(0), right[key].mean(0)) for key in left)
