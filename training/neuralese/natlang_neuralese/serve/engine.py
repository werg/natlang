"""Serving for native shared-state checkpoints.

The scheduler generates ordinary text with the model's native token head and
captures typed producer spans as positional KV and hybrid state. Imported
native-state parts are spliced with their exact source identity and recorded
positions. There is no projected Neuralese serving path in this module.
"""
from __future__ import annotations

import hashlib
import itertools
import json
import os
import queue
import threading
import time
from collections import deque
from concurrent.futures import Future
from dataclasses import dataclass, field, replace as dataclass_replace

import torch

from .chat import RequestError, build_message, placeholder, render_messages, split_escaped
from .native_protocol import capture_enabled
from ..common.sampling import behavior_top_k_declaration
from .store import TensorStore

# A text-written state or produce span consumed as its exact tokens in the consumer's own context (Engine.reads_in_context).
TEXT_IN_CONTEXT_MODE = 'in-context-text'


def role_bans(roles):
    """Tokens no reply may sample: the two consume markers, which only the engine places around an imported state
    (a sampled one is the protocol error `neuralese-native-state-consume-marker`). Banned in every draw's law and
    recorded per sample (`banned_token_ids`), so learners score the same law. With text-initialised marker rows
    (2026-11-23) a reader copying a spliced state's markers sampled one at greedy (1 of 16 probe reads). Opt-out:
    NATLANG_BAN_CONSUME_MARKERS=0."""
    if os.environ.get('NATLANG_BAN_CONSUME_MARKERS', '1') == '0':
        return frozenset()
    return frozenset((int(roles.consume_open), int(roles.consume_close)))


def reads_in_context(block, *, marked=lambda: False):
    """True latent Neuralese state splicing by default (`NATLANG_NEURALESE_SPAN_IN_CONTEXT=0`).

    - `'span'` (typed `Neuralese<T>` values and produce spans): splices latent KV/conv state by default!
      Set `NATLANG_NEURALESE_SPAN_IN_CONTEXT=1` strictly as an opt-in debugging override to read inline tokens.
    - `'capture'` (a compaction operator's reply or a note captured in its own context): splices unless
      `NATLANG_NEURALESE_CAPTURE_IN_CONTEXT=1`.
    - `'text'` (legacy context-free position-0 text writes, or legacy unmarked writes tracked by `marked()`):
      splices with `NATLANG_NEURALESE_TEXT_IN_CONTEXT=0`."""
    if getattr(block, 'adapter_binding', None) is not None or getattr(block, 'derivation', None) is not None:
        return False
    kind = getattr(block, 'producer_kind', None)
    if kind == 'span':
        return os.environ.get('NATLANG_NEURALESE_SPAN_IN_CONTEXT', '0') == '1'
    if kind == 'capture':
        return os.environ.get('NATLANG_NEURALESE_CAPTURE_IN_CONTEXT', '0') == '1'
    if os.environ.get('NATLANG_NEURALESE_TEXT_IN_CONTEXT', '1') == '0':
        return False
    return kind == 'text' or (kind is None and marked())


def derive_seed(*parts) -> int:
    digest = hashlib.sha256(repr(parts).encode()).digest()
    return int.from_bytes(digest[:8], "little") % (2**31)


def _insert_privileged(plan, at, pieces):
    """Split the prompt plan's token segments at plan-token index ``at`` and insert ``pieces`` (never at an import).

    ``at`` counts the plan's token segments only (what the renderer saw); the plan has no consume markers or
    re-encoded import text yet. An ``insertion_point`` segment marks the cut, so prefill can bind the receipt to the
    captured own-token index (markers and re-encoded text included) the learner and student form use.
    """
    if type(at) is not int or at < 0:
        raise RequestError('bad-request', 'guidance needs its own-token insertion index')
    pieces = [('insertion_point', None), *pieces]
    result, own, inserted = [], 0, False
    for number, (kind, value) in enumerate(plan):
        if kind != 'tokens':
            if not inserted and own == at:
                raise RequestError('bad-request', 'guidance cannot share a native-state import boundary')
            result.append((kind, value))
            continue
        ids = list(value)
        if not inserted and own <= at <= own + len(ids):
            cut = at - own
            following = plan[number+1][0] if number+1 < len(plan) else None
            if cut == len(ids) and following not in (None, 'tokens'):
                raise RequestError('bad-request', 'guidance cannot share a native-state import boundary')
            result.extend(piece for piece in (('tokens', ids[:cut]), *pieces, ('tokens', ids[cut:]))
                          if piece[0] == 'insertion_point' or piece[1])
            inserted = True
        else:
            result.append((kind, value))
        own += len(ids)
    if not inserted:
        raise RequestError('bad-request', 'guidance insertion point is outside the rendered prompt')
    return result


@dataclass
class GenerationRequest:
    messages: list
    tools: list | None = None
    max_tokens: int = 512
    temperature: float = 0.0
    # Nucleus truncation of a sampled reply (common.sampling.RL_TOP_P for RL and held episodes); 1.0: none.
    top_p: float = 1.0
    seed: int | None = None
    forced_message: dict | None = None
    template: dict | None = None
    guidance: object = None
    request_id: str = ""
    on_delta: object = None
    adapters: list | None = None
    cancelled: bool = False
    native_protocol_recovery: bool = False
    native_store_owner: str | None = None
    rl_capture: bool = False
    # Score-centered RL: also record the sampler's top-k log-probs per sampled
    # position (common.sampling behaviour top-k receipt). None records none.
    rl_top_k: int | None = None
    # Guidance for this model turn (rl.privileged_context REQUEST_SCHEMA): the runtime's selection and the in-run
    # writeGuidance state. The engine renders the declared guidance turn, inserts it at its declared own-token index
    # (import/text) or only records it (write-only), and binds the receipt in the capture.
    privileged_context: dict | None = None
    # This turn belongs to the in-run guidance policy (selectGuidanceFacts or writeGuidance: {function, sha256});
    # recorded in the capture so the learner gives it the right loss (rl.jolt.policy_turns).
    guidance_policy: dict | None = None
    native_recording: bool = False
    native_state_modes: dict | None = None
    # Explicit opt-in probe flags guarding cross-checkpoint Neuralese raw-state splicing.
    # Both default to False so normal serving behavior is 100% unchanged.
    allow_foreign_raw_splice: bool = False
    require_raw_state_splice: bool = False
    # Decode tool calls (and `response_format` JSON schemas) under their schemas (common.tool_grammar);
    # False (`x_natlang_tool_grammar: false`, or NATLANG_TOOL_GRAMMAR=0 on the server) leaves the reply unconstrained.
    tool_grammar: bool = True
    # Optional OpenAI `response_format` (`{"type": "json_schema", "json_schema": {"name": ..., "schema": ...}}`,
    # `{"type": "json_object"}`, or `{"type": "text"}`): constrains tool-free replies via `tool_grammar.json_schema_law`.
    response_format: dict | None = None
    # The request's chat-template switches (`chat_template_kwargs`, checked by Engine.template_kwargs): every rendering
    # of this request's prompt (its plan, a write template's prefix, a forced reply) applies them. A learned operator's
    # call sends {enable_thinking: false}: its prompt ends in an empty think block, as the operator rows train it.
    chat_template_kwargs: dict | None = None
    # Parsed inline `image_url` (`data:image/...;base64,...`) content parts from the request, consumed by `vision_bridge`.
    images: list | None = None
    # Optional session / invocation identifier for Tier-1 incremental append-only token rendering.
    session_id: str | None = None
    # Optional per-request Position-Memory bool override (`x_natlang_position_memory`; None: use server default).
    position_memory: bool | None = None
    # Optional per-request Position-Memory scope filter (`x_natlang_position_memory_scope`; None/'*'/'all': all scopes).
    position_memory_scope: str | None = None


# The chat-template switches a request may set; any other refuses the request (it would otherwise be ignored).
TEMPLATE_KWARGS = ('enable_thinking', 'preserve_thinking')


@dataclass
class Sequence:
    request: GenerationRequest
    future: Future | None
    phase: str = "prefill"
    prompt_plan: list | None = None
    cache: object = None
    logits: torch.Tensor | None = None
    items: list = field(default_factory=list)
    blocks: list = field(default_factory=list)
    prompt_positions: int = 0
    generated_positions: int = 0
    guide: object = None
    pieces: list = field(default_factory=list)
    bans: dict = field(default_factory=dict)
    rl_samples: list = field(default_factory=list)
    retries: dict = field(default_factory=dict)
    finish_reason: str = "stop"
    rng: torch.Generator | None = None
    pending: list = field(default_factory=list)
    started: float = field(default_factory=time.perf_counter)
    native_trace_enabled: bool = False
    native_protocol_failure: dict | None = None
    native_capture_chunks: list = field(default_factory=list)
    native_capture_ids: list[int] = field(default_factory=list)
    native_capture_open: bool = False
    native_imports: list = field(default_factory=list)
    native_rl_prompt: list = field(default_factory=list)
    native_rl_inputs: list = field(default_factory=list)
    native_rl_writes: list = field(default_factory=list)
    native_rl_policy: dict | None = None
    native_rl_adapter_binding: dict | None = None
    native_write_start_sample: int | None = None
    native_write_close_sample: int | None = None
    native_write_start_own: int | None = None
    native_write_open_sample: int | None = None
    native_own_position: int = 0
    native_sampling_seed: int | None = None
    native_seed_honored: bool | None = None
    # The top_p the engine path that samples this reply applies (set where the draw is configured); a sampled reply
    # whose request asked for another one is refused instead of recorded under a law it did not have.
    nucleus_applied: float | None = None
    native_sample_top_k: dict | None = None
    native_forced_tokens: list[int] = field(default_factory=list)
    native_forced_replay: bool = False
    native_forced_source: dict | None = None
    native_forced_replay_prompt_sha256: str | None = None
    native_template_suffix: list[int] = field(default_factory=list)
    native_template_value_type: str | None = None
    native_item_positions: list[int] = field(default_factory=list)
    native_guidance_anchor: dict | None = None
    native_guidance_flushing: bool = False
    # Guided replies stream their open reasoning (native_guidance.stream_reasoning): reply items and text sent so far.
    native_guidance_streamed: int = 0
    native_guidance_streamed_text: int = 0
    native_guidance_receipt: dict | None = None
    # A non-native sampler of the same weights (serve/sglang_actor.py) binds its export in the capture
    # (rl.actors ``actor_export``); the learner then guards the engine mismatch instead of the exact native gate.
    native_actor_export: dict | None = None
    # The policy the trainer loaded into that sampler in place (sglang_actor.rebind_in_place: policy id, version, weights);
    # ``policy`` keeps naming the native engine's start checkpoint, which in-place updates do not change.
    native_served_policy: dict | None = None
    # Speculative decoding (Engine._native_feed): the reply's token history and its 3-gram index for drafting from the
    # prompt and the reply, and the verified rows of the last drafted chain (draft token, logits, cache after it).
    native_spec_history: list[int] = field(default_factory=list)
    native_spec_index: dict = field(default_factory=dict)
    native_spec: list = field(default_factory=list)
    cuda_memory_start_allocated_bytes: int | None = None
    cuda_memory_measurement_scope: str | None = None
    # Set when an out-of-memory prefill sent the request back to the waiting queue as a fresh sequence (Engine._requeue).
    requeued: bool = False
    # The reply's tool-call grammar (common.tool_grammar): its matcher over the reply tokens fed so far, the law the
    # capture declares, and the reply tokens before the guidance anchor (a templated call's opening).
    tool_grammar: object = None
    tool_grammar_law: dict | None = None
    tool_grammar_prefix: list = field(default_factory=list)
    # True once prefill detects inline `vision_embeddings`, keeping visual-gated LoRA active strictly for this call.
    has_vision_embeddings: bool = False
    # Live Position-Memory retrieval telemetry accumulated across prefill and decode steps of this call.
    position_memory_hits: int = 0
    position_memory_hits_tensor: object = None
    position_memory_tokens: int = 0
    position_memory_token_reads: int = 0
    memory_read_session: object = None

    def accumulate_position_memory(self, output: dict) -> None:
        hit_t = output.get("position_memory_hits_tensor")
        if hit_t is not None:
            if self.position_memory_hits_tensor is None:
                self.position_memory_hits_tensor = hit_t.detach().reshape(())
            elif self.position_memory_hits_tensor.device == hit_t.device:
                self.position_memory_hits_tensor = self.position_memory_hits_tensor + hit_t.detach().reshape(())
            else:
                self.position_memory_hits += int(self.position_memory_hits_tensor.item())
                self.position_memory_hits_tensor = hit_t.detach().reshape(())
        elif "position_memory_hits" in output:
            self.position_memory_hits += int(output.get("position_memory_hits", 0))
        self.position_memory_tokens += int(output.get("position_memory_tokens", 0))

    def resolved_position_memory_hits(self) -> int:
        if self.position_memory_hits_tensor is not None:
            self.position_memory_hits += int(self.position_memory_hits_tensor.item())
            self.position_memory_hits_tensor = None
        return int(self.position_memory_hits)


def select_search_start(reply_ids, think_close) -> int:
    """Where a capture's ``select`` search starts: after the reply's last ``</think>`` (its reasoning is not the value's
    view; a note drafted there would match twice). ts-host ``grammarCapture`` (model/native-operator.ts) starts at the
    same token. ``NATLANG_CAPTURE_SELECT_IN_REASONING=1`` searches the whole reply (before 2026-11-26)."""
    if os.environ.get('NATLANG_CAPTURE_SELECT_IN_REASONING', '0') == '1':
        return 0
    return max((i + 1 for i, token in enumerate(reply_ids) if token == think_close), default=0)


def selected_span(decode, ids, text):
    """(start, stop) of the fewest whole tokens of ``ids`` whose decoded text covers the one occurrence of ``text`` as
    the reply spells it (raw or JSON-escaped: a tool call argument; ts-host grammarCapture spells it the same). RequestError when none or several."""
    if not isinstance(text, str) or not text:
        raise RequestError("neuralese-native-capture", "capture select must be nonempty text")
    ends = [len(decode(ids[:i + 1])) for i in range(len(ids))]
    whole = decode(ids)
    for spelling in dict.fromkeys([text, json.dumps(text, ensure_ascii=False)[1:-1]]):
        if whole.count(spelling) == 1:
            first = whole.index(spelling)
            start = next(i for i, end in enumerate(ends) if end > first)
            stop = next(i for i, end in enumerate(ends) if end >= first + len(spelling)) + 1
            return start, stop
    raise RequestError("neuralese-native-capture", "the selected text does not occur exactly once in the reply")


