"""Compiled call sites: the compiler's output is the program tuner's per-binding stack, computed in one pass.

A compiled site is exactly what program tuning fits for a binding (``tune/soft.py``, ``tune/trainer.py``), so every
engine serves it with the mechanisms it already has:

- **Memory (Mode P):** the site's soft instruction state, a ``neuralese.native-state/1`` block (attention ``raw_k`` /
  ``v`` pre-RoPE per attention layer, convolution ``gated_inputs`` per convolution layer, one row per token). It is
  spliced between consume markers at the header's real positions in the real rendered call, as ``place_states`` /
  ``soft_items_to_node`` lower it and as every engine's ``--native-state`` / ``_native_consume`` splices it. Its value
  is the text-initialized state of the header written in that call (``engine.native_init_body``) plus a residual the
  head emits from the unified slots ``Z = [z_site, z_kb, null]`` (site slots, evidence-gated retrieved experience
  slots, a learned null slot). The residual's output layers start at zero, so at step 0 the state is the header's own
  text state (reading it equals reading the text in context). There is no gate and no synthetic position: the training
  forward is the native graph executor's consumption of the spliced span, which ``test_tune_soft_states`` holds equal
  to serving.
- **Adapter:** an ``xs`` adapter (``model/native_adapters``): one ``r x r`` core per target matrix,
  ``C_l = tanh(diag(d_l) + U_l V_l^T)`` (AdapterReader V2; ``adapter_inner_rank=0`` emits a dense ``tanh`` core), in a
  shared ``(B, A)`` basis: the canonical weight-SVD basis, or a ``LearnedBankBasis`` (``tune/learned/bank.py``'s
  bank-basis artifact, SVD-initialized, FP32, trained jointly through live bank-basis leaves). Cores are zero at step 0.
  Scope cores add linearly in the shared basis (``compose_site_cores``: ``C = C_scope + C_body + ...``). The release
  path exports a standard GGUF LoRA (``tune.build.export_release_nodes``) for llama.cpp and the page, and the native
  engine and SGLang serve the artifact directly.

Training runs ``serve.native_grad.native_graph_gradient`` with the compiled tensors (and the live basis leaves) as
overrides (as the tuner's ``_graph_request`` does), so the loss is the native executor's own graph loss and gradients
flow back through the overrides into the head, the basis and whatever produced ``z_kb`` (FP32 parameters; the frozen
base computes in its serving dtype).
"""
from __future__ import annotations

import dataclasses
import json
import math
from dataclasses import dataclass

import torch
from torch import nn
import torch.nn.functional as F

from .header_encoder import HeaderEncoder, HeaderEncoderConfig

COMPILED_SITE_SCHEMA = 'natlang.compiler.compiled-site/1'
GRAPH_SCHEMA = 'natlang.neuralese-native-graph/1'
HEADER_OPEN = 'You are inside this call:'
HEADER_STOPS = ('\n\nIn eval you can use', '\n\nEval also has')
STATE_NAME = 'soft:instructions'


def sinusoidal_positional_encoding(
    seq_len: int,
    dim: int,
    *,
    device: torch.device | str = 'cpu',
) -> torch.Tensor:
    """Parameter-free deterministic sinusoidal positional encoding ``[1, seq_len, dim]`` in FP32.

    Shared by token-embedding cross-attention encoders (``GeneralPromptBottleneck`` and ``LiveExperienceWriter``)
    so raw token embeddings carry sequence-order information for arbitrary length ``seq_len`` with zero
    checkpoint-shape fragility."""
    t = max(0, int(seq_len))
    d = max(0, int(dim))
    if t == 0 or d == 0:
        return torch.zeros((1, t, d), dtype=torch.float32, device=device)
    half = d // 2
    pe = torch.zeros((t, d), dtype=torch.float32, device=device)
    if half > 0:
        pos = torch.arange(t, dtype=torch.float32, device=device).unsqueeze(1)
        div = torch.exp(
            torch.arange(half, dtype=torch.float32, device=device) * (-math.log(10000.0) / float(max(1, half)))
        )
        angles = pos * div.unsqueeze(0)
        pe[:, 0 : 2 * half : 2] = torch.sin(angles)
        pe[:, 1 : 2 * half : 2] = torch.cos(angles)
    return pe.unsqueeze(0)


def site_header(messages):
    """The site header of a rendered call: the user message's ``You are inside this call: <signature>`` and its
    ``Instructions:`` paragraph, exactly as rendered (None when the call has no such header or it is not unique)."""
    for message in messages:
        content = message.get('content')
        if message.get('role') != 'user' or not isinstance(content, str) or content.count(HEADER_OPEN) != 1:
            continue
        start = content.index(HEADER_OPEN)
        stops = [content.find(stop, start) for stop in HEADER_STOPS]
        stops = [stop for stop in stops if stop > start]
        header = content[start:min(stops) if stops else len(content)].rstrip()
        return header if sum(m.get('content', '').count(header) if isinstance(m.get('content'), str) else 0
                             for m in messages) == 1 else None
    return None


def site_binding(header):
    """The site's binding: its signature line (``You are inside this call: f(x: T): R``)."""
    return header.splitlines()[0].removeprefix(HEADER_OPEN).strip()


def split_compositional_header(header):
    """A rendered header as ``(signature line, instructions body)``: the scope and body units of compositional
    training (``C = C_scope + C_body``)."""
    lines = header.splitlines()
    sig = lines[0] if lines else header
    body = '\n'.join(lines[1:]).strip()
    return sig, body


def place_header(messages, header, state_id):
    """The call's messages with the header text replaced by the state (``tune.soft.place_states``)."""
    from ..tune.soft import place_states, soft_key
    binding = site_binding(header)
    key = soft_key(binding, 'instructions', None)
    placed_messages, placed = place_states({'binding': binding, 'messages': messages,
                                            'texts': {'instructions': header}}, {key: state_id})
    if placed != [key]:
        raise ValueError('the header does not occur exactly once in the call')
    return placed_messages


def init_header_state(engine, messages, tools, header, *, base_only=False):
    """The header's text-initialized state written in its real rendered call (the soft-state init path)."""
    adapter_args = {'adapters': []} if base_only else {}
    placeholder = engine.native_write_text(header, **adapter_args)['id']
    written = engine.native_init_body(place_header(messages, header, placeholder), tools, placeholder, header, **adapter_args)
    return written['id']


def effective_compressed_tokens(init_block, compressed_tokens: int) -> int:
    """Effective compressed state length ``k_eff = min(compressed_tokens, len(init_block.token_ids))``.

    Guarantees compression never expands a short header beyond its original token length."""
    n_src = len(init_block.token_ids)
    k = int(compressed_tokens)
    if k <= 0:
        return n_src
    return max(1, min(k, n_src))


def make_compressed_stub_block(init_block, compressed_tokens: int):
    """Zero-valued ``k_eff``-token ``NativeStateBlock`` replacing an ``N``-token header with zero unstripped leakage.

    Keeps the exact native identity, contiguous positions, and layer kinds of ``init_block`` while zeroing
    ``embeddings`` and every layer state tensor so ``base_stripped`` carries zero raw header content."""
    k_eff = effective_compressed_tokens(init_block, compressed_tokens)
    layers = []
    for layer in init_block.layers:
        copied = {'kind': layer['kind']}
        for field in ('gated_inputs', 'raw_k', 'v'):
            if field in layer:
                copied[field] = torch.zeros_like(layer[field][:k_eff])
        layers.append(copied)
    stub = dataclasses.replace(
        init_block,
        token_ids=init_block.token_ids[:k_eff].clone(),
        positions=init_block.positions[:k_eff].clone(),
        embeddings=torch.zeros_like(init_block.embeddings[:k_eff]),
        layers=tuple(layers),
        producer_kind=None,
        derivation=None,
    )
    stub.validate()
    return stub


