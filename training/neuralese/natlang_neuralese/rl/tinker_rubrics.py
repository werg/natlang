"""Four-family task rubrics and mid-training trajectory recorder for Tinker Inkling-2-Mini hill-climbing.

All four rubrics enforce the same Natlang reward-hygiene invariants:
  1. Binary exact oracle pass (`1.0`) is strictly dominant over any partial credit.
  2. Timed-out and token-cap-truncated episodes ALWAYS score `0.0` (never dropped from RL batches).
  3. Efficiency / conciseness tie-breakers apply ONLY on passing rollouts so the model never truncates hard reasoning.
  4. Meta-skills (memetic guidance, Librarian KB edits) are scored strictly by counterfactual confirmation lift.

``TrajectoryRecorder`` archives EVERY scored episode (including mid-training trajectories while Inkling is still
learning) in standard ``natlang.rollout/1`` JSONL format so ``LFM3-1.7B`` Expert Iteration, SFT, and ``SleepInbox``
contrastive reflections can train on them directly.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import hashlib
import json
import math
import re
import time
from pathlib import Path
from typing import Any, Mapping, Sequence


RUBRIC_FAMILIES = (
    'natlang_grpo',
    'repo_swe',
    'program_authoring',
    'delegation_steering',
    'counterfactual_lift',
    'evolve_swe',
    'evolve_architect',
    'evolve_game_arena',
    'evolve_trading',
    'evolve_trading_opsd_teacher',
)
ADVANCED_RUBRIC_FAMILIES = (
    'repo_swe',
    'program_authoring',
    'delegation_steering',
    'counterfactual_lift',
)
DEFAULT_RUBRIC_MIX: dict[str, float] = {
    'natlang_grpo': 1.0,
    'repo_swe': 0.0,
    'program_authoring': 0.0,
    'delegation_steering': 0.0,
    'counterfactual_lift': 0.0,
    'evolve_swe': 0.0,
    'evolve_architect': 0.0,
    'evolve_game_arena': 0.0,
    'evolve_trading': 0.0,
    'evolve_trading_opsd_teacher': 0.0,
}

_NL_CALL_RE = re.compile(r'\bnl(?:\.with)?\s*(?:<|`|\()')
_PARALLEL_RE = re.compile(r'\bPromise\.(?:all|allSettled)\s*\(')
_AWAIT_SUBCALL_RE = re.compile(r'\bawait\s+[A-Za-z_][A-Za-z0-9_]*\s*\(')
_RLM_PRIMITIVE_RE = re.compile(r'\b(?:spawnInspector|askBatch|compressOutput|iterateOn)\s*\(')
_ASK_BATCH_RE = re.compile(r'\baskBatch\s*\(')
_SPAWN_INSPECTOR_RE = re.compile(r'\bspawnInspector\s*\(')
_COMPRESS_OUTPUT_RE = re.compile(r'\bcompressOutput\s*\(')
_CONTRACT_VERIFIER_NAME_RE = re.compile(
    r'\b(?:sqliteVerifier|polyglotBuildTest|verifyResponse|verifyContract|verifySolution|runVerifier|checkContract|verify_contract|check_contract)\b'
)
_MOUNTED_TS_HELPER_CALL_RE = re.compile(
    r'\b(?:sqliteVerifier|sqlHelper|polyglotBuildTest|longContextAggregation|answerWriterHelpers|spanCitations|auditJson|verdictBuilder|financialRange|repoPath|dataCatalog|invoiceVerification|docReader|mathVerification|env\.(?:searchOutput|sliceOutput))\s*(?:\.\s*[A-Za-z_][A-Za-z0-9_]*\s*)?\('
)
_TEST_RUNNER_CMD_RE = re.compile(
    r'\b(?:pytest|unittest|cargo\s+test|go\s+test|node\s+--test|npm\s+test|pnpm\s+test|jest|vitest|ctest|mvn\s+test|gradle\s+test|mypy|tsc\s+--noEmit|bash\s+-n|sh\s+-n)\b'
)
_CONTRACT_ASSERT_RE = re.compile(
    r'(?:\bassert(?:\s+[A-Za-z0-9_(\[\{\'"]|\.(?:strictEqual|deepStrictEqual|deepEqual|equal|throws|rejects|ok|match|doesNotThrow))|\bconsole\.assert\s*\(|\bObject\.is\s*\(|\bPRAGMA\s+table_info\b)'
)
_CONTRACT_TYPE_EDGE_RE = re.compile(
    r'\b(?:typeof|isinstance|Array\.isArray|Number\.isNaN|Number\.isFinite)\b'
)
_CONTRACT_EDGE_PROBE_RE = re.compile(
    r'(?:\b(?:empty|boundary|edge|schema|columns|contract|signature|throws|raises|None|null|undefined|NaN|Infinity)\b|\[\s*\]|-0\b|\bthrow\b|\braise\b|\bexpect\s*\(|\bsys\.exit\b|\bprocess\.exit\b)'
)
_SQLITE_VERIFY_RE = re.compile(
    r'\bsqlite3\b.*\b(?:SELECT|PRAGMA|EXPLAIN)\b',
    re.IGNORECASE | re.DOTALL,
)
_SQLITE_OUTPUT_VERIFY_RE = re.compile(
    r'(?:\b(?:assert|verify|check|diff|test|expected|integrity_check|foreign_key_check|output|result|answer|solution)\b|\|\s*(?:grep|wc|jq|diff|python|node)\b)',
    re.IGNORECASE,
)
_EDIT_OR_WRITE_CMD_RE = re.compile(
    r'(?:(?<![<>])>{1,2}\s*[^\s&|]+|\btee\s+|\bsed\s+-i\b|\bpatch\s+|\bgit\s+apply\b|\bwriteFile(?:Sync)?\s*\(|\bopen\s*\([^)]*,\s*[\'"][wa]|\bwrite_text\s*\(|\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE)\b)',
    re.IGNORECASE,
)
_HEAVY_LONG_CONTEXT_KEYWORDS = (
    'oolong',
    'map_reduce',
    'map-reduce',
    'mapreduce',
    'multi_item',
    'multi-item',
    'multi_doc',
    'multidoc',
    'long_context',
    'long-context',
)
HEAVY_LONG_CONTEXT_CHARS = 12_000
UNDELEGATED_BLOAT_TOKENS = 200_000
_FILE_TOOLS = frozenset(('read_file', 'write_file', 'edit_file'))
_RLM_TOOLS = frozenset(('spawnInspector', 'askBatch', 'compressOutput', 'iterateOn'))

EFFORT_LEVELS: tuple[str, ...] = ('low', 'medium', 'high')
DELEGATION_MODES: tuple[str, ...] = ('solo', 'balanced', 'heavy')
COLLECTION_STEERING_OPEN = '<|natlang_collection_steering|>'
COLLECTION_STEERING_CLOSE = '</|natlang_collection_steering|>'
_COLLECTION_STEERING_RE = re.compile(
    r'<\|natlang_collection_steering\|>.*?</\|natlang_collection_steering\|>\s*',
    re.DOTALL,
)
CONTROL_METADATA_TAG_RE = re.compile(
    r'\[effort=(low|medium|high)\s*,\s*delegation=(solo|balanced|heavy)\]',
    re.IGNORECASE,
)
_MULTIFILE_OR_LONG_CONTEXT_KEYWORDS = (
    'multihop',
    'multidoc',
    'fanin',
    'composed',
    'relay',
    'nestful',
    'codebase',
    'multi-file',
    'multifile',
    'long-context',
    'long_context',
    'oolong',
    'repository',
    'across files',
    'multiple files',
)
_RUBRIC_ALIASES = {
    'default': 'natlang_grpo',
    'grpo': 'natlang_grpo',
    'natlang': 'natlang_grpo',
    'natlang_grpo': 'natlang_grpo',
    'swe': 'repo_swe',
    'swe_call_tree': 'repo_swe',
    'repo_swe': 'repo_swe',
    'authoring': 'program_authoring',
    'program_authoring': 'program_authoring',
    'delegation': 'delegation_steering',
    'delegation_steering': 'delegation_steering',
    'librarian': 'counterfactual_lift',
    'memetic': 'counterfactual_lift',
    'counterfactual': 'counterfactual_lift',
    'counterfactual_lift': 'counterfactual_lift',
    'evolve': 'evolve_swe',
    'evolve_swe': 'evolve_swe',
    'terminal_lego': 'evolve_swe',
    'evolve_architect': 'evolve_architect',
    'evolve_e2e': 'evolve_architect',
    'architect': 'evolve_architect',
    'evolve_game_arena': 'evolve_game_arena',
    'game_arena': 'evolve_game_arena',
    'game_arenas': 'evolve_game_arena',
    'selfplay_arena': 'evolve_game_arena',
    'evolve_trading': 'evolve_trading',
    'trading': 'evolve_trading',
    'paper_trading': 'evolve_trading',
    'evolve_trading_opsd_teacher': 'evolve_trading_opsd_teacher',
    'trading_opsd': 'evolve_trading_opsd_teacher',
    'trading_opsd_teacher': 'evolve_trading_opsd_teacher',
}


@dataclass(frozen=True)
class RubricScore:
    """Structured reward output from any Natlang Tinker rubric."""

    family: str
    reward: float
    passed: bool
    timed_out: bool
    components: dict[str, float]


@dataclass(frozen=True)
class IdiomaticSignals:
    """Auditable Natlang idiomaticity and execution-style counters extracted from one episode."""

    natlang_eval_calls: int = 0
    nl_subcalls: int = 0
    child_invocations: int = 0
    neuralese_exchanges: int = 0
    bash_calls: int = 0
    repeated_actions: int = 0
    uses_parallel: bool = False
    uses_finish_eval: bool = False
    file_tool_calls: int = 0
    rlm_primitive_calls: int = 0
    mounted_proc_calls: int = 0
    ask_batch_calls: int = 0
    spawn_inspector_calls: int = 0
    compress_output_calls: int = 0
    contract_verify_checks: int = 0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def normalize_effort_level(value: Any, *, default: str | None = None) -> str | None:
    if value is None:
        return default
    norm = str(value).strip().lower()
    if norm in EFFORT_LEVELS:
        return norm
    return default


def normalize_delegation_mode(value: Any, *, default: str | None = None) -> str | None:
    if value is None:
        return default
    norm = str(value).strip().lower()
    if norm in DELEGATION_MODES:
        return norm
    return default


def format_control_metadata_tag(*, effort: str = 'medium', delegation: str = 'balanced') -> str:
    """Format the clean, persistent INTELLECT-4 style system metadata control tag."""
    eff = normalize_effort_level(effort)
    deleg = normalize_delegation_mode(delegation)
    if eff is None:
        raise ValueError(f'Invalid effort level {effort!r}; expected one of {EFFORT_LEVELS}')
    if deleg is None:
        raise ValueError(f'Invalid delegation mode {delegation!r}; expected one of {DELEGATION_MODES}')
    return f'[effort={eff}, delegation={deleg}]'


def parse_control_metadata_tag(text: str | None) -> dict[str, str] | None:
    """Extract ``{'effort': ..., 'delegation': ..., 'tag': ...}`` from a message string if present."""
    if not text:
        return None
    m = CONTROL_METADATA_TAG_RE.search(str(text))
    if not m:
        return None
    eff = m.group(1).lower()
    deleg = m.group(2).lower()
    return {
        'effort': eff,
        'delegation': deleg,
        'tag': format_control_metadata_tag(effort=eff, delegation=deleg),
    }


def extract_control_metadata_from_messages(
    messages: Sequence[Mapping[str, Any]] | None,
) -> dict[str, str] | None:
    """Scan messages (preferring leading system messages) for ``[effort=..., delegation=...]``."""
    for msg in messages or ():
        if not isinstance(msg, Mapping):
            continue
        content = msg.get('content')
        if isinstance(content, str):
            parsed = parse_control_metadata_tag(content)
            if parsed is not None:
                return parsed
        elif isinstance(content, list):
            for part in content:
                if isinstance(part, Mapping) and isinstance(part.get('text'), str):
                    parsed = parse_control_metadata_tag(part['text'])
                    if parsed is not None:
                        return parsed
    return None


def is_multifile_or_long_context_task(task_row: Mapping[str, Any] | None) -> bool:
    """Heuristically identify multi-file, multi-doc, composed, or long-context tasks suited to heavy fan-out."""
    if not isinstance(task_row, Mapping):
        return False
    if task_row.get('is_multifile_or_long_context') is not None:
        return bool(task_row['is_multifile_or_long_context'])
    sem = task_row.get('semantics') if isinstance(task_row.get('semantics'), Mapping) else {}
    files = sem.get('files') if isinstance(sem.get('files'), Mapping) else task_row.get('files')
    if isinstance(files, Mapping):
        if len(files) >= 3:
            return True
        total_file_chars = sum(len(str(v or '')) for v in files.values())
        if total_file_chars >= 4000:
            return True
    inputs = sem.get('inputs') if isinstance(sem.get('inputs'), Mapping) else {}
    if isinstance(inputs, Mapping):
        if sum(len(str(v or '')) for v in inputs.values()) >= 3500:
            return True
    prompt_text = str(
        task_row.get('prompt')
        or (task_row.get('evolve_spec') or {}).get('prompt')
        or sem.get('root')
        or ''
    )
    if len(prompt_text) >= 3500:
        return True
    fam = str(task_row.get('family') or task_row.get('task_family') or task_row.get('taskFamily') or '').lower()
    tid = str(task_row.get('id') or task_row.get('task_id') or '').lower()
    tags = ' '.join(str(t).lower() for t in (task_row.get('tags') or ()))
    hay = f'{fam} {tid} {tags} {prompt_text[:600].lower()}'
    return any(kw in hay for kw in _MULTIFILE_OR_LONG_CONTEXT_KEYWORDS)


def select_conditioning_regime(
    task_row: Mapping[str, Any],
    *,
    rubric_kind: str,
    group_id: str,
    seed: int = 0,
    collection_steering_ratio: float = 0.75,
) -> dict[str, Any]:
    """Deterministically pick a group-consistent ``(effort, delegation)`` conditioning regime.

    Every attempt in one GRPO group shares the same ``[effort=..., delegation=...]`` tag so within-group
    comparisons are strictly apples-to-apples, while across groups the single unified model learns controllable
    effort and delegation regimes.
    """
    is_mf = is_multifile_or_long_context_task(task_row)
    tid = str(task_row.get('id') or task_row.get('task_id') or '')
    explicit_eff = normalize_effort_level(task_row.get('effort') or task_row.get('effort_level'))
    explicit_del = normalize_delegation_mode(task_row.get('delegation') or task_row.get('delegation_mode'))

    digest = hashlib.sha256(f'natlang-cond:{seed}:{rubric_kind}:{group_id}:{tid}'.encode('utf-8')).digest()
    u_regime = int.from_bytes(digest[:4], 'big') / float(2**32)
    u_steer = int.from_bytes(digest[4:8], 'big') / float(2**32)

    if rubric_kind == 'delegation_steering':
        if is_mf:
            # Multi-file / long-context / composed tasks: emphasize heavy fan-out + balanced + solo contrast.
            schedule = (
                (0.45, 'high', 'heavy'),
                (0.65, 'medium', 'heavy'),
                (0.85, 'medium', 'balanced'),
                (1.00, 'low', 'solo'),
            )
        else:
            # Compact tasks: emphasize concise solo + balanced, with occasional heavy contrast.
            schedule = (
                (0.45, 'low', 'solo'),
                (0.65, 'medium', 'solo'),
                (0.85, 'medium', 'balanced'),
                (1.00, 'high', 'heavy'),
            )
    else:
        schedule = (
            (0.25, 'low', 'solo'),
            (0.65, 'medium', 'balanced'),
            (1.00, 'high', 'heavy'),
        )

    picked_eff, picked_del = 'medium', 'balanced'
    for thresh, eff_cand, del_cand in schedule:
        if u_regime <= thresh:
            picked_eff, picked_del = eff_cand, del_cand
            break

    eff = explicit_eff or picked_eff
    deleg = explicit_del or picked_del
    steer_ratio = _clamp01(collection_steering_ratio)
    include_steering = bool(steer_ratio > 0.0 and u_steer < steer_ratio)
    return {
        'effort': eff,
        'delegation': deleg,
        'control_tag': format_control_metadata_tag(effort=eff, delegation=deleg),
        'include_collection_steering': include_steering,
        'is_multifile_or_long_context': is_mf,
    }


def format_collection_steering_prompt(
    *,
    effort: str = 'medium',
    delegation: str = 'balanced',
    is_multifile_or_long_context: bool = False,
) -> str:
    """Format the collection-only steering prompt (stripped before RL training, keeping only the clean tag)."""
    eff = normalize_effort_level(effort) or 'medium'
    deleg = normalize_delegation_mode(delegation) or 'balanced'

    if deleg == 'heavy':
        if is_multifile_or_long_context:
            deleg_line = (
                'Delegation regime (heavy): decompose multi-file or long-context inspection into parallel '
                'subtasks using askBatch(prompts, { concurrency, instruction }) or spawnInspector(question, { paths }), '
                'and compact large logs or document handles with compressOutput(textOrHandle, goal) so each '
                'inspector handles a focused slice and the root synthesizes the verified result.'
            )
        else:
            deleg_line = (
                'Delegation regime (heavy): offload independent sub-questions or file checks via '
                'askBatch(prompts, { concurrency, instruction }) or spawnInspector(question, { paths }), '
                'compact oversized outputs via compressOutput(textOrHandle, goal), and synthesize the final answer cleanly.'
            )
    elif deleg == 'solo':
        deleg_line = (
            'Delegation regime (solo): solve this directly and concisely in minimal turns at the root '
            'without spawning subcalls, askBatch, spawnInspector, or worker fan-out overhead.'
        )
    else:
        deleg_line = (
            'Delegation regime (balanced): delegate via askBatch(prompts, { concurrency, instruction }) or '
            'spawnInspector(question, { paths }), and compact large logs/files with compressOutput(textOrHandle, goal) '
            'when offload reduces root context and token work; otherwise finish directly.'
        )

    if eff == 'low':
        effort_line = 'Effort regime (low): keep reasoning brief and move directly to verification and completion.'
    elif eff == 'high':
        effort_line = (
            'Effort regime (high): invest thorough multi-step analysis, check edge cases, and verify all '
            'requirements before completing.'
        )
    else:
        effort_line = 'Effort regime (medium): use structured, concise reasoning and verify before completing.'

    return (
        f'{COLLECTION_STEERING_OPEN}\n'
        f'{deleg_line}\n'
        f'{effort_line}\n'
        f'{COLLECTION_STEERING_CLOSE}'
    )


def strip_collection_steering_from_messages(
    messages: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Strip collection-only steering prompts while preserving the clean ``[effort=..., delegation=...]`` tag."""
    cleaned: list[dict[str, Any]] = []
    removed = 0
    for raw in messages:
        if not isinstance(raw, Mapping):
            continue
        if raw.get('collection_steering') is True:
            removed += 1
            continue
        msg = dict(raw)
        content = msg.get('content')
        if isinstance(content, str) and COLLECTION_STEERING_OPEN in content:
            stripped = _COLLECTION_STEERING_RE.sub('', content).strip()
            removed += 1
            if not stripped and not msg.get('tool_calls') and msg.get('role') == 'system':
                continue
            msg['content'] = stripped
        elif isinstance(content, list):
            new_parts = []
            for part in content:
                if isinstance(part, Mapping) and part.get('collection_steering') is True:
                    removed += 1
                    continue
                if (
                    isinstance(part, Mapping)
                    and isinstance(part.get('text'), str)
                    and COLLECTION_STEERING_OPEN in part['text']
                ):
                    part_clean = _COLLECTION_STEERING_RE.sub('', part['text']).strip()
                    removed += 1
                    if part_clean:
                        new_parts.append({**dict(part), 'text': part_clean})
                else:
                    new_parts.append(part)
            msg['content'] = new_parts
        cleaned.append(msg)
    return cleaned, removed


