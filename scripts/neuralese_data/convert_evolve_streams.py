#!/usr/bin/env python3
"""Convert `natlang evolve` four-channel exports into downstream RL, OPSD, Architect, and KB datasets.

Fail-closed holdout enforcement:
  - Refuses any record whose `split != 'train'` (except KB consolidation records carrying explicit
    cleared provenance) or whose `taskId` / `taskIds` / `sourceGroup` / `sourceGroups` / `taskFamily`
    intersects `held_eval.exclusion_ids()` or an explicit `--exclusions` file.

Outputs in `--out-dir`:
  1. `executor_rollouts.jsonl` (`natlang.rollout/1`) — whole-graph Executor trajectories with expanded
     turn messages, tool schemas, exact RL token-ID receipts (`sampling` when captured), and
     `execution_graph`, ready for GRPO whole-graph RL and SFT.
  2. `opsd_twins.jsonl` (`natlang.opsd-evolve-twin/1`) — failed initial Executor attempts paired
     strictly with non-answer diagnostic `attempt_feedback` (`verifierSummary`, `milestones`, and
     non-answer Architect structural diagnosis), plus optional verified passing retry continuations
     (`verified=True` ONLY on verified passing retries; failed attempts are strictly `verified=False`).
  3. `architect_distill_traces.jsonl` (`natlang.rollout/1`) — admitted, non-critical Architect
     trajectories formatted directly for `scripts/neuralese_data/tinker_segmented_distill.py`
     (`extract_segments_from_trajectory`), verified via `--dry-run-audit`.
  4. `kb_curation_rows.jsonl` + `adaptation_meta_rows.jsonl` — scope-validated (`hkb_bridge.SCOPE`),
     exclusion-cleared KB curation & before/after adaptation lift records.
  5. `conversion_summary.json` — counts, exact-ID capture coverage, paired repair count, and
     dropped-exclusion totals.
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / 'training' / 'neuralese'), str(REPO_ROOT / 'scripts'), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402

SCOPE_RE = re.compile(r'natlang:global|(domain|pkg|group|repo|fn):[^\s\x00]+')
_ANSWER_LEAK_RE = re.compile(r'(?i)\b(expected_answer|gold_solution|ground_truth_patch)\b')


def _load_extra_exclusions(path: Path | None) -> set[str]:
    if path is None or not path.is_file():
        return set()
    raw = path.read_text(encoding='utf-8').strip()
    if not raw:
        return set()
    if raw.startswith(('{', '[')):
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return {str(x) for x in parsed if x}
        if isinstance(parsed, dict):
            vals = parsed.get('excludedIds') or parsed.get('exclusions') or []
            return {str(x) for x in vals if x}
    return {line.strip() for line in raw.splitlines() if line.strip() and not line.strip().startswith('#')}


def _is_excluded(rec: Mapping[str, Any], excluded: set[str], *, allow_unassigned_split: bool = False) -> bool:
    split = rec.get('split')
    norm_split = str(split).strip().lower() if split is not None else None
    if not allow_unassigned_split and norm_split != 'train':
        return True
    if norm_split is not None and norm_split != 'train':
        return True
    for key in ('taskId', 'task_id', 'id', 'sourceGroup', 'source_group', 'taskFamily', 'task_family'):
        val = rec.get(key)
        if val and str(val) in excluded:
            return True
    for key in ('taskIds', 'task_ids', 'sourceGroups', 'source_groups'):
        vals = rec.get(key) or ()
        if any(str(v) in excluded for v in vals if v):
            return True
    return False


def _iter_jsonl(path: Path):
    if not path.is_file():
        return
    # Split strictly on LF/CRLF; str.splitlines() splits on U+2028/U+2029 inside JSON strings.
    with path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def _expand_rl_sampling_turns(raw_turns: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Expand compacted `rl_sampling` captures using the canonical `task_rollouts.expand_captures` when available."""
    copied = [dict(t) for t in raw_turns]
    try:
        from natlang_neuralese.rl.task_rollouts import expand_captures  # type: ignore

        expanded = expand_captures(copied)
        if isinstance(expanded, list):
            return expanded
    except Exception:
        pass
    return copied


