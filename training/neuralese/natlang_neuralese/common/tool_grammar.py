"""Tool-call grammar: the declared tool schemas as a decoding constraint, one law for every engine that captures training
samples, and its exact replay in the learner (docs/ENGINE_PARITY.md "Result schemas: tuples", DECISIONS 2026-11-23
"constrained decoding with an exact learner law").

The managed llama-server and the page constrain a tool call's arguments with the declared JSON schema (llama.cpp's
autoparser grammar, triggered at `<tool_call>`). The Python native engine and the SGLang actor apply the same constraint
with one grammar built here: an xgrammar structural tag (`tool_call_law`) in which free text runs unconstrained until a
`<tool_call>` opens, the function name must be a declared tool, and its parameters follow that tool's schema in the
backbone's call format (`serve.chat.TOOL_CALL_FORMATS`: LFM3 / Qwen3.5 `xml`, Qwen3 `json`; the `pythonic` LFM2 form has
no grammar).

A grammar mask applied before sampling changes the law a token is drawn from: the engines record the masked,
renormalized log-probability. The learner must score the same law, so a capture declares it in
`sampling_law.tool_grammar` (`tool_call_law`: the structural tag itself, its sha256, the compiler and the tokenizer
identity the mask was computed over) and every sampled token of that reply was drawn under it. The mask at a position
is a function of the grammar and the reply tokens before it, so the learner recomputes it exactly (`replay_masks`) from
the reply's own tokens (`prefix`: tokens fed before the first sample, e.g. a templated call's opening) and applies it to
the policy, reference and behaviour-ratio log-probabilities (`train.lfm3_fast.HeadMask`).

`NATLANG_TOOL_GRAMMAR=0` on a serving front opts out: replies are then unconstrained and record no grammar.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
from functools import lru_cache

import numpy as np

SCHEMA = 'natlang.tool-grammar/1'
COMPILER = 'xgrammar'
ENV = 'NATLANG_TOOL_GRAMMAR'
FORMATS = ('xml', 'json')
TRIGGER = '<tool_call>'
THINK_TAGS = ('<think>', '</think>')
_WHITESPACE_PATTERN = r'[ \t\r\n]*'


def enabled() -> bool:
    """The serving default: constrain tool calls unless `NATLANG_TOOL_GRAMMAR` is 0/false/off, or the compiler is not
    installed (a serving host without xgrammar serves unconstrained and says so once, rather than failing requests)."""
    if os.environ.get(ENV, '1').strip().lower() in ('0', 'false', 'off', 'no'):
        return False
    return available()


_AVAILABLE = []


def available() -> bool:
    if not _AVAILABLE:
        try:
            import xgrammar  # noqa: F401
            _AVAILABLE.append(True)
        except ImportError as error:
            import sys
            print(json.dumps({'event': 'tool_grammar_unavailable', 'error': str(error)}), file=sys.stderr, flush=True)
            _AVAILABLE.append(False)
    return _AVAILABLE[0]


def compiler_version() -> str:
    import importlib.metadata
    return f'{COMPILER}=={importlib.metadata.version(COMPILER)}'


def _canonical(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def _functions(tools):
    """(name, parameters schema) of each OpenAI-style function tool, in order; a tool without parameters takes an empty
    object."""
    out = []
    for tool in tools or ():
        fn = tool.get('function', tool) if isinstance(tool, dict) else None
        if not isinstance(fn, dict) or not isinstance(fn.get('name'), str) or not fn['name']:
            continue
        parameters = fn.get('parameters')
        if not isinstance(parameters, dict) or not parameters:
            parameters = {'type': 'object', 'properties': {}}
        out.append((fn['name'], parameters))
    return out


_NONEMPTY_XML_REASON_PATTERN = r'[ \t\r\n]*[^ \t\r\n][\s\S]*'
# xgrammar's json_schema compiler compiles `minLength: 1` as `[^"\\\r\n]{1,}`, rejecting valid JSON escapes (`\"`, `\n`).
# In JSON call format, match non-empty JSON strings (including standard escapes) explicitly via a structural_tag regex.
_NONEMPTY_JSON_STRING_PATTERN = r'"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))+"'


def _enforce_xml_nonempty_reason(branch: dict) -> dict:
    props = branch.get('properties')
    if not isinstance(props, dict) or not isinstance(props.get('reason'), dict):
        return branch
    reason = props['reason']
    if isinstance(reason.get('minLength'), int) and reason['minLength'] >= 1 and 'pattern' not in reason:
        updated_props = dict(props)
        updated_props['reason'] = {**reason, 'pattern': _NONEMPTY_XML_REASON_PATTERN}
        return {**branch, 'properties': updated_props}
    return branch


def _xml_factored_return_result_content(success_branch: dict, stop_branch: dict) -> dict | None:
    """Factor the shared `<parameter=status>\\n` prefix out of `return_result` in `qwen_xml` mode.

    xgrammar's `GrammarMatcher` token bitmask drops later `anyOf`/`or` branches when two `qwen_xml`
    object schemas share the `<parameter=status>\\n` prefix (allowing only `"success"` and rejecting
    `"blocked"`/`"failed"` at the status token). Factoring `<parameter=status>\\n` before `or`
    branches cleanly on `"success"` vs `"blocked"|"failed"` and constrains the remaining parameters
    under each branch's own schema."""
    succ_props = success_branch.get('properties')
    stop_props = stop_branch.get('properties')
    if not isinstance(succ_props, dict) or not isinstance(stop_props, dict):
        return None
    stop_status = stop_props.get('status')
    if not isinstance(stop_status, dict):
        return None
    if isinstance(stop_status.get('enum'), list) and all(isinstance(v, str) for v in stop_status['enum']):
        stop_statuses = stop_status['enum']
    elif isinstance(stop_status.get('const'), str):
        stop_statuses = [stop_status['const']]
    else:
        return None
    if not stop_statuses or 'reason' not in stop_props or not isinstance(stop_props['reason'], dict):
        return None
    succ_rest_props = {k: v for k, v in succ_props.items() if k != 'status'}
    succ_rest_req = [k for k in (success_branch.get('required') or []) if k != 'status']
    succ_rest_schema = {
        'type': 'object',
        'properties': succ_rest_props,
        'required': succ_rest_req,
        'additionalProperties': False,
    }
    stop_reason = dict(stop_props['reason'])
    if isinstance(stop_reason.get('minLength'), int) and stop_reason['minLength'] >= 1 and 'pattern' not in stop_reason:
        stop_reason['pattern'] = _NONEMPTY_XML_REASON_PATTERN
    stop_rest_schema = {
        'type': 'object',
        'properties': {'reason': stop_reason},
        'required': ['reason'],
        'additionalProperties': False,
    }
    stop_status_pattern = '|'.join(stop_statuses)
    return {
        'type': 'sequence',
        'elements': [
            {'type': 'const_string', 'value': '<parameter=status>\n'},
            {
                'type': 'or',
                'elements': [
                    {
                        'type': 'sequence',
                        'elements': [
                            {'type': 'const_string', 'value': 'success\n</parameter>\n'},
                            {'type': 'json_schema', 'json_schema': succ_rest_schema, 'style': 'qwen_xml'},
                        ],
                    },
                    {
                        'type': 'sequence',
                        'elements': [
                            {'type': 'regex', 'pattern': stop_status_pattern},
                            {'type': 'const_string', 'value': '\n</parameter>\n'},
                            {'type': 'json_schema', 'json_schema': stop_rest_schema, 'style': 'qwen_xml'},
                        ],
                    },
                ],
            },
        ],
    }