def compute_target_divergence_indices(engine, messages, tools, reply, failed_reply, header, state_id, *,
                                      target_ids, context_lead=0):
    """Exact 0-based indices into ``target_ids`` (all ``>= context_lead``) where ``reply`` diverges from
    ``failed_reply`` under ``engine``'s exact chat template and tokenizer."""
    import difflib
    from ..serve.targets import target_context_end, target_items

    active_ids = [int(t) for t in target_ids[int(context_lead):]]
    if not active_ids or not isinstance(failed_reply, dict):
        return []
    try:
        _, failed_items = target_items(engine, place_header(messages, header, state_id), tools, failed_reply)
        failed_all = [int(value) for _, value in failed_items]
        failed_lead = target_context_end(engine.tokenizer, failed_reply, failed_all, own=False)
        failed_active = failed_all[int(failed_lead):]
    except Exception:
        ftxt = str(failed_reply.get('content') or '')
        if failed_reply.get('tool_calls'):
            ftxt = (ftxt + '\n' + json.dumps(failed_reply['tool_calls'], sort_keys=True, ensure_ascii=False)).strip()
        failed_active = list(engine.tokenizer.encode(ftxt, add_special_tokens=False)) if ftxt else []

    div: list[int] = []
    sm = difflib.SequenceMatcher(None, failed_active, active_ids, autojunk=False)
    for tag, _i1, _i2, j1, j2 in sm.get_opcodes():
        if tag in ('replace', 'insert') and j2 > j1:
            div.extend(int(context_lead) + pos for pos in range(j1, j2))
    if not div and failed_active != active_ids:
        div = [int(context_lead) + pos for pos in range(len(active_ids))]
    return div


def site_graph(engine, messages, tools, reply, header, state_id, block_tokens, *, graph_id, source_groups, own,
               mask_context=True, extra_state_ids=(), token_weights=None, divergence_indices=None,
               divergence_boost=1.0, failed_target=None, normalize_token_weights=True):
    """One call as a single-node native graph row importing the header state at its position; the reply's tokens are
    the targets (prompt, tool output and the state are zero-weight context). ``own``: the reply is the student's own
    sample (a rollout) rather than a teacher's; its leading non-student tokens (``serve.targets.target_context_end``:
    a teacher's think block, empty or not, and lead-in, an own reply's unsampled empty think block) are context.
    ``mask_context`` False (``run_t2 train --no-mask-non-student-context``) opts out.
    ``extra_state_ids`` registers read-only episode ``native_state`` blocks imported alongside the header.
    Optional ``token_weights`` or ``divergence_boost > 1`` (with ``divergence_indices`` or ``failed_target``) upweights
    decisive action-flipping target tokens while keeping non-student context strictly at weight ``0.0``."""
    from ..serve.targets import target_context_end, target_items
    prompt, target = target_items(engine, place_header(messages, header, state_id), tools, reply)
    target_ids = [value for _, value in target]
    lead = (target_context_end(engine.tokenizer, reply, target_ids, own=own)
            if mask_context else 0)
    eff_div_indices = divergence_indices
    if (
        float(divergence_boost) > 1.0
        and token_weights is None
        and eff_div_indices is None
        and isinstance(failed_target, dict)
    ):
        eff_div_indices = compute_target_divergence_indices(
            engine, messages, tools, reply, failed_target, header, state_id,
            target_ids=target_ids, context_lead=lead,
        )
    return items_graph(engine, prompt, target, state_id, block_tokens, graph_id=graph_id, source_groups=source_groups,
                       context_lead=lead, extra_state_ids=extra_state_ids,
                       token_weights=token_weights, divergence_indices=eff_div_indices,
                       divergence_boost=divergence_boost, normalize_token_weights=normalize_token_weights)


def items_graph(engine, prompt, target, state_id, block_tokens, *, graph_id, source_groups, context_lead=0,
                extra_state_ids=(), token_weights=None, divergence_indices=None, divergence_boost=1.0,
                normalize_token_weights=True):
    """The graph row of rendered items (``serve.targets`` items: ``('tok', id)`` and the state's ``('block', id)``);
    the first ``context_lead`` target tokens are zero-weight context."""
    from ..tune.soft import soft_items_to_node
    if not target:
        raise ValueError('the reply rendered no target tokens')
    state_names = {state_id: STATE_NAME}
    for bid in extra_state_ids or ():
        if bid and bid != state_id:
            state_names[str(bid)] = f'episode:{bid}'
    ids, weights, imports, external = soft_items_to_node(engine, prompt, target, prompt_weight=0.,
                                                         state_names=state_names)
    if external[STATE_NAME]['token_count'] != block_tokens:
        raise ValueError('the imported state length differs from its block')
    start = len(ids) - len(target)
    lead = int(context_lead)
    for position in range(start, start + lead):
        weights[position] = 0.
    weights_modified = False
    if token_weights is not None:
        tw = [max(0., float(w)) for w in token_weights]
        active_len = len(target) - lead
        if len(tw) == len(target):
            for offset in range(lead, len(target)):
                if weights[start + offset] > 0.:
                    weights[start + offset] *= tw[offset]
                    weights_modified = True
        elif len(tw) == active_len:
            for rel, w in enumerate(tw):
                pos = start + lead + rel
                if weights[pos] > 0.:
                    weights[pos] *= w
                    weights_modified = True
        else:
            raise ValueError(f'token_weights length {len(tw)} matches neither target ({len(target)}) nor active target ({active_len})')
    elif divergence_indices and float(divergence_boost) > 1.0:
        boost = float(divergence_boost)
        for idx in set(int(i) for i in divergence_indices):
            if lead <= idx < len(target) and weights[start + idx] > 0.:
                weights[start + idx] *= boost
                weights_modified = True
    if weights_modified and normalize_token_weights:
        active_positions = [pos for pos in range(start + lead, len(ids)) if weights[pos] > 0.]
        total_mass = sum(weights[pos] for pos in active_positions)
        if active_positions and total_mass > 0.:
            scale = float(len(active_positions)) / float(total_mass)
            for pos in active_positions:
                weights[pos] = float(weights[pos]) * scale
    if not any(weights[start:]):
        raise ValueError('the reply has no target token after its non-student context')
    return {'schema': GRAPH_SCHEMA, 'id': graph_id, 'split': 'train', 'source_groups': list(source_groups),
            'tokenizer_fingerprint': engine.model_config['tokenizer_fingerprint'],
            'nodes': [{'name': 'turn', 'token_ids': ids, 'imports': [dataclasses.asdict(edge) for edge in imports],
                       'producing': [], 'target_weights': weights}],
            'external_states': external}


def state_layout(block):
    """``[(name, rows_shape)]`` of a state's consumed tensors (``layers.<i>.<field>``), in layer order."""
    layout = []
    for index, layer in enumerate(block.layers):
        for field in ('gated_inputs', 'raw_k', 'v'):
            if field in layer:
                layout.append((f'layers.{index}.{field}', tuple(layer[field].shape[1:])))
    return layout


def default_taps(layout):
    """The header features the encoder reads: the state rows of the convolution layers nearest 25%, 60% and 85% depth
    and the last attention layer's values (LFM3's own reading of the header at several depths)."""
    conv = [name for name, _ in layout if name.endswith('.gated_inputs')]
    values = [name for name, _ in layout if name.endswith('.v')]
    if not conv:
        return [values[-1]]
    picks = list(dict.fromkeys(conv[min(len(conv) - 1, round(f * (len(conv) - 1)))] for f in (.25, .6, .85)))
    return picks + values[-1:]


def target_family(name):
    """The adapter head pooling a target: 0 attention, 1 convolution, 2 FFN up (w1, w3), 3 FFN down (w2)."""
    if '.self_attn.' in name:
        return 0
    if '.conv.' in name:
        return 1
    return 3 if '.w2.' in name else 2


def compose_site_cores(*core_dicts, scales=None):
    """Linear weight-space composition in the shared ``(B, A)`` basis: ``C_call = sum_i s_i * C_i``."""
    if not core_dicts:
        raise ValueError('compose_site_cores requires at least one core dict')
    if scales is not None and len(scales) != len(core_dicts):
        raise ValueError('scales length must match number of core dicts')
    out = {}
    keys = core_dicts[0].keys()
    if any(cores.keys() != keys for cores in core_dicts):
        raise ValueError('composed cores must cover the same targets (one shared basis)')
    for idx, cores in enumerate(core_dicts):
        s = 1.0 if scales is None else float(scales[idx])
        for name in keys:
            term = cores[name] * s
            out[name] = term if name not in out else (out[name] + term)
    return out


