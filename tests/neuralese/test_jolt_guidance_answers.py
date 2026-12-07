"""JOLT+ guidance never carries the answer, and a guided success that leaks its guidance never trains in student form
(rl/privileged_context.py case_facts answers, rl/jolt.py guidance_leak; DECISIONS 2026-11-18)."""
import json

from natlang_neuralese.rl.jolt import guidance_controls, guidance_leak, guidance_texts
from natlang_neuralese.rl.privileged_context import answer_leaves, carries, case_facts
from test_jolt_privileged_context import custody, train_case


def test_reference_facts_withhold_the_returned_value_by_default_and_show_opts_out():
    case = train_case(semantics={**train_case()['semantics'], 'expected': 27})
    case['curriculum']['reference']['root'][-1][1]['value'] = 27
    case['curriculum']['decisive'] = ['the total is 27', 'count rows in A1']
    _, facts = case_facts(case, custody=custody())
    reference = next(f for f in facts if f.kind == 'reference_solution')
    assert '27' not in reference.text and 'return_result with the result the steps above computed' in reference.text
    assert 'count(a1)' in reference.text                                   # the procedure stays
    decisive = [f.text for f in facts if f.kind == 'decisive']
    assert decisive == ['Decisive evidence: count rows in A1']             # a procedure fact holding the answer is out
    assert any(f.kind == 'expected_result' for f in facts)                 # answer kinds stay facts (teachers never get them)
    _, shown = case_facts(case, custody=custody(), answers='show')
    assert '27' in next(f for f in shown if f.kind == 'reference_solution').text


def test_answer_leaves_and_carries_read_numbers_and_words_as_hintcheck_does():
    case = train_case(semantics={**train_case()['semantics'], 'expected': {'verdict': 'fail', 'n': 1, 'total': 12.5}})
    assert answer_leaves(case) == ['12.5', '2', '5', 'fail']               # reference/child values too; 1 is too common
    assert carries('Return fail.', ['fail']) == ['fail']
    assert carries('a failure mode', ['fail']) == []
    assert carries('1. read A1\n2. add the rows', ['2']) == []             # list markers and identifiers are not numbers
    assert carries('the sum is 12.50', ['12.5']) == ['12.5']


def test_teacher_controls_name_the_withheld_values():
    controls = guidance_controls({}, role='teacher', custody_receipt={}, facts=[], withheld=['fail'])
    assert controls['x_natlang_guidance']['withheld'] == ['fail']
    assert 'withheld' not in guidance_controls({}, role='teacher', custody_receipt={}, facts=[])['x_natlang_guidance']


def writer_turn(value):
    return {'messages': [], 'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
        {'status': 'success', 'value': value})}}]}, 'sampling': {'guidance_policy': {'function': 'writeGuidance'}}}


def consumer_turn(reasoning, content='', prompt='Judge the claim from evidence.json.'):
    return {'messages': [{'role': 'user', 'content': prompt}],
            'target': {'reasoning_content': reasoning, 'content': content,
                       'tool_calls': [{'function': {'name': 'eval', 'arguments': '{"code":"readEvidenceFile()"}'}}]},
            'sampling': {'prompt': [{'kind': 'tokens', 'token_ids': [1, 2]},
                                    {'kind': 'tokens', 'token_ids': [7, 8, 9], 'privileged': True}]}}


GUIDE = 'Open evidence.json first, then compare each cohort separately before you decide the verdict.'


def test_a_reply_that_quotes_or_names_its_removed_guidance_does_not_train():
    clean = {'turns': [writer_turn(GUIDE), consumer_turn('I will read the evidence file and compare cohorts.')]}
    assert guidance_leak(clean) == []
    quoted = {'turns': [writer_turn(GUIDE), consumer_turn('So: compare each cohort separately before you decide.')]}
    assert guidance_leak(quoted) == ['quoted']
    named = {'turns': [writer_turn(GUIDE), consumer_turn('The guidance mentions cohorts.')]}
    assert guidance_leak(named) == ['named']
    # words the visible prompt itself uses are no quote and no naming
    own = {'turns': [writer_turn(GUIDE), consumer_turn('Per the guidance section: compare each cohort separately before you decide.',
                                                       prompt='Guidance section: compare each cohort separately before you decide.')]}
    assert guidance_leak(own) == []
    # tool-call code that follows the procedure is the point of a hint
    assert guidance_leak({'turns': [writer_turn('Call readEvidenceFile() then compare cohorts one by one carefully.'),
                                    consumer_turn('Reading now.')]}) == []


def test_guidance_that_carried_the_answer_does_not_train_unless_the_prompt_shows_it():
    leaky = {'turns': [writer_turn('Correct result: fail. Check the draft.'), consumer_turn('Checking the draft.')]}
    assert guidance_leak(leaky, answers=['fail']) == ['answer']
    shown = {'turns': [writer_turn('Decide pass or fail from the draft.'),
                       consumer_turn('Checking the draft.', prompt='Return pass or fail.')]}
    assert guidance_leak(shown, answers=['fail']) == []


def test_text_fallback_guidance_is_read_from_the_privileged_tokens():
    row = {'turns': [consumer_turn('so compare each cohort separately before you decide now')]}
    assert guidance_texts(row) == []
    decode = {(7, 8, 9): GUIDE}.get
    assert guidance_texts(row, decode=lambda ids: decode(tuple(ids))) == [GUIDE]
    assert guidance_leak(row, decode=lambda ids: decode(tuple(ids))) == ['quoted']