def _json_factored_return_result_content(success_branch: dict, stop_branch: dict) -> dict | None:
    """Factor `{"status": ` before `or` in JSON call format so `xgrammar.GrammarMatcher` branches cleanly on
    `"success"` vs `"blocked"|"failed"` AND supports full JSON string escapes in non-empty `reason`."""
    succ_props = success_branch.get('properties')
    stop_props = stop_branch.get('properties')
    if not isinstance(succ_props, dict) or not isinstance(stop_props, dict):
        return None
    stop_status = stop_props.get('status')
    if not isinstance(stop_status, dict):
        return None
    if isinstance(stop_status.get('enum'), list) and all(isinstance(v, str) for v in stop_status['enum']):
        stop_statuses = stop_status['enum']
    elif isinstance(stop_status.get('const'), str):
        stop_statuses = [stop_status['const']]
    else:
        return None
    if not stop_statuses or 'value' not in succ_props:
        return None
    ws = _WHITESPACE_PATTERN
    succ_req = set(success_branch.get('required') or [])
    value_req = 'value' in succ_req
    value_el = {'type': 'json_schema', 'json_schema': succ_props['value'], 'style': 'json'}
    has_succ_reason = isinstance(succ_props.get('reason'), dict)
    reason_opt_el = {
        'type': 'optional',
        'content': {
            'type': 'sequence',
            'elements': [
                {'type': 'regex', 'pattern': rf'{ws},{ws}"reason"{ws}:{ws}'},
                {'type': 'json_schema', 'json_schema': succ_props['reason'], 'style': 'json'},
            ],
        },
    } if has_succ_reason else None
    value_pair = {
        'type': 'sequence',
        'elements': [
            {'type': 'regex', 'pattern': rf'{ws},{ws}"value"{ws}:{ws}'},
            value_el,
        ],
    }
    succ_tail = [value_pair if value_req else {'type': 'optional', 'content': value_pair}]
    if reason_opt_el is not None:
        succ_tail.append(reason_opt_el)
    succ_tail.append({'type': 'regex', 'pattern': rf'{ws}\}}'})
    stop_alt = '|'.join(json.dumps(s, ensure_ascii=False) for s in stop_statuses)
    return {
        'type': 'sequence',
        'elements': [
            {'type': 'regex', 'pattern': rf'\{{{ws}"status"{ws}:{ws}'},
            {
                'type': 'or',
                'elements': [
                    {
                        'type': 'sequence',
                        'elements': [
                            {'type': 'const_string', 'value': '"success"'},
                            *succ_tail,
                        ],
                    },
                    {
                        'type': 'regex',
                        'pattern': rf'(?:{stop_alt}){ws},{ws}"reason"{ws}:{ws}{_NONEMPTY_JSON_STRING_PATTERN}{ws}\}}',
                    },
                ],
            },
        ],
    }