class LearnedBankBasis(nn.Module):
    """Trainable FP32 shared ``(B, A)`` basis: ``tune/learned/bank.py``'s bank basis (``bank-shared-basis-v1``),
    initialized from the weight SVD.

    Its live FP32 leaves ``{'left.<name>', 'right.<name>'}`` reach ``native_graph_gradient`` through
    ``adapter_leaves_override[basis_id]`` (``resolve_adapters`` slices them for the ``xs`` adapter, as the learned
    bank's trainer does with ``extra_leaves``); ``save_artifact`` writes the current values as an ordinary bank-basis
    artifact plus the ``xs`` adapter slicing it, which a release carries. The basis is never re-orthonormalized: the head
    emits cores for this basis, and a re-gauge ``B = Q R`` without re-expressing every core (``bank.transform_core``)
    would change every compiled site's update at once.
    """

    def __init__(self, shared_basis, *, basis_id: str, adapter_id: str):
        super().__init__()
        self.native_identity = dict(shared_basis.native_identity)
        self.rank = int(shared_basis.rank)
        self.targets = tuple(shared_basis.names)
        self.method = dict(shared_basis.method)
        self.basis_id = str(basis_id)
        self.adapter_id = str(adapter_id)
        self.left = nn.ParameterDict({
            name.replace('.', '__'): nn.Parameter(shared_basis.left[name].detach().float().clone())
            for name in self.targets
        })
        self.right = nn.ParameterDict({
            name.replace('.', '__'): nn.Parameter(shared_basis.right[name].detach().float().clone())
            for name in self.targets
        })

    def leaves_dict(self, device=None) -> dict[str, torch.Tensor]:
        out = {}
        for name in self.targets:
            key = name.replace('.', '__')
            left = self.left[key].float()
            right = self.right[key].float()
            if device is not None:
                left = left.to(device)
                right = right.to(device)
            out['left.' + name] = left
            out['right.' + name] = right
        return out

    @torch.no_grad()
    def to_shared_basis(self):
        from ..tune.learned.bank import SharedBasis
        left = {name: self.left[name.replace('.', '__')].detach().float().cpu().clone() for name in self.targets}
        right = {name: self.right[name.replace('.', '__')].detach().float().cpu().clone() for name in self.targets}
        return SharedBasis(
            dict(self.native_identity),
            self.rank,
            left,
            right,
            {'kind': 'compiler-learned-basis', 'sources': [self.method.get('kind', 'weight-svd')]},
        )

    @torch.no_grad()
    def save_artifact(self, engine, owner=None) -> tuple[str, str]:
        """Persist current learned basis + fresh sliced xs adapter artifact into ``engine.store``."""
        from ..model.native_adapters import create_adapter
        basis_rec = self.to_shared_basis().to_artifact(engine, owner=owner)
        adapter_rec = create_adapter(
            engine,
            {'kind': 'xs', 'rank': self.rank, 'parameter_names': list(self.targets), 'basis_id': basis_rec.id},
            owner,
        )
        return basis_rec.id, adapter_rec.id

    @torch.no_grad()
    def export_sglang_shared_basis(self, path, *, adapter_targets=None, module_rows=None, basis_id=None) -> dict:
        """Export this basis as FP32 ``{module}.U`` / ``{module}.V`` safetensors matching ``sglang-natlang``'s
        ``NatlangAdapters`` ``NATLANG_SHARED_BASIS_BCA`` slot convention."""
        from ..serve.shared_basis_bca import export_sglang_shared_basis
        left = {name: self.left[name.replace('.', '__')].detach().float().cpu() for name in self.targets}
        right = {name: self.right[name.replace('.', '__')].detach().float().cpu() for name in self.targets}
        return export_sglang_shared_basis(
            left,
            right,
            path,
            adapter_targets=adapter_targets,
            module_rows=module_rows,
            basis_id=self.basis_id if basis_id is None else basis_id,
        )


def create_learned_compiler_basis(engine, targets, rank, owner=None) -> LearnedBankBasis:
    """Create a SVD-initialized trainable ``LearnedBankBasis`` and bind its ``bank-basis`` + ``xs`` artifacts."""
    from ..model.native_adapters import create_adapter
    from ..tune.learned.bank import weight_svd_basis
    svd = weight_svd_basis(engine, list(targets), int(rank))
    basis_rec = svd.to_artifact(engine, owner=owner)
    adapter_rec = create_adapter(
        engine,
        {'kind': 'xs', 'rank': int(rank), 'parameter_names': list(targets), 'basis_id': basis_rec.id},
        owner,
    )
    return LearnedBankBasis(svd, basis_id=basis_rec.id, adapter_id=adapter_rec.id)


def _match_target_key(name: str, mapping: dict) -> str | None:
    """Match target names across native ``port.hf.*`` and bare HF ``model.*`` conventions."""
    if name in mapping:
        return name
    bare = name.removeprefix('port.hf.')
    if bare in mapping:
        return bare
    prefixed = 'port.hf.' + bare
    if prefixed in mapping:
        return prefixed
    return None


def create_learned_compiler_basis_from_factors(
    engine,
    factor_dirs: list[str],
    targets,
    rank: int,
    owner=None,
) -> LearnedBankBasis:
    """Warm-start ``LearnedBankBasis`` from real execution-winning RL LoRA deltas (``tune.low_dof.extract_factor_basis``)
    instead of frozen base-weight SVD, falling back to base SVD only for targets absent from the donor factors."""
    from ..model.native_adapters import create_adapter
    from ..tune.learned.bank import SharedBasis, weight_svd_basis
    from ..tune.low_dof import extract_factor_basis

    target_list = list(targets)
    r = int(rank)
    sub = extract_factor_basis(factor_dirs, max_rank=r, max_components=1, include_family_slices=False)
    fallback = weight_svd_basis(engine, target_list, r)
    left: dict[str, torch.Tensor] = {}
    right: dict[str, torch.Tensor] = {}
    warmed = 0
    for name in target_list:
        matched = _match_target_key(name, sub.left_u)
        if matched is not None and matched in sub.right_v:
            u = sub.left_u[matched].float()
            v = sub.right_v[matched].float()
            fb_l = fallback.left[name].float()
            fb_r = fallback.right[name].float()
            if u.shape[0] == fb_l.shape[0] and v.shape[0] == fb_r.shape[0]:
                # Pad remaining columns (if donor effective rank < r) from base SVD orthogonalized columns.
                k_u = min(r, u.shape[1])
                k_v = min(r, v.shape[1])
                l_mat = fb_l.clone()
                r_mat = fb_r.clone()
                l_mat[:, :k_u] = u[:, :k_u]
                r_mat[:, :k_v] = v[:, :k_v]
                left[name] = l_mat.contiguous()
                right[name] = r_mat.contiguous()
                warmed += 1
                continue
        left[name] = fallback.left[name].float().clone()
        right[name] = fallback.right[name].float().clone()
    if warmed == 0:
        raise ValueError(
            f'create_learned_compiler_basis_from_factors matched 0/{len(target_list)} targets '
            f'(sample target={target_list[0] if target_list else None!r}, '
            f'sample donor={next(iter(sub.left_u), None)!r})'
        )

    shared = SharedBasis(
        dict(fallback.native_identity),
        r,
        left,
        right,
        {'kind': 'lora-delta-svd', 'donors': list(sub.donors), 'warmed_targets': warmed},
    )
    basis_rec = shared.to_artifact(engine, owner=owner)
    adapter_rec = create_adapter(
        engine,
        {'kind': 'xs', 'rank': r, 'parameter_names': target_list, 'basis_id': basis_rec.id},
        owner,
    )
    return LearnedBankBasis(shared, basis_id=basis_rec.id, adapter_id=adapter_rec.id)


def create_learned_compiler_basis_from_subspace(
    engine,
    subspace_basis,
    targets,
    rank: int,
    owner=None,
) -> LearnedBankBasis:
    """Warm-start ``LearnedBankBasis`` directly from a saved ``FactorSubspaceBasis`` (``program_tune.py extract-basis``)."""
    from ..model.native_adapters import create_adapter
    from ..tune.learned.bank import SharedBasis, weight_svd_basis
    from ..tune.low_dof import FactorSubspaceBasis

    sub = subspace_basis if isinstance(subspace_basis, FactorSubspaceBasis) else FactorSubspaceBasis.load(subspace_basis)
    target_list = list(targets)
    r = int(rank)
    fallback = weight_svd_basis(engine, target_list, r)
    left: dict[str, torch.Tensor] = {}
    right: dict[str, torch.Tensor] = {}
    warmed = 0
    for name in target_list:
        matched = _match_target_key(name, sub.left_u)
        if matched is not None and matched in sub.right_v:
            u = sub.left_u[matched].float()
            v = sub.right_v[matched].float()
            fb_l = fallback.left[name].float()
            fb_r = fallback.right[name].float()
            if u.shape[0] == fb_l.shape[0] and v.shape[0] == fb_r.shape[0]:
                k_u = min(r, u.shape[1])
                k_v = min(r, v.shape[1])
                l_mat = fb_l.clone()
                r_mat = fb_r.clone()
                l_mat[:, :k_u] = u[:, :k_u]
                r_mat[:, :k_v] = v[:, :k_v]
                left[name] = l_mat.contiguous()
                right[name] = r_mat.contiguous()
                warmed += 1
                continue
        left[name] = fallback.left[name].float().clone()
        right[name] = fallback.right[name].float().clone()
    shared = SharedBasis(
        dict(fallback.native_identity),
        r,
        left,
        right,
        {'kind': 'subspace-basis', 'donors': list(sub.donors), 'warmed_targets': warmed},
    )
    basis_rec = shared.to_artifact(engine, owner=owner)
    adapter_rec = create_adapter(
        engine,
        {'kind': 'xs', 'rank': r, 'parameter_names': target_list, 'basis_id': basis_rec.id},
        owner,
    )
    return LearnedBankBasis(shared, basis_id=basis_rec.id, adapter_id=adapter_rec.id)


