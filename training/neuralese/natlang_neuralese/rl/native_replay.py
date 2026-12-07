"""Exact sampled-token replay through one flattened native invocation graph.

Native state is a deterministic function of sampled producer tokens and current
weights. Replay the producers in the graph, rather than treating their recorded
KV as a separate stochastic action or recursively running a writer per read.
Uncaptured external inputs retain their exact recorded native state.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

import torch
import torch.nn.functional as F

from ..model.shared_state import Invocation, ImportSpan, compile_graph


@dataclass
class NativeReplay:
    plan: object
    actions: tuple[dict, ...]
    external_blocks: dict
    identity: dict
    adapter_binding: dict | None = None
    external_receipts: dict | None = None
    invocation_actors: dict | None = None
    external_invocations: dict | None = None
    written_sources: tuple = ()
    protocol_failures: dict | None = None
    input_actions: tuple[dict, ...] = ()
    # Sampled decision readouts (rl.decision_policy): one action over each decision's option set.
    decision_actions: tuple[dict, ...] = ()
    # Episode turn -> its graph nodes (a sampled decision expands into its option nodes).
    turn_nodes: dict | None = None


def _tokens(ids):
    if not isinstance(ids, list) or any(type(token) is not int or token < 0 for token in ids):
        raise ValueError('native RL capture token IDs must be nonnegative integers')
    return tuple(ids)


def _input_stream(capture, prompt_length):
    """Normalize receipts to actual inputs plus sampled-only terminal events.

    Forced inputs are explicitly marked, never assigned a behavior logp or
    treated as sampled actions. /1 remains readable for earlier diagnostics.
    """
    if capture['schema'] == 'natlang.native-rl-sampling/1':
        return [{**sample, 'forced': False, 'source_sample': sample['index']}
                for sample in capture.get('samples') or []], capture.get('writes') or []
    from ..serve.native_protocol import validate_failure
    failure=validate_failure(capture,prompt_length)
    samples = capture.get('samples') or []
    if any(sample.get('index') != index for index, sample in enumerate(samples)):
        raise ValueError('native RL sample indices must retain their actual order')
    stream, consumed = [], set()
    for value in capture.get('generated_inputs') or []:
        token = _tokens([value.get('token_id')])[0]
        sample_index = value.get('sample_index')
        if value.get('input_role') not in {'ordinary', 'produce'}:
            raise ValueError('native RL forced input needs its actual embedding role')
        if sample_index is None:
            event = {'token_id': token, 'input_role': value['input_role'], 'terminal': False,
                     'forced': True, 'source_sample': None}
        else:
            if type(sample_index) is not int or not 0 <= sample_index < len(samples) or sample_index in consumed:
                raise ValueError('native RL input has a missing or repeated sampled-token binding')
            sample = samples[sample_index]
            if (sample.get('query_own_position') != prompt_length+len(stream)-1
                    or sample.get('token_id') != token or sample.get('input_role') != value['input_role']
                    or sample.get('terminal')):
                raise ValueError('native RL sampled input/query coordinate differs from actual model inputs')
            forced=sample.get('forced') is True
            event = {**sample, 'forced': forced, 'source_sample': None if forced else sample_index}
            consumed.add(sample_index)
        stream.append({**event, 'index': len(stream), 'fed':True})
    for sample_index, sample in enumerate(samples):
        if sample_index in consumed:
            continue
        rejected=bool(failure and failure['trigger']=='sample' and failure['sample_index']==sample_index and not failure['fed'])
        if ((not sample.get('terminal') and not rejected) or sample_index != len(samples)-1
                or sample.get('query_own_position') != prompt_length+len(stream)-1):
            raise ValueError('native RL unconsumed action is not its actual final terminal sample')
        stream.append({**sample, 'index': len(stream), 'forced': False, 'source_sample': sample_index, 'fed':False})
    order = [event['source_sample'] for event in stream if not event['forced']]
    expected=[index for index,sample in enumerate(samples) if sample.get('forced') is not True]
    if order != expected:
        raise ValueError('native RL model inputs reorder the actual sampled action stream')
    writes = []
    for write in capture.get('writes') or []:
        keys = ('own_begin', 'own_end', 'payload_own_begin', 'payload_own_end')
        if any(type(write.get(key)) is not int for key in keys):
            raise ValueError('native RL /2 writes require exact own-input coordinates')
        writes.append({**write, 'begin_sample': write['own_begin']-prompt_length,
            'end_sample': write['own_end']-prompt_length,
            'payload_begin': write['payload_own_begin']-prompt_length,
            'payload_end': write['payload_own_end']-prompt_length})
    return stream, writes


def _behavior_top_k(sample, token, law):
    """Validated sampler top-k receipt, consistent with the exact sampled token's log-probability."""
    from ..common.sampling import decode_top_k_arrays
    ids, logps = decode_top_k_arrays(sample['top_k'])
    expected = law['k']
    if len(ids) > expected:
        raise ValueError('native RL behavior top-k receipt exceeds its declared k')
    # float16 storage: relative precision 2^-11 of |log q|.
    tolerance = 2e-3 * (1 + abs(sample['logp']))
    hits = (ids == token).nonzero()[0]
    if len(hits):
        if abs(float(logps[int(hits[0])]) - sample['logp']) > tolerance:
            raise ValueError('native RL behavior top-k disagrees with the sampled token log-probability')
    elif len(ids) == expected and sample['logp'] > float(logps[-1]) + tolerance:
        raise ValueError('native RL sampled token outside top-k is more probable than the recorded top-k')
    return {'k': expected, **sample['top_k']}


def capture_invocation_actors(turns,base):
    """Exact host-capture actor inventory; graph/state proof is compile_replay's."""
    import copy
    from ..model.native_actor_graph import validate_invocation_actor_receipt
    actors={}
    for number,turn in enumerate(turns):
        name=turn.get('graph_turn') or f'turn-{number}'
        if name in actors:raise ValueError('native RL graph turn identities must be unique')
        capture=turn.get('sampling') or {}
        actors[name]={'native_identity':copy.deepcopy(capture.get('policy')),
                     'adapter_binding':copy.deepcopy(capture.get('adapter_binding'))}
        for write in turn.get('text_result_writes',[]):
            source=write['source_capture']; writer=write['node']
            if writer in actors:
                raise ValueError('native text writer invocation identity collides with another actor')
            binding=source.get('adapter_binding')
            if binding is None and source.get('policy') != base:
                raise ValueError('adapted text writer needs its actual adapter binding receipt')
            actors[writer]={'native_identity':copy.deepcopy(source.get('policy')),
                            'adapter_binding':copy.deepcopy(binding)}
    return validate_invocation_actor_receipt({'schema':'natlang.native-invocation-actors/1',
        'base_native_identity':dict(base),'invocations':actors},base)