def _return_result_content(parameters: dict, call_format: str, *, can_stage: bool) -> dict:
    """Build the structural_tag `content` for `return_result`, enforcing conditional status semantics:
    - `status` in (`"blocked"`, `"failed"`): require non-empty `reason` and forbid `value`.
    - `status == "success"`: require `value` unless staging (`eval`/`python`) is offered and `value` is optional."""
    style = 'qwen_xml' if call_format == 'xml' else 'json'
    normalized = _return_result_parameters(parameters, call_format, can_stage=can_stage)
    branches = normalized.get('anyOf') if isinstance(normalized.get('anyOf'), list) else (
        normalized.get('oneOf') if isinstance(normalized.get('oneOf'), list) else None)
    if branches and len(branches) == 2 and all(isinstance(b, dict) for b in branches):
        first, second = branches
        factored = (_xml_factored_return_result_content(first, second)
                    if call_format == 'xml'
                    else _json_factored_return_result_content(first, second))
        if factored is not None:
            return factored
    return {'type': 'json_schema', 'json_schema': normalized, 'style': style}


def _return_result_parameters(parameters: dict, call_format: str, *, can_stage: bool) -> dict:
    """Normalize `return_result` parameters into a conditional `anyOf` schema across serving engines."""
    if isinstance(parameters.get('anyOf'), list):
        if call_format != 'xml':
            return parameters
        branches = [
            _enforce_xml_nonempty_reason(branch) if isinstance(branch, dict) else branch
            for branch in parameters['anyOf']
        ]
        return {**parameters, 'anyOf': branches}
    if isinstance(parameters.get('oneOf'), list):
        if call_format != 'xml':
            return parameters
        branches = [
            _enforce_xml_nonempty_reason(branch) if isinstance(branch, dict) else branch
            for branch in parameters['oneOf']
        ]
        return {**parameters, 'oneOf': branches}
    props = parameters.get('properties')
    if not isinstance(props, dict):
        return parameters
    status_schema = props.get('status')
    if not isinstance(status_schema, dict) or 'value' not in props:
        return parameters
    enum = status_schema.get('enum')
    if not isinstance(enum, list):
        return parameters
    non_success = [s for s in enum if s in ('blocked', 'failed')]
    if not non_success or 'success' not in enum:
        return parameters
    raw_required = parameters.get('required')
    required_set = set(raw_required) if isinstance(raw_required, list) else set()
    value_required = ('value' in required_set) or not can_stage
    reason_base = dict(props['reason']) if isinstance(props.get('reason'), dict) else {'type': 'string'}
    reason_nonempty = {**reason_base, 'type': 'string', 'minLength': max(1, int(reason_base.get('minLength', 1)))}
    if call_format == 'xml' and 'pattern' not in reason_nonempty:
        reason_nonempty['pattern'] = _NONEMPTY_XML_REASON_PATTERN
    success_props = {'status': {'type': 'string', 'const': 'success'}, 'value': props['value']}
    if isinstance(props.get('reason'), dict):
        success_props['reason'] = props['reason']
    success_branch = {
        'type': 'object',
        'properties': success_props,
        'required': ['status', 'value'] if value_required else ['status'],
        'additionalProperties': False,
    }
    stop_branch = {
        'type': 'object',
        'properties': {
            'status': {'type': 'string', 'enum': non_success},
            'reason': reason_nonempty,
        },
        'required': ['status', 'reason'],
        'additionalProperties': False,
    }
    return {**parameters, 'anyOf': [success_branch, stop_branch]}