def _assistant_to_target(turn: Mapping[str, Any]) -> dict[str, Any]:
    """Convert a `trajectoryTurn` assistant block into a chat-message target compatible with `tinker_segmented_distill`."""
    assistant = turn.get('assistant') or {}
    model_resp = turn.get('model_response') or {}
    content = assistant.get('content')
    if content is None:
        content = model_resp.get('text', '')
    calls = assistant.get('calls') or []
    tool_calls: list[dict[str, Any]] = []
    for idx, call in enumerate(calls):
        if isinstance(call, Mapping):
            name = str(call.get('tool') or call.get('name') or 'eval')
            args = call.get('arguments')
            arg_str = args if isinstance(args, str) else json.dumps(args if args is not None else {}, sort_keys=True)
            call_id = str(call.get('call_id') or f'call_{idx}')
            tool_calls.append({'id': call_id, 'type': 'function', 'function': {'name': name, 'arguments': arg_str}})
    target: dict[str, Any] = {'role': 'assistant', 'content': content if (content or not tool_calls) else None}
    if tool_calls:
        target['tool_calls'] = tool_calls
    if assistant.get('reasoning') is not None:
        target['reasoning_content'] = assistant['reasoning']
    return target


def _extract_exact_ids_from_sampling(sampling: Any) -> tuple[list[int] | None, list[int] | None]:
    """Pull flat `(prompt_ids, completion_ids)` from an expanded `rl_sampling` receipt when present."""
    if not isinstance(sampling, Mapping):
        return None, None
    prompt_ids: list[int] = []
    if isinstance(sampling.get('prompt_ids'), list) and sampling['prompt_ids']:
        prompt_ids = [int(t) for t in sampling['prompt_ids']]
    else:
        for seg in sampling.get('prompt') or ():
            if isinstance(seg, Mapping) and isinstance(seg.get('token_ids'), list):
                prompt_ids.extend(int(t) for t in seg['token_ids'])
        if not prompt_ids and isinstance(sampling.get('prompt_token_ids'), list):
            prompt_ids = [int(t) for t in sampling['prompt_token_ids']]

    completion_ids: list[int] = []
    samples = sampling.get('samples')
    cols = sampling.get('samples_columns')
    if isinstance(sampling.get('completion_ids'), list) and sampling['completion_ids']:
        completion_ids = [int(t) for t in sampling['completion_ids']]
    elif isinstance(samples, list) and samples:
        completion_ids = [int(s['token_id']) for s in samples if isinstance(s, Mapping) and 'token_id' in s]
    elif isinstance(cols, Mapping) and isinstance(cols.get('token_id'), list):
        completion_ids = [int(t) for t in cols['token_id']]
    elif isinstance(sampling.get('reply_token_ids'), list):
        completion_ids = [int(t) for t in sampling['reply_token_ids']]

    return (prompt_ids or None), (completion_ids or None)


def _call_store_summary(call_store_dir: str | None, call_id: str | None) -> dict[str, Any] | None:
    """Optional read-only lookup of a CallStore row for provenance verification."""
    if not call_store_dir or not call_id:
        return None
    db_path = Path(call_store_dir) / 'calls.sqlite'
    if not db_path.is_file():
        return None
    try:
        con = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
        try:
            row = con.execute(
                'SELECT call_id, definition_name, model_id, outcome, tokens_in, tokens_out, model_requests, events_hash '
                'FROM calls WHERE call_id = ?',
                (call_id,),
            ).fetchone()
        finally:
            con.close()
        if not row:
            return None
        return {
            'call_id': row[0],
            'definition_name': row[1],
            'model_id': row[2],
            'outcome': row[3],
            'tokens_in': row[4],
            'tokens_out': row[5],
            'model_requests': row[6],
            'has_events_blob': bool(row[7]),
        }
    except Exception:
        return None


def _build_rollout_turns(
    raw_turns: Sequence[Mapping[str, Any]],
    *,
    root_call_id: str | None,
) -> tuple[list[dict[str, Any]], int]:
    expanded = _expand_rl_sampling_turns(raw_turns)
    turns: list[dict[str, Any]] = []
    exact_id_turns = 0
    for idx, t in enumerate(expanded):
        inv_id = str(t.get('invocation_id') or root_call_id or f'inv_{idx}')
        inv_role = 'root' if (not root_call_id or inv_id == root_call_id) else 'child'
        model_resp = t.get('model_response') or {}
        sampling = model_resp.get('rl_sampling')
        prompt_ids, completion_ids = _extract_exact_ids_from_sampling(sampling)
        if prompt_ids and completion_ids:
            exact_id_turns += 1
        prompt_msgs = list(t.get('context') or t.get('messages') or ())
        tools = list(t.get('tools_offered') or t.get('tools') or ())
        target = _assistant_to_target(t)
        truncated = str(model_resp.get('finish_reason') or '').strip().lower() == 'length'
        turns.append(
            {
                'turn_index': idx,
                'invocation_id': inv_id,
                'invocation_role': inv_role,
                'phase': t.get('phase', 'action'),
                'messages': prompt_msgs,
                'prompt': prompt_msgs,
                'tools': tools,
                'target': target,
                'truncated': truncated,
                'is_decision_score': False,
                **({'sampling': sampling} if isinstance(sampling, Mapping) else {}),
                **({'prompt_token_ids': prompt_ids} if prompt_ids else {}),
                **({'completion_token_ids': completion_ids} if completion_ids else {}),
            }
        )
    return turns, exact_id_turns


