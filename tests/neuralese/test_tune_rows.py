import json
from pathlib import Path

import pytest

from test_native_serving_adapters import engine_fixture

SNAPSHOTS = sorted(Path.home().glob('.cache/huggingface/hub/models--LiquidAI--LFM2.5-350M/snapshots/*/config.json'))
_needs_lfm = pytest.mark.skipif(not SNAPSHOTS, reason='needs the LiquidAI/LFM2.5-350M snapshot in the local HF cache')


def real_lfm(test):
    """Real LFM2.5-350M in float32 on the CPU: a multi-GB peak, so check-main runs these in the separate heavy process
    (a full run's suite process was killed in the soft-state build test, 2026-10-26)."""
    return pytest.mark.gpu_heavy(_needs_lfm(test))


def real_engine(tmp_path):
    """The real LFM2.5-350M with its own chat template (the fixture's toy template cannot render ChatML)."""
    import torch
    from natlang_neuralese.model.native_model import CHECKPOINT_SCHEMA, load_native_model, model_state
    from natlang_neuralese.serve import load_native_engine
    model, _, _, config = load_native_model(SNAPSHOTS[0].parent, device='cpu', dtype=torch.float32)
    checkpoint = tmp_path / 'native.pt'
    torch.save({'schema': CHECKPOINT_SCHEMA, 'model_config': config, **model_state(model)}, checkpoint)
    return load_native_engine(str(checkpoint), device='cpu', dtype=torch.float32), checkpoint

from natlang_neuralese.data.native_graph_schema import parse_graph
from natlang_neuralese.common.hashing import canonical_json_sha256_hex
from natlang_neuralese.tune import TuneMathError
from natlang_neuralese.tune.rows import lower_rows, turn_graph


def turn(**changes):
    row = {'schema': 'natlang.tune-turn/v1', 'root': 'r1', 'component': 'c1', 'partition': 'train', 'binding': 'b1',
           'definition': 'outer.nl', 'call': 'task-1/c2', 'turn': 1,
           'messages': [{'role': 'system', 'content': 'You run natlang functions.'}, {'role': 'user', 'content': 'Upper-case hi.'}],
           'tools': [{'type': 'function', 'function': {'name': 'eval', 'description': 'Run code.',
                                                       'parameters': {'type': 'object', 'properties': {'code': {'type': 'string'}}}}}],
           'reply': {'calls': [['eval', {'code': 'return "HI"'}]]}, 'teacher': 'teacher:test', 'source': 'real',
           'evidence': {'rootOracle': True, 'enclosingSuccess': True, 'callOutcome': 'done',
                        'actionPolicy': 'natlang.tune-action-outcome/2', 'actionDisposition': 'admissible', 'failedHistory': False,
                        'actionEvents': [{'toolCallId': 'call_0', 'name': 'eval', 'outcome': 'ok',
                                          'argumentsSha256': canonical_json_sha256_hex({'code': 'return "HI"'})}]}}
    row.update(changes)
    return row