def project_factor_cores(
    factor_dir: str,
    left_basis: dict[str, torch.Tensor],
    right_basis: dict[str, torch.Tensor],
) -> dict[str, torch.Tensor]:
    """Project a verified Mode-P LoRA export into ``(left_basis, right_basis)`` -> target cores ``C* = pinv(U) (s B A) pinv(V)^T``."""
    from ..tune.low_dof import _load_factor_dir

    entries, _ = _load_factor_dir(factor_dir)
    cores: dict[str, torch.Tensor] = {}
    for name, (b, a, scale) in entries.items():
        basis_key = _match_target_key(name, left_basis)
        if basis_key is None or basis_key not in right_basis:
            continue
        u = left_basis[basis_key].detach().float()
        v = right_basis[basis_key].detach().float()
        if u.shape[0] != b.shape[0] or v.shape[0] != a.shape[1]:
            continue
        b_dev = b.to(device=u.device, dtype=torch.float32)
        a_dev = a.to(device=u.device, dtype=torch.float32)
        u_pinv = torch.linalg.pinv(u)
        v_pinv_t = torch.linalg.pinv(v).transpose(0, 1)
        core = float(scale) * ((u_pinv @ b_dev) @ (a_dev @ v_pinv_t))
        cores[basis_key] = core.reshape(-1).detach().cpu().contiguous()
    if not cores:
        raise ValueError(
            f'project_factor_cores matched 0 targets from {factor_dir} '
            f'(sample donor={next(iter(entries), None)!r}, sample basis={next(iter(left_basis), None)!r})'
        )
    return cores


def adapter_distillation_loss(
    head: 'CompiledSiteHead',
    init_values: dict[str, torch.Tensor],
    target_cores: dict[str, torch.Tensor],
    *,
    hidden_taps: list[torch.Tensor] | None = None,
) -> torch.Tensor:
    """2nd-Futamura adapter distillation loss: regress ``head``'s predicted cores onto execution-winning LoRA cores."""
    compiled = head(init_values, hidden_taps=hidden_taps, kv=False, adapter=True, apply_dropout=False)
    losses = []
    for name, tgt in target_cores.items():
        if name not in compiled.cores:
            continue
        pred = compiled.cores[name].float()
        t = tgt.detach().to(device=pred.device, dtype=torch.float32)
        if pred.shape != t.shape:
            continue
        losses.append(F.mse_loss(pred, t))
    if not losses:
        raise ValueError('adapter_distillation_loss: no overlapping target cores with head')
    return torch.stack(losses).mean()


@dataclass(frozen=True)
class CompiledSiteConfig:
    layout: tuple                      # ((state tensor name, row shape), ...)
    targets: tuple                     # (adapter target name, ...)
    rank: int = 16
    taps: tuple = ()
    num_slots: int = 16
    value_dim: int = 256
    key_dim: int = 128
    num_heads: int = 4
    adapter_heads: int = 4
    adapter_inner_rank: int = 4        # >0: AdapterReader V2 factorized tanh(diag + U V^T); 0: dense r*r
    null_mass: float = 0.1             # null-memory restraint mass for evidence-weighted slot gating
    kv_drop: float = 0.0               # independent KV-channel dropout during training (T2 uses 0.1)
    adapter_drop: float = 0.0          # independent adapter-channel dropout during training (T2 uses 0.1)
    state_residual_scale: float = 0.1  # >0: tanh-bounded KV/conv residual * learnable scale (prevents rollout KV degradation); 0: unbounded legacy
    tap_source: str = 'state'          # 'state': .nzs state rows (default) | 'hidden': LFM3 residual-stream hidden taps
    hidden_tap_dims: tuple = ()        # tap widths when tap_source == 'hidden'
    variational_kb: bool = False       # True: variational (mu, log_sigma) KB slots + VIB KL; False preserves legacy checkpoints
    precision_gate: bool = True        # attenuate KB slot evidence weight by Bayesian precision 1/(1 + mean(sigma^2)/ref_sigma^2)
    kb_detach_precision_gate: bool = True  # detach log_sigma inside precision_gate so noisy slots cannot self-mute via CE grad
    kb_kl_beta: float = 1e-3           # VIB KL weight on KB slots
    kb_free_bits: float = 0.002        # per-dim KL free bits (nats); 0.002 keeps kl_dim live around prior_sigma=0.25
    kb_prior_sigma: float = 0.25       # target exploration prior std for unit-RMS VIB KL
    kb_max_log_sigma: float = -0.5     # upper clamp on log_sigma during SFT (sigma <= 0.606)
    kb_precision_ref_sigma: float = 1.0  # unit-RMS signal std reference for precision_confidence
    use_site: bool = True              # False (--kb-only): omit z_site slots so frozen/random site slots never compete with z_kb
    normalize_site_slots: bool = True  # RMS-normalize z_site in HeaderEncoder to match unit-RMS z_kb (legacy checkpoints default False)
    compressed_tokens: int = 0         # >0: prompt-compression bottleneck replacing N header tokens with K<=N latent tokens (0: legacy full residual)
    subspace_components: int = 0       # >0: low-DOF subspace prediction c in R^K over shared [K, r, r] component cores (0: legacy per-target cores)
    learn_subspace_components: bool = True  # whether shared [K, r, r] subspace component cores are trainable parameters
    support_conditioning: bool = False  # True: condition on 1..K verified same-site support trace slots alongside header
    kb_evidence_weighting: str = 'attention_only'  # 'attention_only': log(w_k) in attention softmax only (avoids ~w_k^2 double-attenuation); 'both': legacy g_k value shrink + log(w_k)

    def __post_init__(self):
        if self.kb_evidence_weighting not in ('attention_only', 'both'):
            raise ValueError(
                f"kb_evidence_weighting must be 'attention_only' or 'both', got {self.kb_evidence_weighting!r}"
            )

    def to_dict(self):
        return {
            'layout': [[name, list(shape)] for name, shape in self.layout],
            'targets': list(self.targets),
            'rank': self.rank,
            'taps': list(self.taps),
            'num_slots': self.num_slots,
            'value_dim': self.value_dim,
            'key_dim': self.key_dim,
            'num_heads': self.num_heads,
            'adapter_heads': self.adapter_heads,
            'adapter_inner_rank': self.adapter_inner_rank,
            'null_mass': self.null_mass,
            'kv_drop': self.kv_drop,
            'adapter_drop': self.adapter_drop,
            'state_residual_scale': self.state_residual_scale,
            'tap_source': self.tap_source,
            'hidden_tap_dims': list(self.hidden_tap_dims),
            'variational_kb': bool(self.variational_kb),
            'precision_gate': bool(self.precision_gate),
            'kb_detach_precision_gate': bool(self.kb_detach_precision_gate),
            'kb_kl_beta': float(self.kb_kl_beta),
            'kb_free_bits': float(self.kb_free_bits),
            'kb_prior_sigma': float(self.kb_prior_sigma),
            'kb_max_log_sigma': float(self.kb_max_log_sigma),
            'kb_precision_ref_sigma': float(self.kb_precision_ref_sigma),
            'use_site': bool(self.use_site),
            'normalize_site_slots': bool(self.normalize_site_slots),
            'compressed_tokens': int(self.compressed_tokens),
            'subspace_components': int(self.subspace_components),
            'learn_subspace_components': bool(self.learn_subspace_components),
            'support_conditioning': bool(self.support_conditioning),
            'kb_evidence_weighting': str(self.kb_evidence_weighting),
        }

    @classmethod
    def from_dict(cls, data):
        # strict: a saved config naming a field this code does not have is another head, not a default.
        # Older configs without state_residual_scale used unbounded residuals (0.0).
        extra = {key: (tuple(value) if key in ('taps', 'hidden_tap_dims') else value) for key, value in data.items()
                 if key not in ('layout', 'targets')}
        if 'state_residual_scale' not in extra:
            extra['state_residual_scale'] = 0.0
        if 'tap_source' not in extra:
            extra['tap_source'] = 'state'
        if 'hidden_tap_dims' not in extra:
            extra['hidden_tap_dims'] = ()
        extra.setdefault('variational_kb', False)
        extra.setdefault('precision_gate', True)
        extra.setdefault('kb_detach_precision_gate', True)
        extra.setdefault('kb_kl_beta', 1e-3)
        extra.setdefault('kb_free_bits', 0.1)
        extra.setdefault('kb_prior_sigma', 1.0)
        extra.setdefault('kb_max_log_sigma', 2.0)
        extra.setdefault('kb_precision_ref_sigma', 1.0)
        extra.setdefault('use_site', True)
        # Legacy saved configs predating normalize_site_slots did not RMS-normalize z_site.
        extra.setdefault('normalize_site_slots', False)
        extra.setdefault('compressed_tokens', 0)
        extra.setdefault('subspace_components', 0)
        extra.setdefault('learn_subspace_components', True)
        extra.setdefault('support_conditioning', False)
        # Legacy saved configs predating kb_evidence_weighting used both g_k value shrink and log(w_k).
        extra.setdefault('kb_evidence_weighting', 'both')
        return cls(layout=tuple((name, tuple(shape)) for name, shape in data['layout']), targets=tuple(data['targets']),
                   **extra)


