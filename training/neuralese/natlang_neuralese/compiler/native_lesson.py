"""Write a verified lesson as a short span of the policy's native layer states."""

from __future__ import annotations

import os
import re
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

from ..model.native_adapters import execution_binding
from ..model.shared_state import native_step
from ..model.state_block import NativeStateBlock
from ..serve.store import native_state_id, read_native_state_file, write_native_state_file


class NativeLessonCodec(nn.Module):
    """Learn producer embeddings for a bounded summary in the policy's own call frame.

    Each position pools source tokens using a learned query with a positional bias.
    The policy runs its ordinary producer transform on those positions
    after reading the complete lesson. Only their native layer states reach the reader.
    """

    def __init__(self, embedding_dim: int, slots: int = 8):
        super().__init__()
        if slots < 1 or embedding_dim < 1:
            raise ValueError('native lesson width and slot count must be positive')
        self.slot_offsets = nn.Parameter(torch.zeros(slots, embedding_dim, dtype=torch.float32))
        self.slot_queries = nn.Parameter(torch.zeros_like(self.slot_offsets))

    def encode(self, engine, text: str) -> NativeStateBlock:
        if not isinstance(text, str) or not text.strip():
            raise ValueError('a native lesson needs nonempty text')
        with engine.native_execution_lock:
            if execution_binding(engine):
                raise ValueError('encode native lessons on the base policy outside a per-call adapter')
            model = engine.shared_model
            device = engine.device
            from ..serve.segment_tokens import tokenize_ids
            body = tokenize_ids(engine.tokenizer, text, split_special_tokens=True)
            count = min(self.slot_offsets.shape[0], len(body))
            if not count:
                raise ValueError('native lesson text encoded to zero tokens')
            prompt, segments, _ = engine.write_context(text, None)
            prompt_ids, _ = engine.capture_prompt(prompt, segments)
            prefix = [*prompt_ids, engine.role_tokens.produce_open]
            if len(prefix) + count + 1 > engine.context:
                raise ValueError('lesson and compressed span exceed the native model context')
            # The prefix is fixed across all writer updates. Chunk it with the same bound as
            # serving and stop the graph here so its full trajectory costs no activation memory.
            cache = None
            with torch.no_grad():
                for start in range(0, len(prefix), engine.prefill_tokens):
                    ids = torch.tensor([prefix[start:start + engine.prefill_tokens]], device=device)
                    cache = native_step(model, ids, cache)['cache']
                body_ids = torch.tensor([body], device=device)
                embeddings = model.embed(body_ids)
                source = embeddings[0].float()
            # At initialization each slot reads a different neighborhood. Distillation
            # can reweight any word, including one outside that neighborhood.
            centers = torch.arange(count, device=device) + 0.5
            positions = (torch.arange(len(body), device=device) + 0.5) * (count / len(body))
            scores = self.slot_queries[:count].to(source) @ F.normalize(source, dim=-1).T
            scores = scores - (centers[:, None] - positions).square()
            pooled = scores.softmax(dim=-1) @ source
            # Modulate actual lesson features. A free additive slot embedding would
            # also give unrelated lessons the same trainable, content-independent cue.
            summary_embeddings = pooled * (1 + self.slot_offsets[:count].to(pooled).tanh())
            # Token IDs identify positions in the native wire format. Soft states have no
            # producer_kind, so even engines with inline-text readback splice their tensors.
            summary = native_step(model, body_ids[:, -count:], cache, producing=True,
                                  embeddings=summary_embeddings.unsqueeze(0).to(embeddings.dtype))
            return NativeStateBlock(text='', **engine.native_identity,
                                    **{key: summary[key] for key in ('token_ids', 'positions', 'embeddings', 'layers')})


def _lesson_path(kb_path, state_id: str) -> Path:
    if not isinstance(state_id, str) or not re.fullmatch(r'nzs1_[a-z2-7]{52}', state_id):
        raise ValueError('invalid native lesson state id')
    db = Path(kb_path)
    return db.with_name(db.name + '.states') / (state_id + '.nzs')


def persist_lesson_block(kb_path, block: NativeStateBlock) -> str:
    """Publish the immutable state before committing its ID to the KB row."""
    block.validate()
    if block.derivation is not None or block.adapter_binding is not None:
        raise ValueError('a portable native lesson must be self-contained')
    ident = native_state_id(block)
    path = _lesson_path(kb_path, ident)
    if not path.parent.is_dir():
        path.parent.mkdir(exist_ok=True)
        fd = os.open(path.parent.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    if path.exists():
        read_native_state_file(path, expected_id=ident)
    else:
        write_native_state_file(path, block.metadata(), block.tensors(), durable=True)
    return ident


def load_lesson_block(kb_path, state_id: str, engine) -> NativeStateBlock:
    """Read the content-addressed payload after a restart, checking the serving policy."""
    state = read_native_state_file(_lesson_path(kb_path, state_id), expected_id=state_id)
    state.require_native(**engine.native_identity)
    if state.derivation is not None or state.adapter_binding is not None:
        raise ValueError('a portable native lesson must be self-contained')
    return state.load()
