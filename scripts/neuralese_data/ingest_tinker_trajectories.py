#!/usr/bin/env python3
"""Ingest Thinking Machines Tinker (Inkling-2-Mini) trajectory archives into LFM3 SFT / Expert Iteration.

Supports ALL Tinker archive formats (read-only on every archive):
  1. ``TrajectoryRecorder`` JSONL / ``.jsonl.zst`` files (e.g. ``recorded-rollouts.jsonl`` from
     ``tinker_rl_loop.py``, schema ``natlang.rollout/1``).
  2. ``teacher_gen.py`` pool directories containing ``manifest.jsonl`` and ``episodes/t*/rollouts.jsonl``
     (or ``.jsonl.zst``; e.g. ``tinker-teacher-gen-sft250/``).
  3. S7 per-episode collector pool directories (e.g. ``collect_bgkit_tinker.py`` /
     ``tinker-bgkit-privileged-*``) containing ``manifest.jsonl`` and
     ``episodes/t*/{cases,packet,rewards,queue}.jsonl`` + ``row-*/sample-*/results.jsonl`` (or ``.jsonl.zst``).

Standing invariants enforced fail-closed:
  - **Strict held-set separation:** excludes every task ID and source-group / split-group sibling in
    ``held_eval.exclusion_ids()`` and ``held_eval.training_exclusion_ids()`` (covers ``held-v3``,
    ``held-v2`` via ``also_excludes``, and reservations). Unknown tasks fail closed unless
    ``--allow-unknown-case`` is explicitly passed.
  - **No teacher reasoning or empty think blocks as targets (AGENTS.md):** every teacher turn renders
    through ``sft_sources.render_call(..., source='teacher', teacher_think='context', lead_in='context',
    own_empty_think='context')`` + ``exp0_sft.context_masks(...)``, so teacher ``<think>...</think>``
    blocks, empty think blocks, lead-in narration before tool calls, and post-EOS separators ALWAYS
    carry loss weight ``0.0`` (zero-weight context). Optional ``--filled-chains`` substitutes
    student-filled reasoning chains (``filled_reasoning.py``) wherever available without duplication.
  - **Passing + optional weighted partial trajectories:** ingests strict verified passes at
    ``--pass-weight`` (default ``1.0``, round prefix ``teacher-inkling-pass:...``) and optionally
    (``--include-partial``) high-graded partial trajectories weighted by reward or a fixed scale
    (round prefix ``teacher-inkling-partial:...``, with runtime-error tool turns filtered out by default).

Outputs (when ``--out DIR`` is given and ``--dry-run`` is not set):
  - ``DIR/chains.pkl``: ``natlang.sft-chains/1`` directly consumable by ``exp0_sft.py train --chains``
    and ``sft_sources.py build --aux inkling=DIR/chains.pkl,share=...,task_tokens=...``.
  - ``DIR/val-inkling.pkl`` (when ``--val-fraction > 0``): task-disjoint validation chains.
  - ``DIR/episodes.jsonl.zst`` (when ``--write-sft-episodes`` is set): ``sft_sources.py``-compatible
    extracted episodes for ``filled_reasoning.py``.
  - ``DIR/manifest.json``: full funnel, held-exclusion audit, token counts, and per-archive breakdown.
"""
from __future__ import annotations

import argparse
import collections
import hashlib
import io
import json
import os
import pickle
import re
import sys
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE), str(REPO / 'scripts' / 'rl_tasks')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

SCHEMA_CHAINS = 'natlang.sft-chains/1'
SCHEMA_MANIFEST = 'natlang.tinker-distill-manifest/1'

# Mirrors program_tune.py ERROR_RESULT: tool outputs that indicate a runtime/checker error on partial trajectories.
ERROR_RESULT = re.compile(
    r'^\s*(?:[A-Z][A-Za-z]*Error\b|Error\b|\d+:\d+ [a-z][a-z-]*:|rejected\b|[A-Za-z_][\w.]*: failed:)'
)

# Exact collection-only suffix appended by ts-host/src/model/teacher-text-neuralese.ts during teacher API collection.
# Stripped from system prompts when the turn has no actual teacher-text Neuralese stubs so LFM3 sees its exact student
# system prompt; any turn with actual [[teacher-text / nzt1_ / type=="teacher_text" stubs stays strictly refused.
_TEACHER_TEXT_SUFFIX_RE = re.compile(
    r'\n+Explicit teacher text-Neuralese transport for this collection only:.*?\Z',
    re.DOTALL,
)

# Foreign Inkling / Tinker special control tokens that occasionally leak into plain-text assistant targets or
# messages when Tinker decoding strips or mis-parses frame boundaries. Rejecting any turn containing these tokens
# prevents LFM3 from training on raw foreign chat-template markers at weight=1.0 (--allow-foreign-control-tokens opts out).
FOREIGN_CONTROL_TOKEN_RE = re.compile(
    r'<\|(?:'
    r'message_(?:model|user|system|tool)'
    r'|content_(?:invoke_tool_json|model_end_sampling|tool_result|reasoning|thinking|text)'
    r'|end_message'
    r')\|>'
)


def find_foreign_control_token(obj: Any) -> str | None:
    """Return the first leaked Inkling/Tinker control token string found recursively inside ``obj``, else ``None``."""
    if isinstance(obj, str):
        m = FOREIGN_CONTROL_TOKEN_RE.search(obj)
        return m.group(0) if m else None
    if isinstance(obj, Mapping):
        for val in obj.values():
            found = find_foreign_control_token(val)
            if found is not None:
                return found
        return None
    if isinstance(obj, (list, tuple)):
        for item in obj:
            found = find_foreign_control_token(item)
            if found is not None:
                return found
    return None