def _sanitize_diagnostic_text(text: str) -> str:
    cleaned = _ANSWER_LEAK_RE.sub('[redacted]', str(text or '').strip())
    return cleaned[:2000]


def convert_evolve_exports(
    *,
    in_dir: Path,
    out_dir: Path,
    manifest_paths: Sequence[str] = (),
    exclusions_path: Path | None = None,
) -> dict[str, Any]:
    in_dir = Path(in_dir).resolve()
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    excluded, excl_sources = load_held_exclusions(list(manifest_paths) if manifest_paths else None)
    excluded |= _load_extra_exclusions(exclusions_path)

    exec_path = in_dir / 'executor_trajectories.jsonl'
    arch_path = in_dir / 'architect_trajectories.jsonl'
    adapt_path = in_dir / 'adaptation_episodes.jsonl'
    kb_path = in_dir / 'kb_curation_episodes.jsonl'

    dropped_excluded = 0
    exact_id_turns_total = 0

    # Lightweight index of Architect diagnostics by failedAttemptId (keep only tiny fields, not trajectories).
    arch_diag_by_failed: dict[str, str] = {}
    for a in _iter_jsonl(arch_path):
        if not _is_excluded(a, excluded) and a.get('failedAttemptId') and a.get('admitted') and not a.get('criticalFailure'):
            dec = _sanitize_diagnostic_text(a.get('decisionSummary', ''))
            if dec:
                arch_diag_by_failed[str(a['failedAttemptId'])] = dec

    # Pass 1 over executor_trajectories.jsonl: keep ONLY passing attemptIndex==1 rows paired with an initial attempt
    # (typically a handful of rows) so we don't hold 300+ MB of trajectories in memory.
    retry_by_initial: dict[str, dict[str, Any]] = {}
    for row in _iter_jsonl(exec_path):
        if _is_excluded(row, excluded):
            continue
        if (
            row.get('attemptIndex') == 1
            and row.get('pairedWithAttemptId')
            and row.get('passed')
            and not row.get('criticalFailure')
        ):
            retry_by_initial[str(row['pairedWithAttemptId'])] = {
                'attemptId': row['attemptId'],
                'callId': row.get('callId'),
                'trajectory': row.get('trajectory') or [],
            }

    counts = {
        'executor_rollouts': 0,
        'executor_teacher_distill_traces': 0,
        'executor_exact_id_turns': 0,
        'opsd_twins': 0,
        'paired_verified_repairs': 0,
        'architect_distill_traces': 0,
        'kb_curation_rows': 0,
        'adaptation_meta_rows': 0,
    }

    # Pass 2: stream executor_trajectories.jsonl one row at a time straight to disk.
    with (
        (out_dir / 'executor_rollouts.jsonl').open('w', encoding='utf-8', newline='\n') as fh_exec,
        (out_dir / 'opsd_twins.jsonl').open('w', encoding='utf-8', newline='\n') as fh_opsd,
        (out_dir / 'executor_teacher_distill_traces.jsonl').open('w', encoding='utf-8', newline='\n') as fh_teacher,
    ):
        for row in _iter_jsonl(exec_path):
            if _is_excluded(row, excluded):
                dropped_excluded += 1
                continue
            prov = dict(row.get('provenance') or {})
            raw_turns = row.get('trajectory') or []
            turns, exact_cnt = _build_rollout_turns(raw_turns, root_call_id=row.get('callId'))
            exact_id_turns_total += exact_cnt
            cs_meta = _call_store_summary(prov.get('callStoreDir'), row.get('callId'))
            rollout = {
                'schema': 'natlang.rollout/1',
                'source_schema': row.get('schema', 'natlang.train.executor/v1'),
                'episode_id': row['attemptId'],
                'task_id': row['taskId'],
                'workflow_id': row.get('taskFamily') or row.get('domain') or 'living-domain',
                'group': row['taskId'],
                'source_group': row.get('sourceGroup') or row['taskId'],
                'domain': row.get('domain'),
                'split': 'train',
                'attempt_index': int(row.get('attemptIndex', 0)),
                'paired_with_attempt_id': row.get('pairedWithAttemptId'),
                'passed': bool(row.get('passed')),
                'reward': float(row.get('reward', 0.0)),
                'episode_val_score': float(row.get('reward', 0.0)),
                'critical_failure': bool(row.get('criticalFailure', False)),
                'stronger_model_assisted': bool(row.get('strongerModelAssisted', False)),
                'compiled_hit': bool(row.get('compiledHit', False)),
                'model_id': row.get('modelId'),
                'call_id': row.get('callId'),
                'mounted_packages': list(row.get('mountedPackages') or ()),
                'exercised_capabilities': list(row.get('exercisedCapabilities') or ()),
                'turns': turns,
                'execution_graph': list(row.get('executionGraph') or ()),
                'exact_id_turns': exact_cnt,
                'verifier_summary': row.get('verifierSummary', ''),
                'workspace_diff': row.get('workspaceDiff', ''),
                'milestones': list(row.get('milestones') or ()),
                'provenance': prov,
                **({'call_store_row': cs_meta} if cs_meta else {}),
            }
            fh_exec.write(json.dumps(rollout, ensure_ascii=False) + '\n')
            counts['executor_rollouts'] += 1

            # 2. OPSD Verifier-Diff Twins for failed initial attempts (answers strictly withheld!)
            if int(row.get('attemptIndex', 0)) == 0 and not bool(row.get('passed')):
                facts: list[dict[str, str]] = []
                vs = _sanitize_diagnostic_text(row.get('verifierSummary', ''))
                if vs:
                    facts.append({'kind': 'attempt_feedback', 'text': f'Verifier failure on initial attempt: {vs}'})
                ms = row.get('milestones') or []
                if ms:
                    ms_txt = ', '.join(f"{m.get('name')}:{m.get('status')}" for m in ms if isinstance(m, Mapping))
                    if ms_txt:
                        facts.append({'kind': 'attempt_feedback', 'text': f'Observed milestones before failure: {ms_txt}'})
                dec = arch_diag_by_failed.get(str(row['attemptId']))
                if dec:
                    facts.append({'kind': 'decisive', 'text': f'Structural domain diagnosis: {dec}'})

                retry = retry_by_initial.get(str(row['attemptId']))
                retry_verified = retry is not None
                if retry_verified:
                    counts['paired_verified_repairs'] += 1
                retry_turns = (
                    _build_rollout_turns(retry['trajectory'], root_call_id=retry.get('callId'))[0]
                    if retry_verified and retry
                    else []
                )

                if facts and (turns or vs):
                    twin = {
                        'schema': 'natlang.opsd-evolve-twin/1',
                        'task_id': row['taskId'],
                        'source_group': row.get('sourceGroup') or row['taskId'],
                        'domain': row.get('domain'),
                        'split': 'train',
                        'failed_attempt_id': row['attemptId'],
                        'verified_retry_attempt_id': retry['attemptId'] if retry_verified and retry else None,
                        'answers_withheld': True,
                        'fact_kinds': sorted({f['kind'] for f in facts}),
                        'diagnostic_facts': facts,
                        # Per opsd_privileged.py: failed attempt tokens are NEVER CE targets (verified=False).
                        'student_turns': [
                            {
                                'turn_index': t['turn_index'],
                                'invocation_id': t['invocation_id'],
                                'verified': False,
                                'prompt': t['prompt'],
                                'tools': list(t.get('tools') or ()),
                                'target': t['target'],
                                **({'prompt_token_ids': t['prompt_token_ids']} if 'prompt_token_ids' in t else {}),
                                **({'completion_token_ids': t['completion_token_ids']} if 'completion_token_ids' in t else {}),
                            }
                            for t in turns
                        ],
                        # Optional verified passing retry continuation (verified=True ONLY on verified pass!).
                        'verified_retry_turns': [
                            {
                                'turn_index': t['turn_index'],
                                'invocation_id': t['invocation_id'],
                                'verified': True,
                                'prompt': t['prompt'],
                                'tools': list(t.get('tools') or ()),
                                'target': t['target'],
                                **({'prompt_token_ids': t['prompt_token_ids']} if 'prompt_token_ids' in t else {}),
                                **({'completion_token_ids': t['completion_token_ids']} if 'completion_token_ids' in t else {}),
                            }
                            for t in retry_turns
                        ],
                        'provenance': prov,
                    }
                    fh_opsd.write(json.dumps(twin, ensure_ascii=False) + '\n')
                    counts['opsd_twins'] += 1

            # 3a. Teacher Executor demonstrations on verified Architect codebases (for LFM3/Inkling segmented distill)
            if (
                row.get('passed')
                and not row.get('criticalFailure')
                and (row.get('teacherDemonstration') or row.get('strongerModelAssisted'))
                and turns
            ):
                tools = list(turns[0].get('tools') or ())
                teacher_row = {
                    'schema': 'natlang.rollout/1',
                    'source_schema': row.get('schema', 'natlang.train.executor/v1'),
                    'episode_id': row['attemptId'],
                    'workflow_id': f"{row.get('domain', 'domain')}:{row.get('taskFamily') or row['taskId']}",
                    'task_id': row['taskId'],
                    'source_group': row.get('sourceGroup') or row['taskId'],
                    'split': 'train',
                    'passed': True,
                    'timed_out': False,
                    'episode_val_score': float(row.get('reward', 1.0)),
                    'teacher_model_id': row.get('modelId'),
                    'paired_with_attempt_id': row.get('pairedWithAttemptId'),
                    'mounted_packages': list(row.get('mountedPackages') or ()),
                    'tools': tools,
                    'turns': turns,
                    'execution_graph': list(row.get('executionGraph') or ()),
                    'exact_id_turns': exact_cnt,
                    'provenance': prov,
                }
                fh_teacher.write(json.dumps(teacher_row, ensure_ascii=False) + '\n')
                counts['executor_teacher_distill_traces'] += 1

    counts['executor_exact_id_turns'] = exact_id_turns_total
    retry_by_initial.clear()

    # 3b. Architect Segmented Distillation traces (`tinker_segmented_distill.py` native format)
    with (out_dir / 'architect_distill_traces.jsonl').open('w', encoding='utf-8', newline='\n') as fh_arch:
        for row in _iter_jsonl(arch_path):
            if _is_excluded(row, excluded):
                dropped_excluded += 1
                continue
            if not row.get('admitted') or row.get('criticalFailure'):
                continue
            raw_turns = row.get('trajectory') or []
            turns, exact_cnt = _build_rollout_turns(raw_turns, root_call_id=row.get('callId'))
            if not turns:
                continue
            tools = list(turns[0].get('tools') or ())
            arch_out = {
                'schema': 'natlang.rollout/1',
                'source_schema': row.get('schema', 'natlang.train.architect/v1'),
                'episode_id': row['attemptId'],
                'workflow_id': f"{row.get('domain', 'domain')}:{row.get('taskFamily') or row['taskId']}",
                'task_id': row['taskId'],
                'source_group': row.get('sourceGroup') or row['taskId'],
                'split': 'train',
                'passed': True,
                'timed_out': False,
                'episode_val_score': float(row.get('afterScore', 1.0)),
                'before_score': float(row.get('beforeScore', 0.0)),
                'after_score': float(row.get('afterScore', 1.0)),
                'action_kind': row.get('actionKind'),
                'admission_tier': row.get('admissionTier', 'student_verified'),
                'changed_files': list(row.get('changedFiles') or ()),
                'architect_model_id': row.get('architectModelId'),
                'used_stronger_model': bool(row.get('usedStrongerModel', False)),
                'tools': tools,
                'turns': turns,
                'execution_graph': list(row.get('executionGraph') or ()),
                'exact_id_turns': exact_cnt,
                'provenance': dict(row.get('provenance') or {}),
            }
            fh_arch.write(json.dumps(arch_out, ensure_ascii=False) + '\n')
            counts['architect_distill_traces'] += 1

    # 4a. Scoped KB curation rows (`hkb_bridge.py` scope-checked & exclusion-cleared)
    with (out_dir / 'kb_curation_rows.jsonl').open('w', encoding='utf-8', newline='\n') as fh_kb:
        for row in _iter_jsonl(kb_path):
            if _is_excluded(row, excluded, allow_unassigned_split=True):
                dropped_excluded += 1
                continue
            scope = str(row.get('scope') or '')
            if not SCOPE_RE.fullmatch(scope):
                dropped_excluded += 1
                continue
            kb_item = {
                'schema': 'natlang.hkb-curation-row/1',
                'domain': row.get('domain'),
                'action': row.get('action'),
                'scope': scope,
                'record_id': row.get('recordId'),
                'text': row.get('text', ''),
                'task_ids': sorted(
                    {
                        *(str(x) for x in (row.get('taskIds') or ()) if x),
                        *([str(row['taskId'])] if row.get('taskId') else []),
                    }
                ),
                'source_groups': sorted(
                    {
                        *(str(x) for x in (row.get('sourceGroups') or ()) if x),
                        *([str(row['sourceGroup'])] if row.get('sourceGroup') else []),
                    }
                ),
                'observed_lift': row.get('observedLift'),
                'uses': row.get('uses'),
                'reason': row.get('reason'),
            }
            fh_kb.write(json.dumps(kb_item, ensure_ascii=False) + '\n')
            counts['kb_curation_rows'] += 1

    # 4b. Adaptation meta-learner rows
    with (out_dir / 'adaptation_meta_rows.jsonl').open('w', encoding='utf-8', newline='\n') as fh_adapt:
        for row in _iter_jsonl(adapt_path):
            if _is_excluded(row, excluded):
                dropped_excluded += 1
                continue
            before_s = float(row.get('beforeScore', 0.0) or 0.0)
            after_s = float(row.get('afterScore', 0.0) or 0.0)
            before_t = row.get('beforeCostTokens')
            after_t = row.get('afterCostTokens')
            adapt_item = {
                'schema': 'natlang.adaptation-meta/1',
                'domain': row.get('domain'),
                'task_id': row.get('taskId'),
                'task_family': row.get('taskFamily'),
                'source_group': row.get('sourceGroup') or row.get('taskId'),
                'split': 'train',
                'method': row.get('method'),
                'target_component': row.get('targetComponent'),
                'before_attempt_id': row.get('beforeAttemptId'),
                'after_attempt_id': row.get('afterAttemptId'),
                'before_passed': bool(row.get('beforePassed')),
                'after_passed': bool(row.get('afterPassed')),
                'pass_lift': int(bool(row.get('afterPassed'))) - int(bool(row.get('beforePassed'))),
                'score_delta': round(after_s - before_s, 6),
                'token_delta': (int(after_t) - int(before_t)) if (before_t is not None and after_t is not None) else None,
                'admitted': bool(row.get('admitted')),
                'provenance': dict(row.get('provenance') or {}),
            }
            fh_adapt.write(json.dumps(adapt_item, ensure_ascii=False) + '\n')
            counts['adaptation_meta_rows'] += 1

    # 4c. Harvest binary/finite decision rows (`decision-rows.jsonl`) right beside converted streams
    from scripts.neuralese_data.build_evolve_lfm3_sft_chains import harvest_evolve_decision_rows

    decision_summary = harvest_evolve_decision_rows(
        [in_dir, out_dir],
        excluded=excluded,
        out_path=out_dir / 'decision-rows.jsonl',
    )
    counts['decision_rows'] = int(decision_summary['rows'])

    summary = {
        'schema': 'natlang.evolve-conversion-summary/1',
        'input_dir': str(in_dir),
        'output_dir': str(out_dir),
        'exclusion_sources': excl_sources,
        'exclusion_count': len(excluded),
        'dropped_excluded_or_non_train': dropped_excluded,
        'counts': counts,
    }
    (out_dir / 'conversion_summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description='Convert natlang evolve 4-channel exports for RL/OPSD/Architect/KB trainers.')
    parser.add_argument('--in-dir', type=Path, required=True, help='Directory containing the 4 evolve JSONL streams')
    parser.add_argument('--out-dir', type=Path, required=True, help='Output directory for converted training streams')
    parser.add_argument('--exclusions', type=Path, default=None, help='Optional domain exclusions.json file')
    parser.add_argument('--manifest', action='append', default=[], help='Explicit held_eval manifest.json path(s)')
    args = parser.parse_args()

    summary = convert_evolve_exports(
        in_dir=args.in_dir,
        out_dir=args.out_dir,
        manifest_paths=args.manifest,
        exclusions_path=args.exclusions,
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