def inject_conditioning_into_messages(
    messages: Sequence[Mapping[str, Any]],
    *,
    effort: str = 'medium',
    delegation: str = 'balanced',
    include_collection_steering: bool = True,
    is_multifile_or_long_context: bool = False,
) -> list[dict[str, Any]]:
    """Attach the clean ``[effort=..., delegation=...]`` metadata tag (and optional collection steering block).

    Idempotent: strips any prior collection steering block and updates/attaches the clean control tag on the
    leading system message (never mutates input messages).
    """
    tag = format_control_metadata_tag(effort=effort, delegation=delegation)
    cleaned, _ = strip_collection_steering_from_messages(messages)
    out = [dict(m) for m in cleaned]

    # Attach or replace clean metadata tag on the first system message (or prepend one).
    if out and str(out[0].get('role') or '') == 'system':
        sys_msg = dict(out[0])
        content = sys_msg.get('content')
        if isinstance(content, str):
            if CONTROL_METADATA_TAG_RE.search(content):
                sys_msg['content'] = CONTROL_METADATA_TAG_RE.sub(tag, content, count=1)
            elif content.strip():
                sys_msg['content'] = f'{tag}\n{content}'
            else:
                sys_msg['content'] = tag
        elif isinstance(content, list):
            updated_parts = [dict(p) if isinstance(p, Mapping) else p for p in content]
            replaced = False
            for p in updated_parts:
                if isinstance(p, dict) and isinstance(p.get('text'), str) and CONTROL_METADATA_TAG_RE.search(p['text']):
                    p['text'] = CONTROL_METADATA_TAG_RE.sub(tag, p['text'], count=1)
                    replaced = True
                    break
            if not replaced:
                updated_parts.insert(0, {'type': 'text', 'text': tag})
            sys_msg['content'] = updated_parts
        else:
            sys_msg['content'] = tag
        out[0] = sys_msg
    else:
        out.insert(0, {'role': 'system', 'content': tag})

    if include_collection_steering:
        steer_block = format_collection_steering_prompt(
            effort=effort,
            delegation=delegation,
            is_multifile_or_long_context=is_multifile_or_long_context,
        )
        insert_at = 0
        while insert_at < len(out) and str(out[insert_at].get('role') or '') == 'system':
            insert_at += 1
        out.insert(
            insert_at,
            {'role': 'system', 'content': steer_block, 'collection_steering': True},
        )
    return out


def strip_collection_steering_from_rollout(rollout: Mapping[str, Any]) -> dict[str, Any]:
    """Return a clean RL/distillation copy of ``rollout`` with collection steering stripped and control tag kept."""
    row = dict(rollout)
    if isinstance(row.get('messages'), list):
        row['messages'], _ = strip_collection_steering_from_messages(row['messages'])
    if isinstance(row.get('prompt'), list):
        row['prompt'], _ = strip_collection_steering_from_messages(row['prompt'])
    if isinstance(row.get('turns'), list):
        clean_turns: list[dict[str, Any]] = []
        for raw_turn in row['turns']:
            if not isinstance(raw_turn, Mapping):
                continue
            t = dict(raw_turn)
            if isinstance(t.get('messages'), list):
                t['messages'], _ = strip_collection_steering_from_messages(t['messages'])
            if isinstance(t.get('prompt'), list):
                t['prompt'], _ = strip_collection_steering_from_messages(t['prompt'])
            if isinstance(t.get('clean_prompt_ids'), list) and t['clean_prompt_ids']:
                t['prompt_ids'] = list(t['clean_prompt_ids'])
                t['prompt_token_ids'] = list(t['clean_prompt_ids'])
            clean_turns.append(t)
        row['turns'] = clean_turns
    return row


def _clamp01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _efficiency_bonus(
    used: float | None,
    budget: float | None,
    max_bonus: float,
    *,
    secondary_used: float | None = None,
    secondary_budget: float | None = None,
    primary_weight: float = 0.75,
) -> float:
    """Pass-only efficiency bonus in ``[0, max_bonus]`` rewarding lower completion tokens (primary)
    with model calls / size secondary."""
    if max_bonus <= 0.0:
        return 0.0
    has_primary = used is not None and budget is not None and float(budget) > 0.0
    has_secondary = secondary_used is not None and secondary_budget is not None and float(secondary_budget) > 0.0
    if has_primary and has_secondary:
        w = _clamp01(primary_weight)
        p_saved = _clamp01(1.0 - (float(used) / float(budget)))
        s_saved = _clamp01(1.0 - (float(secondary_used) / float(secondary_budget)))
        return float(max_bonus) * (w * p_saved + (1.0 - w) * s_saved)
    if has_primary:
        frac_saved = _clamp01(1.0 - (float(used) / float(budget)))
        return float(max_bonus) * frac_saved
    if has_secondary:
        frac_saved = _clamp01(1.0 - (float(secondary_used) / float(secondary_budget)))
        return float(max_bonus) * frac_saved
    return 0.0


def parse_rubric_mix(spec: str | Mapping[str, float] | None) -> dict[str, float]:
    """Parse ``--rubric-mix`` into normalized positive weights over canonical rubric families.

    Examples:
      - ``None`` / ``""`` -> ``{}`` (legacy default behavior)
      - ``"all"`` -> equal weights across the 4 advanced rubrics
      - ``"repo_swe=0.35,program_authoring=0.25,delegation_steering=0.25,counterfactual_lift=0.15"``
      - ``"repo_swe,delegation"`` -> equal weights over the named rubrics
    """
    if spec is None:
        return {}
    raw_weights: dict[str, float] = {}
    if isinstance(spec, Mapping):
        items = list(spec.items())
    else:
        text = str(spec).strip()
        if not text or text.lower() in ('none', 'off', 'default'):
            return {}
        if text.lower() == 'all':
            return {fam: 1.0 / len(ADVANCED_RUBRIC_FAMILIES) for fam in ADVANCED_RUBRIC_FAMILIES}
        items = []
        for token in text.split(','):
            part = token.strip()
            if not part:
                continue
            if '=' in part:
                k, v = part.split('=', 1)
                items.append((k.strip(), float(v.strip())))
            elif ':' in part:
                k, v = part.split(':', 1)
                items.append((k.strip(), float(v.strip())))
            else:
                items.append((part, 1.0))

    for raw_k, raw_v in items:
        canon = _RUBRIC_ALIASES.get(str(raw_k).strip().lower())
        if canon is None:
            raise ValueError(
                f'Unknown rubric family {raw_k!r}; expected one of {sorted(set(_RUBRIC_ALIASES.values()))}'
            )
        w = float(raw_v)
        if not math.isfinite(w) or w < 0.0:
            raise ValueError(f'Invalid rubric weight for {canon}: {raw_v!r}')
        if w > 0.0:
            raw_weights[canon] = raw_weights.get(canon, 0.0) + w

    total = sum(raw_weights.values())
    if total <= 0.0:
        return {}
    return {k: v / total for k, v in raw_weights.items()}


def classify_task_rubric(task_row: Mapping[str, Any]) -> str:
    """Deterministically classify a task row into one of the canonical Tinker rubric families."""
    explicit = task_row.get('rubric_kind') or task_row.get('rubric_family')
    if isinstance(explicit, str) and explicit.strip():
        canon = _RUBRIC_ALIASES.get(explicit.strip().lower())
        if canon is not None:
            return canon

    sem = task_row.get('semantics') if isinstance(task_row.get('semantics'), Mapping) else {}
    world = sem.get('world') if isinstance(sem.get('world'), Mapping) else {}
    fam = str(task_row.get('family') or task_row.get('task_family') or '').lower()
    tid = str(task_row.get('id') or task_row.get('task_id') or '').lower()
    src = str(task_row.get('source') or '').lower()
    hay = f'{fam} {tid} {src}'

    # 0. Live Docker evolve SWE tasks (`natlang evolve run` DomainTaskSpec rows).
    if (
        task_row.get('evolve_spec')
        or (
            not sem
            and task_row.get('sourceDir')
            and (
                task_row.get('verifierCommand')
                or task_row.get('verifierDir')
                or str(task_row.get('sandbox') or '').lower() in ('docker', 'git')
            )
        )
    ):
        return 'evolve_swe'

    # 1. Counterfactual lift: memetic workspaces or explicit Librarian KB counterfactual rows.
    if (
        world.get('kind') == 'memetic'
        or fam == 'memetic_improve'
        or task_row.get('kb_task')
        or task_row.get('counterfactual_baseline') is not None
        or 'librarian' in hay
        or 'counterfactual_kb' in hay
    ):
        return 'counterfactual_lift'

    # 2. Confirmation-split Natlang program authoring.
    if (
        task_row.get('confirmation_cases')
        or sem.get('confirmation_cases')
        or task_row.get('confirmation_inputs')
        or 'program_author' in hay
        or fam.startswith('inv_')
        or tid.startswith('inv:')
    ):
        return 'program_authoring'

    # 3. Repo SWE multi-step call trees.
    if (
        'swe' in hay
        or 'git-history' in hay
        or 'git_history' in hay
        or 'codebase' in hay
        or 'repo_' in hay
        or 'bugfix' in hay
        or isinstance(sem.get('trusted_exact_verifier'), Mapping)
    ):
        return 'repo_swe'

    # 4. Delegation / multi-hop composed Natlang orchestration.
    if any(k in hay for k in (
        'delegat', 'composed_neuralese', 'composed_multihop', 'nestful',
        'producer_note_relay', 'neuralese_digest', 'curriculum_composed',
        'relay', 'fanin', 'multihop',
    )):
        return 'delegation_steering'

    return 'natlang_grpo'


def _parse_tool_args(raw_args: Any) -> dict[str, Any]:
    if isinstance(raw_args, Mapping):
        return dict(raw_args)
    if isinstance(raw_args, str):
        try:
            parsed = json.loads(raw_args)
            if isinstance(parsed, Mapping):
                return dict(parsed)
        except (ValueError, TypeError):
            pass
    return {}


def _text_has_strong_contract_verification(text: str) -> bool:
    """Return True if an executed command or eval body runs an explicit verifier, test runner, or contract assertion."""
    if not text:
        return False
    if _CONTRACT_VERIFIER_NAME_RE.search(text):
        return True
    if _TEST_RUNNER_CMD_RE.search(text):
        return True
    if _CONTRACT_ASSERT_RE.search(text):
        return True
    if _CONTRACT_TYPE_EDGE_RE.search(text) and _CONTRACT_EDGE_PROBE_RE.search(text):
        return True
    return False


def _text_has_contract_verification(text: str) -> bool:
    """Return True if an executed command or eval body performs an independent verifier / edge-case / contract check."""
    if not text:
        return False
    if _text_has_strong_contract_verification(text):
        return True
    if _SQLITE_VERIFY_RE.search(text) and _SQLITE_OUTPUT_VERIFY_RE.search(text):
        return True
    return False


def _tool_call_is_edit_or_write(name: str, args: Mapping[str, Any], text: str) -> bool:
    if name in ('write_file', 'edit_file'):
        return True
    if text and _EDIT_OR_WRITE_CMD_RE.search(text):
        return True
    return False


