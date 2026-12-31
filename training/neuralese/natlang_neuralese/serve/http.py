"""HTTP surface for native shared-state serving.

Supported operations are ordinary text chat over a native checkpoint, typed
native-state writes and imports, authenticated graph gradients, decision
scoring, optimizer steps, adapter creation, guidance, view, and native artifact
custody. The former projected-block routes and GradSession API are retired.
"""

from __future__ import annotations

import json
import os
import queue
import re
import sys
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .append_only_renderer import extract_session_id
from .chat import RequestError, arguments_text, extract_image_parts
from .engine import Engine, GenerationRequest
from .guidance import Settings
from .native_guidance import REASONING_END
from .store import NativeStateFile, NativeStateIdMismatch, decode_native_state, encode_native_state

_NATIVE_STATE = re.compile(r"^/v1/neuralese/native-states/(nzs1_[a-z2-7]+)(/meta|/pin|/unpin)?$")
_NATIVE_TENSOR = re.compile(r"^/v1/neuralese/native-tensor-artifacts/(nnt1_[a-z2-7]+)(/meta|/pin|/unpin)?$")
_BLOCK_ID = re.compile(r"^(?:nzs1_|nnt1_)[a-z2-7]+$")
OWNER_HEADER = "x-natlang-owner"

# A client that closed its connection: a broken write or read, answered by closing ours (no traceback, no error body).
_CLIENT_GONE = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)


def block_ids(value) -> set[str]:
    """Every block ID a JSON value names (as a whole string anywhere in it)."""
    if isinstance(value, str):
        return {value} if _BLOCK_ID.match(value) else set()
    if isinstance(value, dict):
        return set().union(*map(block_ids, value.values())) if value else set()
    if isinstance(value, (list, tuple)):
        return set().union(*map(block_ids, value)) if value else set()
    return set()

# What this server serves (spec/NEURALESE_PORT.md "Capabilities"), reported in /v1/neuralese/info. Clients choose
# paths by this list and fail a request that needs an unlisted capability before sending it
# (`neuralese-<capability>-unavailable`); this server serves every capability it lists.
NATIVE_CAPABILITIES = sorted([
    "chat", "chat.stream", "decide", "score", "grad", "grad.order2", "optim", "native.adapters", "native.capture", "adapters.create", "guidance", "guidance.check", "training-guidance", "native.text-write", "native.text-write.context", "native.init-body", "parts.value-type", "render", "store", "store.native-state", "store.native-tensor-artifact",
    "native.protocol-recovery", "store.owners", "template", "template.argument-path", "template.value-type", "view", "view.budget/1"])


def completion_limit(body: dict) -> int:
    """A chat completion's allowance (SERVER_HARMONIZATION #20, the fork's `engine::completion_limit`): `max_tokens`,
    else `max_completion_tokens`, absent or null 512. A non-negative integer is honoured as given; 0 generates nothing
    (empty reply, finish_reason "length"). Anything else is a 400 `bad-max-tokens`, not a silent default."""
    for key in ("max_tokens", "max_completion_tokens"):
        value = body.get(key)
        if value is None:
            continue
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise RequestError("bad-max-tokens", f"{key} must be a non-negative integer, got {json.dumps(value)}")
        return value
    return 512


def _grad_request(run):
    """Recorded-objective and derivative-program requests: a request that fails validation is a 400
    `neuralese-native-grad-invalid`, as for graph requests (native_grad.native_graph_gradient)."""
    try:
        return run()
    except RequestError:
        raise
    except (ValueError, KeyError, TypeError) as error:
        raise RequestError('neuralese-native-grad-invalid', str(error)) from error


def _inline_images_enabled() -> bool:
    return os.environ.get("NATLANG_INLINE_IMAGES", "1") != "0"