def test_verified_decision_lowers_to_option_set_with_native_soft_state(tmp_path):
    from natlang_neuralese.tune.soft import soft_key
    engine = engine_fixture(tmp_path, 'lfm', service_template=True)
    state = engine.native_write_text('choose one')['id']
    row = turn(binding='bx',messages=[{'role':'system','content':'choose one'},{'role':'user','content':'t4'}],tools=[],
               reply={'text':'t7'},decision={'options':['t7','t8 t9'],'chosen':0},
               texts={'instructions':'choose one'},
               evidence={'rootOracle':True,'enclosingSuccess':True,'callOutcome':'done',
                         'actionPolicy':'natlang.tune-action-outcome/2','actionDisposition':'admissible',
                         'failedHistory':False,'actionEvents':[]})
    lowered = turn_graph(engine,row,prompt_weight=0.,soft={soft_key('bx','instructions',None):state})
    graph = lowered['graph']
    assert all(len(node['token_ids']) > graph['decisions'][0]['prompt_tokens'] for node in graph['nodes']), graph
    example = parse_graph(graph,tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
    assert len(example.decisions) == 1 and example.decisions[0].target == (1.,0.)
    assert len(graph['nodes']) == 2 and all(node['imports'] for node in graph['nodes'])
    assert not any(weight for node in graph['nodes'] for weight in node['target_weights'])
    from natlang_neuralese.tune.trainer import JointTrainer, Recipe
    from test_tune_trainer import manifest_for
    trainer = JointTrainer(engine, manifest_for(engine), [lowered], Recipe(steps=1,batch_rows=1))
    before = dict(trainer.state['node_artifacts'])
    update = trainer.step()
    assert update['updated_nodes'] and any(trainer.state['node_artifacts'][key] != value for key,value in before.items())


@real_lfm
def test_turn_renders_with_the_student_template_and_targets_only_the_reply(tmp_path):
    engine, _ = real_engine(tmp_path)
    lowered = turn_graph(engine, turn(), prompt_weight=.1)
    graph = lowered['graph']
    example = parse_graph(graph, tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
    weights = graph['nodes'][0]['target_weights']
    assert weights[0] == 0 and set(weights) == {0., .1, 1.}
    assert example.plan.token_count == len(graph['nodes'][0]['token_ids'])
    target = [token for token, weight in zip(graph['nodes'][0]['token_ids'], weights) if weight == 1.]
    assert 'eval' in engine.tokenizer.decode(target)
    assert lowered['binding'] == 'b1' and lowered['evidence_weight'] == 1. and lowered['occurrence'] == 'r1:task-1/c2:1'
    assert lower_rows(engine, [graph_row := lowered])[0] is graph_row  # already-lowered rows pass through
    masked_history = turn(evidence={**turn()['evidence'], 'failedHistory': True}, messages=turn()['messages'] + [
        {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'failed_call', 'type': 'function',
            'function': {'name': 'eval', 'arguments': '{"code":"return 0"}'}}]},
        {'role': 'tool', 'tool_call_id': 'failed_call', 'content': 'Rejected: wrong argument count.'}])
    masked = turn_graph(engine, masked_history, prompt_weight=.1)['graph']['nodes'][0]['target_weights']
    assert set(masked) == {0., 1.}, 'actual student-template prompt keeps failed history as context with zero loss weight'


def test_non_training_and_failed_roots_never_become_positive_rows(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    with pytest.raises(TuneMathError, match='training-partition'):
        turn_graph(engine, turn(partition='development'), prompt_weight=.1)
    with pytest.raises(TuneMathError, match='not a positive target'):
        turn_graph(engine, turn(evidence={'rootOracle': False, 'enclosingSuccess': False, 'callOutcome': 'failed',
            'actionPolicy': 'natlang.tune-action-outcome/2', 'actionDisposition': 'admissible', 'failedHistory': False,
            'actionEvents': [{'toolCallId': 'call_0', 'name': 'eval', 'outcome': 'ok',
                              'argumentsSha256': canonical_json_sha256_hex({'code': 'return "HI"'})}]}), prompt_weight=.1)
    from natlang_neuralese.tune.rows import evidence_weight
    assert evidence_weight(turn(evidence={'rootOracle': None, 'enclosingSuccess': True, 'callOutcome': 'done',
        'actionPolicy': 'natlang.tune-action-outcome/2', 'actionDisposition': 'admissible', 'failedHistory': False,
        'actionEvents': turn()['evidence']['actionEvents']})) == .5


def test_rejected_actions_never_become_targets(tmp_path):
    engine = engine_fixture(tmp_path, 'lfm')
    from natlang_neuralese.tune.rows import evidence_weight
    rejected = turn(evidence={'rootOracle': True, 'enclosingSuccess': True, 'callOutcome': 'done',
        'actionPolicy': 'natlang.tune-action-outcome/2', 'actionDisposition': 'rejected', 'failedHistory': False,
        'actionEvents': [{'toolCallId': 'call_0', 'name': 'eval', 'outcome': 'rejected',
                          'argumentsSha256': canonical_json_sha256_hex({'code': 'return "HI"'})}]})
    with pytest.raises(TuneMathError, match='rejected or unverified'):
        evidence_weight(rejected)
    with pytest.raises(TuneMathError, match='rejected or unverified'):
        turn_graph(engine, rejected, prompt_weight=.1)
    from natlang_neuralese.tune.rows import verify_action_evidence
    assert verify_action_evidence(turn(evidence={**turn()['evidence'], 'failedHistory': True})) == 'admissible'
    missing_history = turn(evidence={key: value for key, value in turn()['evidence'].items() if key != 'failedHistory'})
    with pytest.raises(TuneMathError, match='boolean failed-history'):
        verify_action_evidence(missing_history)
    done_action = turn(evidence={**turn()['evidence'], 'actionEvents': [
        {**turn()['evidence']['actionEvents'][0], 'outcome': 'done'}]})
    assert verify_action_evidence(done_action) == 'admissible', 'a completed native eval action uses the runtime status "done"'


def test_an_empty_reply_is_recognised_in_turns_and_messages(monkeypatch):
    # no text and no tool call: the only target would be an immediate end of turn at a full row's weight
    from natlang_neuralese.tune.rows import empty_reply, empty_reply_message, train_empty_replies
    empty = turn(reply={'text': ' ', 'calls': [], 'reasoning': 'thinking only'}, evidence={**turn()['evidence'], 'actionEvents': []})
    assert empty_reply(empty) and not empty_reply(turn()) and not empty_reply(turn(reply={'text': 'HI', 'calls': []}))
    assert not empty_reply({**empty, 'decision': {'options': ['a', 'b']}})   # a decision's choice is its target
    assert empty_reply_message({'role': 'assistant', 'content': [{'type': 'text', 'text': ''}]})
    assert not empty_reply_message({'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c'}]})
    assert not train_empty_replies()
    monkeypatch.setenv('NATLANG_TUNE_EMPTY_REPLIES', 'train')
    assert train_empty_replies()