def extract_idiomatic_signals(
    turns: Sequence[Mapping[str, Any]],
    scored_row: Mapping[str, Any] | None = None,
) -> IdiomaticSignals:
    """Extract auditable Natlang idiomaticity signals from episode turns and optional scored rollout row."""
    source_turns: Sequence[Mapping[str, Any]] = turns
    if scored_row and isinstance(scored_row.get('turns'), list) and scored_row['turns']:
        source_turns = scored_row['turns']

    eval_calls = 0
    eval_mounted_helper_calls = 0
    nl_subcalls = 0
    bash_calls = 0
    file_tool_calls = 0
    rlm_primitive_calls = 0
    ask_batch_calls = 0
    spawn_inspector_calls = 0
    compress_output_calls = 0
    contract_verify_checks = 0
    uses_parallel = False
    uses_finish_eval = False
    child_invocations: set[str] = set()
    root_sig: str | None = None
    # Track chronological tool events so read-only sqlite3 exploration BEFORE the final edit/write
    # never unconditionally triggers contract_verify_checks.
    # Each tuple: (event_idx, is_edit_or_write, is_strong_verifier, is_sqlite_query, is_sqlite_artifact_check)
    verify_events: list[tuple[int, bool, bool, bool, bool]] = []
    event_seq = 0

    for idx, turn in enumerate(source_turns):
        inv_role = str(turn.get('invocation_role') or '')
        inv_id = str(turn.get('invocation_id') or '')
        parent_inv = turn.get('parent_invocation')
        if inv_role == 'child' or parent_inv is not None:
            child_invocations.add(inv_id or f'child_{idx}')
        elif inv_role != 'root':
            msgs = turn.get('messages')
            if isinstance(msgs, list) and msgs:
                sig = json.dumps(msgs[:2], sort_keys=True, ensure_ascii=False, default=str)
                if root_sig is None:
                    root_sig = sig
                elif sig != root_sig:
                    child_invocations.add(inv_id or f'child_sig_{sig[:32]}')

        target = turn.get('target') or turn.get('assistant_message') or {}
        if not isinstance(target, Mapping):
            continue
        for tc in target.get('tool_calls') or ():
            if not isinstance(tc, Mapping):
                continue
            fn = tc.get('function') if isinstance(tc.get('function'), Mapping) else {}
            name = str(fn.get('name') or tc.get('name') or '').strip()
            args = _parse_tool_args(fn.get('arguments') if 'arguments' in fn else tc.get('arguments'))
            event_seq += 1
            body_text = ''
            is_strong = bool(_CONTRACT_VERIFIER_NAME_RE.search(name))
            is_sqlite = False
            is_sqlite_art = False
            if name == 'bash':
                bash_calls += 1
                body_text = str(args.get('cmd') or args.get('command') or '')
                if _text_has_strong_contract_verification(body_text):
                    is_strong = True
                elif _SQLITE_VERIFY_RE.search(body_text):
                    is_sqlite = True
                    is_sqlite_art = bool(_SQLITE_OUTPUT_VERIFY_RE.search(body_text))
            elif name in _FILE_TOOLS:
                file_tool_calls += 1
            elif name in _RLM_TOOLS:
                rlm_primitive_calls += 1
                if name == 'askBatch':
                    ask_batch_calls += 1
                    uses_parallel = True
                elif name == 'spawnInspector':
                    spawn_inspector_calls += 1
                elif name == 'compressOutput':
                    compress_output_calls += 1
            elif name == 'eval':
                eval_calls += 1
                body_text = str(args.get('code') or '')
                if args.get('finish') is True:
                    uses_finish_eval = True
                if body_text:
                    if _text_has_strong_contract_verification(body_text):
                        is_strong = True
                    elif _SQLITE_VERIFY_RE.search(body_text):
                        is_sqlite = True
                        is_sqlite_art = bool(_SQLITE_OUTPUT_VERIFY_RE.search(body_text))
                    turn_nl = len(_NL_CALL_RE.findall(body_text))
                    if turn_nl == 0:
                        turn_nl = len(_AWAIT_SUBCALL_RE.findall(body_text))
                    nl_subcalls += turn_nl
                    rlm_hits = _RLM_PRIMITIVE_RE.findall(body_text)
                    if rlm_hits:
                        rlm_primitive_calls += len(rlm_hits)
                        ab_hits = len(_ASK_BATCH_RE.findall(body_text))
                        si_hits = len(_SPAWN_INSPECTOR_RE.findall(body_text))
                        co_hits = len(_COMPRESS_OUTPUT_RE.findall(body_text))
                        ask_batch_calls += ab_hits
                        spawn_inspector_calls += si_hits
                        compress_output_calls += co_hits
                        if ab_hits > 0:
                            uses_parallel = True
                    if _PARALLEL_RE.search(body_text):
                        uses_parallel = True
                    eval_mounted_helper_calls += len(_MOUNTED_TS_HELPER_CALL_RE.findall(body_text))
            else:
                # Other exec/verifier tools (e.g. shell/run_command/mounted verifier procedures)
                body_text = str(args.get('cmd') or args.get('command') or args.get('code') or '')
                if body_text:
                    if _text_has_strong_contract_verification(body_text):
                        is_strong = True
                    elif _SQLITE_VERIFY_RE.search(body_text):
                        is_sqlite = True
                        is_sqlite_art = bool(_SQLITE_OUTPUT_VERIFY_RE.search(body_text))

            is_edit = _tool_call_is_edit_or_write(name, args, body_text)
            verify_events.append((event_seq, is_edit, is_strong, is_sqlite, is_sqlite_art))

    last_edit_idx = max((ev[0] for ev in verify_events if ev[1]), default=-1)
    for ev_idx, _is_edit, is_strong, is_sqlite, is_sqlite_art in verify_events:
        if is_strong:
            if last_edit_idx < 0 or ev_idx >= last_edit_idx:
                contract_verify_checks += 1
        elif is_sqlite:
            # Read-only sqlite3 SELECT/PRAGMA/EXPLAIN counts ONLY after the final edit/write
            # OR when explicitly verifying an output artifact/assertion (never bare pre-edit exploration).
            if last_edit_idx >= 0:
                if ev_idx > last_edit_idx:
                    contract_verify_checks += 1
            elif is_sqlite_art:
                contract_verify_checks += 1

    mounted_proc_calls = eval_mounted_helper_calls
    if isinstance(scored_row, Mapping):
        called_procs = scored_row.get('calledProcedures') or ()
        for proc in called_procs:
            if _CONTRACT_VERIFIER_NAME_RE.search(str(proc or '')):
                contract_verify_checks += 1
        mounted_proc_calls += (
            int(scored_row.get('called_procedures_count') or len(called_procs))
            + int(scored_row.get('nested_child_calls') or scored_row.get('nestedChildCalls') or 0)
        )

    # Real between-call Neuralese exchanges from execution_graph (never from text markers!).
    neuralese_exchanges = 0
    if scored_row and isinstance(scored_row.get('execution_graph'), list) and scored_row['execution_graph']:
        try:
            from .task_rollouts import neuralese_exchanges as count_exchanges

            neuralese_exchanges = int(count_exchanges(dict(scored_row), captured=False))
        except Exception:
            # Fallback structural check over execution_graph nodes if validation module unavailable
            eg = scored_row.get('execution_graph') or []
            writers = {
                str(n.get('block')): str(n.get('turn') or n.get('call_id') or '')
                for n in eg
                if isinstance(n, Mapping) and n.get('kind') == 'block_write' and n.get('block')
                and n.get('source_kind') not in {'soft-instruction', 'typed-text-argument'}
            }
            for n in eg:
                if isinstance(n, Mapping) and n.get('kind') == 'block_read':
                    blk = str(n.get('block') or '')
                    reader = str(n.get('turn') or n.get('call_id') or '')
                    if blk in writers and writers[blk] != reader:
                        neuralese_exchanges += 1

    # Repeated actions from task_rollouts execution_efficiency/efficiency or rollout_math.
    repeated_actions = 0
    raw_reward = (scored_row or {}).get('reward')
    eff: Mapping[str, Any] | None = None
    if isinstance(raw_reward, Mapping):
        for eff_key in ('execution_efficiency', 'efficiency'):
            cand = raw_reward.get(eff_key)
            if isinstance(cand, Mapping) and cand.get('repeated_actions') is not None:
                eff = cand
                break
    if eff is None and isinstance(scored_row, Mapping):
        top_eff = scored_row.get('execution_efficiency')
        if isinstance(top_eff, Mapping) and top_eff.get('repeated_actions') is not None:
            eff = top_eff
    if eff is not None:
        repeated_actions = int(eff.get('repeated_actions') or 0)
    elif source_turns:
        try:
            from .rollout_math import execution_efficiency_counters

            # Tinker proxy captures lack explicit invocation_id; synthesize a stable key per invocation prefix
            # so cross-turn identical no-progress repeats in the same invocation are still detected on timeouts.
            norm_turns: list[dict[str, Any]] = []
            sig_to_inv: dict[str, str] = {}
            for t in source_turns:
                td = dict(t)
                if not (isinstance(td.get('invocation_id'), str) and td['invocation_id']):
                    msgs = td.get('messages')
                    if isinstance(msgs, list) and msgs:
                        sig = json.dumps(msgs[:2], sort_keys=True, ensure_ascii=False, default=str)
                    else:
                        sig = str(td.get('invocation_role') or 'root')
                    td['invocation_id'] = sig_to_inv.setdefault(sig, f'__synth_inv_{len(sig_to_inv)}')
                norm_turns.append(td)
            repeated_actions = int(execution_efficiency_counters(norm_turns).get('repeated_actions') or 0)
        except Exception:
            repeated_actions = 0

    return IdiomaticSignals(
        natlang_eval_calls=eval_calls,
        nl_subcalls=nl_subcalls,
        child_invocations=len(child_invocations),
        neuralese_exchanges=neuralese_exchanges,
        bash_calls=bash_calls,
        repeated_actions=repeated_actions,
        uses_parallel=uses_parallel,
        uses_finish_eval=uses_finish_eval,
        file_tool_calls=file_tool_calls,
        rlm_primitive_calls=rlm_primitive_calls,
        mounted_proc_calls=mounted_proc_calls,
        ask_batch_calls=ask_batch_calls,
        spawn_inspector_calls=spawn_inspector_calls,
        compress_output_calls=compress_output_calls,
        contract_verify_checks=contract_verify_checks,
    )


def compute_idiomatic_bonus(
    signals: IdiomaticSignals,
    *,
    passed: bool,
    timed_out: bool = False,
    cap: float = 0.05,
) -> float:
    """Compute a strictly pass-only, capped bonus in ``[0, cap]`` for idiomatic Natlang usage.

    Rewards real between-call Neuralese exchanges, clean ``nl`` / mounted procedure / RLM primitive composition,
    structured file tools, and ``eval`` usage (including when paired with ``bash`` for test runners / sqlite3),
    while keeping pure raw ``bash`` loops at 0. Never applies on failing or timed-out episodes and never pushes a
    passing episode below its base pass reward.
    """
    c = float(cap or 0.0)
    if c <= 0.0 or not passed or timed_out:
        return 0.0
    # Pure raw bash without Natlang, RLM, mounted procedure, or structured file tools earns 0 idiomatic bonus.
    if (
        signals.bash_calls > 0
        and signals.natlang_eval_calls == 0
        and signals.child_invocations == 0
        and signals.nl_subcalls == 0
        and signals.rlm_primitive_calls == 0
        and signals.mounted_proc_calls == 0
        and signals.file_tool_calls == 0
    ):
        return 0.0

    score_frac = 0.0
    if signals.neuralese_exchanges > 0:
        score_frac += 0.40
    if signals.child_invocations > 0 or signals.nl_subcalls > 0 or signals.mounted_proc_calls > 0:
        score_frac += 0.35 if signals.repeated_actions == 0 else 0.15
    if signals.rlm_primitive_calls > 0:
        score_frac += 0.30 if signals.repeated_actions == 0 else 0.15
    if signals.natlang_eval_calls > 0:
        if signals.bash_calls == 0:
            score_frac += 0.25 if signals.repeated_actions == 0 else 0.10
        else:
            # Reward verified passes combining eval with bash (e.g. pytest/sqlite3) instead of zeroing out.
            score_frac += 0.20 if signals.repeated_actions == 0 else 0.10
    elif signals.uses_parallel and signals.bash_calls == 0:
        score_frac += 0.15
    if signals.file_tool_calls > 0 and signals.repeated_actions == 0:
        score_frac += 0.15

    # Dampen if brute-force bash dominates over structured Natlang/RLM/file calls.
    structured_calls = (
        signals.natlang_eval_calls
        + signals.child_invocations
        + signals.rlm_primitive_calls
        + signals.mounted_proc_calls
        + signals.file_tool_calls
    )
    if signals.bash_calls >= 3 and signals.bash_calls > structured_calls:
        score_frac *= 0.5
    if signals.repeated_actions >= 2:
        score_frac *= 0.5

    return c * _clamp01(score_frac)


def compute_contract_verify_bonus(
    signals: IdiomaticSignals,
    *,
    passed: bool,
    timed_out: bool = False,
    cap: float = 0.03,
    explicit_verified: bool = False,
) -> float:
    """Strictly pass-only bonus (default ``0.03``, opt-out ``0.0``) when a passing episode ran an
    independent contract/edge-case verification check (e.g., ``sqliteVerifier``, ``polyglotBuildTest``,
    ``pytest``, or inline type/boundary assertions) AFTER its final edit/write or against its final
    output artifact. NEVER rewards failed or timed-out attempts."""
    c = float(cap or 0.0)
    if c <= 0.0 or not passed or timed_out:
        return 0.0
    if signals.repeated_actions >= 2:
        return 0.0
    if explicit_verified or signals.contract_verify_checks > 0:
        return c
    return 0.0


MAX_EXOSKELETON_LEVERAGE_CAP = 0.04


def compute_exoskeleton_leverage_bonus(
    signals: IdiomaticSignals,
    *,
    passed: bool,
    timed_out: bool = False,
    cap: float = 0.04,
) -> float:
    """Strictly pass-only bonus (default ``0.04``, capped at ``<= 0.04``, strictly dominated by pass) when a
    passing episode genuinely leverages NatLang's differentiable exoskeleton: mounted domain helpers
    (``mounted_proc_calls``), RLM primitives (``askBatch`` / ``spawnInspector`` / ``compressOutput`` /
    ``iterateOn`` via ``rlm_primitive_calls``), or real between-call ``neuralese_exchanges``.
    NEVER rewards failed, timed-out, or looping episodes."""
    c = min(MAX_EXOSKELETON_LEVERAGE_CAP, max(0.0, float(cap or 0.0)))
    if c <= 0.0 or not passed or timed_out:
        return 0.0
    if signals.repeated_actions >= 2:
        return 0.0
    score_frac = 0.0
    if signals.mounted_proc_calls > 0:
        score_frac += 0.50
    if signals.ask_batch_calls > 0 or signals.spawn_inspector_calls > 0 or signals.rlm_primitive_calls > 0:
        score_frac += 0.40
    if signals.neuralese_exchanges > 0:
        score_frac += 0.50
    if score_frac <= 0.0:
        return 0.0
    return c * _clamp01(score_frac)


def _episode_delegation_mode(ep: Mapping[str, Any]) -> str | None:
    """Resolve effective delegation mode (`solo` / `balanced` / `heavy`) from episode fields or control tags."""
    direct = normalize_delegation_mode(ep.get('delegation_mode') or ep.get('delegation'))
    if direct is not None:
        return direct
    tag_parsed = parse_control_metadata_tag(str(ep.get('control_tag') or ''))
    if tag_parsed is not None:
        return tag_parsed['delegation']
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) and turns:
        t0 = turns[0]
        if isinstance(t0, Mapping):
            t_direct = normalize_delegation_mode(t0.get('delegation_mode') or t0.get('delegation'))
            if t_direct is not None:
                return t_direct
            t_tag = parse_control_metadata_tag(str(t0.get('control_tag') or ''))
            if t_tag is not None:
                return t_tag['delegation']
            ctrl = extract_control_metadata_from_messages(t0.get('messages'))
            if ctrl is not None:
                return ctrl['delegation']
    return None


def _episode_prompt_context_chars(ep: Mapping[str, Any]) -> int:
    """Estimate prompt/context size in characters for long-context heavy-delegation shaping."""
    best = max(
        int(ep.get('prompt_chars') or 0),
        int(ep.get('context_chars') or 0),
        int(ep.get('input_chars') or 0),
    )
    prompt_val = ep.get('prompt')
    if isinstance(prompt_val, str):
        best = max(best, len(prompt_val))
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) and turns:
        t0 = turns[0]
        if isinstance(t0, Mapping) and isinstance(t0.get('messages'), list):
            msg_chars = 0
            for m in t0['messages']:
                if not isinstance(m, Mapping):
                    continue
                content = m.get('content')
                if isinstance(content, str):
                    msg_chars += len(content)
                elif isinstance(content, list):
                    for part in content:
                        if isinstance(part, Mapping) and isinstance(part.get('text'), str):
                            msg_chars += len(part['text'])
            best = max(best, msg_chars)
    return best


def is_heavy_long_context_or_multi_item(
    ep: Mapping[str, Any] | None,
    *,
    min_chars: int = HEAVY_LONG_CONTEXT_CHARS,
) -> bool:
    """Identify long-context (prompt/context >= 12k chars) or OOLONG / map-reduce / multi-item tasks."""
    if not isinstance(ep, Mapping):
        return False
    if ep.get('is_heavy_long_context') is not None:
        return bool(ep['is_heavy_long_context'])
    if ep.get('is_long_context') is True or ep.get('is_multi_item') is True:
        return True
    if int(ep.get('item_count') or 0) >= 8:
        return True
    if _episode_prompt_context_chars(ep) >= int(min_chars):
        return True
    hay = ' '.join(
        str(ep.get(k) or '')
        for k in ('task_id', 'id', 'family', 'task_family', 'suite', 'benchmark')
    ).lower()
    tags = ' '.join(str(t).lower() for t in (ep.get('tags') or ()))
    combined = f'{hay} {tags}'
    return any(kw in combined for kw in _HEAVY_LONG_CONTEXT_KEYWORDS)


def _episode_child_delegation_calls(ep: Mapping[str, Any], sig: IdiomaticSignals) -> int:
    """Count real child / RLM delegation calls (`child_invocations`, `askBatch`, `spawnInspector`, `compressOutput`, worker calls)."""
    from_sig = (
        int(sig.child_invocations)
        + int(sig.ask_batch_calls)
        + int(sig.spawn_inspector_calls)
        + int(sig.rlm_primitive_calls)
    )
    from_ep = max(
        int(ep.get('child_calls') or 0),
        int(ep.get('nested_child_calls') or 0),
        int(ep.get('ask_batch_calls') or 0),
        int(ep.get('spawn_inspector_calls') or 0),
        int(ep.get('worker_calls_total') or ep.get('worker_calls') or 0),
    )
    return max(from_sig, from_ep)


def _episode_peak_turn_tokens(ep: Mapping[str, Any]) -> int:
    """Extract peak single-turn context footprint (prompt + completion) across turns, or 0 if per-turn counts are absent."""
    turns = ep.get('turns')
    if not isinstance(turns, Sequence) or isinstance(turns, (str, bytes)) or not turns:
        return 0
    peak = 0
    for t in turns:
        if not isinstance(t, Mapping):
            continue
        pt = int(t.get('prompt_tokens') or len(t.get('prompt_token_ids') or t.get('prompt_ids') or ()))
        ct = int(t.get('completion_tokens') or len(t.get('completion_token_ids') or t.get('completion_ids') or ()))
        if pt + ct > peak:
            peak = pt + ct
    return peak