def structural_tag(tools, call_format):
    """The xgrammar structural tag of a reply that may call `tools` in `call_format`, or None (no tools, or a format
    without a grammar). Free text is unconstrained; a `<tool_call>` must name a declared tool and give its arguments
    under its schema; any number of calls (llama.cpp's parallel tool calls)."""
    if call_format not in FORMATS:
        return None
    functions = _functions(tools)
    if not functions:
        return None
    can_stage = any(name in ('eval', 'python') for name, _ in functions)
    tags = []
    for name, parameters in functions:
        content = (_return_result_content(parameters, call_format, can_stage=can_stage)
                   if name == 'return_result'
                   else {'type': 'json_schema', 'json_schema': parameters,
                         'style': 'qwen_xml' if call_format == 'xml' else 'json'})
        if call_format == 'xml':
            # `<tool_call>\n<function=NAME>\n<parameter=KEY>\nVALUE\n</parameter>\n...</function>\n</tool_call>`
            # (serve.chat.TOOL_CALL_FORMATS; xgrammar's `qwen_xml` style: a string value verbatim, any other JSON)
            tags.append({'type': 'tag', 'begin': f'{TRIGGER}\n<function={name}>\n',
                         'content': content,
                         'end': '</function>\n</tool_call>'})
        else:
            # `<tool_call>\n{"name": NAME, "arguments": {...}}\n</tool_call>`
            tags.append({'type': 'tag', 'begin': f'{TRIGGER}\n{{"name": {json.dumps(name, ensure_ascii=False)}, '
                                                 '"arguments": ',
                         'content': content,
                         'end': '}\n</tool_call>'})
    return {'type': 'structural_tag', 'format': {'type': 'triggered_tags', 'triggers': [TRIGGER], 'tags': tags,
                                                  'at_least_one': False, 'stop_after_first': False}}


def tokenizer_info(tokenizer, vocab_size, stop_token_ids):
    """The xgrammar tokenizer of a served model, as SGLang's xgrammar backend builds it (`TokenizerInfo.from_huggingface`
    with the model's vocabulary width and its EOS ids)."""
    import xgrammar
    return xgrammar.TokenizerInfo.from_huggingface(tokenizer, vocab_size=int(vocab_size),
                                                   stop_token_ids=sorted(int(t) for t in stop_token_ids))


_INFO_SHA, INFO_SHA_LIMIT = {}, 16
_INFO_LOCK = threading.Lock()    # request threads of the SGLang front share the memo (check-then-evict races)


def tokenizer_info_sha256(info) -> str:
    """Identity of what a mask is computed over: every token's decoded bytes, the vocabulary type and width, the stop
    and special ids. Memoized per TokenizerInfo object (immutable): hashing a 65k vocabulary is ~0.26 s of GIL-held
    Python, and the SGLang front asked for it twice per chat call, which starved its 128 collection streams (aei1
    collection stall, 2026-11-24). ``NATLANG_TOOL_GRAMMAR_INFO_MEMO=0`` recomputes it on every call."""
    memo = os.environ.get('NATLANG_TOOL_GRAMMAR_INFO_MEMO', '1') != '0'
    if memo:
        with _INFO_LOCK:
            entry = _INFO_SHA.get(id(info))
        if entry is not None and entry[0] is info:
            return entry[1]
    value = _tokenizer_info_sha256(info)    # outside the lock: two threads may both hash, never block each other
    if memo:
        with _INFO_LOCK:
            while len(_INFO_SHA) >= INFO_SHA_LIMIT:
                _INFO_SHA.pop(next(iter(_INFO_SHA)))
            _INFO_SHA[id(info)] = (info, value)    # the reference keeps the id from being reused while memoized
    return value


