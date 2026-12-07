"""Exact captured state-use occurrence binding, independent of artifact equality."""
from __future__ import annotations
from collections import Counter

# Runtime writes that encode a returned value (plain text or JSON) as native state: no sampled producer, so the
# turn's capture records no write for them (bf95-lowlr w2 round 1: 54 typed-json-result turns were refused).
TYPED_RESULT_KINDS = ('typed-text-result', 'typed-json-result')


def _teacher_text(event):
    """A teacher-text block (the literal-text Neuralese transport of a remote teacher, `nzt1_` IDs) is exact text in the
    prompt, never a native state: no sampling capture holds it, so it is not part of the native-state inventory
    (teacher-gen-20261119: every emulated episode failed this binding and its budget prefix was dropped)."""
    return event.get('format')=='teacher-text' or event.get('producer')=='teacher-text-emulation'


def _in_context_text(event):
    """A read of a text-written state that the engine fed as its exact tokens inline in the reader's prompt (receipt
    mode `in-context-text`, DECISIONS 2026-11-23 21:30): the captured prompt holds those tokens, not a native-state
    segment, so the read is outside the native-state inventory, like teacher text."""
    return event.get('kind')=='block_read' and event.get('format')=='in-context-text'


def _operator_capture(event):
    """An operator-capture block_write (native/agent.ts capturedRef): deterministic post-generation in-context capture
    carrying `source_capture`, never emitted inside the model turn's own `capture.writes`."""
    return (event.get('kind')=='block_write' and event.get('source_kind')=='operator-capture'
            and event.get('producer')=='operator-capture')


def _source(event):
    inputs=event.get('inputs')
    if not isinstance(inputs,list):raise ValueError('native occurrence read lacks exact input edges')
    selected=[edge.get('node') for edge in inputs if isinstance(edge,dict) and edge.get('block')==event.get('block')]
    if len(selected)!=1 or not isinstance(selected[0],str) or not selected[0]:
        raise ValueError('native occurrence read requires one actual writer or external origin')
    return selected[0]


def capture_occurrences(name,capture,nodes):
    """Consume every graph event and captured state once; never pick latest ID.

    Identical same-origin uses may exchange event positions without changing the
    graph; their actual prompt token/import coordinates always come from capture.
    Different origins require explicit transported source-occurrence metadata.
    """
    writes=[event for event in nodes.values() if event.get('kind')=='block_write' and event.get('turn')==name
            and not _teacher_text(event)]
    forced=[event for event in writes if (event.get('source_kind') in TYPED_RESULT_KINDS and event.get('producer') is None)
            or _operator_capture(event)]
    writes=[event for event in writes if event not in forced]
    reads=[event for event in nodes.values() if event.get('kind')=='block_read' and event.get('turn')==name
           and not _teacher_text(event) and not _in_context_text(event)]
    for event in writes+reads:
        if not isinstance(event.get('block'),str) or not isinstance(event.get('node'),str):
            raise ValueError('native occurrence requires exact block and graph node identities')
    captured_writes=capture.get('writes',[])
    captured_reads=[segment for segment in capture.get('prompt',[]) if segment.get('kind')=='native_state']
    if len(writes)!=len(captured_writes) or len(reads)!=len(captured_reads):
        raise ValueError('whole-episode state capture differs from occurrence-matched actual graph inventories')
    bound_writes=[]
    for index,write in enumerate(captured_writes):
        candidates=[event for event in writes if event['block']==write.get('state_id')]
        if not candidates:raise ValueError('whole-episode state capture changed an actual writer artifact')
        event=candidates[0];writes.remove(event)
        bound_writes.append({'index':index,'id':event['block'],'node':event['node']})
    bound_reads=[]
    for index,segment in enumerate(captured_reads):
        observed=segment.get('id');source_id=segment.get('source_state_id',observed)
        if source_id!=observed:
            raise ValueError('native decoded/reencoded inputs require explicit differentiable lowering')
        if 'stop_gradient' in segment and segment['stop_gradient'] is not True:
            raise ValueError('native input stop_gradient must be explicitly true or absent')
        source=segment.get('source_occurrence')
        if source is not None and (not isinstance(source,str) or not source):
            raise ValueError('native input needs its actual nonempty source occurrence')
        candidates=[event for event in reads if event['block']==source_id and
                    event.get('stop_gradient',False)==segment.get('stop_gradient',False) and
                    (source is None or _source(event)==source)]
        if not candidates or any('stop_gradient' in event and event['stop_gradient'] is not True for event in candidates):
            raise ValueError('whole-episode native input gradient use differs from occurrence-matched actual graph read')
        if len({_source(event) for event in candidates})!=1:
            raise ValueError('equal native artifact IDs require explicit source-occurrence provenance')
        event=candidates[0];reads.remove(event)
        bound_reads.append({'index':index,'id':observed,'source_state_id':source_id,'node':event['node'],
            'source':_source(event),**({'stop_gradient':True} if segment.get('stop_gradient') else {})})
    return bound_writes,bound_reads


def graph_binding(name,capture,nodes):
    writes,reads=capture_occurrences(name,capture,nodes)
    write_counts=Counter(item['id'] for item in writes)
    read_counts=Counter(item['source_state_id'] for item in reads)
    binding={'graph_turn':name,'written_nodes':{item['id']:item['node'] for item in writes if write_counts[item['id']]==1},
        'read_bindings':{item['source_state_id']:item['source'] for item in reads if read_counts[item['source_state_id']]==1 and item['source']!='external'}}
    forced=[event for event in nodes.values() if event.get('kind')=='block_write' and event.get('turn')==name
            and ((event.get('source_kind') in TYPED_RESULT_KINDS and event.get('producer') is None)
                 or (_operator_capture(event) and event.get('format')=='native-state'))]
    if forced:
        for event in forced:
            if (event.get('format')!='native-state' or not isinstance(event.get('source_capture'),dict)
                    or event.get('native_identity') != event['source_capture'].get('policy')
                    or not isinstance(event.get('text_body_sha256'),str)
                    or event.get('inputs') != [{'node':name,'port':'result-source'}]):
                raise ValueError('typed text writer needs its exact native source and result-source occurrence')
        binding['text_result_writes']=[{key:event[key] for key in ('node','block','source_capture','text_body_sha256')}
                                       for event in forced]
    if any(count>1 for count in write_counts.values()):binding['written_occurrences']=writes
    # Keep every external read occurrence explicit. An ID-keyed producer map
    # cannot represent a unique external root, and omitting it loses the exact
    # request/position binding needed by native typed learning.
    if any(count>1 for count in read_counts.values()) or any(item['id']!=item['source_state_id'] or item['source']=='external' for item in reads):
        binding['read_occurrences']=reads
    return binding