def _episode_total_tokens(ep: Mapping[str, Any]) -> int:
    """Extract total token footprint (prompt + completion) for un-delegated bloat gating."""
    if ep.get('total_tokens') is not None:
        return int(ep['total_tokens'] or 0)
    p_toks = int(ep.get('prompt_tokens') or 0)
    c_toks = int(ep.get('completion_tokens') or ep.get('inkling_completion_tokens') or ep.get('inkling_tokens') or 0)
    if p_toks + c_toks > 0:
        return p_toks + c_toks
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) and turns:
        return sum(
            int(t.get('prompt_tokens') or len(t.get('prompt_ids') or ()))
            + int(t.get('completion_tokens') or len(t.get('completion_ids') or ()))
            for t in turns
            if isinstance(t, Mapping)
        )
    return 0


def _episode_inkling_tokens(ep: Mapping[str, Any]) -> int:
    """Extract Inkling-only completion token count for one episode (excluding delegated worker tokens)."""
    for key in ('inkling_completion_tokens', 'inkling_tokens'):
        if ep.get(key) is not None:
            return int(ep[key])
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) and turns:
        ink_turns = [t for t in turns if isinstance(t, Mapping) and str(t.get('actor_role') or 'inkling') != 'worker']
        if ink_turns:
            return sum(int(t.get('completion_tokens') or len(t.get('completion_ids') or ())) for t in ink_turns)
    return int(ep.get('completion_tokens') or ep.get('total_tokens') or 0)


def _episode_has_delegation(ep: Mapping[str, Any]) -> bool:
    """Return True if the episode invoked a delegated worker or carries a positive ``worker_delegation`` component."""
    if int(ep.get('worker_calls_total') or ep.get('worker_calls') or 0) > 0:
        return True
    if int(ep.get('worker_completion_tokens') or ep.get('worker_tokens') or 0) > 0:
        return True
    sc = ep.get('rubric_score')
    if isinstance(sc, RubricScore) and float(sc.components.get('worker_delegation') or 0.0) > 0.0:
        return True
    return False


def _episode_repeated_actions(ep: Mapping[str, Any]) -> int:
    """Extract repeated no-progress action count for one episode."""
    if ep.get('repeated_actions') is not None:
        return int(ep['repeated_actions'] or 0)
    sig_raw = ep.get('idiomatic_signals')
    if isinstance(sig_raw, IdiomaticSignals):
        return int(sig_raw.repeated_actions or 0)
    if isinstance(sig_raw, Mapping) and sig_raw.get('repeated_actions') is not None:
        return int(sig_raw.get('repeated_actions') or 0)
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) and turns:
        return int(extract_idiomatic_signals(turns).repeated_actions)
    return 0


def _episode_turn_count(ep: Mapping[str, Any]) -> int:
    """Extract total turn / model-call count for one episode."""
    turns = ep.get('turns')
    n_turns = len(turns) if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)) else 0
    return max(
        n_turns,
        int(ep.get('model_calls') or 0),
        int(ep.get('inkling_calls') or 0),
    )


def _episode_completion_tokens(ep: Mapping[str, Any]) -> int:
    """Extract total completion tokens across root + delegated turns for one episode."""
    direct = int(ep.get('completion_tokens') or 0)
    if direct > 0:
        return direct
    inkling = int(ep.get('inkling_completion_tokens') or 0)
    worker = int(ep.get('worker_completion_tokens') or 0)
    if inkling + worker > 0:
        return inkling + worker
    turns = ep.get('turns')
    if isinstance(turns, Sequence) and not isinstance(turns, (str, bytes)):
        return sum(
            int(t.get('completion_tokens') or len(t.get('completion_token_ids') or ()))
            for t in turns
            if isinstance(t, Mapping)
        )
    return 0


BUDGET_EXHAUSTION_OUTCOMES = frozenset((
    'budget_exhaustion',
    'repetition',
    'timeout',
    'timed_out',
    'high_turn_context_rot',
))
LOOPING_FAILURE_REPEATED_ACTIONS = 4
HIGH_TURN_ROT_TURNS = 20
HIGH_TOKEN_ROT_TOKENS = 250_000
HIGH_PEAK_TURN_ROT_TOKENS = 64_000
HIGH_COMPLETION_ROT_TOKENS = 24_000
BLOATED_PASS_TURNS = 12
BLOATED_PASS_MAX_TURNS = 24
BLOATED_PASS_TOKENS = 250_000
BLOATED_PASS_MAX_TOKENS = 500_000
BLOATED_PASS_PEAK_TURN_TOKENS = 56_000
BLOATED_PASS_MAX_PEAK_TURN_TOKENS = 112_000
BLOATED_PASS_COMPLETION_TOKENS = 10_000
BLOATED_PASS_MAX_COMPLETION_TOKENS = 24_000
BLOATED_PASS_REWARD_FLOOR = 0.85
DEFAULT_BLOATED_PASS_PENALTY = 0.12
ALL_PASS_GATED_RUBRIC_BONUSES = (
    'efficiency',
    'compactness',
    'inkling_efficiency',
    'worker_delegation',
    'nested_proc',
    'kb_used',
)


def _episode_bloat_fraction(
    ep: Mapping[str, Any],
    *,
    soft_turns: int = BLOATED_PASS_TURNS,
    soft_tokens: int = BLOATED_PASS_TOKENS,
    soft_completion_tokens: int = BLOATED_PASS_COMPLETION_TOKENS,
) -> float:
    """Compute smooth context-rot bloat severity in ``[0.0, 1.0]`` for a passing episode.

    Checks turn count, total context tokens, AND completion-token (``<think>``/output) bloat.
    Uses ``2x`` thresholds on ``evolve_architect`` (which runs Task 1 + Architect + retry + Task 2 transfer)
    so multi-stage living-domain episodes are judged fairly against their actual budget.
    """
    sc = ep.get('rubric_score')
    rk = str(ep.get('rubric_kind') or (sc.family if isinstance(sc, RubricScore) else '') or '').strip().lower()
    mult = 2.0 if rk == 'evolve_architect' else 1.0
    eff_soft_turns = max(4.0, float(soft_turns) * mult)
    turn_span = max(4.0, float(max(BLOATED_PASS_MAX_TURNS - BLOATED_PASS_TURNS, 4)) * mult)
    eff_soft_tokens = max(10_000.0, float(soft_tokens) * mult)
    tok_span = max(10_000.0, float(max(BLOATED_PASS_MAX_TOKENS - BLOATED_PASS_TOKENS, 50_000)) * mult)
    eff_soft_comp = max(2_000.0, float(soft_completion_tokens) * mult)
    comp_span = max(2_000.0, float(max(BLOATED_PASS_MAX_COMPLETION_TOKENS - BLOATED_PASS_COMPLETION_TOKENS, 4_000)) * mult)

    n_turns = float(_episode_turn_count(ep))
    peak_turn = float(_episode_peak_turn_tokens(ep))
    comp_tokens = float(_episode_completion_tokens(ep))
    turn_frac = _clamp01((n_turns - eff_soft_turns) / turn_span) if n_turns > eff_soft_turns else 0.0
    if peak_turn > 0.0:
        # Measure true single-turn context-window growth (peak single-turn prompt+completion tokens)
        # rather than multiplying the static KV-cached Turn-0 system prompt by n_turns.
        eff_soft_peak = max(16_000.0, float(BLOATED_PASS_PEAK_TURN_TOKENS) * mult)
        peak_span = max(16_000.0, float(max(BLOATED_PASS_MAX_PEAK_TURN_TOKENS - BLOATED_PASS_PEAK_TURN_TOKENS, 24_000)) * mult)
        tok_frac = _clamp01((peak_turn - eff_soft_peak) / peak_span) if peak_turn > eff_soft_peak else 0.0
    else:
        # When per-turn peaks are unavailable, never penalize summed static prompt tokens:
        # fall back to completion_tokens (actual generated verbosity) only.
        tok_frac = 0.0
    comp_frac = _clamp01((comp_tokens - eff_soft_comp) / comp_span) if comp_tokens > eff_soft_comp else 0.0
    return max(turn_frac, tok_frac, comp_frac)