def test_guidance_texts_ignores_rejected_drafts_selection_and_operator_turns():
    rejected_draft = 'Draft that leaks the withheld result seven and must never be harvested.'
    accepted_text = 'Check the ledger entries and compute the sum from its rows.'
    select_turn = {
        'invocation_id': 'run-1/sel',
        'messages': [],
        'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
            {'status': 'success', 'value': ['reference_solution:0']})}}]},
        'sampling': {'guidance_policy': {'function': 'selectGuidanceFacts', 'sha256': 's'}},
    }
    op_turn = {
        'invocation_id': 'run-1/w1#operator-1',
        'messages': [],
        'target': {'content': 'Compacted summary of consumer argument with five repeated words here.'},
        'sampling': {'guidance_policy': {'function': 'writeGuidance', 'sha256': 'w'}},
    }
    draft_turn = {
        'invocation_id': 'run-1/w1',
        'graph_turn': 'run-1/w1#turn1',
        'messages': [{'role': 'user', 'content': 'write guidance'}],
        'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
            {'status': 'success', 'value': rejected_draft})}}]},
        'sampling': {'guidance_policy': {'function': 'writeGuidance', 'sha256': 'w'}},
    }
    accepted_turn = {
        'invocation_id': 'run-1/w1',
        'graph_turn': 'run-1/w1#turn2',
        'messages': [{'role': 'tool', 'content': 'return: hint-rejected: The guidance gives 1 value.'}],
        'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
            {'status': 'success', 'value': accepted_text})}}]},
        'sampling': {'guidance_policy': {'function': 'writeGuidance', 'sha256': 'w'}},
    }
    failed_writer = {
        'invocation_id': 'run-1/w2',
        'graph_turn': 'run-1/w2#turn1',
        'messages': [],
        'target': {'tool_calls': [{'function': {'name': 'return_result', 'arguments': json.dumps(
            {'status': 'failed', 'reason': 'cannot write', 'value': 'never delivered'})}}]},
        'sampling': {'guidance_policy': {'function': 'writeGuidance', 'sha256': 'w'}},
    }
    consumer = {
        'invocation_id': 'run-1',
        'messages': [{'role': 'user', 'content': 'Sum the ledger.'}],
        'target': {'reasoning_content': 'Draft that leaks the withheld result seven and must never be harvested.'},
        'sampling': {
            'privileged': {'mode': 'import', 'state': {'id': 'nzs1_ok', 'source_occurrence': 'run-1#node2'}},
            'prompt': [{'kind': 'tokens', 'token_ids': [1, 2]}, {'kind': 'tokens', 'token_ids': [7, 8], 'privileged': True}],
        },
    }
    row_with_graph = {
        'turns': [select_turn, op_turn, draft_turn, accepted_turn, failed_writer, consumer],
        'execution_graph': [
            {'kind': 'block_write', 'node': 'run-1#node2', 'block': 'nzs1_ok', 'turn': 'run-1/w1#turn2'},
        ],
    }
    assert guidance_texts(row_with_graph) == [accepted_text]
    assert guidance_leak(row_with_graph) == []

    # Without execution_graph, multi-turn same invocation_id still keeps only the final accepted turn.
    row_no_graph = {'turns': [select_turn, op_turn, draft_turn, accepted_turn, failed_writer, consumer]}
    assert guidance_texts(row_no_graph) == [accepted_text]
    assert guidance_leak(row_no_graph) == []

    # When every consumer fell back to text mode, NO writer drafts are harvested (only decoded text fallback).
    text_consumer = {
        **consumer,
        'sampling': {
            'privileged': {'mode': 'text', 'fallback': 'writeGuidance failed'},
            'prompt': [{'kind': 'tokens', 'token_ids': [1, 2]}, {'kind': 'tokens', 'token_ids': [9, 10], 'privileged': True}],
        },
    }
    row_fallback = {'turns': [draft_turn, text_consumer]}
    assert guidance_texts(row_fallback) == []
    assert guidance_texts(row_fallback, decode=lambda ids: 'fallback reference text' if ids == [9, 10] else '') == [
        'fallback reference text'
    ]


def test_guidance_leak_subtracts_episode_wide_visible_text_and_type_annotations():
    guide = ('Read question="What is the question in the above data?" and clamp with '
             'Math.min(eur, household_cap - so_far) before returning.')
    root_turn = {
        'invocation_id': 'run-1',
        'messages': [
            {'role': 'user', 'content': 'Compute the capped household total.'},
            {'role': 'tool', 'content': 'const question: string = "What is the question in the above data?";'},
            {'role': 'assistant', 'content': '', 'tool_calls': [
                {'function': {'name': 'eval', 'arguments': '{"code":"const capped = Math.min(eur, household_cap - so_far);"}'}}
            ]},
        ],
        'target': {'reasoning_content': 'The prompt asks question="What is the question in the above data?"'},
        'sampling': {'prompt': [{'kind': 'tokens', 'token_ids': [1, 2]}]},
    }
    child_turn = {
        'invocation_id': 'run-1/child',
        'messages': [{'role': 'user', 'content': 'Evaluate the cap for one row.'}],
        'target': {'reasoning_content': 'Compute Math.min(eur, household_cap - so_far) for this row.'},
        'sampling': {'prompt': [{'kind': 'tokens', 'token_ids': [3, 4]}]},
    }
    row = {'turns': [writer_turn(guide), root_turn, child_turn]}
    assert guidance_leak(row) == []

    # A genuine unseen 5-gram quote from guidance is still caught.
    leaky_guide = 'Always sort the rows chronologically by settlement timestamp before grouping.'
    leaky_child = {
        **child_turn,
        'target': {'reasoning_content': 'We should sort the rows chronologically by settlement timestamp first.'},
    }
    assert guidance_leak({'turns': [writer_turn(leaky_guide), root_turn, leaky_child]}) == ['quoted']