def compile_replay(turns, *, identity, roles, fetch_block, invocation_actors=None, structural=False, actors=None):
    """Compile real turn captures, preserving exact producer occurrence bindings.

    ``turns`` use graph_replay.producer_turns' graph_turn/written_nodes/read_bindings
    metadata. A repeated content ID needs its actual execution-graph occurrence.
    ``fetch_block`` loads verified NativeStateBlock artifacts from the durable
    rollout bundle, never a regenerated text approximation. ``structural``
    compiles the identical causal inputs/edges without policy actions; greedy
    receipts have no behavior density and are never accepted as RL samples.
    """
    if invocation_actors is not None:
        from ..model.native_actor_graph import validate_invocation_actor_receipt
        validate_invocation_actor_receipt(invocation_actors,identity)
        if invocation_actors!=capture_invocation_actors(turns,identity):
            raise ValueError('native RL declared invocation actors differ from actual captured behavior')
    prepared, writers = {}, {}
    adapter_binding = None
    binding_seen = False
    for number, turn in enumerate(turns):
        name = turn.get('graph_turn') or f'turn-{number}'
        if name in prepared:
            raise ValueError('native RL graph turn identities must be unique')
        capture = turn.get('sampling') or {}
        from .actors import validate_capture_export
        validate_capture_export(capture, actors)
        actor_identity=(invocation_actors['invocations'][name]['native_identity'] if invocation_actors is not None else identity)
        if invocation_actors is None and capture.get('policy') != identity:
            from .actors import declared_actor
            if declared_actor(capture.get('policy'), identity, actors):
                actor_identity = capture['policy']  # a declared stale/quantized actor (rl.actors)
        forced_capture=capture.get('schema')=='natlang.native-teacher-forced-capture/1'
        text_writes=[]
        for write in turn.get('text_result_writes',[]):
            source=write['source_capture']; writer=write['node']; block_id=write['block']
            block=fetch_block(block_id)
            writer_identity=source.get('policy'); writer_binding=source.get('adapter_binding')
            if writer_binding is None and writer_identity != (identity if invocation_actors is not None else actor_identity):
                raise ValueError('adapted text writer needs its actual adapter binding receipt')
            if invocation_actors is None and (writer_identity!=actor_identity or writer_binding!=capture.get('adapter_binding')):
                raise ValueError('text writer with a different actor needs per-invocation actor execution')
            block.require_native(**writer_identity)
            if getattr(block,'adapter_binding',None)!=writer_binding:
                raise ValueError('text writer actor binding differs from its archived state')
            segments=source.get('segments')
            if not isinstance(segments,list):
                raise ValueError('text writer requires exact source segments')
            own_tokens=[]; own_flags=[]; logical_tokens=[]; logical_flags=[]; writer_reads=[]
            for segment in segments:
                kind=segment.get('kind') if isinstance(segment,dict) else None
                if kind=='tokens':
                    ids=_tokens(segment.get('token_ids')); producing=segment.get('producing')
                    if not isinstance(producing,list) or len(producing)!=len(ids) or any(type(x) is not bool for x in producing):
                        raise ValueError('text writer source needs exact token roles')
                    own_tokens.extend(ids); own_flags.extend(producing)
                    logical_tokens.extend(ids); logical_flags.extend(producing)
                elif kind=='native_state':
                    ident=segment.get('id')
                    if not isinstance(ident,str) or not ident:
                        raise ValueError('text writer source contains an invalid native import')
                    observed=fetch_block(ident)
                    count=len(observed.token_ids)
                    if 'token_count' in segment and (type(segment['token_count']) is not int or segment['token_count']!=count):
                        raise ValueError('text writer source import token_count differs from archived state')
                    if segment.get('state_derivation')!=observed.derivation:
                        raise ValueError('text writer source import changed its actual state derivation receipt')
                    receipt=segment.get('adapter_state_consumption')
                    if 'semantic_adaptation' in segment or 'source_state_id' in segment:
                        raise ValueError('text writer source import uses the removed cross-model semantic adaptation')
                    if receipt is not None:
                        from ..model.native_adapters import validate_adapter_state_receipt
                        validate_adapter_state_receipt(observed,receipt,target_identity=writer_identity,target_binding=writer_binding)
                        if segment.get('native_identity')!=receipt['source_native_identity']:
                            raise ValueError('text writer source import identity differs from its consumption receipt')
                        if receipt['target_position_start']!=len(logical_tokens):
                            raise ValueError('text writer source consumption receipt changed actual position')
                    elif segment.get('native_identity')!=writer_identity:
                        raise ValueError('foreign text writer source import needs an explicit adaptation/reencoding capture')
                    if 'stop_gradient' in segment and segment['stop_gradient'] is not True:
                        raise ValueError('text writer source import stop_gradient must be explicitly true or absent')
                    if not own_tokens or own_tokens[-1]!=roles.consume_open:
                        raise ValueError('text writer source import must follow a consume_open token')
                    writer_reads.append((len(own_tokens),ident,receipt,bool(segment.get('stop_gradient',False)),
                                         segment.get('source_occurrence')))
                    logical_tokens.extend([None]*count); logical_flags.extend([None]*count)
                else:
                    raise ValueError('text writer source contains an unknown segment kind')
            if any(at>=len(own_tokens) or own_tokens[at]!=roles.consume_close for at,*_ in writer_reads):
                raise ValueError('text writer source import must be followed by a consume_close token')
            lo,hi=source.get('payload_start'),source.get('payload_stop')
            # The document is the producing call's context (empty for a legacy context-free write, or interleaved
            # with imported native_state segments), produce_open, the payload and produce_close (engine.native_write_text,
            # DECISIONS 2026-11-25). payload_start / payload_stop are in logical sequence coordinates (counting imported
            # native_state rows), translated below to own-token coordinates for Invocation.producing / ImportSpan.
            markers=set(roles.ids)
            if (type(lo) is not int or type(hi) is not int or lo<1 or hi!=len(logical_tokens)-1 or hi<=lo
                    or logical_tokens[lo-1]!=roles.produce_open or logical_tokens[hi]!=roles.produce_close
                    or logical_flags[lo-1] is not False or logical_flags[hi] is not False
                    or any(flag is not True for flag in logical_flags[lo:hi])
                    or any(flag not in (False,None) for flag in logical_flags[:lo-1])
                    or logical_tokens[lo:hi]!=block.token_ids.tolist()):
                raise ValueError('text writer source changed its exact producer span')
            own_lo=sum(1 for token in logical_tokens[:lo] if token is not None)
            own_hi=own_lo+(hi-lo)
            bounds={position for at,*_ in writer_reads for position in (at-1,at)}
            if (any(at>=own_lo-1 for at,*_ in writer_reads)
                    or any(token in markers for index,token in enumerate(own_tokens[:own_lo-1]) if index not in bounds)):
                raise ValueError('text writer source changed its exact producer span')
            import hashlib
            if hashlib.sha256(block.text.encode('utf-8')).hexdigest()!=write.get('text_body_sha256'):
                raise ValueError('text writer state text differs from actual returned text hash')
            text_writes.append({'node':writer,'own':tuple(own_tokens),'span':(own_lo,own_hi),
                                'reads':writer_reads,'identity':writer_identity,'binding':writer_binding})
            writers.setdefault(block_id, []).append((writer,own_lo,own_hi,writer))
        greedy = capture.get('schema') in ('natlang.native-structural-capture/1','natlang.native-structural-capture/2')
        decision = capture.get('schema') == 'natlang.native-decision-capture/1'
        schemas = {'natlang.native-rl-sampling/1', 'natlang.native-rl-sampling/2', 'natlang.native-rl-sampling/3','natlang.native-rl-sampling/4',
                   'natlang.native-decision-capture/1'}
        if structural:
            schemas.update(('natlang.native-structural-capture/1','natlang.native-structural-capture/2'))
            schemas.add('natlang.native-teacher-forced-capture/1')
        if (capture.get('schema') not in schemas
                or capture.get('policy') != actor_identity
                or not decision and capture.get('sample_range_convention') != 'half-open'):
            raise ValueError('native RL capture has a different policy or unsupported sampling schema')
        binding = capture.get('adapter_binding')
        if (capture['schema']=='natlang.native-rl-sampling/3'
                or (capture['schema'] in ('natlang.native-rl-sampling/4','natlang.native-structural-capture/1',
                    'natlang.native-structural-capture/2','natlang.native-decision-capture/1',
                    'natlang.native-teacher-forced-capture/1') and binding is not None)):
            from types import SimpleNamespace
            from ..model.native_adapters import validate_state_binding
            validate_state_binding(binding, SimpleNamespace(**actor_identity))
        elif binding is not None:
            raise ValueError('adapted native RL capture requires its explicit adapter-bound sampling schema')
        if invocation_actors is None and binding_seen and binding != adapter_binding:
            raise ValueError('native RL graph requires one exact adapter binding; heterogeneous actors need per-invocation executor support')
        adapter_binding, binding_seen = binding, True
        law = capture.get('sampling_law') or {}
        temperature = law.get('temperature')
        engine = actor_export_format(capture)
        decision_sample = None
        if decision:
            if any(capture.get(key) for key in ('samples','generated_inputs','writes','sampling_law')):
                raise ValueError('native decision capture cannot declare sampled actions or a sampling law')
            if not structural and capture.get('decision_sample') is not None:
                from .decision_policy import validate_decision_sample
                decision_sample = validate_decision_sample(capture)
                # A split-tokenized readout scores an option as the logsumexp over its canonical continuation and its
                # alternatives: each alternative is its own branch node below, and decision_log_policy sums them.
                if engine is not None:
                    # Option scores served by another engine's export: guarded like its tokens, not exact parity.
                    decision_sample['actor_export'] = engine
        elif forced_capture:
            if law.get('probabilities')!='exact-forced-sequence' or any(sample.get('forced') is not True
                    or sample.get('logp') is not None for sample in capture.get('samples') or []):
                raise ValueError('native teacher-forced capture must retain exact input tokens without sampled log-probabilities')
        elif greedy:
            if (type(temperature) not in (int, float) or temperature != 0
                    or law.get('probabilities') != 'greedy-argmax'):
                raise ValueError('native structural receipt needs its actual greedy decoding law')
        elif (type(temperature) not in (int, float) or not math.isfinite(temperature) or temperature <= 0
                or law.get('probabilities') != 'post-processing-normalized'):
            raise ValueError('native RL needs its exact positive-temperature sampling law')
        if set(law) - {'temperature', 'seed', 'guidance', 'probabilities'}:
            raise ValueError('native RL sampling processor needs explicit replay support')
        top_k_law = capture.get('behavior_top_k')
        if top_k_law is not None:
            from ..common.sampling import validate_behavior_top_k_declaration
            validate_behavior_top_k_declaration(top_k_law)
            if greedy or decision or forced_capture or law.get('probabilities') != top_k_law['distribution']:
                raise ValueError('native RL behavior top-k requires its actual sampled post-processing law')
        own, mask, reads, read_stops, read_sources = [], [], [], [], []
        for segment in capture.get('prompt') or []:
            if segment.get('kind') == 'tokens':
                ids = _tokens(segment.get('token_ids'))
                flags = segment.get('producing')
                if not isinstance(flags, list) or len(flags) != len(ids) or any(type(x) is not bool for x in flags):
                    raise ValueError('native RL prompt requires exact per-token embedding roles')
                own.extend(ids); mask.extend(flags)
            elif segment.get('kind') == 'native_state':
                observed=fetch_block(segment['id'])
                if segment.get('state_derivation')!=observed.derivation:
                    raise ValueError('native RL input changed its actual state derivation receipt')
                receipt = segment.get('adapter_state_consumption')
                if 'semantic_adaptation' in segment or 'source_state_id' in segment:
                    raise ValueError('native RL input uses the removed cross-model semantic adaptation')
                if receipt is not None:
                    from ..model.native_adapters import validate_adapter_state_receipt
                    block = observed
                    validate_adapter_state_receipt(block, receipt, target_identity=actor_identity, target_binding=binding)
                    if segment.get('native_identity') != receipt['source_native_identity']:
                        raise ValueError('native RL input source identity differs from its consumption receipt')
                    logical_position = len(own) + sum(len(fetch_block(ident).token_ids) for _, ident, _ in reads)
                    if receipt['target_position_start'] != logical_position:
                        raise ValueError('native RL consumption receipt changed actual consumer position')
                elif segment.get('native_identity') != actor_identity:
                    raise ValueError('foreign native RL state needs an explicit adaptation/reencoding capture')
                if 'stop_gradient' in segment and segment['stop_gradient'] is not True:
                    raise ValueError('native input stop_gradient must be explicitly true or absent')
                read_stops.append(segment.get('stop_gradient', False))
                read_sources.append(segment.get('source_occurrence'))
                reads.append((len(own), segment['id'], receipt))
            else:
                raise ValueError('unknown native RL prompt segment')
        if not own or any(at == len(own) for at, _, _ in reads):
            raise ValueError('native RL prompt must end in its own consumer query token')
        prompt_length = len(own)
        from ..serve.native_protocol import validate_failure,validate_failure_draw
        failure=validate_failure(capture,prompt_length)
        samples, writes = _input_stream(capture, prompt_length)
        events, input_actions, actual_writes, opened = [], [], [], None
        for index, sample in enumerate(samples):
            token = _tokens([sample.get('token_id')])[0]
            if (sample.get('index') != index or (not sample['forced'] and (
                    (sample.get('logp') is not None if greedy else
                     type(sample.get('logp')) not in (int, float)
                     or not math.isfinite(sample['logp']) or sample.get('logp') > 1e-6)))
                    or sample.get('input_role') not in {'ordinary', 'produce'}
                    or type(sample.get('terminal')) is not bool
                    or (sample['terminal'] and index != len(samples)-1)):
                raise ValueError('native RL sampled-token stream is malformed')
            failed_draw=bool(failure and failure['trigger']=='sample' and sample['source_sample']==failure['sample_index'])
            if failed_draw:
                expected_role=validate_failure_draw(failure,sample,opened,roles)
            elif token == roles.produce_open:
                if opened is not None:
                    raise ValueError('native RL produce spans cannot nest')
                opened = index
                expected_role = 'ordinary'
            elif token == roles.produce_close:
                if opened is None:
                    raise ValueError('native RL close marker lacks its producer opening marker')
                actual_writes.append((opened, index+1, opened+1, index))
                opened = None
                expected_role = 'ordinary'
            else:
                expected_role = 'produce' if opened is not None else 'ordinary'
            if (not failed_draw and token in (roles.consume_open, roles.consume_close)) or sample['input_role'] != expected_role:
                raise ValueError('native RL sampled control marker/embedding role disagrees with its write span')
            if sample['terminal'] and opened is not None and not failed_draw:
                raise ValueError('native RL terminal token occurs inside a producer payload')
            allowed = sample.get('allowed_token_ids')
            banned = sample.get('banned_token_ids')
            if allowed is not None and banned is not None:
                raise ValueError('native RL mask must use one exact allowed or banned representation')
            if not sample['forced'] and law.get('guidance') and allowed is None and banned is None:
                raise ValueError('guided native RL requires actual normalized-mask replay')
            if allowed is not None:
                allowed = _tokens(allowed)
                if token not in allowed or len(set(allowed)) != len(allowed):
                    raise ValueError('native RL guide mask must contain its sampled token exactly once')
            if banned is not None:
                banned = _tokens(banned)
                if token in banned or len(set(banned)) != len(banned):
                    raise ValueError('native RL banned mask excludes its sampled token or repeats IDs')
            if ('top_k' in sample) != (top_k_law is not None and not sample['forced']):
                raise ValueError('native RL behavior top-k must cover exactly every sampled position of its capture')
            if not sample['forced'] and not structural:
                events.append({'local_query': prompt_length + index - 1, 'token_id': token,
                    'behavior_logp': sample['logp'], 'temperature': float(temperature),
                    'allowed_token_ids': allowed, 'banned_token_ids': banned, 'turn': name, 'sample': sample['source_sample'],
                    **({'behavior_top_k': _behavior_top_k(sample, token, top_k_law)} if top_k_law is not None else {}),
                    **({'actor_export': engine} if engine is not None else {})})
            input_actions.append({'local_query':prompt_length+index-1,'token_id':token,
                'turn':name,'kind':'forced' if sample['forced'] else 'sampled',
                'source_sample':sample.get('source_sample'),'input_index':index,
                'input_role':sample['input_role'],'fed':sample.get('fed',True)})
            own.append(token); mask.append(sample['input_role'] == 'produce')
        if opened is not None and failure is None:
            raise ValueError('native RL capture ended inside a producer payload')
        if failure and failure['trigger']=='length' and opened is None:
            raise ValueError('native protocol length failure lacks an unfinished actual producer span')
        declared_writes = [(write.get('begin_sample'), write.get('end_sample'),
                            write.get('payload_begin'), write.get('payload_end'))
                           for write in writes]
        if actual_writes != declared_writes:
            raise ValueError('native RL captured write ranges do not cover actual sampled produce spans')
        spans = []
        for write_index, write in enumerate(writes):
            begin, end = write.get('begin_sample'), write.get('end_sample')
            lo, hi = write.get('payload_begin'), write.get('payload_end')
            if (any(type(value) is not int for value in (begin, end, lo, hi))
                    or not 0 <= begin < lo <= hi < end <= len(samples)
                    or lo != begin+1 or hi != end-1
                    or samples[begin]['token_id'] != roles.produce_open
                    or samples[end-1]['token_id'] != roles.produce_close
                    or write.get('native_identity') != actor_identity
                    or not all(mask[prompt_length+i] for i in range(lo, hi))
                    or mask[prompt_length+begin] or mask[prompt_length+end-1]):
                raise ValueError('native RL write boundaries/embedding roles differ from the captured payload')
            block_id = write['state_id']
            if write.get('raw_state_id', block_id) != block_id:
                raise ValueError('native RL write uses the removed cross-model semantic message')
            block = fetch_block(block_id)
            block.require_native(**actor_identity)
            if getattr(block, 'adapter_binding', None) != binding:
                raise ValueError('native RL producer state adapter binding differs from its actor')
            if block.token_ids.tolist() != [sample['token_id'] for sample in samples[lo:hi]]:
                raise ValueError('native RL archived write tokens differ from its sampled payload')
            span = (prompt_length+lo, prompt_length+hi)
            spans.append(span)
            occurrence = (turn.get('written_nodes') or {}).get(block_id)
            if 'written_occurrences' in turn:
                inventory=turn['written_occurrences']
                if not isinstance(inventory,list) or len(inventory)!=len(writes):
                    raise ValueError('native writes need their exact complete occurrence inventory')
                item=inventory[write_index]
                if (not isinstance(item,dict) or set(item)!={'index','id','node'} or item['index']!=write_index
                        or item['id']!=block_id or not isinstance(item['node'],str)):
                    raise ValueError('native write occurrence differs from its actual capture')
                occurrence=item['node']
            writers.setdefault(block_id, []).append((name, *span, occurrence))
        prepared[name] = {'decision_sample':decision_sample,'protocol_failure':failure,'turn': turn, 'own': tuple(own), 'mask': mask, 'reads': reads, 'read_stops': read_stops, 'read_sources': read_sources,
                          'events': events,'input_actions':input_actions, 'spans': spans, 'actor_identity':actor_identity,'adapter_binding':binding, 'text_writes': text_writes}
    if not prepared:
        raise ValueError('native RL graph has no captured turns')
    externals, nodes, ordered, external_receipts, external_invocations = {}, [], [], {}, {}
    turn_nodes = {}
    emitted=set()
    text_writers={write['node'] for item in prepared.values() for write in item['turn'].get('text_result_writes',[])}
    if len(text_writers)!=sum(len(item['turn'].get('text_result_writes',[])) for item in prepared.values()) or text_writers & set(prepared):
        raise ValueError('text writer occurrence identities must be unique graph invocations')
    pending = dict(prepared)
    while pending:
        progress = False
        for name, item in list(pending.items()):
            actor_identity,binding=item['actor_identity'],item['adapter_binding']
            imports, dependencies = [], set()
            for read_index, (at, block_id, receipt) in enumerate(item['reads']):
                source_id=block_id
                choices = writers.get(source_id, [])
                occurrence_binding = (item['turn'].get('read_bindings') or {}).get(source_id)
                outside = (item['turn'].get('external_read_bindings') or {}).get(source_id)
                if 'read_occurrences' in item['turn']:
                    inventory=item['turn']['read_occurrences']
                    if not isinstance(inventory,list) or len(inventory)!=len(item['reads']):
                        raise ValueError('native reads need their exact complete occurrence inventory')
                    use=inventory[read_index]
                    if (not isinstance(use,dict) or set(use)-{'index','id','source_state_id','node','source','stop_gradient'}
                            or not {'index','id','source_state_id','node','source'}<=set(use)
                            or use['index']!=read_index or use['id']!=block_id or use['source_state_id']!=source_id
                            or use.get('stop_gradient',False)!=item['read_stops'][read_index]
                            or not isinstance(use['source'],str) or not use['source']):
                        raise ValueError('native read occurrence differs from its actual capture')
                    origin=use['source']
                    captured={choice[3] for choices in writers.values() for choice in choices}
                    occurrence_binding=origin if origin in captured else None
                    outside=origin if origin not in captured else None
                captured_source=item['read_sources'][read_index]
                if captured_source is not None and captured_source!=(outside or occurrence_binding):
                    raise ValueError('native input changed its transported source occurrence')
                if outside is not None:
                    if (not isinstance(outside,str) or not outside
                            or occurrence_binding is not None
                            or any(choice[3]==outside for choice in choices)):
                        raise ValueError('native external origin must remain outside actual captured writer occurrences')
                    choices = []
                elif occurrence_binding is not None:
                    choices = [choice for choice in choices if choice[3] == occurrence_binding]
                    if len(choices) != 1:
                        raise ValueError('native RL read has no unique captured writer occurrence')
                elif len(choices) > 1:
                    raise ValueError('native RL repeated state ID needs an exact writer occurrence binding')
                if choices:
                    source, start, stop, _ = choices[0]
                    dependencies.add(source)
                else:
                    source = 'external-' + block_id
                    if source not in externals:
                        externals[source] = fetch_block(block_id)
                    block = externals[source]
                    external_invocations.setdefault(source, []).append({'invocation':name,'at':at,'receipt':receipt})
                    if receipt is not None:
                        external_receipts.setdefault(source, []).append(receipt)
                    else:
                        if invocation_actors is None and actor_identity != identity:
                            raise ValueError('a declared stale actor\'s external native state needs re-encoding '
                                             'under the learner checkpoint')
                        block.require_native(**actor_identity)
                        if getattr(block, 'adapter_binding', None) != binding:
                            raise ValueError('native RL external state adapter binding differs from its actor')
                    start, stop = 0, len(block.token_ids)
                imports.append(ImportSpan(at, source, start, stop,
                    **({'stop_gradient':True} if item['read_stops'][read_index] else {})))
            # Resolve reads of this turn's text_result_writes as well (so multi-stage producers importing earlier
            # states wait for their upstream writer nodes and emit real ImportSpan edges).
            captured_occurrences={choice[3] for choices_list in writers.values() for choice in choices_list}
            writer_resolved=[]
            for tw in item['text_writes']:
                tw_resolved=[]
                turn_occ=item['turn'].get('read_occurrences')
                for read_index,(at,block_id,receipt,stop_grad,source_occ) in enumerate(tw['reads']):
                    choices=writers.get(block_id,[])
                    origin=source_occ
                    if origin is None and isinstance(turn_occ,list):
                        if read_index < len(turn_occ) and turn_occ[read_index].get('id')==block_id:
                            origin=turn_occ[read_index].get('source')
                        else:
                            matching=[u.get('source') for u in turn_occ if u.get('id')==block_id]
                            if len(set(matching))==1:
                                origin=matching[0]
                    if origin is None:
                        occ_bind=(item['turn'].get('read_bindings') or {}).get(block_id)
                        ext_bind=(item['turn'].get('external_read_bindings') or {}).get(block_id)
                        origin=occ_bind if occ_bind is not None else ext_bind
                    if origin is not None:
                        if origin in captured_occurrences:
                            choices=[choice for choice in choices if choice[3]==origin]
                            if len(choices)!=1:
                                raise ValueError('native RL read has no unique captured writer occurrence')
                        else:
                            if any(choice[3]==origin for choice in choices):
                                raise ValueError('native external origin must remain outside actual captured writer occurrences')
                            choices=[]
                    elif len(choices)>1:
                        raise ValueError('native RL repeated state ID needs an exact writer occurrence binding')
                    if choices:
                        src,s_start,s_stop,_=choices[0]
                        dependencies.add(src)
                        tw_resolved.append(('dep',at,src,s_start,s_stop,stop_grad))
                    else:
                        tw_resolved.append(('ext',at,block_id,receipt,stop_grad))
                writer_resolved.append((tw,tw_resolved))
            if any(dependency not in emitted for dependency in dependencies):
                continue
            # All exact roles, including STOP and delimiter inputs, come from
            # the receipt. Only payload ranges export native state to readers.
            spans, start = [], None
            for index, producing in enumerate(item['mask'] + [False]):
                if producing and start is None:
                    start = index
                if not producing and start is not None:
                    spans.append((start, index)); start = None
            if item['decision_sample'] is None:
                nodes.append(Invocation(name, item['own'], imports=tuple(imports), producing=tuple(spans)))
                ordered.append(item)
                turn_nodes[name] = [name]
            else:
                # A sampled decision: its option nodes share the exact prompt and imports (data.decision_graph).
                from ..data.decision_graph import alternative_node_name, option_node_name
                turn_nodes[name] = []
                sample = item['decision_sample']
                # the options' canonical continuations, then every split-tokenization alternative (in option order)
                branches = [(option_node_name(name, index), continuation)
                            for index, continuation in enumerate(sample['continuations'])]
                branches += [(alternative_node_name(name, index, k), ids)
                             for index, alts in enumerate(sample['alternatives']) for k, ids in enumerate(alts)]
                for option, continuation in branches:
                    if option in prepared:
                        raise ValueError('native decision option identity collides with an actual episode turn')
                    nodes.append(Invocation(option, (*item['own'], *continuation), imports=tuple(imports)))
                    ordered.append({**item, 'events': [], 'input_actions': []})
                    turn_nodes[name].append(option)
            emitted.add(name)
            for tw,tw_resolved in writer_resolved:
                writer=tw['node']; writer_identity=tw['identity']; writer_binding=tw['binding']
                tw_imports=[]
                for entry in tw_resolved:
                    if entry[0]=='dep':
                        _,at,src,s_start,s_stop,stop_grad=entry
                        tw_imports.append(ImportSpan(at,src,s_start,s_stop,
                            **({'stop_gradient':True} if stop_grad else {})))
                    else:
                        _,at,block_id,receipt,stop_grad=entry
                        src='external-'+block_id
                        if src not in externals:
                            externals[src]=fetch_block(block_id)
                        ext_block=externals[src]
                        external_invocations.setdefault(src,[]).append({'invocation':writer,'at':at,'receipt':receipt})
                        if receipt is not None:
                            external_receipts.setdefault(src,[]).append(receipt)
                        else:
                            if invocation_actors is None and writer_identity!=identity:
                                raise ValueError('a declared stale actor\'s external native state needs re-encoding '
                                                 'under the learner checkpoint')
                            ext_block.require_native(**writer_identity)
                            if getattr(ext_block,'adapter_binding',None)!=writer_binding:
                                raise ValueError('native RL external state adapter binding differs from its actor')
                        tw_imports.append(ImportSpan(at,src,0,len(ext_block.token_ids),
                            **({'stop_gradient':True} if stop_grad else {})))
                nodes.append(Invocation(writer,tw['own'],imports=tuple(tw_imports),producing=(tw['span'],)))
                ordered.append({'events':[],'input_actions':[]})
                turn_nodes[name].append(writer)
                emitted.add(writer)
            del pending[name]; progress = True
        if not progress:
            raise ValueError('native RL captured writer graph contains a cycle')
    used={edge.source for node in nodes for edge in node.imports}
    plan = compile_graph(nodes, external_sizes={name:len(block.token_ids) for name,block in externals.items() if name in used})
    actions = tuple({**event, 'query': offset + event['local_query']}
        for offset, item in zip(plan.offsets, ordered) for event in item['events'])
    input_actions=tuple({**event,'query':offset+event['local_query']}
        for offset,item in zip(plan.offsets,ordered) for event in item['input_actions'])
    written_sources=tuple({'state_id':ident,'invocation':name,'start':start,'stop':stop,'node':occurrence}
        for ident,values in writers.items() for name,start,stop,occurrence in values)
    offsets = {node.name: offset for node, offset in zip(plan.invocations, plan.offsets)}
    decision_actions = []
    # Captures before 2026-11-06 did not record the export on SGLang-scored decisions. In an episode whose sampled
    # tokens all came from one engine export and none from the native engine, its decisions were scored there too.
    engines = {action['actor_export'] for action in actions if 'actor_export' in action}
    inferred_engine = (next(iter(engines)) if len(engines) == 1 and all('actor_export' in action for action in actions)
                       else None)
    for name, item in prepared.items():
        sample = item['decision_sample']
        if sample is None:
            continue
        prompt = len(item['own'])
        option_nodes=turn_nodes[name][:len(sample['continuations'])]
        queries = lambda node, continuation: [
            {'query': offsets[node] + prompt + index - 1, 'local_query': prompt + index - 1, 'token_id': token,
             'temperature': 1., 'allowed_token_ids': None, 'banned_token_ids': None}
            for index, token in enumerate(continuation)]
        from ..data.decision_graph import alternative_node_name
        alternative_nodes = [[alternative_node_name(name, index, k) for k in range(len(alts))]
                             for index, alts in enumerate(sample['alternatives'])]
        decision_actions.append({'kind': 'decision', 'turn': name, 'temperature': sample['temperature'],
            'chosen': sample['chosen'], 'behavior_logps': sample['behavior_logps'], 'prompt_tokens': prompt,
            'option_nodes': list(option_nodes),
            **({'actor_export': sample['actor_export']} if 'actor_export' in sample
               else {'actor_export': inferred_engine, 'actor_export_inferred': True} if inferred_engine else {}),
            'options': [queries(option, continuation)
                        for option, continuation in zip(option_nodes, sample['continuations'])],
            # split tokenization: per option its other sequences' nodes and queries (decision_log_policy sums them)
            **({'alternative_nodes': alternative_nodes,
                'alternatives': [[queries(node, ids) for node, ids in zip(nodes_, alts)]
                                 for nodes_, alts in zip(alternative_nodes, sample['alternatives'])]}
               if any(sample['alternatives']) else {})})
    # a reasoned decision's action reasoning (episode_graph.whole_episode_turns) is part of its action entry's turn
    from .episode_graph import REASONING_SUFFIX
    for name in [name for name in turn_nodes if name.endswith(REASONING_SUFFIX)]:
        action = name[:-len(REASONING_SUFFIX)]
        if action not in turn_nodes or prepared[action]['decision_sample'] is None:
            raise ValueError('a decision reasoning turn needs its sampled decision entry')
        turn_nodes[action] = [*turn_nodes.pop(name), *turn_nodes[action]]
    return NativeReplay(plan, actions, externals, dict(identity), adapter_binding if invocation_actors is None else None, external_receipts, invocation_actors, external_invocations,written_sources,
        {name:value['protocol_failure'] for name,value in prepared.items() if value['protocol_failure']},
        input_actions, tuple(decision_actions), turn_nodes)