def apply_tinker_reward_shaping(
    episodes: Sequence[dict[str, Any]],
    *,
    concise_pass_bonus: float = 0.0,
    idiomatic_bonus: float = 0.0,
    concise_all_pass: bool = False,
    shape_all_pass: bool = False,
    max_total_shaping_bonus: float = 0.15,
    gate_redundant_delegation: bool = True,
    budget_exhaustion_penalty: float = 0.10,
    bloated_pass_penalty: float = 0.0,
    bloated_pass_turns: int = BLOATED_PASS_TURNS,
    bloated_pass_tokens: int = BLOATED_PASS_TOKENS,
    contract_verify_bonus: float = 0.03,
    exoskeleton_leverage_bonus: float = 0.04,
    delegation_heavy_child_bonus: float = 0.03,
    heavy_long_context_chars: int = HEAVY_LONG_CONTEXT_CHARS,
    undelegated_bloat_tokens: int = UNDELEGATED_BLOAT_TOKENS,
    undelegated_bloat_cap: float = 0.03,
) -> list[dict[str, Any]]:
    """Apply pass-only token/call conciseness, idiomatic Natlang shaping, mixed-delegation gating, and budget-exhaustion penalty to one group.

    Invariants preserved:
      1. Pass-only: failing and timed-out episodes receive 0.0 shaping bonus.
      2. All-pass micro-bonus gate (``shape_all_pass=False``, default): when every episode in a multi-episode group
         passes, rubric micro-bonuses (``efficiency``, ``compactness``, ``inkling_efficiency``, ``worker_delegation``)
         and ``idiomatic_bonus`` are withheld/zeroed so tiny call/token differences do not create spurious intra-group
         reward spread that GRPO Z-score normalization amplifies into full policy gradients.
      3. Mixed-delegation gate (``gate_redundant_delegation=True``, default): when a passing group contains BOTH
         delegated and non-delegated passes (in a mixed pass/fail group, or when ``shape_all_pass=True``), any
         delegated pass whose Inkling token usage is ``>=`` the best non-delegated pass has its ``worker_delegation``
         bonus zeroed out so redundant child calls earn ``0.0`` extra credit.
      4. Concise pass bonus ranks passing episodes on combined fewer model calls (50%) and fewer completion tokens
         (50%), applied strictly on mixed (pass + fail) groups by default (``concise_all_pass=False``) so all-pass
         groups never suffer ``</think>`` collapse (matching ``grpo.apply_concise_pass_bonus``).
      5. Budget exhaustion / repetition / action-loop penalty (``budget_exhaustion_penalty=0.10`` default, ``0.0``
         opt-out): ONLY when a group contains >= 1 passing episode AND >= 1 failing episode that hit
         ``budget_exhaustion``/``repetition`` OR ``repeated_actions >= 4`` (including wall-clock timeouts before
         ``max_model_requests``), subtracts ``budget_exhaustion_penalty`` from the exhausted/looping episodes.
         Zero-pass groups are NEVER penalized so GRPO/GSPO normalization can never manufacture positive advantage
         on failed early-exit wrong answers.
      6. Counterfactual lift groups (whose reward is lift in ``[-1, 1]``) and memetic anchor groups are never shifted.
      7. Total shaping bonus per episode is capped by ``max_total_shaping_bonus`` so pass/fail correctness strictly
         dominates every partial failure.
    """
    if not episodes:
        return list(episodes)

    # Never distort counterfactual lift / memetic anchor groups.
    if any(ep.get('rubric_kind') == 'counterfactual_lift' or ep.get('anchor') is not None for ep in episodes):
        return list(episodes)

    passing = [ep for ep in episodes if bool(ep.get('passed')) and not bool(ep.get('timed_out'))]
    failing = [ep for ep in episodes if not bool(ep.get('passed')) or bool(ep.get('timed_out'))]
    is_all_pass_group = len(episodes) >= 2 and not failing and len(passing) == len(episodes)

    # 0a. All-pass micro-bonus gate: strip call/token/char/delegation rubric micro-bonuses on all-pass groups
    # so 0.0004 token/char jitter can never manufacture intra-group GRPO spread.
    if is_all_pass_group and not shape_all_pass:
        for ep in passing:
            sc = ep.get('rubric_score')
            stripped = 0.0
            if isinstance(sc, RubricScore):
                new_comps = dict(sc.components)
                stripped_arch = 0.0
                for bonus_key in ALL_PASS_GATED_RUBRIC_BONUSES:
                    val = float(new_comps.get(bonus_key) or 0.0)
                    if val > 0.0:
                        stripped += val
                        new_comps[bonus_key] = 0.0
                        if bonus_key in ('nested_proc', 'kb_used'):
                            stripped_arch += val
                if stripped_arch > 0.0 and 'architecture' in new_comps:
                    new_comps['architecture'] = max(0.0, float(new_comps['architecture'] or 0.0) - stripped_arch)
                if stripped > 0.0:
                    ep['reward'] = float(ep['reward']) - stripped
                    ep['all_pass_micro_bonuses_zeroed'] = True
                    new_comps['all_pass_micro_bonuses_zeroed'] = 1.0
                    ep['rubric_score'] = RubricScore(
                        family=sc.family,
                        reward=float(ep['reward']),
                        passed=sc.passed,
                        timed_out=sc.timed_out,
                        components=new_comps,
                    )
            else:
                for bonus_key in ALL_PASS_GATED_RUBRIC_BONUSES:
                    val = float(ep.get(bonus_key) or 0.0)
                    if val > 0.0:
                        stripped += val
                if stripped > 0.0:
                    ep['reward'] = float(ep['reward']) - stripped
                    ep['all_pass_micro_bonuses_zeroed'] = True

    # 0. Mixed-delegation redundant-worker gate: zero out worker_delegation when Inkling tokens >= best non-delegated pass.
    # Exempt explicit delegation_mode='heavy' groups where parallel fan-out is intentionally conditioned.
    is_heavy_deleg_group = any(
        normalize_delegation_mode(ep.get('delegation_mode')) == 'heavy' for ep in episodes
    )
    if gate_redundant_delegation and not is_heavy_deleg_group and len(passing) >= 2 and (not is_all_pass_group or shape_all_pass):
        non_deleg_passes = [ep for ep in passing if not _episode_has_delegation(ep)]
        deleg_passes = [ep for ep in passing if _episode_has_delegation(ep)]
        if non_deleg_passes and deleg_passes:
            best_non_deleg_inkling = min(_episode_inkling_tokens(ep) for ep in non_deleg_passes)
            for ep in deleg_passes:
                if _episode_inkling_tokens(ep) >= best_non_deleg_inkling:
                    sc = ep.get('rubric_score')
                    prev_deleg = 0.0
                    if isinstance(sc, RubricScore):
                        prev_deleg = float(sc.components.get('worker_delegation') or 0.0)
                    elif ep.get('worker_delegation') is not None:
                        prev_deleg = float(ep['worker_delegation'])
                    if prev_deleg > 0.0:
                        ep['reward'] = float(ep['reward']) - prev_deleg
                    ep['worker_delegation_zeroed'] = True
                    if isinstance(sc, RubricScore):
                        new_comps = dict(sc.components)
                        new_comps['worker_delegation'] = 0.0
                        new_comps['worker_delegation_zeroed_redundant'] = 1.0
                        ep['rubric_score'] = RubricScore(
                            family=sc.family,
                            reward=float(ep['reward']),
                            passed=sc.passed,
                            timed_out=sc.timed_out,
                            components=new_comps,
                        )

    # 0b. Explicit budget_exhaustion / repetition / timeout / high-turn context-rot / action-loop penalty
    # (mixed pass/fail groups ONLY; never fire on zero-pass groups where negative penalties would manufacture
    # positive advantage on wrong answers).
    b_pen = max(0.0, float(budget_exhaustion_penalty or 0.0))
    penalized_ids: set[int] = set()
    if b_pen > 0.0 and passing and len(episodes) >= 2:
        exhausted = [
            ep for ep in episodes
            if (not bool(ep.get('passed')) or bool(ep.get('timed_out')))
            and (
                str(ep.get('outcome') or '') in BUDGET_EXHAUSTION_OUTCOMES
                or bool(ep.get('timed_out'))
                or _episode_repeated_actions(ep) >= LOOPING_FAILURE_REPEATED_ACTIONS
                or _episode_turn_count(ep) >= HIGH_TURN_ROT_TURNS
                or (
                    _episode_peak_turn_tokens(ep) >= HIGH_PEAK_TURN_ROT_TOKENS
                    if _episode_peak_turn_tokens(ep) > 0
                    else _episode_total_tokens(ep) >= HIGH_TOKEN_ROT_TOKENS
                )
                or _episode_completion_tokens(ep) >= HIGH_COMPLETION_ROT_TOKENS
            )
        ]
        if exhausted and len(exhausted) < len(episodes):
            penalized_ids = {id(ep) for ep in exhausted}
            for ep in exhausted:
                ep['reward'] = float(ep['reward']) - b_pen
                ep['budget_exhaustion_penalty'] = round(b_pen, 6)
                sc = ep.get('rubric_score')
                if isinstance(sc, RubricScore):
                    new_comps = dict(sc.components)
                    new_comps['budget_exhaustion_penalty'] = round(b_pen, 6)
                    ep['rubric_score'] = RubricScore(
                        family=sc.family,
                        reward=float(ep['reward']),
                        passed=sc.passed,
                        timed_out=sc.timed_out,
                        components=new_comps,
                    )
    for ep in episodes:
        if id(ep) not in penalized_ids:
            ep['budget_exhaustion_penalty'] = 0.0

    c_cap = max(0.0, float(concise_pass_bonus or 0.0))
    i_cap = max(0.0, float(idiomatic_bonus or 0.0))
    cv_cap = max(0.0, float(contract_verify_bonus or 0.0))
    exo_cap = min(MAX_EXOSKELETON_LEVERAGE_CAP, max(0.0, float(exoskeleton_leverage_bonus or 0.0)))
    dh_cap = max(0.0, float(delegation_heavy_child_bonus or 0.0))
    bloat_cap = max(0.0, float(undelegated_bloat_cap or 0.0))
    bp_cap = max(0.0, float(bloated_pass_penalty or 0.0))
    total_cap = max(0.0, float(max_total_shaping_bonus or 0.0))
    if (
        c_cap <= 0.0
        and i_cap <= 0.0
        and cv_cap <= 0.0
        and exo_cap <= 0.0
        and dh_cap <= 0.0
        and bloat_cap <= 0.0
        and bp_cap <= 0.0
    ) or (total_cap <= 0.0 and bloat_cap <= 0.0 and bp_cap <= 0.0):
        for ep in episodes:
            ep.setdefault('bloated_pass_penalty', 0.0)
        return list(episodes)

    # Pre-compute per-episode bloat fractions for passing episodes so all-pass groups ONLY apply
    # bloated_pass_penalty when there is a genuine crisp-vs-bloated contrast (>=1 crisp pass AND >=1 bloated pass).
    bloat_frac_by_id: dict[int, float] = {}
    if bp_cap > 0.0 and passing:
        for ep in passing:
            bloat_frac_by_id[id(ep)] = _episode_bloat_fraction(
                ep,
                soft_turns=int(bloated_pass_turns),
                soft_tokens=int(bloated_pass_tokens),
            )
    can_bloated_pass = False
    if bp_cap > 0.0 and passing:
        if failing:
            can_bloated_pass = any(bf > 0.0 for bf in bloat_frac_by_id.values())
        elif is_all_pass_group and shape_all_pass:
            has_crisp = any(bf <= 0.0 for bf in bloat_frac_by_id.values())
            max_bf = max(bloat_frac_by_id.values(), default=0.0)
            # Only fire on all-pass groups when explicitly opted in via shape_all_pass=True so all-pass
            # groups never manufacture artificial negative advantages on passing rollouts.
            can_bloated_pass = bool(has_crisp and max_bf > 0.0 and (bp_cap * max_bf) >= min(0.05, bp_cap * 0.5))

    # 1. Concise pass bonus (INTELLECT-4 Sec. 3.4.2 serving-cost tokens `n_out + 0.5 * n_new_in`, falling back
    #    to `n_out + 0.05 * prompt_tokens` when cache splits are absent, + fewer model calls).
    concise_map: dict[int, float] = {}
    can_concise = (
        c_cap > 0.0
        and len(passing) >= 2
        and (bool(concise_all_pass) or bool(failing))
    )
    if can_concise:
        def _serving_cost_tokens(ep: Mapping[str, Any]) -> float:
            out_toks = float(ep.get('completion_tokens') or ep.get('total_tokens') or 0.0)
            new_in = ep.get('new_input_tokens')
            if new_in is None:
                new_in = ep.get('uncached_input_tokens')
            if new_in is None and ep.get('prompt_tokens') is not None and ep.get('cached_prompt_tokens') is not None:
                new_in = max(0.0, float(ep['prompt_tokens']) - float(ep['cached_prompt_tokens']))
            if new_in is not None:
                return out_toks + 0.5 * max(0.0, float(new_in or 0.0))
            prompt_toks = float(ep.get('prompt_tokens') or 0.0)
            if prompt_toks <= 0.0 and ep.get('total_tokens') is not None and ep.get('completion_tokens') is not None:
                prompt_toks = max(0.0, float(ep['total_tokens']) - float(ep['completion_tokens']))
            return out_toks + 0.05 * max(0.0, prompt_toks)

        toks = [_serving_cost_tokens(ep) for ep in passing]
        calls = [int(ep.get('model_calls') or len(ep.get('turns') or ())) for ep in passing]
        t_lo, t_hi = min(toks), max(toks)
        c_lo, c_hi = min(calls), max(calls)
        has_tok_span = t_hi > t_lo
        has_call_span = c_hi > c_lo
        if has_tok_span or has_call_span:
            for ep, tok, ncall in zip(passing, toks, calls):
                t_score = ((t_hi - tok) / float(t_hi - t_lo)) if has_tok_span else 0.0
                c_score = ((c_hi - ncall) / float(c_hi - c_lo)) if has_call_span else 0.0
                if has_tok_span and has_call_span:
                    frac = 0.5 * t_score + 0.5 * c_score
                elif has_tok_span:
                    frac = t_score
                else:
                    frac = c_score
                concise_map[id(ep)] = c_cap * _clamp01(frac)

    # 2. Apply idiomatic, concise, pass-only contract verification, and heavy-delegation child-use shaping
    #    with strict caps and RubricScore provenance.
    can_idiomatic = i_cap > 0.0 and (bool(shape_all_pass) or not is_all_pass_group)
    can_cv = cv_cap > 0.0 and (bool(shape_all_pass) or not is_all_pass_group)
    can_exo = exo_cap > 0.0 and (bool(shape_all_pass) or not is_all_pass_group)
    for ep in episodes:
        passed = bool(ep.get('passed'))
        timed_out = bool(ep.get('timed_out'))
        cb = concise_map.get(id(ep), 0.0) if (passed and not timed_out) else 0.0
        sig_raw = ep.get('idiomatic_signals')
        if isinstance(sig_raw, IdiomaticSignals):
            sig = sig_raw
        elif isinstance(sig_raw, Mapping):
            sig = IdiomaticSignals(**{k: sig_raw[k] for k in IdiomaticSignals.__dataclass_fields__ if k in sig_raw})
        else:
            sig = extract_idiomatic_signals(ep.get('turns') or ())
            ep['idiomatic_signals'] = sig.to_dict()

        ib = compute_idiomatic_bonus(sig, passed=passed, timed_out=timed_out, cap=i_cap) if can_idiomatic else 0.0
        explicit_cv = bool(ep.get('contract_verified')) or int(ep.get('contract_verify_checks') or 0) > 0
        cvb = (
            compute_contract_verify_bonus(
                sig,
                passed=passed,
                timed_out=timed_out,
                cap=cv_cap,
                explicit_verified=explicit_cv,
            )
            if can_cv
            else 0.0
        )
        exob = (
            compute_exoskeleton_leverage_bonus(
                sig,
                passed=passed,
                timed_out=timed_out,
                cap=exo_cap,
            )
            if can_exo
            else 0.0
        )

        # Heavy-delegation child-use shaping on long-context / multi-item (e.g. >=12k chars or OOLONG/map-reduce) tasks.
        dhb = 0.0
        bloat_pen = 0.0
        bp_pen = 0.0
        is_heavy_lc = (
            _episode_delegation_mode(ep) == 'heavy'
            and is_heavy_long_context_or_multi_item(ep, min_chars=heavy_long_context_chars)
        )
        if is_heavy_lc and passed and not timed_out:
            child_calls = _episode_child_delegation_calls(ep, sig)
            tot_tokens = _episode_total_tokens(ep)
            if child_calls > 0 and sig.repeated_actions < 2 and dh_cap > 0.0:
                dhb = dh_cap
            elif child_calls == 0 and tot_tokens > int(undelegated_bloat_tokens) and bloat_cap > 0.0:
                # Cap un-delegated bloat on >200k-token heavy long-context solves while keeping pass >> fail.
                cb = 0.0
                ib = 0.0
                bloat_pen = min(bloat_cap, max(0.0, float(ep['reward']) - 0.95))

        # General bloated-pass context-rot discount: penalize rambling high-turn/high-token passes
        # while strictly preserving pass dominance (floor >= BLOATED_PASS_REWARD_FLOOR = 0.85 >> fail).
        if can_bloated_pass and passed and not timed_out:
            bf = bloat_frac_by_id.get(id(ep), 0.0)
            if bf > 0.0:
                cb = 0.0
                bp_pen = min(
                    bp_cap * bf,
                    max(0.0, float(ep['reward']) - bloat_pen - BLOATED_PASS_REWARD_FLOOR),
                )

        raw_total = cb + ib + cvb + exob + dhb
        if total_cap > 0.0 and raw_total > total_cap and raw_total > 0.0:
            scale = total_cap / raw_total
            cb *= scale
            ib *= scale
            cvb *= scale
            exob *= scale
            dhb *= scale
        elif total_cap <= 0.0:
            cb = ib = cvb = exob = dhb = 0.0
        added = cb + ib + cvb + exob + dhb
        # Preserve strict dominance of direct Task-1 pass (>= 1.0 + transfer) over fail-then-repair in evolve_architect:
        # shaping bonuses must never push a fail-then-repair episode to or above the direct-pass floor.
        sc = ep.get('rubric_score')
        if (
            added > 0.0
            and str(ep.get('rubric_kind') or (sc.family if isinstance(sc, RubricScore) else '')) == 'evolve_architect'
            and ep.get('initial_passed') is False
            and passed
        ):
            t_comp = float(sc.components.get('transfer') or 0.0) if isinstance(sc, RubricScore) else (
                0.35 if ep.get('transfer_passed') is True else 0.0
            )
            repair_cap = 0.94 + t_comp
            headroom = max(0.0, repair_cap - float(ep['reward']))
            if added > headroom:
                scale = headroom / added if added > 0.0 else 0.0
                cb *= scale
                ib *= scale
                cvb *= scale
                exob *= scale
                dhb *= scale
                added = cb + ib + cvb + exob + dhb

        ep['concise_pass_bonus'] = round(cb, 6)
        ep['idiomatic_bonus'] = round(ib, 6)
        ep['contract_verify_bonus'] = round(cvb, 6)
        ep['exoskeleton_leverage_bonus'] = round(exob, 6)
        ep['delegation_heavy_child_bonus'] = round(dhb, 6)
        ep['undelegated_bloat_penalty'] = round(bloat_pen, 6)
        ep['bloated_pass_penalty'] = round(bp_pen, 6)
        net_delta = added - bloat_pen - bp_pen
        if net_delta != 0.0:
            ep['reward'] = float(ep['reward']) + net_delta
        if isinstance(sc, RubricScore):
            new_comps = dict(sc.components)
            new_comps['concise_pass_bonus'] = round(cb, 6)
            new_comps['idiomatic_bonus'] = round(ib, 6)
            new_comps['contract_verify_bonus'] = round(cvb, 6)
            new_comps['exoskeleton_leverage_bonus'] = round(exob, 6)
            new_comps['delegation_heavy_child_bonus'] = round(dhb, 6)
            new_comps['undelegated_bloat_penalty'] = round(bloat_pen, 6)
            new_comps['bloated_pass_penalty'] = round(bp_pen, 6)
            ep['rubric_score'] = RubricScore(
                family=sc.family,
                reward=float(ep['reward']),
                passed=sc.passed,
                timed_out=sc.timed_out,
                components=new_comps,
            )

    return list(episodes)


# --------------------------------------------------------------------------- Rubric 1: Real-Repo SWE Call Trees


def score_repo_swe_rubric(
    *,
    all_tests_passed: bool,
    timed_out: bool = False,
    truncated: bool = False,
    newly_passing_tests: int = 0,
    total_target_tests: int = 0,
    regressed_tests: int = 0,
    model_calls: int | None = None,
    call_budget: int | None = None,
    completion_tokens: int | None = None,
    token_budget: int | None = None,
    max_partial_credit: float = 0.4,
    efficiency_bonus_cap: float = 0.05,
) -> RubricScore:
    """Rubric 1: Real-repo multi-file software engineering wrapped as Natlang subfunction call trees.

    - Timed-out / truncated -> ``0.0``.
    - Full pass (zero regressions) -> ``1.0 + pass-only efficiency bonus (<= 0.05)``.
    - Partial credit (``<= 0.4``) ONLY if ``regressed_tests == 0`` and ``newly_passing_tests > 0``.
    """
    is_to = bool(timed_out or truncated)
    if is_to:
        return RubricScore(
            family='repo_swe',
            reward=0.0,
            passed=False,
            timed_out=True,
            components={'base': 0.0, 'partial': 0.0, 'efficiency': 0.0},
        )
    if all_tests_passed and int(regressed_tests) == 0:
        eff = _efficiency_bonus(
            completion_tokens,
            token_budget,
            efficiency_bonus_cap,
            secondary_used=model_calls,
            secondary_budget=call_budget,
        )
        return RubricScore(
            family='repo_swe',
            reward=1.0 + eff,
            passed=True,
            timed_out=False,
            components={'base': 1.0, 'partial': 0.0, 'efficiency': eff},
        )
    partial = 0.0
    if int(regressed_tests) == 0 and int(total_target_tests) > 0 and int(newly_passing_tests) > 0:
        frac = _clamp01(float(newly_passing_tests) / float(total_target_tests))
        partial = min(float(max_partial_credit), float(max_partial_credit) * frac)
    return RubricScore(
        family='repo_swe',
        reward=partial,
        passed=False,
        timed_out=False,
        components={'base': 0.0, 'partial': partial, 'efficiency': 0.0},
    )


# --------------------------------------------------------------------------- Rubric 2: Natlang Program Authoring


def score_program_authoring_rubric(
    *,
    confirmation_passed: int,
    confirmation_total: int,
    dev_passed: int | None = None,
    dev_total: int | None = None,
    timed_out: bool = False,
    truncated: bool = False,
    program_chars: int | None = None,
    char_budget: int | None = None,
    pass_threshold: float = 1.0,
    compactness_bonus_cap: float = 0.05,
) -> RubricScore:
    """Rubric 2: Meta-Natlang program authoring & self-optimization.

    Scored strictly on the **separate hidden confirmation split** (never dev split!). Compactness bonus applies only
    when confirmation pass rate reaches ``pass_threshold``.
    """
    is_to = bool(timed_out or truncated)
    if is_to or int(confirmation_total) <= 0:
        return RubricScore(
            family='program_authoring',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={'confirmation_rate': 0.0, 'compactness': 0.0},
        )
    conf_rate = _clamp01(float(confirmation_passed) / float(confirmation_total))
    passed = conf_rate >= float(pass_threshold)
    compact = _efficiency_bonus(program_chars, char_budget, compactness_bonus_cap) if passed else 0.0
    comps: dict[str, float] = {'confirmation_rate': conf_rate, 'compactness': compact}
    if dev_passed is not None and dev_total is not None and int(dev_total) > 0:
        comps['dev_rate_telemetry_only'] = _clamp01(float(dev_passed) / float(dev_total))
    return RubricScore(
        family='program_authoring',
        reward=conf_rate + compact,
        passed=passed,
        timed_out=False,
        components=comps,
    )


# --------------------------------------------------------------------------- Rubric 3: Big-Brain -> LFM3 Delegation