def _tokenizer_info_sha256(info) -> str:
    digest = hashlib.sha256()
    digest.update(_canonical({'vocab_type': str(info.vocab_type), 'vocab_size': int(info.vocab_size),
                              'add_prefix_space': bool(info.add_prefix_space),
                              'stop_token_ids': sorted(int(t) for t in info.stop_token_ids),
                              'special_token_ids': sorted(int(t) for t in info.special_token_ids)}).encode())
    for piece in info.decoded_vocab:
        digest.update(len(piece).to_bytes(4, 'little'))
        digest.update(piece)
    return digest.hexdigest()


def eos_ids(config, generation_config=None):
    """The model's EOS ids (config `eos_token_id` plus a generation config's): SGLang's `hf_eos_token_id`, the xgrammar
    stop tokens."""
    found = set()
    for source in (config, generation_config):
        value = (source.get('eos_token_id') if isinstance(source, dict) else getattr(source, 'eos_token_id', None)) \
            if source is not None else None
        if isinstance(value, int):
            found.add(value)
        elif isinstance(value, (list, tuple)):
            found.update(int(v) for v in value)
    return found


def _law_from_tag(tag, info, info_sha256=None):
    text = _canonical(tag)
    return {'schema': SCHEMA, 'compiler': compiler_version(), 'kind': 'structural_tag', 'grammar': text,
            'sha256': hashlib.sha256(text.encode()).hexdigest(),
            'tokenizer_info_sha256': info_sha256 or tokenizer_info_sha256(info)}


def parse_response_format(response_format):
    """Validate an OpenAI-style `response_format` payload; returns None for omitted/null, or a normalized dict.

    Supports `{"type": "json_schema", "json_schema": {"name": ..., "schema": {...}, "strict"?: bool}}`,
    `{"type": "json_object"}`, and `{"type": "text"}`. Raises ValueError on malformed or unsupported payloads."""
    if response_format is None:
        return None
    if not isinstance(response_format, dict):
        raise ValueError('response_format must be an object')
    rf_type = response_format.get('type')
    if rf_type == 'text':
        return {'type': 'text'}
    if rf_type == 'json_object':
        return {'type': 'json_object'}
    if rf_type == 'json_schema':
        spec = response_format.get('json_schema')
        if not isinstance(spec, dict):
            raise ValueError('response_format json_schema requires a json_schema object')
        schema = spec.get('schema')
        if not isinstance(schema, dict):
            raise ValueError('response_format json_schema requires an object json_schema.schema')
        if 'name' in spec and spec['name'] is not None and (not isinstance(spec['name'], str) or not spec['name']):
            raise ValueError('response_format json_schema.name must be a non-empty string')
        if 'strict' in spec and spec['strict'] is not None and type(spec['strict']) is not bool:
            raise ValueError('response_format json_schema.strict must be a boolean')
        if 'description' in spec and spec['description'] is not None and not isinstance(spec['description'], str):
            raise ValueError('response_format json_schema.description must be a string')
        return {'type': 'json_schema', 'json_schema': dict(spec)}
    raise ValueError(f'unsupported response_format type: {rf_type!r}')


def response_format_schema(response_format):
    """Extract the JSON Schema dict from a validated `response_format`, or None when unconstrained (`None`/`text`)."""
    parsed = parse_response_format(response_format)
    if parsed is None or parsed['type'] == 'text':
        return None
    if parsed['type'] == 'json_object':
        return {'type': 'object'}
    return parsed['json_schema']['schema']