@dataclass
class CompiledSite:
    """One compiled site: the header state values (compressed K-token or full N-token), the xs cores and slots."""
    state_values: dict                 # layers.<i>.<field> -> [k_eff or n, ...] FP32
    cores: dict                        # target name -> [rank * rank] FP32
    z_site: torch.Tensor               # [1, M_site, value_dim]
    k_site: torch.Tensor
    weights: torch.Tensor
    subspace_coeffs: torch.Tensor | None = None  # [K] FP32 when config.subspace_components > 0


class CompiledSiteHead(nn.Module):
    """``Z = [z_site, z_kb, null] -> (header state residual, xs cores)``; ``HeaderEncoder`` reads the header's text
    state for ``z_site``.

    Every parameter is FP32 (AGENTS.md precision). The output layers start at zero, so an untrained head compiles a
    site to its text state and a zero adapter (the base reading the header in context) whatever ``z_kb`` holds.
    Retrieved slots enter with their evidence ``log w`` competing against the learned null slot's ``log null_mass``
    in attention softmax (``kb_evidence_weighting='attention_only'``, default; opt-out ``'both'`` also applies legacy
    ``g = w / (null_mass + w)`` value shrinkage), so weak evidence leaves the null and site slots dominant without
    double-attenuating low-weight slots."""

    def __init__(self, config: CompiledSiteConfig):
        super().__init__()
        self.config = config
        shapes = dict(config.layout)
        taps = config.taps or tuple(default_taps(config.layout))
        self.taps = tuple(taps)
        if config.tap_source == 'hidden' and config.hidden_tap_dims:
            tap_dims = tuple(int(d) for d in config.hidden_tap_dims)
        else:
            tap_dims = tuple(math.prod(shapes[name]) for name in self.taps)
        self.encoder = HeaderEncoder(HeaderEncoderConfig(
            tap_dims=tap_dims, num_slots=config.num_slots,
            value_dim=config.value_dim, key_dim=config.key_dim,
            num_heads=config.num_heads,
            normalize_slots=bool(getattr(config, 'normalize_site_slots', False)),
        ))
        d = config.value_dim
        # Learned null-memory slot & slot-type embeddings (site=0, kb=1, null=2)
        self.null_slot = nn.Parameter(torch.zeros(1, 1, d))
        self.slot_type_emb = nn.Embedding(3, d)
        nn.init.normal_(self.slot_type_emb.weight, std=0.02)
        self.support_type_emb = (
            nn.Parameter(torch.randn(1, 1, d) * 0.02) if bool(config.support_conditioning) else None
        )

        # Header state readout: either full-length residual (compressed_tokens == 0) or short-K prompt-compression bottleneck
        self.token_query = nn.Linear(d, d)
        self.slot_key = nn.Linear(d, d)
        if int(config.compressed_tokens) > 0:
            self.compressed_queries = nn.Parameter(torch.randn(1, int(config.compressed_tokens), d) * 0.02)
            self.compressed_norm = nn.LayerNorm(d)
        else:
            self.compressed_queries = None
            self.compressed_norm = None
        self.state_out = nn.ModuleDict({name.replace('.', '__'): nn.Linear(d, math.prod(shape))
                                        for name, shape in config.layout})
        for layer in self.state_out.values():
            nn.init.zeros_(layer.weight)
            nn.init.zeros_(layer.bias)
        self.state_scale = (
            nn.Parameter(torch.full((len(config.layout),), float(config.state_residual_scale)))
            if (int(config.compressed_tokens) == 0 and float(config.state_residual_scale) > 0.0) else None
        )

        # AdapterReader: either low-DOF subspace prediction (c in R^K over shared component cores) or AdapterReader V2
        self.family_queries = nn.Parameter(torch.randn(config.adapter_heads, d) * d ** -.5)
        self.family_slot_key = nn.Linear(d, d)
        self.family_mlp = nn.ModuleList([
            nn.Sequential(nn.Linear(d, d), nn.SiLU()) for _ in range(config.adapter_heads)
        ])
        self._inner_rank = min(int(config.adapter_inner_rank), int(config.rank)) if config.adapter_inner_rank > 0 else 0
        self._subspace_k = max(0, int(config.subspace_components))
        if self._subspace_k > 0:
            self.core_out = nn.ModuleDict()
            self.subspace_mlp = nn.Sequential(nn.Linear(d, d), nn.SiLU())
            self.coeff_out = nn.Linear(d, self._subspace_k)
            nn.init.zeros_(self.coeff_out.weight)
            nn.init.zeros_(self.coeff_out.bias)
            self.subspace_scale = nn.Parameter(torch.ones(1))
            r = int(config.rank)
            init_scale = (r * math.sqrt(self._subspace_k)) ** -0.5
            if bool(config.learn_subspace_components):
                self.subspace_components = nn.ParameterDict({
                    name.replace('.', '__'): nn.Parameter(torch.randn(self._subspace_k, r, r) * init_scale)
                    for name in config.targets
                })
                self._subspace_buf_names: dict[str, str] = {}
            else:
                self.subspace_components = None
                self._subspace_buf_names = {}
                for idx_t, name in enumerate(config.targets):
                    bname = f'_sub_comp_{idx_t}'
                    self.register_buffer(bname, torch.randn(self._subspace_k, r, r) * init_scale)
                    self._subspace_buf_names[name] = bname
        else:
            self.subspace_mlp = None
            self.coeff_out = None
            self.subspace_scale = None
            self.subspace_components = None
            self._subspace_buf_names = {}
            per_core = (config.rank * (1 + 2 * self._inner_rank)) if self._inner_rank > 0 else (config.rank * config.rank)
            self.core_out = nn.ModuleDict({name.replace('.', '__'): nn.Linear(d, per_core)
                                           for name in config.targets})
            for layer in self.core_out.values():
                nn.init.zeros_(layer.weight)
                nn.init.zeros_(layer.bias)
                if self._inner_rank > 0:
                    # C = tanh(diag + U V^T) with U = V = 0 is a saddle: dC/dU = V and dC/dV = U are both zero, so the
                    # low-rank part would never train. U starts nonzero and V at zero: C is still 0 at step 0, and V
                    # (then U) receives gradient from the first step.
                    with torch.no_grad():
                        layer.bias.view(config.rank, 1 + 2 * self._inner_rank)[:, 1:1 + self._inner_rank].normal_(
                            std=config.rank ** -.5)
        # Learnable core output scale (starts at 1.0; tanh keeps cores bounded while zero-init preserves step 0)
        self.core_scale = nn.Parameter(torch.ones(config.adapter_heads))
        self.float()

    def _get_subspace_component(self, name: str) -> torch.Tensor:
        if self.subspace_components is not None:
            return self.subspace_components[name.replace('.', '__')]
        return getattr(self, self._subspace_buf_names[name])

    @torch.no_grad()
    def load_subspace_basis(self, subspace_basis) -> int:
        """Load per-target ``[K, r, r]`` PCA/SVD component cores from a ``FactorSubspaceBasis`` into this head."""
        from ..tune.low_dof import FactorSubspaceBasis
        if self._subspace_k <= 0:
            raise ValueError('load_subspace_basis requires config.subspace_components > 0')
        sub = subspace_basis if isinstance(subspace_basis, FactorSubspaceBasis) else FactorSubspaceBasis.load(subspace_basis)
        r = int(self.config.rank)
        k_head = self._subspace_k
        loaded = 0
        for name in self.config.targets:
            matched = _match_target_key(name, sub.components)
            if matched is None:
                continue
            src = sub.components[matched].detach().float()   # [K_src, r_src, r_src]
            dst = self._get_subspace_component(name)
            buf = torch.zeros_like(dst)
            k_copy = min(k_head, int(src.shape[0]))
            r_copy = min(r, int(src.shape[1]), int(src.shape[2]))
            buf[:k_copy, :r_copy, :r_copy] = src[:k_copy, :r_copy, :r_copy].to(device=dst.device, dtype=dst.dtype)
            dst.copy_(buf)
            loaded += 1
        return loaded

    def encode(self, init_values, *, hidden_taps: list[torch.Tensor] | None = None):
        """``(z_site, k_site, weights, token context [1, n, d])`` from state rows or LFM3 residual-stream hidden taps."""
        device = self.family_queries.device
        if hidden_taps is not None:
            taps = [
                (t.to(device=device, dtype=torch.float32) if t.ndim == 3 else t.to(device=device, dtype=torch.float32)[None])
                for t in hidden_taps
            ]
        else:
            taps = [init_values[name].to(device=device, dtype=torch.float32).flatten(1)[None] for name in self.taps]
        context = self.encoder.context(taps)
        z, k, w = self.encoder.pool(context)
        return z, k, w, context

    def kb_only_parameters(self) -> list[nn.Parameter]:
        """Parameters of the KB-to-decoder readout bridge only (freezing HeaderEncoder, AdapterReader, and null_slot).

        Freezing ``null_slot`` at 0 alongside ``null_kb_prob > 0`` prevents ``--kb-only`` training from memorizing a
        KB-free global bias shortcut instead of learning to read retrieved KB slots."""
        params: list[nn.Parameter] = [self.slot_type_emb.weight]
        params.extend(self.token_query.parameters())
        params.extend(self.slot_key.parameters())
        params.extend(self.state_out.parameters())
        if self.state_scale is not None:
            params.append(self.state_scale)
        return params

    def _assemble_unified_slots(
        self,
        z_site: torch.Tensor,
        w_site: torch.Tensor,
        *,
        slot_valid: torch.Tensor | None = None,
        z_support: torch.Tensor | None = None,
        w_support: torch.Tensor | None = None,
        support_valid: torch.Tensor | None = None,
        z_kb: torch.Tensor | None = None,
        w_kb: torch.Tensor | None = None,
        kb_valid: torch.Tensor | None = None,
        log_sigma_kb: torch.Tensor | None = None,
        use_site: bool | None = None,
        use_precision_gate: bool | None = None,
        detach_precision_gate: bool | None = None,
    ):
        """Site slots (omitted when ``use_site=False``), evidence-gated support-trace slots, evidence-gated (and
        precision-weighted when variational) KB slots, and the learned null slot."""
        device = z_site.device
        b, m_s, d = z_site.shape
        site_emb = self.slot_type_emb.weight[0].view(1, 1, d)
        kb_emb = self.slot_type_emb.weight[1].view(1, 1, d)
        null_emb = self.slot_type_emb.weight[2].view(1, 1, d)

        eff_use_site = bool(getattr(self.config, 'use_site', True)) if use_site is None else bool(use_site)
        weighting = str(getattr(self.config, 'kb_evidence_weighting', 'attention_only'))
        if weighting not in ('attention_only', 'both'):
            raise ValueError(f"kb_evidence_weighting must be 'attention_only' or 'both', got {weighting!r}")
        parts_z: list[torch.Tensor] = []
        parts_logw: list[torch.Tensor] = []
        parts_valid: list[torch.Tensor] = []

        if eff_use_site:
            site_valid = torch.ones((b, m_s), dtype=torch.bool, device=device) if slot_valid is None else slot_valid.to(device=device, dtype=torch.bool)
            if bool(site_valid.any()):
                w_s = w_site.to(device=device, dtype=torch.float32).clamp_min(1e-6)
                w_s = torch.where(site_valid, w_s, torch.zeros_like(w_s))
                parts_z.append(z_site + site_emb)
                parts_logw.append(torch.log(w_s.clamp_min(1e-6)))
                parts_valid.append(site_valid)

        if z_support is not None and z_support.shape[1] > 0:
            z_sup_f = z_support.to(device=device, dtype=torch.float32)
            m_sup = z_sup_f.shape[1]
            v_sup = (
                torch.ones((b, m_sup), dtype=torch.bool, device=device)
                if support_valid is None else support_valid.to(device=device, dtype=torch.bool)
            )
            if w_support is None:
                w_sup = v_sup.float()
            else:
                w_sup = w_support.to(device=device, dtype=torch.float32).clamp_min(0.0) * v_sup.float()
            sup_emb = self.support_type_emb if self.support_type_emb is not None else kb_emb
            if weighting == 'both':
                null_m = float(self.config.null_mass)
                g_sup = (w_sup / (null_m + w_sup)) * v_sup.float()
                z_sup_scaled = z_sup_f * g_sup.unsqueeze(-1)
            else:
                z_sup_scaled = z_sup_f * v_sup.float().unsqueeze(-1)
            parts_z.append(z_sup_scaled + sup_emb)
            parts_logw.append(torch.log(w_sup.clamp_min(1e-6)))
            parts_valid.append(v_sup & (w_sup > 0.0))

        if z_kb is not None and z_kb.shape[1] > 0:
            z_kb_f = z_kb.to(device=device, dtype=torch.float32)
            m_k = z_kb_f.shape[1]
            v_k = torch.ones((b, m_k), dtype=torch.bool, device=device) if kb_valid is None else kb_valid.to(device=device, dtype=torch.bool)
            if w_kb is None:
                w_k = v_k.float()
            else:
                w_k = w_kb.to(device=device, dtype=torch.float32).clamp_min(0.0) * v_k.float()
            # Bayesian precision gating: high-uncertainty KB slots smoothly attenuate toward the null_slot.
            # Detaching log_sigma inside precision_gate by default prevents CE loss from self-muting noisy early slots.
            eff_pg = bool(getattr(self.config, 'precision_gate', True)) if use_precision_gate is None else bool(use_precision_gate)
            if log_sigma_kb is not None and eff_pg:
                from .variational_kb import precision_confidence
                eff_detach = (
                    bool(getattr(self.config, 'kb_detach_precision_gate', True))
                    if detach_precision_gate is None else bool(detach_precision_gate)
                )
                ls_in = log_sigma_kb.detach() if eff_detach else log_sigma_kb
                prec = precision_confidence(
                    ls_in.to(device=device, dtype=torch.float32),
                    ref_sigma=float(getattr(self.config, 'kb_precision_ref_sigma', 1.0)),
                )
                w_k = w_k * prec
            if weighting == 'both':
                # Legacy: per-slot evidence gate g_m = w_m / (null_mass + w_m) on value AND log(w_m) in attention.
                null_m = float(self.config.null_mass)
                g_k = (w_k / (null_m + w_k)) * v_k.float()
                z_kb_scaled = z_kb_f * g_k.unsqueeze(-1)
            else:
                # Default ('attention_only'): leave z_kb_f unshrunk (validity-masked only) so log(w_k) competes cleanly
                # once against log(null_mass) in attention softmax instead of double-attenuating low-weight slots (~w_k^2).
                z_kb_scaled = z_kb_f * v_k.float().unsqueeze(-1)
            parts_z.append(z_kb_scaled + kb_emb)
            parts_logw.append(torch.log(w_k.clamp_min(1e-6)))
            parts_valid.append(v_k & (w_k > 0.0))

        # Append learned null-memory slot with fixed null_mass anchor so low-evidence queries stay near identity
        parts_z.append(self.null_slot.expand(b, 1, d) + null_emb)
        parts_logw.append(torch.full((b, 1), math.log(max(1e-6, float(self.config.null_mass))), device=device, dtype=torch.float32))
        parts_valid.append(torch.ones((b, 1), dtype=torch.bool, device=device))

        z_all = torch.cat(parts_z, dim=1)
        log_w = torch.cat(parts_logw, dim=1)
        valid_all = torch.cat(parts_valid, dim=1)
        return z_all, log_w, ~valid_all

    def _synthesize_core(self, raw: torch.Tensor, scale: torch.Tensor) -> torch.Tensor:
        r = self.config.rank
        if self._inner_rank > 0:
            kc = self._inner_rank
            parts = raw.reshape(r, 1 + 2 * kc)
            diag = torch.diag(parts[:, 0])
            u = parts[:, 1:1 + kc]
            v = parts[:, 1 + kc:]
            core = torch.tanh(diag + u @ v.transpose(-1, -2)) * scale
            return core.reshape(r * r)
        return torch.tanh(raw) * scale

    def forward(
        self,
        init_values,
        *,
        hidden_taps=None,
        z_slots=None,
        slot_valid=None,
        slot_weights=None,
        z_support=None,
        w_support=None,
        support_valid=None,
        z_kb=None,
        k_kb=None,
        w_kb=None,
        kb_valid=None,
        log_sigma_kb=None,
        use_site: bool | None = None,
        use_precision_gate: bool | None = None,
        detach_precision_gate: bool | None = None,
        kv: bool = True,
        adapter: bool = True,
        apply_dropout: bool = True,
    ):
        """Compile one site from its header text state ``init_values`` (or LFM3 ``hidden_taps``).

        - ``z_slots`` ([1, M, d]) replaces the slots read from the header (a Tier-1.5 refined ``z_site``, an FO-MAML
          inner step, a shuffled control).
        - ``z_support`` ([1, M_sup, d]) with ``w_support`` / ``support_valid``: verified same-site execution trace
          summaries giving behavioral signal beyond static header text.
        - ``z_kb`` ([1, M_kb, d]) with ``w_kb`` / ``kb_valid``: retrieved experience slots (Live-KB writer or Stage C),
          read by both the state readout and the adapter head. ``k_kb`` is accepted for the retrieval record.
        - When ``config.compressed_tokens > 0``: synthesizes ``k_eff = min(compressed_tokens, N)`` latent state tokens
          purely from ``Z = [z_site, z_support, z_kb, null]`` (ZERO leakage of unstripped ``init_values``!).
        - When ``config.subspace_components > 0``: predicts low-DOF ``c in R^K`` over shared ``[K, r, r]`` component
          cores instead of raw per-target cores.
        - ``kv`` / ``adapter`` False leave that half at its step-0 value (text state or zeros in compressed mode / a
          zero core): the reader ablations. During training each is dropped independently with ``kv_drop`` / ``adapter_drop``.
        """
        z_site, k_site, w_site, context = self.encode(init_values, hidden_taps=hidden_taps)
        z_s = z_site if z_slots is None else z_slots.to(context)
        w_s = w_site if slot_weights is None else slot_weights.to(context)
        if w_s.shape[:2] != z_s.shape[:2]:
            w_s = torch.ones(z_s.shape[:2], device=z_s.device, dtype=torch.float32)

        # Independent reader dropout during training (never drop both channels on the same step)
        if self.training and apply_dropout and kv and adapter:
            # drawn on the CPU generator, which a resume restores (a CUDA draw would not be resumable)
            if self.config.kv_drop > 0.0 and float(torch.rand(())) < self.config.kv_drop:
                kv = False
            elif self.config.adapter_drop > 0.0 and float(torch.rand(())) < self.config.adapter_drop:
                adapter = False

        z_all, log_w, pad_mask = self._assemble_unified_slots(
            z_s, w_s, slot_valid=slot_valid,
            z_support=z_support, w_support=w_support, support_valid=support_valid,
            z_kb=z_kb, w_kb=w_kb, kb_valid=kb_valid, log_sigma_kb=log_sigma_kb,
            use_site=use_site, use_precision_gate=use_precision_gate, detach_precision_gate=detach_precision_gate,
        )

        # Header state readout: compressed bottleneck (zero unstripped leakage) OR legacy full-length residual
        if self.compressed_queries is not None:
            n_src = int(next(iter(init_values.values())).shape[0])
            k_eff = max(1, min(int(self.config.compressed_tokens), n_src))
            if kv:
                q_comp = self.compressed_queries[:, :k_eff, :].to(device=z_s.device, dtype=torch.float32)
                scores = self.token_query(q_comp) @ self.slot_key(z_all).transpose(-1, -2) / math.sqrt(z_all.shape[-1])
                scores = scores + log_w[:, None, :]
                scores = scores.masked_fill(pad_mask[:, None, :], float('-inf'))
                mixed = self.compressed_norm((scores.softmax(-1) @ z_all)[0])          # [k_eff, d]
                values = {
                    name: self.state_out[name.replace('.', '__')](mixed).reshape(k_eff, *shape)
                    for name, shape in self.config.layout
                }
            else:
                values = {
                    name: torch.zeros((k_eff, *shape), device=z_s.device, dtype=torch.float32)
                    for name, shape in self.config.layout
                }
        else:
            values = {name: init_values[name].to(device=z_s.device, dtype=torch.float32) for name, _ in self.config.layout}
            if kv:
                scores = self.token_query(context) @ self.slot_key(z_all).transpose(-1, -2) / math.sqrt(z_all.shape[-1])
                scores = scores + log_w[:, None, :]
                scores = scores.masked_fill(pad_mask[:, None, :], float('-inf'))
                mixed = (scores.softmax(-1) @ z_all)[0]                                # [n, d]
                for idx_layout, (name, shape) in enumerate(self.config.layout):
                    raw_delta = self.state_out[name.replace('.', '__')](mixed).reshape(mixed.shape[0], *shape)
                    delta = torch.tanh(raw_delta) * self.state_scale[idx_layout] if self.state_scale is not None else raw_delta
                    values[name] = values[name] + delta

        # AdapterReader: low-DOF subspace c in R^K OR per-target AdapterReader V2 cores
        cores = {}
        subspace_coeffs = None
        if adapter:
            keyed = self.family_slot_key(z_all)[0]                                     # [M_all, d]
            a_scores = (self.family_queries @ keyed.transpose(0, 1)) / math.sqrt(z_all.shape[-1])
            a_scores = a_scores + log_w[0][None, :]
            a_scores = a_scores.masked_fill(pad_mask[0][None, :], float('-inf'))
            pooled = a_scores.softmax(-1) @ z_all[0]                                   # [heads, d]
            family_h = [self.family_mlp[h](pooled[h]) for h in range(self.config.adapter_heads)]
            if self._subspace_k > 0:
                h_global = self.subspace_mlp(torch.stack(family_h, dim=0).mean(dim=0))  # [d]
                subspace_coeffs = torch.tanh(self.coeff_out(h_global)) * self.subspace_scale  # [K]
                r = int(self.config.rank)
                for name in self.config.targets:
                    comp = self._get_subspace_component(name)                           # [K, r, r]
                    cores[name] = torch.einsum('k,kij->ij', subspace_coeffs, comp).reshape(r * r)
            else:
                for name in self.config.targets:
                    family = target_family(name) % self.config.adapter_heads
                    raw = self.core_out[name.replace('.', '__')](family_h[family])
                    cores[name] = self._synthesize_core(raw, self.core_scale[family])
        else:
            if self._subspace_k > 0:
                subspace_coeffs = torch.zeros(self._subspace_k, device=z_s.device, dtype=torch.float32)
            for name in self.config.targets:
                cores[name] = torch.zeros(self.config.rank * self.config.rank, device=z_s.device)

        return CompiledSite(values, cores, z_site, k_site, w_site, subspace_coeffs=subspace_coeffs)