def score_delegation_steering_rubric(
    *,
    task_passed: bool,
    timed_out: bool = False,
    truncated: bool = False,
    inkling_tokens: int | None = None,
    inkling_token_budget: int | None = None,
    worker_tokens: int | None = None,
    worker_calls_succeeded: int = 0,
    worker_calls_total: int = 0,
    efficiency_bonus_cap: float = 0.08,
    delegation_bonus_cap: float = 0.04,
    require_token_offload: bool = True,
    worker_token_cost_ratio: float = 0.1,
    legacy_offload_share: bool = False,
    effort_level: str | None = None,
    delegation_mode: str | None = None,
    ask_batch_calls: int = 0,
    spawn_inspector_calls: int = 0,
    rlm_fanout_calls: int = 0,
    child_invocations: int = 0,
    model_calls: int | None = None,
    call_budget: int | None = None,
    repeated_actions: int = 0,
    is_multifile_or_long_context: bool = False,
    fanout_bonus_cap: float = 0.08,
    solo_adherence_bonus_cap: float = 0.06,
) -> RubricScore:
    """Rubric 3: Heterogeneous orchestration & controllable effort/delegation steering.

    Rewards exact final task oracle pass, plus pass-only bonuses for conserving Inkling tokens, genuinely
    offloading work to ``LFM3-1.7B`` workers / RLM fan-out primitives (``askBatch`` / ``spawnInspector``),
    and honoring controllable ``[effort=..., delegation=...]`` regimes:
      - ``delegation_mode=None`` (legacy default): bit-exact cost-aware worker offload scoring
        (``effective_cost = inkling_tokens + worker_token_cost_ratio * worker_tokens``, monotonically
        non-increasing in ``worker_tokens``).
      - ``delegation_mode="heavy"``: rewards real ``askBatch`` / ``spawnInspector`` fan-out (or multi-worker
        token offload) when solving multi-file/long-context work, with anti-spam guard (zeroed if
        ``repeated_actions >= 2``). Solo solves still earn full base ``1.0`` pass reward so passing strictly
        dominates failing, while passing fan-out solves earn strictly more.
      - ``delegation_mode="solo"``: rewards concise direct execution without wasted delegation overhead
        (discrete ``solo_adherence`` bonus iff zero worker/child/fan-out calls, plus concise Inkling efficiency;
        wasted delegation earns ``0.0`` delegation & adherence bonus).
      - ``effort_level``: ``"low"`` tightens effective token/call budget (``0.5x``) and raises efficiency weight
        (``1.25x``); ``"medium"`` keeps default scaling; ``"high"`` relaxes efficiency cap (``0.25x``) so deep
        multi-step verification is not penalized.
    """
    cost_ratio = float(worker_token_cost_ratio)
    if not math.isfinite(cost_ratio) or cost_ratio < 0.0:
        raise ValueError(f'worker_token_cost_ratio must be >= 0 and finite, got {worker_token_cost_ratio}')

    eff_level = normalize_effort_level(effort_level)
    del_mode = normalize_delegation_mode(delegation_mode)

    is_to = bool(timed_out or truncated)
    if is_to or not task_passed:
        return RubricScore(
            family='delegation_steering',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={
                'base': 0.0,
                'inkling_efficiency': 0.0,
                'worker_delegation': 0.0,
                'fanout_bonus': 0.0,
                'solo_adherence': 0.0,
                'offload_share': 0.0,
                'effective_cost_savings': 0.0,
                'inkling_efficiency_ratio': 0.0,
            },
        )

    # Effort-conditioned efficiency budget & cap (default/None preserves exact legacy efficiency_bonus_cap).
    eff_cap = float(efficiency_bonus_cap)
    eff_tok_budget = float(inkling_token_budget) if inkling_token_budget is not None else None
    eff_call_budget = float(call_budget) if call_budget is not None else None
    if eff_level == 'low':
        eff_cap = eff_cap * 1.25
        if eff_tok_budget is not None and eff_tok_budget > 0.0:
            eff_tok_budget = max(1.0, eff_tok_budget * 0.5)
        if eff_call_budget is not None and eff_call_budget > 0.0:
            eff_call_budget = max(1.0, eff_call_budget * 0.5)
    elif eff_level == 'high':
        eff_cap = eff_cap * 0.25

    eff = _efficiency_bonus(
        inkling_tokens,
        eff_tok_budget,
        eff_cap,
        secondary_used=(model_calls if del_mode == 'solo' else None),
        secondary_budget=(eff_call_budget if del_mode == 'solo' else None),
    )
    if inkling_tokens is not None and inkling_token_budget is not None and float(inkling_token_budget) > 0.0:
        inkling_eff_ratio = _clamp01(1.0 - (float(inkling_tokens) / float(inkling_token_budget)))
    elif inkling_tokens is not None and inkling_token_budget is None:
        inkling_eff_ratio = 1.0
    else:
        inkling_eff_ratio = 0.0

    deleg = 0.0
    offload_share = 0.0
    effective_cost_savings = 0.0
    if del_mode != 'solo' and int(worker_calls_total) > 0 and int(worker_calls_succeeded) > 0:
        call_rate = _clamp01(float(worker_calls_succeeded) / float(worker_calls_total))
        if not require_token_offload:
            deleg = float(delegation_bonus_cap) * call_rate
        elif worker_tokens is not None and int(worker_tokens) > 0 and inkling_eff_ratio > 0.0:
            i_toks = max(0.0, float(inkling_tokens or 0))
            w_toks = float(worker_tokens)
            offload_share = _clamp01(w_toks / (i_toks + w_toks))
            if inkling_token_budget is not None and float(inkling_token_budget) > 0.0:
                effective_cost = i_toks + cost_ratio * w_toks
                effective_cost_savings = _clamp01(1.0 - (effective_cost / float(inkling_token_budget)))
            else:
                effective_cost_savings = 1.0 / (1.0 + (cost_ratio * w_toks) / max(1.0, i_toks + 1.0))
            if legacy_offload_share:
                deleg = float(delegation_bonus_cap) * call_rate * offload_share * inkling_eff_ratio
            else:
                deleg = float(delegation_bonus_cap) * call_rate * effective_cost_savings

    real_rlm_fanout = max(0, int(ask_batch_calls)) + max(0, int(spawn_inspector_calls)) + max(0, int(rlm_fanout_calls))
    total_deleg_overhead = (
        real_rlm_fanout
        + max(0, int(worker_calls_total))
        + max(0, int(child_invocations))
    )
    not_looping = int(repeated_actions) < 2

    fanout_bonus = 0.0
    solo_adherence = 0.0
    if del_mode == 'heavy':
        cap_heavy = float(fanout_bonus_cap) if is_multifile_or_long_context else min(float(fanout_bonus_cap), 0.06)
        has_real_worker_fanout = (
            int(worker_calls_succeeded) >= 2
            and worker_tokens is not None
            and int(worker_tokens) > 0
        )
        if not_looping and real_rlm_fanout > 0:
            # Reward real askBatch / spawnInspector fan-out (full cap at >= 2 fanout calls or parallel askBatch).
            depth = 1.0 if (int(ask_batch_calls) >= 1 or real_rlm_fanout >= 2) else 0.75
            fanout_bonus = cap_heavy * depth
        elif not_looping and has_real_worker_fanout:
            fanout_bonus = cap_heavy * 0.85
    elif del_mode == 'solo':
        if total_deleg_overhead == 0 and not_looping:
            solo_adherence = float(solo_adherence_bonus_cap)
    elif del_mode == 'balanced':
        if not_looping and real_rlm_fanout > 0 and inkling_eff_ratio > 0.0:
            fanout_bonus = min(0.02, float(fanout_bonus_cap) * 0.25)

    return RubricScore(
        family='delegation_steering',
        reward=1.0 + eff + deleg + fanout_bonus + solo_adherence,
        passed=True,
        timed_out=False,
        components={
            'base': 1.0,
            'inkling_efficiency': eff,
            'worker_delegation': deleg,
            'fanout_bonus': fanout_bonus,
            'solo_adherence': solo_adherence,
            'offload_share': offload_share,
            'effective_cost_savings': effective_cost_savings,
            'inkling_efficiency_ratio': inkling_eff_ratio,
        },
    )


# --------------------------------------------------------------------------- Rubric 4: Counterfactual Lift (Memetic / Librarian)


def score_counterfactual_lift_rubric(
    *,
    pass_rate_with: float,
    pass_rate_without: float,
    timed_out: bool = False,
    truncated: bool = False,
    regressions: int = 0,
    regression_penalty: float = 0.25,
    min_positive_lift: float = 0.01,
) -> RubricScore:
    """Rubric 4: Counterfactual confirmation lift for Memetic guidance and Librarian KB edits.

    ``reward = (pass_rate_with - pass_rate_without) - regression_penalty * regressions`` (clamped to ``[-1.0, 1.0]``).
    Timed-out / truncated attempts score ``-0.5`` (strictly worse than a safe no-op ``SKIP`` with lift ``0.0``).
    """
    is_to = bool(timed_out or truncated)
    if is_to:
        return RubricScore(
            family='counterfactual_lift',
            reward=-0.5,
            passed=False,
            timed_out=True,
            components={'lift': 0.0, 'regression_penalty': 0.0},
        )
    lift = _clamp01(pass_rate_with) - _clamp01(pass_rate_without)
    pen = max(0, int(regressions)) * float(regression_penalty)
    reward = max(-1.0, min(1.0, lift - pen))
    passed = lift >= float(min_positive_lift) and int(regressions) == 0
    return RubricScore(
        family='counterfactual_lift',
        reward=reward,
        passed=passed,
        timed_out=False,
        components={'lift': lift, 'regression_penalty': pen},
    )


# --------------------------------------------------------------------------- Rubric 5: Live Docker Evolve SWE


def score_evolve_swe_rubric(
    *,
    passed: bool,
    raw_reward: float = 0.0,
    timed_out: bool = False,
    truncated: bool = False,
    critical_failure: bool = False,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
    model_calls: int | None = None,
    call_budget: int | None = None,
    completion_tokens: int | None = None,
    token_budget: int | None = None,
    efficiency_bonus_cap: float = 0.05,
    nested_child_calls: int = 0,
    called_procedures: int = 0,
    applied_kb_count: int = 0,
    transfer_passed: bool | None = None,
) -> RubricScore:
    """Rubric 5: Live online Docker ``natlang evolve`` SWE tasks (e.g. Terminal-Lego).

    Enforces identical reward-hygiene invariants:
      - Timed-out, truncated, or critical-failure attempts score ``0.0``.
      - Verified exact pass scores ``1.0 + pass-only efficiency/nested/KB/transfer bonuses``.
      - Bounded-graded partial credit (``<= max_partial_credit``) applies only on non-critical, non-timed-out failures.
    """
    is_to = bool(timed_out or truncated)
    is_crit = bool(critical_failure)
    if is_to or is_crit:
        return RubricScore(
            family='evolve_swe',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={
                'base': 0.0,
                'partial': 0.0,
                'efficiency': 0.0,
                'nested_proc': 0.0,
                'kb_used': 0.0,
                'transfer': 0.0,
                'critical_failure': 1.0 if is_crit else 0.0,
            },
        )
    if passed:
        eff = _efficiency_bonus(
            completion_tokens,
            token_budget,
            efficiency_bonus_cap,
            secondary_used=model_calls,
            secondary_budget=call_budget,
        )
        nested_bonus = 0.04 if (int(called_procedures) > 0 or int(nested_child_calls) > 0) else 0.0
        kb_bonus = 0.02 if int(applied_kb_count) > 0 else 0.0
        transfer_bonus = 0.15 if transfer_passed is True else 0.0
        return RubricScore(
            family='evolve_swe',
            reward=1.0 + eff + nested_bonus + kb_bonus + transfer_bonus,
            passed=True,
            timed_out=False,
            components={
                'base': 1.0,
                'partial': 0.0,
                'efficiency': eff,
                'nested_proc': nested_bonus,
                'kb_used': kb_bonus,
                'transfer': transfer_bonus,
                'critical_failure': 0.0,
            },
        )
    partial = (
        min(float(max_partial_credit), max(0.0, float(raw_reward)))
        if reward_mode == 'bounded-graded'
        else 0.0
    )
    return RubricScore(
        family='evolve_swe',
        reward=partial,
        passed=False,
        timed_out=False,
        components={
            'base': 0.0,
            'partial': partial,
            'efficiency': 0.0,
            'nested_proc': 0.0,
            'kb_used': 0.0,
            'transfer': 0.0,
            'critical_failure': 0.0,
        },
    )


# --------------------------------------------------------------------------- Rubric 6: End-to-End Evolve Architect + KB


def score_evolve_architect_rubric(
    *,
    initial_passed: bool,
    final_passed: bool,
    initial_score: float = 0.0,
    final_score: float = 0.0,
    architect_intervened: bool = False,
    architect_admitted: bool = False,
    changed_files: Sequence[str] = (),
    applied_kb_count: int = 0,
    nested_child_calls: int = 0,
    called_procedures: int = 0,
    sanity_regressed: bool = False,
    transfer_passed: bool | None = None,
    transfer_architect_admitted: bool = False,
    timed_out: bool = False,
    truncated: bool = False,
    critical_failure: bool = False,
    model_calls: int | None = None,
    call_budget: int | None = None,
    completion_tokens: int | None = None,
    token_budget: int | None = None,
    efficiency_bonus_cap: float = 0.05,
) -> RubricScore:
    """Rubric 6: True end-to-end ``natlang evolve run --architect`` counterfactual-lift rubric.

    Trains a single unified policy across the entire living-domain loop while strictly enforcing
    that solving directly on attempt 0 ALWAYS dominates failing first and repairing later:
      - Solve directly on attempt 0 -> ``1.0`` + pass-only efficiency/nested/KB/transfer bonuses
        (``>= 1.0`` without transfer; ``>= 1.35`` with transfer).
      - Fail attempt 0 -> Architect edits KB / crisp ``.ts`` helper / callable ``.nl`` folder -> retry + sanity + transfer:
        * Timeout, truncation, critical failure, or sanity regression -> ``0.0`` (strictly penalized in GRPO).
        * Verified 0->1 retry pass: ``retry_lift = 0.60``, ``admitted_bonus = 0.15`` when admitted past sanity gate,
          ``arch_bonus <= 0.10`` (``0.06`` modular ``.ts``/``.nl`` + ``0.04`` KB used on verified pass), plus
          pass-only efficiency capped so total pre-transfer repair reward is strictly ``< 0.95`` (capped at ``0.94``)
          and strictly below direct pass both with and without ``transfer_bonus`` (``+0.35``).
        * KB credit is awarded ONLY when KB actually contributed to a verified pass (never on a failing run).
    """
    is_to = bool(timed_out or truncated)
    is_crit = bool(critical_failure)
    if is_to or is_crit or bool(sanity_regressed):
        return RubricScore(
            family='evolve_architect',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={
                'base': 0.0,
                'retry_lift': 0.0,
                'admitted': 0.0,
                'transfer': 0.0,
                'architecture': 0.0,
                'kb_used': 0.0,
                'efficiency': 0.0,
                'sanity_regressed': 1.0 if sanity_regressed else 0.0,
                'critical_failure': 1.0 if is_crit else 0.0,
            },
        )

    eff = _efficiency_bonus(
        completion_tokens,
        token_budget,
        efficiency_bonus_cap,
        secondary_used=model_calls,
        secondary_budget=call_budget,
    )
    nested_bonus = 0.04 if (int(called_procedures) > 0 or int(nested_child_calls) > 0) else 0.0
    transfer_bonus = 0.35 if transfer_passed is True else 0.0

    if initial_passed and final_passed:
        kb_bonus = 0.02 if int(applied_kb_count) > 0 else 0.0
        return RubricScore(
            family='evolve_architect',
            reward=1.0 + eff + nested_bonus + kb_bonus + transfer_bonus,
            passed=True,
            timed_out=False,
            components={
                'base': 1.0,
                'retry_lift': 0.0,
                'admitted': 0.0,
                'transfer': transfer_bonus,
                'architecture': nested_bonus + kb_bonus,
                'nested_proc': nested_bonus,
                'kb_used': kb_bonus,
                'efficiency': eff,
            },
        )

    if final_passed and not initial_passed:
        lift = 0.60
        admitted_bonus = 0.15 if architect_admitted else 0.0
        has_modular_code = any(
            str(f).endswith('.ts') or str(f).endswith('.nl')
            for f in (changed_files or ())
        )
        mod_bonus = 0.06 if (has_modular_code or int(called_procedures) > 0 or int(nested_child_calls) > 0) else 0.0
        kb_bonus = 0.04 if int(applied_kb_count) > 0 else 0.0
        arch_bonus = mod_bonus + kb_bonus
        # Cap pre-transfer fail-then-repair reward strictly below 0.90 (and strictly below 1.0 direct-pass baseline,
        # leaving headroom so even pass-only shaping bonuses can never allow fail-first + repair to match direct pass).
        max_repair_pre_transfer = 0.89
        raw_pre_transfer = lift + admitted_bonus + arch_bonus + eff
        eff_applied = max(0.0, min(eff, max_repair_pre_transfer - (lift + admitted_bonus + arch_bonus)))
        pre_transfer = min(max_repair_pre_transfer, raw_pre_transfer)
        return RubricScore(
            family='evolve_architect',
            reward=pre_transfer + transfer_bonus,
            passed=True,
            timed_out=False,
            components={
                'base': 0.0,
                'retry_lift': lift,
                'admitted': admitted_bonus,
                'transfer': transfer_bonus,
                'transfer_repair': 0.0,
                'architecture': arch_bonus,
                'kb_used': kb_bonus,
                'efficiency': eff_applied,
            },
        )

    # Failing run (final_passed is False): no KB bonus, no architecture bonus, no full transfer bonus.
    partial_lift = min(0.35, max(0.0, float(final_score) - float(initial_score)) * 0.60)
    base_reward = partial_lift
    transfer_repair_credit = 0.0
    if base_reward <= 0.0 and transfer_passed is True and transfer_architect_admitted:
        # Verified 0->1 Architect repair admitted on the paired Task 2 inside a sequential episode:
        # earn partial end-to-end credit (0.625) strictly below solving Task 1 (>= 1.0) and admitted Task-1 repair (>= 0.75).
        transfer_repair_credit = 0.625
        base_reward = transfer_repair_credit
    return RubricScore(
        family='evolve_architect',
        reward=base_reward,
        passed=False,
        timed_out=False,
        components={
            'base': 0.0,
            'retry_lift': partial_lift,
            'admitted': 0.0,
            'transfer': 0.0,
            'transfer_repair': transfer_repair_credit,
            'architecture': 0.0,
            'kb_used': 0.0,
            'efficiency': 0.0,
        },
    )


# --------------------------------------------------------------------------- Rubric 7: Competitive Multi-Agent Game Arena Self-Play