def json_schema_structural_tag(schema, *, think_tags=THINK_TAGS):
    """The xgrammar structural tag for a `response_format` JSON Schema reply:
    - `think_tags=(open_tag, close_tag)` with non-empty `open_tag` (default `('<think>', '</think>')`): optional
      `<think>...</think>` reasoning prefix + optional whitespace followed by strict JSON matching `schema`, OR direct
      JSON matching `schema`.
    - `think_tags=('', close_tag)`: continues a reasoning block already opened by the generation prompt (e.g. LFM3 with
      `enable_thinking=True`), closing with `</think>` + optional whitespace + strict JSON matching `schema`.
    - `think_tags=None`: strict JSON matching `schema` only."""
    if not isinstance(schema, dict):
        raise ValueError('json_schema must be a JSON Schema object')
    json_part = {'type': 'json_schema', 'json_schema': schema, 'style': 'json'}
    if think_tags is None:
        return {'type': 'structural_tag', 'format': json_part}
    if not isinstance(think_tags, (tuple, list)) or len(think_tags) != 2:
        raise ValueError('think_tags must be None or a (open_tag, close_tag) pair')
    open_tag, close_tag = think_tags
    if not isinstance(open_tag, str) or not isinstance(close_tag, str) or not close_tag:
        raise ValueError('think_tags requires strings with a non-empty close_tag')
    ws_part = {'type': 'regex', 'pattern': _WHITESPACE_PATTERN}
    if not open_tag:
        # Prompt already ended with the opening think tag (e.g. LFM3 default thinking template).
        return {
            'type': 'structural_tag',
            'format': {
                'type': 'sequence',
                'elements': [
                    {'type': 'any_text', 'excludes': [close_tag]},
                    {'type': 'const_string', 'value': close_tag},
                    ws_part,
                    json_part,
                ],
            },
        }
    return {
        'type': 'structural_tag',
        'format': {
            'type': 'sequence',
            'elements': [
                {
                    'type': 'optional',
                    'content': {
                        'type': 'tag',
                        'begin': open_tag,
                        'content': {'type': 'any_text', 'excludes': [close_tag]},
                        'end': close_tag,
                    },
                },
                ws_part,
                json_part,
            ],
        },
    }


def tool_call_law(tools, call_format, info, info_sha256=None):
    """The capture's `sampling_law.tool_grammar` of a reply that calls `tools`, or None when nothing is constrained."""
    tag = structural_tag(tools, call_format)
    if tag is None:
        return None
    return _law_from_tag(tag, info, info_sha256)


def json_schema_law(schema, info, info_sha256=None, *, think_tags=THINK_TAGS):
    """The capture's `sampling_law.tool_grammar` of a `response_format` (`json_schema`) reply."""
    tag = json_schema_structural_tag(schema, think_tags=think_tags)
    return _law_from_tag(tag, info, info_sha256)


def validate_law(law):
    """Refuse a declared grammar this module cannot replay exactly."""
    if not isinstance(law, dict) or law.get('schema') != SCHEMA or law.get('kind') != 'structural_tag':
        raise ValueError(f'unknown tool grammar declaration {law!r:.200}')
    text = law.get('grammar')
    if not isinstance(text, str) or hashlib.sha256(text.encode()).hexdigest() != law.get('sha256'):
        raise ValueError('tool grammar text does not match its sha256')
    if law.get('compiler') != compiler_version():
        raise ValueError(f'tool grammar compiled by {law.get("compiler")}, the replay has {compiler_version()}')
    return law


_COMPILERS = {}
_CACHE_LOCK = threading.Lock()


def _compiler(info):
    import xgrammar
    key = id(info)
    with _CACHE_LOCK:
        entry = _COMPILERS.get(key)
        if entry is None or entry[0] is not info:
            entry = _COMPILERS[key] = (info, xgrammar.GrammarCompiler(info, cache_enabled=True))
        return entry[1]


def compiled(law, info):
    """The compiled grammar of a declared law over `info` (the compiler caches by grammar text)."""
    return _compiler(info).compile_structural_tag(law['grammar'])


def compile_law(law, info, info_sha256=None):
    """Validate and compile a declared grammar law (`tool_call_law` or `json_schema_law`) over `info`."""
    validate_law(law)
    if info_sha256 is not None and law.get('tokenizer_info_sha256') != info_sha256:
        raise ValueError(f'tool grammar recorded over tokenizer {str(law.get("tokenizer_info_sha256"))[:12]}, '
                         f'the replay has {str(info_sha256)[:12]}')
    return compiled(law, info)