@real_lfm
def test_build_trains_from_collected_turns(tmp_path):
    engine, checkpoint = real_engine(tmp_path)
    from natlang_neuralese.tune.build import main
    manifest = {'schema': 'natlang.adapters/v1', 'program': {'id': 'p', 'buildHash': 'h'},
                'base': {key: engine.native_identity[key] for key in ('architecture', 'checkpoint_sha256', 'embedding_weight_sha256', 'tokenizer_fingerprint')},
                'tree': [{'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None},
                         {'id': 'lambda:outer', 'level': 'lambda', 'path': 'outer.nl', 'parent': 'tree:'}],
                'bindings': [{'id': 'b1', 'component': 'outer', 'definitionId': 'outer.nl', 'contextId': None, 'origin': 'named',
                              'ancestry': ['tree:', 'lambda:outer'], 'semanticHash': 's'}],
                'artifacts': [], 'families': [], 'memberships': [], 'scales': {}, 'validatedReductions': [], 'fallback': 'base',
                'receipts': {}, 'digest': 'd'}
    rows = tmp_path / 'rows.jsonl'
    rows.write_text('\n'.join(json.dumps(turn(root=f'r{index}', turn=1)) for index in range(2)) + '\n')
    plan = tmp_path / 'plan.json'
    plan.write_text(json.dumps({'manifest': manifest, 'rows': str(rows), 'student': {'name': 'lfm', 'checkpoint': str(checkpoint)},
                                'recipe': {'steps': 1, 'batch_rows': 2, 'prompt_weight': 0}}))
    assert main(['--plan', str(plan), '--out', str(tmp_path / 'out')]) == 0
    result = json.loads((tmp_path / 'out' / 'result.json').read_text())
    assert {item['node'] for item in result['artifacts']} == {'tree:', 'lambda:outer'}
    assert result['receipt']['exposure']['rows_seen'] == 2
    assert result['receipt']['recipe']['prompt_weight'] == 0


@real_lfm
def test_distillation_export_lowers_training_turns_and_binds_hashes(tmp_path):
    from natlang_neuralese.common.hashing import sha256_file_hex
    from natlang_neuralese.tune import distill
    engine, checkpoint = real_engine(tmp_path)
    export = tmp_path / 'export'
    export.mkdir()
    (export / 'turns.jsonl').write_text(json.dumps(turn()) + '\n')
    (export / 'manifest.json').write_text(json.dumps({'turns': {'sha256': sha256_file_hex(export / 'turns.jsonl')}}))
    assert distill.main(['--export', str(export), '--checkpoint', str(checkpoint)]) == 0
    lowered = json.loads((export / 'lowered.json').read_text())
    graphs = [json.loads(line) for line in (export / 'native-graphs.jsonl').read_text().splitlines()]
    assert lowered['native_graphs']['rows'] == len(graphs) == 1
    assert lowered['native_graphs']['sha256'] == sha256_file_hex(export / 'native-graphs.jsonl')
    parse_graph(graphs[0], tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
    # Only training-split tune turns are accepted, and the manifest must bind the exact turns.
    (export / 'turns.jsonl').write_text(json.dumps(turn(partition='development')) + '\n')
    with pytest.raises(TuneMathError, match='does not match'):
        distill.main(['--export', str(export), '--checkpoint', str(checkpoint)])
    (export / 'manifest.json').write_text(json.dumps({'turns': {'sha256': sha256_file_hex(export / 'turns.jsonl')}}))
    with pytest.raises(TuneMathError, match='training-split'):
        distill.main(['--export', str(export), '--checkpoint', str(checkpoint)])


@real_lfm
def test_correction_rows_weight_only_the_teacher_continuation(tmp_path):
    engine, _ = real_engine(tmp_path)
    prefix = [{'role': 'system', 'content': 'You run natlang functions.'}, {'role': 'user', 'content': 'Upper-case hi.'},
              {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'call_0', 'type': 'function',
               'function': {'name': 'eval', 'arguments': json.dumps({'code': 'return "hi"'})}}]},
              {'role': 'tool', 'tool_call_id': 'call_0', 'content': 'checker: expected upper case'}]
    verification = {'studentRootOracle': False, 'rootOracle': True, 'prefix': 'observed-identical', 'replayedTurns': 1}
    correction = {'round': 1, 'kind': 'repair', 'boundary': {'index': 1, 'call': 'task-1/c1', 'turn': 2},
                  'student': {'checkpointSha256': 'c' * 64, 'release': 'r' * 64, 'actor': 'student', 'stack': None},
                  'teacher': 'teacher:test', 'call': 'task-1/c1', 'verification': verification}
    row = turn(messages=prefix, call='repair:r1:b1:task-1/c1', turn=2, correction=correction)
    graph = turn_graph(engine, row, prompt_weight=.1)['graph']
    weights = graph['nodes'][0]['target_weights']
    # The student's mistaken prefix (in the prompt) is context only: no prompt weight, the teacher's reply is the target.
    assert set(weights) == {0., 1.} and weights[-1] == 1.
    plain = turn_graph(engine, turn(messages=prefix), prompt_weight=.1)['graph']['nodes'][0]['target_weights']
    assert .1 in plain, 'ordinary rows keep auxiliary prompt weight'
    with pytest.raises(TuneMathError, match='verified continuation'):
        turn_graph(engine, turn(messages=prefix, correction={**correction, 'verification': {**verification, 'rootOracle': False}}),
                   prompt_weight=.1)