def score_evolve_game_arena_rubric(
    *,
    passed: bool,
    game_reward: float = 0.0,
    win_rate: float = 0.0,
    improvement_over_baseline: float = 0.0,
    legality_rate: float = 0.0,
    total_delegations: int = 0,
    total_runtime_errors: int = 0,
    has_type_or_json_error: bool = False,
    elo_before: float = 1200.0,
    elo_after: float = 1200.0,
    elo_margin_scale: float = 0.12,
    timed_out: bool = False,
    truncated: bool = False,
    critical_failure: bool = False,
    model_calls: int | None = None,
    call_budget: int | None = None,
    completion_tokens: int | None = None,
    token_budget: int | None = None,
    efficiency_bonus_cap: float = 0.05,
    nested_child_calls: int = 0,
    called_procedures: int = 0,
    applied_kb_count: int = 0,
) -> RubricScore:
    """Rubric 7: Competitive multi-agent game-arena self-play (``domains/game-arenas``).

    Enforces strict reward-hygiene invariants:
      - Zero reward (``0.0``) for timeouts, truncations, critical failures, TypeScript/JSON errors,
        simulation runtime errors (``total_runtime_errors > 0``), or zero weak-worker delegation
        (``total_delegations <= 0``).
      - Continuous ``[0, 1]`` game-objective reward from ``verify-match.mjs`` provides smooth
        within-group RL advantage spread across valid delegating doctrines.
      - Adds bounded Elo self-play margin (from peer + frozen-anchor matches, capped to
        ``[-0.10, +elo_margin_scale]``) and a verified-pass bonus (``+0.15`` when ``ok=True``)
        plus pass-only efficiency/nested/KB bonuses so passing doctrines strictly dominate.
    """
    is_to = bool(timed_out or truncated)
    is_crit = bool(critical_failure)
    has_err = bool(has_type_or_json_error or int(total_runtime_errors) > 0)
    zero_deleg = int(total_delegations) <= 0
    if is_to or is_crit or has_err or zero_deleg:
        return RubricScore(
            family='evolve_game_arena',
            reward=0.0,
            passed=False,
            timed_out=is_to,
            components={
                'game_reward': 0.0,
                'elo_margin_bonus': 0.0,
                'pass_bonus': 0.0,
                'efficiency': 0.0,
                'nested_proc': 0.0,
                'kb_used': 0.0,
                'win_rate': max(0.0, min(1.0, float(win_rate or 0.0))),
                'improvement_over_baseline': float(improvement_over_baseline or 0.0),
                'legality_rate': max(0.0, min(1.0, float(legality_rate or 0.0))),
                'total_delegations': float(max(0, int(total_delegations))),
                'total_runtime_errors': float(max(0, int(total_runtime_errors))),
                'has_type_or_json_error': 1.0 if has_type_or_json_error else 0.0,
                'zero_delegation_gate': 1.0 if zero_deleg else 0.0,
                'critical_failure': 1.0 if is_crit else 0.0,
                'elo_before': float(elo_before),
                'elo_after': float(elo_after),
                'elo_delta': round(float(elo_after) - float(elo_before), 3),
            },
        )

    base_game = _clamp01(float(game_reward))
    elo_delta = float(elo_after) - float(elo_before)
    elo_cap = max(0.0, min(0.20, float(elo_margin_scale)))
    raw_elo_bonus = elo_cap * math.tanh(elo_delta / 24.0) if abs(elo_delta) > 1e-6 else 0.0
    elo_bonus = max(-0.10, min(elo_cap, raw_elo_bonus))
    # Never push a valid delegating attempt's continuous score below 0.01 via Elo penalty alone.
    effective_elo = max(-max(0.0, base_game - 0.01), elo_bonus)

    pass_bonus = 0.15 if bool(passed) else 0.0
    eff = (
        _efficiency_bonus(
            completion_tokens,
            token_budget,
            efficiency_bonus_cap,
            secondary_used=model_calls,
            secondary_budget=call_budget,
        )
        if bool(passed)
        else 0.0
    )
    nested_bonus = 0.04 if (bool(passed) and (int(called_procedures) > 0 or int(nested_child_calls) > 0)) else 0.0
    kb_bonus = 0.02 if (bool(passed) and int(applied_kb_count) > 0) else 0.0
    total_reward = max(0.0, base_game + effective_elo + pass_bonus + eff + nested_bonus + kb_bonus)
    return RubricScore(
        family='evolve_game_arena',
        reward=round(total_reward, 6),
        passed=bool(passed),
        timed_out=False,
        components={
            'game_reward': round(base_game, 6),
            'elo_margin_bonus': round(effective_elo, 6),
            'pass_bonus': pass_bonus,
            'efficiency': round(eff, 6),
            'nested_proc': nested_bonus,
            'kb_used': kb_bonus,
            'win_rate': round(_clamp01(float(win_rate or 0.0)), 4),
            'improvement_over_baseline': round(float(improvement_over_baseline or 0.0), 4),
            'legality_rate': round(_clamp01(float(legality_rate or 0.0)), 4),
            'total_delegations': float(int(total_delegations)),
            'total_runtime_errors': 0.0,
            'has_type_or_json_error': 0.0,
            'zero_delegation_gate': 0.0,
            'critical_failure': 0.0,
            'elo_before': round(float(elo_before), 2),
            'elo_after': round(float(elo_after), 2),
            'elo_delta': round(elo_delta, 3),
        },
    )


# --------------------------------------------------------------------------- Unified Rubric Dispatch


def _extract_outcome_fields(
    scored_row: Mapping[str, Any] | None,
    *,
    any_truncated: bool = False,
) -> tuple[str, float, float, bool, bool]:
    """Parse ``task_rollouts.score`` row into ``(outcome, quality, graded, passed, timed_out)``."""
    sc = scored_row or {}
    outcome = str(sc.get('outcome') or 'missing')
    timed_out = bool(
        sc.get('timed_out')
        or sc.get('unscored')
        or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded', 'missing')
    )
    raw_r = sc.get('reward')
    if isinstance(raw_r, Mapping):
        quality = float(raw_r.get('quality') or 0.0)
        graded = float(raw_r.get('graded') if raw_r.get('graded') is not None else quality)
    elif raw_r is None:
        quality = 1.0 if outcome == 'task_success' else 0.0
        graded = quality
    else:
        quality = float(raw_r)
        graded = quality
    is_to = bool(timed_out or any_truncated)
    passed = (not is_to) and (quality >= 1.0 or outcome == 'task_success')
    if not passed and outcome in BUDGET_EXHAUSTION_OUTCOMES:
        graded = 0.0
    return outcome, quality, graded, passed, is_to


def score_evolve_trading_rubric(
    *,
    portfolio_return: float,
    benchmark_return: float = 0.0,
    window_volatility: float = 0.015,
    max_intra_horizon_drawdown: float = 0.0,
    cost_drag_ratio: float = 0.0,
    rms_rejections: int = 0,
    kill_switch_triggered: bool = False,
    is_hold_action: bool = False,
    timed_out: bool = False,
    truncated: bool = False,
    critical_failure: bool = False,
) -> RubricScore:
    """Alpha-, drawdown-, cost-, and RMS-compliance trading rubric for live & replay multi-horizon RL."""
    if timed_out or truncated or critical_failure or kill_switch_triggered:
        return RubricScore(
            family='evolve_trading',
            reward=-1.0 if (critical_failure or kill_switch_triggered) else 0.0,
            passed=False,
            timed_out=bool(timed_out or truncated),
            components={
                'excess_return': float(portfolio_return - benchmark_return),
                'max_drawdown': float(max_intra_horizon_drawdown),
                'rms_rejections': float(rms_rejections),
                'kill_switch': 1.0 if kill_switch_triggered else 0.0,
            },
        )
    from ..trading.horizon_ledger import score_trading_horizon_outcome

    out = score_trading_horizon_outcome(
        portfolio_return=float(portfolio_return),
        benchmark_return=float(benchmark_return),
        window_volatility=float(window_volatility),
        max_intra_horizon_drawdown=float(max_intra_horizon_drawdown),
        cost_drag_ratio=float(cost_drag_ratio),
        rms_rejections=int(rms_rejections),
        kill_switch_triggered=bool(kill_switch_triggered),
        is_hold_action=bool(is_hold_action),
    )
    return RubricScore(
        family='evolve_trading',
        reward=float(out['reward']),
        passed=bool(out['passed']),
        timed_out=False,
        components={
            'excess_return': float(out['excess_return']),
            'vol_normalized_alpha': float(out['vol_normalized_alpha']),
            'drawdown_penalty': float(out['drawdown_penalty']),
            'cost_penalty': float(out['cost_penalty']),
            'rms_penalty': float(out['rms_penalty']),
        },
    )


def score_evolve_trading_opsd_teacher_rubric(
    *,
    reasoning_text: str,
    proposed_actions: Sequence[Mapping[str, Any]],
    cited_source_ids: Sequence[str],
    privileged_block: Mapping[str, Any],
    all_visible_pre_entry_ids: Sequence[str],
    post_entry_forbidden_ids: Sequence[str] = (),
    action_likelihood_lift_nats: float | None = None,
    contrast_margin_nats: float | None = None,
    timed_out: bool = False,
    truncated: bool = False,
) -> RubricScore:
    """Crisp Segmented Reasoning-RL verifier rubric for Causal Best-Trades OPSD Teacher trajectories."""
    if timed_out or truncated:
        return RubricScore(
            family='evolve_trading_opsd_teacher',
            reward=0.0,
            passed=False,
            timed_out=True,
            components={'hindsight_leakage': 0.0, 'trade_match_score': 0.0, 'citation_faithfulness': 0.0},
        )
    from ..trading.opsd_hindsight import verify_teacher_reasoning_rollout

    verdict = verify_teacher_reasoning_rollout(
        reasoning_text=reasoning_text,
        proposed_actions=proposed_actions,
        cited_source_ids=cited_source_ids,
        privileged_block=privileged_block,
        all_visible_pre_entry_ids=all_visible_pre_entry_ids,
        post_entry_forbidden_ids=post_entry_forbidden_ids,
    )
    comps = dict(verdict.components)
    reward = float(verdict.reward)
    if not verdict.hindsight_leakage_detected and action_likelihood_lift_nats is not None:
        lift_term = math.tanh(float(action_likelihood_lift_nats) / 0.75)
        margin_term = math.tanh(float(contrast_margin_nats or 0.0) / 0.75)
        seg_ll = 0.78 * lift_term + 0.22 * margin_term
        reward = max(-1.0, min(1.0, 0.55 * seg_ll + 0.45 * reward))
        comps['action_likelihood_lift_nats'] = float(action_likelihood_lift_nats)
        comps['contrast_margin_nats'] = float(contrast_margin_nats or 0.0)
        comps['segmented_likelihood_reward'] = float(seg_ll)
    return RubricScore(
        family='evolve_trading_opsd_teacher',
        reward=reward,
        passed=bool(verdict.passed),
        timed_out=False,
        components=comps,
    )