class Matcher:
    """One reply's grammar state: the tokens fed so far (sampled or forced, in order) and the mask of the next draw.
    `sync` follows a reply whose tokens were rolled back (a guidance rewind) by replaying them."""

    def __init__(self, law, info):
        import xgrammar
        self.law, self.info = law, info
        self.matcher = xgrammar.GrammarMatcher(compiled(law, info))
        self.tokens: list[int] = []
        self.failed = False

    def accept(self, token: int) -> bool:
        if self.failed:
            return False
        # accept_token refuses a token after termination itself; each matcher call releases and retakes the GIL, which
        # the SGLang front pays per streamed token on ~100 request threads (one call per token, not two)
        if not self.matcher.accept_token(int(token)):
            self.failed = True
            return False
        self.tokens.append(int(token))
        return True

    def sync(self, tokens) -> bool:
        """Bring the state to exactly `tokens` (a reply prefix); False when the grammar rejects them."""
        tokens = [int(t) for t in tokens]
        if self.failed or tokens[:len(self.tokens)] != self.tokens:
            self.matcher.reset()
            self.tokens, self.failed = [], False
        for token in tokens[len(self.tokens):]:
            if not self.accept(token):
                return False
        return True

    def bitmask(self):
        """The next draw's allowed set as xgrammar's packed int32 bitmask [ceil(V / 32)] (a torch tensor)."""
        import xgrammar
        mask = xgrammar.allocate_token_bitmask(1, self.info.vocab_size)
        self.matcher.fill_next_token_bitmask(mask, 0)
        return mask[0]


def unpack(bitmask, width):
    """bool [.., width] of packed int32 bitmask rows [.., ceil(width / 32)] (xgrammar's layout: bit b of word w is
    token 32 w + b)."""
    import torch
    shifts = torch.arange(32, device=bitmask.device, dtype=torch.int32)
    bits = (bitmask.to(torch.int32).unsqueeze(-1) >> shifts) & 1
    return bits.reshape(*bitmask.shape[:-1], -1)[..., :width].bool()