def replay_logps(model, replay, *, checkpoint_layers=True, chunk_tokens=128):
    """Score every actual sample, including markers and terminal tokens, once."""
    from ..model.native_adapters import require_model_execution_actor
    if replay.invocation_actors is None:
        require_model_execution_actor(model, replay.identity, replay.adapter_binding)
    else:
        from ..model.native_actor_graph import invocation_actor_bank
        bank=invocation_actor_bank(model.port)
        if bank is None or bank.receipt()!=replay.invocation_actors:
            raise ValueError('native heterogeneous replay needs its exact per-invocation actor scope')
    model.port.checkpoint_layers = checkpoint_layers
    result = model(replay.plan, external_blocks=replay.external_blocks,
                   external_identity={name: {key: getattr(block, key) for key in replay.identity}
                       for name, block in replay.external_blocks.items()}, retain_states=False)
    return action_logps(model, result['h_final'][0], replay.actions, chunk_tokens=chunk_tokens)


def action_logps(model, hidden, actions, *, chunk_tokens=128):
    """Shared chunked readout for standalone qualification and trainer callbacks."""
    logps = token_action_logps(model, hidden, actions, chunk_tokens=chunk_tokens)
    return logps, torch.tensor([action['behavior_logp'] for action in actions],
                              device=hidden.device, dtype=torch.float32)


def token_action_logps(model, hidden, actions, *, chunk_tokens=128, readout=None):
    """Exact masked conditional scores; no invented behavior-density field."""
    if chunk_tokens < 1:
        raise ValueError('native RL loss chunks must be positive')
    from torch.utils.checkpoint import checkpoint
    groups = {}
    for index, action in enumerate(actions):
        groups.setdefault((action['temperature'],tuple(action['allowed_token_ids']) if action['allowed_token_ids'] is not None else None,
                           tuple(action['banned_token_ids']) if action.get('banned_token_ids') is not None else None), []).append(index)
    logps = [None] * len(actions)
    from ..common.stable_softmax import active_policy
    numerics=active_policy()  # bound now: checkpoint recomputation runs in backward
    def score(states,labels,temperature,allowed,banned):
        from ..common.sampling import masked_token_logprobs
        return masked_token_logprobs((readout or model.logits)(states),labels,temperature,allowed=allowed,banned=banned,
                                     policy=numerics)
    from ..common.native_higher_order import capture_reference_execution,active_reference_arithmetic
    if active_reference_arithmetic() is not None:
        from ..model.native_adapters import capture_native_execution
        score=capture_reference_execution(capture_native_execution(score))
    for (temperature,allowed,banned),indices in groups.items():
        for start in range(0,len(indices),chunk_tokens):
            selected=indices[start:start+chunk_tokens]
            queries=torch.tensor([actions[i]['query'] for i in selected],device=hidden.device)
            labels=torch.tensor([actions[i]['token_id'] for i in selected],device=hidden.device)
            values=checkpoint(score,hidden[queries],labels,temperature,allowed,banned,use_reentrant=False)
            for index,value in zip(selected,values.unbind()):logps[index]=value
    return torch.stack(logps)


from .policy_math import CENTERING_FIELDS as _CENTERING_FIELDS


def validate_policy_decision_branches(plan, row):
    """Bind every sampled decision's option coordinates (and its split-tokenization alternatives') to its actual
    graph nodes."""
    from ..data.decision_graph import alternative_node_name, option_node_name
    nodes={node.name:(node,offset) for node,offset in zip(plan.invocations,plan.offsets,strict=True)}
    decisions=row.get('decision_actions') or ()
    by_turn={}
    for action in decisions:
        turn=action.get('turn')
        if turn in by_turn or turn not in row['episode_turns']:
            raise ValueError('decision action has an invalid or duplicate episode turn')
        by_turn[turn]=action
    episode=set(row['episode_turns'])
    for turn in episode:
        prefix=turn+':option:'
        actual={name for name in nodes if name not in episode and name.startswith(prefix)
                and (name[len(prefix):].isdigit() or _alternative_suffix(name[len(prefix):]))}
        action=by_turn.get(turn)
        if action is None:
            if actual:raise ValueError('sampled decision option branches lack their action')
            continue
        options=action.get('options');names=action.get('option_nodes');prompt=action.get('prompt_tokens')
        alternatives=action.get('alternatives',[[] for _ in options or ()])
        alternative_names=action.get('alternative_nodes',[[] for _ in options or ()])
        if (not isinstance(options,list) or len(options)<2 or not isinstance(names,list)
                or names!=[option_node_name(turn,i) for i in range(len(options))]
                or not isinstance(alternatives,list) or len(alternatives)!=len(options)
                or alternative_names!=[[alternative_node_name(turn,i,k) for k in range(len(alts))]
                                       for i,alts in enumerate(alternatives)]
                or set(names)|{n for alts in alternative_names for n in alts}!=actual
                or type(prompt) is not int or prompt<1
                or len(action.get('behavior_logps',()))!=len(options)):
            raise ValueError('sampled decision does not cover its complete option graph')
        prefix_tokens=None;imports=None
        branches=[*zip(names,options,strict=True),
                  *((n,a) for ns,alts in zip(alternative_names,alternatives) for n,a in zip(ns,alts,strict=True))]
        for name,option in branches:
            node,offset=nodes[name]
            if not option or prompt>=len(node.token_ids):raise ValueError('empty decision option branch')
            if prefix_tokens is None:prefix_tokens=node.token_ids[:prompt];imports=node.imports
            if node.token_ids[:prompt]!=prefix_tokens or node.imports!=imports:
                raise ValueError('decision option branches have different prompt or imports')
            if ([token.get('token_id') for token in option]!=list(node.token_ids[prompt:])
                    or any(token.get('local_query')!=prompt+i-1 or token.get('query')!=offset+prompt+i-1
                           or token.get('temperature')!=1. or token.get('allowed_token_ids') is not None
                           or token.get('banned_token_ids') is not None
                           for i,token in enumerate(option))):
                raise ValueError('decision option coordinates differ from their graph')