class Engine:
    # An actor whose arithmetic differs from the learner's device (another GPU) binds this export in every capture; the learner
    # then guards the engine mismatch per episode instead of applying the exact native replay gate (``set_actor_export``).
    actor_export_default: dict | None = None

    def __init__(self, backbone, tokenizer, store: TensorStore, dialect: str,
                 max_block: int = 64, model_name: str = "natlang-native", device: str = "cpu",
                 prefill_tokens: int | None = None, context: int | None = None,
                 prompt_rendering: str = "full", *, shared_model, role_tokens, model_config,
                 checkpoint_sha256: str, embedding_weight_sha256: str, vision_bridge=None,
                 position_memory=None):
        from .chat import bind_history_reasoning
        from ..data.prompt_rendering import PROMPT_RENDERINGS
        if shared_model is None or role_tokens is None or not checkpoint_sha256 or not embedding_weight_sha256:
            raise ValueError("native serving requires a shared-state model and exact checkpoint/embedding identities")
        if prompt_rendering not in PROMPT_RENDERINGS:
            raise ValueError(f"unknown prompt_rendering {prompt_rendering!r}; expected one of {PROMPT_RENDERINGS}")
        self.model_config = dict(model_config)
        tokenizer = bind_history_reasoning(tokenizer, policy=self.model_config.get('history_reasoning_policy'),
            model_type=getattr(getattr(backbone, "config", None), "model_type", None))
        self.backbone, self.tokenizer, self.store = backbone, tokenizer, store
        self.shared_model, self.role_tokens = shared_model, role_tokens
        self.position_memory = None
        if position_memory is not None:
            self.attach_position_memory(position_memory)
        self.vision_bridge = vision_bridge
        if (
            self.vision_bridge is not None
            and (
                getattr(self.vision_bridge, "visual_lora_rank", 0) > 0
                or bool(getattr(self.vision_bridge, "_pending_visual_lora_state", None))
            )
            and hasattr(self.vision_bridge, "attach_visual_lora")
            and getattr(self.backbone, "hf", None) is not None
        ):
            self.vision_bridge.attach_visual_lora(
                self.backbone.hf,
                trainable=False,
                use_native_linear=True,
            )
        self.native_state_enabled = True
        self.native_execution_lock = threading.RLock()
        self.checkpoint_sha256 = checkpoint_sha256
        self.embedding_weight_sha256 = embedding_weight_sha256
        from .chat import tool_call_format
        # Declared by the backbone's model_type (chat.TOOL_CALL_FORMATS), never inferred from its vocabulary.
        self.tool_call_format = tool_call_format(getattr(getattr(backbone, "config", None), "model_type", None))
        self.native_identity = {'checkpoint_sha256': checkpoint_sha256,
            'tokenizer_fingerprint': self.model_config.get('tokenizer_fingerprint'),
            'embedding_weight_sha256': embedding_weight_sha256,
            'architecture': self.model_config.get('architecture') or self.backbone.config.model_type}
        from . import native_prefill_configuration
        from ..common.hashing import canonical_json_sha256_hex
        self.serving_config = native_prefill_configuration(device, prefill_tokens)
        self.serving_config["identity_sha256"] = canonical_json_sha256_hex(
            {key: value for key, value in self.serving_config.items() if key != "identity_sha256"})
        self.prefill_tokens = self.serving_config["prefill_tokens"]
        # Optional exact prompt-prefix reuse (serve/prefix_cache.py); None keeps single-chunk prefill.
        self.prefix_cache = None
        # Optional Tier-1 incremental append-only session renderer (serve/append_only_renderer.py).
        self.session_renderer = None
        self.dialect, self.max_block, self.model_name, self.device = dialect, max_block, model_name, device
        # On TPU, automatically enable bucketed fixed-capacity KV buffers so decode never recompiles per token.
        if getattr(self.backbone, 'fixed_capacity_kv', None) is None and torch.device(device).type == 'tpu':
            self.backbone.fixed_capacity_kv = True
        self.prompt_rendering = prompt_rendering
        self.width = backbone.config.hidden_size
        config = getattr(getattr(backbone, "hf", None), "config", None) or backbone.config
        trained = int(getattr(config, "max_position_embeddings", None) or 32768)
        self.context = min(trained, int(context)) if context else trained
        self.stop_ids = {i for i in (tokenizer.convert_tokens_to_ids("<|im_end|>"), tokenizer.eos_token_id) if i is not None}
        self._incoming: queue.Queue = queue.Queue()
        self._active: list[Sequence] = []
        # Continuous batching admits waiting requests while their worst-case memory fits (``_admit``): the process cap
        # (``--memory-gb``, the ledger's NATLANG_CUDA_MEMORY_GB) when set, and always the device's free memory.
        self._waiting: deque = deque()
        self.memory_budget_bytes: int | None = None
        self.admission_bounded = True       # --unbounded-admission opts out (every queued request joins the batch)
        self._kv_bytes_per_token: float | None = None
        self._prefill_workspace_bytes = 0
        self._admission_deferrals = 0
        self._oom_requeues = 0
        self._thread: threading.Thread | None = None
        self._stopping = False
        self._ids = itertools.count()
        self._native_decoded_tokens = 0
        self._native_prefill_tokens = 0
        self._last_cuda_request_memory: dict | None = None

    def progress_metrics(self):
        """Scheduler and non-synchronizing CUDA allocator observations."""
        active = tuple(self._active)
        metrics = {'natlang_native_decode_tokens_total': self._native_decoded_tokens,
                'natlang_native_prefill_tokens_processed_total': self._native_prefill_tokens,
                'natlang_native_batched_decode_rounds_total': getattr(self, '_native_batched_decode_rounds', 0),
                'natlang_native_batched_decode_tokens_total': getattr(self, '_native_batched_decode_tokens', 0),
                'natlang_active_sequences': sum(seq.phase != 'done' for seq in active),
                'natlang_native_open_produce_spans': sum(
                    seq.phase != 'done' and seq.native_capture_open for seq in active),
                'natlang_queued_requests': self._incoming.qsize() + len(self._waiting),
                'natlang_waiting_requests': len(self._waiting),
                'natlang_admission_deferrals_total': self._admission_deferrals,
                'natlang_oom_requeues_total': self._oom_requeues,
                **({'natlang_kv_bytes_per_token': self._kv_bytes_per_token} if self._kv_bytes_per_token else {}),
                'natlang_prefill_workspace_bytes': self._prefill_workspace_bytes,
                # replies served unconstrained because the tool grammar refused their templated opening
                'natlang_tool_grammar_refused_openings_total': getattr(self, 'tool_grammar_refused_openings', 0),
                **(self.prefix_cache.metrics() if self.prefix_cache is not None else {})}
        pm_health = self.position_memory_health()
        if isinstance(pm_health, dict) and pm_health.get('position_memory_active', True):
            metrics.update({
                'natlang_position_memory_active': 1,
                'natlang_position_memory_ffn_lora_active': 1 if pm_health.get('ffn_lora_active') else 0,
                'natlang_position_memory_kv_editor_active': 1 if pm_health.get('kv_editor_active') else 0,
                'natlang_position_memory_kv_prefix_tokens': int(pm_health.get('kv_prefix_tokens', 0) or 0),
                'natlang_position_memory_control_projector_active': 1 if pm_health.get('control_projector_active') else 0,
                'natlang_position_memory_hits_total': int(pm_health.get('position_memory_hits', 0) or 0),
                'natlang_position_memory_tokens_total': int(pm_health.get('position_memory_tokens', 0) or 0),
                'natlang_position_memory_token_reads_total': int(pm_health.get('memory_token_reads', 0) or 0),
            })
        session_renderer = getattr(self, 'session_renderer', None)
        if session_renderer is not None:
            sr_stats = session_renderer.stats()
            metrics.update({
                'natlang_append_only_prefix_extensions_total': sr_stats['prefix_extensions'],
                'natlang_append_only_prefix_breaks_total': sr_stats['prefix_breaks'],
                'natlang_append_only_sanitized_injections_total': sr_stats['sanitized_injections'],
                'natlang_append_only_sessions_active': sr_stats['sessions_active'],
            })
        device = torch.device(self.device)
        if device.type == 'cuda':
            try:
                metrics.update({'natlang_cuda_memory_allocated_bytes': int(torch.cuda.memory_allocated(device)),
                    'natlang_cuda_memory_reserved_bytes': int(torch.cuda.memory_reserved(device)),
                    'natlang_cuda_peak_allocated_bytes': int(torch.cuda.max_memory_allocated(device)),
                    'natlang_cuda_peak_reserved_bytes': int(torch.cuda.max_memory_reserved(device))})
            except RuntimeError:
                pass
        if self._last_cuda_request_memory is not None:
            metrics.update({f'natlang_cuda_last_request_{key}': value
                for key, value in self._last_cuda_request_memory.items()
                if isinstance(value, (int, float))})
        return metrics

    def start(self):
        self._thread = threading.Thread(target=self._loop, name="neuralese-engine", daemon=True)
        self._thread.start()

    def stop(self):
        self._stopping = True
        self._incoming.put(None)
        if self._thread:
            self._thread.join(timeout=10)

    def release_inference_caches(self) -> dict:
        """Flush prefix caches and drop idle KV/accelerator caches (e.g. before a shared-device training step)."""
        import gc
        from ..devices import empty_cache
        cleared_prefix = 0
        if self.prefix_cache is not None:
            cleared_prefix = self.prefix_cache.clear()
        for seq in list(self._active):
            if seq.future.done() or seq.phase == 'done':
                seq.cache = None
                seq.logits = None
                seq.native_spec = []
        gc.collect()
        empty_cache(torch.device(self.device))
        return {'cleared_prefix_entries': cleared_prefix}

    def submit(self, request: GenerationRequest) -> Future:
        future: Future = Future()
        request.request_id = request.request_id or f"chatcmpl-{next(self._ids)}"
        # HTTP request threads can prepare CPU text while the scheduler advances
        # active GPU sequences. No embeddings, adapters or CUDA state cross here.
        try:
            plan = self._prompt_plan_for_request(request)
        except Exception as error:
            future.set_exception(error)
            return future
        self._incoming.put(Sequence(request, future, prompt_plan=plan, native_actor_export=self.actor_export_default))
        return future

    def set_actor_export(self, export: dict) -> None:
        """Bind ``export`` ({kind, format, sha256}, rl.actors) into this actor's receipt and every capture."""
        self.actor_export_default = dict(export)
        self.rl_policy_binding['actor_export'] = dict(export)
        if hasattr(self, 'sglang_actor_export') and isinstance(self.sglang_actor_export, dict):
            self.sglang_actor_export = dict(export)

    def generate(self, request: GenerationRequest) -> dict:
        """Run one request to completion on the calling thread (no scheduler)."""
        request.request_id = request.request_id or f"chatcmpl-{next(self._ids)}"
        sequence = Sequence(request, Future(), prompt_plan=self._prompt_plan_for_request(request),
                            native_actor_export=self.actor_export_default)
        with torch.inference_mode():
            while not sequence.future.done():
                self._round([sequence])
        return sequence.future.result()

    def _loop(self):
        with torch.inference_mode():
            while not self._stopping:
                block = not self._active and not self._waiting
                try:
                    while True:
                        item = self._incoming.get(block=block)
                        block = False
                        if item is None:
                            if self._stopping:
                                return
                            continue
                        self._waiting.append(item)
                except queue.Empty:
                    pass
                self._admit()
                if self._active:
                    self._round(list(self._active))
                self._active = [s for s in self._active if not s.future.done() and not s.requeued]
                # Do not keep the last completed Sequence (and its GPU KV cache)
                # alive in this frame while the next blocking queue read waits.
                item = None

    # ---- Memory-bounded admission (continuous batching) ----

    def _planned_positions(self, seq) -> int:
        """Prompt positions a waiting request will occupy (its prompt plan; a native-state span counts its bound)."""
        if seq.phase != 'prefill':
            return seq.prompt_positions
        return sum(len(value) if kind in ('tokens', 'privileged') else self.max_block + 2
                   for kind, value in (seq.prompt_plan or ()) if kind != 'insertion_point')

    def _reserve_bytes(self, seq) -> float:
        """Worst-case KV bytes ``seq`` may still add: its unprefilled prompt and every token it may still generate."""
        remaining = max(0, int(seq.request.max_tokens) - seq.generated_positions)
        if seq.phase == 'prefill':
            prompt = self._planned_positions(seq)
            remaining = prompt + min(remaining, max(0, self.context - prompt))   # prefill clamps max_tokens to the context
        return remaining * (self._kv_bytes_per_token or 0.0)

    def _fits(self, seq) -> bool:
        device = torch.device(self.device)
        if not self.admission_bounded or device.type != 'cuda':
            return True
        if self._kv_bytes_per_token is None:
            return False    # admit one at a time until a finished prefill has measured the cache's bytes per token
        try:
            allocated = int(torch.cuda.memory_allocated(device))
            reserved = int(torch.cuda.memory_reserved(device))
            free_device = int(torch.cuda.mem_get_info(device)[0])
        except RuntimeError:
            return True
        room = free_device + (reserved - allocated)          # the device's free memory and this allocator's own slack
        if self.memory_budget_bytes:
            room = min(room, self.memory_budget_bytes - allocated)
        if self.prefix_cache is not None:                     # the prefix cache may still grow to its budget
            room -= max(0, self.prefix_cache.budget - self.prefix_cache.bytes)
        watermark = max(512 * 2**20, (self.memory_budget_bytes or allocated + room) // 10)
        need = sum(self._reserve_bytes(s) for s in self._active if s.phase != 'done' and not s.requeued)
        need += self._reserve_bytes(seq) + self._prefill_workspace_bytes
        return need <= room - watermark

    def _admit(self):
        """Move waiting requests (oldest first) into the running batch while their worst-case memory fits; the oldest
        always runs when nothing else does, so every request progresses."""
        while self._waiting:
            seq = self._waiting[0]
            if seq.request.cancelled:
                self._waiting.popleft()
                self._fail(seq, RequestError("cancelled", "the client went away"))
                continue
            running = any(s.phase != 'done' and not s.requeued for s in self._active)
            if running and not self._fits(seq):
                self._admission_deferrals += 1
                return
            self._active.append(self._waiting.popleft())

    def _measure_prefill(self, seq, start_allocated):
        """After a prefill: the cache's bytes per prompt token (buffer headroom included) and, when it ran alone, the
        transient workspace above its cache. Both only grow: admission stays on the safe side of what was seen."""
        device = torch.device(self.device)
        if device.type != 'cuda' or seq.cache is None:
            return
        from .prefix_cache import _storages
        cache_bytes = sum(_storages(seq.cache, {}).values())
        positions = max(int(seq.cache.lengths[0]) if getattr(seq.cache, 'lengths', None) else 0, 256)
        per_token = cache_bytes / positions
        self._kv_bytes_per_token = max(self._kv_bytes_per_token or 0.0, per_token)
        if seq.cuda_memory_measurement_scope == 'single-request' and start_allocated is not None:
            try:
                peak = int(torch.cuda.max_memory_allocated(device))
            except RuntimeError:
                return
            self._prefill_workspace_bytes = max(self._prefill_workspace_bytes, peak - start_allocated - cache_bytes)

    def _requeue(self, seq) -> bool:
        """An out-of-memory prefill that has produced nothing goes back to the head of the waiting queue as a fresh
        sequence (same request, seeded identically) while others run; alone, it fails."""
        if seq.phase != 'prefill' or seq.generated_positions or seq.items or seq.future.done():
            return False
        if not any(s is not seq and s.phase != 'done' and not s.requeued for s in self._active):
            return False
        seq.requeued = True
        fresh = Sequence(seq.request, seq.future, prompt_plan=seq.prompt_plan,
                         native_actor_export=seq.native_actor_export)
        self._record_and_release_sequence_memory(seq)
        try:
            torch.cuda.empty_cache()
        except RuntimeError:
            pass
        self._waiting.appendleft(fresh)
        self._oom_requeues += 1
        return True

    def _template(self, messages, tools, **template_kwargs):
        return self.tokenizer.apply_chat_template(messages, tools=tools or None, tokenize=False,
                                                  add_generation_prompt=True, **template_kwargs)

    def template_kwargs(self, value) -> dict | None:
        """A request's `chat_template_kwargs`, checked: boolean switches among TEMPLATE_KWARGS, agreeing with what the
        backbone's history-reasoning policy pins (chat.bind_history_reasoning). Unknown switches are refused."""
        if value is None:
            return None
        if not isinstance(value, dict):
            raise RequestError('bad-request', 'chat_template_kwargs must be an object')
        unknown = sorted(set(value) - set(TEMPLATE_KWARGS))
        if unknown:
            raise RequestError('unsupported-request-field', f'chat_template_kwargs {", ".join(map(str, unknown))}: '
                               f'this engine renders only {", ".join(TEMPLATE_KWARGS)}')
        pinned = (getattr(self.tokenizer, 'natlang_history_reasoning', None) or {}).get('template_kwargs') or {}
        for name, flag in value.items():
            if type(flag) is not bool:
                raise RequestError('bad-request', f'chat_template_kwargs.{name} must be a boolean')
            if name in pinned and pinned[name] != flag:
                raise RequestError('bad-request', f'chat_template_kwargs.{name}: this backbone\'s history-reasoning '
                                   f'policy pins {name}={pinned[name]!r}')
        return dict(value) or None

    def render_request(self, messages, tools=None, template=None, *, response_tools=None, template_kwargs=None):
        """Render an ordinary text or native-state prompt under the declared chat-template policy (and the request's
        `template_kwargs`, checked by `template_kwargs`)."""
        if template_kwargs:
            if template is not None:
                raise ValueError('render_request takes a template or template kwargs, not both')
            template = lambda turns, schemas: self._template(turns, schemas, **template_kwargs)
        from ..data.prompt_rendering import apply_prompt_rendering
        from .chat import render_messages

        # In program-header mode the natlang runtime sends no generic tools. A separate
        # client (for example an app or harness) can still supply its own tool schemas.
        try:
            messages, tools = apply_prompt_rendering(messages, tools, self.prompt_rendering,
                                                     keep_supplied_tools=True)
        except ValueError as error:  # the messages do not fit the declared prompt rendering
            raise RequestError("prompt-rendering", str(error)) from error
        return render_messages(messages, tools, template or self._template, self.specials,
                               call_format=getattr(self, 'tool_call_format', None),
                               schema_tools=tools if response_tools is None else response_tools)

    def _tokens(self, text: str) -> list[int]:
        cache = getattr(self, '_token_cache', None)
        if cache is not None and cache.tokenizer is self.tokenizer:
            return cache.tokens(text)
        from .segment_tokens import tokenize_ids
        return tokenize_ids(self.tokenizer, text, split_special_tokens=False)

    def _template_tokens(self, text: str, escape_nonce: str = "") -> list[int]:
        """Template text: structure as special tokens, escaped content runs as plain text (spec §3.3)."""
        from .segment_tokens import tokenize_ids
        ids: list[int] = []
        for run, escaped in split_escaped(text, escape_nonce):
            cache = getattr(self, '_token_cache', None)
            ids.extend(cache.tokens(run, escaped=escaped) if cache is not None and cache.tokenizer is self.tokenizer
                       else tokenize_ids(self.tokenizer, run, split_special_tokens=escaped))
        return ids

    @property
    def specials(self) -> tuple:
        found = getattr(self, "_specials", None)
        if found is None:
            names = set(self.tokenizer.all_special_tokens)
            names.update(t.content for t in self.tokenizer.added_tokens_decoder.values() if t.special)
            found = self._specials = tuple(sorted(n for n in names if n))
        return found

    def _privileged_rendering(self):
        rendering = getattr(self, '_privileged_rendering_cache', None)
        if rendering is None:
            from types import SimpleNamespace
            from ..data.render import Renderer
            from ..rl.privileged_context import PrivilegedRendering
            from .chat import tokenizer_model_type
            renderer = Renderer(self.tokenizer, SimpleNamespace(open_id=self.role_tokens.produce_open,
                                                                close_id=self.role_tokens.produce_close))
            rendering = PrivilegedRendering.from_renderer(renderer, template=tokenizer_model_type(self.tokenizer),
                tokenizer_fingerprint=self.native_identity['tokenizer_fingerprint'],
                consume_open=self.role_tokens.consume_open, consume_close=self.role_tokens.consume_close)
            self._privileged_rendering_cache = rendering
        return rendering

    def _guidance(self, request, plan):
        """This turn's guidance (rl.privileged_context.guidance_plan): (insert_at, pieces, receipt)."""
        from ..rl.privileged_context import REQUEST_SCHEMA_V2, guidance_messages, guidance_plan, message_span
        own = [token for kind, value in plan if kind == 'tokens' for token in value]
        text = '\n'.join(message['content'] for message in request.messages or []
                         if isinstance(message, dict) and isinstance(message.get('content'), str))
        context = request.privileged_context
        try:
            span = None
            if isinstance(context, dict) and context.get('schema') == REQUEST_SCHEMA_V2:
                # The runtime's guidance message, rendered by this engine's template; its span is the guidance turn.
                if not isinstance(context.get('message'), dict):
                    raise ValueError('v2 guidance requests carry the guidance turn as one system message')
                span = message_span(plan, self._prompt_plan(guidance_messages(request.messages, context['message']),
                                                            request.tools, request.chat_template_kwargs),
                                    self._privileged_rendering().insertion_point(own)[0])
            return guidance_plan(self._privileged_rendering(), context, token_ids=own, text=text, message_span=span)
        except ValueError as error:
            raise RequestError('bad-request', f'x_natlang_privileged_context: {error}') from error

    @property
    def vision_bridge_loaded(self) -> bool:
        """Whether an optional vision bridge (`vision/bridge.py`) is loaded to encode inline `image_url` parts."""
        return getattr(self, "vision_bridge", None) is not None

    def attach_position_memory(self, position_memory) -> None:
        """Bind (or clear) a live ``PositionMemoryRuntime`` on this engine and its ``shared_model``."""
        self.position_memory = position_memory
        if getattr(self, "shared_model", None) is not None:
            self.shared_model._position_memory = position_memory

    def position_memory_health(self):
        """Live Position-Memory health payload for `/health`, `/v1/neuralese/info`, and `/metrics`."""
        pm = getattr(self, "position_memory", None)
        return pm.health_payload() if pm is not None else None

    def _native_apply_memory_token_reads(self, seq: Sequence, output: dict, *, token_id: int | None = None) -> None:
        """Run FWEM uncertainty-gated sparse KB memory-token reads live during autoregressive decode.

        Uses single-step post-``final_norm`` additive residual semantics (``h_final + mem_tok`` before
        ``lm_head``) matching SGLang, llama.cpp, and ``train_fwem_memory_token_reader.py``, and resets
        ``consecutive_reads`` on every non-read decode step.
        """
        pm = getattr(self, "position_memory", None)
        if (
            pm is None
            or not getattr(pm, "memory_token_reader_active", False)
            or seq.request.position_memory is False
            or seq.native_capture_open
        ):
            if seq.memory_read_session is not None:
                seq.memory_read_session.record_text_token()
            return
        h_final = output.get("h_final")
        if h_final is None or seq.cache is None:
            return
        if seq.memory_read_session is None:
            from .fwem_memory import MemoryReadSessionState

            seq.memory_read_session = MemoryReadSessionState()
        step_kwargs: dict = {
            "state": seq.memory_read_session,
            "token_id": token_id,
        }
        pm_scope = getattr(seq.request, "position_memory_scope", None)
        try:
            h_updated, new_cache, n_reads = pm.step_with_memory_reads(
                self.shared_model,
                h_final[:, -1:, :],
                seq.cache,
                max_reads=1,
                scope=pm_scope,
                **step_kwargs,
            )
        except TypeError:
            # Backward compatibility with test doubles accepting the minimal signature.
            h_updated, new_cache, n_reads = pm.step_with_memory_reads(
                self.shared_model,
                h_final[:, -1:, :],
                seq.cache,
                **step_kwargs,
            )
        if n_reads > 0:
            seq.cache = new_cache
            seq.logits = self._native_logits(h_updated)
            seq.position_memory_token_reads += int(n_reads)
        else:
            seq.memory_read_session.record_text_token()

    def attach_session_renderer(self, session_renderer) -> None:
        """Bind (or clear) a Tier-1 ``AppendOnlySessionRenderer`` on this engine."""
        self.session_renderer = session_renderer

    def _visual_lora_is_active(self) -> bool:
        bridge = getattr(self, "vision_bridge", None)
        return bool(bridge is not None and getattr(bridge, "visual_lora_enabled", False))

    def _visual_lora_context(self, active: bool):
        from contextlib import nullcontext

        bridge = getattr(self, "vision_bridge", None)
        if bridge is not None and hasattr(bridge, "visual_lora_active"):
            return bridge.visual_lora_active(bool(active))
        return nullcontext()

    def _position_memory_scope_context(self, scope: str | None):
        from contextlib import nullcontext

        pm = getattr(self, "position_memory", None)
        if pm is not None and hasattr(pm, "scoped"):
            return pm.scoped(scope)
        return nullcontext()

    def _encode_image_part(self, image_part):
        """Encode one inline `ParsedImagePart` through the optional `vision_bridge` hook.

        Without a loaded vision bridge, raises `native-images-unavailable` (HTTP 501).
        """
        bridge = getattr(self, "vision_bridge", None)
        if bridge is None:
            raise RequestError(
                "native-images-unavailable",
                "inline image_url parts require a loaded vision_bridge on this native server; "
                "start the server with a vision bridge or opt out with NATLANG_INLINE_IMAGES=0",
                status=501,
            )
        if hasattr(bridge, "encode_image"):
            try:
                return bridge.encode_image(image_part.data, mime_type=image_part.mime_type)
            except RequestError:
                raise
            except (ValueError, OSError) as error:
                raise RequestError(
                    "native-bad-image-part",
                    f"failed to decode image_url payload: {error}",
                    status=400,
                ) from error
        raise RequestError(
            "native-images-unavailable",
            "configured vision_bridge does not implement encode_image(bytes, mime_type=...)",
            status=501,
        )

    @staticmethod
    def _messages_contain_non_text_parts(messages) -> bool:
        for msg in messages or ():
            if not isinstance(msg, dict):
                continue
            content = msg.get("content")
            if isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and part.get("type") in ("native_state", "image_url", "neuralese"):
                        return True
            for call in msg.get("tool_calls") or ():
                if not isinstance(call, dict):
                    continue
                fn = call.get("function", call)
                args = fn.get("arguments") if isinstance(fn, dict) else None
                if isinstance(args, list):
                    for part in args:
                        if isinstance(part, dict) and part.get("type") in ("native_state", "image_url", "neuralese"):
                            return True
        return False

    def _prompt_plan_for_request(self, request: GenerationRequest) -> list:
        """Build a prompt plan, using the incremental append-only session renderer when bound
        and the request is a plain text chat turn carrying a ``session_id``."""
        session_renderer = getattr(self, "session_renderer", None)
        if (
            session_renderer is not None
            and request.session_id
            and request.forced_message is None
            and request.privileged_context is None
            and request.template is None
            and not request.images
            and not self._messages_contain_non_text_parts(request.messages)
        ):
            from ..data.prompt_rendering import apply_prompt_rendering

            try:
                messages, tools = apply_prompt_rendering(
                    request.messages,
                    request.tools,
                    self.prompt_rendering,
                    keep_supplied_tools=True,
                )
            except ValueError as error:
                raise RequestError("prompt-rendering", str(error)) from error
            prompt_ids = session_renderer.render(
                request.session_id,
                messages,
                tools=tools,
                chat_template_kwargs=request.chat_template_kwargs,
            )
            return [("tokens", prompt_ids)]
        return self._prompt_plan(request.messages, request.tools, request.chat_template_kwargs)

    def _prompt_plan(self, messages, tools, template_kwargs=None) -> list:
        """Render and tokenize on the caller's CPU thread; preserve segment boundaries."""
        rendered = self.render_request(messages, tools, template_kwargs=template_kwargs)
        plan = []
        for segment in rendered.segments:
            if isinstance(segment, str):
                plan.append(("tokens", self._template_tokens(segment, rendered.escape_nonce)))
            elif isinstance(segment, tuple) and len(segment) == 2 and segment[0] == "image":
                plan.append(("image", rendered.images[segment[1]]))
            else:
                kind = 'native_state'
                if rendered.block_stop_gradients and rendered.block_stop_gradients[segment]:
                    kind='native_state_constant'
                value = rendered.blocks[segment]
                if rendered.block_source_occurrences and rendered.block_source_occurrences[segment]:
                    value = {'id': value, 'source_occurrence': rendered.block_source_occurrences[segment]}
                plan.append((kind, value))
        return plan

    def prompt_positions(self, messages, tools) -> int:
        """Count text tokens and native-state spans without executing the model."""
        positions = 0
        for kind, value in self._prompt_plan(messages, tools):
            if kind == 'tokens':
                positions += len(value)
            elif kind == 'image':
                encoded = self._encode_image_part(value)
                if isinstance(encoded, dict) and encoded.get('kind') == 'vision_embeddings':
                    embeddings = encoded.get('embeddings')
                    if not isinstance(embeddings, torch.Tensor) or embeddings.ndim != 2 or embeddings.shape[0] <= 0:
                        raise RequestError(
                            'native-bad-image-part',
                            'vision_bridge vision_embeddings payload must contain a non-empty 2D [N, D] tensor',
                            status=400,
                        )
                    positions += int(embeddings.shape[0])
                    if encoded.get('vision_start_token_id') is not None:
                        positions += 1
                    if encoded.get('vision_end_token_id') is not None:
                        positions += 1
                elif isinstance(encoded, str) or (isinstance(encoded, dict) and isinstance(encoded.get('id'), str)):
                    block_id = encoded if isinstance(encoded, str) else encoded['id']
                    record = self.stored_native_state(block_id)
                    if record is None:
                        raise RequestError('neuralese-unknown-native-state', f'{block_id} is not in this server store; restore it first')
                    positions += 2 + (len(record.block.token_ids) if self._native_exact(record.block)
                                      else len(self._tokens(record.block.text)))
                else:
                    raise RequestError(
                        'native-images-unavailable',
                        'vision_bridge.encode_image returned an unsupported payload; expected vision_embeddings or native state id',
                        status=501,
                    )
            else:
                record = self.stored_native_state(value['id'] if isinstance(value,dict) else value)
                if record is None:
                    raise RequestError('neuralese-unknown-native-state', f'{value} is not in this server store; restore it first')
                positions += 2 + (len(record.block.token_ids) if self._native_exact(record.block)
                                  else len(self._tokens(record.block.text)))
        return positions

    def _native_run(self, callback, adapters=None):
        from ..model.native_adapters import run_native, NativeAdapterError
        # In-process task evaluation and guided serving share the same declared
        # actor policy as the HTTP client.  HTTP requests already carry their
        # resolved defaults explicitly; local callers inherit them here.
        from ..model.native_adapters import execution_binding
        if adapters is None and not execution_binding(self):
            adapters = getattr(self, 'native_default_adapters', None)
        try:
            return run_native(self, callback, adapters)
        except NativeAdapterError as error:
            raise RequestError('neuralese-native-adapter-invalid', str(error)) from error

    @property
    def execution_native_identity(self):
        from ..model.native_adapters import execution_identity
        return execution_identity(self)

    def _native_forward(self, ids, cache, *, producing=False):
        return self._native_run(lambda: self._native_forward_impl(ids, cache, producing=producing))

    def _native_forward_impl(self, ids, cache, *, producing=False):
        from ..model.shared_state import native_step
        token_ids = torch.tensor([ids], dtype=torch.long, device=self.backbone.embedding_weight.device)
        return native_step(self.shared_model, token_ids, cache, producing=producing)

    def _native_prefill_forward(self, ids, cache):
        """Bound ordinary prefill workspace while preserving every positional state.

        Only the final token's hidden state is needed for next-token decoding.
        Producer captures use the original forward path and keep their full span.
        """
        if not ids:
            raise ValueError('native prefill needs at least one token')
        if type(self.prefill_tokens) is not int or self.prefill_tokens <= 0:
            raise ValueError('native prefill_tokens must be a positive integer')
        from ..model.native_adapters import live_adapter_leaves
        if cache is None and self.prefix_cache is not None and not torch.is_grad_enabled() and not live_adapter_leaves():
            return self._native_prefix_prefill(ids)
        pm_hits = 0
        pm_hits_tensor = None
        pm_tokens = 0
        for start in range(0, len(ids), self.prefill_tokens):
            chunk = ids[start:start+self.prefill_tokens]
            output = self._native_forward(chunk, cache)
            self._native_prefill_tokens += len(chunk)
            hit_t = output.get('position_memory_hits_tensor')
            if hit_t is not None:
                pm_hits_tensor = hit_t if pm_hits_tensor is None else (pm_hits_tensor + hit_t)
            else:
                pm_hits += int(output.get('position_memory_hits', 0))
            pm_tokens += int(output.get('position_memory_tokens', 0))
            cache = output['cache']
            if start + self.prefill_tokens < len(ids):
                # Do not retain the preceding chunk's raw captures/hidden state
                # while allocating the next chunk's layer workspace.
                del output
        if getattr(self, 'position_memory', None) is not None:
            if pm_hits_tensor is not None:
                from ..model.shared_state import _LazyHitCount
                if pm_hits:
                    pm_hits_tensor = pm_hits_tensor + pm_hits
                output['position_memory_hits'] = _LazyHitCount(pm_hits_tensor)
                output['position_memory_hits_tensor'] = pm_hits_tensor
            else:
                output['position_memory_hits'] = pm_hits
            output['position_memory_tokens'] = pm_tokens
        return output

    def _native_forward_embeds_impl(self, ids, embeddings, cache, *, producing=False):
        from ..model.shared_state import native_step
        token_ids = torch.tensor([ids], dtype=torch.long, device=embeddings.device)
        return native_step(self.shared_model, token_ids, cache, producing=producing, embeddings=embeddings)

    def _native_prefill_embeds(self, ids, embeddings, cache):
        """Chunked prefill over explicit embeddings (e.g. projected vision tokens), preserving every positional state."""
        if not ids or embeddings.ndim != 3 or embeddings.shape[:2] != (1, len(ids)):
            raise ValueError('native embedding prefill needs matching non-empty token IDs and [1, L, D] embeddings')
        if type(self.prefill_tokens) is not int or self.prefill_tokens <= 0:
            raise ValueError('native prefill_tokens must be a positive integer')
        for start in range(0, len(ids), self.prefill_tokens):
            stop = min(start + self.prefill_tokens, len(ids))
            chunk_ids = ids[start:stop]
            chunk_embeds = embeddings[:, start:stop, :]
            output = self._native_run(lambda: self._native_forward_embeds_impl(chunk_ids, chunk_embeds, cache))
            self._native_prefill_tokens += len(chunk_ids)
            cache = output['cache']
            if stop < len(ids):
                del output
        return output

    def _native_prefix_prefill(self, ids):
        """A fresh prompt prefilled on the prefix cache's block grid, resuming from its longest stored prefix."""
        from ..model.native_adapters import execution_binding
        prefix = self.prefix_cache
        cache_key = {'adapters': execution_binding(self), 'identity': self.native_identity}
        if self._visual_lora_is_active():
            cache_key['visual_lora'] = True
        if getattr(self, 'position_memory', None) is not None:
            pm = self.position_memory
            cache_key['position_memory'] = (
                pm.effective_cache_identity()
                if hasattr(pm, 'effective_cache_identity')
                else pm.cache_identity
            )
            from .position_memory import _ACTIVE_PM_DELTAS, _ACTIVE_PM_SCOPE
            active_scope = _ACTIVE_PM_SCOPE.get()
            if active_scope is not None:
                cache_key['position_memory_scope'] = list(active_scope)
            if hasattr(pm, 'active_delta_fingerprints'):
                delta_fps = pm.active_delta_fingerprints()
                if delta_fps:
                    cache_key['position_memory_deltas'] = delta_fps
            else:
                active_deltas = _ACTIVE_PM_DELTAS.get()
                if active_deltas:
                    cache_key['position_memory_deltas'] = [
                        d.state_fingerprint() if hasattr(d, 'state_fingerprint')
                        else (d.fingerprint() if hasattr(d, 'fingerprint') else str(id(d)))
                        for d in active_deltas
                    ]
            if hasattr(pm, 'kb_generation_token'):
                cache_key['position_memory_kb_generation'] = pm.kb_generation_token()
        digests = prefix.digests(cache_key, ids)
        start, cache, output = 0, None, None
        pm_hits = 0
        pm_hits_tensor = None
        pm_tokens = 0
        hit = prefix.lookup(digests)
        if hit is not None:
            start, cache, h_last = hit
            output = {'cache': cache, 'h_final': h_last}
        for begin in range(start, len(ids), prefix.block):
            end = min(begin + prefix.block, len(ids))
            output = self._native_forward(ids[begin:end], cache)
            self._native_prefill_tokens += end - begin
            hit_t = output.get('position_memory_hits_tensor')
            if hit_t is not None:
                pm_hits_tensor = hit_t if pm_hits_tensor is None else (pm_hits_tensor + hit_t)
            else:
                pm_hits += int(output.get('position_memory_hits', 0))
            pm_tokens += int(output.get('position_memory_tokens', 0))
            cache = output['cache']
            prefix.store(digests[end], cache, output['h_final'][:, -1:])
        if getattr(self, 'position_memory', None) is not None and output is not None:
            if pm_hits_tensor is not None:
                from ..model.shared_state import _LazyHitCount
                if pm_hits:
                    pm_hits_tensor = pm_hits_tensor + pm_hits
                output['position_memory_hits'] = _LazyHitCount(pm_hits_tensor)
                output['position_memory_hits_tensor'] = pm_hits_tensor
            else:
                output['position_memory_hits'] = pm_hits
            output['position_memory_tokens'] = pm_tokens
        return output

    def _native_logits(self, hidden):
        return self._native_run(lambda: self.shared_model.logits(hidden[:, -1]))

    def _native_exact(self, block):
        architecture = self.model_config.get("architecture") or self.backbone.config.model_type
        layer_kinds = tuple("attention" if self.backbone.is_attention(index) else
                            "gated_delta" if self.backbone.layer_types[index] == 'linear_attention' else
                            "finite_convolution" for index in range(self.backbone.num_layers))
        try:
            block.require_native(checkpoint_sha256=self.execution_native_identity["checkpoint_sha256"],
                                 tokenizer_fingerprint=self.model_config["tokenizer_fingerprint"],
                                 embedding_weight_sha256=self.embedding_weight_sha256,
                                 architecture=architecture, layer_kinds=layer_kinds)
            return True
        except ValueError:
            return False

    def _native_consume(self, seq, block_id, *, stop_gradient=False, source_occurrence=None,
                        allow_foreign_raw_splice=None, require_raw_state_splice=None):
        def consume():
            begin,len_imports=len(seq.native_rl_prompt),len(seq.native_imports)
            result=self._native_consume_impl(
                seq, block_id, stop_gradient=stop_gradient,
                allow_foreign_raw_splice=allow_foreign_raw_splice,
                require_raw_state_splice=require_raw_state_splice,
            )
            use = {**({'stop_gradient': True} if stop_gradient else {}), **({'source_occurrence': source_occurrence} if source_occurrence else {})}
            for segment in seq.native_rl_prompt[begin:]:
                if segment['kind']=='native_state':segment.update(use)
            for receipt in seq.native_imports[len_imports:]:receipt.update(use)
            return result
        return self._native_run(consume, seq.request.adapters)

    def _native_consume_impl(self, seq, block_id, *, stop_gradient=False,
                             allow_foreign_raw_splice=None, require_raw_state_splice=None):
        from ..model.shared_state import splice_block
        record = self.store.get_native_state(block_id)
        if record is None:
            raise RequestError("neuralese-unknown-native-state", f"{block_id} is not in this server's store; PUT it first")
        block = record.block
        if block.derivation is not None:
            from ..model.native_state_derivation import verify_state_derivation
            verify_state_derivation(self.store,block)
        allow_foreign = bool(seq.request.allow_foreign_raw_splice if allow_foreign_raw_splice is None else allow_foreign_raw_splice)
        require_raw = bool(seq.request.require_raw_state_splice if require_raw_state_splice is None else require_raw_state_splice)
        exact = self._native_exact(block)
        state_receipt = None
        declared_mode = (seq.request.native_state_modes or {}).get(block_id)
        if exact and declared_mode is None and not require_raw and self.reads_in_context(block_id, block):
            return self._native_consume_text_in_context(seq, block_id, block)
        if declared_mode is not None:
            from ..model.native_adapters import adapter_state_input_receipt, SAME_BASE_STATE_MODE
            if declared_mode != SAME_BASE_STATE_MODE:
                raise RequestError('neuralese-native-state-mode', 'use same-base-adapter-state only for exact-base raw native state exchange')
            try:
                state_receipt = adapter_state_input_receipt(self, block, block_id,
                    target_position_start=(int(seq.cache.lengths[0]) if seq.cache is not None else 0) + 1)
            except ValueError as error:
                raise RequestError('neuralese-native-state-mode', str(error)) from error
        if state_receipt is None and not exact and not allow_foreign and require_raw:
            raise RequestError(
                "neuralese-native-state-raw-splice-required",
                f"{block_id} is foreign (checkpoint {str(block.checkpoint_sha256)[:12]} != "
                f"{str(self.execution_native_identity['checkpoint_sha256'])[:12]}); refusing silent "
                f"best-effort-text-retokenization fallback (pass allow_foreign_raw_splice=True to splice foreign raw tensors explicitly)",
            )
        observed_id = block_id if exact else None
        open_out = self._native_forward([self.role_tokens.consume_open], seq.cache)
        seq.cache = open_out["cache"]
        if capture_enabled(seq):
            seq.native_rl_prompt.append({"kind": "tokens", "token_ids": [self.role_tokens.consume_open],
                                         "producing": [False]})
        seq.native_own_position += 1
        if state_receipt is not None:
            # Validate and splice with the authenticated SOURCE identity. The
            # target actor stays unchanged; the source artifact is never relabelled.
            source = state_receipt['source_native_identity']
            seq.cache = splice_block(self.shared_model, seq.cache, block,
                checkpoint_sha256=source['checkpoint_sha256'],
                tokenizer_fingerprint=source['tokenizer_fingerprint'],
                embedding_weight_sha256=source['embedding_weight_sha256'], stop_gradient=stop_gradient)
            mode = 'same-base-adapter-state'
            observed_id = block_id
            if capture_enabled(seq):
                seq.native_rl_prompt.append({'kind': 'native_state', 'id': block_id,
                    'native_identity': source, 'adapter_state_consumption': state_receipt,
                    **({'state_derivation':block.derivation} if block.derivation is not None else {})})
        elif exact:
            seq.cache = splice_block(self.shared_model, seq.cache, block,
                                     checkpoint_sha256=self.execution_native_identity["checkpoint_sha256"],
                                     tokenizer_fingerprint=self.model_config["tokenizer_fingerprint"],
                                     embedding_weight_sha256=self.embedding_weight_sha256, stop_gradient=stop_gradient)
            mode = "exact-native-state"
            if capture_enabled(seq):
                seq.native_rl_prompt.append({"kind": "native_state", "id": block_id,
                    "native_identity": self._native_block_identity(block),
                    **({'state_derivation':block.derivation} if block.derivation is not None else {})})
        elif allow_foreign:
            # Explicit cross-checkpoint diagnostic/probe splice: validate full tensor layout compatibility
            # against this model while splicing with the block's authenticated source identity.
            try:
                seq.cache = splice_block(self.shared_model, seq.cache, block,
                                         checkpoint_sha256=block.checkpoint_sha256,
                                         tokenizer_fingerprint=block.tokenizer_fingerprint,
                                         embedding_weight_sha256=block.embedding_weight_sha256,
                                         stop_gradient=stop_gradient)
            except ValueError as error:
                raise RequestError("neuralese-native-state-incompatible-layout", str(error)) from error
            mode = "foreign-raw-state-splice"
            observed_id = block_id
            if capture_enabled(seq):
                seq.native_rl_prompt.append({"kind": "native_state", "id": block_id,
                    "native_identity": self._native_block_identity(block),
                    "foreign_raw_splice": True,
                    **({'state_derivation':block.derivation} if block.derivation is not None else {})})
        else:
            # Foreign state is best-effort only: discard its tensors and rebuild target KV from text.
            fallback_ids = self._tokens(block.text)
            if not fallback_ids and len(block.token_ids):
                raise RequestError("neuralese-native-state-empty-text", f"{block_id} has no text for target reencoding")
            if fallback_ids:
                output = self._native_prefill_forward(fallback_ids, seq.cache)
                seq.cache = output["cache"]
            mode = "best-effort-text-retokenization"
            if capture_enabled(seq):
                seq.native_rl_prompt.append({"kind": "tokens", "token_ids": fallback_ids,
                                             "producing": [False] * len(fallback_ids)})
            seq.native_own_position += len(fallback_ids)
        close_out = self._native_forward([self.role_tokens.consume_close], seq.cache)
        seq.cache = close_out["cache"]
        if capture_enabled(seq):
            seq.native_rl_prompt.append({"kind": "tokens", "token_ids": [self.role_tokens.consume_close],
                                         "producing": [False]})
        seq.native_own_position += 1
        seq.logits = self._native_logits(close_out["h_final"])
        seq.native_imports.append({"id": block_id, "mode": mode,
                                   **({'native_state_splice_mode': mode} if (allow_foreign or require_raw) else {}),
                                   **({'foreign_raw_splice': True} if mode == "foreign-raw-state-splice" else {}),
                                   **({'state_derivation':block.derivation} if block.derivation is not None else {}),
                                   **({'observed_native_state_id': observed_id} if observed_id is not None else {}),
                                   **({'adapter_state_consumption': state_receipt} if state_receipt is not None else {})})

    def reads_in_context(self, block_id, block):
        """Whether an import of `block_id` is fed as its exact tokens, inline, in the consumer's own context (`in-context-text`).

        A state whose tensors are the plain forward of its own tokens in some other context: a produce span at the end
        of its producing call (`native_write_text` since 2026-11-25, `native.capture`, a produce span sampled in
        generation) or a legacy context-free text write (the text at positions 0.. with nothing before it). Spliced into
        a reader's call, the untrained reader could not use that KV (2026-11-23: 1 of 87 held read-backs returned the
        producer's text; a span captured in a producer call read back like the context-free write, DECISIONS 2026-11-23
        "marker rows"; the probe of states written in context, DECISIONS 2026-11-25). Until readers are trained on spliced
        reads, the value is read as its tokens computed where the consumer reads them; with the identity producer
        adapter this is the inline text. The kind is the state header's
        `producer_kind` (so a state carried to another engine's store reads the same); a text write stored before that
        field existed is known from this store's `text-writes` marks. States with an adapter binding or a derivation,
        and contextual bodies, optimized or soft states, still splice exactly. NATLANG_NEURALESE_TEXT_IN_CONTEXT=0 splices
        text writes, NATLANG_NEURALESE_SPAN_IN_CONTEXT=0 produce spans (the behaviour before 2026-11-23)."""
        return reads_in_context(block, marked=lambda: self._text_write_marked(block_id))

    def _text_write_marked(self, block_id):
        if block_id in self.__dict__.get('_text_written_states', ()):
            return True
        marks = self._text_write_marks()
        return marks is not None and os.path.exists(os.path.join(marks, block_id))

    def _text_write_marks(self):
        """The store's record of text-written states (one empty file per id), so a restarted front still reads the
        states it wrote before; None for an in-memory store."""
        directory = getattr(self.store, 'directory', None)
        return None if directory is None else os.path.join(os.fspath(directory), 'text-writes')

    def _note_text_write(self, block_id):
        """Remember a state written from text by this engine (bounded in memory, one marker file in the store)."""
        import collections
        written = self.__dict__.setdefault('_text_written_states', collections.OrderedDict())
        written[block_id] = True
        written.move_to_end(block_id)
        while len(written) > (1 << 18):
            written.popitem(last=False)
        marks = self._text_write_marks()
        if marks is not None:
            os.makedirs(marks, exist_ok=True)
            open(os.path.join(marks, block_id), 'a').close()

    def _native_consume_text_in_context(self, seq, block_id, block):
        """`in-context-text` consumption: the block's exact token ids prefilled where the reader reads them, as its text
        inline, with no consume markers around them. The marker rows were the base model's untrained reserved-token row
        through sft-v9 (bit-identical, frozen by the legacy trainer); around the text the reader echoed them as stray
        tokens ("影院 Gate C opens at 06:40.影院", 2026-11-23). The receipt names the block it read
        (`observed_native_state_id`); the recorded prompt holds the tokens, so learners replay exactly what was computed."""
        ids = [int(token) for token in block.token_ids.tolist()]
        if ids:
            out = self._native_prefill_forward(ids, seq.cache)
            seq.cache = out["cache"]
            if capture_enabled(seq):
                seq.native_rl_prompt.append({"kind": "tokens", "token_ids": ids, "producing": [False] * len(ids)})
            seq.native_own_position += len(ids)
            seq.logits = self._native_logits(out["h_final"])
        seq.native_imports.append({"id": block_id, "mode": TEXT_IN_CONTEXT_MODE, "observed_native_state_id": block_id,
                                   **({'state_derivation': block.derivation} if block.derivation is not None else {})})

    def _vision_embeddings_sequence(self, payload: dict):
        """Validate a ``vision_embeddings`` payload and build ``(token_ids, embeddings[1, L, D], meta)``."""
        embeddings = payload.get("embeddings")
        if not isinstance(embeddings, torch.Tensor) or embeddings.ndim != 2 or embeddings.shape[0] <= 0:
            raise RequestError(
                "native-bad-image-part",
                "vision_bridge vision_embeddings payload must contain a non-empty 2D [N, D] tensor",
                status=400,
            )
        emb_weight = self.backbone.embedding_weight
        vocab_size, width = int(emb_weight.shape[0]), int(emb_weight.shape[1])
        if int(embeddings.shape[1]) != width:
            raise RequestError(
                "native-bad-image-part",
                f"vision_bridge embedding width {int(embeddings.shape[1])} != model hidden size {width}",
                status=400,
            )
        if not bool(torch.isfinite(embeddings).all()):
            raise RequestError(
                "native-bad-image-part",
                "vision_bridge vision_embeddings contains non-finite values",
                status=400,
            )
        start_id = payload.get("vision_start_token_id")
        end_id = payload.get("vision_end_token_id")
        image_tok_id = payload.get("image_token_id")
        for label, tid in (("vision_start_token_id", start_id), ("vision_end_token_id", end_id)):
            if tid is not None and (type(tid) is not int or not 0 <= tid < vocab_size):
                raise RequestError(
                    "native-bad-image-part",
                    f"vision_bridge {label}={tid!r} is outside model vocabulary [0, {vocab_size})",
                    status=400,
                )
        placeholder_id = int(image_tok_id) if (type(image_tok_id) is int and 0 <= image_tok_id < vocab_size) else 0
        device, dtype = emb_weight.device, emb_weight.dtype
        n_img = int(embeddings.shape[0])
        pieces: list[torch.Tensor] = []
        ids: list[int] = []
        if start_id is not None:
            start_ids = torch.tensor([[start_id]], dtype=torch.long, device=device)
            pieces.append(self.shared_model.embed(start_ids).to(device=device, dtype=dtype))
            ids.append(start_id)
        pieces.append(embeddings.to(device=device, dtype=dtype).unsqueeze(0))
        ids.extend([placeholder_id] * n_img)
        if end_id is not None:
            end_ids = torch.tensor([[end_id]], dtype=torch.long, device=device)
            pieces.append(self.shared_model.embed(end_ids).to(device=device, dtype=dtype))
            ids.append(end_id)
        combined = torch.cat(pieces, dim=1)
        meta = {
            "token_count": len(ids),
            "image_token_count": n_img,
            "vision_start_token_id": start_id,
            "vision_end_token_id": end_id,
            **({"image_token_id": placeholder_id} if image_tok_id is not None else {}),
            **({"grid_thw": [int(v) for v in payload["grid_thw"]]} if payload.get("grid_thw") is not None else {}),
            **({"mime_type": str(payload["mime_type"])} if payload.get("mime_type") is not None else {}),
        }
        return ids, combined, meta

    def _native_consume_vision_embeddings(self, seq, payload: dict, *, privileged: bool = False):
        """Prefill `[vision_start, image_embeds, vision_end]` sequentially through `shared_model`."""
        ids, combined, meta = self._vision_embeddings_sequence(payload)
        current_positions = int(seq.cache.lengths[0]) if seq.cache is not None else 0
        if current_positions + len(ids) >= self.context:
            raise RequestError(
                "context-length",
                f"prompt uses {current_positions + len(ids)} positions (including {len(ids)} vision tokens), "
                f"context is {self.context}",
            )
        output = self._native_prefill_embeds(ids, combined, seq.cache)
        seq.cache = output["cache"]
        seq.logits = self._native_logits(output["h_final"])
        seq.native_own_position += len(ids)
        if capture_enabled(seq):
            seq.native_rl_prompt.append({
                "kind": "vision_embeddings",
                **meta,
                **({"privileged": True} if privileged else {}),
            })

    def stored_native_state(self, block_id):
        """A stored native state for its identity, text and token ids: the verified store file (`NativeStateFile`, no
        payload decoded) when the store keeps files, else the in-memory record. Code that computes on the tensors uses
        `store.get_native_state`."""
        files = getattr(self.store, 'native_state_file', None)
        found = files(block_id) if files is not None else None
        return found if found is not None else self.store.get_native_state(block_id)

    @staticmethod
    def _native_block_identity(block):
        return {name: getattr(block, name) for name in
                ("checkpoint_sha256", "tokenizer_fingerprint", "embedding_weight_sha256", "architecture")}

    @staticmethod
    def _native_record_input(seq, token, *, producing, sample_index=None):
        """Record one actual own-token input; imported KV slots never advance this coordinate."""
        if seq.tool_grammar is not None and not seq.tool_grammar.accept(token):
            # a forced token outside the grammar (a templated opening the grammar refuses): no later draw is constrained
            raise RequestError('tool-grammar', f'reply token {int(token)} is outside the tool grammar')
        if capture_enabled(seq) or seq.guide is not None:
            seq.native_rl_inputs.append({'token_id': int(token),
                'input_role': 'produce' if producing else 'ordinary', 'sample_index': sample_index})
        seq.native_own_position += 1

    def _native_prefill(self, seq):
        self._begin_cuda_request_measurement(seq)
        result = self._native_run(lambda: self._native_prefill_impl(seq), seq.request.adapters)
        self._measure_prefill(seq, seq.cuda_memory_start_allocated_bytes)
        return result

    def _begin_cuda_request_measurement(self, seq):
        device = torch.device(self.device)
        if device.type != 'cuda':
            return
        active_other = any(item is not seq and item.phase != 'done' for item in self._active)
        try:
            if not active_other:
                torch.cuda.reset_peak_memory_stats(device)
                seq.cuda_memory_measurement_scope = 'single-request'
            else:
                seq.cuda_memory_measurement_scope = 'shared-engine-window'
            seq.cuda_memory_start_allocated_bytes = int(torch.cuda.memory_allocated(device))
        except RuntimeError:
            seq.cuda_memory_measurement_scope = 'unavailable'

    def _record_and_release_sequence_memory(self, seq):
        """Snapshot request memory, then drop request-owned KV/logits before waking the client."""
        device = torch.device(self.device)
        memory = {'measurement_scope': seq.cuda_memory_measurement_scope}
        if device.type == 'cuda':
            try:
                memory.update({
                    'start_allocated_bytes': seq.cuda_memory_start_allocated_bytes or 0,
                    'allocated_bytes': int(torch.cuda.memory_allocated(device)),
                    'reserved_bytes': int(torch.cuda.memory_reserved(device)),
                    'peak_allocated_bytes': int(torch.cuda.max_memory_allocated(device)),
                    'peak_reserved_bytes': int(torch.cuda.max_memory_reserved(device)),
                })
                free_bytes, total_bytes = torch.cuda.mem_get_info(device)
                memory['free_bytes'] = int(free_bytes)
                memory['total_bytes'] = int(total_bytes)
                self._last_cuda_request_memory = memory
            except RuntimeError:
                pass
        # These tensors belong to a finished/failed request. Native text blocks
        # have already been persisted to TensorStore by _native_response.
        seq.cache = None
        seq.logits = None
        seq.items.clear()
        seq.blocks.clear()
        seq.native_capture_chunks.clear()
        seq.native_capture_ids.clear()
        seq.guide = None
        if device.type == 'cuda':
            try:
                free_bytes, total_bytes = torch.cuda.mem_get_info(device)
                if free_bytes < max(512 * 1024**2, total_bytes // 10):
                    torch.cuda.empty_cache()
                if self._last_cuda_request_memory is not None:
                    self._last_cuda_request_memory['free_after_release_bytes'] = int(
                        torch.cuda.mem_get_info(device)[0])
                    self._last_cuda_request_memory['reserved_after_release_bytes'] = int(
                        torch.cuda.memory_reserved(device))
            except RuntimeError:
                pass

    @staticmethod
    def _detach_exception_frames(error):
        """Keep formatted diagnostics without retaining traceback locals with CUDA tensors."""
        import traceback
        try:
            error.natlang_traceback = ''.join(traceback.format_exception(
                type(error), error, error.__traceback__))
        except Exception:
            pass
        pending = [error]
        seen = set()
        while pending:
            current = pending.pop()
            if id(current) in seen:
                continue
            seen.add(id(current))
            current.__traceback__ = None
            if current.__cause__ is not None:
                pending.append(current.__cause__)
            if current.__context__ is not None:
                pending.append(current.__context__)

    @staticmethod
    def _validate_native_state_modes(modes, input_ids):
        if modes is not None and (not isinstance(modes, dict) or
                any(not isinstance(key, str) or key not in input_ids or value != 'same-base-adapter-state'
                    for key, value in modes.items())):
            raise RequestError('neuralese-native-state-mode',
                'native_state_modes must map actual native input IDs to same-base-adapter-state')

    def _native_template_plan(self, seq):
        """(prefix, suffix) token ids of a templated reply, (None, None) without a template. The prefix is fed
        after the prompt as reply tokens; a write then opens a produce span whose close is followed by the suffix."""
        if not seq.request.template:
            return None, None
        from .chat import call_reply, write_reply
        template = seq.request.template
        mode = template.get('value')
        if not isinstance(template.get('call'), str) or mode not in ('write', 'decode'):
            raise RequestError('neuralese-template', "a template needs a call name and value 'write' or 'decode'")
        argument_path = template.get('argument_path')
        if argument_path is not None and (not isinstance(argument_path, list) or
                any(not isinstance(part, str) and type(part) is not int for part in argument_path)):
            raise RequestError('neuralese-template', 'argument_path must contain string or integer keys')
        apply = lambda messages, generation: self.tokenizer.apply_chat_template(
            messages, tools=seq.request.tools or None, tokenize=False, add_generation_prompt=generation,
            **(seq.request.chat_template_kwargs or {}))
        arguments = template.get('arguments') or {}
        argument = template.get('argument') or 'value'
        if mode == 'decode':
            prefix, suffix = call_reply(apply, template['call'], arguments, argument,
                quoted=False, argument_path=argument_path, call_format=getattr(self, "tool_call_format", None))
            template_prefix, template_suffix = self._tokens(prefix), []
        else:
            value_type = template.get('value_type', 'string')
            prefix, suffix = write_reply(apply, template['call'], arguments, argument, value_type,
                                         argument_path=argument_path, call_format=getattr(self, "tool_call_format", None))
            template_prefix, template_suffix = self._tokens(prefix), self._tokens(suffix)
            seq.native_template_value_type = value_type
        return template_prefix, template_suffix

    def _tool_grammar_info(self):
        """(TokenizerInfo, sha256) the tool grammar is compiled over: this engine's tokenizer, its config vocabulary
        width and EOS ids (common.tool_grammar; the SGLang actor uses its export's, which is the same tokenizer)."""
        cached = getattr(self, '_tool_grammar_cache', None)
        if cached is None:
            from ..common import tool_grammar
            with tool_grammar.INFO_LOCK:   # once, not once per concurrent first request
                cached = getattr(self, '_tool_grammar_cache', None)
                if cached is None:
                    config = getattr(getattr(self.backbone, 'hf', None), 'config', None) or self.backbone.config
                    generation = getattr(getattr(self.backbone, 'hf', None), 'generation_config', None)
                    info = tool_grammar.tokenizer_info(self.tokenizer, config.vocab_size,
                                                       tool_grammar.eos_ids(config, generation))
                    cached = self._tool_grammar_cache = (info, tool_grammar.tokenizer_info_sha256(info))
        return cached

    def _tool_grammar_law(self, request, *, reasoning_open: bool = False):
        """The decoding grammar law of a reply (`common.tool_grammar`), or None:
        - When `request.tools` is present: `tool_call_law` over the tools its prompt renders.
        - When `request.tools` is empty and `request.response_format` specifies a JSON schema (`json_schema` or
          `json_object`): `json_schema_law` over that schema (continuing open reasoning when `reasoning_open` is True,
          else allowing optional `<think>...</think>` + optional whitespace before strict JSON).
        Returns None when opted out (`NATLANG_TOOL_GRAMMAR=0` or `x_natlang_tool_grammar: false`), for teacher-forced
        replies, for Neuralese write templates, or when neither tools nor a JSON schema apply."""
        from ..common import tool_grammar
        template = request.template or {}
        if (not tool_grammar.enabled() or not request.tool_grammar or request.forced_message is not None
                or (template and template.get('value') != 'decode')):
            return None
        if request.tools:
            if getattr(self, 'tool_call_format', None) not in tool_grammar.FORMATS:
                return None
            from ..data.prompt_rendering import apply_prompt_rendering
            try:
                _, tools = apply_prompt_rendering(request.messages, request.tools, self.prompt_rendering,
                                                  keep_supplied_tools=True)
            except ValueError:
                return None
            info, sha = self._tool_grammar_info()
            return tool_grammar.tool_call_law(tools, self.tool_call_format, info, sha)
        if request.response_format is not None:
            try:
                schema = tool_grammar.response_format_schema(request.response_format)
            except ValueError as error:
                code = 'unsupported-request-field' if 'unsupported' in str(error) else 'bad-request'
                raise RequestError(code, str(error)) from error
            if schema is None:
                return None
            info, sha = self._tool_grammar_info()
            think_tags = ('', '</think>') if reasoning_open else tool_grammar.THINK_TAGS
            return tool_grammar.json_schema_law(schema, info, sha, think_tags=think_tags)
        return None

    def _tool_grammar_begin(self, seq, template_prefix=None):
        """Bind the reply's decoding grammar before its first token is fed (`_native_record_input` feeds the matcher). A
        templated opening the grammar refuses (an argument order the schema does not declare) leaves the reply
        unconstrained, as the capture then declares."""
        from .native_guidance import reasoning_opened
        reasoning_open = (not template_prefix and getattr(self, 'tokenizer', None) is not None
                          and reasoning_opened(self, seq))
        law = self._tool_grammar_law(seq.request, reasoning_open=reasoning_open)
        if law is None:
            return
        from ..common import tool_grammar
        info = self._tool_grammar_info()[0]
        prefix = list(template_prefix or ())
        try:
            matcher = tool_grammar.Matcher(law, info)
        except (ValueError, RuntimeError) as error:
            if seq.request.response_format is not None and not seq.request.tools:
                raise RequestError('bad-response-format', f'invalid response_format json_schema: {error}') from error
            raise
        if prefix:
            if not matcher.sync(prefix):
                self.tool_grammar_refused_openings = getattr(self, 'tool_grammar_refused_openings', 0) + 1
                return
            matcher.sync(())
        seq.tool_grammar_law, seq.tool_grammar_prefix = law, prefix
        seq.tool_grammar = matcher

    def _tool_grammar_mask(self, seq, logits):
        """``logits`` with the tokens the reply's grammar forbids at -inf (unchanged without a grammar)."""
        if seq.tool_grammar is None:
            return logits
        from ..common import tool_grammar
        if seq.tool_grammar.failed:
            raise RequestError('tool-grammar', 'the reply left its tool grammar')
        allowed = tool_grammar.unpack(seq.tool_grammar.bitmask().to(logits.device), logits.shape[-1])
        if not bool(allowed.any()):
            raise RequestError('tool-grammar', 'the tool grammar allows no next token')
        return logits.masked_fill(~allowed, float('-inf'))

    def _native_prefill_impl(self, seq):
        seq.native_trace_enabled = seq.request.native_protocol_recovery
        self._validate_native_state_modes(seq.request.native_state_modes,
            {value['id'] if isinstance(value,dict) else value for kind, value in seq.prompt_plan or () if kind in ('native_state','native_state_constant')})
        if capture_enabled(seq):
            from ..model.native_adapters import execution_binding, SCHEMA
            seq.native_rl_policy = dict(self.execution_native_identity)
            bindings = execution_binding(self)
            seq.native_rl_adapter_binding = ({'schema': SCHEMA, 'base_native_identity': dict(self.native_identity),
                'adapters': bindings} if bindings else None)
        if seq.request.rl_capture and seq.request.temperature <= 0 and not seq.request.native_recording:
            raise RequestError("native-rl-sampling-law", "native rollout capture requires positive temperature")
        if seq.request.temperature > 0 and seq.request.top_p < 1:
            seq.nucleus_applied = seq.request.top_p      # `_native_token` draws from the nucleus
        seq.cache = None
        seq.native_sampling_seed = (int(seq.request.seed) if seq.request.seed is not None else
                                    derive_seed("native-chat", seq.request.request_id))
        seq.rng = torch.Generator(device="cpu").manual_seed(seq.native_sampling_seed)
        seq.native_seed_honored = True
        template_prefix, template_suffix = self._native_template_plan(seq)
        plan = list(seq.prompt_plan or ())
        if seq.request.privileged_context is not None:
            insert_at, pieces, seq.native_guidance_receipt = self._guidance(seq.request, plan)
            plan = _insert_privileged(plan, insert_at, pieces)
        encoded_images = {}
        for idx, (kind, value) in enumerate(plan):
            if kind == "image":
                encoded_images[idx] = self._encode_image_part(value)
        seq.has_vision_embeddings = any(
            isinstance(enc, dict) and enc.get("kind") == "vision_embeddings"
            for enc in encoded_images.values()
        )
        with self._visual_lora_context(seq.has_vision_embeddings):
            for idx, (kind, value) in enumerate(plan):
                if kind == 'insertion_point':
                    # The renderer chose the cut in plan-token space; the receipt, learner and student form index the
                    # captured own tokens (consume markers and re-encoded import text included).
                    seq.native_guidance_receipt['insert_at'] = seq.native_own_position
                    continue
                privileged = kind in ('privileged', 'privileged_state')
                if kind == 'privileged':
                    kind = 'tokens'
                elif kind == 'privileged_state':
                    kind = 'native_state'
                if kind == "tokens":
                    if capture_enabled(seq) and value:
                        seq.native_rl_prompt.append({"kind": "tokens", "token_ids": list(value),
                                                     "producing": [False] * len(value),
                                                     **({'privileged': True} if privileged else {})})
                    seq.native_own_position += len(value)
                    self._native_spec_extend(seq, value)
                    if value:
                        output = self._native_prefill_forward(value, seq.cache)
                        seq.cache = output["cache"]
                        seq.logits = self._native_logits(output["h_final"])
                        seq.accumulate_position_memory(output)
                        self._native_apply_memory_token_reads(seq, output, token_id=value[-1] if value else None)
                elif kind in ("native_state","native_state_constant"):
                    begin = len(seq.native_rl_prompt)
                    self._native_consume(seq, value['id'] if isinstance(value,dict) else value,stop_gradient=kind=='native_state_constant',
                        source_occurrence=value.get('source_occurrence') if isinstance(value,dict) else None)
                    if privileged and capture_enabled(seq):
                        for segment in seq.native_rl_prompt[begin:]:
                            segment['privileged'] = True
                elif kind == "image":
                    encoded = encoded_images[idx]
                    if isinstance(encoded, str):
                        self._native_consume(seq, encoded, stop_gradient=True)
                    elif isinstance(encoded, dict) and isinstance(encoded.get("id"), str):
                        self._native_consume(seq, encoded["id"], stop_gradient=True)
                    elif isinstance(encoded, dict) and encoded.get("kind") == "vision_embeddings":
                        self._native_consume_vision_embeddings(seq, encoded, privileged=privileged)
                    else:
                        raise RequestError(
                            "native-images-unavailable",
                            "vision_bridge.encode_image returned an unsupported payload; expected vision_embeddings or native state id",
                            status=501,
                        )
                else:
                    raise ValueError(f"unsupported native prompt segment {kind!r}")
            if seq.cache is None or seq.logits is None:
                raise RequestError("empty-prompt", "native serving needs at least one prompt token")
            seq.prompt_positions = seq.cache.lengths[0]
            if seq.prompt_positions >= self.context:
                raise RequestError("context-length", f"prompt uses {seq.prompt_positions} positions, context is {self.context}")
            if seq.request.forced_message is None and seq.request.max_tokens > self.context - seq.prompt_positions:
                # The completion allowance never exceeds what the context leaves after the prompt (the SGLang actor does the
                # same); the reply then ends with finish_reason "length" instead of decoding past the context window.
                seq.request = dataclass_replace(seq.request, max_tokens=self.context - seq.prompt_positions)
            self._tool_grammar_begin(seq, template_prefix)
            if template_prefix is not None:
                needed = len(template_prefix) + (1 if seq.request.template.get('value') == 'write' else 0)
                if seq.prompt_positions + seq.generated_positions + needed >= self.context:
                    raise RequestError('context-length', 'templated native reply prefix exceeds remaining context')
                for token in template_prefix:
                    output = self._native_forward([token], seq.cache)
                    seq.cache, seq.logits = output['cache'], self._native_logits(output['h_final'])
                    seq.items.append(token)
                    seq.native_item_positions.append(seq.native_own_position)
                    seq.generated_positions += 1
                    self._native_record_input(seq, token, producing=False)
                if seq.request.template.get('value') == 'write':
                    seq.native_write_start_own = seq.native_own_position
                    seq.native_write_open_sample = None
                    opened = self._native_forward([self.role_tokens.produce_open], seq.cache)
                    seq.cache, seq.logits = opened['cache'], self._native_logits(opened['h_final'])
                    seq.generated_positions += 1
                    seq.native_capture_open = True
                    seq.native_capture_chunks = []
                    seq.native_capture_ids = []
                    seq.native_template_suffix = template_suffix
                    self._native_record_input(seq, self.role_tokens.produce_open, producing=False)
        if seq.request.guidance is not None:
            from .native_guidance import initialize
            initialize(self, seq)
        else:
            from .native_guidance import announce_reasoning
            announce_reasoning(self, seq)
        if seq.request.forced_message is not None:
            if not capture_enabled(seq) or seq.request.native_recording is not True:
                raise RequestError('forced-message','forced teacher replay requires native structural recording')
            seq.native_forced_tokens=self._forced_message_plan(seq.request.forced_message,seq.request.tools,
                opening=seq.request.messages,template_kwargs=seq.request.chat_template_kwargs)
            if len(seq.native_forced_tokens)>seq.request.max_tokens:
                raise RequestError('forced-message','exact teacher reply exceeds the request token allowance')
            seq.native_forced_replay=True
            import copy
            seq.native_forced_source=copy.deepcopy(seq.request.forced_message['source_receipt'])
            seq.native_forced_replay_prompt_sha256=hashlib.sha256(json.dumps(
                {'messages':seq.request.messages,'tools':seq.request.tools or []},ensure_ascii=False,
                sort_keys=True,separators=(',',':')).encode('utf-8')).hexdigest()
        seq.phase = "text"

    def _native_token(self, seq):
        from ..common.sampling import masked_log_distribution
        # The grammar's mask, then guidance bans, temperature and the nucleus: the law SGLang draws from
        log_probs = masked_log_distribution(self._tool_grammar_mask(seq, seq.logits[0]), seq.request.temperature or 1.0,
            banned=self._native_bans(seq))
        if seq.request.temperature and seq.request.temperature > 0:
            if seq.nucleus_applied is not None:
                # top-p: the draw comes from the nucleus; the recorded logp stays the untruncated law (as the SGLang
                # fork records it), declared in the capture's sampling law
                from ..common.sampling import nucleus_sample
                token = nucleus_sample(log_probs, seq.nucleus_applied, seq.rng)
            else:
                token = int(torch.multinomial(log_probs.exp().cpu(), 1, generator=seq.rng))
            if seq.request.rl_top_k is not None:
                from ..common.sampling import encode_top_k
                seq.native_sample_top_k = encode_top_k(log_probs, seq.request.rl_top_k)
            return token, float(log_probs[token])
        return int(log_probs.argmax()), None

    def _native_bans(self, seq):
        """The tokens banned at this draw: guidance bans at this position and the role bans (`role_bans`)."""
        return sorted(set(seq.bans.get(seq.native_own_position, ())) | role_bans(self.role_tokens))

    def _guidance_replay(self, seq, ids, producing):
        """A guidance rewind replays retained reply inputs into the cache; returns the forward output (a producing
        run's capture chunk)."""
        output = self._native_forward(ids, seq.cache, producing=producing)
        seq.cache, seq.logits = output['cache'], self._native_logits(output['h_final'])
        return output

    def _native_guide(self, seq):
        if seq.guide is not None:
            from .native_guidance import check
            return check(self, seq)
        return False

    def _native_finish_block(self, seq):
        if not seq.native_capture_chunks:
            from ..model.shared_state import native_step
            seq.native_capture_chunks.append(native_step(self.shared_model,
                torch.empty((1, 0), dtype=torch.long, device=self.device), seq.cache, producing=True))
        block, record = self._native_store_capture(
            seq.native_capture_ids, seq.native_capture_chunks,
            text=self.tokenizer.decode(seq.native_capture_ids, skip_special_tokens=False),
            owner=seq.request.native_store_owner, producer_kind='span')
        seq.blocks.append(record)
        seq.items.append(record)
        seq.native_item_positions.append(seq.native_write_start_own)
        seq.native_capture_chunks.clear()
        seq.native_capture_ids.clear()
        seq.native_capture_open = False
        if seq.native_template_suffix:
            seq.native_forced_tokens = seq.native_template_suffix
            seq.native_template_suffix = []
        if capture_enabled(seq):
            seq.native_rl_writes.append({"state_id": record.id,
                "begin_sample": seq.native_write_start_sample,
                "end_sample": (seq.native_write_close_sample + 1
                               if seq.native_write_close_sample is not None else None),
                "own_begin": seq.native_write_start_own,
                "own_end": seq.native_own_position,
                "payload_own_begin": (seq.native_write_start_own + 1
                                       if seq.native_write_start_own is not None else None),
                "payload_own_end": seq.native_own_position - 1,
                "native_identity": self._native_block_identity(block)})
        seq.native_write_start_sample = None
        seq.native_write_close_sample = None
        seq.native_write_start_own = None
        seq.native_write_open_sample = None
        if self._native_guide(seq):
            return
        if seq.request.on_delta is not None and seq.guide is None:
            seq.request.on_delta({"native_state": record.meta()})

    def _native_store_capture(self, token_ids, chunks, *, text, owner=None, producer_kind=None):
        """Store one actual producer span through the common versioned native-state path. ``producer_kind``
        (`state_block.PRODUCER_KINDS`): 'text' for a text write, 'span' for a produce span in its producer's call,
        'capture' for a reply captured in its own context (`native.capture`); None for a contextual body."""
        from ..model.state_block import NativeStateBlock
        from ..model.shared_state import concatenate_captures
        fields = concatenate_captures(chunks)
        expected = torch.as_tensor(token_ids, dtype=torch.int64, device=fields["token_ids"].device)
        if not torch.equal(fields["token_ids"], expected):
            raise ValueError("captured producer token IDs differ from the declared source span")
        from ..model.native_adapters import execution_binding, SCHEMA as ADAPTER_SCHEMA
        bindings = execution_binding(self)
        block = NativeStateBlock(text=text, tokenizer_fingerprint=self.model_config["tokenizer_fingerprint"],
                                 checkpoint_sha256=self.execution_native_identity["checkpoint_sha256"],
                                 embedding_weight_sha256=self.embedding_weight_sha256,
                                 architecture=self.model_config.get("architecture") or self.backbone.config.model_type,
                                 adapter_binding=({'schema': ADAPTER_SCHEMA, 'base_native_identity': self.native_identity,
                                                   'adapters': bindings} if bindings else None),
                                 producer_kind=producer_kind, **fields)
        block.validate()
        return block, self.store.put_native_state(block, owner=owner)

    def native_capture(self, prompt_token_ids, reply_token_ids, *, prompt_segments=None, select=None, value_type=None,
                       adapters=None):
        """The in-context capture of a sampled reply (an operator write, OPERATORS_RESTORE_20261117.md §3.1): the reply's
        content (after its reasoning, before its end of turn), or with ``select`` the tokens of that text inside the
        reply (a ``compact_history`` note in its tool call), as a producer span in its own context.

        ``prompt_segments`` (instead of ``prompt_token_ids``): the call's prompt as its RL capture recorded it, token
        segments and the exact native states it imported between consume markers (a soft prompt state standing where
        the operator's prompt text stood). The reply is captured in that same context."""
        return self._native_run(lambda: self._native_capture_impl(prompt_token_ids, reply_token_ids,
                                                                  prompt_segments=prompt_segments, select=select,
                                                                  value_type=value_type), adapters)

    def capture_prompt(self, prompt_token_ids, prompt_segments):
        """(token ids, imports [(position, state id)]) of a capture's prompt: imported states occupy no token ids here;
        each sits right after a consume_open and before a consume_close token."""
        if prompt_segments is None:
            return prompt_token_ids, []
        if prompt_token_ids is not None or not isinstance(prompt_segments, list):
            raise RequestError("neuralese-native-capture", "give the prompt as token ids or as segments, not both")
        ids, imports = [], []
        for segment in prompt_segments:
            kind = segment.get("kind") if isinstance(segment, dict) else None
            if kind == "tokens":
                tokens = segment.get("token_ids")
                if not isinstance(tokens, list) or not all(type(t) is int and t >= 0 for t in tokens):
                    raise RequestError("neuralese-native-capture", "a token segment needs token ids")
                ids.extend(tokens)
            elif kind == "native_state" and isinstance(segment.get("id"), str):
                if not ids or ids[-1] != self.role_tokens.consume_open:
                    raise RequestError("neuralese-native-capture", "an imported state follows a consume_open token")
                imports.append((len(ids), segment["id"]))
            else:
                raise RequestError("neuralese-native-capture", "prompt segments are tokens or native_state imports")
        if any(at >= len(ids) or ids[at] != self.role_tokens.consume_close for at, _ in imports):
            raise RequestError("neuralese-native-capture", "an imported state is followed by a consume_close token")
        return ids, imports

    def _capture_segments(self, prefix, imports, blocks):
        """The capture prefix as source segments, the imported states interleaved where they stood."""
        segments, last = [], 0
        for (at, ident), block in zip(imports, blocks):
            if at > last:
                segments.append({"kind": "tokens", "token_ids": list(prefix[last:at]), "producing": [False] * (at - last)})
            segments.append({"kind": "native_state", "id": ident, "token_count": len(block.token_ids),
                             "native_identity": self._native_block_identity(block),
                             **({"state_derivation": block.derivation} if block.derivation is not None else {})})
            last = at
        segments.append({"kind": "tokens", "token_ids": list(prefix[last:]), "producing": [False] * (len(prefix) - last)})
        return segments

    def written_tokens(self, text):
        """The token ids of a value's text written as a span: its escaped template tokens (no special token from the text)."""
        if not isinstance(text, str):
            raise RequestError("neuralese-native-state-text", "native text writes require text")
        from .chat import escape_specials
        nonce = hashlib.sha256((text + str(time.time_ns())).encode()).hexdigest()
        return self._template_tokens(escape_specials(text, self.specials, nonce), nonce)

    def capture_plan(self, prompt_token_ids, reply_token_ids, select=None, imports=(), text=None, import_tokens=0):
        """(prefix ids through produce_open, span ids) of a reply captured in place; RequestError when it has no content.
        ``imports`` (``capture_prompt``): the consume markers around those positions are the only markers allowed.

        ``text`` (a text write in its producing call, ``native_write_text``): the span is that text's written tokens,
        placed after the whole reply up to its end of turn (the reply is context: the call that produced the value, its
        reasoning and its tool call). A reply still inside its reasoning (an empty reply after a prompt that opens it)
        gets ``</think>`` first, as the chat template writes an empty thought, so the value stands as the call's answer."""
        ids = [prompt_token_ids, reply_token_ids]
        if not all(isinstance(part, list) and all(type(t) is int and t >= 0 for t in part) for part in ids):
            raise RequestError("neuralese-native-capture", "capture needs the prompt and reply token ids")
        reply = list(reply_token_ids)
        end = next((i for i, token in enumerate(reply) if token in self.stop_ids), len(reply))
        if text is not None:
            if select is not None:
                raise RequestError("neuralese-native-capture", "a capture selects reply text or writes text, not both")
            span = self.written_tokens(text)
            reply = reply[:end]
            think_open = self.tokenizer.convert_tokens_to_ids("<think>")
            think_close = self.tokenizer.convert_tokens_to_ids("</think>")
            prompt_opened = bool(prompt_token_ids) and (
                prompt_token_ids[-1] == think_open
                or self.tokenizer.decode(prompt_token_ids[-16:], skip_special_tokens=False).rstrip().endswith("<think>")
            )
            opened = prompt_opened or think_open in reply
            if opened and think_close not in reply and isinstance(think_close, int) and think_close >= 0:
                reply.append(think_close)
            start = end = len(reply)
            reply = reply + span
            end = len(reply)
        elif select is not None:
            # Exclude reasoning (<think>...</think>) from select search so drafting note text inside <think> does not
            # create a duplicate match and break compact_history learned compaction. The content starts after the
            # last `</think>`, as the unselected capture below and ts-host `grammarCapture` read it.
            think_close = self.tokenizer.convert_tokens_to_ids("</think>")
            search_from = select_search_start(reply[:end], think_close)
            rel_start, rel_end = selected_span(
                lambda part: self.tokenizer.decode(part, skip_special_tokens=False), reply[search_from:end], select)
            start, end = search_from + rel_start, search_from + rel_end
        else:
            think_close = self.tokenizer.convert_tokens_to_ids("</think>")
            start = max((i + 1 for i, token in enumerate(reply[:end]) if token == think_close), default=0)
            # A prompt that opens the reasoning and a reply that never closes it has no content: it ran out inside
            # its reasoning, which is not the value's view.
            prompt_opened = bool(prompt_token_ids) and (
                prompt_token_ids[-1] == self.tokenizer.convert_tokens_to_ids("<think>")
                or self.tokenizer.decode(prompt_token_ids[-16:], skip_special_tokens=False).rstrip().endswith("<think>")
            )
            if not start and prompt_opened:
                raise RequestError("neuralese-native-capture", "the reply ended inside its reasoning: no content to capture")
        span = reply[start:end]
        markers = set(self.role_tokens.ids)
        bounds = {position for at, _ in imports for position in (at - 1, at)}
        # an empty text writes an empty state (no rows); an empty captured reply has no content
        if ((not span and text is None) or markers.intersection(span) or (text is not None and markers.intersection(reply[:start]))
                or any(token in markers for index, token in enumerate(prompt_token_ids) if index not in bounds)):
            raise RequestError("neuralese-native-capture", "the reply has no content to capture, or carries role markers")
        prefix = [*prompt_token_ids, *reply[:start], self.role_tokens.produce_open]
        if len(prefix) + len(span) + 1 + int(import_tokens or 0) >= self.context:
            raise RequestError("context-length", "captured reply and its context exceed this model context")
        return prefix, span

    def _capture_result(self, block, record, prefix, span, value_type, imports=(), blocks=(), text=None):
        if text is None:
            text = self.tokenizer.decode(span, skip_special_tokens=False)
        meta = record.meta()
        if value_type is not None:
            meta["type"] = value_type
        imported = sum(len(item.token_ids) for item in blocks)
        return {"id": record.id, "native_state": meta, "source_text": text,
                "source_capture": {"policy": self._native_block_identity(block), "segments": [
                    *self._capture_segments(prefix, imports, blocks),
                    {"kind": "tokens", "token_ids": list(span), "producing": [True] * len(span)},
                    {"kind": "tokens", "token_ids": [self.role_tokens.produce_close], "producing": [False]}],
                    "payload_start": len(prefix) + imported, "payload_stop": len(prefix) + imported + len(span),
                    "adapter_binding": block.adapter_binding},
                "source_text_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest()}

    def _capture_blocks(self, imports):
        """The exact native states a capture's prompt imports (RequestError for unknown or foreign state)."""
        blocks = []
        for _, ident in imports:
            record = self.store.get_native_state(ident)
            if record is None:
                raise RequestError("neuralese-unknown-native-state", f"{ident} is not in this server's store; PUT it first")
            block = record.block
            if block.derivation is not None:
                from ..model.native_state_derivation import verify_state_derivation
                verify_state_derivation(self.store, block)
            if not self._native_exact(block):
                raise RequestError("neuralese-native-capture", "a captured prompt imports only this model's exact native state")
            blocks.append(block)
        return blocks

    def _native_capture_impl(self, prompt_token_ids, reply_token_ids, *, prompt_segments=None, select=None, value_type=None,
                             text=None, producer_kind: str | None = None):
        if not getattr(self, "native_state_enabled", False):
            raise RequestError("neuralese-native-state-unavailable", "native captures require shared-state serving")
        prompt, imports = self.capture_prompt(prompt_token_ids, prompt_segments)
        blocks = self._capture_blocks(imports)
        import_tokens = sum(len(block.token_ids) for block in blocks)
        prefix, span = self.capture_plan(prompt, reply_token_ids, select, imports, text=text,
                                         import_tokens=import_tokens)
        from ..model.shared_state import native_step, splice_block
        tensor = lambda ids: torch.tensor([ids], dtype=torch.long, device=self.device)
        with torch.inference_mode():
            cache, last = None, 0
            for (at, _), block in zip(imports, blocks):
                if at > last:
                    cache = native_step(self.shared_model, tensor(prefix[last:at]), cache)["cache"]
                cache = splice_block(self.shared_model, cache, block,
                                     checkpoint_sha256=self.execution_native_identity["checkpoint_sha256"],
                                     tokenizer_fingerprint=self.model_config["tokenizer_fingerprint"],
                                     embedding_weight_sha256=self.embedding_weight_sha256)
                last = at
            opened = native_step(self.shared_model, tensor(prefix[last:]), cache)
            capture = native_step(self.shared_model, tensor(span), opened["cache"], producing=True)
        # Honor an explicit valid `producer_kind` (`'capture'`, `'span'`, `'text'`) when provided by the caller.
        kind = producer_kind if producer_kind in ('text', 'span', 'capture') else ('capture' if text is None else 'span')
        if text is None:
            text = self.tokenizer.decode(span, skip_special_tokens=False)
        block, record = self._native_store_capture(span, [capture], text=text, producer_kind=kind)
        return self._capture_result(block, record, prefix, span, value_type, imports, blocks, text=text)

    @staticmethod
    def text_producer_messages(text):
        """The producer call of a value handed over as plain text with no producing call of its own (a program input,
        a library value, guidance written by crisp code): one call that receives the text as its message and writes it
        back as its answer. The span is the text written at the end of that call, so its rows attend to the text and to
        a real call frame (BOS, the turn markers) instead of to nothing (DECISIONS 2026-11-25 "Neuralese states are
        written in their producing context")."""
        return [{"role": "user", "content": text}]

    def write_context(self, text, context):
        """(prompt ids, prompt segments, reply ids) of the producing call a text write ends: ``context`` is the producer
        call's exact prompt (``prompt_token_ids`` or its RL capture's ``prompt_segments``) and sampled reply
        (``reply_token_ids``), or its ``messages`` and ``tools`` rendered here (with its ``chat_template_kwargs``; no reply), or None for
        ``text_producer_messages``."""
        if context is None:
            context = {}
        if not isinstance(context, dict):
            raise RequestError("neuralese-native-state-text", "a text write's context is an object")
        prompt, segments = context.get("prompt_token_ids"), context.get("prompt_segments")
        reply = context.get("reply_token_ids") or []
        if prompt is None and segments is None:
            messages = context.get("messages")
            if messages is None:
                messages, reply = self.text_producer_messages(text), []
            elif not isinstance(messages, list) or not messages:
                raise RequestError("neuralese-native-state-text", "a text write's context messages are a nonempty list")
            segments = self.rendered_prompt_segments(messages, context.get("tools"),
                                                     self.template_kwargs(context.get("chat_template_kwargs")))
        return prompt, segments, list(reply)

    def _capture_exact(self, block):
        return self._native_exact(block)

    def rendered_prompt_segments(self, messages, tools, template_kwargs=None):
        """A call's rendered prompt as capture segments (``capture_prompt``): a state the call reads in context
        (``reads_in_context``) stands as its tokens, as generation feeds it; another exact state is imported between
        the consume markers; a foreign state as its retokenized text (generation's best-effort fallback)."""
        segments = []
        for kind, value in self._prompt_plan(messages, tools, template_kwargs):
            if kind == "tokens":
                segments.append({"kind": "tokens", "token_ids": [int(t) for t in value]})
                continue
            if kind == "image":
                raise RequestError(
                    "native-images-unavailable",
                    "native write-text capture context does not yet support inline image parts",
                    status=501,
                )
            ident = value["id"] if isinstance(value, dict) else value
            record = self.stored_native_state(ident)
            if record is None:
                raise RequestError("neuralese-unknown-native-state", f"{ident} is not in this server store; restore it first")
            block = record.block
            if not self._capture_exact(block):
                segments.append({"kind": "tokens", "token_ids": [int(t) for t in self._tokens(block.text)]})
            elif self.reads_in_context(ident, block):
                segments.append({"kind": "tokens", "token_ids": [int(t) for t in block.token_ids.tolist()]})
            else:
                segments += [{"kind": "tokens", "token_ids": [int(self.role_tokens.consume_open)]},
                             {"kind": "native_state", "id": ident},
                             {"kind": "tokens", "token_ids": [int(self.role_tokens.consume_close)]}]
        return segments

    def native_write_text(self, text: str, *, value_type: str | None = None, adapters=None, context=None,
                          producer_kind: str | None = None):
        """A value's text written as a Neuralese state at the end of its producing call (``write_context``): the
        producer's prompt, its reply, then the text as a produce span. The consumer that imports the state receives
        only the span's rows (KV and conv inputs), never the context they attended to. Before 2026-11-25 the text was
        written from position 0 with nothing before it, a state no reader could use (DECISIONS 2026-11-23)."""
        return self._native_run(
            lambda: self._native_write_text_impl(
                text, value_type=value_type, context=context, producer_kind=producer_kind
            ),
            adapters,
        )

    def _forced_message_plan(self,forced,tools,*,opening,template_kwargs=None):
        """Render an exact assistant response against its actual prompt, forcing text spans through native roles."""
        if (not isinstance(forced,dict) or forced.get('schema')!='natlang.native-teacher-forced-turn/1'
                or not isinstance(forced.get('assistant'),dict) or not isinstance(forced.get('source_receipt'),dict)):
            raise RequestError('forced-message','forced replay needs the bound teacher-turn source receipt and assistant target')
        message=forced['assistant'];source=forced['source_receipt'];actor=source.get('actor')
        valid_hash=lambda value:isinstance(value,str) and len(value)==64 and all(c in '0123456789abcdef' for c in value)
        if source.get('schema') == 'natlang.teacher-turn-source/1':
            if (not isinstance(actor,dict)
                    or not isinstance(source.get('source_path'),str) or not source['source_path']
                    or not isinstance(source.get('source_view'),str) or source['source_view'] not in {'unhinted','privileged-hint'}
                    or not isinstance(source.get('source_verification_path'),str) or not source['source_verification_path']
                    or not isinstance(source.get('transfer_receipt_path'),str) or not source['transfer_receipt_path']
                    or not isinstance(source.get('invocation_id'),str) or not source['invocation_id']
                    or type(source.get('ordinal')) is not int or source['ordinal']<0
                    or any(not valid_hash(source.get(key)) for key in ('turn_sha256','prompt_sha256','task_sha256','source_file_sha256'))
                    or actor.get('model')!='nvidia/Qwen3.6-35B-A3B-NVFP4'
                    or actor.get('revision')!='1355db6a052410cfd62085d94b58866fd0f2c3c5'
                    or not isinstance(actor.get('actor_source_path'),str) or not actor['actor_source_path']
                    or not isinstance(actor.get('execution_identity_path'),str) or not actor['execution_identity_path']
                    or any(not valid_hash(actor.get(key)) for key in ('actor_source_sha256','execution_identity_sha256'))):
                raise RequestError('forced-message','teacher turn source binding is incomplete or has the wrong teacher actor')
        elif source.get('schema') == 'natlang.provider-teacher-turn-source/1':
            try:
                from .teacher_source_receipt import validate_provider_teacher_source
                validate_provider_teacher_source(source, forced['assistant'], opening, tools, forced.get('native_text_spans'),
                    source_opening=forced.get('source_opening'), native_text_bindings=forced.get('native_text_bindings'))
                for binding in forced.get('native_text_bindings') or []:
                    native = self.stored_native_state(binding['native_block_id'])
                    if native is None:
                        raise ValueError('provider teacher native encoder state is not in this checkpoint store')
                    block = native.block
                    source_capture = binding['source_capture']
                    source_tokens = [token for segment in source_capture['segments'] for token in segment['token_ids']]
                    payload_start, payload_stop = source_capture.get('payload_start'), source_capture.get('payload_stop')
                    if (hashlib.sha256(block.text.encode('utf-8')).hexdigest() != binding['body_sha256']
                            or native.id != binding['native_block_id']
                            or source_capture.get('policy') != self._native_block_identity(block)
                            or type(payload_start) is not int or type(payload_stop) is not int
                            or not 0 <= payload_start < payload_stop <= len(source_tokens)
                            or source_tokens[payload_start:payload_stop] != block.token_ids.tolist()
                            or payload_start != 1 or payload_stop != len(source_tokens)-1
                            or source_tokens[0] != self.role_tokens.produce_open
                            or source_tokens[-1] != self.role_tokens.produce_close):
                        raise ValueError('provider teacher native encoder state differs from its exact student capture')
            except (TypeError, ValueError) as error:
                raise RequestError('forced-message', str(error)) from error
        else:
            raise RequestError('forced-message','teacher turn source binding uses an unsupported provenance schema')
        if not isinstance(message,dict) or message.get('role')!='assistant':
            raise RequestError('forced-message','the replay target must be one assistant message')
        import copy,re
        target=copy.deepcopy(message);markers={}
        vocab=getattr(self.tokenizer,'get_vocab',lambda:{})()
        def marker_for(body):
            supplied=json.dumps({'target':target,'opening':opening,'tools':tools},ensure_ascii=False,sort_keys=True)
            special_ids=set(getattr(self.tokenizer,'all_special_ids',()))
            candidates=sorted(vocab.items(),key=lambda item:(item[1],item[0]))
            for token,token_id in candidates:
                if (not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9_]{2,}',token) or
                        token in self.specials or token_id in special_ids or token_id in self.stop_ids or
                        token in supplied or token in body or token in markers):continue
                from .segment_tokens import tokenize_ids
                ids=tokenize_ids(self.tokenizer,token,split_special_tokens=True)
                if ids==[token_id]:
                    markers[token]=body
                    return token
            raise RequestError('forced-message','could not allocate a collision-free exact teacher-span marker')
        spans=forced.get('native_text_spans')
        if not isinstance(spans,list):raise RequestError('forced-message','teacher native spans need explicit typed occurrence paths')
        seen_spans=set();parsed_arguments={}
        for span in spans:
            if (not isinstance(span,dict) or not isinstance(span.get('path'),list) or
                    not isinstance(span.get('marker'),str) or not span['marker'] or
                    not isinstance(span.get('text'),str) or not span['text']):
                raise RequestError('forced-message','teacher native span path, marker, or typed body is malformed')
            path=span['path'];marker=span['marker'];body=span['text']
            if marker in seen_spans or json.dumps(target,ensure_ascii=False).count(marker)!=1:
                raise RequestError('forced-message','teacher span marker is duplicate or ambiguous in its exact assistant target')
            seen_spans.add(marker)
            if path==['content']:
                value=target.get('content')
                if not isinstance(value,str) or value.count(marker)!=1:
                    raise RequestError('forced-message','teacher content span does not resolve to one exact typed occurrence')
                target['content']=value.replace(marker,marker_for(body),1)
                continue
            if len(path)<4 or path[0]!='tool_calls' or type(path[1]) is not int or path[2]!='arguments':
                raise RequestError('forced-message','teacher tool span must name an exact tool argument field')
            index=path[1];calls=target.get('tool_calls') or []
            if index<0 or index>=len(calls):raise RequestError('forced-message','teacher tool span call ordinal is outside the target')
            function=calls[index].get('function') or {};name=function.get('name')
            argument_path=path[3:]
            if not ((name=='eval' and argument_path and argument_path[0]=='code') or
                    (name=='return_result' and argument_path and argument_path[0]=='value')):
                raise RequestError('forced-message','typed teacher span is not at a supported eval-code or typed return-result occurrence')
            if index not in parsed_arguments:
                try:parsed_arguments[index]=json.loads(function.get('arguments'))
                except (TypeError,json.JSONDecodeError) as error:
                    raise RequestError('forced-message','teacher tool arguments are not exact structured JSON') from error
            value=parsed_arguments[index]
            for part in argument_path[:-1]:
                if isinstance(value,dict) and isinstance(part,str) and part in value:value=value[part]
                elif isinstance(value,list) and type(part) is int and 0<=part<len(value):value=value[part]
                else:raise RequestError('forced-message','teacher typed span path is missing in structured tool arguments')
            leaf=argument_path[-1]
            if isinstance(value,dict) and isinstance(leaf,str) and isinstance(value.get(leaf),str) and value[leaf].count(marker)==1:
                value[leaf]=value[leaf].replace(marker,marker_for(body),1)
            elif isinstance(value,list) and type(leaf) is int and 0<=leaf<len(value) and isinstance(value[leaf],str) and value[leaf].count(marker)==1:
                value[leaf]=value[leaf].replace(marker,marker_for(body),1)
            else:
                raise RequestError('forced-message','teacher tool span does not resolve to one exact typed string occurrence')
        for index,arguments in parsed_arguments.items():
            target['tool_calls'][index]['function']['arguments']=json.dumps(arguments,ensure_ascii=False,separators=(',',':'))
        from .chat import assistant_reply_segments,normalize_tool_call_arguments
        target=normalize_tool_call_arguments([target])[0][0]
        def apply(messages,generation):
            # Prefix comparison validates the assistant continuation, not a
            # serialized rendering of native KV. The actual prompt was already
            # rendered by render_messages into token/native-state segments.
            # Give template prefix comparison a stable textual stand-in for
            # each native reference so input-state parts never stringify as
            # Python dictionaries and perturb the assistant continuation.
            import copy
            prepared=copy.deepcopy(messages)
            def stand_in(value):
                if isinstance(value,list):return [stand_in(item) for item in value]
                if isinstance(value,dict):
                    if isinstance(value.get('role'),str) and isinstance(value.get('content'),list):
                        parts=[]
                        for part in value['content']:
                            if isinstance(part,dict) and part.get('type')=='native_state':
                                parts.append(f'[native state {part.get("id")}]')
                            elif isinstance(part,dict) and part.get('type')=='text' and isinstance(part.get('text'),str):
                                parts.append(part['text'])
                            else:
                                raise RequestError('forced-message','native-state prefix validation encountered an unsupported content part')
                        return {**{key:stand_in(item) for key,item in value.items() if key!='content'},
                            'content':''.join(parts)}
                    if value.get('type')=='native_state':
                        ident=value.get('id')
                        return {'type':'text','text':f'[native state {ident}]'}
                    return {key:stand_in(item) for key,item in value.items()}
                return value
            prepared=stand_in(prepared)
            # Provider-captured Natlang history uses OpenAI JSON-text tool
            # arguments. Chat-template renderers consume structured objects;
            # render_request performs this same normalization before prefix
            # validation and native prefill.
            from .chat import normalize_tool_call_arguments
            prepared=normalize_tool_call_arguments(prepared)[0]
            return self.tokenizer.apply_chat_template(prepared,tools=tools or None,
                tokenize=False,add_generation_prompt=generation,**(template_kwargs or {}))
        segments=assistant_reply_segments(apply,target,self.specials,opening=opening,
            call_format=getattr(self,"tool_call_format",None),tools=tools)
        if segments is None:raise RequestError('forced-message','assistant response does not continue this exact actual prompt')
        plan=[];found={marker:0 for marker in markers}
        from .segment_tokens import tokenize_ids
        def append_text(text,escaped):
            if text:
                plan.extend(tokenize_ids(self.tokenizer,text,split_special_tokens=True)
                    if escaped else self._template_tokens(text))
        for text,escaped in segments:
            cursor=0
            while cursor<len(text):
                positions=[(text.find(marker,cursor),marker,body) for marker,body in markers.items()
                    if text.find(marker,cursor)>=0]
                if not positions:
                    append_text(text[cursor:],escaped);break
                start,marker,body=min(positions,key=lambda item:item[0])
                append_text(text[cursor:start],escaped)
                body_ids=tokenize_ids(self.tokenizer,body,split_special_tokens=True)
                if not body_ids or any(token in self.stop_ids for token in body_ids):
                    raise RequestError('forced-message','native teacher text is empty or contains an exact model stop token')
                plan.extend([self.role_tokens.produce_open,*body_ids,self.role_tokens.produce_close])
                found[marker]+=1;cursor=start+len(marker)
        if any(count!=1 for count in found.values()):
            raise RequestError('forced-message','native teacher text marker does not resolve to one exact token aligned occurrence')
        return plan

    def _native_write_text_impl(self, text: str, *, value_type: str | None = None, context=None,
                                producer_kind: str | None = None):
        """Force supplied text through this model's producer transform at the end of its producing call and archive the
        state (``native_write_text``)."""
        if not getattr(self, "native_state_enabled", False):
            raise RequestError("neuralese-native-state-unavailable", "native text writes require shared-state serving")
        if not isinstance(text, str):
            raise RequestError("neuralese-native-state-text", "native text writes require text")
        return self.write_in_context(text, context, lambda prompt, segments, reply: self._native_capture_impl(
            prompt, reply, prompt_segments=segments, text=text, value_type=value_type, producer_kind=producer_kind))

    def write_in_context(self, text, context, capture):
        """``capture(prompt, segments, reply)`` of a text write at the end of its producing call (``write_context``). A
        producing call whose context with the text no longer fits this model's context (a call served elsewhere, a
        context filled to its end) writes the text in ``text_producer_messages``' call instead."""
        try:
            return capture(*self.write_context(text, context))
        except RequestError as error:
            if context is None or getattr(error, 'code', None) != 'context-length':
                raise
        return capture(*self.write_context(text, None))

    def native_init_body(self, messages, tools, placeholder: str, text: str, *, value_type: str | None = None, placeholder_occurrence: int | None = None, adapters=None, native_state_modes=None):
        return self._native_run(lambda: self._native_init_body_impl(messages, tools, placeholder, text,
            value_type=value_type, placeholder_occurrence=placeholder_occurrence, native_state_modes=native_state_modes), adapters)

    def init_body_plan(self, messages, tools, placeholder: str, text: str, *, placeholder_occurrence: int | None = None, native_state_modes=None):
        """(rendered call, index of the body's text segment, token ids before the body in that segment, the body's
        token ids, token ids after it) of a contextual body initialization: the call rendered with the body's text where
        its placeholder stands. Shared by the native engine and the SGLang front (`SglangEngine.native_init_body`)."""
        if not getattr(self, "native_state_enabled", False):
            raise RequestError("neuralese-native-state-unavailable", "native body initialization requires shared-state serving")
        if not isinstance(placeholder, str) or not placeholder.startswith("nzs1_") or not isinstance(text, str):
            raise RequestError("neuralese-native-state-text", "native body initialization needs a native placeholder and text")
        if self.stored_native_state(placeholder) is None:
            raise RequestError("neuralese-unknown-native-state", f"{placeholder} is not in this server's store; write it first")
        marker = f"\ue000NATIVE_BODY_{hashlib.sha256((placeholder + text).encode()).hexdigest()}\ue001"
        if placeholder_occurrence is not None and (type(placeholder_occurrence) is not int or placeholder_occurrence < 0):
            raise RequestError('neuralese-native-state-placeholder', 'placeholder_occurrence must be a nonnegative occurrence index')
        found = 0
        def replace(value):
            nonlocal found
            if isinstance(value, list):
                return [replace(item) for item in value]
            if isinstance(value, dict):
                if value.get("type") == "native_state" and value.get("id") == placeholder:
                    current = found
                    found += 1
                    return {"type": "text", "text": marker} if placeholder_occurrence is None or current == placeholder_occurrence else value
                return {key: replace(item) for key, item in value.items()}
            if isinstance(value, str):
                before = found
                try:
                    parsed = json.loads(value)
                except (TypeError, json.JSONDecodeError):
                    return value
                replaced = replace(parsed)
                return json.dumps(replaced, ensure_ascii=False, separators=(",", ":")) if found != before else value
            return value
        rendered = self.render_request(replace(messages), tools)
        self._validate_native_state_modes(native_state_modes, set(rendered.blocks))
        if (placeholder_occurrence is None and found != 1) or (placeholder_occurrence is not None and found <= placeholder_occurrence):
            raise RequestError("neuralese-native-state-placeholder", f"found {found} matching parts; pass placeholder_occurrence to select the exact body occurrence when its content ID is also imported")
        matches = [(index, segment) for index, segment in enumerate(rendered.segments)
                   if isinstance(segment, str) and segment.count(marker) == 1]
        if len(matches) != 1:
            raise RequestError("neuralese-native-state-text", "rendered body marker must occur exactly once in text")
        body_segment, source = matches[0]
        before, after = source.split(marker)
        from .chat import escape_specials
        escaped_body = escape_specials(text, self.specials, rendered.escape_nonce)
        left = self._template_tokens(before, rendered.escape_nonce)
        body = self._template_tokens(escaped_body, rendered.escape_nonce)
        right = self._template_tokens(after, rendered.escape_nonce)
        if self.prompt_positions(messages, tools) >= self.context:
            raise RequestError("context-length", "contextual native body source exceeds this model context")
        return rendered, body_segment, left, body, right

    def init_body_result(self, block, record, body, text, value_type, position_start, source_segments, source_imports,
                         payload_start, payload_stop):
        """The init-body endpoint's reply for a stored body capture (native engine and SGLang front alike)."""
        meta = record.meta()
        if value_type is not None:
            meta["type"] = value_type
        result = {"id": record.id, "native_state": meta}
        result["init"] = {"schema": "natlang.native-state-text-init/1", "tokens": len(body),
                          "exact": False, "aligned": True, "exact_transport": True, "contextual": True,
                          "source_position_start": position_start}
        result["gate"] = None
        result["source_capture"] = {"policy": self._native_block_identity(block), "segments": source_segments,
                                    "imports": source_imports,
                                    "payload_start": payload_start, "payload_stop": payload_stop}
        result["source_text_sha256"] = hashlib.sha256(text.encode("utf-8")).hexdigest()
        return result

    def _native_init_body_impl(self, messages, tools, placeholder: str, text: str, *, value_type: str | None = None, placeholder_occurrence: int | None = None, native_state_modes=None):
        """Capture supplied body tokens at their actual rendered causal position in a soft call."""
        rendered, body_segment, left, body, right = self.init_body_plan(
            messages, tools, placeholder, text, placeholder_occurrence=placeholder_occurrence,
            native_state_modes=native_state_modes)
        from ..model.shared_state import native_step
        cache = None
        captured = None
        source_segments = []
        source_imports = []
        source_logical_position = 0
        payload_start = None
        payload_stop = None
        def token_segment(ids, producing=False):
            nonlocal source_logical_position
            if ids:
                source_segments.append({"kind": "tokens", "token_ids": list(ids),
                                        "producing": [bool(producing)] * len(ids)})
                source_logical_position += len(ids)
        with torch.inference_mode():
            for index, segment in enumerate(rendered.segments):
                if isinstance(segment, int):
                    block_id = rendered.blocks[segment]
                    temp = Sequence(GenerationRequest(messages=[], rl_capture=True, native_state_modes=native_state_modes), Future(), cache=cache)
                    self._native_consume(temp, block_id,stop_gradient=bool(rendered.block_stop_gradients and rendered.block_stop_gradients[segment]),
                        source_occurrence=rendered.block_source_occurrences[segment] if rendered.block_source_occurrences else None)
                    cache = temp.cache
                    for part in temp.native_rl_prompt:
                        if part.get("kind") == "native_state":
                            count = len(self.store.get_native_state(part["id"]).block.token_ids)
                            source_segments.append({**part, "token_count": count})
                            source_logical_position += count
                        else:
                            source_segments.append(part)
                            source_logical_position += len(part["token_ids"])
                    source_imports.extend(temp.native_imports)
                elif index == body_segment:
                    if left:
                        cache = native_step(self.shared_model, torch.tensor([left], dtype=torch.long, device=self.device), cache)["cache"]
                        token_segment(left)
                    open_marker = [self.role_tokens.produce_open]
                    cache = native_step(self.shared_model, torch.tensor([open_marker], dtype=torch.long, device=self.device),
                                        cache)["cache"]
                    token_segment(open_marker)
                    payload_start = source_logical_position
                    captured = native_step(self.shared_model, torch.tensor([body], dtype=torch.long, device=self.device),
                                           cache, producing=True)
                    cache = captured["cache"]
                    token_segment(body, producing=True)
                    payload_stop = source_logical_position
                    close_marker = [self.role_tokens.produce_close]
                    cache = native_step(self.shared_model, torch.tensor([close_marker], dtype=torch.long, device=self.device),
                                        cache)["cache"]
                    token_segment(close_marker)
                    if right:
                        cache = native_step(self.shared_model, torch.tensor([right], dtype=torch.long, device=self.device), cache)["cache"]
                        token_segment(right)
                else:
                    ids = self._template_tokens(segment, rendered.escape_nonce)
                    if ids:
                        cache = native_step(self.shared_model, torch.tensor([ids], dtype=torch.long, device=self.device), cache)["cache"]
                        token_segment(ids)
        if captured is None:
            raise RequestError("neuralese-native-state-text", "rendered call did not contain the body span")
        block, record = self._native_store_capture(body, [captured], text=text)
        return self.init_body_result(block, record, body, text, value_type, captured["cache"].lengths[0] - len(body),
                                     source_segments, source_imports, payload_start, payload_stop)

    def _native_step_logits(self, output):
        return output['logits'] if 'logits' in output else self._native_logits(output['h_final'])

    def _native_round(self, sequences):
        # Exact adapter declarations and visual-presence mode define disjoint model executions so
        # text-only sequences never batch with or observe visual-gated LoRA.
        from ..common.hashing import canonical_json_sha256_hex
        groups = {}
        for seq in sequences:
            try:
                key = (
                    canonical_json_sha256_hex(seq.request.adapters),
                    bool(seq.has_vision_embeddings),
                    getattr(seq.request, "position_memory_scope", None),
                )
                groups.setdefault(key, []).append(seq)
            except Exception as error:
                self._fail(seq, error)
        for (_, visual_active, pm_scope), group in groups.items():
            try:
                def run_group(group=group, visual_active=visual_active, pm_scope=pm_scope):
                    with self._visual_lora_context(visual_active), self._position_memory_scope_context(pm_scope):
                        return self._native_round_group(group)

                self._native_run(run_group, group[0].request.adapters)
            except Exception as error:
                for seq in group:
                    if not seq.future.done(): self._native_protocol_fail(seq, error)

    def _native_round_group(self, sequences):
        from ..model.native_decode_batch import native_step_batch, validate_decode_cache
        pending = []
        for seq in sequences:
            step = self._native_sequence_step(seq)
            try:
                request = next(step)
                validate_decode_cache(self.backbone, request[1])
                pending.append((seq, step, request))
            except StopIteration:
                pass
            except Exception as error:
                step.close()
                if not (isinstance(error, torch.OutOfMemoryError) and self.admission_bounded and self._requeue(seq)):
                    self._native_protocol_fail(seq, error)
        if not pending: return
        # A speculative chain (several tokens of one sequence, _native_feed) runs as its own forward; the
        # single-token steps batch.
        chains = [entry for entry in pending if len(entry[2][0]) > 1]
        singles = [entry for entry in pending if len(entry[2][0]) == 1]
        outputs = {id(entry): self._native_forward(*entry[2][:2], producing=entry[2][2]) for entry in chains}
        if len(singles) == 1:
            _, _, (ids, cache, producing) = singles[0]
            outputs[id(singles[0])] = self._native_forward(ids, cache, producing=producing)
        elif singles:
            ids = torch.tensor([request[0] for _, _, request in singles], dtype=torch.long,
                               device=self.backbone.embedding_weight.device)
            batch = native_step_batch(self.shared_model, ids,
                [request[1] for _, _, request in singles],
                producing=[request[2] for _, _, request in singles])
            logits = self.shared_model.logits(torch.cat([out['h_final'][:, -1] for out in batch], dim=0))
            for index, (entry, output) in enumerate(zip(singles, batch)):
                output['logits'] = logits[index:index+1]
                outputs[id(entry)] = output
            self._native_batched_decode_rounds = getattr(self, '_native_batched_decode_rounds', 0) + 1
            self._native_batched_decode_tokens = getattr(self, '_native_batched_decode_tokens', 0) + len(singles)
        for (seq, step, _), output in ((entry[:3], outputs[id(entry)]) for entry in pending):
            try:
                step.send(output)
            except StopIteration:
                pass
            except Exception as error:
                self._native_protocol_fail(seq, error)
            else:
                step.close()
                self._fail(seq, RuntimeError('one native decode round yielded multiple model steps'))

    def _native_round_impl(self, sequences):
        """Independent cached reference for the same single-token state machine."""
        for seq in sequences:
            pm_scope = getattr(seq.request, "position_memory_scope", None)
            with self._visual_lora_context(bool(seq.has_vision_embeddings)), self._position_memory_scope_context(pm_scope):
                step = self._native_sequence_step(seq)
                try:
                    ids, cache, producing = next(step)
                    step.send(self._native_forward(ids, cache, producing=producing))
                except StopIteration:
                    pass
                finally:
                    step.close()

    def _native_sequence_step(self, seq):
        """Preserve per-request sampling, protocol, forced turns and capture."""
        if seq.request.cancelled:
            self._fail(seq, RequestError("cancelled", "the client went away"))
            return
        if seq.phase == "done":
            return
        try:
            if (capture_enabled(seq) and seq.native_rl_policy is not None
                    and self.execution_native_identity != seq.native_rl_policy):
                raise RequestError('neuralese-native-actor-changed',
                    'keep the exact adapter binding unchanged until this invocation finishes')
            if seq.phase == "prefill":
                self._native_prefill(seq)
                return
            if seq.native_forced_tokens and not seq.native_forced_replay:
                token = seq.native_forced_tokens.pop(0)
                if token in self.stop_ids:
                    self._finish(seq, 'stop')
                    return
                output = yield ([token], seq.cache, False)
                seq.cache, seq.logits = output['cache'], self._native_step_logits(output)
                seq.accumulate_position_memory(output)
                seq.generated_positions += 1
                self._native_decoded_tokens += 1
                self._native_record_input(seq, token,
                    producing=seq.native_capture_open and token not in (
                        self.role_tokens.produce_open, self.role_tokens.produce_close))
                seq.items.append(token)
                seq.native_item_positions.append(seq.native_own_position - 1)
                if not self._native_guide(seq):
                    self._emit(seq, token=token)
                return
            if seq.native_forced_replay and not seq.native_forced_tokens:
                if seq.native_capture_open:
                    raise RequestError('neuralese-native-state-open','forced teacher reply ended inside a producer span')
                self._finish(seq,'stop')
                return
            if seq.generated_positions >= seq.request.max_tokens:
                if seq.native_capture_open:
                    raise RequestError("neuralese-native-state-open", "generation ended inside a produce span")
                self._finish(seq, "length")
                return
            forced=seq.native_forced_replay
            pending, seq.native_spec = seq.native_spec, []
            seq.native_sample_top_k = None
            if not forced and (bans := role_bans(self.role_tokens)):
                # the draw's logits carry the role bans, so every sampler and receipt reads the banned law
                seq.logits = seq.logits.clone()
                seq.logits[..., sorted(bans)] = float('-inf')
            token, sampled_logp = ((seq.native_forced_tokens.pop(0),None) if forced else self._native_token(seq))
            top_k_receipt = None
            if seq.request.rl_top_k is not None and not forced and seq.request.temperature > 0:
                top_k_receipt, seq.native_sample_top_k = seq.native_sample_top_k, None
                if top_k_receipt is None:
                    # A sampler that did not record its distribution: the same normalized law over these logits.
                    from ..common.sampling import encode_top_k, masked_log_distribution
                    top_k_receipt = encode_top_k(masked_log_distribution(seq.logits[0], seq.request.temperature,
                        banned=self._native_bans(seq)), seq.request.rl_top_k)
            sample_index = len(seq.rl_samples)
            # The next-token query is the output position of the last own
            # input; imported KV slots do not contribute to this index.
            query_own_position = seq.native_own_position - 1
            terminal = token in self.stop_ids
            producing_input = seq.native_capture_open and token not in (
                self.role_tokens.produce_open, self.role_tokens.produce_close)
            if capture_enabled(seq) or seq.guide is not None:
                seq.rl_samples.append({"index": sample_index, "token_id": token, "logp": sampled_logp,
                                       **({'forced':True} if forced else {}),
                                       **({'top_k': top_k_receipt} if top_k_receipt is not None else {}),
                                       **({'banned_token_ids': self._native_bans(seq)}
                                          if seq.guide is not None or self._native_bans(seq) else {}),
                                       "input_role": "produce" if producing_input else "ordinary",
                                       "terminal": terminal,
                                       "query_own_position": query_own_position})
            if terminal:
                if seq.native_capture_open:
                    raise RequestError("neuralese-native-state-open", "generation stopped inside a produce span")
                self._finish(seq, "stop")
                return
            marker = self.role_tokens
            if token == marker.produce_close and not seq.native_capture_open:
                raise RequestError("neuralese-native-state-close", "generation emitted a produce end marker without an open span")
            if token in (marker.consume_open, marker.consume_close):
                raise RequestError("neuralese-native-state-consume-marker",
                                   "consume markers are inserted only around an imported native-state part")
            if seq.native_capture_open and token == marker.produce_close:
                seq.native_write_close_sample = sample_index
                output = yield ([token], seq.cache, False)
                seq.cache, seq.logits = output["cache"], self._native_step_logits(output)
                seq.accumulate_position_memory(output)
                seq.generated_positions += 1
                self._native_decoded_tokens += 1
                self._native_record_input(seq, token, producing=False, sample_index=sample_index)
                self._native_finish_block(seq)
                return
            producing = seq.native_capture_open and token != marker.produce_open
            if token == marker.produce_open:
                seq.native_write_start_own = seq.native_own_position
                seq.native_write_open_sample = sample_index
            output = yield from self._native_feed(seq, token, producing, pending)
            seq.cache, seq.logits = output["cache"], self._native_step_logits(output)
            seq.accumulate_position_memory(output)
            if not producing:
                self._native_apply_memory_token_reads(seq, output, token_id=token)
            seq.generated_positions += 1
            self._native_decoded_tokens += 1
            self._native_record_input(seq, token, producing=producing, sample_index=sample_index)
            if token == marker.produce_open:
                if seq.native_capture_open:
                    raise RequestError("neuralese-native-state-nested", "produce spans cannot nest")
                seq.native_capture_chunks = []
                seq.native_capture_ids = []
                seq.native_capture_open = True
                seq.native_write_start_sample = sample_index
            elif producing:
                seq.native_capture_chunks.append(output)
                seq.native_capture_ids.append(token)
            else:
                seq.items.append(token)
                seq.native_item_positions.append(seq.native_own_position - 1)
                if not self._native_guide(seq):
                    self._emit(seq, token=token)
        except Exception as error:  # one malformed sequence must not stop other requests
            self._native_protocol_fail(seq, error)

    def _native_spec_extend(self, seq, tokens):
        """Append fed tokens to the reply's drafting history and its 3-gram index (3-gram -> the position after it)."""
        history, index = seq.native_spec_history, seq.native_spec_index
        for token in tokens:
            history.append(int(token))
            if len(history) >= 3:
                index[tuple(history[-3:])] = len(history)

    def _native_drafts(self, seq, token):
        """Up to NATLANG_NATIVE_SPEC_DRAFT (default 4 = on; 0 opts out) tokens that followed the latest earlier occurrence of
        the last three tokens in the prompt or reply (prompt lookup), when the next forward may verify a chain: an
        ordinary sampled reply token, no guidance, forced text, open produce span or role marker, inference only, and a
        model whose every layer state can be cut back (truncate_step_cache)."""
        limit = getattr(self, 'native_spec_draft', None)
        if limit is None:
            import os
            limit = self.native_spec_draft = int(os.environ.get('NATLANG_NATIVE_SPEC_DRAFT', '4'))
            # the layer check only matters when drafting is on (an engine stub without a backbone drafts nothing)
            backbone = getattr(self, 'backbone', None)
            self.native_spec_layers_ok = limit > 0 and backbone is not None and not any(
                backbone.layer_types[index] == 'linear_attention' for index in range(backbone.num_layers))
        marker = self.role_tokens
        markers = {marker.produce_open, marker.produce_close, marker.consume_open, marker.consume_close}
        room = min(seq.request.max_tokens - seq.generated_positions - 1,
                   self.context - seq.cache.lengths[0] - 2) if seq.cache is not None else 0
        if (limit <= 0 or room <= 0 or not self.native_spec_layers_ok or torch.is_grad_enabled()
                or seq.guide is not None or seq.native_forced_replay or seq.native_forced_tokens
                or seq.native_capture_open or token in markers or token in self.stop_ids):
            return []
        history = seq.native_spec_history
        key = tuple(history[-2:] + [token]) if len(history) >= 2 else None
        start = seq.native_spec_index.get(key) if key is not None else None
        if start is None:
            return []
        drafts = []
        for draft in history[start:start + min(limit, room)]:
            if draft in markers:
                break
            drafts.append(draft)
        return drafts

    def _native_feed(self, seq, token, producing, pending):
        """Feed one drawn token (a generator step: it yields at most one model forward). A token that matches the next
        draft of a verified chain takes that chain's row (logits and cache after it) without a forward; otherwise the
        token goes forward with the drafts that follow it (_native_drafts), and the rows of the drafts wait for the
        next draws. The draws themselves stay one per token from seq.rng under the same law, so the reply's tokens and
        capture are the plain decode's (the rows differ from single-token forwards at the floating-point floor)."""
        from ..model.shared_state import adopt_step_cache, truncate_step_cache
        if pending and not producing and pending[0][0] == token:
            _, logits, cache = pending[0]
            seq.native_spec = pending[1:]
            self._native_spec_extend(seq, [token])
            return {'cache': adopt_step_cache(cache), 'logits': logits}
        drafts = [] if producing else self._native_drafts(seq, token)
        if not producing:
            self._native_spec_extend(seq, [token])
        if not drafts:
            return (yield ([token], seq.cache, producing))
        base = seq.cache
        output = yield ([token, *drafts], base, False)
        rows = self._native_run(lambda: self.shared_model.logits(output['h_final'][0]))
        caches = [truncate_step_cache(base, output, keep) for keep in range(1, len(drafts) + 2)]
        if any(cache is None for cache in caches):
            raise RuntimeError('speculative native decode needs layer states that can be cut back')
        seq.native_spec = [(draft, rows[i + 1:i + 2], caches[i + 1]) for i, draft in enumerate(drafts)]
        self._native_spec_drafted = getattr(self, '_native_spec_drafted', 0) + len(drafts)
        return {'cache': adopt_step_cache(caches[0]), 'logits': rows[0:1]}

    def _round(self, sequences):
        self._native_round(sequences)

    def _native_protocol_fail(self, seq, error):
        from .native_protocol import FAILURE_CODES,failure_descriptor
        if (not isinstance(error,RequestError) or error.code not in FAILURE_CODES
                or not seq.request.native_protocol_recovery or seq.native_rl_policy is None):
            return self._fail(seq,error)
        seq.native_protocol_failure=failure_descriptor(self,seq,error)
        seq.finish_reason='error';seq.phase='done'
        if not seq.future.done():
            response = self._native_response(seq)
            self._record_and_release_sequence_memory(seq)
            seq.future.set_result(response)

    def _fail(self, seq: Sequence, error: Exception):
        seq.phase = "done"
        self._record_and_release_sequence_memory(seq)
        self._detach_exception_frames(error)
        if not seq.future.done():
            seq.future.set_exception(error)

    def _finish(self, seq: Sequence, reason: str):
        if seq.guide is not None:
            from .native_guidance import flush
            flush(self, seq)
        if seq.request.on_delta is not None and seq.pending:
            seq.request.on_delta({"text": self.tokenizer.decode(seq.pending, skip_special_tokens=False)})
            seq.pending = []
        seq.finish_reason = reason
        seq.phase = "done"
        response = self._native_response(seq)
        self._record_and_release_sequence_memory(seq)
        if not seq.future.done():
            seq.future.set_result(response)

    def _emit(self, seq: Sequence, token: int):
        """Streaming: hand new output to the request's listener, if any."""
        if seq.guide is not None and not seq.native_guidance_flushing:
            return
        listener = seq.request.on_delta
        if listener is None:
            return
        text = self.tokenizer.decode(seq.pending + [token], skip_special_tokens=False)
        if "\ufffd" in text:  # an incomplete UTF-8 sequence; wait for the next token
            seq.pending.append(token)
            return
        seq.pending = []
        listener({"text": text})

    def _native_response(self, seq: Sequence) -> dict:
        sampled = seq.request.temperature > 0 and not seq.native_forced_replay
        if sampled and seq.request.top_p < 1 and seq.nucleus_applied != seq.request.top_p:
            raise RequestError('sampling-law-unsupported', f'this reply was not sampled with the requested top_p '
                               f'{seq.request.top_p} (applied: {seq.nucleus_applied or 1.0})')
        from .chat import arguments_text, build_message
        text, run, block_ids = [], [], []
        for item in seq.items:
            if hasattr(item, "block") and hasattr(item, "meta"):
                if run:
                    text.append(self.tokenizer.decode(run, skip_special_tokens=False))
                    run = []
                text.append(placeholder(len(block_ids)))
                block_ids.append(item.id)
            else:
                run.append(item)
        if run:
            text.append(self.tokenizer.decode(run, skip_special_tokens=False))
        message = build_message("".join(text), block_ids, call_prefix=seq.request.request_id,
                                tools=seq.request.tools)

        for call in message.get("tool_calls") or []:
            try:
                args = json.loads(call["function"]["arguments"])
                call["function"]["arguments"] = arguments_text(args)
            except (KeyError, json.JSONDecodeError):
                continue
        if seq.native_template_value_type is not None:
            for call in message.get('tool_calls') or []:
                try:
                    arguments = json.loads(call['function']['arguments'])
                    template = seq.request.template or {}
                    argument = template.get('argument') or 'value'
                    path = template.get('argument_path') or [argument]
                    value = arguments
                    for part in path:
                        value = value[part]
                    def mark_value(item):
                        if isinstance(item, list):
                            for nested in item: mark_value(nested)
                        elif isinstance(item, dict) and item.get('type') == 'native_state':
                            item['value_type'] = seq.native_template_value_type
                    mark_value(value)
                    call['function']['arguments'] = arguments_text(arguments)
                except (KeyError, TypeError, json.JSONDecodeError):
                    continue
        if seq.native_protocol_failure is not None:
            from .native_protocol import generated_tokens
            # No action from a malformed turn executes, including an earlier
            # parseable tool call. Exact original tokens remain in the receipt.
            message={'role':'assistant','content':self.tokenizer.decode(generated_tokens(seq),skip_special_tokens=False)}
        records = [item for item in seq.items if hasattr(item, "block") and hasattr(item, "meta")]
        native_state_meta = {"blocks": [record.meta() for record in records], "imports": seq.native_imports}
        if seq.native_imports:
            splice_modes = list(dict.fromkeys(str(imp.get("mode") or "") for imp in seq.native_imports))
            native_state_meta["native_state_splice_mode"] = (
                splice_modes[0] if len(splice_modes) == 1 else "mixed:" + ",".join(splice_modes)
            )
        response = {"id": seq.request.request_id, "object": "chat.completion", "created": int(time.time()),
                "model": self.model_name,
                "choices": [{"index": 0, "message": message, "finish_reason": seq.finish_reason}],
                "usage": {"prompt_tokens": seq.prompt_positions, "completion_tokens": seq.generated_positions,
                          "total_tokens": seq.prompt_positions + seq.generated_positions},
                "native_state": native_state_meta}
        if seq.guide is not None:
            response['x_natlang_guidance'] = {'rejections': seq.guide.rejections}
        if getattr(self, 'position_memory', None) is not None:
            response['x_natlang_position_memory'] = {
                'position_memory_active': True,
                'position_memory_hits': seq.resolved_position_memory_hits(),
                'position_memory_tokens': int(seq.position_memory_tokens),
                'memory_token_reads': int(seq.position_memory_token_reads),
                'ffn_lora_active': bool(self.position_memory.ffn_lora_active),
                'ffn_lora_rank': int(self.position_memory.ffn_lora_rank),
                'kv_editor_active': bool(getattr(self.position_memory, 'kv_editor_active', False)),
                'kv_prefix_tokens': int(getattr(self.position_memory, 'kv_prefix_tokens', 0) or 0),
                'control_projector_active': bool(getattr(self.position_memory, 'control_projector_active', False)),
            }
        elif (
            getattr(self, 'sglang_position_memory_active', False)
            and getattr(seq.request, 'position_memory', None) is not False
        ):
            sgl_info = getattr(self, 'sglang_position_memory_info', None)
            sgl_info = sgl_info if isinstance(sgl_info, dict) else {}
            response['x_natlang_position_memory'] = {
                'position_memory_active': True,
                'backend': 'sglang',
                'position_memory_hits': seq.resolved_position_memory_hits(),
                'position_memory_tokens': int(seq.position_memory_tokens),
                'memory_token_reads': int(seq.position_memory_token_reads),
                'ffn_lora_active': bool(sgl_info.get('ffn_lora_active', False)),
                'ffn_lora_rank': int(sgl_info.get('ffn_lora_rank', 0) or 0),
                'kv_editor_active': bool(sgl_info.get('kv_editor_active', False)),
                'kv_prefix_tokens': int(sgl_info.get('kv_prefix_tokens', 0) or 0),
                'control_projector_active': bool(sgl_info.get('control_projector_active', False)),
            }
        if seq.native_seed_honored is not None:
            # Beside the capture, not inside it: the replay validates the capture's sampling law key for key.
            response['x_natlang_sampling_seed'] = {'seed': seq.native_sampling_seed, 'honored': seq.native_seed_honored}
        if seq.request.rl_capture or seq.native_protocol_failure is not None:
            response["x_natlang_rl_capture"] = {"schema": ("natlang.native-teacher-forced-capture/1"
                    if seq.native_forced_replay else "natlang.native-structural-capture/1"
                    if seq.request.temperature <= 0 else "natlang.native-rl-sampling/3"
                    if seq.native_rl_adapter_binding else "natlang.native-rl-sampling/2"),
                "policy": dict(seq.native_rl_policy),
                **({'teacher_source_receipt':seq.native_forced_source} if seq.native_forced_source is not None else {}),
                **({'replay_prompt_sha256':seq.native_forced_replay_prompt_sha256} if seq.native_forced_replay_prompt_sha256 else {}),
                **({'adapter_binding': seq.native_rl_adapter_binding} if seq.native_rl_adapter_binding else {}),
                **({'privileged': seq.native_guidance_receipt} if seq.native_guidance_receipt is not None else {}),
                **({'guidance_policy': seq.request.guidance_policy} if seq.request.guidance_policy is not None else {}),
                **({'actor_export': dict(seq.native_actor_export)} if seq.native_actor_export else {}),
                **({'served_policy': dict(seq.native_served_policy)} if seq.native_served_policy else {}),
                "prompt": seq.native_rl_prompt, "samples": seq.rl_samples,
                "generated_inputs": seq.native_rl_inputs, "writes": seq.native_rl_writes,
                "finish_reason": seq.finish_reason,
                "sample_range_convention": "half-open",
                # A forced call (template): its opening up to the free argument is fed, not sampled (`generated_inputs`
                # with no sample index); the samples after it are the model's own, from its unconstrained distribution.
                **({'constrained': {'tool': seq.request.template.get('call'), 'argument': seq.request.template.get('argument', 'value'),
                                    'value': seq.request.template.get('value')}} if seq.request.template else {}),
                **({'behavior_top_k': behavior_top_k_declaration(seq.request.rl_top_k)}
                   if seq.request.rl_top_k is not None and seq.request.temperature > 0 and not seq.native_forced_replay else {}),
                # Under top-p the samples' logp is the untruncated post-temperature law and the draw came from its
                # nucleus (common.sampling): the law names both, and consumers of the normalized law refuse it.
                "sampling_law": {"temperature": seq.request.temperature, "seed": seq.native_sampling_seed,
                                 "guidance": seq.guide is not None, "probabilities": ("exact-forced-sequence"
                                     if seq.native_forced_replay else "greedy-argmax"
                                     if seq.request.temperature <= 0 else "post-temperature-untruncated"
                                     if seq.nucleus_applied is not None else "post-processing-normalized"),
                                 **({"top_p": seq.nucleus_applied} if sampled and seq.nucleus_applied is not None else {}),
                                 # every sample was drawn under this tool grammar's mask (common.tool_grammar)
                                 **({"tool_grammar": seq.tool_grammar_law} if seq.tool_grammar is not None else {})}}
        if seq.native_protocol_failure is not None:
            failure=seq.native_protocol_failure
            response['x_natlang_native_failure']=failure
            capture=response['x_natlang_rl_capture']
            capture['schema']=('natlang.native-structural-capture/2' if seq.request.temperature<=0
                               else 'natlang.native-rl-sampling/4')
            capture['protocol_failure']=failure
            response['usage']['completion_tokens']=len(seq.rl_samples)+sum(
                value.get('sample_index') is None for value in seq.native_rl_inputs)
            response['usage']['total_tokens']=response['usage']['prompt_tokens']+response['usage']['completion_tokens']
        session_renderer = getattr(self, 'session_renderer', None)
        if (
            session_renderer is not None
            and seq.request.session_id
            and seq.native_protocol_failure is None
            and seq.finish_reason == 'stop'
            and not seq.has_vision_embeddings
            and not seq.native_imports
            and not records
            and seq.items
            and all(isinstance(item, int) for item in seq.items)
        ):
            session_renderer.record_assistant_reply(
                seq.request.session_id,
                [int(t) for t in seq.items],
                assistant_message=message,
                close_turn=True,
            )
        return response