def strip_teacher_text_collection_prompt(messages: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Strip ts-host's collection-only ``Explicit teacher text-Neuralese transport`` suffix from system messages."""
    cleaned: list[dict[str, Any]] = []
    for msg in messages:
        if not isinstance(msg, Mapping):
            continue
        if msg.get('role') == 'system' and isinstance(msg.get('content'), str) and (
            'Explicit teacher text-Neuralese transport for this collection only:' in msg['content']
        ):
            new_content = _TEACHER_TEXT_SUFFIX_RE.sub('', msg['content'])
            cleaned.append({**msg, 'content': new_content})
        else:
            cleaned.append(dict(msg))
    return cleaned


def _iter_jsonl(path: str | Path):
    """Stream JSON objects from a ``.jsonl`` or ``.jsonl.zst`` file."""
    p = Path(path)
    if str(p).endswith('.zst'):
        import zstandard
        with p.open('rb') as raw:
            with zstandard.ZstdDecompressor().stream_reader(raw) as reader:
                for line in io.TextIOWrapper(reader, encoding='utf-8'):
                    if line.strip():
                        yield json.loads(line)
    else:
        with p.open('r', encoding='utf-8') as fh:
            for line in fh:
                if line.strip():
                    yield json.loads(line)


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _message_text(message: Mapping[str, Any]) -> str:
    content = message.get('content')
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return ''.join(str(part.get('text') or '') for part in content if isinstance(part, Mapping))
    return ''


def _tool_results(messages: Sequence[Mapping[str, Any]]) -> dict[str, str]:
    return {
        str(m.get('tool_call_id')): _message_text(m)
        for m in messages
        if isinstance(m, Mapping) and m.get('role') == 'tool' and m.get('tool_call_id') is not None
    }


def _has_reasoning_text(target: Mapping[str, Any]) -> bool:
    for key in ('thinking', 'reasoning', 'reasoning_content'):
        val = target.get(key)
        if isinstance(val, str) and val.strip():
            return True
    content = target.get('content')
    if isinstance(content, str) and '<think>' in content and '</think>' in content:
        inner = content.split('<think>', 1)[1].split('</think>', 1)[0]
        return bool(inner.strip())
    return False


def _is_empty_reply(target: Mapping[str, Any]) -> bool:
    has_content = isinstance(target.get('content'), str) and bool(target['content'].strip())
    has_tools = bool(target.get('tool_calls'))
    return not has_content and not has_tools


def _turn_has_error_tool_result(turns: Sequence[Mapping[str, Any]], index: int) -> bool:
    """Return True if any tool call emitted at ``turns[index]`` produced a runtime/checker error in a later turn."""
    target = turns[index].get('target') or {}
    tool_calls = target.get('tool_calls') or ()
    if not tool_calls:
        return False
    later_results: dict[str, str] = {}
    for later in turns[index + 1:]:
        later_results.update(_tool_results(later.get('messages') or ()))
    for call in tool_calls:
        cid = call.get('id')
        if cid is not None and str(cid) in later_results:
            if ERROR_RESULT.match(later_results[str(cid)]):
                return True
    return False


def _is_context_only_turn(turn: Mapping[str, Any]) -> bool:
    """Return True when a turn is marked as non-target context (e.g. replayed backward-checkpoint prefix)."""
    if bool(turn.get('context_only')):
        return True
    if 'train_target' in turn and turn.get('train_target') is False:
        return True
    return False


def is_scoring_probe_turn(turn: Mapping[str, Any]) -> bool:
    """Return True if ``turn`` is a bogus captured ``promptLogprobRequest`` scoring probe turn."""
    from natlang_neuralese.data.decision_graph import is_decision_scoring_probe_turn

    return is_decision_scoring_probe_turn(turn)


def is_probe_only_truncated_success(ep: Mapping[str, Any]) -> bool:
    """Return True iff an episode achieved verified ``outcome == 'task_success'`` but was falsely flagged
    ``timed_out=True, passed=False`` solely because legacy ``TinkerSamplingProxy`` sampled ``prompt_logprobs: 0``
    scoring probes with ``max_tokens=1`` (``finish_reason='length'`` -> ``truncated=True``).

    Fail-closed: returns False if there are zero probe turns, zero real turns, or ANY non-probe turn was truncated.
    """
    if str(ep.get('outcome') or '') != 'task_success':
        return False
    if bool(ep.get('passed')) or not bool(ep.get('timed_out')):
        return False
    turns = ep.get('turns') or ()
    if not turns:
        return False
    probe_count = 0
    non_probe_count = 0
    for t in turns:
        if not isinstance(t, Mapping):
            continue
        if is_scoring_probe_turn(t):
            probe_count += 1
        else:
            non_probe_count += 1
            if bool(t.get('truncated')):
                return False
    return probe_count > 0 and non_probe_count > 0


def _turns_digest(turns: Sequence[Mapping[str, Any]]) -> str:
    """Canonical digest of an episode's assistant target actions for exact-duplicate removal."""
    sig = []
    for t in turns:
        if is_scoring_probe_turn(t):
            continue
        tgt = t.get('target') or {}
        entry: dict[str, Any] = {
            'content': tgt.get('content'),
            'tool_calls': tgt.get('tool_calls'),
        }
        if _is_context_only_turn(t):
            entry['context_only'] = True
        sig.append(entry)
    return _sha256_text(json.dumps(sig, sort_keys=True, ensure_ascii=False))


# --------------------------------------------------------------------------- Renderer


class FlexibleTemplateRenderer:
    """``sft_sources.TemplateRenderer``-compatible renderer accepting EITHER a prepared tokenizer dir
    (``model_type.json``) OR a standard HF base model dir (``config.json``)."""

    def __init__(self, tokenizer_dir: str | Path):
        from transformers import AutoTokenizer
        from natlang_neuralese.common.hashing import sha256_file_hex
        from natlang_neuralese.serve.chat import bind_history_reasoning, tool_call_format
        from natlang_neuralese.serve.engine import Engine
        from natlang_neuralese.serve.segment_tokens import SegmentTokenCache

        tdir = Path(tokenizer_dir)
        mt_file = tdir / 'model_type.json'
        cfg_file = tdir / 'config.json'
        if mt_file.is_file():
            model_type = json.loads(mt_file.read_text(encoding='utf-8'))['model_type']
        elif cfg_file.is_file():
            model_type = json.loads(cfg_file.read_text(encoding='utf-8'))['model_type']
        else:
            raise FileNotFoundError(f'{tdir}: expected model_type.json or config.json')

        tokenizer = AutoTokenizer.from_pretrained(str(tdir), trust_remote_code=False)
        self.tokenizer = bind_history_reasoning(tokenizer, model_type=model_type)
        self._token_cache = SegmentTokenCache.for_tokenizer(self.tokenizer)
        self.tool_call_format = tool_call_format(model_type)
        self.prompt_rendering = 'full'
        self._engine = Engine
        self.identity = {
            'tokenizer_dir': str(tdir),
            'model_type': model_type,
            'tokenizer_sha256': sha256_file_hex(tdir / 'tokenizer.json') if (tdir / 'tokenizer.json').is_file() else None,
            'chat_template_sha256': (
                sha256_file_hex(tdir / 'chat_template.jinja') if (tdir / 'chat_template.jinja').is_file() else None
            ),
            'history_reasoning': getattr(self.tokenizer, 'natlang_history_reasoning', None),
        }

    def _template(self, messages, tools):
        return self._engine._template(self, messages, tools)

    def render_request(self, messages, tools=None, template=None, *, response_tools=None):
        return self._engine.render_request(self, messages, tools, template, response_tools=response_tools)

    def _tokens(self, text):
        return self._engine._tokens(self, text)

    def _template_tokens(self, text, escape_nonce=''):
        return self._engine._template_tokens(self, text, escape_nonce)

    @property
    def specials(self):
        return self._engine.specials.fget(self)

    def render(self, messages, tools, target):
        from natlang_neuralese.serve.targets import target_items
        import sft_sources

        clean_target = {k: v for k, v in target.items() if v is not None}
        bad = sft_sources._has_teacher_text_pollution(messages, clean_target)
        if bad is not None:
            raise ValueError(f'refusing poisoned teacher_text rendering: {bad}')
        before, rest = target_items(self, list(messages), tools, clean_target)
        if any(kind != 'tok' for kind, _ in before + rest):
            raise ValueError('native-state blocks in a text-only rendering')
        return [i for _, i in before], [i for _, i in rest]


# --------------------------------------------------------------------------- Archive Readers


def iter_recorded_episodes(paths: Sequence[str | Path]) -> Iterable[dict[str, Any]]:
    """Yield normalized episode dicts from ``TrajectoryRecorder`` JSONL/zst files."""
    for raw_path in paths:
        path = Path(raw_path)
        archive = path.parent.name if path.name.startswith('recorded-rollouts') else path.stem
        for line_idx, row in enumerate(_iter_jsonl(path)):
            if not isinstance(row, dict) or not row.get('task_id'):
                continue
            meta = row.get('metadata') if isinstance(row.get('metadata'), dict) else {}
            rubric = row.get('rubric') if isinstance(row.get('rubric'), dict) else {}
            turns = row.get('turns') or []
            reward = float(row.get('reward') or 0.0)
            passed = bool(row.get('passed'))
            timed_out = bool(row.get('timed_out'))
            outcome = str(meta.get('outcome') or row.get('outcome') or ('task_success' if passed else 'unknown'))
            step = int(row.get('training_step') or 0)
            key = f'{archive}:line{line_idx}:s{step}'
            yield {
                'key': key,
                'archive': archive,
                'archive_path': str(path),
                'archive_kind': 'recorded',
                'task_id': str(row['task_id']),
                'family': str(row.get('family') or meta.get('family') or rubric.get('family') or ''),
                'source_groups': list(row.get('source_groups') or meta.get('source_groups') or ()),
                'source_ids': list(row.get('source_ids') or meta.get('source_ids') or ()),
                'teacher': str(row.get('teacher') or 'tinker:unknown'),
                'checkpoint_path': row.get('checkpoint_path'),
                'training_step': step,
                'outcome': outcome,
                'reward': reward,
                'passed': passed,
                'timed_out': timed_out,
                'turns': turns,
                'task': None,
            }


def _present_jsonl_path(path: Path) -> Path | None:
    """Return ``path`` if present as a file, else ``path + '.zst'`` if compacted, else ``None``."""
    if path.is_file():
        return path
    zst = path.with_name(path.name + '.zst')
    if zst.is_file():
        return zst
    return None


def _teacher_from_metadata(
    manifest_rec: Mapping[str, Any],
    result_row: Mapping[str, Any] | None = None,
) -> tuple[str, str | None]:
    teacher_info = manifest_rec.get('teacher')
    if isinstance(teacher_info, Mapping):
        provider = str(teacher_info.get('provider') or 'tinker')
        model_id = teacher_info.get('model_id')
        return f'{provider}:{model_id or "unknown"}', (str(model_id) if model_id else None)
    if isinstance(teacher_info, str) and teacher_info.strip():
        return teacher_info.strip(), None
    prov = (result_row or {}).get('provenance') if isinstance(result_row, Mapping) else None
    prov_model = prov.get('model') if isinstance(prov, Mapping) else None
    if isinstance(prov_model, str) and prov_model.strip():
        model_str = prov_model.strip()
        label = model_str if model_str.startswith('tinker:') else f'tinker:{model_str}'
        return label, model_str
    return 'tinker:unknown', None


def _resolve_s7_episode_dir(pool_dir: Path, rec: Mapping[str, Any]) -> Path | None:
    """Resolve an S7 per-episode directory (e.g. ``episodes/t000007``) from a pool ``manifest.jsonl`` record."""
    for key in ('episode_dir', 'dir', 'run_dir'):
        val = rec.get(key)
        if isinstance(val, str) and val:
            cand = Path(val)
            if not cand.is_absolute():
                cand = pool_dir / cand
            if cand.is_dir():
                return cand
            alt = pool_dir / 'episodes' / Path(val).name
            if alt.is_dir():
                return alt
    ep_name = rec.get('episode')
    if isinstance(ep_name, str) and ep_name:
        cand = pool_dir / 'episodes' / ep_name
        if cand.is_dir():
            return cand
    idx = rec.get('index')
    if idx is not None and not isinstance(idx, bool):
        try:
            idx_int = int(idx)
        except (TypeError, ValueError):
            idx_int = None
        if idx_int is not None:
            for name in (f't{idx_int:06d}', f't{idx_int}'):
                cand = pool_dir / 'episodes' / name
                if cand.is_dir():
                    return cand
    return None


def _find_s7_results_file(
    ep_dir: Path,
    group_idx: int,
    sample_idx: int,
    queue_output: str | None = None,
) -> Path | None:
    """Locate an S7 sample's ``results.jsonl`` (or ``.jsonl.zst``), never matching ``.manifest.json``."""
    direct = _present_jsonl_path(ep_dir / f'row-{group_idx:03d}' / f'sample-{sample_idx:02d}' / 'results.jsonl')
    if direct is not None:
        return direct
    if isinstance(queue_output, str) and queue_output:
        qpath = Path(queue_output)
        found = _present_jsonl_path(qpath)
        if found is not None:
            return found
        if len(qpath.parts) >= 3:
            rel = ep_dir / qpath.parents[1].name / qpath.parent.name / qpath.name
            found = _present_jsonl_path(rel)
            if found is not None:
                return found
    if group_idx == 0 and sample_idx == 0:
        sample_dirs = sorted(p for p in ep_dir.glob('row-*/sample-*') if p.is_dir())
        if len(sample_dirs) == 1:
            return _present_jsonl_path(sample_dirs[0] / 'results.jsonl')
    return None


def _load_first_jsonl_dict(path: Path | None) -> dict[str, Any] | None:
    if path is None:
        return None
    for row in _iter_jsonl(path):
        if isinstance(row, dict):
            return row
    return None


def _iter_s7_episode_dir(
    ep_dir: Path,
    *,
    archive: str,
    manifest_rec: Mapping[str, Any],
    manifest_idx: int,
) -> Iterable[dict[str, Any]]:
    """Yield normalized episode dicts from one S7 collector per-episode directory."""
    from natlang_neuralese.rl.task_rollouts import (
        classify_case,
        graded_reward,
        neuralese_exchanges,
        reward_of,
        rollout_turns,
    )

    local_cases: dict[str, dict[str, Any]] = {}
    packet_rows: list[dict[str, Any]] = []
    for fname in ('cases.jsonl', 'packet.jsonl'):
        fpath = _present_jsonl_path(ep_dir / fname)
        if fpath is None:
            continue
        for crow in _iter_jsonl(fpath):
            if not isinstance(crow, dict):
                continue
            if fname == 'packet.jsonl':
                packet_rows.append(crow)
            if crow.get('id') and str(crow['id']) not in local_cases:
                local_cases[str(crow['id'])] = crow
    if not packet_rows and local_cases:
        packet_rows = list(local_cases.values())

    queue_by_gs: dict[tuple[int, int], dict[str, Any]] = {}
    queue_by_ts: dict[tuple[str, int], dict[str, Any]] = {}
    queue_path = _present_jsonl_path(ep_dir / 'queue.jsonl')
    if queue_path is not None:
        for qrow in _iter_jsonl(queue_path):
            if not isinstance(qrow, dict):
                continue
            q_sample = int(qrow.get('sample', 0))
            q_group = int(qrow.get('group', qrow.get('index', 0)))
            queue_by_gs[(q_group, q_sample)] = qrow
            if qrow.get('task_id'):
                queue_by_ts[(str(qrow['task_id']), q_sample)] = qrow

    rewards_path = _present_jsonl_path(ep_dir / 'rewards.jsonl')
    if rewards_path is not None:
        for r_idx, rew_row in enumerate(_iter_jsonl(rewards_path)):
            if not isinstance(rew_row, dict):
                continue
            group_idx = int(rew_row.get('group', 0))
            sample_idx = int(rew_row.get('sample', r_idx))
            tid = str(rew_row.get('task_id') or manifest_rec.get('task_id') or '')
            if not tid and 0 <= group_idx < len(packet_rows):
                tid = str(packet_rows[group_idx].get('id') or '')
            if not tid:
                continue
            case_row = local_cases.get(tid)
            if case_row is None and 0 <= group_idx < len(packet_rows) and str(packet_rows[group_idx].get('id') or '') == tid:
                case_row = packet_rows[group_idx]
            q_entry = queue_by_gs.get((group_idx, sample_idx)) or queue_by_ts.get((tid, sample_idx))
            results_path = _find_s7_results_file(
                ep_dir, group_idx, sample_idx, (q_entry or {}).get('output'),
            )
            result_row = _load_first_jsonl_dict(results_path)
            turns = rollout_turns(result_row) if result_row is not None else []

            outcome = str(rew_row.get('outcome') or 'unknown')
            raw_reward = rew_row.get('reward')
            raw_graded = rew_row.get('graded_reward')
            unscored = raw_reward is None
            quality = float(raw_reward) if raw_reward is not None else 0.0
            graded = float(raw_graded) if raw_graded is not None else quality
            finish_status = rew_row.get('finish_status')
            timed_out = bool(
                unscored
                or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded', 'unresolved')
                or finish_status in ('timeout', 'timed_out')
            )
            passed = (outcome == 'task_success') and (quality >= 1.0) and (not timed_out)
            eff_reward = 1.0 if passed else (0.0 if timed_out else max(0.0, min(1.0, graded)))
            teacher_label, checkpoint_path = _teacher_from_metadata(manifest_rec, result_row)
            nl_exchanges = int(
                rew_row.get('neuralese_exchanges')
                if rew_row.get('neuralese_exchanges') is not None
                else ((manifest_rec.get('report') or {}).get('neuralese_exchanges') or 0)
            )
            yield {
                'key': f'{archive}:{ep_dir.name}:r{group_idx}:s{sample_idx}:m{manifest_idx}',
                'archive': archive,
                'archive_path': str(results_path or ep_dir),
                'archive_kind': 'teacher_pool_s7',
                'task_id': tid,
                'family': str(rew_row.get('family') or manifest_rec.get('family') or (case_row or {}).get('family') or ''),
                'source_groups': list((case_row or {}).get('source_groups') or ()),
                'source_ids': list((case_row or {}).get('source_ids') or ()),
                'teacher': teacher_label,
                'checkpoint_path': checkpoint_path,
                'training_step': 0,
                'outcome': outcome,
                'reward': eff_reward,
                'passed': passed,
                'timed_out': timed_out,
                'neuralese_exchanges': nl_exchanges,
                'turns': turns,
                'task': case_row,
            }
        return

    # Fallback when rewards.jsonl is absent: scan row-*/sample-*/results.jsonl[.zst] and classify via task_rollouts.
    sample_dirs = sorted(p for p in ep_dir.glob('row-*/sample-*') if p.is_dir())
    for s_idx, sample_dir in enumerate(sample_dirs):
        results_path = _present_jsonl_path(sample_dir / 'results.jsonl')
        if results_path is None:
            continue
        row_match = re.fullmatch(r'row-(\d+)', sample_dir.parent.name)
        sample_match = re.fullmatch(r'sample-(\d+)', sample_dir.name)
        group_idx = int(row_match.group(1)) if row_match else 0
        sample_idx = int(sample_match.group(1)) if sample_match else s_idx
        case_row = packet_rows[group_idx] if 0 <= group_idx < len(packet_rows) else None
        tid = str((case_row or {}).get('id') or manifest_rec.get('task_id') or '')
        if not tid:
            continue
        if case_row is None:
            case_row = local_cases.get(tid)
        result_row = _load_first_jsonl_dict(results_path)
        turns = rollout_turns(result_row) if result_row is not None else []
        outcome = str(classify_case(result_row, None))
        raw_reward = reward_of(outcome, None)
        raw_graded = graded_reward(outcome, raw_reward, result_row, (case_row or {}).get('semantics'))
        unscored = raw_reward is None
        quality = float(raw_reward) if raw_reward is not None else 0.0
        graded = float(raw_graded) if raw_graded is not None else quality
        timed_out = bool(
            unscored
            or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded', 'unresolved')
        )
        passed = (outcome == 'task_success') and (quality >= 1.0) and (not timed_out)
        eff_reward = 1.0 if passed else (0.0 if timed_out else max(0.0, min(1.0, graded)))
        teacher_label, checkpoint_path = _teacher_from_metadata(manifest_rec, result_row)
        exec_graph = ((result_row or {}).get('outcome') or {}).get('execution_graph') or []
        nl_exchanges = (
            int(neuralese_exchanges({'turns': turns, 'execution_graph': exec_graph}, captured=any('sampling' in t for t in turns)))
            if turns else 0
        )
        yield {
            'key': f'{archive}:{ep_dir.name}:r{group_idx}:s{sample_idx}:m{manifest_idx}',
            'archive': archive,
            'archive_path': str(results_path),
            'archive_kind': 'teacher_pool_s7',
            'task_id': tid,
            'family': str(manifest_rec.get('family') or (case_row or {}).get('family') or ''),
            'source_groups': list((case_row or {}).get('source_groups') or ()),
            'source_ids': list((case_row or {}).get('source_ids') or ()),
            'teacher': teacher_label,
            'checkpoint_path': checkpoint_path,
            'training_step': 0,
            'outcome': outcome,
            'reward': eff_reward,
            'passed': passed,
            'timed_out': timed_out,
            'neuralese_exchanges': nl_exchanges,
            'turns': turns,
            'task': case_row,
        }


def iter_teacher_pool_episodes(pool_dirs: Sequence[str | Path]) -> Iterable[dict[str, Any]]:
    """Yield normalized episode dicts from ``teacher_gen.py`` or S7 per-episode pool directories."""
    for raw_dir in pool_dirs:
        pool_dir = Path(raw_dir)
        manifest_path = pool_dir / 'manifest.jsonl'
        if not manifest_path.is_file():
            raise FileNotFoundError(f'{manifest_path}: teacher pool is missing manifest.jsonl')
        archive = pool_dir.name
        s7_latest: dict[Path, tuple[int, Path, dict[str, Any]]] = {}
        for m_idx, rec in enumerate(_iter_jsonl(manifest_path)):
            if not isinstance(rec, dict):
                continue
            rollouts_ref = rec.get('rollouts')
            if not rollouts_ref:
                ep_dir = _resolve_s7_episode_dir(pool_dir, rec)
                if ep_dir is not None:
                    # Retries append to manifest.jsonl and overwrite episodes/tNNNNNN on disk; keep the latest row.
                    s7_latest[ep_dir.resolve()] = (m_idx, ep_dir, rec)
                continue
            rpath = _present_jsonl_path(Path(rollouts_ref))
            if rpath is None:
                # Support relocated pool directories by falling back to relative episodes/<ep>/rollouts.jsonl[.zst].
                ref_path = Path(rollouts_ref)
                rpath = _present_jsonl_path(pool_dir / 'episodes' / ref_path.parent.name / ref_path.name)
                if rpath is None:
                    continue
            ep_dir = rpath.parent
            local_cases: dict[str, dict[str, Any]] = {}
            cases_file = _present_jsonl_path(ep_dir / 'cases.jsonl')
            if cases_file is not None:
                for crow in _iter_jsonl(cases_file):
                    if isinstance(crow, dict) and crow.get('id'):
                        local_cases[str(crow['id'])] = crow
            teacher_label, checkpoint_path = _teacher_from_metadata(rec)
            for r_idx, row in enumerate(_iter_jsonl(rpath)):
                if not isinstance(row, dict) or not row.get('task_id'):
                    continue
                tid = str(row['task_id'])
                case_row = local_cases.get(tid)
                outcome = str(row.get('outcome') or 'unknown')
                rew = row.get('reward')
                if isinstance(rew, Mapping):
                    quality = float(rew.get('quality') or 0.0)
                    graded = float(rew.get('graded') if rew.get('graded') is not None else quality)
                elif rew is None:
                    quality = 1.0 if outcome == 'task_success' else 0.0
                    graded = quality
                else:
                    quality = float(rew)
                    graded = quality
                timed_out = bool(
                    row.get('timed_out')
                    or row.get('unscored')
                    or outcome in ('timeout', 'timed_out', 'budget_exhaustion', 'budget_exceeded')
                )
                passed = (outcome == 'task_success') and (quality >= 1.0) and (not timed_out)
                eff_reward = 1.0 if passed else (0.0 if timed_out else max(0.0, min(1.0, graded)))
                sample_id = row.get('sample', r_idx)
                yield {
                    'key': f'{archive}:{ep_dir.name}:s{sample_id}:m{m_idx}',
                    'archive': archive,
                    'archive_path': str(rpath),
                    'archive_kind': 'teacher_pool',
                    'task_id': tid,
                    'family': str(row.get('family') or rec.get('family') or (case_row or {}).get('family') or ''),
                    'source_groups': list(
                        row.get('source_groups') or (case_row or {}).get('source_groups') or ()
                    ),
                    'source_ids': list(row.get('source_ids') or (case_row or {}).get('source_ids') or ()),
                    'teacher': teacher_label,
                    'checkpoint_path': checkpoint_path,
                    'training_step': 0,
                    'outcome': outcome,
                    'reward': eff_reward,
                    'passed': passed,
                    'timed_out': timed_out,
                    'neuralese_exchanges': int(row.get('neuralese_exchanges') or 0),
                    'turns': row.get('turns') or [],
                    'task': case_row,
                }
        for _, (m_idx, ep_dir, rec) in sorted(s7_latest.items(), key=lambda kv: (kv[1][1].name, kv[1][0])):
            yield from _iter_s7_episode_dir(ep_dir, archive=archive, manifest_rec=rec, manifest_idx=m_idx)


# --------------------------------------------------------------------------- Held Exclusion Closure


def load_case_index(pool_paths: Sequence[str | Path]) -> dict[str, dict[str, Any]]:
    """Load ``{task_id: case_row}`` from pool JSONL files for full held-set closure verification."""
    cases: dict[str, dict[str, Any]] = {}
    for raw in pool_paths:
        path = Path(raw)
        if not path.is_file():
            raise FileNotFoundError(f'Case pool file not found: {path}')
        for row in _iter_jsonl(path):
            if not isinstance(row, dict):
                continue
            case = row['task'] if isinstance(row.get('task'), dict) else row
            cid = case.get('id')
            if cid and str(cid) not in cases:
                cases[str(cid)] = case
    return cases


def build_held_exclusions(
    held_manifest: str | Path | None,
    cases: Mapping[str, Mapping[str, Any]],
) -> tuple[frozenset[str], frozenset[str], str]:
    """Compute fail-closed held exclusions: ``(excluded_task_ids, excluded_groups, resolved_manifest_path)``.

    Covers BOTH ``held_eval.exclusion_ids(manifest)`` (held-v3 + held-v2 via ``also_excludes`` +
    split_groups) AND ``held_eval.training_exclusion_ids(cases, manifest)`` (full source-group /
    split-group sibling closure over all loaded case rows).
    """
    from natlang_neuralese.rl.held_eval import exclusion_ids, training_exclusion_ids

    if held_manifest is None:
        import grpo as grpo_mod
        manifest_path = Path(grpo_mod.default_held())
    else:
        manifest_path = Path(held_manifest)
    if not manifest_path.is_file():
        raise FileNotFoundError(f'Held manifest not found: {manifest_path}')

    manifest_doc = json.loads(manifest_path.read_text(encoding='utf-8'))
    case_list = list(cases.values())
    if manifest_doc.get('pool') is not None:
        direct = set(exclusion_ids(str(manifest_path)))
    else:
        direct = set(exclusion_ids(str(manifest_path), cases=case_list))
    closure = set(training_exclusion_ids(case_list, str(manifest_path))) if case_list else set()
    excluded_ids = frozenset(direct | closure)

    # Also collect declared excluded split/source groups from manifest (+ also_excludes) to guard inline metadata.
    excluded_groups: set[str] = set()
    to_visit = [manifest_path]
    visited: set[Path] = set()
    while to_visit:
        mp = to_visit.pop().resolve()
        if mp in visited or not mp.is_file():
            continue
        visited.add(mp)
        doc = json.loads(mp.read_text(encoding='utf-8'))
        for key in ('excluded_split_groups', 'excluded_source_groups', 'source_groups'):
            for g in doc.get(key) or ():
                if isinstance(g, str) and g:
                    excluded_groups.add(g)
        for task in doc.get('tasks') or ():
            if isinstance(task, Mapping):
                for key in ('split_group',):
                    v = task.get(key)
                    if isinstance(v, str) and v:
                        excluded_groups.add(v)
                for g in task.get('source_groups') or ():
                    if isinstance(g, str) and g:
                        excluded_groups.add(g)
        for also in doc.get('also_excludes') or ():
            also_path = also.get('path') if isinstance(also, Mapping) else (also if isinstance(also, str) else None)
            if isinstance(also_path, str) and also_path:
                cand = Path(also_path)
                if not cand.is_absolute():
                    cand = mp.parent / cand
                if cand.is_file():
                    to_visit.append(cand)
    # Any source_group belonging to an excluded case row is also blocked.
    for cid in excluded_ids:
        crow = cases.get(cid)
        if crow:
            for g in crow.get('source_groups') or ():
                if isinstance(g, str) and g:
                    excluded_groups.add(g)
            sg = (crow.get('curriculum') or {}).get('split_group')
            if isinstance(sg, str) and sg:
                excluded_groups.add(sg)

    return excluded_ids, frozenset(excluded_groups), str(manifest_path)


def check_episode_held(
    ep: Mapping[str, Any],
    excluded_ids: frozenset[str],
    excluded_groups: frozenset[str],
    case_index: Mapping[str, Mapping[str, Any]],
    *,
    allow_unknown_case: bool = False,
) -> str | None:
    """Return block reason if the episode touches any held task/sibling or fails closed, else ``None``."""
    tid = str(ep['task_id'])
    if tid in excluded_ids:
        return 'held_task_id'
    for sid in ep.get('source_ids') or ():
        if str(sid) in excluded_ids:
            return 'held_source_id'
    for grp in ep.get('source_groups') or ():
        if str(grp) in excluded_groups or str(grp) in excluded_ids:
            return 'held_source_group'
    case_row = ep.get('task') or case_index.get(tid)
    if case_row is None:
        return None if allow_unknown_case else 'unknown_case'
    for grp in case_row.get('source_groups') or ():
        if str(grp) in excluded_groups or str(grp) in excluded_ids:
            return 'held_source_group'
    sg = (case_row.get('curriculum') or {}).get('split_group')
    if isinstance(sg, str) and (sg in excluded_groups or sg in excluded_ids):
        return 'held_split_group'
    return None


# --------------------------------------------------------------------------- Classification & Rendering


def classify_episode(
    ep: Mapping[str, Any],
    *,
    include_partial: bool = False,
    min_partial_reward: float = 0.25,
    pass_weight: float = 1.0,
    partial_weight_mode: str = 'reward',
    partial_weight_scale: float = 0.35,
    allow_truncated_success: bool = False,
    recover_probe_truncated_success: bool = True,
) -> tuple[str | None, float, str | None]:
    """Classify one episode into ``('pass' | 'partial' | None, token_weight, drop_reason)``."""
    turns = ep.get('turns') or ()
    if not turns:
        return None, 0.0, 'empty_turns'
    timed_out = bool(ep.get('timed_out'))
    passed = bool(ep.get('passed'))
    outcome = str(ep.get('outcome') or '')
    reward = float(ep.get('reward') or 0.0)

    if passed and not timed_out:
        return 'pass', float(pass_weight), None
    if recover_probe_truncated_success and is_probe_only_truncated_success(ep):
        return 'pass', float(pass_weight), None
    if allow_truncated_success and outcome == 'task_success':
        return 'pass', float(pass_weight), None
    if timed_out:
        return None, 0.0, 'timed_out'
    if include_partial and reward >= float(min_partial_reward):
        if partial_weight_mode == 'reward':
            w = max(0.0, min(1.0, reward)) * float(partial_weight_scale)
        elif partial_weight_mode == 'fixed':
            w = float(partial_weight_scale)
        else:
            raise ValueError(f'Unknown partial_weight_mode: {partial_weight_mode!r}')
        if w <= 0.0:
            return None, 0.0, 'zero_weight'
        return 'partial', float(w), None
    return None, 0.0, ('partial_excluded' if reward > 0.0 else 'failed')


def render_episode_chains(
    renderer: Any,
    ep: Mapping[str, Any],
    *,
    tier: str,
    episode_weight: float,
    decision_objective: bool = True,
    filter_partial_error_turns: bool = True,
    allow_foreign_control_tokens: bool = False,
    max_seq_len: int = 16384,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Render one normalized Inkling episode into ``exp0_sft`` chains with strict teacher-reasoning masking.

    Every turn renders via ``sft_sources.render_call(..., source='teacher', teacher_think='context',
    lead_in='context', own_empty_think='context')`` so teacher ``<think>...</think>`` blocks, empty
    think blocks, and narration before tool calls carry exact loss weight ``0.0``.
    """
    import exp0_sft
    import sft_sources

    stats = {
        'turns_total': 0,
        'turns_kept': 0,
        'turns_root_kept': 0,
        'turns_child_kept': 0,
        'turns_scoring_probe_skipped': 0,
        'turns_context_only_skipped': 0,
        'turns_empty_reply': 0,
        'turns_partial_error_filtered': 0,
        'turns_teacher_text_stub_skipped': 0,
        'turns_foreign_control_tokens_skipped': 0,
        'turns_zero_target_mass': 0,
        'turns_render_error': 0,
        'turns_reasoning_masked': 0,
        'turns_context_lead_masked': 0,
        'raw_target_tokens': 0,
        'masked_context_tokens': 0,
        'weighted_target_tokens': 0.0,
        'forward_tokens': 0,
        'decision_chains': 0,
    }
    turns = ep.get('turns') or ()
    round_key = f"teacher-inkling-{tier}:{ep['key']}"
    rows: list[dict[str, Any]] = []
    use_decisions = bool(decision_objective) and (tier == 'pass')

    for idx, turn in enumerate(turns):
        stats['turns_total'] += 1
        if is_scoring_probe_turn(turn):
            stats['turns_scoring_probe_skipped'] += 1
            continue
        if _is_context_only_turn(turn):
            stats['turns_context_only_skipped'] += 1
            continue
        target = turn.get('target') or {}
        if _is_empty_reply(target):
            stats['turns_empty_reply'] += 1
            continue
        if tier == 'partial' and filter_partial_error_turns and _turn_has_error_tool_result(turns, idx):
            stats['turns_partial_error_filtered'] += 1
            continue
        had_reasoning = _has_reasoning_text(target)
        clean_messages = strip_teacher_text_collection_prompt(turn.get('messages') or [])
        if sft_sources._has_teacher_text_pollution(clean_messages, target) is not None:
            stats['turns_teacher_text_stub_skipped'] += 1
            continue
        if not allow_foreign_control_tokens and (
            find_foreign_control_token(target) is not None or find_foreign_control_token(clean_messages) is not None
        ):
            stats['turns_foreign_control_tokens_skipped'] += 1
            continue
        try:
            call_payload: dict[str, Any] = {
                'messages': clean_messages,
                'tools': turn.get('tools') or [],
                'target': target,
            }
            if isinstance(turn.get('decision_reasoning'), Mapping):
                call_payload['decision_reasoning'] = turn['decision_reasoning']
            rendered = sft_sources.render_call(
                renderer,
                'teacher',
                call_payload,
                teacher_think='context',
                lead_in='context',
                own_empty_think='context',
                decisions=use_decisions,
                empty_think_first=True,
            )
            row, context_lead = sft_sources.rendered_row(
                rendered, 'teacher', round_key, idx, turn, backend_workarounds='context',
            )
        except Exception:
            stats['turns_render_error'] += 1
            continue

        if use_decisions and isinstance(turn.get('decision'), Mapping):
            rec_dec = turn['decision']
            if row.get('decision') is None and row.get('decisions') is None:
                # Fallback for explicitly recorded decision turns whose prompt omitted the prose suffix.
                rec_opts = rec_dec.get('options')
                if isinstance(rec_opts, list) and len(rec_opts) >= 2 and all(isinstance(o, str) for o in rec_opts):
                    from natlang_neuralese.data.decision_graph import decision_label
                    from natlang_neuralese.serve.native_learning import decision_sequences

                    lbl = rec_dec.get('chosen_index')
                    if lbl is None:
                        lbl = rec_dec.get('label')
                    if lbl is None:
                        lbl = decision_label(rec_opts, str(target.get('content') or '').strip())
                    if isinstance(lbl, int) and 0 <= lbl < len(rec_opts):
                        try:
                            split = os.environ.get('NATLANG_DECISION_TOKENIZATIONS', 'split') != 'canonical'
                            before, continuations, alternatives = decision_sequences(
                                renderer, list(clean_messages), turn.get('tools') or [], rec_opts, False, None, split,
                            )
                            scored_ids = [int(i) for _, i in before]
                            row_prompt = [int(i) for i in row['prompt']]
                            if all(k == 'tok' for k, _ in before) and scored_ids[:len(row_prompt)] == row_prompt:
                                shared = scored_ids[len(row_prompt):]
                                dec_obj: dict[str, Any] = {
                                    'options': [np.asarray(ids, np.int32) for ids in continuations],
                                    'label': int(lbl),
                                    'values': list(rec_opts),
                                    'label_source': 'verified-trajectory',
                                }
                                if shared:
                                    dec_obj['prefix'] = np.asarray(shared, np.int32)
                                if any(alternatives):
                                    dec_obj['alternatives'] = [
                                        [np.asarray(ids, np.int32) for ids in alts] for alts in alternatives
                                    ]
                                row['decision'] = dec_obj
                        except Exception:
                            pass
            if isinstance(row.get('decision'), dict) and rec_dec.get('options') == row['decision'].get('values'):
                if isinstance(rec_dec.get('log_probs'), list) and len(rec_dec['log_probs']) == len(row['decision']['values']):
                    row['decision']['recorded_log_probs'] = [float(x) for x in rec_dec['log_probs']]
                if isinstance(rec_dec.get('probabilities'), list) and len(rec_dec['probabilities']) == len(row['decision']['values']):
                    row['decision']['recorded_probabilities'] = [float(x) for x in rec_dec['probabilities']]

        if row.get('decision') is not None or row.get('decisions') is not None:
            if os.environ.get('NATLANG_SFT_DECISION_PASSTHROUGH', '1') != '0':
                if turn.get('imports') and not row.get('imports'):
                    row['imports'] = [tuple(i) for i in turn['imports']]
                if isinstance(turn.get('sources'), Mapping) and turn['sources']:
                    row.setdefault('sources', {})
                    for _k, _v in turn['sources'].items():
                        row['sources'].setdefault(_k, _v)
                if isinstance(turn.get('producer_docs'), Mapping) and turn['producer_docs']:
                    row['producer_docs'] = dict(turn['producer_docs'])
                    row.setdefault('sources', {})
                    for _k, _v in turn['producer_docs'].items():
                        row['sources'].setdefault(_k, _v)
            else:
                row.pop('imports', None)
                row.pop('sources', None)
                row.pop('producer_docs', None)

        if row.get('field_step'):
            continue

        sample_len = int(len(row['sample']))
        lead_int = int(context_lead)
        if had_reasoning:
            stats['turns_reasoning_masked'] += 1
        if lead_int > 0:
            stats['turns_context_lead_masked'] += 1

        weight = np.array(row['weight'], dtype=np.float32) if 'weight' in row else np.ones(sample_len, dtype=np.float32)
        if float(episode_weight) != 1.0:
            weight = (weight * np.float32(episode_weight)).astype(np.float32)
        row['weight'] = weight
        if float(weight.sum()) <= 0.0:
            stats['turns_zero_target_mass'] += 1
            continue

        stats['raw_target_tokens'] += sample_len
        stats['masked_context_tokens'] += int((weight == 0.0).sum())
        rows.append(row)
        stats['turns_kept'] += 1
        inv_role = turn.get('invocation_role')
        if inv_role == 'root':
            stats['turns_root_kept'] += 1
        elif inv_role == 'child':
            stats['turns_child_kept'] += 1

    if not rows:
        return [], stats

    chains = exp0_sft.chains_of(
        [{'task_id': ep['task_id'], 'round': round_key, 'rows': rows}],
        max_len=int(max_seq_len),
    )
    # Defense-in-depth: apply exp0_sft's exact empty-think, second-</think>, and post-<|im_end|> masks.
    exp0_sft.context_masks(chains, renderer.tokenizer, second_close=True)

    kept_chains: list[dict[str, Any]] = []
    for chain in chains:
        for _, _, seg_row in chain['segs']:
            seg_row.pop('prompt', None)
        mass = float(exp0_sft.chain_mass(chain))
        if mass <= 0.0:
            continue
        chain['part'] = 'teacher'
        chain['tier'] = tier
        chain['episode_reward'] = float(ep['reward'])
        chain['episode_weight'] = float(episode_weight)
        chain['teacher'] = ep['teacher']
        chain['archive'] = ep['archive']
        if ep.get('family'):
            chain['family'] = ep['family']
        if ep.get('source_groups'):
            chain['source_groups'] = list(ep['source_groups'])
        if int(ep.get('neuralese_exchanges') or 0) > 0:
            chain['neuralese_exchanges'] = int(ep['neuralese_exchanges'])
        kept_chains.append(chain)
        stats['weighted_target_tokens'] += mass
        stats['forward_tokens'] += int(len(chain['ids'])) + int(exp0_sft.source_tokens(chain))
        if chain.get('decision') is not None:
            stats['decision_chains'] += 1

    return kept_chains, stats


def replace_with_filled_chains(
    chains: list[dict[str, Any]],
    filled_paths: Sequence[str | Path],
    excluded_ids: frozenset[str],
    excluded_groups: frozenset[str],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Substitute student-filled reasoning chains (``filled_reasoning.py``) where available, never training twice."""
    report = {'filled_loaded': 0, 'filled_held_blocked': 0, 'raw_replaced': 0, 'filled_added': 0}
    if not filled_paths:
        return chains, report

    filled_by_round: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for fp in filled_paths:
        bundle = pickle.loads(Path(fp).read_bytes())
        for ch in bundle.get('chains') or ():
            report['filled_loaded'] += 1
            tid = str(ch.get('task') or '')
            sgs = ch.get('source_groups') or ()
            if tid in excluded_ids or any(str(g) in excluded_groups or str(g) in excluded_ids for g in sgs):
                report['filled_held_blocked'] += 1
                continue
            rkey = str(ch.get('round') or '')
            # filled_reasoning writes rounds as "filled:<episode_key>"
            base_key = rkey.removeprefix('filled:')
            filled_by_round[base_key].append(ch)

    if not filled_by_round:
        return chains, report

    out: list[dict[str, Any]] = []
    replaced_keys: set[str] = set()
    for ch in chains:
        rkey = str(ch.get('round') or '')
        # Match either full round key or key suffix after "teacher-inkling-<tier>:"
        suffix = rkey.split(':', 1)[1] if ':' in rkey else rkey
        matched_key = rkey if rkey in filled_by_round else (suffix if suffix in filled_by_round else None)
        if matched_key is not None:
            report['raw_replaced'] += 1
            if matched_key not in replaced_keys:
                replaced_keys.add(matched_key)
                out.extend(filled_by_round[matched_key])
                report['filled_added'] += len(filled_by_round[matched_key])
        else:
            out.append(ch)
    return out, report


def split_train_val_chains(
    chains: Sequence[dict[str, Any]],
    val_fraction: float,
    seed: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deterministic task-disjoint and full source-group-closure-disjoint train/val split.

    Uses Union-Find connected components across every chain's ``task`` AND ALL of its ``source_groups`` so two
    chains sharing a task OR any source group (at any position, including transitively) can never straddle the split.
    """
    if not chains or val_fraction <= 0.0:
        return list(chains), []
    val_fraction = min(0.5, max(0.0, float(val_fraction)))

    parent: dict[str, str] = {}

    def _find(x: str) -> str:
        root = x
        while parent.get(root, root) != root:
            root = parent[root]
        while parent.get(x, x) != root:
            nxt = parent[x]
            parent[x] = root
            x = nxt
        return root

    def _union(a: str, b: str) -> None:
        ra, rb = _find(a), _find(b)
        if ra == rb:
            return
        if ra < rb:
            parent[rb] = ra
        else:
            parent[ra] = rb

    chain_anchors: list[str] = []
    for idx, ch in enumerate(chains):
        nodes: list[str] = []
        tid = str(ch.get('task') or '')
        if tid:
            nodes.append(f'task:{tid}')
        for g in (ch.get('source_groups') or ()):
            sg = str(g)
            if sg:
                nodes.append(f'group:{sg}')
        if not nodes:
            nodes.append(f'chain:{idx}')
        for n in nodes:
            parent.setdefault(n, n)
        anchor = nodes[0]
        for other in nodes[1:]:
            _union(anchor, other)
        chain_anchors.append(anchor)

    # Canonical deterministic key per connected component = lexicographically smallest node in that component.
    comp_min_node: dict[str, str] = {}
    for n in parent:
        r = _find(n)
        if r not in comp_min_node or n < comp_min_node[r]:
            comp_min_node[r] = n

    units: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for ch, anchor in zip(chains, chain_anchors):
        unit_key = comp_min_node[_find(anchor)]
        units[unit_key].append(ch)

    train_out: list[dict[str, Any]] = []
    val_out: list[dict[str, Any]] = []
    for unit, items in sorted(units.items()):
        h = int(_sha256_text(f'tinker-val:{seed}:{unit}')[:8], 16) / float(16 ** 8)
        if h < val_fraction:
            val_out.extend(items)
        else:
            train_out.extend(items)
    if not train_out and val_out:
        # Never leave training set empty on tiny fixtures.
        return list(chains), []
    return train_out, val_out


def write_sft_episodes_zst(
    path: str | Path,
    episodes: Sequence[Mapping[str, Any]],
    *,
    allow_foreign_control_tokens: bool = False,
) -> int:
    """Write admitted Inkling episodes in ``sft_sources.py`` episode schema for downstream ``filled_reasoning.py``."""
    import sft_sources

    writer = sft_sources.ZstdWriter(path)
    written = 0
    for ep in episodes:
        clean_turns: list[dict[str, Any]] = []
        for t in (ep.get('turns') or ()):
            if _is_context_only_turn(t) or is_scoring_probe_turn(t):
                continue
            target = t.get('target') or {}
            if _is_empty_reply(target):
                continue
            clean_messages = strip_teacher_text_collection_prompt(t.get('messages') or [])
            if sft_sources._has_teacher_text_pollution(clean_messages, target) is not None:
                continue
            if not allow_foreign_control_tokens and (
                find_foreign_control_token(target) is not None
                or find_foreign_control_token(clean_messages) is not None
            ):
                continue
            clean_turns.append({**t, 'messages': clean_messages})
        if not clean_turns:
            continue
        row = {
            'key': ep['key'],
            'source': 'teacher',
            'run': f"tinker:{ep['archive']}",
            'group': ep['archive'],
            'sample': ep.get('training_step', 0),
            'seed': None,
            'task_id': ep['task_id'],
            'family': ep.get('family') or '',
            'teacher': {'model_id': ep.get('teacher'), 'provider': 'tinker'},
            'tier': ep.get('tier', 'pass'),
            'reward': float(ep.get('reward') or 0.0),
            'episode_weight': float(ep.get('episode_weight') or 1.0),
            'task': ep.get('task'),
            'root_mode': 'student',
            'turns': [sft_sources.semantic_turn(t, False) for t in clean_turns],
            'execution_graph_events': 0,
        }
        writer.write(row)
        written += 1
    writer.close(publish=True)
    return written


# --------------------------------------------------------------------------- Main Pipeline


def ingest_tinker_trajectories(
    *,
    recorded: Sequence[str | Path] = (),
    teacher_pools: Sequence[str | Path] = (),
    base_dir: str | Path | None = None,
    out_dir: str | Path | None = None,
    held_manifest: str | Path | None = None,
    cases_pools: Sequence[str | Path] | None = None,
    use_default_pools: bool = True,
    allow_unknown_case: bool = False,
    include_partial: bool = False,
    min_partial_reward: float = 0.25,
    pass_weight: float = 1.0,
    partial_weight_mode: str = 'reward',
    partial_weight_scale: float = 0.35,
    allow_truncated_success: bool = False,
    recover_probe_truncated_success: bool = True,
    filter_partial_error_turns: bool = True,
    allow_foreign_control_tokens: bool = False,
    max_per_task: int = 4,
    max_partial_per_task: int = 2,
    max_seq_len: int = 16384,
    decision_objective: bool = True,
    filled_chains: Sequence[str | Path] = (),
    val_fraction: float = 0.0,
    seed: int = 20261201,
    write_sft_episodes: bool = False,
    register: bool = True,
    dry_run: bool = False,
    renderer: Any | None = None,
) -> dict[str, Any]:
    """Run the full Inkling -> LFM3 distillation ingestion pipeline (or dry-run stats audit)."""
    if not recorded and not teacher_pools:
        raise ValueError('Specify at least one --recorded file or --teacher-pool directory')
    if not dry_run and out_dir is None:
        raise ValueError('--out DIR is required unless --dry-run is set')
    if not dry_run and renderer is None and base_dir is None:
        raise ValueError('--base HF_DIR (tokenizer) is required unless --dry-run is set')

    # 1. Load case index for full held-set closure verification.
    pool_list: list[str | Path] = list(cases_pools or ())
    if not pool_list and use_default_pools:
        import grpo as grpo_mod
        pool_list = [p for p in grpo_mod.default_pools() if Path(p).is_file()]
    case_index = load_case_index(pool_list) if pool_list else {}

    # Stream all episodes once so we can also add any pool-local cases.jsonl into the closure check.
    raw_episodes: list[dict[str, Any]] = []
    raw_episodes.extend(iter_recorded_episodes(recorded))
    raw_episodes.extend(iter_teacher_pool_episodes(teacher_pools))
    for ep in raw_episodes:
        if ep.get('task') and ep['task'].get('id') and str(ep['task']['id']) not in case_index:
            case_index[str(ep['task']['id'])] = ep['task']

    excluded_ids, excluded_groups, manifest_path = build_held_exclusions(held_manifest, case_index)

    # 2. Filter: held exclusions, tier classification, exact deduplication, per-task caps.
    funnel = collections.Counter()
    per_archive: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    admitted_candidates: list[dict[str, Any]] = []
    seen_digests: set[tuple[str, str]] = set()

    for ep in raw_episodes:
        arch = ep['archive']
        funnel['total_episodes'] += 1
        per_archive[arch]['total_episodes'] += 1

        block_reason = check_episode_held(
            ep, excluded_ids, excluded_groups, case_index, allow_unknown_case=allow_unknown_case,
        )
        if block_reason is not None:
            funnel[f'blocked_{block_reason}'] += 1
            per_archive[arch][f'blocked_{block_reason}'] += 1
            continue

        # Enrich family / source_groups from case_index when absent in recorded rollout metadata.
        case_row = ep.get('task') or case_index.get(ep['task_id'])
        if case_row is not None:
            if not ep.get('family') and case_row.get('family'):
                ep['family'] = str(case_row['family'])
            if not ep.get('source_groups') and case_row.get('source_groups'):
                ep['source_groups'] = list(case_row['source_groups'])
            if ep.get('task') is None:
                ep['task'] = case_row

        probe_recovered = bool(recover_probe_truncated_success) and is_probe_only_truncated_success(ep)
        tier, weight, drop_reason = classify_episode(
            ep,
            include_partial=include_partial,
            min_partial_reward=min_partial_reward,
            pass_weight=pass_weight,
            partial_weight_mode=partial_weight_mode,
            partial_weight_scale=partial_weight_scale,
            allow_truncated_success=allow_truncated_success,
            recover_probe_truncated_success=recover_probe_truncated_success,
        )
        if tier is None:
            funnel[f'dropped_{drop_reason}'] += 1
            per_archive[arch][f'dropped_{drop_reason}'] += 1
            continue

        digest = _turns_digest(ep['turns'])
        dedup_key = (ep['task_id'], digest)
        if dedup_key in seen_digests:
            funnel['dropped_exact_duplicate'] += 1
            per_archive[arch]['dropped_exact_duplicate'] += 1
            continue
        seen_digests.add(dedup_key)

        non_probe_turn_count = sum(1 for t in ep['turns'] if not is_scoring_probe_turn(t))
        eff_ep = dict(ep)
        if probe_recovered:
            eff_ep['passed'] = True
            eff_ep['timed_out'] = False
            if float(eff_ep.get('reward') or 0.0) <= 0.0:
                eff_ep['reward'] = 1.0
            funnel['recovered_probe_truncated_pass'] += 1
            per_archive[arch]['recovered_probe_truncated_pass'] += 1
        admitted_candidates.append({
            **eff_ep,
            'tier': tier,
            'episode_weight': weight,
            '_turn_count': non_probe_turn_count,
        })
        funnel[f'eligible_{tier}'] += 1
        per_archive[arch][f'eligible_{tier}'] += 1

    # Cap per task per tier: prefer higher reward, then shorter (cleaner) trajectories, then newer training step.
    by_task_tier: dict[tuple[str, str], list[dict[str, Any]]] = collections.defaultdict(list)
    for ep in admitted_candidates:
        by_task_tier[(ep['task_id'], ep['tier'])].append(ep)

    selected_episodes: list[dict[str, Any]] = []
    for (tid, tier), items in sorted(by_task_tier.items()):
        items.sort(key=lambda e: (-float(e['reward']), int(e['_turn_count']), -int(e['training_step']), e['key']))
        cap = int(max_per_task) if tier == 'pass' else int(max_partial_per_task)
        kept = items[:cap] if cap > 0 else items
        dropped = len(items) - len(kept)
        if dropped > 0:
            funnel[f'capped_{tier}'] += dropped
        selected_episodes.extend(kept)

    selected_episodes.sort(key=lambda e: (0 if e['tier'] == 'pass' else 1, e['task_id'], e['key']))
    for ep in selected_episodes:
        funnel[f"selected_{ep['tier']}"] += 1
        funnel['selected_turns'] += len(ep['turns'])
        per_archive[ep['archive']][f"selected_{ep['tier']}"] += 1
        per_archive[ep['archive']]['selected_turns'] += len(ep['turns'])

    import sft_sources

    unique_tasks_pass = len({ep['task_id'] for ep in selected_episodes if ep['tier'] == 'pass'})
    unique_tasks_partial = len({ep['task_id'] for ep in selected_episodes if ep['tier'] == 'partial'})
    unique_tasks_total = len({ep['task_id'] for ep in selected_episodes})
    selected_neuralese_episodes = sum(
        1 for ep in selected_episodes
        if int(ep.get('neuralese_exchanges') or 0) > 0
        or any(t.get('invocation_role') == 'child' for t in (ep.get('turns') or ()))
    )
    selected_flat_episodes = len(selected_episodes) - selected_neuralese_episodes
    raw_root_turns = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t) and t.get('invocation_role') == 'root'
    )
    raw_child_turns = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t) and t.get('invocation_role') == 'child'
    )
    teacher_text_stub_turns_raw = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t)
        and sft_sources._has_teacher_text_pollution(
            strip_teacher_text_collection_prompt(t.get('messages') or []),
            t.get('target') or {},
        ) is not None
    )
    reasoning_turns_raw = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t) and _has_reasoning_text(t.get('target') or {})
    )
    scoring_probe_turns_raw = sum(
        1 for ep in selected_episodes for t in ep['turns'] if is_scoring_probe_turn(t)
    )
    context_only_turns_raw = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t) and _is_context_only_turn(t)
    )
    foreign_control_turns_raw = sum(
        1 for ep in selected_episodes for t in ep['turns']
        if not is_scoring_probe_turn(t) and (
            find_foreign_control_token(t.get('target') or {}) is not None
            or find_foreign_control_token(strip_teacher_text_collection_prompt(t.get('messages') or [])) is not None
        )
    )

    # 3. Render with LFM3 tokenizer (if provided or not dry-run).
    token_stats: dict[str, Any] = collections.Counter()
    all_chains: list[dict[str, Any]] = []
    filled_report: dict[str, int] = {}
    if renderer is None and base_dir is not None:
        renderer = FlexibleTemplateRenderer(base_dir)

    if renderer is not None:
        for ep in selected_episodes:
            chains, ep_stats = render_episode_chains(
                renderer,
                ep,
                tier=ep['tier'],
                episode_weight=ep['episode_weight'],
                decision_objective=decision_objective,
                filter_partial_error_turns=filter_partial_error_turns,
                allow_foreign_control_tokens=allow_foreign_control_tokens,
                max_seq_len=max_seq_len,
            )
            all_chains.extend(chains)
            for k, v in ep_stats.items():
                token_stats[k] = token_stats.get(k, 0) + v
        all_chains, filled_report = replace_with_filled_chains(
            all_chains, filled_chains, excluded_ids, excluded_groups,
        )

    train_chains, val_chains = split_train_val_chains(all_chains, val_fraction=val_fraction, seed=seed)

    manifest: dict[str, Any] = {
        'schema': SCHEMA_MANIFEST,
        'dry_run': bool(dry_run),
        'held_manifest': manifest_path,
        'held_excluded_ids_count': len(excluded_ids),
        'held_excluded_groups_count': len(excluded_groups),
        'case_index_size': len(case_index),
        'inputs': {
            'recorded': [str(p) for p in recorded],
            'teacher_pools': [str(p) for p in teacher_pools],
            'filled_chains': [str(p) for p in filled_chains],
        },
        'config': {
            'include_partial': bool(include_partial),
            'min_partial_reward': float(min_partial_reward),
            'pass_weight': float(pass_weight),
            'partial_weight_mode': str(partial_weight_mode),
            'partial_weight_scale': float(partial_weight_scale),
            'allow_truncated_success': bool(allow_truncated_success),
            'recover_probe_truncated_success': bool(recover_probe_truncated_success),
            'filter_partial_error_turns': bool(filter_partial_error_turns),
            'allow_foreign_control_tokens': bool(allow_foreign_control_tokens),
            'max_per_task': int(max_per_task),
            'max_partial_per_task': int(max_partial_per_task),
            'max_seq_len': int(max_seq_len),
            'decision_objective': bool(decision_objective),
            'val_fraction': float(val_fraction),
            'seed': int(seed),
            'teacher_think_policy': 'context (weight=0.0, never trained as target)',
        },
        'funnel': dict(sorted(funnel.items())),
        'per_archive': {k: dict(sorted(v.items())) for k, v in sorted(per_archive.items())},
        'unique_tasks': {
            'total': unique_tasks_total,
            'pass': unique_tasks_pass,
            'partial': unique_tasks_partial,
        },
        'selected_neuralese_episodes': selected_neuralese_episodes,
        'selected_flat_episodes': selected_flat_episodes,
        'raw_root_turns_in_selected': raw_root_turns,
        'raw_child_turns_in_selected': raw_child_turns,
        'raw_teacher_text_stub_turns_in_selected': teacher_text_stub_turns_raw,
        'turns_teacher_text_stub_skipped': int(
            token_stats.get('turns_teacher_text_stub_skipped', 0)
            if renderer is not None
            else teacher_text_stub_turns_raw
        ),
        'raw_reasoning_turns_in_selected': reasoning_turns_raw,
        'raw_scoring_probe_turns_in_selected': scoring_probe_turns_raw,
        'turns_scoring_probe_skipped': int(
            token_stats.get('turns_scoring_probe_skipped', 0)
            if renderer is not None
            else scoring_probe_turns_raw
        ),
        'raw_context_only_turns_in_selected': context_only_turns_raw,
        'turns_context_only_skipped': int(
            token_stats.get('turns_context_only_skipped', 0)
            if renderer is not None
            else context_only_turns_raw
        ),
        'raw_foreign_control_token_turns_in_selected': foreign_control_turns_raw,
        'turns_foreign_control_tokens_skipped': int(
            token_stats.get('turns_foreign_control_tokens_skipped', 0)
            if renderer is not None
            else (0 if allow_foreign_control_tokens else foreign_control_turns_raw)
        ),
        'tokenized': {
            'enabled': renderer is not None,
            'chains_total': len(all_chains),
            'chains_train': len(train_chains),
            'chains_val': len(val_chains),
            'chains_by_tier': dict(collections.Counter(c.get('tier', 'filled') for c in all_chains)),
            'filled_replacement': filled_report,
            **{
                k: (round(float(v), 2) if isinstance(v, float) else int(v))
                for k, v in sorted(token_stats.items())
            },
        },
    }

    if not dry_run and out_dir is not None:
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        chains_tmp = out / 'chains.pkl.partial'
        with chains_tmp.open('wb') as fh:
            pickle.dump(
                {'chains': train_chains, 'schema': SCHEMA_CHAINS, 'source': 'tinker-inkling-distill'},
                fh,
                protocol=4,
            )
        os.replace(chains_tmp, out / 'chains.pkl')
        outputs: dict[str, str] = {'chains': str(out / 'chains.pkl')}
        if val_chains:
            val_tmp = out / 'val-inkling.pkl.partial'
            with val_tmp.open('wb') as fh:
                pickle.dump(
                    {'chains': val_chains, 'schema': SCHEMA_CHAINS, 'source': 'tinker-inkling-distill-val'},
                    fh,
                    protocol=4,
                )
            os.replace(val_tmp, out / 'val-inkling.pkl')
            outputs['val_chains'] = str(out / 'val-inkling.pkl')
        if write_sft_episodes:
            ep_path = out / 'episodes.jsonl.zst'
            write_sft_episodes_zst(
                ep_path, selected_episodes, allow_foreign_control_tokens=allow_foreign_control_tokens,
            )
            outputs['episodes'] = str(ep_path)
        manifest['outputs'] = outputs
        m_tmp = out / 'manifest.json.partial'
        m_tmp.write_text(json.dumps(manifest, indent=2, sort_keys=True) + '\n', encoding='utf-8')
        os.replace(m_tmp, out / 'manifest.json')
        if register:
            from natlang_neuralese.common import data_registry
            include_files = [
                name for name in ('chains.pkl', 'val-inkling.pkl', 'episodes.jsonl.zst', 'manifest.json')
                if (out / name).is_file()
            ]
            ds_id = data_registry.dataset_id(out, 'inkling-distill')
            rec = data_registry.record_dataset(
                ds_id,
                out,
                kind='chains',
                include=include_files,
                rows=len(train_chains),
                format=f'{SCHEMA_CHAINS}: chains.pkl + manifest.json (Inkling teacher distillation)',
                inputs=[str(p) for p in (*recorded, *teacher_pools)],
                license='project-generated (Inkling teacher rollouts)',
                note=f'ingest_tinker_trajectories ({len(train_chains)} train chains, {len(val_chains)} val chains)',
            )
            manifest['registry'] = {'id': rec.get('id', ds_id), 'manifest_sha256': rec.get('manifest_sha256')}

    return manifest


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--recorded', nargs='*', default=[],
                   help='TrajectoryRecorder JSONL / .jsonl.zst files (e.g. recorded-rollouts.jsonl)')
    p.add_argument('--teacher-pool', nargs='*', default=[],
                   help='teacher_gen.py or S7 per-episode pool directories containing manifest.jsonl and episodes/')
    p.add_argument('--base', type=Path, default=None,
                   help='HF base model or tokenizer directory (for LFM3 chat-template rendering)')
    p.add_argument('--out', type=Path, default=None,
                   help='Output directory for chains.pkl, optional val-inkling.pkl, and manifest.json')
    p.add_argument('--held-manifest', type=Path, default=None,
                   help='Held-v3 manifest path (default: registry role held-eval via grpo.default_held())')
    p.add_argument('--cases-pool', nargs='*', default=[],
                   help='Task pool JSONL files for full source_groups/split_group held-closure verification')
    p.add_argument('--no-default-pools', action='store_true', default=False,
                   help='Do not load grpo.default_pools() when --cases-pool is omitted')
    p.add_argument('--allow-unknown-case', action='store_true', default=False,
                   help='Allow episodes whose task_id is absent from loaded case pools (default: fail closed)')
    p.add_argument('--include-partial', action=argparse.BooleanOptionalAction, default=False,
                   help='Also ingest non-timed-out partial-reward trajectories weighted cleanly (default: off)')
    p.add_argument('--min-partial-reward', type=float, default=0.25,
                   help='Minimum graded reward for partial trajectories when --include-partial is set (default: 0.25)')
    p.add_argument('--pass-weight', type=float, default=1.0,
                   help='Per-token loss weight multiplier for verified passing trajectories (default: 1.0)')
    p.add_argument('--partial-weight-mode', choices=('reward', 'fixed'), default='reward',
                   help='reward: reward * --partial-weight-scale; fixed: --partial-weight-scale (default: reward)')
    p.add_argument('--partial-weight-scale', type=float, default=0.35,
                   help='Weight scale for partial trajectories (default: 0.35)')
    p.add_argument('--allow-truncated-success', action='store_true', default=False,
                   help='Admit task_success episodes that hit a turn truncation flag (default: off)')
    p.add_argument('--recover-probe-truncated-success', action=argparse.BooleanOptionalAction, default=True,
                   help='Recover verified task_success episodes whose timed_out flag came solely from legacy '
                        'prompt_logprobs=0 scoring probes with zero real truncated turns (default: on; '
                        '--no-recover-probe-truncated-success opts out)')
    p.add_argument('--filter-partial-error-turns', action=argparse.BooleanOptionalAction, default=True,
                   help='Filter out tool-call turns whose tool result was a runtime error on partial trajectories (default: on)')
    p.add_argument('--allow-foreign-control-tokens', action='store_true', default=False,
                   help='Allow turns whose target or messages contain leaked Inkling/Tinker control tokens such as '
                        '<|message_model|> or <|content_invoke_tool_json|> (default: reject and count as '
                        'turns_foreign_control_tokens_skipped)')
    p.add_argument('--max-per-task', type=int, default=4,
                   help='Maximum passing episodes kept per task (0 = unlimited; default: 4)')
    p.add_argument('--max-partial-per-task', type=int, default=2,
                   help='Maximum partial episodes kept per task (0 = unlimited; default: 2)')
    p.add_argument('--max-seq-len', type=int, default=16384,
                   help='Maximum packed sequence length in tokens (default: 16384)')
    p.add_argument('--decision-objective', action=argparse.BooleanOptionalAction, default=True,
                   help='Attach option-normalized decision targets on passing decision-readout turns (default: on)')
    p.add_argument('--filled-chains', nargs='*', default=[],
                   help='Optional student-filled reasoning chains.pkl files (filled_reasoning.py) replacing raw teacher episodes')
    p.add_argument('--val-fraction', type=float, default=0.05,
                   help='Task-disjoint validation split fraction written to val-inkling.pkl (0 = none; default: 0.05)')
    p.add_argument('--seed', type=int, default=20261201)
    p.add_argument('--write-sft-episodes', action='store_true', default=False,
                   help='Also write DIR/episodes.jsonl.zst for filled_reasoning.py')
    p.add_argument('--register', action=argparse.BooleanOptionalAction, default=True,
                   help='Record output corpus in the training-data registry automatically (default: on; --no-register opts out)')
    p.add_argument('--dry-run', action='store_true', default=False,
                   help='Compute full audit/token stats without writing output files')
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    manifest = ingest_tinker_trajectories(
        recorded=args.recorded,
        teacher_pools=args.teacher_pool,
        base_dir=args.base,
        out_dir=args.out,
        held_manifest=args.held_manifest,
        cases_pools=args.cases_pool or None,
        use_default_pools=not args.no_default_pools,
        allow_unknown_case=args.allow_unknown_case,
        include_partial=args.include_partial,
        min_partial_reward=args.min_partial_reward,
        pass_weight=args.pass_weight,
        partial_weight_mode=args.partial_weight_mode,
        partial_weight_scale=args.partial_weight_scale,
        allow_truncated_success=args.allow_truncated_success,
        recover_probe_truncated_success=args.recover_probe_truncated_success,
        filter_partial_error_turns=args.filter_partial_error_turns,
        allow_foreign_control_tokens=args.allow_foreign_control_tokens,
        max_per_task=args.max_per_task,
        max_partial_per_task=args.max_partial_per_task,
        max_seq_len=args.max_seq_len,
        decision_objective=args.decision_objective,
        filled_chains=args.filled_chains,
        val_fraction=args.val_fraction,
        seed=args.seed,
        write_sft_episodes=args.write_sft_episodes,
        register=args.register,
        dry_run=args.dry_run,
    )
    print(json.dumps(manifest, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