def _alternative_suffix(rest):
    """Whether ``rest`` (after ``TURN:option:``) names a split-tokenization alternative, ``I:alternative:K``."""
    parts=rest.split(':')
    return len(parts)==3 and parts[0].isdigit() and parts[1]=='alternative' and parts[2].isdigit()


ENGINE_GUARD_SCHEMA = 'natlang.actor-engine-mismatch-guard/1'
# Per-episode bounds on the learner/actor log-probability gap of tokens sampled from an export of the weights in
# another engine (SGLang, llama.cpp). An episode beyond either bound is rejected (logged, no loss terms); the others
# train under the loss's importance correction.
DEFAULT_ENGINE_GUARD = {'schema': ENGINE_GUARD_SCHEMA, 'max_abs_logp': 1.5, 'mean_k3': 0.01}


def actor_export_format(capture):
    """The export a capture was sampled from in another engine (rl.actors ``actor_export``), or None (native)."""
    export = capture.get('actor_export')
    return None if export is None else f"{export['kind']}:{export['format']}"


def engine_guard_declaration(value):
    """Canonical engine-mismatch guard (None -> the default bounds)."""
    value = dict(DEFAULT_ENGINE_GUARD if value is None else value)
    if set(value) != set(DEFAULT_ENGINE_GUARD) or value['schema'] != ENGINE_GUARD_SCHEMA:
        raise ValueError('actor engine guard needs schema, max_abs_logp and mean_k3')
    for key in ('max_abs_logp', 'mean_k3'):
        if type(value[key]) not in (int, float) or not math.isfinite(value[key]) or value[key] <= 0:
            raise ValueError(f'actor engine guard {key} must be a positive finite bound')
        value[key] = float(value[key])
    return value


def engine_mismatch(learner_logp, behavior_logp, guard):
    """Per-episode learner/actor gap of engine-sampled tokens; ``accepted`` applies the guard's bounds.

    k3 = E_q[r - 1 - log r] with r = p_learner/q_actor estimates KL(q_actor || p_learner) from the actor's samples."""
    delta = [float(a) - float(b) for a, b in zip(learner_logp, behavior_logp, strict=True)]
    if not delta or any(not math.isfinite(d) for d in delta):
        raise ValueError('engine mismatch needs finite learner and actor log-probabilities')
    k3 = sum(math.exp(max(min(d, 20.), -20.)) - 1 - d for d in delta) / len(delta)
    result = {'tokens': len(delta), 'max_abs': max(abs(d) for d in delta),
              'mean_abs': sum(abs(d) for d in delta) / len(delta), 'mean_delta': sum(delta) / len(delta),
              'mean_k3': k3}
    result['accepted'] = result['max_abs'] <= guard['max_abs_logp'] and k3 <= guard['mean_k3']
    return result


def behavior_logprob_probe(model, hidden, actions, *, graph_id, policy, destination=None, limit=16, atol=None,
                           decision_actions=(), decision_physical_rows=None):
    """Compare captured behavior scores with the same-model graph's actual masked readout.

    ``limit=None`` checks every action of a complete episode. A finite ``atol``
    makes a mismatch fail before the caller can backpropagate or update.
    """
    import os
    import json
    from pathlib import Path
    from ..common.jsonio import write_json_durable
    if limit is not None and (type(limit) is not int or limit < 1):
        raise ValueError('behavior logprob probe limit must be positive or None')
    if atol is not None and (type(atol) not in (int,float) or not math.isfinite(atol) or atol < 0):
        raise ValueError('behavior logprob parity tolerance must be finite and nonnegative')
    chosen=actions if limit is None else actions[:limit]
    if not chosen and not decision_actions:return None
    rows=[]
    # The readout is bounded independently of the length of the real episode.
    with torch.no_grad():
        for start in range(0,len(chosen),16):
            part=chosen[start:start+16]
            current=token_action_logps(model,hidden,part,chunk_tokens=16).float().cpu().tolist()
            rows.extend({'action_index':start+i,'query':a['query'],'token_id':a['token_id'],
                         'behavior_logp':float(a['behavior_logp']),'learner_logp':float(value),
                         'delta':float(value)-float(a['behavior_logp'])}
                        for i,(a,value) in enumerate(zip(part,current,strict=True)))
    decision_rows=[]
    if decision_actions:
        from .decision_policy import decision_log_policy, remap_decision
        with torch.no_grad():
            for index, action in enumerate(decision_actions):
                options=action['options']
                mapped=action if decision_physical_rows is None else remap_decision(action,decision_physical_rows)
                actual=decision_log_policy(model,hidden,action,queries=mapped['options'],
                    **({'alternative_queries':mapped['alternatives']} if 'alternatives' in mapped else {})
                    ).float().cpu().tolist()
                behavior=[float(x) for x in action['behavior_logps']]
                if len(actual)!=len(behavior):raise ValueError('decision option coverage differs')
                decision_rows.append({'decision_index':index,'turn':action['turn'],'chosen':action['chosen'],
                    'temperature':action['temperature'],'option_nodes':list(action['option_nodes']),
                    'option_token_ids':[[token['token_id'] for token in option] for option in options],
                    'option_queries':[[token['query'] for token in option] for option in options],
                    'behavior_logps':behavior,'learner_logps':actual,
                    'deltas':[float(a)-b for a,b in zip(actual,behavior,strict=True)]})
    if (any(not all(math.isfinite(r[key]) for key in ('behavior_logp','learner_logp','delta')) for r in rows)
            or any(not all(math.isfinite(x) for key in ('behavior_logps','learner_logps','deltas') for x in r[key])
                   for r in decision_rows)):
        raise ValueError('nonfinite captured policy logprob comparison')
    maximum=max([abs(r['delta']) for r in rows]+[abs(d) for r in decision_rows for d in r['deltas']])
    result={'schema':'natlang.native-policy-behavior-logprob-probe/1','graph_id':graph_id,
            'policy':policy,'execution_device':str(hidden.device),
            'positions':rows,'action_count':len(rows),'all_episode_actions':limit is None,
            'max_abs_delta':maximum,'atol':atol,'passed':None if atol is None else maximum<=atol,
            'native_compile':os.environ.get('NATLANG_NATIVE_COMPILE','1'),
            'bf16_reduction':os.environ.get('NATLANG_BF16_REDUCTION','default'),
            'scope':('all captured action tokens of one complete graph; no task-quality proof' if limit is None
                     else f'first at most {limit} captured action tokens of one graph; no task-quality proof')}
    if decision_rows:
        result.update(decision_positions=decision_rows,decision_count=len(decision_rows))
        result['scope']=('all captured action tokens and all option probabilities for every sampled decision in one complete graph; no task-quality proof'
                         if limit is None else 'bounded token actions and all sampled decision option probabilities; no task-quality proof')
    if destination is not None:
        path=Path(destination)
        if path.exists():
            if json.loads(path.read_text())!=result:
                raise ValueError('policy logprob probe destination already contains different evidence')
        else:write_json_durable(path,result)
    if atol is not None and maximum>atol:
        worst=max([('token',r['action_index'],abs(r['delta'])) for r in rows]+
                  [('decision',r['decision_index'],abs(d)) for r in decision_rows for d in r['deltas']],key=lambda x:x[2])
        raise ValueError(f'captured policy logprob parity failed before SGD: graph={graph_id}, '
                         f'{worst[0]}_action={worst[1]}, max_abs_delta={maximum:.9g}, atol={atol:.9g}')
    return result


def behavior_top_k_tensors(actions, k, device):
    """Padded [n, k] sampler top-k IDs (-1) and log q (-inf), truncated to the loss k, with the sampler's exact
    tail mass [n] (1 - sum of the kept head's q; NaN for receipts without the versioned exact-mass field)."""
    from ..common.sampling import decode_top_k_arrays, top_k_mass
    ids = torch.full((len(actions), k), -1, dtype=torch.long)
    logq = torch.full((len(actions), k), float('-inf'), dtype=torch.float32)
    tail = torch.full((len(actions),), float('nan'), dtype=torch.float32)
    for row, action in enumerate(actions):
        receipt = action.get('behavior_top_k')
        if not isinstance(receipt, dict) or receipt.get('k', 0) < k:
            raise ValueError('score-centered action lacks its sampler top-k with k >= the declared loss k')
        values, logps = decode_top_k_arrays({key: value for key, value in receipt.items() if key != 'k'})
        width = min(k, len(values))
        ids[row, :width] = torch.from_numpy(values[:width])
        logq[row, :width] = torch.from_numpy(logps[:width])
        mass = top_k_mass(receipt)
        if mass is not None:  # exact tail of the full receipt plus the (float16) entries dropped by the loss k
            tail[row] = mass[1] + float(torch.from_numpy(logps[width:]).double().exp().sum())
    return ids.to(device), logq.to(device), tail.to(device)


def score_centered_action_loss(model, hidden, actions, advantage, policy_loss, *, chunk_tokens=128, readout=None,
                               top_k=None):
    """Per-action score-centered/1 losses -R U over the same chunked, checkpointed readout as action_logps.

    Every sampled action (all producer and consumer turns of the replayed graph) is scored under its own exact
    temperature/mask law; forced/imported positions are not actions and stay excluded. ``top_k`` optionally
    supplies behavior_top_k_tensors(actions, k, 'cpu') decoded once by the caller.
    """
    if chunk_tokens < 1:
        raise ValueError('native RL loss chunks must be positive')
    from torch.utils.checkpoint import checkpoint
    from .policy_math import score_centered_surrogate, policy_loss_declaration
    if policy_loss_declaration(policy_loss) != policy_loss:
        raise ValueError('score-centered loss requires its canonical declaration')
    a = torch.as_tensor(float(advantage), dtype=torch.float32, device=hidden.device)
    if not torch.isfinite(a):
        raise ValueError('nonfinite advantage')
    groups = {}
    for index, action in enumerate(actions):
        groups.setdefault((action['temperature'],tuple(action['allowed_token_ids']) if action['allowed_token_ids'] is not None else None,
                           tuple(action['banned_token_ids']) if action.get('banned_token_ids') is not None else None), []).append(index)
    terms = [None] * len(actions)
    stats = {name: [] for name in _CENTERING_FIELDS}
    def score(states, labels, behavior, ids, logq, tail_q, temperature, allowed, banned):
        from ..common.sampling import masked_log_distribution
        log_probs = masked_log_distribution((readout or model.logits)(states), temperature, allowed=allowed, banned=banned)
        surrogate, details = score_centered_surrogate(log_probs, labels, behavior, ids, logq,
            importance=policy_loss['importance'], eps=policy_loss['eps'], masked=bool(allowed is not None or banned),
            tail_q=tail_q)
        return (surrogate, *(details[name] for name in _CENTERING_FIELDS))
    from ..common.native_higher_order import capture_reference_execution,active_reference_arithmetic
    if active_reference_arithmetic() is not None:
        from ..model.native_adapters import capture_native_execution
        score=capture_reference_execution(capture_native_execution(score))
    for (temperature, allowed, banned), indices in groups.items():
        for start in range(0, len(indices), chunk_tokens):
            selected = indices[start:start+chunk_tokens]
            chosen = [actions[i] for i in selected]
            queries = torch.tensor([action['query'] for action in chosen], device=hidden.device)
            labels = torch.tensor([action['token_id'] for action in chosen], device=hidden.device)
            behavior = torch.tensor([action['behavior_logp'] for action in chosen], device=hidden.device, dtype=torch.float32)
            if top_k is None:
                ids, logq, tail_q = behavior_top_k_tensors(chosen, policy_loss['k'], hidden.device)
            else:
                rows = torch.tensor(selected)
                ids, logq, tail_q = (value[rows].to(hidden.device) for value in top_k)
            surrogate, *details = checkpoint(score, hidden[queries], labels, behavior, ids, logq, tail_q,
                                             temperature, allowed, banned, use_reentrant=False)
            for index, value in zip(selected, (-a * surrogate).unbind()):
                terms[index] = value
            for name, value in zip(_CENTERING_FIELDS, details):
                stats[name].append(value.detach().float())
    return torch.stack(terms), {name: torch.cat(values) for name, values in stats.items()}


def summarize_score_centering(diagnostics):
    """Mean per-position centering telemetry (rho, alpha, tail masses, w_y, fraction of y inside H)."""
    if not diagnostics:
        return {}
    joined = {name: torch.cat([value[name] for value in diagnostics]) for name in _CENTERING_FIELDS}
    return {'positions': int(joined['rho'].numel()),
            **{name + '_mean': float(value.mean()) for name, value in joined.items()},
            'rho_max': float(joined['rho'].max()), 'w_y_zero_fraction': float((joined['w_y'] == 0).float().mean()),
            'alpha_min': float(joined['alpha'].min()), 'alpha_max': float(joined['alpha'].max()),
            'head_excess_max': float(joined['head_excess'].max()),
            'head_excess_positive_fraction': float((joined['head_excess'] > 0).float().mean())}