def score_episode_by_rubric(
    rubric_kind: str,
    *,
    scored_row: Mapping[str, Any] | None = None,
    any_truncated: bool = False,
    reward_mode: str = 'bounded-graded',
    max_partial_credit: float = 0.4,
    model_calls: int | None = None,
    call_budget: int | None = None,
    completion_tokens: int | None = None,
    token_budget: int | None = None,
    inkling_tokens: int | None = None,
    inkling_token_budget: int | None = None,
    worker_tokens: int | None = None,
    worker_calls_succeeded: int = 0,
    worker_calls_total: int = 0,
    require_delegation_token_offload: bool = True,
    worker_token_cost_ratio: float = 0.1,
    legacy_offload_share: bool = False,
    effort_level: str | None = None,
    delegation_mode: str | None = None,
    ask_batch_calls: int = 0,
    spawn_inspector_calls: int = 0,
    rlm_fanout_calls: int = 0,
    child_invocations: int = 0,
    repeated_actions: int = 0,
    is_multifile_or_long_context: bool = False,
    confirmation_result: Mapping[str, Any] | None = None,
    program_chars: int | None = None,
    char_budget: int | None = None,
    counterfactual_result: Mapping[str, Any] | None = None,
    efficiency_bonus_cap: float | None = None,
) -> tuple[str, RubricScore]:
    """Dispatch episode scoring to the requested canonical Tinker rubric and return ``(outcome, RubricScore)``."""
    canon = _RUBRIC_ALIASES.get(str(rubric_kind or 'natlang_grpo').strip().lower(), 'natlang_grpo')
    outcome, _quality, graded, passed, is_to = _extract_outcome_fields(scored_row, any_truncated=any_truncated)
    eff_comp_tokens = completion_tokens if completion_tokens is not None else inkling_tokens
    eff_tok_budget = token_budget if token_budget is not None else inkling_token_budget
    eff_cap_05 = 0.05 if efficiency_bonus_cap is None else max(0.0, float(efficiency_bonus_cap))

    if canon == 'evolve_trading_opsd_teacher':
        sc = scored_row or {}
        rep = sc.get('opsd_teacher_report') if isinstance(sc.get('opsd_teacher_report'), Mapping) else sc
        explicit_to = bool(
            any_truncated
            or sc.get('timed_out')
            or str(sc.get('outcome') or '') in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded')
        )
        score = score_evolve_trading_opsd_teacher_rubric(
            reasoning_text=str(rep.get('reasoning_text', '') or ''),
            proposed_actions=list(rep.get('proposed_actions') or ()),
            cited_source_ids=[str(x) for x in (rep.get('cited_source_ids') or ())],
            privileged_block=dict(rep.get('privileged_block') or {}),
            all_visible_pre_entry_ids=[str(x) for x in (rep.get('all_visible_pre_entry_ids') or ())],
            post_entry_forbidden_ids=[str(x) for x in (rep.get('post_entry_forbidden_ids') or ())],
            action_likelihood_lift_nats=(
                None if rep.get('action_likelihood_lift_nats') is None else float(rep['action_likelihood_lift_nats'])
            ),
            contrast_margin_nats=(
                None if rep.get('contrast_margin_nats') is None else float(rep['contrast_margin_nats'])
            ),
            timed_out=explicit_to,
            truncated=any_truncated,
        )
        return ('pass' if score.passed else 'fail'), score

    if canon == 'evolve_trading':
        sc = scored_row or {}
        crit = bool(sc.get('critical_failure') or sc.get('criticalFailure'))
        tr = sc.get('trading_report') if isinstance(sc.get('trading_report'), Mapping) else {}
        explicit_to = bool(
            any_truncated
            or sc.get('timed_out')
            or sc.get('unscored')
            or str(sc.get('outcome') or '') in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded')
            or (not tr and str(sc.get('outcome') or 'missing') == 'missing')
        )
        score = score_evolve_trading_rubric(
            portfolio_return=float(tr.get('portfolio_return', sc.get('portfolio_return', 0.0)) or 0.0),
            benchmark_return=float(tr.get('benchmark_return', sc.get('benchmark_return', 0.0)) or 0.0),
            window_volatility=float(tr.get('window_volatility', sc.get('window_volatility', 0.015)) or 0.015),
            max_intra_horizon_drawdown=float(tr.get('max_drawdown', sc.get('max_drawdown', 0.0)) or 0.0),
            cost_drag_ratio=float(tr.get('cost_drag_ratio', sc.get('cost_drag_ratio', 0.0)) or 0.0),
            rms_rejections=int(tr.get('rms_rejections', sc.get('rms_rejections', 0)) or 0),
            kill_switch_triggered=bool(tr.get('kill_switch_active', sc.get('kill_switch_active', False))),
            is_hold_action=bool(tr.get('is_hold_action', sc.get('is_hold_action', False))),
            timed_out=explicit_to,
            truncated=any_truncated,
            critical_failure=crit,
        )
        eff_outcome = 'task_success' if (score.passed and outcome == 'missing') else outcome
        return eff_outcome, score

    if canon == 'evolve_game_arena':
        sc = scored_row or {}
        crit = bool(sc.get('critical_failure') or sc.get('criticalFailure'))
        gm = sc.get('game_arena_report') if isinstance(sc.get('game_arena_report'), Mapping) else {}
        g_reward = gm.get('reward', sc.get('game_reward', graded))
        score = score_evolve_game_arena_rubric(
            passed=bool(gm.get('ok', passed)) and bool(passed),
            game_reward=float(g_reward or 0.0),
            win_rate=float(gm.get('winRate', sc.get('win_rate', 0.0)) or 0.0),
            improvement_over_baseline=float(gm.get('improvementOverBaseline', sc.get('improvement_over_baseline', 0.0)) or 0.0),
            legality_rate=float(gm.get('legalityRate', sc.get('legality_rate', 0.0)) or 0.0),
            total_delegations=int(gm.get('totalDelegations', sc.get('total_delegations', 0)) or 0),
            total_runtime_errors=int(gm.get('totalRuntimeErrors', sc.get('total_runtime_errors', 0)) or 0),
            has_type_or_json_error=bool(gm.get('hasTypeOrJsonError', sc.get('has_type_or_json_error', False))),
            elo_before=float(sc.get('elo_before', 1200.0) or 1200.0),
            elo_after=float(sc.get('elo_after', sc.get('elo_before', 1200.0)) or 1200.0),
            timed_out=is_to,
            truncated=any_truncated,
            critical_failure=crit,
            model_calls=model_calls,
            call_budget=call_budget,
            completion_tokens=eff_comp_tokens,
            token_budget=eff_tok_budget,
            efficiency_bonus_cap=eff_cap_05,
            nested_child_calls=int(sc.get('nested_child_calls') or sc.get('nestedChildCalls') or 0),
            called_procedures=int(sc.get('called_procedures_count') or len(sc.get('calledProcedures') or ())),
            applied_kb_count=int(sc.get('applied_kb_count') or len(sc.get('appliedKbIds') or ())),
        )
        return outcome, score

    if canon == 'evolve_swe':
        sc = scored_row or {}
        crit = bool(sc.get('critical_failure') or sc.get('criticalFailure'))
        score = score_evolve_swe_rubric(
            passed=passed,
            raw_reward=graded,
            timed_out=is_to,
            truncated=any_truncated,
            critical_failure=crit,
            reward_mode=reward_mode,
            max_partial_credit=max_partial_credit,
            model_calls=model_calls,
            call_budget=call_budget,
            completion_tokens=eff_comp_tokens,
            token_budget=eff_tok_budget,
            efficiency_bonus_cap=eff_cap_05,
            nested_child_calls=int(sc.get('nested_child_calls') or sc.get('nestedChildCalls') or 0),
            called_procedures=int(sc.get('called_procedures_count') or len(sc.get('calledProcedures') or ())),
            applied_kb_count=int(sc.get('applied_kb_count') or len(sc.get('appliedKbIds') or ())),
            transfer_passed=sc.get('transfer_passed'),
        )
        return outcome, score

    if canon == 'evolve_architect':
        sc = scored_row or {}
        crit = bool(sc.get('critical_failure') or sc.get('criticalFailure'))
        score = score_evolve_architect_rubric(
            initial_passed=bool(sc.get('initial_passed', sc.get('initialPassed', False))),
            final_passed=bool(passed),
            initial_score=float(sc.get('initial_score', sc.get('initialScore', 0.0)) or 0.0),
            final_score=float(sc.get('final_score', sc.get('finalScore', graded)) or 0.0),
            architect_intervened=bool(sc.get('architect_intervened', sc.get('architectIntervened', False))),
            architect_admitted=bool(sc.get('architect_admitted', sc.get('architectAdmitted', False))),
            changed_files=tuple(sc.get('changed_files') or sc.get('changedFiles') or ()),
            applied_kb_count=int(sc.get('applied_kb_count') or len(sc.get('appliedKbIds') or ())),
            nested_child_calls=int(sc.get('nested_child_calls') or sc.get('nestedChildCalls') or 0),
            called_procedures=int(sc.get('called_procedures_count') or len(sc.get('calledProcedures') or ())),
            sanity_regressed=bool(sc.get('sanity_regressed', False)),
            transfer_passed=sc.get('transfer_passed'),
            transfer_architect_admitted=bool(sc.get('transfer_architect_admitted', False)),
            timed_out=is_to,
            truncated=any_truncated,
            critical_failure=crit,
            model_calls=model_calls,
            call_budget=call_budget,
            completion_tokens=eff_comp_tokens,
            token_budget=eff_tok_budget,
            efficiency_bonus_cap=eff_cap_05,
        )
        return outcome, score

    if canon == 'repo_swe':
        # Extract test counts when provided by verifier/detail metadata, else infer from graded score.
        newly_passing = 0
        total_target = 0
        regressed = 0
        if isinstance(scored_row, Mapping):
            swe_info = scored_row.get('swe_tests')
            if isinstance(swe_info, Mapping):
                newly_passing = int(swe_info.get('newly_passing_tests') or 0)
                total_target = int(swe_info.get('total_target_tests') or 0)
                regressed = int(swe_info.get('regressed_tests') or 0)
        if not passed and not is_to and total_target == 0 and graded > 0.0 and reward_mode == 'bounded-graded':
            # Translate graded verifier/file-effect fraction into [0, 1000] integer ratio with zero regressions.
            total_target = 1000
            newly_passing = int(round(_clamp01(graded) * 1000))
        score = score_repo_swe_rubric(
            all_tests_passed=passed,
            timed_out=is_to,
            truncated=any_truncated,
            newly_passing_tests=newly_passing,
            total_target_tests=total_target,
            regressed_tests=regressed,
            model_calls=model_calls,
            call_budget=call_budget,
            completion_tokens=eff_comp_tokens,
            token_budget=eff_tok_budget,
            efficiency_bonus_cap=eff_cap_05,
            max_partial_credit=max_partial_credit,
        )
        return outcome, score

    if canon == 'program_authoring':
        if isinstance(confirmation_result, Mapping):
            conf_passed = int(confirmation_result.get('confirmation_passed') or 0)
            conf_total = int(confirmation_result.get('confirmation_total') or 0)
            dev_passed = confirmation_result.get('dev_passed')
            dev_total = confirmation_result.get('dev_total')
            prog_chars = confirmation_result.get('program_chars', program_chars)
            c_budget = confirmation_result.get('char_budget', char_budget)
            conf_to = bool(
                any_truncated
                or confirmation_result.get('timed_out')
                or confirmation_result.get('truncated')
                or (scored_row is not None and is_to)
            )
            conf_outcome = str(
                confirmation_result.get('outcome')
                or (outcome if scored_row is not None else ('timeout' if conf_to else 'confirmation_scored'))
            )
            score = score_program_authoring_rubric(
                confirmation_passed=conf_passed,
                confirmation_total=conf_total,
                dev_passed=None if dev_passed is None else int(dev_passed),
                dev_total=None if dev_total is None else int(dev_total),
                timed_out=conf_to,
                truncated=bool(any_truncated or confirmation_result.get('truncated')),
                program_chars=None if prog_chars is None else int(prog_chars),
                char_budget=None if c_budget is None else int(c_budget),
            )
            return conf_outcome, score
        # Fallback when scored directly by task_rollouts exact oracle (1/1 confirmation pass vs 0/1).
        score = score_program_authoring_rubric(
            confirmation_passed=1 if passed else 0,
            confirmation_total=1,
            timed_out=is_to,
            truncated=any_truncated,
            program_chars=program_chars,
            char_budget=char_budget,
        )
        return outcome, score

    if canon == 'delegation_steering':
        score = score_delegation_steering_rubric(
            task_passed=passed,
            timed_out=is_to,
            truncated=any_truncated,
            inkling_tokens=inkling_tokens,
            inkling_token_budget=inkling_token_budget,
            worker_tokens=worker_tokens,
            worker_calls_succeeded=int(worker_calls_succeeded),
            worker_calls_total=int(worker_calls_total),
            require_token_offload=bool(require_delegation_token_offload),
            worker_token_cost_ratio=float(worker_token_cost_ratio),
            legacy_offload_share=bool(legacy_offload_share),
            effort_level=effort_level,
            delegation_mode=delegation_mode,
            ask_batch_calls=int(ask_batch_calls),
            spawn_inspector_calls=int(spawn_inspector_calls),
            rlm_fanout_calls=int(rlm_fanout_calls),
            child_invocations=int(child_invocations),
            model_calls=model_calls,
            call_budget=call_budget,
            repeated_actions=int(repeated_actions),
            is_multifile_or_long_context=bool(is_multifile_or_long_context),
        )
        return outcome, score

    if canon == 'counterfactual_lift':
        if isinstance(counterfactual_result, Mapping):
            cf_to = bool(
                any_truncated
                or counterfactual_result.get('timed_out')
                or counterfactual_result.get('truncated')
                or (scored_row is not None and is_to)
            )
            cf_outcome = str(counterfactual_result.get('outcome') or ('timeout' if cf_to else 'counterfactual_scored'))
            score = score_counterfactual_lift_rubric(
                pass_rate_with=float(counterfactual_result.get('pass_rate_with') or 0.0),
                pass_rate_without=float(counterfactual_result.get('pass_rate_without') or 0.0),
                timed_out=cf_to,
                truncated=bool(any_truncated or counterfactual_result.get('truncated')),
                regressions=int(counterfactual_result.get('regressions') or 0),
            )
            return cf_outcome, score
        # Memetic workspace scored_row carries reward.memetic with query_success and without/anchor.
        raw_r = (scored_row or {}).get('reward')
        memetic = raw_r.get('memetic') if isinstance(raw_r, Mapping) and isinstance(raw_r.get('memetic'), Mapping) else None
        if memetic is not None:
            unscored_ws = bool(memetic.get('unscored_workspace'))
            leak_refused = bool(memetic.get('leak_refused'))
            with_rate = float(memetic.get('query_success') or 0.0)
            without_rate = float(memetic.get('without') if memetic.get('without') is not None else (memetic.get('anchor') or 0.0))
            regressions = 1 if (leak_refused or with_rate < without_rate - 1e-6) else 0
            score = score_counterfactual_lift_rubric(
                pass_rate_with=with_rate,
                pass_rate_without=without_rate,
                timed_out=bool(is_to or unscored_ws),
                truncated=any_truncated,
                regressions=regressions,
            )
            return outcome, score
        score = score_counterfactual_lift_rubric(
            pass_rate_with=1.0 if passed else 0.0,
            pass_rate_without=0.0,
            timed_out=is_to,
            truncated=any_truncated,
            regressions=0,
        )
        return outcome, score

    # Default 'natlang_grpo' rubric
    if is_to:
        return outcome, RubricScore(
            family='natlang_grpo',
            reward=0.0,
            passed=False,
            timed_out=True,
            components={'base': 0.0, 'partial': 0.0},
        )
    if passed:
        return outcome, RubricScore(
            family='natlang_grpo',
            reward=1.0,
            passed=True,
            timed_out=False,
            components={'base': 1.0, 'partial': 0.0},
        )
    partial = min(float(max_partial_credit), max(0.0, graded)) if reward_mode == 'bounded-graded' else 0.0
    return outcome, RubricScore(
        family='natlang_grpo',
        reward=partial,
        passed=False,
        timed_out=False,
        components={'base': 0.0, 'partial': partial},
    )


# --------------------------------------------------------------------------- Trajectory Recorder (feeds LFM3-1.7B EI/SFT)


def redact_hidden_turns_for_replay(
    turns: Sequence[Mapping[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Only explicitly replayable splits may contribute case-tagged examples."""
    public = {'dev', 'dev_pool', 'dev_fit', 'dev_canary', 'student_train'}
    kept = [
        dict(t) for t in turns
        if ('executor_case_id' not in t and 'executor_split' not in t)
        or str(t.get('executor_split') or '').strip().lower() in public
    ]
    return kept, len(turns) - len(kept)


class TrajectoryRecorder:
    """Append-only ``natlang.rollout/1`` archive capturing Inkling episodes (even mid-training!) for ``LFM3-1.7B``.

    Rejects held-v3/v2 task IDs fail-closed so recorded trajectories can be ingested directly into ``LFM3-1.7B``
    SFT/Expert Iteration and ``SleepInbox`` contrastive post-mortems without contamination risk.
    """

    def __init__(
        self,
        out_path: str | Path,
        *,
        excluded_ids: frozenset[str] = frozenset(),
        model_id: str = 'thinkingmachines/Inkling-2-Mini:peft:65536:free',
        provider: str = 'tinker',
    ) -> None:
        self.out_path = Path(out_path)
        self.out_path.parent.mkdir(parents=True, exist_ok=True)
        self.excluded_ids = excluded_ids
        self.model_id = str(model_id)
        self.provider = str(provider)
        existing = 0
        if self.out_path.is_file():
            try:
                with self.out_path.open('r', encoding='utf-8', newline='\n') as fh:
                    existing = sum(1 for ln in fh if ln.strip())
            except OSError:
                existing = 0
        self.written = existing
        self.session_written = 0
        self.skipped_held = 0

    def record_episode(
        self,
        *,
        task_id: str,
        turns: Sequence[Mapping[str, Any]],
        score: RubricScore,
        step: int = 0,
        checkpoint_path: str | None = None,
        source_groups: Sequence[str] | None = None,
        metadata: Mapping[str, Any] | None = None,
        usage: Mapping[str, Any] | None = None,
        idiomatic_signals: Mapping[str, Any] | IdiomaticSignals | None = None,
    ) -> bool:
        """Persist one scored episode with full distillation provenance.

        Returns ``True`` if written, ``False`` if blocked by held exclusion.
        """
        if str(task_id) in self.excluded_ids:
            self.skipped_held += 1
            return False
        if source_groups and any(str(g) in self.excluded_ids for g in source_groups):
            self.skipped_held += 1
            return False
        if not math.isfinite(score.reward):
            raise ValueError(f'Non-finite rubric reward for {task_id}: {score.reward}')

        turn_dicts, redacted = redact_hidden_turns_for_replay(turns)
        meta = dict(metadata or {})
        if redacted:
            meta['redacted_hidden_executor_turns'] = redacted
        confirmation = meta.pop('confirmation_result', None)
        if isinstance(confirmation, Mapping):
            fields = ('confirmation_passed', 'confirmation_total', 'dev_passed', 'dev_total',
                      'program_chars', 'char_budget', 'compiled', 'timed_out', 'truncated')
            meta['confirmation_result'] = {
                k: confirmation[k] for k in fields if isinstance(confirmation.get(k), int)
            }
        if usage is not None:
            usage_rec = dict(usage)
        else:
            p_toks = sum(int(t.get('prompt_tokens') or 0) for t in turn_dicts)
            c_toks = sum(int(t.get('completion_tokens') or 0) for t in turn_dicts)
            w_calls = sum(1 for t in turn_dicts if str(t.get('actor_role') or '') == 'worker')
            w_c_toks = sum(int(t.get('completion_tokens') or 0) for t in turn_dicts if str(t.get('actor_role') or '') == 'worker')
            dec_turns = sum(1 for t in turn_dicts if isinstance(t.get('decision'), Mapping))
            usage_rec = {
                'model_calls': len(turn_dicts),
                'inkling_calls': len(turn_dicts) - w_calls,
                'worker_calls': w_calls,
                'decision_turns': dec_turns,
                'prompt_tokens': p_toks,
                'completion_tokens': c_toks,
                'inkling_completion_tokens': c_toks - w_c_toks,
                'worker_completion_tokens': w_c_toks,
                'total_tokens': p_toks + c_toks,
            }

        if isinstance(idiomatic_signals, IdiomaticSignals):
            idio_rec: dict[str, Any] | None = idiomatic_signals.to_dict()
        elif isinstance(idiomatic_signals, Mapping):
            idio_rec = dict(idiomatic_signals)
        else:
            idio_rec = None

        record: dict[str, Any] = {
            'schema': 'natlang.rollout/1',
            'recorded_at': round(time.time(), 3),
            'task_id': str(task_id),
            'source': 'teacher',
            'teacher': f'{self.provider}:{self.model_id}',
            'checkpoint_path': checkpoint_path,
            'training_step': int(step),
            'rubric_kind': str(score.family),
            'rubric': asdict(score),
            'reward': float(score.reward),
            'reward_breakdown': dict(score.components),
            'passed': bool(score.passed),
            'timed_out': bool(score.timed_out),
            'usage': usage_rec,
            'turns': turn_dicts,
            'metadata': meta,
        }
        if source_groups is not None:
            record['source_groups'] = [str(g) for g in source_groups]
        if idio_rec is not None:
            record['idiomatic_signals'] = idio_rec

        with self.out_path.open('a', encoding='utf-8') as fh:
            fh.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + '\n')
        self.written += 1
        self.session_written += 1
        return True


# --------------------------------------------------------------------------- Leakage-Free Portability Gap Tracker


class PortabilityGapTracker:
    """Tracks ONLY aggregate scalar ``score(Inkling) - score(LFM3)`` per authored app on ``ctrl_val``.

    Structurally refuses individual ``ctrl_val`` case IDs or trajectories so Stage 4 distillation
    always harvests trajectories independently on ``student_train`` with zero ``ctrl_val`` leakage.
    """

    def __init__(self) -> None:
        self._records: list[dict[str, Any]] = []

    def record_scalar_gap(
        self,
        *,
        workflow_id: str,
        app_digest: str,
        inkling_score: float,
        lfm3_score: float,
        cases_evaluated: int,
    ) -> dict[str, Any]:
        entry = {
            'workflow_id': str(workflow_id),
            'app_digest': str(app_digest),
            'inkling_score': float(inkling_score),
            'lfm3_score': float(lfm3_score),
            'portability_gap': float(inkling_score) - float(lfm3_score),
            'cases_evaluated': int(cases_evaluated),
            'distillation_source_split': 'student_train_only',
        }
        self._records.append(entry)
        return entry

    def top_gap_apps(self, limit: int = 10, *, min_gap: float = 0.05) -> list[dict[str, Any]]:
        eligible = [r for r in self._records if r['portability_gap'] >= float(min_gap)]
        eligible.sort(key=lambda r: r['portability_gap'], reverse=True)
        return eligible[:max(0, int(limit))]

