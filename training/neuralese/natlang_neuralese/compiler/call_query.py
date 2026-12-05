"""Call-entry retrieval text. New rollouts carry the host formatter's exact result per invocation."""
from __future__ import annotations

import re
from collections.abc import Mapping

_SCOPE_ARG = re.compile(r'^([\w$]+): [^\n]*? = (.*?)(?=^[\w$]+: [^\n]*? = |\Z)', re.MULTILINE | re.DOTALL)


def _preview(text: str, limit: int) -> str:
    text = ' '.join(text.split())
    return text if len(text) <= limit else text[:limit - 1] + '…'


def experience_query_text(row: Mapping, *, header: str | None = None) -> str:
    """Prefer the captured query. Older Natlang rows retain only the rendered header and scope listing.

    Reconstruct a bounded argument preview exclusively from the host's opening eval. Later tool messages,
    replies, outcomes and the verified lesson were unavailable at call entry.
    """
    for field in ('experience_query', 'query_text', 'consumer_query', 'query_prefix'):
        value = row.get(field)
        if isinstance(value, str) and value.strip():
            return value
    header = header or row.get('header') or row.get('binding') or ''
    if not header.startswith('You are inside this call:'):
        return header
    signature, _, instructions = header.partition('Instructions:')
    name = signature.removeprefix('You are inside this call:').split('(', 1)[0].strip()
    first = _preview(instructions or signature, 360)
    if name and name.lower() not in first.lower():
        first = _preview(f'{name}: {first}', 360)
    # The initial host-provided scope_0 immediately follows the opening user message and synthetic eval.
    messages = row.get('messages') or []
    opening = next((i for i, msg in enumerate(messages) if msg.get('role') == 'user'), len(messages))
    if opening + 2 < len(messages):
        setup, scope = messages[opening + 1:opening + 3]
        if (setup.get('role') == 'assistant' and
            any(tc.get('id') == 'scope_0' for tc in setup.get('tool_calls') or ()) and
            scope.get('role') == 'tool' and scope.get('tool_call_id') == 'scope_0'):
            content = scope.get('content')
            if isinstance(content, str):
                args = _SCOPE_ARG.findall(content.split('\nDeclared ', 1)[0])
                if args:
                    budget = max(24, min(180, 380 // len(args)))
                    listed = ', '.join(f'{key}={_preview(value, budget)}' for key, value in args)
                    return f'{first}\nArgs: {_preview(listed, 440)}'
    return first