def _validate_adapter_transition(engine,before_identity,before_binding,after_identity,after_binding,bundle,archive_owner):
    """One exact current/behavior adapter contract for uniform and call graphs."""
    from types import SimpleNamespace
    from ..model.native_adapters import validate_state_binding
    if before_binding is None:
        if after_binding is not None or before_identity!=engine.native_identity or after_identity!=before_identity:
            raise ValueError('native-policy objective is bound to another exact actor checkpoint')
        return
    validate_state_binding(before_binding,SimpleNamespace(**before_identity))
    if (before_binding['base_native_identity']!=engine.native_identity or after_binding is None
            or len(after_binding['adapters'])!=len(before_binding['adapters'])):
        raise ValueError('native-policy evaluation changed the exact behavior base or adapter scope')
    validate_state_binding(after_binding,SimpleNamespace(**after_identity))
    if after_binding['base_native_identity']!=engine.native_identity:
        raise ValueError('native-policy evaluation changed the exact behavior base or adapter scope')
    if bundle is None:
        raise ValueError('adapted native policy evaluation requires its original behavior artifact bundle')
    from .graph_replay import verified_bundle_bytes
    from ..model.native_artifact import decode_native_tensor_artifact
    checked={}
    def archived(ident):
        if ident not in checked:
            raw=verified_bundle_bytes(bundle[0],ident,policy_id=archive_owner)
            if raw is None:raise ValueError('native-policy archive is missing exact behavior adapter dependencies')
            artifact,actual=decode_native_tensor_artifact(raw)
            if actual!=ident or artifact.native_identity!=engine.native_identity:
                raise ValueError('native-policy behavior adapter archive changed identity')
            checked[ident]=artifact
        return checked[ident]
    for before,after in zip(before_binding['adapters'],after_binding['adapters']):
        if before['scale_hex']!=after['scale_hex']:
            raise ValueError('native-policy evaluation changed an ordered behavior adapter scale')
        behavior=archived(before['id'])
        record=engine.store.get_native_tensor_artifact(after['id'])
        if record is None:raise ValueError('native-policy current adapter coefficients are unavailable')
        current=record.artifact.validate()
        if (behavior.kind!='adapter-coefficients' or current.kind!='adapter-coefficients'
                or current.native_identity!=engine.native_identity or behavior.source_artifact_id!=current.source_artifact_id
                or (behavior.provenance or {}).get('adapter_spec')!=(current.provenance or {}).get('adapter_spec')):
            raise ValueError('native-policy evaluation changed the exact frozen basis or matrix specification')
        spec=(behavior.provenance or {}).get('adapter_spec') or {}
        if spec.get('kind')=='free-lora':
            # Free LoRA carries both factors in its coefficients; there is no separate frozen basis.
            if behavior.source_artifact_id is not None:
                raise ValueError('native-policy free-LoRA behavior adapter names a basis')
            continue
        basis=archived(behavior.source_artifact_id)
        # A nested canonical slice binds the shared canonical basis spec it slices (tune §5.3).
        expected=spec.get('basis_spec') if spec.get('bases')=='nested-canonical-slice-v1' else spec
        if basis.kind!='adapter-basis' or (basis.provenance or {}).get('adapter_spec')!=expected:
            raise ValueError('native-policy behavior archive does not bind its actual frozen basis')


_ADMITTED_OBJECTIVE = {}


def _admitted_objective(path):
    """(sha256 of the file bytes, parsed spec) of an admitted objective file.

    A policy update opens its objective several times in one process (admission, capacity request, trainer,
    capacity identity). The file is large (per-action sampler top-k), so its parse is shared by file hash; the
    parsed spec is read-only by contract (nothing mutates rows or actions)."""
    import hashlib
    import json
    data = path.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    cached = _ADMITTED_OBJECTIVE.get(str(path))
    if cached is not None and cached[0] == digest:
        return cached
    _ADMITTED_OBJECTIVE.clear()  # keep at most one parsed objective alive
    value = (digest, json.loads(data))
    _ADMITTED_OBJECTIVE[str(path)] = value
    return value


def efficiency_only_update_scale(objective, examples):
    """Scale the optimizer only when every graph has solely bounded cost signal."""
    spec=getattr(objective,'spec',{})
    if spec.get('efficiency_update_control')!={'schema':'natlang.efficiency-only-update-scaling/1','maximum':0.05}:
        return 1.
    rows=getattr(objective,'rows',{})
    policy=getattr(objective,'policy_loss',None) or {}
    scales=[]
    for example in examples:
        row=rows.get(example.id) or {};scale=row.get('efficiency_only_update_scale')
        if scale is None:return 1.
        info=row.get('jolt') or {}
        if (policy.get('schema')=='jolt-plus/1' and info.get('privileged') is not None
                and policy['beta_s' if info.get('role','student')=='student' else 'beta_t']):
            return 1.
        scales.append(scale)
    return max(scales) if scales else 1.