def make_handler(engine: Engine, *, compile_site_service=None, decision_head: dict | None = None,
                 request_gate=None):
    import threading

    grad_lock = threading.Lock()
    _GATED_POST_PATHS = frozenset({
        "/v1/chat/completions",
        "/v1/neuralese/decide",
        "/v1/natlang/score",
        "/v1/neuralese/decide_many",
        "/v1/neuralese/native-states/write-text",
        "/v1/neuralese/native-states/capture",
        "/v1/neuralese/native-states/init-body",
        "/v1/neuralese/view",
        "/v1/neuralese/grad",
        "/v1/neuralese/optim",
    })

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):  # quiet by default
            pass

        def handle_one_request(self):
            """Each request on a thread that ends with it, not on the connection's thread. torch's CPU allocator on
            aarch64 is mimalloc, whose heaps are per thread: an idle thread keeps the pages of the tensors it allocated
            (and those other threads freed) until it allocates again. A keep-alive connection's thread lives as long as
            its client, and native endpoints (state writes, imports, decisions, gradients, the store's PUT/GET) run on
            it, so a server with many open connections held up to connections x their largest request's tensors (the
            same growth as the SGLang front's worker pool, plans/neuralese/ENGINEERING_FINDINGS.md, 2026-11-16)."""
            failure = []

            def run():
                try:
                    BaseHTTPRequestHandler.handle_one_request(self)
                except BaseException as error:  # re-raised on the connection's thread, which socketserver reports
                    failure.append(error)
            thread = threading.Thread(target=run, name='natlang-http-request', daemon=True)
            thread.start()
            thread.join()
            if failure:
                raise failure[0]

        def _send_file(self, path, content_type: str):
            with open(path, "rb") as stream:
                self.send_response(200)
                self.send_header("content-type", content_type)
                self.send_header("content-length", str(os.fstat(stream.fileno()).st_size))
                self.end_headers()
                self.wfile.flush()
                self.connection.sendfile(stream)

        def _send(self, status: int, body: bytes, content_type: str = "application/json"):
            self.send_response(status)
            self.send_header("content-type", content_type)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        @property
        def _owner(self) -> str | None:
            return self.headers.get(OWNER_HEADER) or None

        def _hold(self, value):
            """The requesting owner holds every block the server names to it."""
            if self._owner is not None:
                ids = block_ids(value)
                if ids:
                    engine.store.hold(self._owner, ids)
            return value

        def _json(self, status: int, value):
            self._send(status, json.dumps(self._hold(value) if status < 400 else value).encode())

        def _error(self, status: int, code: str, detail: str):
            self._json(status, {"error": {"code": code, "message": detail}})

        def _body(self) -> bytes:
            return self.rfile.read(int(self.headers.get("content-length") or 0))

        def _guarded(self, handler):
            """Every failure answers the error envelope, for GET and PUT as for POST."""
            try:
                return handler()
            except RequestError as error:
                self._error(getattr(error, "status", 400), error.code, str(error))
            except _CLIENT_GONE:
                # The client hung up (a poller's timeout): nothing to answer, nothing to log. Printing two tracebacks per
                # dropped poll from hundreds of threads held the GIL and the log's lock and slowed the front further,
                # so more polls timed out (aei1 DGX collection stall, 2026-11-24).
                self.close_connection = True
            except Exception as error:  # noqa: BLE001
                traceback.print_exc()   # the client sees only the message; the log keeps where it failed
                self._error(500, "internal", f"{type(error).__name__}: {error}")

        def do_GET(self):
            return self._guarded(self._get)

        def _get(self):
            if self.path == "/metrics":
                body = ''.join(f'{name} {value}\n' for name, value in engine.progress_metrics().items())
                return self._send(200, body.encode(), "text/plain; version=0.0.4")
            if self.path in ("/health", "/v1/health"):
                payload = request_gate.health_payload() if request_gate is not None else {"status": "ok"}
                pm_health = None
                pm_health_fn = getattr(engine, "position_memory_health", None)
                if callable(pm_health_fn):
                    pm_health = pm_health_fn()
                else:
                    pm = getattr(engine, "position_memory", None)
                    if pm is not None:
                        pm_health = pm.health_payload()
                if isinstance(pm_health, dict) and pm_health.get("position_memory_active", True):
                    payload = {
                        **payload,
                        "position_memory_active": True,
                        "position_memory_hits": int(pm_health.get("position_memory_hits", 0) or 0),
                        "ffn_lora_active": bool(pm_health.get("ffn_lora_active", False)),
                        "position_memory": pm_health,
                    }
                session_renderer = getattr(engine, "session_renderer", None)
                if session_renderer is not None:
                    payload = {
                        **payload,
                        "append_only_renderer": session_renderer.stats(),
                    }
                return self._json(200, payload)
            if self.path == "/v1/natlang/compile-site/health":
                if compile_site_service is None:
                    return self._error(404, "not-found", self.path)
                return self._json(200, compile_site_service.health_payload())
            if self.path == "/v1/natlang/decision-head":
                if decision_head is None:
                    return self._error(404, "not-found", self.path)
                return self._json(200, decision_head)
            if self.path == "/v1/models":
                entry = {"id": engine.model_name, "object": "model"}
                ctx = getattr(engine, "context", None)
                if isinstance(ctx, int) and ctx > 0:
                    entry["max_model_len"] = ctx
                    entry["context_length"] = ctx
                return self._json(200, {"object": "list", "data": [entry]})
            if self.path == "/v1/neuralese/info":
                from ..data.prompt_rendering import prompt_rendering_identity
                prompt_identity = prompt_rendering_identity(engine.prompt_rendering)
                if hasattr(engine, "route_attestation"):
                    routes = engine.route_attestation()
                else:
                    # one engine serving its checkpoint on every route (no in-place updates)
                    route_entry = {"policy_sha256": engine.checkpoint_sha256, "version": None, "start": True}
                    routes = {name: dict(route_entry) for name in ("generation", "decision", "capture")}
                    routes["native_fallback"] = {**route_entry, "resident": True, "synchronized": True}
                    routes["lineage"] = dict(engine.native_identity)
                vision_bridge = getattr(engine, "vision_bridge", None)
                vision_bridge_loaded = vision_bridge is not None and _inline_images_enabled()
                vision_bridge_info = (
                    {"visual_lora_rank": int(getattr(vision_bridge, "visual_lora_rank", 0))}
                    if vision_bridge_loaded and hasattr(vision_bridge, "visual_lora_config")
                    else None
                )
                pm_health_fn = getattr(engine, "position_memory_health", None)
                if callable(pm_health_fn):
                    pm_info = pm_health_fn()
                else:
                    pm = getattr(engine, "position_memory", None)
                    pm_info = pm.health_payload() if pm is not None else None
                if isinstance(pm_info, dict) and not pm_info.get("position_memory_active", True):
                    pm_info = None
                inkling_steering = getattr(engine, "inkling_steering", None) or (
                    getattr(compile_site_service, "inkling_steering", None) if compile_site_service is not None else None
                )
                inkling_info = inkling_steering.health_payload() if inkling_steering is not None else None
                session_renderer = getattr(engine, "session_renderer", None)
                return self._json(200, {"dialects": [engine.dialect], "width": engine.width,
                                        "dtype": getattr(engine, "native_dtype", None) or str(engine.backbone.embedding_weight.dtype).replace("torch.", ""),
                                        "store": {"owners": True, "persistent": engine.store.directory is not None},
                                        "max_block_length": engine.max_block, "context": engine.context,
                                        "grad": True, "grad_order": 2, "stream": True,
                                        "native.images": bool(vision_bridge_loaded),
                                        **({"vision_bridge": vision_bridge_info} if vision_bridge_info is not None else {}),
                                        **({"position_memory": pm_info} if pm_info is not None else {}),
                                        **({"append_only_renderer": session_renderer.stats()} if session_renderer is not None else {}),
                                        **({"inkling_steering": inkling_info} if inkling_info is not None else {}),
                                        "native_state": {"enabled": True, "format": 'neuralese.native-state/1',
                                                              "consumption_modes": ["exact-native-state",
                                                                                     "same-base-adapter-state",
                                                                                     "best-effort-text-retokenization",
                                                                                     "in-context-text"],
                                                              "architecture": engine.model_config.get("architecture"),
                                                              "checkpoint_sha256": engine.checkpoint_sha256,
                                                              "tokenizer_fingerprint": engine.model_config.get("tokenizer_fingerprint"),
                                                              "embedding_weight_sha256": engine.embedding_weight_sha256,
                                                              "role_marker_ids": list(engine.role_tokens.ids)},
                                        "server": "reference",
                                        "routes": routes,
                                        **({"rl_policy_binding": engine.rl_policy_binding}
                                           if getattr(engine, "rl_policy_binding", None) else {}),
                                        **({"sglang_adapter_slots": int(getattr(engine, "sglang_adapter_slots", 0)),
                                            "sglang_adapter_rank": int(getattr(engine, "sglang_adapter_rank", 0))}
                                           if getattr(engine, "sglang_url", None) or hasattr(engine, "sglang_adapter_slots")
                                           else {}),
                                        "prompt_rendering": engine.prompt_rendering,
                                        "prompt_rendering_identity_sha256": prompt_identity["identity_sha256"],
                                        "serving_config": getattr(engine, "serving_config", None),
                                        "serving_config_identity_sha256": (getattr(engine, "serving_config", None) or {}).get("identity_sha256"),
                                        "capabilities": [c for c in NATIVE_CAPABILITIES
                                                         if c != "store.owners" or hasattr(engine.store, "hold")]
                                                        + (["native.images"] if vision_bridge_loaded else [])
                                                        + (["native.position-memory"] if pm_info is not None else [])
                                                        + (["native.position-memory.ffn-hyperlora"]
                                                           if pm_info is not None and pm_info.get("ffn_lora_active")
                                                           else [])
                                                        + (["native.position-memory.kv-editor"]
                                                           if pm_info is not None and pm_info.get("kv_editor_active")
                                                           else [])
                                                        + (["native.position-memory.control-projector"]
                                                           if pm_info is not None and pm_info.get("control_projector_active")
                                                           else [])
                                                        + (["native.position-memory.lattice"]
                                                           if pm_info is not None and pm_info.get("lattice_memory_active")
                                                           else [])
                                                        + (["native.position-memory.mtr"]
                                                           if pm_info is not None and pm_info.get("memory_token_reader_active")
                                                           else [])
                                                        + (["native.append-only"] if session_renderer is not None else [])
                                                        + (["compiler.compile-site"] if compile_site_service is not None else [])
                                                        + (["decision.head"] if decision_head is not None else []),
                                        **({"compile_site": compile_site_service.health_payload()}
                                           if compile_site_service is not None else {}),
                                        **({"decision_head": decision_head}
                                           if decision_head is not None else {})})
            native = _NATIVE_STATE.match(self.path)
            if native and native.group(2) in (None, "/meta"):
                try:
                    record = engine.stored_native_state(native.group(1))
                except ValueError as error:
                    return self._error(409, "neuralese-native-state-kind", str(error))
                if record is None:
                    return self._error(404, "neuralese-unknown-native-state", native.group(1))
                if native.group(2) == "/meta":
                    return self._json(200, record.meta())
                self._hold(record.id)
                if isinstance(record, NativeStateFile):   # the stored file is the wire encoding: sent as it is
                    return self._send_file(record.path, "application/octet-stream")
                return self._send(200, encode_native_state(record.block), "application/octet-stream")
            tensor = _NATIVE_TENSOR.match(self.path)
            if tensor and tensor.group(2) in (None, "/meta"):
                try:
                    record = engine.store.get_native_tensor_artifact(tensor.group(1))
                except ValueError as error:
                    return self._error(409, "neuralese-native-artifact-kind", str(error))
                if record is None:
                    return self._error(404, "neuralese-unknown-native-artifact", tensor.group(1))
                if tensor.group(2) == "/meta":
                    return self._json(200, record.meta())
                from ..model.native_artifact import encode_native_tensor_artifact
                self._hold(record.id)
                return self._send(200, encode_native_tensor_artifact(record.artifact), "application/octet-stream")
            self._error(404, "not-found", self.path)

        def _method_not_allowed(self):
            self._error(405, "method-not-allowed", self.command)

        do_DELETE = do_PATCH = do_HEAD = do_OPTIONS = _method_not_allowed

        def __getattr__(self, name: str):
            # Any other method (BaseHTTPRequestHandler looks up `do_<METHOD>`) answers 405 as well, not Python's 501.
            if name.startswith("do_"):
                return self._method_not_allowed
            raise AttributeError(name)

        def _object(self) -> dict:
            """The JSON object body; anything else is 400 `bad-json`, as the fork answers."""
            body = json.loads(self._body() or b"{}")
            if not isinstance(body, dict):
                raise json.JSONDecodeError("request body is not a JSON object", "", 0)
            return body

        def do_PUT(self):
            return self._guarded(self._put)

        def _put(self):
            native = _NATIVE_STATE.match(self.path)
            if native and native.group(2) is None:
                return self._put_native_state(native.group(1))
            tensor = _NATIVE_TENSOR.match(self.path)
            if tensor and tensor.group(2) is None:
                return self._put_native_tensor_artifact(tensor.group(1))
            return self._error(404, "not-found", self.path)

        def _put_native_state(self, expected_id):
            if getattr(engine.store, "directory", None) is not None:
                return self._put_native_state_file(expected_id)
            try:
                block, actual_id = decode_native_state(self._body())
            except ValueError as error:
                return self._error(400, "neuralese-bad-native-state", str(error))
            if actual_id != expected_id:
                return self._error(400, "neuralese-id-mismatch", f"content hashes to {actual_id}")
            try:
                stored = engine.store.put_native_state(block, self._owner)
            except ValueError as error:  # a failed derivation check or a content collision with a stored state
                return self._error(400, "neuralese-bad-native-state", str(error))
            return self._json(201, stored.meta())

        def _put_native_state_file(self, expected_id):
            """A file store adopts the body as a file: streamed to disk, verified from the file, renamed in."""
            incoming = engine.store.directory / "incoming"
            incoming.mkdir(exist_ok=True)
            path = incoming / f"{uuid.uuid4().hex}.safetensors"
            try:
                remaining = int(self.headers.get("content-length") or 0)
                with open(path, "wb") as stream:
                    while remaining:
                        chunk = self.rfile.read(min(remaining, 8 << 20))
                        if not chunk:
                            break
                        stream.write(chunk)
                        remaining -= len(chunk)
                try:
                    stored = engine.store.adopt_native_state_file(path, self._owner, expected_id=expected_id)
                except NativeStateIdMismatch as error:
                    return self._error(400, "neuralese-id-mismatch", str(error))
                except ValueError as error:  # malformed, a failed derivation check or a content collision
                    return self._error(400, "neuralese-bad-native-state", str(error))
                return self._json(201, stored.meta())
            finally:
                path.unlink(missing_ok=True)

        def _put_native_tensor_artifact(self, expected_id):
            from ..model.native_artifact import decode_native_tensor_artifact
            try:
                artifact, actual_id = decode_native_tensor_artifact(self._body())
            except ValueError as error:
                return self._error(400, "neuralese-bad-native-artifact", str(error))
            if actual_id != expected_id:
                return self._error(400, "neuralese-id-mismatch", f"content hashes to {actual_id}")
            try:
                stored = engine.store.put_native_tensor_artifact(artifact, self._owner)
            except (ValueError, TypeError) as error:  # a failed gradient-origin check or a content collision
                return self._error(400, "neuralese-bad-native-artifact", str(error))
            return self._json(201, stored.meta())

        def do_POST(self):
            gate_token = None
            if request_gate is not None and self.path in _GATED_POST_PATHS:
                gate_token = request_gate.try_enter()
                if gate_token is None:
                    payload = json.dumps({
                        "busy": "training",
                        "error": {
                            "code": "busy-training",
                            "message": "TPU learner is actively training; retry after step completes",
                        },
                    }).encode()
                    self.send_response(503)
                    self.send_header("content-type", "application/json")
                    self.send_header("retry-after", "5")
                    self.send_header("content-length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                    return
            try:
                self._do_post_body(gate_token)
            finally:
                if gate_token is not None:
                    request_gate.leave(gate_token)

        def _do_post_body(self, gate_token=None):
            try:
                if self.path == "/v1/neuralese/native-states/write-text":
                    body = self._object()
                    # the producing call the text is written at the end of (Engine.write_context); none: its own frame
                    context = {key: body[key] for key in ("messages", "tools", "prompt_token_ids", "prompt_segments",
                                                          "reply_token_ids", "chat_template_kwargs") if key in body}
                    raw_producer = body.get("producer")
                    req_producer_kind = body.get("producer_kind") or (
                        raw_producer.get("kind") if isinstance(raw_producer, dict) else None
                    )
                    if req_producer_kind not in ("text", "span", "capture"):
                        req_producer_kind = None
                    return self._json(201, engine.native_write_text(
                        body.get("text"),
                        value_type=body.get("type"),
                        adapters=body.get('adapters'),
                        context=context or None,
                        producer_kind=req_producer_kind,
                    ))
                if self.path == "/v1/neuralese/native-states/capture":
                    body = self._object()
                    return self._json(201, engine.native_capture(body.get("prompt_token_ids"), body.get("reply_token_ids"),
                                                                 prompt_segments=body.get("prompt_segments"),
                                                                 select=body.get("select"), value_type=body.get("type"), adapters=body.get('adapters')))
                if self.path == "/v1/neuralese/native-states/init-body":
                    body = self._object()
                    return self._json(201, engine.native_init_body(body.get("messages") or [], body.get("tools"),
                        body.get("placeholder"), body.get("text"), value_type=body.get("type"),
                        placeholder_occurrence=body.get("placeholder_occurrence"), adapters=body.get('adapters'), native_state_modes=body.get('native_state_modes')))
                if self.path == "/v1/chat/completions":
                    return self._chat(self._object(), gate_token=gate_token)
                if self.path == "/v1/neuralese/rebind-policy":
                    if not hasattr(engine, "rebind_in_place"):
                        return self._error(400, "unsupported", "only the SGLang actor takes in-place policy updates")
                    body = self._object()
                    return self._json(200, engine.rebind_in_place(
                        body.get("policy_id"), body.get("weights_sha256"), body.get("version"),
                        export_dir=body.get("export_dir"), weights_path=body.get("weights_path"),
                        checkpoint_path=body.get("checkpoint_path"), tensor_identity=body.get("tensor_identity")))
                if self.path == "/v1/neuralese/sentinel":
                    # the in-place update's measured check (grpo.WeightSync): one token sequence scored on SGLang and,
                    # when resident, the native engine
                    if not hasattr(engine, "sentinel"):
                        return self._error(400, "unsupported", "only the SGLang actor takes in-place policy updates")
                    body = self._object()
                    return self._json(200, engine.sentinel(body.get("token_ids") or [],
                                                           load_native=bool(body.get("load_native"))))
                if self.path == "/v1/neuralese/collect":
                    referenced = self._object().get("referenced")
                    if referenced is None:
                        referenced = []
                    if not isinstance(referenced, list) or not all(isinstance(i, str) for i in referenced):
                        return self._error(400, "bad-json", "referenced must be a list of block IDs")
                    referenced = set(referenced)
                    return self._send(200, json.dumps({"removed": engine.store.collect(referenced, self._owner)}).encode())
                if self.path == "/v1/neuralese/grad":
                    body = self._object()
                    from .native_grad import native_graph_gradient, native_recorded_gradient
                    from .native_derivative import execute_derivative_program
                    with grad_lock:
                        if 'native_recorded_objective' in body:
                            return self._json(200, _grad_request(lambda: native_recorded_gradient(
                                engine, body['native_recorded_objective'], self._owner)))
                        if body.get('schema') == 'natlang.native-recorded-objective-request/1':
                            return self._json(200, _grad_request(lambda: native_recorded_gradient(engine, body, self._owner)))
                        if body.get('schema') == 'natlang.native-derivative-program/1':
                            return self._json(200, _grad_request(lambda: execute_derivative_program(engine, body, self._owner)))
                        if isinstance(body.get('native_derivative_program'), dict):
                            return self._json(200, _grad_request(lambda: execute_derivative_program(
                                engine, body['native_derivative_program'], self._owner)))
                        return self._json(200, native_graph_gradient(engine, body, self._owner))
                if self.path == "/v1/neuralese/decide":
                    body = self._object()
                    self._check_image_parts(body.get("messages") or [])
                    from .native_learning import decide_native
                    return self._json(200, decide_native(engine, body))
                if self.path in ("/v1/natlang/score", "/v1/neuralese/decide_many"):
                    body = self._object()
                    for item in body.get("items") or []:
                        if isinstance(item, dict):
                            self._check_image_parts(item.get("messages") or [])
                    from .native_learning import decide_many_native
                    return self._json(200, decide_many_native(engine, body))
                if self.path == "/v1/natlang/compile-site/reload-kb":
                    if compile_site_service is None:
                        return self._error(404, "not-found", self.path)
                    return self._json(200, compile_site_service.reload_kb())
                if self.path in ("/v1/compiler/support/record", "/v1/natlang/compile-site/support/record"):
                    if compile_site_service is None:
                        return self._error(404, "not-found", self.path)
                    body = self._object()
                    from ..compiler.t3_server import record_verified_support_from_body
                    try:
                        return self._json(200, record_verified_support_from_body(compile_site_service, body))
                    except ValueError as error:
                        raise RequestError("natlang-compiler-support-invalid", str(error)) from error
                if self.path in ("/v1/compiler/support/query", "/v1/natlang/compile-site/support/query"):
                    if compile_site_service is None:
                        return self._error(404, "not-found", self.path)
                    body = self._object()
                    from ..compiler.t3_server import query_support_from_body
                    try:
                        return self._json(200, query_support_from_body(compile_site_service, body))
                    except ValueError as error:
                        raise RequestError("natlang-compiler-support-invalid", str(error)) from error
                if self.path == "/v1/natlang/compile-site/outcome":
                    if compile_site_service is None:
                        return self._error(404, "not-found", self.path)
                    body = self._object()
                    from ..compiler.t3_server import record_delayed_outcome_from_body
                    try:
                        return self._json(200, record_delayed_outcome_from_body(compile_site_service, body))
                    except ValueError as error:
                        raise RequestError("natlang-compile-site-outcome-invalid", str(error)) from error
                if self.path == "/v1/natlang/compile-site":
                    if compile_site_service is None:
                        return self._error(404, "not-found", self.path)
                    body = self._object()
                    from ..compiler.t3_server import compile_site_from_body
                    try:
                        return self._json(200, compile_site_from_body(compile_site_service, body, owner=self._owner))
                    except ValueError as error:
                        raise RequestError("natlang-compile-site-invalid", str(error)) from error
                if self.path == "/v1/neuralese/optim":
                    body = self._object()
                    from .native_optim import native_optimizer_step
                    with grad_lock:
                        return self._json(200, native_optimizer_step(engine, body, self._owner))
                if self.path == "/v1/neuralese/adapters":
                    body = self._object()
                    with grad_lock, engine.native_execution_lock:
                        from ..model.native_adapters import create_adapter
                        try:
                            return self._json(201, create_adapter(engine, body, self._owner).meta())
                        except (ValueError, TypeError, RuntimeError) as error:
                            raise RequestError('neuralese-native-adapter-invalid', str(error)) from error
                if self.path == "/v1/neuralese/view":
                    from ..view import INSTRUCTIONS, REPLY_TOKENS, PART_MARGIN, TEMPLATE, TOOLS, ViewBudget, ViewBudgetExhausted, view_site, write_view

                    body = self._object()
                    try:
                        budget = ViewBudget(body['budget']) if 'budget' in body else None
                    except ValueError as error:
                        raise RequestError('neuralese-view-budget', str(error)) from error

                    class ViewModelFailure(Exception):
                        pass
                    source_turns = []
                    def write(messages):
                        # The template write of view's body: the reply forced to return_result, its value written.
                        limit = engine.max_block + REPLY_TOKENS
                        if budget is not None:
                            limit = budget.begin(limit)
                        request = GenerationRequest(messages=messages, tools=TOOLS, template=dict(TEMPLATE),
                                                    max_tokens=limit,
                                                    temperature=1.0, rl_capture=True,
                                                    native_protocol_recovery=body.get('x_natlang_native_protocol_recovery') is True,
                                                    native_store_owner=self._owner)
                        response = engine.submit(request).result()
                        receipt = response.get("x_natlang_rl_capture")
                        source_turns.append({"messages": messages, "tools": TOOLS, "template": dict(TEMPLATE),
                                             "response": response})
                        if budget is not None:
                            budget.finish(response, limit)
                        if not isinstance(receipt, dict) or receipt.get("schema") not in {"natlang.native-rl-sampling/2", "natlang.native-rl-sampling/3", "natlang.native-rl-sampling/4"}:
                            if budget is not None:
                                raise ValueError('native view must retain its actual template sampling receipt')
                            raise RequestError("neuralese-view-source", "native view must retain its actual template sampling receipt")
                        if response.get("x_natlang_native_failure") is not None:
                            raise ViewModelFailure()
                        blocks = (response.get("native_state") or {}).get("blocks") or []
                        if not blocks:
                            if budget is not None and budget.max_tokens is not None and budget.tokens >= budget.max_tokens:
                                raise ViewBudgetExhausted()
                            if budget is not None:
                                raise ValueError('a view write produced no block')
                            raise RequestError("neuralese-view", "a view write produced no block")
                        return blocks[0]["id"]

                    instructions = body.get("instructions") or None
                    system = body.get("system") or INSTRUCTIONS
                    reserve = engine.max_block + REPLY_TOKENS + PART_MARGIN
                    available = engine.context - engine.prompt_positions(view_site(system, "", instructions), TOOLS) - reserve
                    requested = body.get("window")
                    if requested is not None and (type(requested) is not int or requested <= 0):
                        raise RequestError("neuralese-view-window", "view window must be a positive token count")
                    if available < 1:
                        raise RequestError("context-length", "view site and output reserve do not fit this model context")
                    window = min(available, requested) if requested is not None else available
                    fits = lambda messages: engine.prompt_positions(messages, TOOLS) + reserve < engine.context
                    try:
                        block, parts = write_view(write, system, body.get("value") or "", instructions, engine.tokenizer,
                                                  window, fits=fits)
                    except ViewModelFailure:
                        return self._json(200, {'x_natlang_native_failure':source_turns[-1]['response']['x_natlang_native_failure'],
                            'source_turns':source_turns,'window':window, **({'budget_usage': budget.usage()} if budget else {})})
                    except ViewBudgetExhausted:
                        return self._json(200, {'budget_exhausted': True, 'budget_usage': budget.usage(),
                                                'source_turns': source_turns, 'window': window})
                    except Exception as error:
                        if budget is None:
                            raise
                        known = len(source_turns) == budget.requests and all(
                            type((turn['response'].get('usage') or {}).get('completion_tokens')) is int and
                            turn['response']['usage']['completion_tokens'] >= 0 for turn in source_turns)
                        return self._json(200, {'budget_error': str(error), 'source_turns': source_turns, 'window': window,
                                                **({'budget_usage': budget.usage()} if known else {})})
                    record = engine.stored_native_state(block)
                    return self._json(201, {**record.meta(), "parts": parts, "window": window,
                                           "source_turns": source_turns, **({'budget_usage': budget.usage()} if budget else {})})
                if self.path == "/v1/neuralese/guidance/check":
                    from .guidance import Guide

                    body = self._object()
                    g = body.get("guidance") or {}
                    guide = Guide(Settings(tools=g.get("tools") or None, repeat=int(g.get("repeat", 3)),
                                           syntax=bool(g.get("syntax", True)), run=int(g.get("run", 4)),
                                           call_format="xml" if getattr(engine, "tool_call_format", None) == "xml" else "pythonic"))
                    reply = body.get("reply") or ""
                    for end in range(1, len(reply) + 1):
                        verdict = guide.check(reply[:end])
                        if verdict:
                            return self._json(201, {"reason": verdict[0], "offset": verdict[1], "end": end})
                    return self._json(201, {"reason": None})
                if self.path == "/v1/neuralese/render":
                    from .chat import split_escaped

                    body = self._object()
                    rendered = engine.render_request(body.get("messages") or [], body.get("tools"),
                        template_kwargs=engine.template_kwargs(body.get("chat_template_kwargs")))
                    prompt = "".join("<block>" if isinstance(segment, int) else
                                     "<image>" if isinstance(segment, tuple) and segment[:1] == ("image",) else
                                     "".join(run for run, _ in split_escaped(segment, rendered.escape_nonce))
                                     for segment in rendered.segments)
                    return self._json(201, {"prompt": prompt})
                native = _NATIVE_STATE.match(self.path)
                tensor = _NATIVE_TENSOR.match(self.path)
                pin_match = native or tensor
                if pin_match and pin_match.group(2) in ("/pin", "/unpin"):
                    if pin_match.group(2) == "/pin":
                        try:
                            engine.store.pin(pin_match.group(1), self._owner)
                        except KeyError:
                            return self._error(404, "neuralese-unknown-native-state" if native else
                                               "neuralese-unknown-native-artifact", pin_match.group(1))
                    else:
                        engine.store.unpin(pin_match.group(1), self._owner)
                    return self._json(200, {"ok": True})
                self._error(404, "not-found", self.path)
            except RequestError as error:
                self._error(getattr(error, "status", 400), error.code, str(error))
            except json.JSONDecodeError as error:
                self._error(400, "bad-json", str(error))
            except Exception as error:  # noqa: BLE001 - every failure answers the error envelope, as the fork's
                traceback.print_exc()
                self._error(500, "internal", f"{type(error).__name__}: {error}")

        def _check_image_parts(self, messages):
            image_parts = extract_image_parts(messages)
            if image_parts and (not _inline_images_enabled() or getattr(engine, "vision_bridge", None) is None):
                raise RequestError(
                    "native-images-unavailable",
                    "inline image_url parts require a loaded vision_bridge on this native server; "
                    "start the server with a vision bridge or opt out with NATLANG_INLINE_IMAGES=0",
                    status=501,
                )
            return image_parts

        def _chat(self, body: dict, *, gate_token=None):
            retired_fields = {'x_natlang_forced', 'neuralese_temperature', 'neuralese_max_length',
                              'neuralese_length', 'neuralese_passes'}
            supplied = retired_fields.intersection(body)
            if supplied:
                raise RequestError('unsupported-request-field',
                    'remove retired projected-write fields: ' + ', '.join(sorted(supplied)))
            scoring = []
            if 'prompt_logprobs' in body and body.get('prompt_logprobs') is not None and body.get('prompt_logprobs') is not False:
                scoring.append('prompt_logprobs')
            if body.get('continue_final_message'):
                scoring.append('continue_final_message')
            if body.get('add_generation_prompt') is False:
                scoring.append('add_generation_prompt')
            if scoring:
                # these ask for a prompt's scores, not a reply: generating one instead would answer another question
                raise RequestError('unsupported-request-field', ', '.join(scoring) + ' score a prompt: chat completions '
                                   'only generate here; score continuations with POST /v1/natlang/score')
            if 'x_natlang_native_protocol_recovery' in body and type(body['x_natlang_native_protocol_recovery']) is not bool:
                raise RequestError('bad-request', 'x_natlang_native_protocol_recovery must be boolean')
            if 'x_natlang_forced_message' in body and (not isinstance(body['x_natlang_forced_message'],dict)
                    or body.get('x_natlang_native_recording') is not True):
                raise RequestError('bad-request','x_natlang_forced_message requires a bound teacher turn and native structural recording')
            # Captured sampled rollouts record the sampler's top-k log-probs by default (score-centered RL);
            # x_natlang_rl_top_k: 0 opts out.
            from ..common.sampling import MAX_BEHAVIOR_TOP_K, DEFAULT_BEHAVIOR_TOP_K
            rl_top_k=body.get('x_natlang_rl_top_k',
                              DEFAULT_BEHAVIOR_TOP_K if body.get('x_natlang_rl_capture') is True else None)
            if rl_top_k == 0 and type(rl_top_k) is int:
                rl_top_k = None
            if rl_top_k is not None:
                if type(rl_top_k) is not int or not 1 <= rl_top_k <= MAX_BEHAVIOR_TOP_K:
                    raise RequestError('bad-request', f'x_natlang_rl_top_k must be 0 or an integer in [1, {MAX_BEHAVIOR_TOP_K}]')
                if body.get('x_natlang_rl_capture') is not True:
                    raise RequestError('bad-request', 'x_natlang_rl_top_k records sampler top-k log-probs inside x_natlang_rl_capture; request both')
            from ..common.sampling import check_top_p
            try:
                top_p = check_top_p(body.get('top_p'))
            except ValueError as error:
                raise RequestError('bad-request', str(error)) from error
            if top_p < 1 and rl_top_k is not None:
                raise RequestError('bad-request', 'x_natlang_rl_top_k receipts describe the untruncated sampler; '
                                   'with top_p < 1 send x_natlang_rl_top_k: 0')
            privileged_context=body.get('x_natlang_privileged_context')
            if privileged_context is not None and body.get('x_natlang_rl_capture') is not True:
                raise RequestError('bad-request', 'x_natlang_privileged_context renders captured training guidance; '
                                   'request x_natlang_rl_capture too')
            guidance_policy=body.get('x_natlang_guidance_policy')
            if guidance_policy is not None and (not isinstance(guidance_policy, dict)
                    or set(guidance_policy) != {'function', 'sha256'}
                    or guidance_policy['function'] not in ('writeGuidance', 'writeHint', 'selectGuidanceFacts')
                    or not isinstance(guidance_policy['sha256'], str) or body.get('x_natlang_rl_capture') is not True):
                raise RequestError('bad-request', 'x_natlang_guidance_policy is {function: writeGuidance|writeHint|'
                                   'selectGuidanceFacts, sha256} alongside x_natlang_rl_capture')
            tool_grammar = body.get('x_natlang_tool_grammar', True)
            if type(tool_grammar) is not bool:
                raise RequestError('bad-request', 'x_natlang_tool_grammar must be a boolean')
            from ..common.tool_grammar import parse_response_format
            try:
                response_format = parse_response_format(body.get('response_format'))
            except ValueError as error:
                code = 'unsupported-request-field' if 'unsupported' in str(error) else 'bad-request'
                raise RequestError(code, str(error)) from error
            allow_foreign_raw_splice = body.get('x_natlang_allow_foreign_raw_splice', False)
            if type(allow_foreign_raw_splice) is not bool:
                raise RequestError('bad-request', 'x_natlang_allow_foreign_raw_splice must be a boolean')
            require_raw_state_splice = body.get('x_natlang_require_raw_state_splice', False)
            if type(require_raw_state_splice) is not bool:
                raise RequestError('bad-request', 'x_natlang_require_raw_state_splice must be a boolean')
            position_memory_override = body.get('x_natlang_position_memory')
            if position_memory_override is not None and type(position_memory_override) is not bool:
                raise RequestError('bad-request', 'x_natlang_position_memory must be a boolean')
            position_memory_scope = body.get('x_natlang_position_memory_scope')
            if position_memory_scope is not None:
                if isinstance(position_memory_scope, str):
                    position_memory_scope = position_memory_scope.strip() or None
                elif isinstance(position_memory_scope, list) and all(isinstance(s, str) and s.strip() for s in position_memory_scope):
                    position_memory_scope = ','.join(s.strip() for s in position_memory_scope) or None
                else:
                    raise RequestError('bad-request', 'x_natlang_position_memory_scope must be a non-empty string or list of strings')
            messages = body.get("messages") or []
            image_parts = self._check_image_parts(messages)
            session_id = extract_session_id(self.headers, body)
            request = GenerationRequest(
                messages=messages, tools=body.get("tools"), tool_grammar=tool_grammar,
                response_format=response_format,
                chat_template_kwargs=engine.template_kwargs(body.get('chat_template_kwargs')),
                images=image_parts or None,
                session_id=session_id,
                position_memory=position_memory_override,
                position_memory_scope=position_memory_scope,
                max_tokens=completion_limit(body),
                temperature=float(body.get("temperature") or 0.0), top_p=top_p, seed=body.get("seed"),
                template=body.get("neuralese_template"),
                forced_message=body.get('x_natlang_forced_message'),
                native_protocol_recovery=body.get('x_natlang_native_protocol_recovery') is True,
                native_store_owner=self._owner,
                rl_capture=bool(body.get('x_natlang_rl_capture', False) or body.get('x_natlang_native_recording', False)),
                rl_top_k=rl_top_k,
                privileged_context=privileged_context, guidance_policy=guidance_policy,
                native_recording=bool(body.get('x_natlang_native_recording', False)),
                native_state_modes=body.get('x_natlang_native_state_modes'),
                allow_foreign_raw_splice=allow_foreign_raw_splice,
                require_raw_state_splice=require_raw_state_splice,
                # Resolve this exact binding in Engine._native_run. Passing
                # even an empty list is meaningful: HTTP has already applied
                # the declared policy/defaults and must not inherit local
                # native_default_adapters a second time.
                adapters=body.get('x_natlang_adapters'),
                guidance=Settings.of(body.get("guidance", getattr(engine, "default_guidance", None)), body.get("tools"),
                                     body.get("tool_choice"), getattr(engine, "tool_call_format", None)))
            if request_gate is not None and gate_token is not None:
                request_gate.register_request(gate_token, request)
            if body.get("stream"):
                return self._stream(request)
            try:
                response = engine.submit(request).result()
            except RequestError as error:
                return self._error(getattr(error, "status", 400), error.code, str(error))
            self._json(200, response)

        def _chunk(self, data: bytes):
            self.wfile.write(f"{len(data):x}\r\n".encode() + data + b"\r\n")
            self.wfile.flush()

        def _event(self, value):
            self._chunk(b"data: " + (value if isinstance(value, bytes) else json.dumps(self._hold(value)).encode()) + b"\n\n")

        def _client_gone(self) -> bool:
            """Whether the client closed its connection (readable with nothing to read): a streamed reply checks this
            while it has nothing to send, as the fork's sink.is_writable()."""
            import select
            import socket

            try:
                readable, _, _ = select.select([self.connection], [], [], 0)
                return bool(readable) and self.connection.recv(1, socket.MSG_PEEK) == b""
            except OSError:
                return True

        def _stream(self, request: GenerationRequest):
            """A streamed chat completion. A client that leaves (a failed write, or a closed connection while the
            stream has nothing to send) cancels the request: the engine drops it at its next round."""
            try:
                self._stream_events(request)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                request.cancelled = True
                self.close_connection = True

        def _stream_events(self, request: GenerationRequest):
            deltas: queue.Queue = queue.Queue()
            request.on_delta = deltas.put
            future = engine.submit(request)
            future.add_done_callback(lambda _: deltas.put(None))
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.send_header("cache-control", "no-cache")
            self.send_header("transfer-encoding", "chunked")
            self.end_headers()
            created = int(time.time())

            def chunk(delta, finish=None, extra=None):
                value = {"id": request.request_id, "object": "chat.completion.chunk", "created": created,
                         "model": engine.model_name,
                         "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
                value.update(extra or {})
                return value

            self._event(chunk({"role": "assistant"}))
            # Text streams as content deltas until a tool call opens; the call markup is held back and the parsed
            # calls arrive as `tool_calls` deltas at the end (OpenAI streaming), so clients that only read deltas see
            # the same message as a non-streaming request.
            # Call markup is LFM2's Pythonic `<|tool_call_start|>` or `<tool_call>` (Qwen/Mellum JSON, LFM3/Qwen3.5 XML;
            # chat.build_message parses both forms after the stream ends).
            markers, streamed, pending, in_call = ("<|tool_call_start|>", "<tool_call>"), "", "", False
            # A reply whose generation prompt opened reasoning (`<think>`, native_guidance.announce_reasoning) streams
            # it as `reasoning_content` up to its closing tag, which is dropped, as the managed server streams it.
            # Guided replies split it in the engine (native_guidance.stream_reasoning) and send `reasoning` items.
            thinking, thought = False, ""

            def reasoning(text):
                if text:
                    self._event(chunk({"reasoning_content": text}))

            def content_text(text):
                nonlocal pending, in_call, streamed
                pending += text
                at = min((i for i in (pending.find(m) for m in markers) if i >= 0), default=-1)
                if at >= 0:
                    out, pending, in_call = pending[:at], "", True
                else:
                    keep = max((n for m in markers for n in range(1, len(m)) if pending.endswith(m[:n])), default=0)
                    out, pending = pending[:len(pending) - keep], pending[len(pending) - keep:]
                if out:
                    streamed += out
                    self._event(chunk({"content": out}))

            while True:
                try:
                    item = deltas.get(timeout=0.25)
                except queue.Empty:
                    if self._client_gone():
                        raise BrokenPipeError("the client went away")
                    continue
                if item is None:
                    if thinking:
                        reasoning(thought)  # the reply ended inside its reasoning
                    break
                if in_call:
                    continue
                if "reasoning_open" in item:
                    thinking = True
                elif "reasoning" in item:  # a guided reply's open reasoning (native_guidance.stream_reasoning)
                    reasoning(item["reasoning"])
                elif "text" in item and thinking:
                    thought += item["text"]
                    at = thought.find(REASONING_END)
                    if at >= 0:
                        reasoning(thought[:at])
                        rest, thinking, thought = thought[at + len(REASONING_END):], False, ""
                        if rest:
                            content_text(rest)
                    else:
                        keep = max((n for n in range(1, len(REASONING_END)) if thought.endswith(REASONING_END[:n])), default=0)
                        reasoning(thought[:len(thought) - keep])
                        thought = thought[len(thought) - keep:]
                elif "text" in item:
                    content_text(item["text"])
                else:
                    if thinking:
                        reasoning(thought)
                        thought = ""
                    block = item["native_state"]
                    self._event(chunk({"content": [{"type": "native_state", "id": block["id"]}]},
                                      extra={"native_state": {"block": block}}))
            try:
                response = future.result()
                choice = response["choices"][0]
                message = choice["message"]
                content = message.get("content")
                if isinstance(content, str) and content.startswith(streamed) and len(content) > len(streamed):
                    self._event(chunk({"content": content[len(streamed):]}))
                elif isinstance(content, str) and streamed and content.startswith(streamed.strip()) and len(content) > len(streamed.strip()) and streamed.strip():
                    self._event(chunk({"content": content[len(streamed.strip()):]}))
                elif not in_call and pending:
                    self._event(chunk({"content": pending}))
                calls = message.get("tool_calls") or []
                if calls:
                    self._event(chunk({"tool_calls": [{"index": i, "id": c["id"], "type": "function",
                                                       "function": {"name": c["function"]["name"],
                                                                    "arguments": c["function"]["arguments"] if isinstance(
                                                                        c["function"]["arguments"], str) else arguments_text(
                                                                        c["function"]["arguments"])}}
                                                      for i, c in enumerate(calls)]}))
                extra = {"x_natlang_message": message, "usage": response["usage"]}
                if 'x_natlang_native_failure' in response:
                    extra['x_natlang_native_failure']=response['x_natlang_native_failure']
                if "native_state" in response:
                    extra["native_state"] = response["native_state"]
                self._event(chunk({}, choice["finish_reason"], {**extra,
                                                                **({'x_natlang_rl_capture': response['x_natlang_rl_capture']}
                                                                   if 'x_natlang_rl_capture' in response else {}),
                                                                **({"x_natlang_guidance": response["x_natlang_guidance"]}
                                                                   if "x_natlang_guidance" in response else {}),
                                                                **({"x_natlang_position_memory": response["x_natlang_position_memory"]}
                                                                   if "x_natlang_position_memory" in response else {})}))
            except RequestError as error:
                self._event({"error": {"code": error.code, "message": str(error)}})
            except Exception as error:  # noqa: BLE001 - reported to the client, as every unexpected failure
                traceback.print_exc()
                self._event({"error": {"code": "internal", "message": f"{type(error).__name__}: {error}"}})
            self._event(b"[DONE]")
            self._chunk(b"")

    return Handler


class _Server(ThreadingHTTPServer):
    # The socketserver default backlog (5) resets connections when an RL collector opens more concurrent requests.
    request_queue_size = 1024
    daemon_threads = True

    def handle_error(self, request, client_address):
        """A connection its client closed is no server error: socketserver's default prints its traceback (see
        ``_guarded``); every other failure is still reported."""
        if isinstance(sys.exc_info()[1], _CLIENT_GONE):
            return
        super().handle_error(request, client_address)


def serve(engine: Engine, host: str = "127.0.0.1", port: int = 0, *, compile_site_service=None,
          decision_head: dict | None = None, request_gate=None) -> ThreadingHTTPServer:
    # two sockets per stream (the client's and, on the SGLang front, its backend request): not the unit's soft 1024
    from ..common.open_files import raise_open_files_limit
    raise_open_files_limit()
    return _Server((host, port), make_handler(engine, compile_site_service=compile_site_service,
                                              decision_head=decision_head, request_gate=request_gate))