def compiled_block(init_block, values, device=None):
    """The state block carrying the compiled values (no producer kind: every engine splices it as stored)."""
    layers = []
    for index, layer in enumerate(init_block.layers):
        copied = dict(layer)
        for field in ('gated_inputs', 'raw_k', 'v'):
            name = f'layers.{index}.{field}'
            if name in values:
                copied[field] = values[name] if device is None else values[name].to(device)
        layers.append(copied)
    return dataclasses.replace(init_block, layers=tuple(layers), producer_kind=None)


def create_compiler_adapter(engine, targets, rank, owner=None, *, basis_id=None):
    """The shared xs adapter on ``targets`` whose cores the head emits (uses ``basis_id`` if provided)."""
    from ..model.native_adapters import create_adapter
    options = {'kind': 'xs', 'rank': int(rank), 'parameter_names': list(targets)}
    if basis_id is not None:
        options['basis_id'] = basis_id
    return create_adapter(engine, options, owner).id


def core_tensors(engine, adapter_id, cores, *, device=None):
    """The adapter's coefficient tensors with the compiled cores (FP32, the artifact's own shapes).

    Keeps tensors on ``device`` (e.g. engine.device) instead of round-tripping through CPU store tensors."""
    record = engine.store.get_native_tensor_artifact(adapter_id)
    out = {}
    for name, stored in record.artifact.tensors.items():
        core = cores[name]
        target_dev = device if device is not None else stored.device
        out[name] = core.reshape(stored.shape).to(device=target_dev, dtype=torch.float32)
    return out