class NativePolicyObjective:
    """Native GRPO/RFT loss plugged into the shared native trainer's ONE forward."""
    def __init__(self, spec_path):
        import json
        from pathlib import Path
        self.path = Path(spec_path).resolve()
        self.file_sha256, self.spec = _admitted_objective(self.path)
        if (self.spec.get('schema') not in {'natlang.native-policy-objective/1','natlang.native-policy-objective/2'}
                or self.spec.get('kind') != 'native-policy' or self.spec.get('mode') not in {'grpo', 'rft'}):
            raise ValueError('native policy objective schema/kind/mode is unsupported')
        self.rows = self.spec['rows']
        if not self.rows:
            raise ValueError('native policy objective has no admitted episodes')
        control=self.spec.get('efficiency_update_control')
        if control is not None and control!={'schema':'natlang.efficiency-only-update-scaling/1','maximum':0.05}:
            raise ValueError('native policy objective has an invalid efficiency update control')
        for row in self.rows.values():
            scale=row.get('efficiency_only_update_scale')
            if scale is not None and (control is None or type(scale) not in (int,float)
                    or not math.isfinite(scale) or not 0 < scale <= .05
                    or abs(row.get('advantage',float('inf'))) > scale + 1e-12):
                raise ValueError('native policy objective has an invalid efficiency-only scale')
        from .policy_math import policy_loss_declaration
        self.policy_loss = self.spec.get('policy_loss')
        if 'policy_loss' in self.spec and (self.spec['mode'] != 'grpo'
                or policy_loss_declaration(self.policy_loss) != self.policy_loss):
            raise ValueError('native policy objective declares a noncanonical or inapplicable policy loss')
        for row in self.rows.values():
            require_policy_loss_actions(row['actions'], self.policy_loss)
        self._top_k_cache = {}  # decoded sampler top-k per admitted row (immutable objective bytes)
        for row in self.rows.values():
            names = row.get('episode_turns')
            if (not isinstance(names, list) or not names
                    or any(not isinstance(name, str) or not name for name in names)
                    or len(names) != len(set(names))):
                raise ValueError('native policy objective needs its complete admitted episode-turn inventory')
            weight = row.get('rft_weight')
            if weight is not None and (self.spec['mode'] != 'rft' or type(weight) not in (int, float)
                                       or not 1 < weight <= 2):
                raise ValueError('native policy objective rft_weight is a self-distillation return in (1, 2]')
        self.behavior_policy=self.spec.get('behavior_policy') if self.spec['schema']=='natlang.native-policy-objective/2' else None
        if self.spec['schema']=='natlang.native-policy-objective/2':
            self.identity=self.spec['base_native_identity']
            validate_invocation_behavior_policy(self.behavior_policy,self.identity)
            from ..common.hashing import canonical_json_sha256_hex
            if ('policy' in self.spec or self.spec.get('adapter_binding') is not None
                    or self.spec.get('behavior_policy_sha256')!=canonical_json_sha256_hex(self.behavior_policy)):
                raise ValueError('native invocation objective must retain its exact behavior descriptor, not one effective model')
            for key,row in self.rows.items():
                if key not in self.behavior_policy['episodes'] or row.get('invocation_actors')!=self.behavior_policy['episodes'][key]:
                    raise ValueError('native invocation objective row changed its captured behavior actor inventory')
            self.archive_owner=self.spec['behavior_policy_sha256']
        else:
            self.identity=self.spec['policy']
            self.archive_owner=self.identity['checkpoint_sha256']
        self.actors=self.spec.get('actors')
        self.engine_guard=(engine_guard_declaration(self.spec['actor_engine_guard'])
                           if 'actor_engine_guard' in self.spec else None)
        if self.engine_guard is None and any('actor_export' in action for row in self.rows.values()
                                             for action in (*(row.get('actions') or ()), *(row.get('decision_actions') or ()))):
            raise ValueError('engine-sampled native policy rows need their declared engine-mismatch guard')
        self.engine_guard_records=[]
        if 'actors' in self.spec:
            from .actors import actor_declaration
            if (self.behavior_policy is not None
                    or actor_declaration(self.actors, learner_identity=self.identity) != self.actors
                    or not any('actor_checkpoint_sha256' in row for row in self.rows.values())):
                raise ValueError('native policy objective declares a noncanonical or unused stale actor inventory')
        if any(row.get('actor_checkpoint_sha256') not in (self.actors or {}).get('actors', {})
               for row in self.rows.values() if 'actor_checkpoint_sha256' in row):
            raise ValueError('native policy objective row names an undeclared actor')
        self.bound_example=None
        self.evaluation_invocation_actors=None
        self.adapter_binding = self.spec.get('adapter_binding')
        if self.adapter_binding is not None:
            from types import SimpleNamespace
            from ..model.native_adapters import validate_state_binding
            validate_state_binding(self.adapter_binding, SimpleNamespace(**self.identity))
        self.evaluation_identity = self.identity
        self.evaluation_adapter_binding = self.adapter_binding
        self.initial_checkpoint_sha256 = None
        self.bundle = None
        self.native_bundle_store = None
        self.external_state_overrides = {}
        self.engine = None
        self.native_state_modes = {}
        self.evaluation_external_contracts = {}
        if self.spec.get('block_bundle'):
            bundle_path = Path(self.spec['block_bundle']).resolve()
            self.bundle = (bundle_path, json.loads(bundle_path.read_text()))
            if self.actors is not None and self.bundle[1].get('policy_id') in self.actors['actors']:
                self.archive_owner = self.bundle[1]['policy_id']  # the declared actor that collected the archive
            if (self.bundle[1].get('schema') != 'natlang.rl-block-bundle/1'
                    or self.bundle[1].get('policy_id') != self.archive_owner):
                raise ValueError('native objective archive belongs to a different actor policy')
            from .graph_replay import NativeBundleStore
            self.native_bundle_store=NativeBundleStore(bundle_path,policy_id=self.archive_owner,manifest=self.bundle[1])
        if self.behavior_policy is not None and self.bundle is None:
            raise ValueError('native invocation policy requires its immutable actor bundle')

    def binding(self):
        import json
        from ..common.hashing import canonical_json_sha256_hex,sha256_file_hex_cached
        # The spec was parsed from exactly the bytes with file_sha256: an unchanged file hash is an unchanged spec.
        if sha256_file_hex_cached(self.path,trust_archive_receipt=False)!=self.file_sha256:
            raise ValueError('native policy objective changed after admission')
        result={'kind':'native-policy','sha256':sha256_file_hex_cached(self.path),'mode':self.spec['mode'],
                **({'policy_loss':self.policy_loss} if self.policy_loss is not None else {})}
        if self.bundle is not None:
            path,manifest=self.bundle
            if canonical_json_sha256_hex(json.loads(path.read_text()))!=canonical_json_sha256_hex(manifest):
                raise ValueError('native policy archive changed after admission')
            result['block_bundle']={'path':str(path),'sha256':sha256_file_hex_cached(path)}
        return result

    def bind_initial_checkpoint(self, checkpoint_sha256):
        """Bind the actual learner's loaded full-state bytes, including partial resumes."""
        import re
        if not isinstance(checkpoint_sha256,str) or not re.fullmatch('[0-9a-f]{64}',checkpoint_sha256):
            raise ValueError('native policy replay requires the exact loaded checkpoint SHA-256')
        self.initial_checkpoint_sha256=checkpoint_sha256

    def can_compare_behavior_actor(self, row):
        """Same-policy comparison is invalid after a committed learner update."""
        return (self.initial_checkpoint_sha256==self.identity['checkpoint_sha256']
                and row.get('actor_checkpoint_sha256',self.identity['checkpoint_sha256'])==self.initial_checkpoint_sha256
                and self.behavior_policy is None and self.evaluation_identity==self.identity
                and self.evaluation_adapter_binding==self.adapter_binding)

    def bind_actor(self, engine, *, example=None):
        """Separate immutable sampled behavior from current same-basis coefficients."""
        from ..model.native_adapters import execution_identity, execution_binding, SCHEMA
        self.engine = engine
        self.bind_initial_checkpoint(engine.native_identity['checkpoint_sha256'])
        if self.behavior_policy is not None:
            if example is None:raise ValueError('native invocation policy needs its exact source graph during actor binding')
            from ..model.native_actor_graph import invocation_actor_bank
            from ..common.hashing import canonical_json_sha256_hex
            bank=invocation_actor_bank(engine.shared_model.port)
            row=self.rows.get(example.id)
            if (bank is None or bank.engine is not engine or row is None
                    or canonical_json_sha256_hex(graph_identity(example))!=row['graph_sha256']):
                raise ValueError('native invocation policy needs its exact source graph and actual actor bank')
            before=row['invocation_actors']
            from .jolt import actor_sources
            sources=actor_sources(row)
            names=getattr(bank,'source_names',{name:name for name in bank.actors})
            if set(names)!=set(sources) or set(names.values())!=set(bank.actors):
                raise ValueError('native invocation current actor inventory differs from its behavior graph')
            current_receipt=bank.receipt()
            current_by_source = {}
            for name,source in sources.items():
                actor = before['invocations'][source]
                after=current_receipt['invocations'][names[name]]
                if source in current_by_source and current_by_source[source] != after:
                    raise ValueError('native invocation twin or decision option runs another actor than its sampled invocation')
                current_by_source[source] = after
                _validate_adapter_transition(engine,actor['native_identity'],actor['adapter_binding'],
                    after['native_identity'],after['adapter_binding'],self.bundle,self.archive_owner)
            self.bound_example=example.id
            self.evaluation_invocation_actors=current_receipt
            self.invocation_source_names=dict(names)
            return
        from ..model.native_actor_graph import invocation_actor_bank
        if invocation_actor_bank(engine.shared_model.port) is not None:
            raise ValueError('per-invocation policy execution requires its versioned actual behavior descriptor')
        current = execution_identity(engine)
        active = execution_binding(engine)
        if self.adapter_binding is None:
            if current != self.identity or active:
                raise ValueError('native-policy objective is bound to another exact actor checkpoint')
            self.evaluation_identity, self.evaluation_adapter_binding = current, None
            return
        current_binding={'schema':SCHEMA,'base_native_identity':dict(engine.native_identity),'adapters':active} if active else None
        _validate_adapter_transition(engine,self.identity,self.adapter_binding,current,current_binding,self.bundle,self.archive_owner)
        self.evaluation_identity,self.evaluation_adapter_binding=current,current_binding

    def _invocation_external_contracts(self, example, name, binding, block):
        """Verify each actual imported occurrence against its own behavior/current actor."""
        from ..model.native_actor_graph import invocation_actor_bank
        from ..model.native_adapters import adapter_state_input_receipt, validate_adapter_state_receipt, SAME_BASE_STATE_MODE
        bank=invocation_actor_bank(self.engine.shared_model.port)
        if bank is None or bank.receipt()!=self.evaluation_invocation_actors:
            raise ValueError('native invocation external state requires the exact current actor bank')
        from .jolt import actor_sources, twin_sources
        sources=actor_sources(self.rows[example.id])
        twins=twin_sources(self.rows[example.id])
        captured=self.rows[example.id].get('external_invocations',{}).get(name)
        occurrences=[(node,span) for node in example.plan.invocations for span in node.imports if span.source==name]
        # A JOLT+ twin's import is the stop-gradient target of its sampled occurrence, not another behavior
        # observation: it runs its sampled invocation's actor at its own (block-shifted) position.
        sampled_count=sum(node.name not in twins for node,_ in occurrences)
        if (not isinstance(captured,list) or len(captured)!=sampled_count or not captured):
            raise ValueError('native invocation external observation lost its exact consumer occurrence inventory')
        mode=self.native_state_modes.get(binding['id'])
        if mode is not None and mode!=SAME_BASE_STATE_MODE:
            raise ValueError('same-base adapter-state evaluation requires its actual behavior consumption receipt')
        before_actors=self.rows[example.id]['invocation_actors']['invocations']
        remaining=list(captured)
        for node,span in occurrences:
            occurrence=None if node.name in twins else remaining.pop(0)
            if occurrence is not None and (set(occurrence)!={'invocation','at','receipt'} or occurrence['invocation']!=node.name
                    or occurrence['at']!=span.at or span.start!=0 or span.stop!=len(block.token_ids)):
                raise ValueError('native invocation external observation changed its exact consumer or imported span')
            before=before_actors[sources[node.name]]
            packed_name=self.invocation_source_names[node.name]
            after=self.evaluation_invocation_actors['invocations'][packed_name]
            receipt=occurrence['receipt'] if occurrence is not None else None
            # Import order, including earlier spans at the same own-token
            # position, is the causal logical position used by the Engine.
            position=span.at
            for prior in node.imports:
                if prior is span:break
                position+=prior.stop-prior.start
            if receipt is not None:
                validate_adapter_state_receipt(block,receipt,target_identity=before['native_identity'],target_binding=before['adapter_binding'])
                if receipt['target_position_start']!=position:
                    raise ValueError('native invocation external observation changed its actual logical position')
            elif occurrence is not None:
                block.require_native(**before['native_identity'])
                if block.adapter_binding!=before['adapter_binding']:
                    raise ValueError('native invocation strict behavior observation changed its adapter binding')
            if mode is not None:
                if occurrence is not None and receipt is None:
                    raise ValueError('same-base adapter-state evaluation requires its actual behavior consumption receipt')
                current=bank.execute(packed_name,lambda:adapter_state_input_receipt(self.engine,block,binding['id'],target_position_start=position))
                self.evaluation_external_contracts[f'{example.id}:{name}:{len(self.evaluation_external_contracts)}']={
                    'invocation':node.name,'input_name':name,**current}
            else:
                if before!=after:
                    raise ValueError('changed adapter policy with external behavior KV requires a fresh rollout under strict transport; same-base adapter-state transport must be explicitly supported and requested')
                block.require_native(**after['native_identity'])
                if block.adapter_binding!=after['adapter_binding']:
                    raise ValueError('native invocation strict current observation changed its adapter binding')

    def shares_causal_prefixes(self, examples):
        """Exact causal-prefix packing applies: plain token readouts at remapped query rows only.

        Per-invocation actors and archived external states address the original invocation names/layout and retain
        the unshared plan."""
        return (self.behavior_policy is None
                and not any(getattr(example, 'external_states', None) for example in examples))

    def forward_inputs(self, context):
        blocks, identities = {}, {}
        self.evaluation_external_contracts = {}
        for example in context['examples']:
            if example.id not in self.rows:
                raise ValueError('native objective has no captured policy row for this graph')
            for name, binding in example.external_states.items():
                if self.bundle is None:
                    raise ValueError('native RL external observations require their durable state bundle')
                block=self.native_bundle_store.state(binding['id'])
                block_id=binding['id']
                receipts = self.rows[example.id].get('external_consumption_receipts', {}).get(name)
                mode = self.native_state_modes.get(binding['id'])
                if self.behavior_policy is not None:
                    self._invocation_external_contracts(example,name,binding,block)
                elif mode is not None:
                    from ..model.native_adapters import adapter_state_input_receipt, validate_adapter_state_receipt, SAME_BASE_STATE_MODE
                    if mode != SAME_BASE_STATE_MODE or not isinstance(receipts, list) or not receipts or self.engine is None:
                        raise ValueError('same-base adapter-state evaluation requires its actual behavior consumption receipt')
                    for receipt in receipts:
                        validate_adapter_state_receipt(block, receipt, target_identity=self.identity, target_binding=self.adapter_binding)
                        adapter_state_input_receipt(self.engine, block, binding['id'], target_position_start=receipt['target_position_start'])
                else:
                    if self.evaluation_identity != self.identity:
                        raise ValueError('changed adapter policy with external behavior KV requires a fresh rollout under strict transport; same-base adapter-state transport must be explicitly supported and requested')
                    block.require_native(**self.identity)
                source_identity = {key: getattr(block, key) for key in self.identity}
                if block_id != binding['id'] or len(block.token_ids) != binding['token_count']:
                    raise ValueError('native RL archived state differs from graph input binding')
                override = self.external_state_overrides.get(binding['id'])
                if override is not None:
                    override.require_native(**source_identity)
                    if len(override.token_ids) != binding['token_count']:
                        raise ValueError('native RL state-gradient override differs from admitted graph binding')
                    block = override
                packed_name = context['external_names'][example.id][name]
                blocks[packed_name] = block
                identities[packed_name] = source_identity
        return {'external_blocks': blocks, 'external_identity': identities} if blocks else {}

    def planned_actions(self, examples):
        """Admitted sampled tokens + decisions of these graphs: the update's declared normalization mass.

        The policy loss is a global action mean over the complete optimizer update. Each micro-batch returns its
        action sum over its own planned mass and the trainer weights it by planned/total, so the update gradient
        does not depend on how graphs are packed into micro-batches. Guard-rejected episodes stay in the
        denominator and contribute zero."""
        return sum(len(self.rows[example.id]['actions']) + len(self.rows[example.id].get('decision_actions') or ())
                   for example in examples)

    def __call__(self, model, result, context):
        from .policy_math import clipped_token_loss
        from ..model.native_adapters import require_model_execution_actor
        if self.behavior_policy is None:
            require_model_execution_actor(model, self.evaluation_identity, self.evaluation_adapter_binding)
        else:
            from ..model.native_actor_graph import invocation_actor_bank
            bank=invocation_actor_bank(model.port)
            if (self.bound_example is None or len(context['examples'])!=1 or context['examples'][0].id!=self.bound_example
                    or bank is None or bank.receipt()!=self.evaluation_invocation_actors
                    or result.get('invocation_actors')!=self.evaluation_invocation_actors):
                raise ValueError('native invocation objective requires its actual bound current actor graph')
            example=context['examples'][0]
            bounds=context['row_offsets'][example.id]
            actual=context['plan'].invocations[bounds['node_start']:bounds['node_stop']]
            names={before.name:after.name for before,after in zip(example.plan.invocations,actual)}
            if names!=self.invocation_source_names:
                raise ValueError('native invocation objective actor names differ from exact packed ownership')
        hidden = result['h_final'][0]
        decision_probe_required=any(native_sampled_actions(row.get('decision_actions')) and self.can_compare_behavior_actor(row)
                                    for row in self.rows.values())
        if (not getattr(self,'_behavior_logprob_probe_done',False)
                and any((native_sampled_actions(row.get('actions')) or native_sampled_actions(row.get('decision_actions'))) and self.can_compare_behavior_actor(row) for row in self.rows.values())
                and not any((native_sampled_actions(self.rows[example.id].get('decision_actions')) if decision_probe_required else
                             (native_sampled_actions(self.rows[example.id].get('actions')) or native_sampled_actions(self.rows[example.id].get('decision_actions'))))
                            and self.can_compare_behavior_actor(self.rows[example.id])
                            for example in context['examples'])):
            raise ValueError('first native learner forward must include a same-actor episode with required decisions for pre-SGD logprob parity')
        losses, count, diagnostics, jolt_parts = [], 0, [], []
        decision_count = 0
        engine_records = []
        for example in context['examples']:
            row = self.rows[example.id]
            if set(row.get('graph_nodes', row['episode_turns'])) | set((row.get('jolt') or {}).get('twin_turns', ())) != {
                    node.name for node in example.plan.invocations}:
                raise ValueError('native policy graph omits or adds an admitted episode turn')
            # Bind objective coordinates to the exact source graph and masks,
            # rather than accepting same-shaped replacement training rows.
            from ..common.hashing import canonical_json_sha256_hex
            if canonical_json_sha256_hex(graph_identity(example)) != row['graph_sha256']:
                raise ValueError('native policy graph/masks differ from admitted objective coordinates')
            validate_policy_decision_branches(example.plan,row)
            rows = _physical_rows(context, example)
            actions = [{**action, 'query': rows[action['query']],
                        'allowed_token_ids': tuple(action['allowed_token_ids'])
                            if action['allowed_token_ids'] is not None else None}
                       for action in row['actions']]
            import os
            probe=os.environ.get('NATLANG_POLICY_LOGPROB_RECEIPT')
            # The first unchanged-actor forward is a real pre-SGD parity gate,
            # including every sampled action in this complete episode. Off-policy
            # continuations have genuinely different weights and cannot use it.
            same_actor=self.can_compare_behavior_actor(row)
            # Tokens sampled by the native engine keep the exact replay gate; tokens sampled from an export in
            # another engine (SGLang, llama.cpp) are recomputed here and guarded per episode instead.
            native_actions=native_sampled_actions(actions)
            engine_actions=[action for action in actions if 'actor_export' in action]
            native_decisions=native_sampled_actions(row.get('decision_actions'))
            engine_decisions=[action for action in row.get('decision_actions') or () if 'actor_export' in action]
            if (same_actor and (native_actions or native_decisions)
                    and (not decision_probe_required or native_decisions)
                    and not getattr(self,'_behavior_logprob_probe_done',False)):
                behavior_logprob_probe(model,hidden,native_actions,graph_id=example.id,policy=self.identity,
                    destination=probe,limit=None,atol=1e-4,decision_actions=native_decisions,
                    decision_physical_rows=rows)
                self._behavior_logprob_probe_done=True
            if engine_actions or engine_decisions:
                record=self._engine_guard(model,hidden,example.id,engine_actions,same_actor,
                                          decisions=engine_decisions,physical_rows=rows)
                engine_records.append(record)
                if not record['accepted']:
                    continue
            parts_before = len(jolt_parts)
            if not actions:
                terms = hidden.new_zeros((0,), dtype=torch.float32)
            elif self.policy_loss is not None and self.policy_loss['schema'] == 'jolt-plus/1':
                from .jolt import jolt_action_loss
                if example.id not in self._top_k_cache:
                    self._top_k_cache[example.id] = behavior_top_k_tensors(row['actions'],
                        self.policy_loss['outcome']['k'], 'cpu')
                actions = [{**action, **({'twin_query': rows[action['twin_query']]} if 'twin_query' in action else {})}
                           for action in actions]
                terms, parts = jolt_action_loss(model, hidden, actions, row, self.policy_loss,
                    chunk_tokens=self.spec.get('chunk_tokens', 128), top_k=self._top_k_cache[example.id])
                centered = parts.pop('centering', None)
                if centered:
                    diagnostics.append(centered)  # JOLT's outcome term is the same centered estimator: same telemetry
                jolt_parts.append(parts)
            elif self.policy_loss is not None:
                if example.id not in self._top_k_cache:
                    self._top_k_cache[example.id] = behavior_top_k_tensors(row['actions'], self.policy_loss['k'], 'cpu')
                terms, centered = score_centered_action_loss(model, hidden, actions, row['advantage'],
                    self.policy_loss, chunk_tokens=self.spec.get('chunk_tokens', 128),
                    top_k=self._top_k_cache[example.id])
                diagnostics.append(centered)
            else:
                logps, behavior = action_logps(model, hidden, actions,
                                              chunk_tokens=self.spec.get('chunk_tokens', 128))
                terms = (-logps if self.spec['mode'] == 'rft' else clipped_token_loss(logps, behavior,
                    row['advantage'], clip_low=self.spec.get('clip_low', .2), clip_high=self.spec.get('clip_high', .28)))
            decisions = row.get('decision_actions') or ()
            if decisions:
                from .decision_policy import decision_policy_terms
                jolt = self.policy_loss is not None and self.policy_loss['schema'] == 'jolt-plus/1'
                info = row.get('jolt') or {}
                beta = ((self.policy_loss['beta_s'] if info.get('role', 'student') == 'student'
                         else self.policy_loss['beta_t']) if jolt and info.get('privileged') is not None else 0.)
                from .decision_policy import remap_decision
                remap = lambda options: [[{**item, 'query': rows[item['query']]} for item in option]
                                         for option in options]
                decisions = [remap_decision(action, rows) for action in decisions]
                decided, kl_sum = decision_policy_terms(model, hidden, decisions, advantage=row['advantage'],
                    mode=self.spec['mode'], policy_loss=self.policy_loss,
                    chunk_tokens=self.spec.get('chunk_tokens', 128),
                    twin=[remap(action['twin_options']) if action.get('twin_options') is not None else None
                          for action in decisions], beta=beta, student=info.get('role', 'student') == 'student')
                terms = torch.cat([terms, decided]) if len(actions) else decided
                decision_count += len(decisions)
                if len(jolt_parts) > parts_before:
                    jolt_parts[-1]['kl_sum'] += kl_sum
                    jolt_parts[-1]['positions'] += len(decisions)
            if self.spec['mode'] == 'rft' and 'rft_weight' in row:
                terms = terms * float(row['rft_weight'])
            losses.append(terms.sum()); count += len(actions) + len(decisions)
        engine_summary=summarize_engine_guard(engine_records) if engine_records else None
        if count == 0:
            if engine_records and not any(record['accepted'] for record in engine_records):
                # Every episode of this batch was rejected by the engine-mismatch guard: no update direction.
                return hidden.float().sum() * 0., {'sampled_tokens': 0, 'sampled_decisions': 0, 'episodes': 0,
                    'objective': self.spec['mode'], 'engine_guard': engine_summary}
            if not engine_records and all(not self.rows[example.id].get('actions') and not self.rows[example.id].get('decision_actions')
                                          for example in context['examples']):
                # Every row of this batch was admitted with no sampled action (w5 round 1, 2026-11-10: a decision
                # episode whose four turns carried samples but no admitted action): no update direction, recorded.
                # Same detail fields as the engine-rejected batch: accumulated micro-batches must agree on fields.
                import json
                print(json.dumps({'kind': 'native_objective_empty_batch',
                                  'graphs': [example.id for example in context['examples']]}), flush=True)
                return hidden.float().sum() * 0., {'sampled_tokens': 0, 'sampled_decisions': 0, 'episodes': 0,
                    'objective': self.spec['mode']}
            raise ValueError('native objective batch has no actual sampled actions')
        from .jolt import summarize_jolt
        return torch.stack(losses).sum() / self.planned_actions(context['examples']), {'sampled_tokens': count - decision_count,
            'sampled_decisions': decision_count,
            'episodes': len(losses), 'objective': self.spec['mode'],
            **({'policy_loss': self.policy_loss['schema']} if self.policy_loss is not None else {}),
            **({'score_centering': summarize_score_centering(diagnostics)} if diagnostics else {}),
            **({'jolt': summarize_jolt(jolt_parts, count)} if jolt_parts else {}),
            **({'engine_guard': engine_summary} if engine_summary is not None else {}),
            **({'codec_execution':result['codec_execution']} if 'codec_execution' in result else {})}

    def _engine_guard(self, model, hidden, graph_id, actions, same_actor, *, decisions=(), physical_rows=None):
        """Recompute every engine-sampled token and engine-scored decision option of one episode and apply the
        declared mismatch guard (a decision contributes the log-policy of each of its options)."""
        import os
        learner=[]
        behavior=[action['behavior_logp'] for action in actions]
        with torch.no_grad():
            for start in range(0,len(actions),16):
                learner.extend(token_action_logps(model,hidden,actions[start:start+16],chunk_tokens=16).float().cpu().tolist())
            if decisions:
                from .decision_policy import decision_log_policy
                from .decision_policy import remap_decision
                for action in decisions:
                    mapped=action if physical_rows is None else remap_decision(action,physical_rows)
                    actual=decision_log_policy(model,hidden,action,queries=mapped['options'],
                        **({'alternative_queries':mapped['alternatives']} if 'alternatives' in mapped else {})
                        ).float().cpu().tolist()
                    if len(actual)!=len(action['behavior_logps']):raise ValueError('decision option coverage differs')
                    learner.extend(actual); behavior.extend(float(x) for x in action['behavior_logps'])
        record={'schema':'natlang.actor-engine-mismatch/1','graph_id':graph_id,
                'exports':sorted({action['actor_export'] for action in (*actions,*decisions)}),'same_actor':bool(same_actor),
                **({'decisions':len(decisions)} if decisions else {}),
                **engine_mismatch(learner,behavior,self.engine_guard),
                'guard':self.engine_guard}
        self.engine_guard_records.append(record)
        log=os.environ.get('NATLANG_ENGINE_GUARD_LOG')
        if log:
            import json
            with open(log,'a') as handle:
                handle.write(json.dumps(record,sort_keys=True)+'\n')
                handle.flush(); os.fsync(handle.fileno())
        return record