class _ThinkTokens:
    """A tokenizer stand-in for a thinking template: ids index a fixed vocabulary."""
    vocab = ['<|im_start|>', '<think>', '</think>', '"', '<|im_end|>', 'plan', '<tool_call>', 'min_payment']

    def convert_tokens_to_ids(self, token):
        return self.vocab.index(token) if token in self.vocab else None

    def decode(self, ids):
        return ''.join(self.vocab[i] for i in ids)


def _own_readout_weights(monkeypatch, reply, target, teacher='rl'):
    """turn_graph's target weights for a reply (own: 'rl') rendered as `target` after `<|im_start|> <think>`."""
    import types
    import natlang_neuralese.serve.targets as targets
    monkeypatch.setattr(targets, 'target_items', lambda engine, messages, tools, message, **_: (
        [('tok', 0), ('tok', 1)], [('tok', t) for t in target]))
    engine = types.SimpleNamespace(tokenizer=_ThinkTokens(), model_config={'tokenizer_fingerprint': 'f'})
    row = turn(teacher=teacher, reply=reply, evidence={**turn()['evidence'], 'actionEvents': []})
    return turn_graph(engine, row, prompt_weight=0.)['graph']['nodes'][0]['target_weights']


def test_an_own_reply_without_reasoning_trains_its_answer_but_not_the_empty_think_block(monkeypatch):
    # 2026-11-25: own decision readouts (scored, never sampled) trained </think> right after <think>; the merged
    # program fits closed the think block at once (P 3e-9 -> 0.98) and reasoned in 0-7% of their turns
    monkeypatch.delenv('NATLANG_TUNE_OWN_EMPTY_THINK', raising=False)
    monkeypatch.delenv('NATLANG_EMPTY_THINK_FIRST', raising=False)
    readout = {'text': '"min_payment"', 'calls': []}
    answer = [2, 3, 7, 3, 4]                       # </think> " min_payment " <|im_end|>
    # the empty block and the token predicted at its </think> are context; the rest of the answer trains
    assert _own_readout_weights(monkeypatch, readout, answer) == [0., 0., 0., 0., 1., 1., 1.]
    # an own reply with reasoning keeps every sampled token, its think block included
    reasoned = {**readout, 'reasoning': 'plan'}
    assert _own_readout_weights(monkeypatch, reasoned, [5] + answer) == [0., 0.] + [1.] * 6
    # a teacher reply without reasoning: the same rule (tune.rows -> serve.targets.non_student_context)
    assert _own_readout_weights(monkeypatch, readout, answer, teacher='teacher') == [0., 0., 0., 0., 1., 1., 1.]
    # opt-outs: NATLANG_EMPTY_THINK_FIRST=train trains the first token again, NATLANG_TUNE_OWN_EMPTY_THINK=train
    # the own empty block too
    monkeypatch.setenv('NATLANG_EMPTY_THINK_FIRST', 'train')
    assert _own_readout_weights(monkeypatch, readout, answer) == [0., 0., 0., 1., 1., 1., 1.]
    monkeypatch.setenv('NATLANG_TUNE_OWN_EMPTY_THINK', 'train')
    assert _own_readout_weights(monkeypatch, readout, answer) == [0., 0., 1., 1., 1., 1., 1.]