def allowed(bitmask, token: int) -> bool:
    return bool((int(bitmask[token // 32]) >> (token % 32)) & 1)


_INTERN, INTERN_LIMIT = {}, 16384


def _interned(mask):
    """One shared read-only array per distinct mask (a step's calls repeat a few hundred grammar states; each mask is
    ceil(V / 32) words, 16 KB for LFM3), so rows caching their masks hold references, not copies."""
    import hashlib as _hashlib
    key = _hashlib.blake2b(mask.tobytes(), digest_size=16).digest()
    with _CACHE_LOCK:
        found = _INTERN.get(key)
        if found is None:
            if len(_INTERN) >= INTERN_LIMIT:
                _INTERN.pop(next(iter(_INTERN)))
            found = _INTERN[key] = mask.copy()
            found.flags.writeable = False
        return found


def replay_masks(law, tokens, info, info_sha256=None, *, prefix=()):
    """The masks a reply's sampled `tokens` were drawn under: (table: the distinct masks, int32 [ceil(V / 32)] each,
    shared read-only arrays; index int32 [len(tokens)] into it). The grammar first takes `prefix` (reply tokens fed before the first sample).
    Raises ValueError when a token is outside its mask (the capture does not follow its declared law)."""
    import torch
    validate_law(law)
    if info_sha256 is not None and law.get('tokenizer_info_sha256') != info_sha256:
        raise ValueError(f'tool grammar recorded over tokenizer {str(law.get("tokenizer_info_sha256"))[:12]}, '
                         f'the replay has {str(info_sha256)[:12]}')
    matcher = Matcher(law, info)
    if not matcher.sync(prefix):
        raise ValueError('the reply prefix is outside its declared tool grammar')
    table, seen, index = [], {}, np.empty(len(tokens), np.int32)
    for position, token in enumerate(tokens):
        mask = matcher.bitmask()
        key = mask.numpy().tobytes()
        slot = seen.get(key)
        if slot is None:
            slot = seen[key] = len(table)
            table.append(_interned(mask.numpy()))
        index[position] = slot
        if not allowed(mask, int(token)) or not matcher.accept(int(token)):
            raise ValueError(f'sampled token {int(token)} at reply position {position} is outside its tool grammar')
    width = (int(info.vocab_size) + 31) // 32
    return (table if table else np.zeros((0, width), np.int32)), index


# One computation per key: lru_cache alone lets every concurrent first caller compute it. The SGLang front's request
# threads all asked at once after a start (128 collection streams, each loading the tokenizer for ~3 s of GIL-held
# Python: minutes before the first request reached SGLang; bench of pin a034dbf9c, 2026-11-24).
INFO_LOCK = threading.RLock()


@lru_cache(maxsize=8)
def _info_of(path: str, vocab_size: int, stops: tuple):
    from transformers import AutoTokenizer
    return tokenizer_info(AutoTokenizer.from_pretrained(path), vocab_size, stops)


def info_from_export(export_dir):
    """(TokenizerInfo, sha256) of an exported model directory as SGLang loads it: its tokenizer files, config
    `vocab_size` and EOS ids (config and generation config). The SGLang front calls this for every chat call: the
    tokenizer and its identity are built once per directory (`_info_of`, `tokenizer_info_sha256` memoized)."""
    from pathlib import Path
    export_dir = Path(export_dir)
    config = json.loads((export_dir / 'config.json').read_text())
    generation = export_dir / 'generation_config.json'
    stops = eos_ids(config, json.loads(generation.read_text()) if generation.exists() else None)
    with INFO_LOCK:
        info = _info_of(str(export_dir), int(config['vocab_size']), tuple(sorted(stops)))
        return info, tokenizer_info_sha256(info)


@lru_cache(maxsize=4)
def _base_info(base: str):
    from pathlib import Path
    from transformers import AutoTokenizer
    from ..model.shared_state import provision_role_tokenizer
    tokenizer = AutoTokenizer.from_pretrained(base)
    provision_role_tokenizer(tokenizer)
    config = json.loads((Path(base) / 'config.json').read_text())
    generation = Path(base) / 'generation_config.json'
    info = tokenizer_info(tokenizer, int(config['vocab_size']),
                          eos_ids(config, json.loads(generation.read_text()) if generation.exists() else None))
    return info, tokenizer_info_sha256(info)


def info_from_base(base):
    """The learner's (TokenizerInfo, sha256): the HF base snapshot's tokenizer with the four Neuralese role markers
    provisioned, which is the served export's tokenizer (`export.native_hf` saves it so), its config vocabulary width and
    EOS ids. A law recorded over another tokenizer is refused where it is replayed."""
    with INFO_LOCK:
        return _base_info(str(base))


def row_masks(row, info, info_sha256, vocab_size):
    """(masks: list of int32 [ceil(V / 32)], index int32 [len(sample)], -1 where unmasked) of the sampling-law masks of one
    lowered call (`lower_rollout_turns.sampled_call`): its tool grammar over the sampled tokens after `grammar_prefix`,
    and its guidance bans (`bans`: {sample index: token ids}) cleared from that position's mask. Cached on the row."""
    cached = row.get('_law_masks')
    if cached is not None:
        return cached
    sample = np.asarray(row['sample'])
    width = (int(vocab_size) + 31) // 32
    index = np.full(len(sample), -1, np.int32)
    tables = []
    law = row.get('tool_grammar')
    if law is not None:
        if info is None:
            raise ValueError('a call drawn under a tool grammar needs the learner tokenizer (tool_grammar.info_from_base)')
        if law.get('tokenizer_info_sha256') != info_sha256:
            raise ValueError(f'tool grammar recorded over tokenizer {str(law.get("tokenizer_info_sha256"))[:12]}, '
                             f'the learner has {info_sha256[:12]}')
        table, index = replay_masks(law, sample, info, prefix=row.get('grammar_prefix') if row.get(
            'grammar_prefix') is not None else ())
        tables = list(table)
        if any(mask.shape[-1] != width for mask in tables):
            raise ValueError('tool grammar mask width differs from the learner vocabulary')
    full = None
    for position, banned in sorted((int(k), v) for k, v in (row.get('bans') or {}).items()):
        if index[position] >= 0:
            mask = tables[index[position]].copy()
        else:
            if full is None:   # every token of the vocabulary, no padding bit beyond it
                full = np.full(width, 0xFFFFFFFF, np.uint32)
                extra = width * 32 - int(vocab_size)
                if extra:
                    full[-1] = np.uint32((1 << (32 - extra)) - 1)
                full = full.view(np.int32)
            mask = full.copy()
        words = mask.view(np.uint32)
        for token in banned:
            words[int(token) // 32] &= np.uint32(~(1 << (int(token) % 32)) & 0xFFFFFFFF)
        index[position] = len(tables)
        tables.append(_interned(mask))
    out = (tables, index)       # a list of shared masks (``_interned``) and each sample's slot, -1 unmasked
    row['_law_masks'] = out
    return out
