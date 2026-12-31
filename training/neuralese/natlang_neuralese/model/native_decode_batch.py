"""Layer-major incremental decoding with shared projection/FFN work.

Each lane owns its positional KV and hybrid state. Only token-local model math
is combined across lanes; attention and recurrent replay keep exact lane-local
positions and state. Captures have the same schema as native_step. This is also
differentiable for comparison with independently cached executions.
"""
from __future__ import annotations
import torch
from . import shared_state as shared
from .lfm2_port import PortCache, ConvState, DeltaState, _attend_static_kv, append_kv


def validate_decode_cache(port, cache):
    if cache is None:return
    if cache.pad is not None or len(cache.states)!=port.num_layers or len(cache.lengths)!=port.num_layers or len(set(cache.lengths))!=1:
        raise ValueError('native state requires an unpadded cache with aligned layer positions')


def native_step_batch(model, ids, caches, *, producing=None, position_memory=None):
    """Execute one complete token per independent lane with common model weights."""
    if ids.ndim!=2 or ids.shape[1]!=1 or ids.shape[0]!=len(caches) or not len(caches):
        raise ValueError('native decode batch requires [lanes,1] tokens and one cache per lane')
    count=len(caches);port=model.port
    for cache in caches:validate_decode_cache(port,cache)
    caches=[cache or PortCache.empty(port.num_layers) for cache in caches]
    starts=[cache.lengths[0] for cache in caches]
    flags=[False]*count if producing is None else list(producing)
    if len(flags)!=count or any(type(flag)is not bool for flag in flags):
        raise ValueError('native decode batch requires one boolean producer role per lane')
    raw=model.embed(ids.transpose(0,1))
    mask=torch.tensor([flags],dtype=torch.bool,device=ids.device)
    h=raw if not any(flags) and not torch.is_grad_enabled() else model.adapter(raw,mask)
    positions=[torch.arange(start,start+1,device=ids.device) for start in starts]
    layouts=[shared.AttentionLayout((start,),start+1) for start in starts]
    states=[[]for _ in caches];captures=[[]for _ in caches];rotary={};masks={}
    pm = position_memory if position_memory is not None else getattr(model, '_position_memory', None)
    pm_reader = pm.reader if pm is not None else None
    pm_retrieved = None
    pm_ffn_z = None
    pm_kv_editor_out = None
    pm_control_deltas = None
    pm_hit_mask = None
    for layer_index,layer in enumerate(port.layers):
        if pm is not None and layer_index == pm_reader.query_layer:
            pm_query = pm_reader.query(h)
            pm_retrieved, pm_hit_mask = pm.lookup(pm_query, hidden=h)
            if pm_reader.has_ffn_hyperlora:
                pm_ffn_val = pm.ffn_hyperlora_value(pm_retrieved) if hasattr(pm, "ffn_hyperlora_value") else pm_retrieved
                pm_ffn_z = pm_reader.ffn_hyperlora.encode_context(pm_ffn_val)
            if getattr(pm, "kv_editor_active", False):
                pm_kv_editor_out = pm.compute_kv_edits(h, retrieved=pm_retrieved, hit_mask=pm_hit_mask)
            if getattr(pm, "control_projector_active", False):
                pm_control_deltas = pm.compute_control_vectors(h, retrieved=pm_retrieved, hit_mask=pm_hit_mask)
        pm_kv_edit = None
        if pm_retrieved is not None:
            if pm_control_deltas is not None and layer_index in pm_control_deltas:
                h = h + pm_control_deltas[layer_index].to(device=h.device, dtype=h.dtype)
            h, pm_kv_edit = pm_reader.apply_layer(layer_index, h, pm_retrieved)
        if shared._is_gated_delta(port,layer_index):
            from .native_gated_delta import project_inputs,replay
            projected=project_inputs(layer.linear_attn,layer.input_layernorm(h),lambda linear,value:linear(value))
            outputs=[]
            for lane,cache in enumerate(caches):
                payload={name:value[0,lane:lane+1]for name,value in zip(shared.PAYLOAD_FIELDS,projected)}
                previous=cache.states[layer_index]
                out,conv,recurrent=replay(layer.linear_attn,payload,
                    conv_prefix=previous.conv if isinstance(previous,DeltaState) else None,
                    recurrent_state=previous.recurrent if isinstance(previous,DeltaState) else None)
                outputs.append(out);states[lane].append(DeltaState(conv,recurrent))
                captures[lane].append({'kind':'gated_delta',**payload})
            h=h+torch.cat(outputs,dim=1)
            if pm_reader is not None and pm_retrieved is not None and pm_reader.has_ffn_layer(layer_index):
                h=shared._ffn_with_position_memory(
                    port,layer,h,layer_index=layer_index,reader=pm_reader,retrieved=pm_retrieved,ffn_z=pm_ffn_z)
            else:
                h=port._feed_forward(layer,h)
            continue
        attention=port.is_attention(layer_index)
        values=shared._layer_inputs(port,layer,h,attention)
        if attention:
            q,k,v,*gates=values;outputs=[]
            if pm_kv_edit is not None:
                dk, dv = pm_kv_edit.unbind(2)
                k = k + dk.transpose(1, 2).to(k)
                v = v + dv.transpose(1, 2).to(v)
            if pm_kv_editor_out is not None and layer_index in pm_kv_editor_out.delta_k:
                k = k + pm_kv_editor_out.delta_k[layer_index].transpose(1, 2).to(k)
                v = v + pm_kv_editor_out.delta_v[layer_index].transpose(1, 2).to(v)
            for lane,cache in enumerate(caches):
                q_lane=q[:,:,lane:lane+1];k_lane=k[:,:,lane:lane+1];v_lane=v[:,:,lane:lane+1]
                captures[lane].append({'kind':'attention','raw_k':k_lane[0].transpose(0,1),'v':v_lane[0].transpose(0,1)})
                key=(q.device,q.dtype,starts[lane])
                if key not in rotary:rotary[key]=shared._rotary_tables(port,q_lane,positions[lane])
                query,rotated=shared._rotate_pair(port,q_lane,k_lane.to(q.dtype),positions[lane],layer_index,tables=rotary[key])
                value=v_lane.to(q.dtype)
                if shared._fp32_kv_cotangents(port,q_lane):rotated,value=rotated.float(),value.float()
                state=append_kv(cache.states[layer_index],rotated,value,static=not torch.is_grad_enabled(),
                    fixed_capacity=getattr(port,'fixed_capacity_kv',None),
                    static_kv_buckets=getattr(port,'static_kv_buckets',None))
                window=port.window(layer_index)if hasattr(port,'window')else None
                if state.is_fixed_capacity:
                    out=_attend_static_kv(layer.self_attn,query,state.static_k,state.static_v,1,state.length,window=window)
                else:
                    key=(starts[lane],window)
                    if key not in masks:
                        masks[key]=shared.graph_block_mask(layouts[lane],ids.device,window)if ids.is_cuda else layouts[lane].attention_mask(ids.device,window)
                    out=shared.graph_attention(query,state.k,state.v,layouts[lane],window,layer.self_attn.scaling,
                        prepared_mask=masks[key],precision=getattr(port,'native_attention_precision','ieee'))
                if pm_kv_editor_out is not None and layer_index in pm_kv_editor_out.prefix_k:
                    pref_lane = pm.kv_editor.attend_prefix(
                        query,
                        pm_kv_editor_out.prefix_k[layer_index][:, lane:lane+1],
                        pm_kv_editor_out.prefix_v[layer_index][:, lane:lane+1],
                        layer.self_attn.scaling,
                    )
                    if pref_lane is not None:
                        out = out + pref_lane.to(out.dtype)
                if gates:
                    out=shared._gate_heads(port,out,gates[0][:,lane:lane+1],layer.self_attn.head_dim)
                outputs.append(out);states[lane].append(state)
            out=torch.cat(outputs,dim=2)
        else:
            gated,c=values
            prefixes=[]
            for lane,cache in enumerate(caches):
                previous=cache.states[layer_index]
                prefixes.append(gated.new_zeros(1,gated.shape[-1],port.conv_window)if previous is None else previous.window)
                captures[lane].append({'kind':'finite_convolution','gated_inputs':gated[0,lane:lane+1]})
            # Batch each independent finite history, then return to token-local layout.
            full=torch.cat([torch.cat(prefixes,dim=0),gated.transpose(0,1).transpose(1,2)],dim=2)
            if full.dtype==torch.float64:
                from .state_gather import gather_convolution_state
                indices=torch.arange(layer.conv.conv.weight.shape[-1],device=ids.device)[None]
                histories=gather_convolution_state(full.transpose(1,2),indices)
            else:histories=full.unfold(2,layer.conv.conv.weight.shape[-1],1).permute(0,2,3,1)
            out=shared._finite_convolution(layer.conv.conv,histories,c.transpose(0,1)).transpose(0,1)
            for lane in range(count):states[lane].append(ConvState(full[lane:lane+1,:,-port.conv_window:]))
        h=shared._finish(
            port,layer,h,out,attention,
            layer_index=layer_index,position_reader=pm_reader,retrieved=pm_retrieved,ffn_z=pm_ffn_z)
    pm_hit_ints = pm_hit_mask[0].detach().to(torch.int64) if pm_hit_mask is not None else None
    return [{'h_final':h[:,lane:lane+1],
        'cache':PortCache(tuple(states[lane]),(starts[lane]+1,)*port.num_layers),
        'token_ids':ids[lane],'embeddings':raw[0,lane:lane+1],
        'positions':positions[lane],'layers':tuple(captures[lane]),
        **({'position_memory_hits': shared._LazyHitCount(pm_hit_ints[lane]) if pm_hit_ints is not None else 0,
            **({'position_memory_hits_tensor': pm_hit_ints[lane]} if pm_hit_ints is not None else {}),
            'position_memory_tokens': 1} if pm is not None else {})}for lane in range(count)]