def native_sampled_actions(actions):
    """Actions sampled by the native engine itself (the exact replay gate's scope)."""
    return [action for action in actions or () if 'actor_export' not in action]


def summarize_engine_guard(records):
    return {'episodes': len(records), 'rejected': sum(not record['accepted'] for record in records),
            'tokens': sum(record['tokens'] for record in records),
            'max_abs': max(record['max_abs'] for record in records),
            'mean_abs': sum(record['mean_abs'] * record['tokens'] for record in records)
                        / max(1, sum(record['tokens'] for record in records)),
            'max_mean_k3': max(record['mean_k3'] for record in records)}


def merge_engine_guard(summaries):
    """One accumulated update's engine-guard summary from its micro-batches' summaries (None: no engine episodes)."""
    summaries = [item for item in summaries if item is not None]
    if not summaries:
        return None
    tokens = sum(item['tokens'] for item in summaries)
    return {'episodes': sum(item['episodes'] for item in summaries),
            'rejected': sum(item['rejected'] for item in summaries), 'tokens': tokens,
            'max_abs': max(item['max_abs'] for item in summaries),
            'mean_abs': sum(item['mean_abs'] * item['tokens'] for item in summaries) / max(1, tokens),
            'max_mean_k3': max(item['max_mean_k3'] for item in summaries)}


def _physical_rows(context, example):
    """The example's original-token -> packed physical row map (exact causal-prefix sharing or plain offsets)."""
    rows = context.get('physical_rows', {}).get(example.id)
    if rows is not None:
        return rows
    offset = context['row_offsets'][example.id]['physical_start']
    return range(offset, offset + example.plan.token_count)


def require_policy_loss_actions(actions, policy_loss):
    """Every sampled action of a score-centered objective carries its sampler top-k with at least the loss k."""
    if policy_loss is None:
        return
    k = policy_loss['outcome']['k'] if policy_loss['schema'] == 'jolt-plus/1' else policy_loss['k']
    for action in actions:
        receipt = action.get('behavior_top_k')
        if not isinstance(receipt, dict) or type(receipt.get('k')) is not int or receipt['k'] < k:
            raise ValueError('score-centered RL needs every sampled position to carry its sampler top-k log-probs '
                             'with k >= the declared loss k; recollect with x_natlang_rl_top_k')


def graph_identity(example):
    """Content identity excludes derived padding/compiler layouts, includes every semantic mask and edge."""
    from ..model.native_graph_plan import invocation_dict
    return {'id': example.id, 'split': example.split, 'source_groups': list(example.source_groups),
            'tokenizer_fingerprint': example.tokenizer_fingerprint,
            'nodes': [invocation_dict(node) for node in example.plan.invocations],
            'target_weights': list(example.target_weights), 'external_states': example.external_states}


from ..model.native_actor_graph import validate_invocation_behavior_policy


def _require_scored_training_episode(rollout, identity,*,actors=None):
    quality = rollout.get('reward', {}).get('quality') if isinstance(rollout.get('reward'), dict) else None
    actor = (rollout.get('policy') or {}).get('checkpoint_sha256')
    if (rollout.get('split') != 'train' or rollout.get('training_admission') not in (None, 'grpo')
            or type(quality) not in (int, float) or not 0 <= quality <= 1
            or actor != identity['checkpoint_sha256'] and actor not in (actors or {}).get('actors', {})):
        raise ValueError('native RL requires exact scored train-only actor episodes')
    bonus = rollout['reward'].get('neuralese_bonus')
    if bonus is not None and (type(bonus) not in (int, float) or not 0 < bonus <= 1 or quality != 1):
        raise ValueError('native RL Neuralese-use bonus belongs only to correct episodes and lies in (0, 1]')
    efficiency = rollout['reward'].get('execution_efficiency')
    if efficiency is not None:
        from .rollout_math import execution_efficiency_cost, execution_efficiency_counters, grounded_failure_report_credit
        if (not isinstance(efficiency, dict) or type(efficiency.get('model_calls')) is not int
                or efficiency['model_calls'] != len(rollout.get('turns') or [])
                or (efficiency.get('generated_tokens') is not None and
                    (type(efficiency['generated_tokens']) is not int or efficiency['generated_tokens'] < 0))
                or type(efficiency.get('repeated_actions')) is not int or efficiency['repeated_actions'] < 0
                or type(efficiency.get('weight')) not in (int, float)
                or not math.isfinite(efficiency['weight']) or not 0 <= efficiency['weight'] <= 1
                or type(efficiency.get('cost')) not in (int, float)
                or not math.isfinite(efficiency['cost']) or not 0 <= efficiency['cost'] <= .05):
            raise ValueError('native RL execution-efficiency telemetry is malformed or exceeds its cost cap')
        expected_cost = execution_efficiency_cost(model_calls=efficiency['model_calls'],
            generated_tokens=efficiency['generated_tokens'], repeated_actions=efficiency['repeated_actions'],
            weight=efficiency['weight'],policy=efficiency.get('policy','bounded-clipped-v1'))
        if not math.isclose(efficiency['cost'], expected_cost, rel_tol=0, abs_tol=1e-12):
            raise ValueError('native RL execution-efficiency cost differs from its captured counters')
        credit = efficiency.get('failure_report_credit')
        if credit is not None and (type(credit) not in (int, float) or credit != grounded_failure_report_credit(rollout.get('turns') or [])):
            raise ValueError('native RL failure-report credit differs from linked execution evidence')
        observed = execution_efficiency_counters(rollout.get('turns') or [])
        if any(efficiency[field] != observed[field]
               for field in ('model_calls', 'generated_tokens', 'repeated_actions')):
            raise ValueError('native RL execution-efficiency counters differ from captured whole-graph turns')
    if not rollout.get('task_id') or not rollout.get('turns') or any(
            not (turn.get('replay') or {}).get('raw_calls_retained') for turn in rollout['turns']):
        raise ValueError('native RL episode lacks task identity or exact raw-call replay')
    from .episode_graph import validate_rollout_graph
    validate_rollout_graph(rollout)


def _rollout_source_custody(rollout):
    """Return the authenticated packet source labels, or explicitly mark a historical unbound row.

    New score exports carry both the packet artifact and exact JSONL-row digests.
    A partial or inconsistent binding is corruption and must fail closed. Old
    immutable rollout/1 records remain readable, but their synthetic task ID is
    labeled as legacy-unbound rather than mistaken for an upstream source group.
    """
    custody = rollout.get('source_custody')
    task_id = rollout.get('task_id')
    if custody is None:
        return {'status': 'legacy-unbound', 'task_id': task_id,
                'source_groups': ['s7-task:' + task_id]}
    if (not isinstance(custody, dict) or custody.get('schema') != 'natlang.rollout-source-custody/1' or
            custody.get('task_id') != task_id):
        raise ValueError('rollout packet source custody has an invalid schema or task identity')
    for field in ('packet_sha256', 'packet_row_sha256'):
        value = custody.get(field)
        if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
            raise ValueError(f'rollout packet source custody has invalid {field}')
    if type(custody.get('packet_row_index')) is not int or custody['packet_row_index'] < 0:
        raise ValueError('rollout packet source custody has invalid row index')
    for field in ('source_ids', 'source_groups', 'source_revisions'):
        values = custody.get(field)
        if (not isinstance(values, list) or not values or
                any(not isinstance(value, str) or not value.strip() for value in values) or
                len(set(values)) != len(values) or rollout.get(field) != values):
            raise ValueError(f'rollout {field} differ from authenticated packet source custody')
    return {'status': 'packet-row-bound', **custody}


def invocation_behavior_policy(rollouts,*,identity,roles,fetch_block,think_close=None):
    """Bind actual scored train calls; a collector base header is not behavior. ``think_close``: as
    ``prepare_objective``'s (both must see the same turns)."""
    from .episode_graph import whole_episode_turns
    from ..common.hashing import canonical_json_sha256_hex
    episodes={}
    for rollout in rollouts:
        _require_scored_training_episode(rollout,identity)
        turns=whole_episode_turns(rollout,think_close)
        actors=capture_invocation_actors(turns,identity)
        compile_replay(turns,identity=identity,roles=roles,fetch_block=fetch_block,invocation_actors=actors)
        key=canonical_json_sha256_hex(rollout)
        if key in episodes:raise ValueError('native invocation behavior duplicated an original episode')
        episodes[key]=actors
    return validate_invocation_behavior_policy({'schema':'natlang.native-invocation-policy/1',
        'base_native_identity':dict(identity),'collector_policy_role':'base-runtime-metadata','episodes':episodes},identity)


def group_episode_advantages(members, *, jolt, mode, baseline=None):
    """Advantages of one scored group, or None when std-normalized GRPO has nothing to learn from it.

    Centering uses binary task outcome (``quality``) only: JOLT+ subtracts the group mean, GRPO normalizes by the
    group std. Success-gated Neuralese reward and bounded execution cost are then applied to the episode that earned
    them. Mixed-outcome groups receive bounded raw costs after outcome standardization. All-success groups can learn
    from centered raw cost differences; those differences are never standardized. All-failed groups receive no
    cost-only gradient unless linked execution evidence supports a terminal failure report; its centered
    reporting credit is at most 0.02 and is never standardized. Historical rollouts without efficiency telemetry keep their old reward.

    Correct-versus-failed ordering is preserved: binary GRPO advantages differ by at least 2 because a binary
    group's standard deviation is at most 0.5; JOLT+'s raw centered advantages differ by 1. Neuralese bonus is
    nonnegative and only applies to correct episodes; the efficiency cost can reduce that gap by at most 0.05, so
    even the JOLT+ minimum gap remains at least 0.93 including the maximum failure-report credit."""
    from .rollout_math import group_advantages, reporting_spread
    qualities = [row['reward']['quality'] for row in members]
    anchors = {(row['reward'].get('memetic') or {}).get('anchor') for row in members}
    if anchors != {None}:
        # Memetic improvement episodes (rl.memetic_stage): graded query success, centered on the larger of the group
        # mean and the best trivial improvement (no change, default crisp improvement), so a candidate that does not
        # beat doing the trivial thing never earns a positive advantage. Raw, never std-normalized.
        # An episode that ended without a scored commit (e.g. request budget exhausted) carries no memetic record;
        # it is a failed improvement (quality 0) of the same program and shares its group's anchor.
        anchors.discard(None)
        if len(anchors) != 1:
            raise ValueError('a memetic group shares one trivial-improvement anchor')
        if len(qualities) < 2:
            return [0.] * len(qualities)
        center = max(sum(qualities) / len(qualities), float(next(iter(anchors))))
        return [quality - center for quality in qualities]
    bonuses = [float(row['reward'].get('neuralese_bonus') or 0.) for row in members]
    advantages, stats = group_advantages(qualities)
    efficiency_costs = [float((row['reward'].get('execution_efficiency') or {}).get('cost') or 0.)
                        for row in members]
    reports = [float((row['reward'].get('execution_efficiency') or {}).get('failure_report_credit') or 0.)
               if row['reward']['quality'] == 0 else 0. for row in members]
    reporting_varies = reporting_spread([row['reward'] for row in members])
    success_only = bool(qualities) and all(quality == 1 for quality in qualities)
    efficiency_varies = len(set(efficiency_costs)) > 1
    if jolt and baseline is not None:
        # JOLT+ teacher attempts are centered on their world's student group mean, a baseline independent of the
        # teacher sample: a singleton teacher group centered on itself always had advantage 0 (review F2, 2026-11-09).
        advantages = [quality - baseline for quality in qualities]
    elif jolt:
        mean = sum(qualities) / len(qualities)
        advantages = [quality - mean if len(qualities) > 1 else 0. for quality in qualities]
    elif mode == 'grpo' and not stats['spread'] and not any(bonuses) and not (
            (success_only and efficiency_varies) or reporting_varies):
        return None
    mean_cost = sum(efficiency_costs) / len(efficiency_costs) if efficiency_costs else 0.
    cost_terms = ([-cost for cost in efficiency_costs] if stats['spread'] and mode == 'grpo' else
                  [mean_cost - cost for cost in efficiency_costs]
                  if success_only and efficiency_varies and mode == 'grpo' else [0.] * len(members))
    report_mean = sum(reports) / len(reports) if reports else 0.
    report_terms = ([credit - report_mean for credit in reports] if reporting_varies and mode == 'grpo' else
                    reports if stats['spread'] and mode == 'grpo' else [0.] * len(members))
    return [None if advantage is None else advantage + bonus + cost_term + report_term
            for advantage, bonus, cost_term, report_term in zip(advantages, bonuses, cost_terms, report_terms)]


