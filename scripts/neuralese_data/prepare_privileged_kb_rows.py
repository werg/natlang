#!/usr/bin/env python3
"""Build real, held-excluded privileged-knowledge bottleneck rows for KB reader/writer & Inkling encoder training.

Produces two strictly non-synthetic privileged-bottleneck datasets in ``run_t2.py --rows`` + ``train_inkling_kb_encoder.py``
schema with stratified ``train`` / ``dev-seen`` / ``dev-unseen`` splits:

  (a) **Prompt-redaction hidden-doc/context bottleneck** (``source_kind='privileged_redaction'``):
      Takes real multi-message / codebase / long-context natlang rows, locates a required context block (tool output
      or fenced code/helper-spec block strictly outside ``row['header']``) that shares real identifiers with the
      verified target reply, removes that block from ``messages`` (replacing it with a neutral placeholder), and
      places it EXCLUSIVELY into ``kb_experience_text`` / ``source_text`` so LFM3 cannot predict the target without
      reading ``z_kb``.

  (b) **Sibling contrastive failure->fix lessons** (``source_kind='sibling_contrastive'``):
      Takes archived failed student rollouts + verified successes (teacher / Inkling / student) from strictly
      disjoint ``(task_id, source_groups)`` siblings in the same family/site and produces concise structured
      ``Pitfall / Invariant / Fix`` lessons instead of truncated ``target[:240]``.

Safety:
  - Always checks held-set exclusion via ``held_eval.training_exclusion_ids(...)`` (fail-closed; no hardcoded paths).
  - Prompt-redaction verifies zero verbatim leak of the redacted block inside ``messages`` and preserves exact unique
    occurrence of ``row['header']`` (required by ``compiled_site.place_header``).
  - Sibling contrastive rows verify strict disjointness of ``task_id`` AND ``source_groups`` between lesson source
    and target row.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(REPO / 'training' / 'neuralese') not in sys.path:
    sys.path.insert(0, str(REPO / 'training' / 'neuralese'))

_IDENT_RE = re.compile(r'[A-Za-z_][A-Za-z0-9_]{3,}')
_FENCED_BLOCK_RE = re.compile(r'```[^\n]*\n.*?\n```', re.DOTALL)
_STOPWORDS = frozenset({
    'this', 'that', 'with', 'from', 'have', 'were', 'been', 'will', 'would', 'could', 'should',
    'return', 'true', 'false', 'none', 'self', 'value', 'result', 'function', 'string', 'number',
    'object', 'array', 'const', 'import', 'export', 'default', 'async', 'await', 'error', 'status',
    'content', 'message', 'messages', 'assistant', 'user', 'system', 'tool', 'call', 'calls',
    'inside', 'instructions', 'eval', 'also', 'when', 'then', 'else', 'into', 'only', 'just',
    'some', 'more', 'most', 'very', 'here', 'there', 'where', 'what', 'which', 'about', 'after',
    'before', 'between', 'under', 'over', 'check', 'make', 'sure', 'using', 'used', 'need',
})
REDACTION_PLACEHOLDER = '[Context block moved to Knowledge Base]'


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8', errors='replace')).hexdigest()


def _iter_jsonl(path: Path) -> Iterable[dict[str, Any]]:
    if str(path).endswith('.zst'):
        import io
        import zstandard as zstd
        with path.open('rb') as raw:
            with zstd.ZstdDecompressor().stream_reader(raw) as reader:
                for line in io.TextIOWrapper(reader, encoding='utf-8', errors='replace'):
                    s = line.strip()
                    if s:
                        yield json.loads(s)
    else:
        with path.open('r', encoding='utf-8', errors='replace') as fh:
            for line in fh:
                s = line.strip()
                if s:
                    yield json.loads(s)


def _extract_identifiers(text: str) -> set[str]:
    return {m.group(0) for m in _IDENT_RE.finditer(text or '') if m.group(0).lower() not in _STOPWORDS}


def _target_text(target: Any) -> str:
    if isinstance(target, str):
        return target
    if not isinstance(target, Mapping):
        return ''
    parts: list[str] = []
    if target.get('content'):
        parts.append(str(target['content']))
    for tc in (target.get('tool_calls') or ()):
        if isinstance(tc, Mapping):
            fn = tc.get('function') or {}
            if isinstance(fn, Mapping):
                parts.append(f"{fn.get('name', '')} {fn.get('arguments', '')}")
    return '\n'.join(parts)


def _strip_think_block(text: str) -> str:
    cleaned = re.sub(r'<think>.*?</think>', '', str(text or ''), flags=re.DOTALL)
    return cleaned.strip()


def _header_count(messages: Sequence[Mapping[str, Any]], header: str) -> int:
    return sum(
        str(m.get('content') or '').count(header)
        for m in messages
        if isinstance(m.get('content'), str)
    )


def _select_redaction_candidate(
    messages: Sequence[Mapping[str, Any]],
    header: str,
    target_ids: set[str],
    *,
    min_block_chars: int = 80,
    max_block_chars: int = 2400,
    min_overlap: int = 2,
) -> tuple[int, str, str, list[str]] | None:
    """Find the best required context block strictly outside ``header`` that shares identifiers with ``target``.

    Returns ``(msg_idx, redacted_block, replacement_content, overlap_tokens)`` or ``None``.
    """
    best: tuple[tuple[int, int, int], int, str, str, list[str]] | None = None
    for idx, msg in enumerate(messages):
        content = msg.get('content')
        if not isinstance(content, str) or len(content) < min_block_chars:
            continue
        role = str(msg.get('role') or '')

        # Candidate 1: entire tool output message (never contains the user site header)
        if role == 'tool' and header not in content and min_block_chars <= len(content) <= max_block_chars:
            overlap = sorted(target_ids & _extract_identifiers(content))
            if len(overlap) >= min_overlap:
                score = (2, len(overlap), len(content))
                if best is None or score > best[0]:
                    best = (score, idx, content.strip(), REDACTION_PLACEHOLDER, overlap)

        # Candidate 2: fenced code / helper spec blocks inside user/system messages strictly outside header
        for match in _FENCED_BLOCK_RE.finditer(content):
            block = match.group(0)
            if not (min_block_chars <= len(block) <= max_block_chars):
                continue
            if header in block or block in header:
                continue
            overlap = sorted(target_ids & _extract_identifiers(block))
            if len(overlap) < min_overlap:
                continue
            new_content = content[:match.start()] + REDACTION_PLACEHOLDER + content[match.end():]
            score = (1, len(overlap), len(block))
            if best is None or score > best[0]:
                best = (score, idx, block.strip(), new_content, overlap)

        # Candidate 3: standalone context paragraph in a non-header message (or strictly disjoint from header)
        if role in ('user', 'system', 'tool'):
            for para in re.split(r'\n\s*\n', content):
                p = para.strip()
                if not (min_block_chars <= len(p) <= max_block_chars):
                    continue
                if header in p or p in header:
                    continue
                if content.count(p) != 1:
                    continue
                overlap = sorted(target_ids & _extract_identifiers(p))
                if len(overlap) < min_overlap:
                    continue
                new_content = content.replace(p, REDACTION_PLACEHOLDER, 1)
                score = (0, len(overlap), len(p))
                if best is None or score > best[0]:
                    best = (score, idx, p, new_content, overlap)

    if best is None:
        return None
    _, idx, block, new_content, overlap = best
    return idx, block, new_content, overlap


def build_prompt_redaction_row(
    row: Mapping[str, Any],
    *,
    min_block_chars: int = 80,
    max_block_chars: int = 2400,
    min_overlap: int = 2,
) -> dict[str, Any] | None:
    """Convert one real multi-message / long-context row into a prompt-redaction privileged-KB bottleneck row.

    Moves a single required context block strictly out of ``messages`` and EXCLUSIVELY into ``kb_experience_text``
    (and ``source_text`` / ``experience_text``). Returns ``None`` if no clean, leak-free required block exists.
    """
    from natlang_neuralese.compiler.call_query import experience_query_text

    messages = row.get('messages')
    header = str(row.get('header') or '').strip()
    if not isinstance(messages, list) or not header:
        return None
    if _header_count(messages, header) != 1:
        return None

    tgt_clean = _strip_think_block(_target_text(row.get('target')))
    target_ids = _extract_identifiers(tgt_clean)
    if len(target_ids) < min_overlap:
        return None

    picked = _select_redaction_candidate(
        messages, header, target_ids,
        min_block_chars=min_block_chars, max_block_chars=max_block_chars, min_overlap=min_overlap,
    )
    if picked is None:
        return None
    msg_idx, redacted_block, new_content, overlap = picked

    new_messages = [dict(m) for m in messages]
    new_messages[msg_idx]['content'] = new_content

    # Fail-closed verification: header still unique and zero verbatim leak of redacted block in messages!
    if _header_count(new_messages, header) != 1:
        return None
    if any(isinstance(m.get('content'), str) and redacted_block in m['content'] for m in new_messages):
        return None

    binding = str(row.get('binding') or header.splitlines()[0]).strip()
    kb_text = f'Context for {binding}:\n{redacted_block}'
    out = dict(row)
    out['messages'] = new_messages
    # The archived query may preview the withheld argument. Derive a fresh one from visible inputs only.
    for field in ('experience_query', 'query_text', 'consumer_query', 'query_prefix'):
        out.pop(field, None)
    out['experience_query'] = experience_query_text(out)
    out['source_kind'] = 'privileged_redaction'
    out['kb_mode'] = 'privileged_direct'
    out['kb_experience_text'] = kb_text
    out['source_text'] = kb_text
    out['experience_text'] = kb_text
    out['key'] = _sha(json.dumps(['privileged_redaction', row.get('site'), row.get('key'), len(redacted_block)]))
    out['redaction_meta'] = {
        'message_index': int(msg_idx),
        'redacted_chars': len(redacted_block),
        'target_overlap_tokens': overlap[:16],
    }
    return out


def _extract_failure_symptom(rollout: Mapping[str, Any]) -> str:
    """Summarize the concrete failure symptom from an archived failed student rollout."""
    parts: list[str] = []
    outcome = str(rollout.get('outcome') or rollout.get('status') or 'failed').strip()
    if outcome:
        parts.append(f'outcome={outcome}')
    for key in ('error', 'failure_reason', 'detail', 'feedback'):
        val = str(rollout.get(key) or '').strip()
        if val:
            parts.append(val[:280])
            break
    turns = rollout.get('turns') or []
    if isinstance(turns, list) and turns:
        last_turn = turns[-1]
        if isinstance(last_turn, Mapping):
            msgs = last_turn.get('messages') or []
            for m in reversed(msgs):
                if isinstance(m, Mapping) and m.get('role') == 'tool' and isinstance(m.get('content'), str):
                    txt = m['content'].strip()
                    if any(tok in txt.lower() for tok in ('error', 'traceback', 'failed', 'assert', 'exception', 'invalid')):
                        parts.append(txt[:320])
                        break
            bad_action = _strip_think_block(_target_text(last_turn.get('target')))
            if bad_action:
                parts.append(f'bad_action: {bad_action[:200]}')
    return ' | '.join(parts)[:600]


def _extract_fix_invariant(row: Mapping[str, Any]) -> str:
    """Extract a concise actionable invariant + fix pattern from a verified sibling success (never raw target[:240])."""
    target = row.get('target') or {}
    if isinstance(target, Mapping) and target.get('tool_calls'):
        steps = []
        for tc in (target.get('tool_calls') or ())[:3]:
            if isinstance(tc, Mapping):
                fn = tc.get('function') or {}
                if isinstance(fn, Mapping):
                    name = str(fn.get('name') or '').strip()
                    args = str(fn.get('arguments') or '').strip()
                    steps.append(f'{name}({args[:180]})')
        if steps:
            return 'Verified tool sequence: ' + ' -> '.join(steps)
    body = _strip_think_block(_target_text(target))
    # Extract concrete lines (code/commands/assertions) rather than blind prefix truncation
    useful_lines = [ln.strip() for ln in body.splitlines() if ln.strip() and not ln.strip().startswith('#')]
    if not useful_lines:
        return ''
    # Keep first/key structural lines bounded cleanly
    picked = useful_lines[:6]
    return 'Verified fix pattern:\n' + '\n'.join(picked)[:600]


def _shares_task_or_group(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    ta = str(a.get('task_id') or '')
    tb = str(b.get('task_id') or '')
    if ta and tb and ta == tb:
        return True
    ga = {str(g) for g in (a.get('source_groups') or ()) if str(g)}
    gb = {str(g) for g in (b.get('source_groups') or ()) if str(g)}
    if ta:
        ga.add(ta)
    if tb:
        gb.add(tb)
    return bool(ga & gb)


def build_sibling_contrastive_rows(
    success_rows: Sequence[Mapping[str, Any]],
    failed_rollouts: Sequence[Mapping[str, Any]],
    *,
    max_per_target: int = 1,
) -> list[dict[str, Any]]:
    """Pair each target success row with a strictly disjoint sibling's failure->fix contrastive lesson.

    Guarantees:
      - Lesson source ``(task_id, source_groups)`` is STRICTLY disjoint from the target row's ``(task_id, source_groups)``.
      - Produces structured ``Pitfall / Invariant / Fix`` lessons rather than raw truncated ``target[:240]``.
    """
    # Index failed symptoms by task_id and by family
    fail_by_task: dict[str, tuple[Mapping[str, Any], str]] = {}
    fail_by_family: dict[str, list[tuple[Mapping[str, Any], str]]] = {}
    for fr in failed_rollouts:
        if fr.get('outcome') == 'task_success':
            continue
        tid = str(fr.get('task_id') or '')
        fam = str(fr.get('family') or 'default')
        sym = _extract_failure_symptom(fr)
        if not sym:
            continue
        if tid and tid not in fail_by_task:
            fail_by_task[tid] = (fr, sym)
        fail_by_family.setdefault(fam, []).append((fr, sym))

    # Group verified success rows by family (and site)
    by_family: dict[str, list[Mapping[str, Any]]] = {}
    for r in success_rows:
        header = str(r.get('header') or '').strip()
        msgs = r.get('messages')
        if not header or not isinstance(msgs, list) or _header_count(msgs, header) != 1:
            continue
        fam = str(r.get('family') or 'default')
        by_family.setdefault(fam, []).append(r)

    out: list[dict[str, Any]] = []
    for fam, fam_rows in sorted(by_family.items()):
        if len(fam_rows) < 2:
            continue
        # Prefer donor rows that also have an archived failure for the SAME donor task (true failure->fix pair!)
        donors_with_fail = [r for r in fam_rows if str(r.get('task_id') or '') in fail_by_task]
        fam_fails = fail_by_family.get(fam) or []
        donor_pool = donors_with_fail if donors_with_fail else fam_rows

        for tgt in fam_rows:
            emitted = 0
            for donor in donor_pool:
                if _shares_task_or_group(donor, tgt):
                    continue
                donor_tid = str(donor.get('task_id') or '')
                failure = fail_by_task.get(donor_tid)
                if failure is None or _shares_task_or_group(failure[0], tgt):
                    failure = None
                    # Find a failed rollout in the same family strictly disjoint from tgt
                    for fr, sym in fam_fails:
                        if not _shares_task_or_group(fr, tgt):
                            failure = (fr, sym)
                            break
                if failure is None:
                    continue
                failure_row, pitfall = failure
                fix_pat = _extract_fix_invariant(donor)
                if not fix_pat:
                    continue
                binding = str(donor.get('binding') or donor.get('header', '').splitlines()[0]).strip()
                lesson = (
                    f'Sibling lesson ({fam} / {binding}):\n'
                    f'Pitfall: {pitfall}\n'
                    f'Invariant & Fix: {fix_pat}'
                )
                row_out = dict(tgt)
                row_out['source_kind'] = 'sibling_contrastive'
                row_out['kb_mode'] = 'sibling_contrastive'
                row_out['kb_experience_text'] = lesson
                row_out['source_text'] = lesson
                row_out['experience_text'] = lesson
                row_out['lesson_source_task_id'] = donor_tid
                row_out['lesson_source_groups'] = sorted({
                    *map(str, donor.get('source_groups') or ()),
                    *map(str, failure_row.get('source_groups') or ()),
                })
                row_out['lesson_source_ids'] = sorted({
                    *map(str, donor.get('source_ids') or ()),
                    *map(str, failure_row.get('source_ids') or ()),
                    str(failure_row.get('task_id') or ''),
                } - {''})
                row_out['key'] = _sha(json.dumps(['sibling_contrastive', tgt.get('site'), tgt.get('key'), donor_tid]))
                out.append(row_out)
                emitted += 1
                if emitted >= int(max_per_target):
                    break
    return out


def assign_stratified_splits(
    rows: Sequence[dict[str, Any]],
    *,
    dev_site_percent: int = 10,
) -> list[dict[str, Any]]:
    """Assign deterministic stratified ``train`` / ``dev-seen`` / ``dev-unseen`` splits per ``(source_kind, site)``."""
    by_kind_site: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for row in rows:
        kind = str(row.get('source_kind') or 'unknown')
        site = str(row.get('site') or _sha(str(row.get('header') or '')))
        by_kind_site.setdefault((kind, site), []).append(dict(row))

    assigned: list[dict[str, Any]] = []
    for (_kind, site), items in sorted(by_kind_site.items()):
        items = sorted({it['key']: it for it in items}.values(), key=lambda it: it['key'])
        unseen = (int(site[:8], 16) % 100) < int(dev_site_percent)
        for pos, it in enumerate(items):
            if unseen:
                split = 'dev-unseen'
            elif len(items) >= 2 and pos == len(items) - 1:
                split = 'dev-seen'
            else:
                split = 'train'
            it['split'] = split
            assigned.append(it)
    return assigned


def _merge_case_record(existing: dict[str, Any] | None, src: Mapping[str, Any], tid: str) -> dict[str, Any]:
    """Merge full held-exclusion metadata (curriculum.split_group, source_groups, source_ids, split, family)."""
    rec: dict[str, Any] = dict(existing) if existing is not None else {'id': tid}
    rec['id'] = tid
    # Union source_groups and source_ids (preserve order, deduplicate)
    for list_key in ('source_groups', 'source_ids'):
        merged: list[str] = list(rec.get(list_key) or ())
        seen_vals = set(merged)
        for v in (src.get(list_key) or ()):
            sv = str(v)
            if sv and sv not in seen_vals:
                seen_vals.add(sv)
                merged.append(sv)
        if merged or list_key == 'source_groups':
            rec[list_key] = merged
    # Preserve curriculum (especially curriculum.split_group) and top-level split_group / split / family
    src_cur = src.get('curriculum')
    if isinstance(src_cur, Mapping):
        cur = dict(rec.get('curriculum') or {}) if isinstance(rec.get('curriculum'), Mapping) else {}
        for ck, cv in src_cur.items():
            if cv is not None and (ck not in cur or cur[ck] in (None, '')):
                cur[ck] = cv
        rec['curriculum'] = cur
    for scalar_key in ('split_group', 'split', 'family'):
        val = src.get(scalar_key)
        if val not in (None, '') and rec.get(scalar_key) in (None, ''):
            rec[scalar_key] = val
    # If top-level split_group exists without curriculum.split_group, mirror it into curriculum
    if rec.get('split_group') and not (isinstance(rec.get('curriculum'), Mapping) and rec['curriculum'].get('split_group')):
        cur = dict(rec.get('curriculum') or {}) if isinstance(rec.get('curriculum'), Mapping) else {}
        cur['split_group'] = rec['split_group']
        rec['curriculum'] = cur
    return rec


def _load_default_pool_cases_for_ids(target_ids: set[str]) -> list[dict[str, Any]]:
    """Look up canonical case records (with curriculum.split_group & source_ids) from grpo default pools."""
    if not target_ids:
        return []
    try:
        import grpo as grpo_mod
        pool_paths = grpo_mod.default_pools()
    except Exception:
        return []
    found: dict[str, dict[str, Any]] = {}
    for p in pool_paths:
        path = Path(p)
        if not path.is_file():
            continue
        for row in _iter_jsonl(path):
            tid = str(row.get('id') or row.get('task_id') or '')
            if tid and tid in target_ids and tid not in found:
                found[tid] = row
                if len(found) == len(target_ids):
                    return list(found.values())
    return list(found.values())


def filter_held_rows(
    rows: Sequence[Mapping[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra_cases: Sequence[Mapping[str, Any]] = (),
    unsafe_skip_held_check: bool = False,
    enrich_from_default_pools: bool = True,
) -> tuple[list[dict[str, Any]], set[str]]:
    """Exclude held tasks, split-group siblings, source reservations, and source-group siblings via
    ``held_eval.training_exclusion_ids`` using complete case metadata (including ``curriculum.split_group`` and
    ``source_ids``)."""
    if unsafe_skip_held_check:
        return [dict(r) for r in rows], set()
    from natlang_neuralese.rl.held_eval import held_manifests, held_source_groups, training_exclusion_ids

    cases_by_id: dict[str, dict[str, Any]] = {}
    target_ids: set[str] = set()
    for src in rows:
        tid = str(src.get('task_id') or src.get('id') or '')
        if tid:
            target_ids.add(tid)
            cases_by_id[tid] = _merge_case_record(cases_by_id.get(tid), src, tid)
        ltid = str(src.get('lesson_source_task_id') or '')
        if ltid:
            target_ids.add(ltid)
            cases_by_id[ltid] = _merge_case_record(
                cases_by_id.get(ltid),
                {'id': ltid, 'source_groups': list(src.get('lesson_source_groups') or ())},
                ltid,
            )
    for src in extra_cases:
        tid = str(src.get('id') or src.get('task_id') or '')
        if tid:
            cases_by_id[tid] = _merge_case_record(cases_by_id.get(tid), src, tid)
    if enrich_from_default_pools and target_ids:
        # Enrich any task_id missing curriculum.split_group or source_ids from canonical pool case files
        missing_meta = {
            tid for tid in target_ids
            if not (isinstance(cases_by_id.get(tid, {}).get('curriculum'), Mapping)
                    and cases_by_id[tid]['curriculum'].get('split_group'))
            or not cases_by_id.get(tid, {}).get('source_ids')
        }
        for pool_case in _load_default_pool_cases_for_ids(missing_meta):
            tid = str(pool_case.get('id') or pool_case.get('task_id') or '')
            if tid:
                cases_by_id[tid] = _merge_case_record(cases_by_id.get(tid), pool_case, tid)

    cases = list(cases_by_id.values())
    excluded = set(training_exclusion_ids(cases, held_manifest))
    held_groups: set[str] = set()
    manifest_paths = ([held_manifest] if held_manifest is not None else []) + [p for _, p in held_manifests()]
    for mp in manifest_paths:
        if mp is not None:
            try:
                held_groups |= set(held_source_groups(mp))
            except Exception:
                pass
    kept: list[dict[str, Any]] = []
    for r in rows:
        tid = str(r.get('task_id') or r.get('id') or '')
        groups = {str(g) for g in (r.get('source_groups') or ()) if str(g)}
        lesson_tid = str(r.get('lesson_source_task_id') or '')
        lesson_groups = {str(g) for g in (r.get('lesson_source_groups') or ()) if str(g)}
        if (
            (tid and tid in excluded)
            or bool(groups & excluded)
            or bool(groups & held_groups)
            or (lesson_tid and lesson_tid in excluded)
            or bool(lesson_groups & excluded)
            or bool(lesson_groups & held_groups)
        ):
            continue
        kept.append(dict(r))
    return kept, excluded


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description='Build held-excluded privileged-knowledge bottleneck rows for KB training.')
    ap.add_argument('--rows', nargs='*', type=Path, default=[],
                    help='Input prepared T2 rows JSONL/JSONL.ZST (real multi-message / codebase / rollout rows)')
    ap.add_argument('--failed-rollouts', nargs='*', type=Path, default=[],
                    help='Optional archived failed student rollout JSONL/JSONL.ZST files for sibling contrastive lessons')
    ap.add_argument('--cases', nargs='*', type=Path, default=[],
                    help='Optional extra case JSONL files for full held-closure verification')
    ap.add_argument('--held-manifest', type=Path, default=None,
                    help='Optional held-eval manifest.json (defaults to canonical held-v3 exclusion set)')
    ap.add_argument('--no-default-pools', action='store_true', default=False,
                    help='Opt-out of enriching task metadata (curriculum.split_group, source_ids) from grpo default pools')
    ap.add_argument('--unsafe-skip-held-check', action='store_true', default=False,
                    help='Opt-out for isolated offline tests without a local held manifest')
    ap.add_argument('--min-block-chars', type=int, default=80)
    ap.add_argument('--max-block-chars', type=int, default=2400)
    ap.add_argument('--min-overlap', type=int, default=2)
    ap.add_argument('--dev-site-percent', type=int, default=10)
    ap.add_argument('--max-contrastive-per-target', type=int, default=1)
    ap.add_argument('--out', type=Path, required=True, help='Output JSONL path')
    args = ap.parse_args(argv)

    raw_rows: list[dict[str, Any]] = []
    for p in args.rows:
        raw_rows.extend(_iter_jsonl(p))
    failed_rollouts: list[dict[str, Any]] = []
    for p in args.failed_rollouts:
        failed_rollouts.extend(_iter_jsonl(p))
    extra_cases: list[dict[str, Any]] = []
    for p in args.cases:
        for r in _iter_jsonl(p):
            extra_cases.append(r['task'] if isinstance(r.get('task'), dict) else r)

    admitted_rows, excluded = filter_held_rows(
        raw_rows,
        held_manifest=args.held_manifest,
        extra_cases=extra_cases,
        unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
        enrich_from_default_pools=not bool(args.no_default_pools),
    )
    admitted_failed, _ = filter_held_rows(
        failed_rollouts,
        held_manifest=args.held_manifest,
        extra_cases=extra_cases,
        unsafe_skip_held_check=bool(args.unsafe_skip_held_check),
        enrich_from_default_pools=not bool(args.no_default_pools),
    )

    redacted_rows: list[dict[str, Any]] = []
    for r in admitted_rows:
        built = build_prompt_redaction_row(
            r,
            min_block_chars=int(args.min_block_chars),
            max_block_chars=int(args.max_block_chars),
            min_overlap=int(args.min_overlap),
        )
        if built is not None:
            redacted_rows.append(built)

    contrastive_rows = build_sibling_contrastive_rows(
        admitted_rows,
        admitted_failed,
        max_per_target=int(args.max_contrastive_per_target),
    )

    combined = assign_stratified_splits(
        [*redacted_rows, *contrastive_rows],
        dev_site_percent=int(args.dev_site_percent),
    )

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix('.tmp')
    with tmp_path.open('w', encoding='utf-8') as fh:
        for row in combined:
            fh.write(json.dumps(row, ensure_ascii=False) + '\n')
    os.replace(tmp_path, out_path)

    summary = {
        'schema': 'natlang.compiler.privileged-kb-rows/1',
        'input_rows': len(raw_rows),
        'admitted_rows': len(admitted_rows),
        'excluded_ids': len(excluded),
        'failed_rollouts_admitted': len(admitted_failed),
        'privileged_redaction_rows': len(redacted_rows),
        'sibling_contrastive_rows': len(contrastive_rows),
        'total_written': len(combined),
        'splits': {
            sp: sum(1 for r in combined if r.get('split') == sp)
            for sp in ('train', 'dev-seen', 'dev-unseen')
        },
        'splits_by_source_kind': {
            kind: {
                sp: sum(1 for r in combined if r.get('source_kind') == kind and r.get('split') == sp)
                for sp in ('train', 'dev-seen', 'dev-unseen')
            }
            for kind in ('privileged_redaction', 'sibling_contrastive')
        },
        'out': str(out_path),
    }
    out_path.with_suffix('.summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