def site_loss(
    engine,
    head,
    site,
    *,
    adapter_id,
    init_block,
    stub_block=None,
    z_slots=None,
    slot_valid=None,
    slot_weights=None,
    z_support=None,
    w_support=None,
    support_valid=None,
    z_kb=None,
    k_kb=None,
    w_kb=None,
    kb_valid=None,
    log_sigma_kb=None,
    use_site: bool | None = None,
    use_precision_gate: bool | None = None,
    detach_precision_gate: bool | None = None,
    basis_module: LearnedBankBasis | None = None,
    extra_cores: dict[str, torch.Tensor] | None = None,
    kv: bool = True,
    adapter: bool = True,
    apply_dropout: bool = True,
    backward: bool = False,
    scale: float = 1.0,
    owner=None,
):
    """The native graph CE of one site row under its compiled stack; ``backward`` accumulates ``scale * loss`` into
    the head (and the basis, and whatever produced ``z_kb`` / ``z_support``). ``site``: ``{'graph', 'state_id'}``.

    ``stub_block``: optional compressed ``k_eff``-token ``NativeStateBlock`` used as the state template when
    ``head.config.compressed_tokens > 0`` (defaults to ``site.get('stub_block')`` or ``init_block``).
    ``basis_module``: a ``LearnedBankBasis`` whose live leaves the executor uses for the adapter's basis.
    ``extra_cores``: cores added to the head's in the shared basis (``C_scope``, ``C_body``, ``C_partial``)."""
    from ..serve.native_grad import native_graph_gradient
    init_vals = init_block_values(init_block)
    target_device = getattr(engine, 'device', None) or next(iter(init_vals.values())).device
    base_state_block = stub_block if stub_block is not None else site.get('stub_block', init_block)
    grad_ctx = torch.enable_grad() if backward else torch.no_grad()
    with grad_ctx:
        compiled = head(
            init_vals,
            z_slots=z_slots,
            slot_valid=slot_valid,
            slot_weights=slot_weights,
            z_support=z_support,
            w_support=w_support,
            support_valid=support_valid,
            z_kb=z_kb,
            k_kb=k_kb,
            w_kb=w_kb,
            kb_valid=kb_valid,
            log_sigma_kb=log_sigma_kb,
            use_site=use_site,
            use_precision_gate=use_precision_gate,
            detach_precision_gate=detach_precision_gate,
            kv=kv,
            adapter=adapter,
            apply_dropout=apply_dropout,
        )
        cores_eff = compiled.cores if extra_cores is None else compose_site_cores(compiled.cores, extra_cores)
        state_id = site['state_id']
        state_overrides = {state_id: compiled_block(base_state_block, compiled.state_values, target_device)}
        state_modes = {state_id: 'same-base-adapter-state'}
        specs = {
            'adapter': {'kind': 'adapter', 'id': adapter_id},
            'state': {'kind': 'native-state', 'id': state_id},
        }

        coefficients = core_tensors(engine, adapter_id, cores_eff, device=target_device)
        leaves_override = {adapter_id: coefficients}
        if basis_module is not None:
            leaves_override[basis_module.basis_id] = basis_module.leaves_dict(device=target_device)

        body = {
            'schema': 'natlang.native-gradient-request/1',
            'native_identity': engine.native_identity,
            'graph': site['graph'],
            'invocation_adapters': {'turn': [{'id': adapter_id, 'scale': 1.0}]},
            'adapter_gradient_precision': 'fp32',
            'native_state_modes': state_modes,
        }

        def evaluate(loss, groups, meta):
            if backward and loss.requires_grad:
                (loss * scale).backward()
            return float(loss.detach())

        return native_graph_gradient(
            engine,
            body,
            owner,
            evaluation_callback=evaluate,
            adapter_leaves_override=leaves_override,
            native_state_overrides=state_overrides,
            evaluation_target_specs=specs,
        )