def _empty_text_writes(turns):
    """Text-writer nodes whose standalone source sampled no payload token between its markers."""
    return [write['node'] for turn in turns for write in turn.get('text_result_writes', [])
            if (write['source_capture'].get('payload_stop'), write['source_capture'].get('payload_start')) != (None, None)
            and write['source_capture'].get('payload_stop') == write['source_capture'].get('payload_start')]


def second_close_queries(replay, close_id, stop_ids):
    """Graph positions (``query``) of the reply tokens ``train.reply_format.second_close_mask`` leaves out: each turn's
    own tokens (sampled and forced, in order) are one reply."""
    from ..train.reply_format import second_close_mask
    replies = {}
    for action in replay.input_actions:
        replies.setdefault(action['turn'], []).append(action)
    masked = set()
    for actions in replies.values():
        actions.sort(key=lambda action: action['query'])
        mask = second_close_mask([action['token_id'] for action in actions], close_id, stop_ids)
        if mask is not None:
            masked.update(action['query'] for action, keep in zip(actions, mask) if not keep)
    return frozenset(masked)


def prepare_objective(rollouts, *, identity, roles, fetch_block, block_bundle=None, mode='grpo', behavior_policy=None,
                      min_quality=1., policy_loss=None, privileged=None, actors=None, engine_guard=None,
                      truncated='drop', second_close=None, budget_stop='train', think_close=None):
    """Admit whole training episodes and retain real graph/action provenance. Rewards are graded qualities in
    [0, 1] (an exact oracle gives 0 or 1). ``grpo`` keeps groups whose qualities differ; ``rft`` (teacher-forced
    whole-graph supervision through every producer/consumer dependency) keeps episodes with quality >= ``min_quality``.
    ``policy_loss`` (policy_math.policy_loss_declaration) selects the grpo policy-gradient loss; None keeps the
    clipped ratio loss and its objective bytes unchanged. It is recorded only for grpo, the mode it changes.
    A ``jolt-plus/1`` loss (rl.jolt) admits every scored group, centers returns per (task, group, role) and adds
    each episode's whole-graph privileged/unprivileged twin; ``privileged(rollout, replay, turns)`` returns the
    shared ``privileged_blocks`` (custody refusal: that episode keeps only its outcome term).
    ``actors`` (rl.actors declaration) admits episodes sampled by declared stale/quantized actors of earlier
    lineage checkpoints; their score-centered/JOLT+ terms need an importance correction (tis or mis).
    Episodes sampled from an export in another engine (``actor_export`` in the capture, e.g. SGLang) bind
    ``engine_guard`` (``DEFAULT_ENGINE_GUARD`` when None): the learner recomputes their tokens under its own forward,
    rejects an episode beyond the guard's bounds and corrects the rest with the loss's importance weights.
    ``second_close`` ((``</think>`` id, action-start ids): ``train.reply_format.second_close_ids``; None: off) leaves
    out the sampled tokens of a reply's second and later ``</think>`` and what follows each up to its action
    (``train.reply_format.second_close_mask``) wherever they would be reinforced: in every rft episode and in grpo
    episodes with a positive advantage. A negative advantage still pushes them down (grpo's ``--second-close context``).
    ``think_close`` (the ``</think>`` id; None: off) trains each reasoned decision's action reasoning, through its
    ``</think>``, as sampled tokens of its decision's turn (``episode_graph.whole_episode_turns``); the readout's other
    samples stay context."""
    from .policy_math import policy_loss_declaration, objective_policy_loss
    from .actors import actor_declaration
    actors = actor_declaration(actors, learner_identity=identity)
    if actors is not None and behavior_policy is not None:
        raise ValueError('declared stale actors and per-invocation coefficient actors cannot be mixed yet')
    policy_loss = objective_policy_loss(policy_loss_declaration(policy_loss)) if mode == 'grpo' else None
    jolt = policy_loss if policy_loss is not None and policy_loss['schema'] == 'jolt-plus/1' else None
    from ..model.native_graph_plan import invocation_dict
    from ..data.native_graph import SCHEMA, parse_graph
    from ..common.hashing import canonical_json_sha256_hex
    from .episode_graph import whole_episode_turns
    from .rollout_math import budget_stopped_rollout, group_advantages, rollout_return, truncated_rollout
    from ..serve.store import native_state_id
    if behavior_policy is not None:
        validate_invocation_behavior_policy(behavior_policy,identity)
        if block_bundle is None:raise ValueError('native invocation behavior requires its complete immutable actor bundle')
        import json
        from pathlib import Path
        bundle_manifest=json.loads(Path(block_bundle).read_text())
        if (bundle_manifest.get('schema')!='natlang.rl-block-bundle/1' or
                bundle_manifest.get('policy_id')!=canonical_json_sha256_hex(behavior_policy)):
            raise ValueError('native invocation behavior archive differs from its actual policy descriptor')
    if mode not in {'grpo', 'rft'}:
        raise ValueError('native replay objective must be grpo or rft')
    grouped = {}
    for rollout in rollouts:
        if rollout.get('reward') is None:
            continue
        if truncated == 'drop' and truncated_rollout(rollout):
            continue     # a reply cut by a token cap: neither ranked nor trained (``truncated`` 'train' opts out)
        if budget_stop == 'drop' and budget_stopped_rollout(rollout):
            continue     # ended on the model-request budget, with ``budget_stop`` 'drop' (opt-in): neither ranked nor trained
        _require_scored_training_episode(rollout,identity,actors=actors)
        key = (rollout['task_id'], rollout.get('group'))
        if jolt is not None:
            role = rollout.get('jolt_role', 'student')
            if role not in ('student', 'teacher'):
                raise ValueError('JOLT+ episode role must be student or teacher')
            key = (*key, role)
        grouped.setdefault(key, []).append(rollout)
    graphs, objective_rows, excluded = [], {}, []
    adapter_binding, binding_seen = None, False
    student_means = {key[:2]: sum(row['reward']['quality'] for row in members) / len(members)
                     for key, members in grouped.items() if jolt is not None and key[2] == 'student'}
    for key, members in grouped.items():
        advantages = group_episode_advantages(members, jolt=jolt is not None, mode=mode,
            baseline=student_means.get(key[:2]) if jolt is not None and key[2] == 'teacher' else None)
        if advantages is None:
            continue
        costs=[float((row['reward'].get('execution_efficiency') or {}).get('cost') or 0.) for row in members]
        from .rollout_math import reporting_spread
        efficiency_only=(mode=='grpo' and ((len(set(costs))>1
            and all(row['reward']['quality']==1 and not row['reward'].get('neuralese_bonus') for row in members))
            or reporting_spread([row['reward'] for row in members])))
        efficiency_scale=max((abs(value or 0.) for value in advantages),default=0.) if efficiency_only else None
        for rollout, advantage in zip(members, advantages):
            if mode == 'rft' and rollout['reward']['quality'] < min_quality:
                continue
            # One content hash and one authenticated turn list per episode (both are pure functions of the rollout;
            # compile_replay and the JOLT+ twin only read the turns).
            episode_key=canonical_json_sha256_hex(rollout)
            invocation_actors=behavior_policy['episodes'].get(episode_key) if behavior_policy is not None else None
            if behavior_policy is not None and invocation_actors is None:
                raise ValueError('native invocation behavior descriptor omits an admitted source episode')
            turns = whole_episode_turns(rollout, think_close)
            if empty := _empty_text_writes(turns):
                # A sampled open marker followed at once by its close has no state to replay; the episode stays in
                # its group's baseline and contributes no gradient.
                excluded.append({'graph_id': episode_key, 'task_id': rollout['task_id'], 'sample': rollout.get('sample'),
                                 'reason': 'empty sampled Neuralese text-writer state', 'nodes': empty})
                continue
            replay = compile_replay(turns, identity=identity, roles=roles, fetch_block=fetch_block,
                                    invocation_actors=invocation_actors,actors=actors)
            from .episode_graph import rollout_turn_names
            episode_turns = rollout_turn_names(rollout['turns'])
            if (set(episode_turns) != set(replay.turn_nodes) or
                    {node for name in episode_turns for node in replay.turn_nodes[name]}
                    != {node.name for node in replay.plan.invocations}):
                raise ValueError('native replay lost an actual whole-episode model turn')
            if binding_seen and adapter_binding != replay.adapter_binding:
                raise ValueError('native RL objective cannot mix different adapter-bound actors')
            adapter_binding, binding_seen = replay.adapter_binding, True
            if replay.adapter_binding and block_bundle is None:
                raise ValueError('adapted native RL requires its durable coefficient/basis actor bundle')
            identifier = episode_key
            if identifier in objective_rows:
                raise ValueError('native RL episodes duplicated without distinct sampling provenance')
            malformed = (second_close_queries(replay, *second_close)
                         if second_close is not None and (mode == 'rft' or (advantage or 0.) > 0) else frozenset())
            weights = [0.] * replay.plan.token_count
            for action in replay.actions:
                if action['query'] not in malformed:
                    weights[action['query']+1] = 1.
            nodes = []
            for node, offset in zip(replay.plan.invocations, replay.plan.offsets):
                value = invocation_dict(node)
                value['token_ids'] = list(node.token_ids)
                value['target_weights'] = weights[offset:offset+len(node.token_ids)]
                nodes.append(value)
            external = {name: {'id': native_state_id(block),
                               'token_count': len(block.token_ids)} for name, block in replay.external_blocks.items()}
            source_custody = _rollout_source_custody(rollout)
            graph_source_groups = sorted(set(source_custody['source_groups']) | {'s7-task:' + rollout['task_id']})
            graph = {'schema': SCHEMA, 'id': identifier, 'split': 'train',
                'source_groups': graph_source_groups, 'source_custody': source_custody,
                'tokenizer_fingerprint': identity['tokenizer_fingerprint'], 'nodes': nodes,
                'external_states': external}
            actions = list(replay.actions)
            decisions = [dict(action) for action in replay.decision_actions]
            jolt_row = None
            if jolt is not None:
                from .jolt import add_privileged_twin
                actions, jolt_row = add_privileged_twin(replay, rollout, graph, privileged, turns=turns,
                    beta=jolt['beta_s' if rollout.get('jolt_role', 'student') == 'student' else 'beta_t'])
                for action, queries in zip(decisions, jolt_row.pop('decision_twin_queries', None) or ()):
                    if isinstance(queries, dict):   # a split-tokenized decision: its alternatives' twin queries too
                        action['twin_options'], action['twin_alternatives'] = queries['options'], queries['alternatives']
                    elif queries is not None:
                        action['twin_options'] = queries
            if malformed:
                actions = [action for action in actions if action['query'] not in malformed]
            example = parse_graph(graph, tokenizer_fingerprint=identity['tokenizer_fingerprint'])
            if policy_loss is not None:
                require_policy_loss_actions(actions, policy_loss)
            objective_rows[identifier] = {'graph_sha256': canonical_json_sha256_hex(graph_identity(example)),
                'episode_turns': episode_turns,
                **({'decision_actions': decisions} if decisions else {}),
                **({'graph_nodes': [node.name for node in replay.plan.invocations]}
                   if {node.name for node in replay.plan.invocations} != set(episode_turns) else {}),
                **({'text_result_writes': [{'source_turn': turn['graph_turn'], **write}
                    for turn in turns for write in turn.get('text_result_writes',[])]}
                   if any(turn.get('text_result_writes') for turn in turns) else {}),
                'actions': actions, 'advantage': float(advantage or 0.),
                **({'efficiency_only_update_scale':efficiency_scale} if efficiency_only else {}),
                # Self-distillation prefers successful Neuralese-using episodes: their sampled-output CE is
                # weighted by the episode return (1 + bonus); other correct episodes keep weight 1.
                **({'neuralese_bonus': rollout['reward']['neuralese_bonus']}
                   if rollout['reward'].get('neuralese_bonus') else {}),
                **({'rft_weight': rollout_return(rollout)}
                   if mode == 'rft' and rollout['reward'].get('neuralese_bonus') else {}),
                **({'jolt': jolt_row} if jolt_row is not None else {}),
                **({'protocol_failures':replay.protocol_failures} if replay.protocol_failures else {}),
                **({'second_close_masked': len(malformed)} if malformed else {}),
                'external_consumption_receipts': replay.external_receipts or {},
                **({'external_invocations':replay.external_invocations or {}} if replay.invocation_actors is not None else {}),
                'task_id': rollout['task_id'], 'sample': rollout.get('sample'),
                'source_custody': source_custody,
                **({'actor_checkpoint_sha256': actor} if (actor := rollout['policy']['checkpoint_sha256'])
                   != identity['checkpoint_sha256'] or actor in (actors or {}).get('actors', {}) else {}),
                **({'invocation_actors':replay.invocation_actors} if replay.invocation_actors is not None else {})}
            graphs.append(graph)
    stale = any('actor_checkpoint_sha256' in row for row in objective_rows.values())
    engine_sampled = any('actor_export' in action for row in objective_rows.values()
                         for action in (*row['actions'], *(row.get('decision_actions') or ())))
    if engine_sampled and mode == 'grpo' and policy_loss is not None and policy_loss['schema'] != 'clipped-ratio/1' and (
            policy_loss.get('outcome', policy_loss)['importance'] == 'none'):
        raise ValueError('engine-sampled episodes need an importance-corrected loss (tis or mis)')
    if stale and policy_loss is not None and policy_loss['schema'] != 'clipped-ratio/1' and (
            policy_loss.get('outcome', policy_loss)['importance'] == 'none'):
        raise ValueError('declared stale/quantized actor episodes need an importance-corrected loss (tis or mis)')
    return graphs, {'schema': 'natlang.native-policy-objective/2' if behavior_policy is not None else 'natlang.native-policy-objective/1', 'kind': 'native-policy',
        'efficiency_update_control':{'schema':'natlang.efficiency-only-update-scaling/1','maximum':0.05},
        'mode': mode, **({'policy_loss': policy_loss} if policy_loss is not None else {}), 'rows': objective_rows,
        **({'base_native_identity':dict(identity),'behavior_policy':behavior_policy,'behavior_policy_sha256':canonical_json_sha256_hex(behavior_policy)}
           if behavior_policy is not None else {'policy':dict(identity)}),
        **({'adapter_binding': adapter_binding} if adapter_binding else {}),
        **({'actors': actors} if stale else {}),
        **({'excluded_episodes': excluded} if excluded else {}),
        **({'actor_engine_guard': engine_guard_declaration(engine_guard)} if engine_sampled else {}),
        'block_bundle': str(block_bundle) if block_bundle else None}