def test_sample_teacher_is_on_policy_and_retains_student_think_tokens(monkeypatch):
    from natlang_neuralese.tune.rows import OWN_TEACHERS
    assert 'sample' in OWN_TEACHERS and 'rl' in OWN_TEACHERS
    monkeypatch.delenv('NATLANG_TUNE_OWN_EMPTY_THINK', raising=False)
    monkeypatch.delenv('NATLANG_EMPTY_THINK_FIRST', raising=False)
    # reply with student reasoning before </think> and answer:
    # target tokens: [plan(5), </think>(2), "(3), min_payment(7), "(3), <|im_end|>(4)]
    reasoned = {'text': '"min_payment"', 'calls': [], 'reasoning': 'plan'}
    target = [5, 2, 3, 7, 3, 4]
    # On-policy student rollout ('sample' from program_tune.sampled_episodes) retains all think + answer tokens!
    assert _own_readout_weights(monkeypatch, reasoned, target, teacher='sample') == [0., 0.] + [1.] * 6
    # Foreign teacher masks out the <think>...</think> block (plan and </think> have weight 0).
    foreign = _own_readout_weights(monkeypatch, reasoned, target, teacher='teacher:gpt')
    assert foreign[:4] == [0., 0., 0., 0.] and any(w == 1. for w in foreign[4:])


def test_own_empty_think_context_masks_only_an_empty_block(monkeypatch):
    from natlang_neuralese.serve.targets import own_empty_think_context
    monkeypatch.delenv('NATLANG_EMPTY_THINK_FIRST', raising=False)
    tokens = _ThinkTokens()
    assert own_empty_think_context(tokens, {'role': 'assistant', 'content': 'x'}, [2, 3, 7, 3, 4]) == 2
    assert own_empty_think_context(tokens, {'role': 'assistant', 'content': 'x', 'reasoning_content': 'p'},
                                   [5, 2, 3, 4]) == 0
    assert own_empty_think_context(tokens, {'role': 'assistant', 'content': 'x'}, [3, 4]) == 0   # no think block