def init_block_values(block):
    from ..model.native_state_derivation import state_values
    return {name: value.detach() for name, value in state_values(block).items()}


@torch.no_grad()
def compile_release(
    engine,
    head,
    *,
    adapter_id,
    init_block,
    out,
    site_id,
    provenance,
    node=None,
    owner=None,
    z_slots=None,
    z_support=None,
    w_support=None,
    support_valid=None,
    z_kb=None,
    k_kb=None,
    w_kb=None,
    kb_valid=None,
    log_sigma_kb=None,
    basis_module: LearnedBankBasis | None = None,
    extra_cores: dict[str, torch.Tensor] | None = None,
):
    """Write one compiled site as a program-fit release (``tune.build`` layout): ``artifacts/`` (the basis and the
    compiled cores; a learned basis is written at its current value), ``states/`` (the compiled header state
    ``.nzs`` — compressed to ``k_eff`` tokens when ``head.config.compressed_tokens > 0``), ``result.json``. The native
    engine and SGLang bind it with ``--adapter-release``; llama.cpp and the page take ``tune.build.export_release_nodes``'
    GGUF LoRA and the state file (``--native-state``)."""
    from pathlib import Path
    from ..model.native_artifact import NativeTensorArtifact
    from ..tune.build import persist_artifacts
    out = Path(out)
    was_training = head.training
    head.eval()
    try:
        initial = init_block_values(init_block)
        compiled = head(
            initial,
            z_slots=z_slots,
            z_support=z_support,
            w_support=w_support,
            support_valid=support_valid,
            z_kb=z_kb,
            k_kb=k_kb,
            w_kb=w_kb,
            kb_valid=kb_valid,
            log_sigma_kb=log_sigma_kb,
            apply_dropout=False,
        )
        cores_eff = compiled.cores if extra_cores is None else compose_site_cores(compiled.cores, extra_cores)
        compressed_cap = int(getattr(head.config, 'compressed_tokens', 0) or 0)
        template_block = make_compressed_stub_block(init_block, compressed_cap) if compressed_cap > 0 else init_block
        block = compiled_block(template_block, {name: value.detach().to(device=initial[name].device, dtype=initial[name].dtype)
                                                for name, value in compiled.state_values.items()})
        state = engine.store.put_native_state(block, owner).id
        persist_artifacts(engine, [state], out / 'artifacts', out / 'states')

        header_tokens = len(init_block.token_ids)
        compiled_tokens = len(block.token_ids)
        soft_states = {STATE_NAME: {'state': state, 'site': site_id, 'tokens': compiled_tokens}}
        effective_adapter_id = adapter_id
        if basis_module is not None:
            _, effective_adapter_id = basis_module.save_artifact(engine, owner=owner)

        record = engine.store.get_native_tensor_artifact(effective_adapter_id)
        cores = {name: value.detach().cpu() for name, value in core_tensors(engine, effective_adapter_id, cores_eff).items()}
        artifact = engine.store.put_native_tensor_artifact(NativeTensorArtifact(
            'adapter-coefficients', engine.native_identity, cores, record.artifact.source_artifact_id,
            {'adapter_spec': record.artifact.provenance['adapter_spec']}), owner).id
        persist_artifacts(engine, [artifact], out / 'artifacts', out / 'states')
        result = {
            'schema': 'natlang.tune.build-result/1',
            'compiler': COMPILED_SITE_SCHEMA,
            'artifacts': [{'artifact': artifact, 'node': node or f'lambda:{site_id}'}],
            'softStates': soft_states,
            'compression': {
                'compressed_tokens_cap': compressed_cap,
                'header_tokens': header_tokens,
                'compiled_tokens': compiled_tokens,
                'header_tokens_saved': header_tokens - compiled_tokens,
                'header_compression_ratio': round(header_tokens / max(1, compiled_tokens), 4),
            },
            'provenance': provenance,
            'receipt': {'base_native_identity': dict(engine.native_identity)},
        }
        (out / 'result.json').write_text(json.dumps(result, indent=1, sort_keys=True))
        return result
    finally:
        head.train(was_training)
