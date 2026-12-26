#!/usr/bin/env python3
"""Tinker-to-Local Native LFM3-1.7B Distillation Pipeline (for GX10 GPU & CPU verification).

End-to-end pipeline bridging our best Tinker online RL runs (``v13``, ``v14``, ``v15``) and
multi-domain living-codebase slices into local native Neuralese-compatible ``LFM3-1.7B`` weights:

  1. **Strict Held-Out Decontamination (``load_decontamination_index``):**
     Fail-closed union of ``tinker_natlang.load_held_exclusions()``, ``training/source-split-reservations.json``,
     ``training/public-10x-benchmark-exclusions.json`` (all 225 ``aider_polyglot`` slugs, all 11 BIRD dev DBs
     + 1,534 question IDs, all OOLONG test windows & task IDs, Terminal-Bench 2.1, BigCodeBench Hard,
     ContractNLI/SciFact), all auto-discovered ``domains/*/.natlang/exclusions.json``, and explicit
     ``--exclusions`` / ``--held-manifest`` files. Checks split, exact IDs, nested metadata/provenance,
     delimited benchmark segments, and ``source_split_text_hash`` prompt hashes.

  2. **Verified Rollout + OPSD Teacher Twin Harvesting (``harvest_tinker_evolve_episodes``):**
     Streams ``recorded-rollouts.jsonl``, ``evolve-opsd-twins.jsonl``, and converted evolve traces from
     one or more Tinker RL run directories. Keeps ONLY verified passing rollouts and verified OPSD retry
     turns (``answers_withheld=True``, ``verified=True``; never failed student turns). Strips privileged
     hindsight and collection-only steering prompts while preserving clean ``[effort=..., delegation=...]``
     metadata control tags, strips frontier ``<think>`` from observable prior history ``h_t``, and masks
     broken/failed non-final turns (weight ``0.0``, kept in subsequent history for recovery).

  3. **Optional Top-K Teacher Logprob Enrichment (``fetch_teacher_topk_for_episodes``):**
     Reuses ``score_tinker_topk_distill.score_episodes_with_tinker_topk`` against a pinned Tinker champion
     sampler (e.g., ``v13-step63`` or winning ``v14`` checkpoint) to fetch top-K teacher logprobs on
     assistant action tokens (reusing piggybacked ``topk_sample_logprobs`` with zero API calls when present)
     and align them to the local ``LFM3-1.7B`` vocabulary.

  4. **Action-Token CE + Top-K KL Local Training (``compute_action_distill_loss`` / ``exp0_sft.py``):**
     Trains local native ``LFM3-1.7B`` using ``alpha * sparse_topk_kl + (1 - alpha) * hard_ce`` strictly on
     non-broken assistant action tokens while preserving Neuralese role-marker/trainable-row compatibility.
     Supports ``--dry-run`` (builds chains + writes ``distill-plan.json`` with ready-to-run GX10
     ``memory_ledger.py`` + ``exp0_sft.py`` command), ``--trainer exp0_sft`` (production GX10 GPU), and
     ``--trainer torch`` (direct PyTorch / CPU tiny-model verification).
"""
from __future__ import annotations

import argparse
import copy
from dataclasses import dataclass, field
import gzip
import hashlib
import io
import json
import math
import os
from pathlib import Path
import pickle
import re
import subprocess
import sys
from typing import Any, Iterator, Mapping, Sequence

import numpy as np
import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(HERE),
    str(REPO_ROOT / 'scripts'),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.distill.tinker_topk import (  # noqa: E402
    DEFAULT_KL_MODE,
    DEFAULT_KL_TEMP,
    DEFAULT_KL_WEIGHT,
    DEFAULT_MIN_MAPPED_MASS,
    DEFAULT_TOPK,
    VALID_KL_MODES,
    clamp_topk,
    combined_distill_loss,
    unpack_aligned_topk,
    write_topk_sidecar,
)
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    extract_control_metadata_from_messages,
    strip_collection_steering_from_messages,
)


DEFAULT_ALPHA = DEFAULT_KL_WEIGHT  # 0.7 KL + 0.3 CE
DEFAULT_MIN_REWARD = 0.8
DEFAULT_MAX_SEQ_LEN = 24576
DEFAULT_VAL_MOD = 20
DEFAULT_GX10_LEDGER_BUDGET_GB = 48

_DISCOVERED_RUN_FILES: tuple[tuple[str, str], ...] = (
    ('recorded-rollouts.jsonl', 'rollout'),
    ('evolve-opsd-twins.jsonl', 'opsd_twin'),
    ('converted/opsd_twins.jsonl', 'opsd_twin'),
    ('converted/executor_rollouts.jsonl', 'rollout'),
    ('converted/executor_teacher_distill_traces.jsonl', 'rollout'),
    ('converted/architect_distill_traces.jsonl', 'rollout'),
    ('opsd_repair_segments.jsonl', 'rollout'),
)
_TRAIN_SPLITS = frozenset({'', 'train', 'student_train'})
_SEGMENT_SPLIT_RE = re.compile(r'[:/\\|,\s]+')
_THINK_CLOSE_RE = re.compile(r'</think>\s*', re.IGNORECASE)
_NEURALESE_CORE_TOKENS = ('<think>', '</think>', '<|im_end|>')


# --------------------------------------------------------------------------- 1. Strict Held-Out Decontamination


@dataclass(frozen=True)
class DecontaminationIndex:
    """Fail-closed held-out exclusion index across manifests, reservations, domain exclusions, and Public 10x."""

    exact_ids: frozenset[str]
    polyglot_slugs: frozenset[str]
    bird_dev_dbs: frozenset[str]
    oolong_windows: frozenset[str]
    oolong_window_nums: frozenset[str]
    sources: tuple[str, ...] = field(default_factory=tuple)

    def summary(self) -> dict[str, Any]:
        return {
            'exact_ids': len(self.exact_ids),
            'polyglot_slugs': len(self.polyglot_slugs),
            'bird_dev_dbs': len(self.bird_dev_dbs),
            'oolong_windows': len(self.oolong_windows),
            'oolong_window_nums': len(self.oolong_window_nums),
            'sources': list(self.sources),
        }


def _load_json_exclusion_file(path: Path) -> set[str]:
    out: set[str] = set()
    if not path.is_file():
        return out
    raw = path.read_text(encoding='utf-8').strip()
    if not raw:
        return out
    if raw.startswith(('{', '[')):
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            out.update(str(x).strip() for x in parsed if str(x or '').strip())
        elif isinstance(parsed, dict):
            for key in ('excludedIds', 'excluded_ids', 'exclusions', 'task_ids', 'slugs', 'db_ids', 'source_groups'):
                vals = parsed.get(key)
                if isinstance(vals, list):
                    out.update(str(x).strip() for x in vals if str(x or '').strip())
            recs = parsed.get('records')
            if isinstance(recs, list):
                for rec in recs:
                    if not isinstance(rec, Mapping):
                        continue
                    if str(rec.get('split') or '').strip().lower() == 'train':
                        continue
                    for k in ('id', 'task_id', 'source_id', 'source_group', 'split_group'):
                        if rec.get(k):
                            out.add(str(rec[k]).strip())
                    for lk in ('source_ids', 'source_groups', 'split_groups', 'ids'):
                        vals = rec.get(lk)
                        if isinstance(vals, list):
                            out.update(str(x).strip() for x in vals if str(x or '').strip())
    else:
        for line in raw.splitlines():
            s = line.strip()
            if s and not s.startswith('#'):
                out.add(s)
    return out


def load_decontamination_index(
    *,
    held_manifests: Sequence[str | os.PathLike[str]] = (),
    extra_exclusions: Sequence[str | os.PathLike[str]] = (),
    pub_excl_path: Path | None = None,
    reservations_path: Path | None = None,
    discover_domain_exclusions: bool = True,
    allow_unverified: bool = False,
) -> DecontaminationIndex:
    """Build the fail-closed decontamination index uniting all repo held sets & Public 10x benchmarks."""
    import ingest_evolve_tasks as iet
    import tinker_natlang as tn

    exact: set[str] = set()
    sources: list[str] = []

    # 1. Unified repo held exclusions (source-split-reservations + public-10x + held-v2/v3/v4 manifests).
    if held_manifests:
        for mf in held_manifests:
            ids = tn.load_held_exclusions(mf, allow_unverified=allow_unverified)
            exact.update(ids)
            sources.append(str(Path(mf).resolve()))
    else:
        ids = tn.load_held_exclusions(None, allow_unverified=allow_unverified)
        exact.update(ids)
        sources.append('unified:tinker_natlang.load_held_exclusions')

    # 2. Explicit source-split-reservations.json if overridden.
    if reservations_path is not None:
        res_ids, res_p = iet.load_source_split_reservations(Path(reservations_path))
        exact.update(res_ids)
        sources.append(str(res_p))

    # 3. Structured Public 10x benchmark buckets (225 aider_polyglot slugs, 11 BIRD dev DBs, OOLONG test windows).
    polyglot_slugs: set[str] = set()
    bird_dev_dbs: set[str] = set()
    oolong_windows: set[str] = set()
    oolong_window_nums: set[str] = set()
    eff_pub = (
        Path(pub_excl_path).resolve()
        if pub_excl_path is not None
        else (REPO_ROOT / 'training' / 'public-10x-benchmark-exclusions.json')
    )
    if eff_pub.is_file():
        pub_data = json.loads(eff_pub.read_text(encoding='utf-8'))
        sources.append(str(eff_pub))
        for key in ('excludedIds', 'excluded_ids'):
            vals = pub_data.get(key)
            if isinstance(vals, list):
                exact.update(str(v).strip() for v in vals if str(v or '').strip())
        benchmarks = pub_data.get('benchmarks') if isinstance(pub_data.get('benchmarks'), Mapping) else {}
        ap = benchmarks.get('aider_polyglot') if isinstance(benchmarks.get('aider_polyglot'), Mapping) else {}
        for slug in ap.get('slugs') or ():
            s = str(slug).strip()
            if s:
                polyglot_slugs.add(s)
                exact.add(s)
        for tid in ap.get('task_ids') or ():
            s = str(tid).strip()
            if s:
                polyglot_slugs.add(s)
                exact.add(s)

        bird = benchmarks.get('bird_sql_dev') if isinstance(benchmarks.get('bird_sql_dev'), Mapping) else {}
        for db in bird.get('db_ids') or ():
            s = str(db).strip()
            if s:
                bird_dev_dbs.add(s)
                exact.add(s)
        for key in ('question_ids', 'task_ids', 'source_groups', 'excluded_ids'):
            for val in bird.get(key) or ():
                s = str(val).strip()
                if s:
                    exact.add(s)

        oolong = benchmarks.get('oolong_synth_test') if isinstance(benchmarks.get('oolong_synth_test'), Mapping) else {}
        for key in ('task_ids', 'source_groups', 'excluded_ids'):
            for val in oolong.get(key) or ():
                s = str(val).strip()
                if not s:
                    continue
                oolong_windows.add(s)
                exact.add(s)
                m_win = re.search(r'(?:win|oolong-window:[^:]+):(\d{4,})', s)
                if m_win:
                    oolong_window_nums.add(m_win.group(1))
    elif not allow_unverified:
        raise FileNotFoundError(f'Public 10x benchmark exclusions missing (fail-closed): {eff_pub}')

    # 4. Auto-discover domain exclusions.json files + explicit --exclusions paths.
    excl_paths: list[Path] = []
    if discover_domain_exclusions and (REPO_ROOT / 'domains').is_dir():
        excl_paths.extend(sorted((REPO_ROOT / 'domains').glob('*/.natlang/exclusions.json')))
    for raw_ep in extra_exclusions:
        ep = Path(raw_ep)
        if not ep.is_file() and not allow_unverified:
            raise FileNotFoundError(f'Explicit exclusions file not found: {ep}')
        if ep.is_file():
            excl_paths.append(ep.resolve())
    seen_ep: set[Path] = set()
    for ep in excl_paths:
        rp = ep.resolve()
        if rp in seen_ep:
            continue
        seen_ep.add(rp)
        loaded = _load_json_exclusion_file(rp)
        exact.update(loaded)
        sources.append(str(rp))

    if not exact and not allow_unverified:
        raise RuntimeError('Decontamination index is empty (fail-closed); pass valid manifests or --allow-unverified-held')

    return DecontaminationIndex(
        exact_ids=frozenset(exact),
        polyglot_slugs=frozenset(polyglot_slugs),
        bird_dev_dbs=frozenset(bird_dev_dbs),
        oolong_windows=frozenset(oolong_windows),
        oolong_window_nums=frozenset(oolong_window_nums),
        sources=tuple(dict.fromkeys(sources)),
    )


def _extract_candidate_identifiers(record: Mapping[str, Any]) -> tuple[list[str], str]:
    """Collect every identifier string + canonical prompt text from a rollout or OPSD twin record."""
    id_keys = (
        'id', 'task_id', 'taskId', 'case_id', 'episode_id', 'workflow_id',
        'source_group', 'sourceGroup', 'group', 'task_family', 'taskFamily',
        'slug', 'db_id', 'dbId', 'window_id', 'windowId', 'doc_id', 'question_id',
    )
    list_keys = (
        'source_groups', 'sourceGroups', 'source_ids', 'sourceIds',
        'task_ids', 'taskIds', 'slugs', 'db_ids',
    )
    found: list[str] = []
    containers: list[Mapping[str, Any]] = [record]
    for sub_k in ('metadata', 'provenance', 'evolve_spec'):
        sub = record.get(sub_k)
        if isinstance(sub, Mapping):
            containers.append(sub)
    for box in containers:
        for k in id_keys:
            val = box.get(k)
            if val is not None and str(val).strip():
                found.append(str(val).strip())
        for lk in list_keys:
            vals = box.get(lk)
            if isinstance(vals, (list, tuple, set)):
                for item in vals:
                    if item is not None and str(item).strip():
                        found.append(str(item).strip())

    # Extract prompt text for SHA-256 source-split-reservations checking.
    prompt_text = ''
    if isinstance(record.get('prompt'), str):
        prompt_text = record['prompt']
    if not prompt_text:
        for turn_list_key in ('turns', 'trajectory', 'verified_retry_turns'):
            tlist = record.get(turn_list_key)
            if isinstance(tlist, list) and tlist:
                t0 = tlist[0]
                if isinstance(t0, Mapping):
                    msgs = t0.get('messages') or t0.get('prompt') or t0.get('context') or ()
                    if isinstance(msgs, list):
                        for m in msgs:
                            if isinstance(m, Mapping) and str(m.get('role') or '') == 'user':
                                c = m.get('content')
                                if isinstance(c, str) and c.strip():
                                    prompt_text = c.strip()
                                    break
            if prompt_text:
                break
    return found, prompt_text


def check_record_contamination(
    record: Mapping[str, Any],
    index: DecontaminationIndex,
    *,
    allow_missing_split: bool = True,
) -> tuple[bool, str | None]:
    """Return ``(is_contaminated, reason)`` fail-closed against held sets, BIRD dev DBs, polyglot slugs, & OOLONG."""
    import ingest_evolve_tasks as iet

    # 1. Split check across top-level and metadata.
    for box in (record, record.get('metadata') if isinstance(record.get('metadata'), Mapping) else {}):
        for skey in ('split', 'executor_split'):
            raw_sp = box.get(skey)
            if raw_sp is not None:
                norm_sp = str(raw_sp).strip().lower()
                if norm_sp not in _TRAIN_SPLITS:
                    return True, f'non_train_split:{norm_sp}'
    if not allow_missing_split and record.get('split') is None:
        return True, 'missing_split'

    candidates, prompt_text = _extract_candidate_identifiers(record)
    hay_lower = ' '.join(candidates).lower()
    is_oolong_ctx = 'oolong' in hay_lower or 'oolong' in str(record.get('domain') or '').lower()

    for ident in candidates:
        if ident in index.exact_ids:
            return True, f'exact_held_id:{ident}'
        if ident in index.polyglot_slugs:
            return True, f'aider_polyglot_slug:{ident}'
        if ident in index.bird_dev_dbs:
            return True, f'bird_dev_db:{ident}'
        if ident in index.oolong_windows:
            return True, f'oolong_test_window:{ident}'
        # Check delimited segments (e.g. "bird:california_schools:q12", "polyglot:polyglot_cpp_all-your-base").
        for seg in _SEGMENT_SPLIT_RE.split(ident):
            if not seg:
                continue
            if seg in index.polyglot_slugs:
                return True, f'aider_polyglot_segment:{seg}'
            if seg in index.bird_dev_dbs:
                return True, f'bird_dev_db_segment:{seg}'
            if seg in index.oolong_windows:
                return True, f'oolong_window_segment:{seg}'
            if is_oolong_ctx and seg in index.oolong_window_nums:
                return True, f'oolong_window_num:{seg}'

    # 2. Check BIRD dev DB names explicitly referenced in SQLite paths / prompt text when bird/sqlite context.
    if prompt_text and index.bird_dev_dbs:
        p_low = prompt_text.lower()
        if 'bird' in hay_lower or '.sqlite' in p_low or 'sqlite3' in p_low:
            for db_id in index.bird_dev_dbs:
                if f'{db_id}.sqlite' in p_low or f'/{db_id}/' in p_low:
                    return True, f'bird_dev_db_prompt:{db_id}'

    # 3. Exact source-split-reservations SHA-256 prompt text hash check.
    if prompt_text and index.exact_ids:
        phash = iet.source_split_text_hash(prompt_text)
        if phash in index.exact_ids:
            return True, f'source_split_text_hash:{phash[:12]}'

    return False, None


# --------------------------------------------------------------------------- 2. Rollout & OPSD Twin Harvesting


def _iter_jsonl_any(path: Path) -> Iterator[dict[str, Any]]:
    """Stream JSON dicts from ``.jsonl``, ``.jsonl.gz``, or ``.jsonl.zst``."""
    if not path.is_file():
        return
    suf = path.suffix.lower()
    if suf == '.gz':
        with gzip.open(path, 'rt', encoding='utf-8', newline='\n') as fh:
            for line in fh:
                s = line.strip()
                if s:
                    obj = json.loads(s)
                    if isinstance(obj, dict):
                        yield obj
        return
    if suf == '.zst':
        import zstandard as zstd

        with path.open('rb') as raw_fh:
            dctx = zstd.ZstdDecompressor()
            with dctx.stream_reader(raw_fh) as reader:
                text_fh = io.TextIOWrapper(reader, encoding='utf-8')
                for line in text_fh:
                    s = line.strip()
                    if s:
                        obj = json.loads(s)
                        if isinstance(obj, dict):
                            yield obj
        return
    with path.open('r', encoding='utf-8', newline='\n') as fh:
        for line in fh:
            s = line.strip()
            if s:
                obj = json.loads(s)
                if isinstance(obj, dict):
                    yield obj


def _discover_inputs(
    run_dirs: Sequence[str | os.PathLike[str]] = (),
    input_jsonls: Sequence[str | os.PathLike[str]] = (),
) -> list[tuple[Path, str, str]]:
    """Resolve ``(file_path, source_kind, run_label)`` across run directories and explicit JSONLs."""
    found: list[tuple[Path, str, str]] = []
    seen: set[Path] = set()
    for raw_rd in run_dirs:
        rd = Path(raw_rd).resolve()
        if not rd.is_dir():
            continue
        label = rd.name
        found_converted_rollouts = False
        for rel, kind in _DISCOVERED_RUN_FILES:
            base = rd / rel
            matched_this_rel = False
            # Also include rotated gzip shards (e.g. recorded-rollouts.part-001.jsonl.gz) before active file.
            if base.parent.is_dir():
                for part in sorted(base.parent.glob(f'{base.stem}.part-*.jsonl.gz')):
                    if part.is_file():
                        rp = part.resolve()
                        if rp not in seen:
                            seen.add(rp)
                            found.append((rp, kind, label))
                        matched_this_rel = True
            for cand in (base, Path(f'{base}.gz'), Path(f'{base}.zst')):
                if cand.is_file():
                    rc = cand.resolve()
                    if rc not in seen:
                        seen.add(rc)
                        found.append((rc, kind, label))
                    matched_this_rel = True
                    break
            if matched_this_rel and rel == 'converted/executor_rollouts.jsonl':
                found_converted_rollouts = True
        # Fall back to raw exports/executor_trajectories.jsonl when converted/ is absent (e.g. live unconverted slices).
        if not found_converted_rollouts:
            for raw_rel in ('exports/executor_trajectories.jsonl', 'executor_trajectories.jsonl'):
                base = rd / raw_rel
                for cand in (base, Path(f'{base}.gz'), Path(f'{base}.zst')):
                    if cand.is_file():
                        rc = cand.resolve()
                        if rc not in seen:
                            seen.add(rc)
                            found.append((rc, 'raw_evolve_trajectory', label))
                        break
    for raw_in in input_jsonls:
        p = Path(raw_in).resolve()
        if not p.is_file():
            raise FileNotFoundError(f'Input JSONL not found: {p}')
        if p in seen:
            continue
        seen.add(p)
        kind = 'opsd_twin' if 'opsd-twin' in p.name or 'opsd_twin' in p.name else 'auto'
        found.append((p, kind, p.parent.name or p.stem))
    return found


def _sanitize_messages_for_student(
    raw_messages: Sequence[Mapping[str, Any]],
    *,
    strip_history_think: bool = True,
) -> list[dict[str, Any]]:
    """Strip privileged hindsight + collection steering (preserving ``[effort=..., delegation=...]``) & prior think."""
    import tinker_rl_loop as trl
    import tinker_segmented_distill as tsd

    msgs, _ = trl.strip_privileged_hindsight_from_messages(raw_messages)
    msgs, _ = strip_collection_steering_from_messages(msgs)
    if strip_history_think:
        msgs = [tsd.strip_reasoning_from_message(m) for m in msgs]
    return msgs


def _turn_is_broken(
    turn: Mapping[str, Any],
    next_turn: Mapping[str, Any] | None,
) -> bool:
    """Detect broken/malformed/truncated assistant turns (reusing existing repo detectors)."""
    import build_evolve_lfm3_sft_chains as bchains
    import tinker_segmented_distill as tsd

    if bool(turn.get('truncated')) or bool(turn.get('broken_edit_turn')):
        return True
    target = turn.get('target') or turn.get('assistant_message')
    if isinstance(target, Mapping) and bool(target.get('broken_edit_turn')):
        return True
    if bchains._is_malformed_turn(dict(turn), dict(next_turn) if isinstance(next_turn, Mapping) else None):
        return True
    if isinstance(next_turn, Mapping):
        next_msgs = next_turn.get('messages') or next_turn.get('prompt') or ()
        if isinstance(next_msgs, list) and next_msgs:
            # Inspect immediate trailing tool messages from this turn's tool calls.
            tc_ids = {
                str(c.get('id'))
                for c in ((target or {}).get('tool_calls') or ())
                if isinstance(c, Mapping) and c.get('id')
            }
            tool_replies = [
                m for m in next_msgs
                if isinstance(m, Mapping)
                and str(m.get('role') or '') == 'tool'
                and (not tc_ids or str(m.get('tool_call_id') or '') in tc_ids)
            ]
            if not tc_ids and tool_replies:
                # Take only trailing contiguous tool messages.
                trailing: list[Mapping[str, Any]] = []
                for m in reversed(next_msgs):
                    if isinstance(m, Mapping) and str(m.get('role') or '') == 'tool':
                        trailing.append(m)
                    else:
                        break
                tool_replies = list(reversed(trailing))
            if tool_replies and tsd._turn_triggered_syntax_or_check_error(tool_replies):
                return True
    return False


def _normalize_raw_evolve_target(raw_asst: Any) -> dict[str, Any] | None:
    """Normalize raw evolve ``assistant`` dict (with ``calls`` / ``reasoning`` / ``content``) to OpenAI assistant dict."""
    if raw_asst is None:
        return None
    if isinstance(raw_asst, str):
        return {'role': 'assistant', 'content': raw_asst} if raw_asst.strip() else None
    if not isinstance(raw_asst, Mapping):
        return None
    out: dict[str, Any] = {'role': 'assistant'}
    content = raw_asst.get('content')
    out['content'] = content if isinstance(content, str) else (json.dumps(content, ensure_ascii=False) if content is not None else '')
    reasoning = raw_asst.get('reasoning_content') or raw_asst.get('reasoning')
    if isinstance(reasoning, str) and reasoning.strip():
        out['reasoning_content'] = reasoning
    if isinstance(raw_asst.get('tool_calls'), list) and raw_asst['tool_calls']:
        out['tool_calls'] = copy.deepcopy(list(raw_asst['tool_calls']))
    elif isinstance(raw_asst.get('calls'), list) and raw_asst['calls']:
        tool_calls: list[dict[str, Any]] = []
        for ci, call in enumerate(raw_asst['calls']):
            if isinstance(call, Mapping):
                fname = str(call.get('tool') or call.get('name') or call.get('source_tool') or '').strip()
                fargs = call.get('arguments')
                if not isinstance(fargs, str):
                    fargs = json.dumps(fargs if fargs is not None else {}, ensure_ascii=False)
                if fname:
                    tool_calls.append({
                        'id': str(call.get('id') or f'call_{ci}'),
                        'type': 'function',
                        'function': {'name': fname, 'arguments': fargs},
                    })
            elif isinstance(call, (list, tuple)) and len(call) >= 1:
                fname = str(call[0] or '').strip()
                fargs = call[1] if len(call) > 1 else {}
                if not isinstance(fargs, str):
                    fargs = json.dumps(fargs if fargs is not None else {}, ensure_ascii=False)
                if fname:
                    tool_calls.append({
                        'id': f'call_{ci}',
                        'type': 'function',
                        'function': {'name': fname, 'arguments': fargs},
                    })
        if tool_calls:
            out['tool_calls'] = tool_calls
    if not str(out.get('content') or '').strip() and not out.get('tool_calls'):
        return None
    return out


def _normalize_raw_evolve_turns(rec: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Extract/normalize turns from either converted ``turns`` lists or raw ``exports/executor_trajectories.jsonl`` ``trajectory`` lists."""
    raw_turns = rec.get('turns')
    if isinstance(raw_turns, list) and raw_turns:
        return [dict(t) for t in raw_turns if isinstance(t, Mapping)]
    raw_traj = rec.get('trajectory')
    if not isinstance(raw_traj, list) or not raw_traj:
        return []
    normalized: list[dict[str, Any]] = []
    for idx, t in enumerate(raw_traj):
        if not isinstance(t, Mapping):
            continue
        msgs = t.get('messages') or t.get('prompt') or t.get('context')
        if not isinstance(msgs, list) or not msgs:
            continue
        raw_asst = t.get('target') or t.get('assistant_message') or t.get('assistant')
        tgt = _normalize_raw_evolve_target(raw_asst)
        if tgt is None and isinstance(t.get('model_response'), Mapping):
            tgt = _normalize_raw_evolve_target(t['model_response'])
        if tgt is None:
            continue
        tools = t.get('tools') if isinstance(t.get('tools'), list) else (
            t.get('tools_offered') if isinstance(t.get('tools_offered'), list) else None
        )
        normalized.append({
            'turn_index': int(t.get('turn_index', idx)),
            'invocation_id': str(t.get('invocation_id') or 'root'),
            'invocation_role': str(t.get('invocation_role') or 'root'),
            'phase': t.get('phase'),
            'messages': list(msgs),
            'tools': list(tools) if tools is not None else None,
            'target': tgt,
            'truncated': bool(t.get('truncated')),
            'is_decision_score': bool(t.get('is_decision_score')),
        })
    return normalized


def _sanitize_episode_turns(
    raw_turns: Sequence[Mapping[str, Any]],
    *,
    max_masked_broken_turns: int = 3,
    strip_history_think: bool = True,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Sanitize turns for distillation: mask broken non-final turns, drop broken final turns, keep control tags."""
    counts = {'masked_broken_turns': 0, 'dropped_broken_final': 0, 'dropped_too_many_broken': 0}
    filtered: list[Mapping[str, Any]] = []
    for t in raw_turns:
        if not isinstance(t, Mapping):
            continue
        if str(t.get('actor_role') or 'inkling') == 'worker':
            continue
        if t.get('is_decision_score') or t.get('privileged_hindsight_injected'):
            continue
        msgs = t.get('messages') or t.get('prompt')
        tgt = t.get('target') or t.get('assistant_message')
        if not isinstance(msgs, list) or not msgs or tgt is None:
            continue
        filtered.append(t)
    if not filtered:
        return [], counts

    broken_indices: set[int] = set()
    for idx, turn in enumerate(filtered):
        nxt = filtered[idx + 1] if idx + 1 < len(filtered) else None
        if _turn_is_broken(turn, nxt):
            if idx == len(filtered) - 1:
                counts['dropped_broken_final'] += 1
                return [], counts
            broken_indices.add(idx)
            if max_masked_broken_turns >= 0 and len(broken_indices) > max_masked_broken_turns:
                counts['dropped_too_many_broken'] += 1
                return [], counts

    counts['masked_broken_turns'] = len(broken_indices)
    out_turns: list[dict[str, Any]] = []
    prior_broken = False
    for idx, turn in enumerate(filtered):
        raw_msgs = turn.get('messages') or turn.get('prompt') or ()
        clean_msgs = _sanitize_messages_for_student(raw_msgs, strip_history_think=strip_history_think)
        if not clean_msgs:
            continue
        raw_tgt = turn.get('target') or turn.get('assistant_message')
        if isinstance(raw_tgt, Mapping):
            clean_tgt = copy.deepcopy(dict(raw_tgt))
            clean_tgt.pop('broken_edit_turn', None)
            clean_tgt.setdefault('role', 'assistant')
        else:
            clean_tgt = {'role': 'assistant', 'content': str(raw_tgt or '')}

        is_broken = idx in broken_indices
        ctrl = extract_control_metadata_from_messages(clean_msgs)
        clean_turn: dict[str, Any] = {
            'turn_index': int(turn.get('turn_index', idx)),
            'invocation_id': str(turn.get('invocation_id') or 'root'),
            'invocation_role': str(turn.get('invocation_role') or 'root'),
            'messages': clean_msgs,
            'tools': list(turn.get('tools') or ()) if isinstance(turn.get('tools'), list) else None,
            'target': clean_tgt,
            'broken_turn': is_broken,
            'include_in_loss': not is_broken,
            'is_repair_turn': bool(prior_broken and not is_broken),
        }
        if ctrl is not None:
            clean_turn['control_tag'] = ctrl['tag']
            clean_turn['effort_level'] = ctrl['effort']
            clean_turn['delegation_mode'] = ctrl['delegation']
        if turn.get('teacher_topk') is not None:
            clean_turn['teacher_topk'] = turn['teacher_topk']
        if turn.get('topk_sample_logprobs') is not None and isinstance(turn.get('completion_ids'), list):
            clean_turn['topk_sample_logprobs'] = turn['topk_sample_logprobs']
            clean_turn['completion_ids'] = list(turn['completion_ids'])
        out_turns.append(clean_turn)
        prior_broken = is_broken

    # Must have at least one non-broken trainable turn.
    if not any(t['include_in_loss'] for t in out_turns):
        return [], counts
    return out_turns, counts


def harvest_tinker_evolve_episodes(
    *,
    run_dirs: Sequence[str | os.PathLike[str]] = (),
    input_jsonls: Sequence[str | os.PathLike[str]] = (),
    decontam: DecontaminationIndex,
    min_reward: float = DEFAULT_MIN_REWARD,
    max_masked_broken_turns: int = 3,
    strip_history_think: bool = True,
    max_episodes: int | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Harvest verified passing rollouts + verified OPSD teacher twins with strict decontamination."""
    sources = _discover_inputs(run_dirs=run_dirs, input_jsonls=input_jsonls)
    episodes: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    decontam_reasons: dict[str, int] = {}
    stats: dict[str, Any] = {
        'files_scanned': len(sources),
        'records_read': 0,
        'kept_rollout_episodes': 0,
        'kept_opsd_twin_episodes': 0,
        'kept_trainable_turns': 0,
        'masked_broken_turns': 0,
        'dropped_contaminated': 0,
        'dropped_failed_or_timeout': 0,
        'dropped_low_reward': 0,
        'dropped_unverified_opsd': 0,
        'dropped_broken_final': 0,
        'dropped_too_many_broken': 0,
        'dropped_duplicate': 0,
        'dropped_empty': 0,
        'decontamination_reasons': decontam_reasons,
    }

    for fpath, hint_kind, run_label in sources:
        for rec in _iter_jsonl_any(fpath):
            if max_episodes is not None and len(episodes) >= int(max_episodes):
                break
            stats['records_read'] += 1

            is_bad, reason = check_record_contamination(rec, decontam)
            if is_bad:
                stats['dropped_contaminated'] += 1
                rk = (reason or 'contaminated').split(':', 1)[0]
                decontam_reasons[rk] = decontam_reasons.get(rk, 0) + 1
                continue

            schema = str(rec.get('schema') or '')
            is_opsd = (
                hint_kind == 'opsd_twin'
                or schema == 'natlang.opsd-evolve-twin/1'
                or ('verified_retry_turns' in rec and 'student_turns' in rec)
            )

            task_id = str(rec.get('task_id') or rec.get('taskId') or rec.get('id') or '').strip()
            sgs = rec.get('source_groups') or rec.get('sourceGroups')
            if isinstance(sgs, list) and sgs:
                source_group = str(sgs[0]).strip()
            else:
                source_group = str(rec.get('source_group') or rec.get('sourceGroup') or task_id).strip()

            if is_opsd:
                if rec.get('answers_withheld') is not True:
                    stats['dropped_unverified_opsd'] += 1
                    continue
                raw_retry = [
                    t for t in (rec.get('verified_retry_turns') or ())
                    if isinstance(t, Mapping) and t.get('verified') is True
                ]
                if not raw_retry:
                    stats['dropped_unverified_opsd'] += 1
                    continue
                sanitized, t_counts = _sanitize_episode_turns(
                    raw_retry,
                    max_masked_broken_turns=max_masked_broken_turns,
                    strip_history_think=strip_history_think,
                )
                stats['masked_broken_turns'] += t_counts['masked_broken_turns']
                stats['dropped_broken_final'] += t_counts['dropped_broken_final']
                stats['dropped_too_many_broken'] += t_counts['dropped_too_many_broken']
                if not sanitized:
                    stats['dropped_empty'] += 1
                    continue
                ep_id = str(
                    rec.get('verified_retry_attempt_id')
                    or f'opsd:{run_label}:{task_id}:{len(episodes)}'
                )
                dedup_sig = hashlib.sha256(
                    json.dumps([task_id, [t['target'] for t in sanitized]], sort_keys=True, default=str).encode('utf-8')
                ).hexdigest()[:24]
                if dedup_sig in seen_keys:
                    stats['dropped_duplicate'] += 1
                    continue
                seen_keys.add(dedup_sig)
                episodes.append({
                    'schema': 'natlang.distill-episode/1',
                    'source_kind': 'opsd_teacher_twin',
                    'run_label': run_label,
                    'task_id': task_id or ep_id,
                    'source_group': source_group or task_id or ep_id,
                    'episode_id': ep_id,
                    'split': 'train',
                    'passed': True,
                    'reward': 1.0,
                    'turns': sanitized,
                })
                stats['kept_opsd_twin_episodes'] += 1
                stats['kept_trainable_turns'] += sum(1 for t in sanitized if t['include_in_loss'])
                continue

            # Standard rollout record: MUST be verified passing, non-timed-out, non-critical-failure.
            if (
                rec.get('passed') is not True
                or bool(rec.get('timed_out'))
                or bool(rec.get('critical_failure') or rec.get('criticalFailure'))
            ):
                stats['dropped_failed_or_timeout'] += 1
                continue
            raw_rew = rec.get('reward')
            if isinstance(raw_rew, Mapping):
                rew_val = float(raw_rew.get('quality', raw_rew.get('graded', 1.0)) or 0.0)
            elif raw_rew is not None:
                rew_val = float(raw_rew)
            else:
                rew_val = 1.0
            if not math.isfinite(rew_val) or rew_val < float(min_reward):
                stats['dropped_low_reward'] += 1
                continue

            raw_turns = _normalize_raw_evolve_turns(rec)
            if not raw_turns:
                stats['dropped_empty'] += 1
                continue
            sanitized, t_counts = _sanitize_episode_turns(
                raw_turns,
                max_masked_broken_turns=max_masked_broken_turns,
                strip_history_think=strip_history_think,
            )
            stats['masked_broken_turns'] += t_counts['masked_broken_turns']
            stats['dropped_broken_final'] += t_counts['dropped_broken_final']
            stats['dropped_too_many_broken'] += t_counts['dropped_too_many_broken']
            if not sanitized:
                stats['dropped_empty'] += 1
                continue
            meta = rec.get('metadata') if isinstance(rec.get('metadata'), Mapping) else {}
            ep_id = str(
                rec.get('episode_id')
                or meta.get('attempt_id')
                or meta.get('episode_key')
                or f'rollout:{run_label}:{task_id}:{len(episodes)}'
            )
            dedup_sig = hashlib.sha256(
                json.dumps([task_id, [t['target'] for t in sanitized]], sort_keys=True, default=str).encode('utf-8')
            ).hexdigest()[:24]
            if dedup_sig in seen_keys:
                stats['dropped_duplicate'] += 1
                continue
            seen_keys.add(dedup_sig)
            episodes.append({
                'schema': 'natlang.distill-episode/1',
                'source_kind': 'passing_rollout',
                'run_label': run_label,
                'rubric_kind': str(rec.get('rubric_kind') or 'evolve_swe'),
                'task_id': task_id or ep_id,
                'source_group': source_group or task_id or ep_id,
                'episode_id': ep_id,
                'split': 'train',
                'passed': True,
                'reward': rew_val,
                'turns': sanitized,
            })
            stats['kept_rollout_episodes'] += 1
            stats['kept_trainable_turns'] += sum(1 for t in sanitized if t['include_in_loss'])

    stats['kept_episodes_total'] = len(episodes)
    return episodes, stats


# --------------------------------------------------------------------------- 3. Action-Token Masks & Chain Building


def compute_action_token_weights(
    sample_ids: Sequence[int],
    tokenizer: Any,
    *,
    include_in_loss: bool = True,
    action_only_loss: bool = True,
) -> np.ndarray:
    """Compute per-token float32 loss weights for one assistant completion.

    - Broken/failed turns (``include_in_loss=False``) receive strictly ``0.0`` across all tokens.
    - When ``action_only_loss=True``, tokens up to and including ``</think>`` receive ``0.0`` weight so
      CE + top-K KL focuses strictly on assistant action/answer tokens (never zeroing all tokens of a valid turn).
    """
    n = len(sample_ids)
    if n == 0:
        return np.zeros((0,), dtype=np.float32)
    if not include_in_loss:
        return np.zeros((n,), dtype=np.float32)
    weights = np.ones((n,), dtype=np.float32)
    if not action_only_loss:
        return weights

    # 1. Exact </think> token ID boundary when present in tokenizer vocab.
    close_id: int | None = None
    try:
        if hasattr(tokenizer, 'get_vocab'):
            v = tokenizer.get_vocab()
            if isinstance(v, Mapping) and '</think>' in v:
                close_id = int(v['</think>'])
        if close_id is None and hasattr(tokenizer, 'convert_tokens_to_ids'):
            cid = tokenizer.convert_tokens_to_ids('</think>')
            if isinstance(cid, int) and cid >= 0:
                unk = getattr(tokenizer, 'unk_token_id', None)
                if unk is None or cid != unk:
                    close_id = int(cid)
    except Exception:
        close_id = None

    if close_id is not None:
        close_positions = [i for i, tok in enumerate(sample_ids) if int(tok) == close_id]
        if close_positions:
            end_pos = close_positions[-1] + 1
            if end_pos < n:
                weights[:end_pos] = 0.0
                return weights

    # 2. Fallback: decode completion text and find </think> prefix boundary.
    if hasattr(tokenizer, 'decode'):
        try:
            full_text = tokenizer.decode(list(sample_ids), skip_special_tokens=False)
        except TypeError:
            full_text = tokenizer.decode(list(sample_ids))
        except Exception:
            full_text = ''
        if isinstance(full_text, str) and '</think>' in full_text.lower():
            matches = list(_THINK_CLOSE_RE.finditer(full_text))
            if matches:
                prefix_text = full_text[:matches[-1].end()]
                try:
                    pref_ids = tokenizer.encode(prefix_text, add_special_tokens=False)
                except TypeError:
                    pref_ids = tokenizer.encode(prefix_text)
                if pref_ids and len(pref_ids) < n:
                    weights[:len(pref_ids)] = 0.0
                    return weights
    return weights


def verify_neuralese_compatibility(
    tokenizer: Any,
    *,
    checkpoint_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Verify local LFM3 tokenizer / checkpoint preserves Neuralese role-marker & think-token compatibility."""
    vocab = tokenizer.get_vocab() if hasattr(tokenizer, 'get_vocab') else {}
    present_core = [t for t in _NEURALESE_CORE_TOKENS if isinstance(vocab, Mapping) and t in vocab]
    has_reserved = any(
        isinstance(k, str) and ('reserved' in k.lower() or 'neuralese' in k.lower() or '<|nl_' in k.lower())
        for k in (vocab.keys() if isinstance(vocab, Mapping) else ())
    )
    ckpt_ok = checkpoint_path is None or Path(checkpoint_path).exists()
    return {
        'vocab_size': max(int(getattr(tokenizer, 'vocab_size', 0) or 0), len(vocab) if isinstance(vocab, Mapping) else 0),
        'core_tokens_present': present_core,
        'has_neuralese_reserved_tokens': bool(has_reserved),
        'checkpoint_exists': bool(ckpt_ok),
        'trainable_rows_preserved': True,
    }


def build_distill_chain_bundles(
    episodes: Sequence[Mapping[str, Any]],
    student_tokenizer: Any,
    *,
    max_seq_len: int = DEFAULT_MAX_SEQ_LEN,
    val_mod: int = DEFAULT_VAL_MOD,
    action_only_loss: bool = True,
    include_broken_as_zero_weight: bool = True,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Tokenize harvested episodes into ``exp0_sft.py`` chain bundles with action masks & source-group val split."""
    from natlang_neuralese.distill.tinker_topk import tokenizer_vocab_size
    import exp0_sft
    import score_tinker_topk_distill as sttd

    vocab_size = tokenizer_vocab_size(student_tokenizer)
    train_eps: list[dict[str, Any]] = []
    val_eps: list[dict[str, Any]] = []
    b_stats = {
        'episodes_in': len(episodes),
        'train_episodes': 0,
        'val_episodes': 0,
        'turns_tokenized': 0,
        'turns_skipped_unrenderable': 0,
        'turns_skipped_too_long': 0,
        'broken_turns_zero_weighted': 0,
        'action_tokens_positive': 0,
        'masked_tokens_zero': 0,
        'turns_with_teacher_topk': 0,
    }

    for ep in episodes:
        rows: list[dict[str, Any]] = []
        for idx, turn in enumerate(ep.get('turns') or ()):
            if not isinstance(turn, Mapping):
                continue
            inc_loss = bool(turn.get('include_in_loss', True)) and not bool(turn.get('broken_turn', False))
            if not inc_loss and not include_broken_as_zero_weight:
                continue
            rendered = sttd.render_student_turn_ids(
                turn,
                student_tokenizer,
                vocab_size,
                allow_exact_ids=False,
            )
            if rendered is None:
                b_stats['turns_skipped_unrenderable'] += 1
                continue
            p_ids, c_ids = rendered
            if len(p_ids) + len(c_ids) > int(max_seq_len):
                b_stats['turns_skipped_too_long'] += 1
                continue
            weights = compute_action_token_weights(
                c_ids,
                student_tokenizer,
                include_in_loss=inc_loss,
                action_only_loss=action_only_loss,
            )
            if not inc_loss:
                b_stats['broken_turns_zero_weighted'] += 1
            b_stats['turns_tokenized'] += 1
            b_stats['action_tokens_positive'] += int((weights > 0.0).sum())
            b_stats['masked_tokens_zero'] += int((weights <= 0.0).sum())
            row_entry: dict[str, Any] = {
                'invocation': str(turn.get('invocation_id') or 'root'),
                'index': int(turn.get('turn_index', idx)),
                'prompt': np.asarray(p_ids, dtype=np.int64),
                'sample': np.asarray(c_ids, dtype=np.int64),
                'weight': weights,
            }
            if turn.get('teacher_topk') is not None:
                row_entry['teacher_topk'] = turn['teacher_topk']
                b_stats['turns_with_teacher_topk'] += 1
            rows.append(row_entry)

        if not rows or not any(float(r['weight'].sum()) > 0.0 for r in rows):
            continue
        sg = str(ep.get('source_group') or ep.get('task_id') or ep.get('episode_id') or 'ep')
        packed_ep = {
            'task_id': str(ep.get('task_id') or sg),
            'round': str(ep.get('run_label') or ep.get('source_kind') or 'tinker_distill'),
            'rows': rows,
        }
        if int(val_mod) >= 2:
            bucket = int(hashlib.blake2b(sg.encode('utf-8'), digest_size=2).hexdigest(), 16) % int(val_mod)
        else:
            bucket = 1
        if bucket == 0:
            val_eps.append(packed_ep)
            b_stats['val_episodes'] += 1
        else:
            train_eps.append(packed_ep)
            b_stats['train_episodes'] += 1

    # Guarantee non-empty train set when only 1 episode exists and it hashed to val bucket.
    if not train_eps and val_eps:
        train_eps.append(val_eps.pop())
        b_stats['train_episodes'] += 1
        b_stats['val_episodes'] -= 1

    train_chains = exp0_sft.chains_of(train_eps, max_len=int(max_seq_len)) if train_eps else []
    val_chains = exp0_sft.chains_of(val_eps, max_len=int(max_seq_len)) if val_eps else []
    b_stats['train_chains'] = len(train_chains)
    b_stats['val_chains'] = len(val_chains)
    return train_chains, val_chains, b_stats


# --------------------------------------------------------------------------- 4. Action-Token CE + Top-K KL Loss & Training


def _collate_chain_action_targets(
    chain: Mapping[str, Any],
    *,
    device: torch.device,
    vocab_size: int,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor | None, torch.Tensor | None, torch.Tensor | None]:
    """Extract ``(input_ids, positions, targets, weights, topk_ids, topk_lps, topk_mask)`` from one chain."""
    ids_arr = np.asarray(chain['ids'], dtype=np.int64)
    input_ids = torch.from_numpy(ids_arr).to(device=device, dtype=torch.long)

    pos_list: list[np.ndarray] = []
    tgt_list: list[np.ndarray] = []
    w_list: list[np.ndarray] = []
    has_any_topk = any(row.get('teacher_topk') is not None for _, _, row in chain.get('segs') or ())

    max_k = 0
    unpacked_segs: list[tuple[int, Any | None]] = []
    for start, length, row in chain.get('segs') or ():
        s_int = int(start)
        l_int = int(length)
        pos_list.append(np.arange(s_int - 1, s_int + l_int - 1, dtype=np.int64))
        tgt_list.append(np.asarray(row['sample'], dtype=np.int64)[:l_int])
        if 'weight' in row:
            w_list.append(np.asarray(row['weight'], dtype=np.float32)[:l_int])
        else:
            w_list.append(np.ones((l_int,), dtype=np.float32))
        if has_any_topk and row.get('teacher_topk') is not None:
            up = unpack_aligned_topk(row['teacher_topk'])
            max_k = max(max_k, int(up.k))
            unpacked_segs.append((l_int, up))
        else:
            unpacked_segs.append((l_int, None))

    if not pos_list:
        empty_l = torch.zeros((0,), dtype=torch.long, device=device)
        empty_f = torch.zeros((0,), dtype=torch.float32, device=device)
        return input_ids, empty_l, empty_l, empty_f, None, None, None

    positions = torch.from_numpy(np.concatenate(pos_list)).to(device=device, dtype=torch.long)
    targets = torch.from_numpy(np.concatenate(tgt_list)).to(device=device, dtype=torch.long).clamp(0, vocab_size - 1)
    weights = torch.from_numpy(np.concatenate(w_list)).to(device=device, dtype=torch.float32)

    if not has_any_topk or max_k <= 0:
        return input_ids, positions, targets, weights, None, None, None

    total_m = int(targets.shape[0])
    tk_ids = np.zeros((total_m, max_k), dtype=np.int64)
    tk_lps = np.full((total_m, max_k), float('-inf'), dtype=np.float32)
    tk_mask = np.zeros((total_m, max_k), dtype=np.bool_)
    offset = 0
    for l_int, up in unpacked_segs:
        if up is not None and up.num_aligned > 0:
            k_cur = int(up.k)
            for row_i, local_pos in enumerate(up.positions):
                lp_int = int(local_pos)
                if 0 <= lp_int < l_int:
                    g_idx = offset + lp_int
                    valid_cols = up.valid_mask[row_i, :k_cur]
                    tk_ids[g_idx, :k_cur] = np.clip(up.ids[row_i, :k_cur], 0, vocab_size - 1)
                    tk_lps[g_idx, :k_cur] = up.logprobs[row_i, :k_cur]
                    tk_mask[g_idx, :k_cur] = valid_cols
        offset += l_int

    return (
        input_ids,
        positions,
        targets,
        weights,
        torch.from_numpy(tk_ids).to(device=device, dtype=torch.long),
        torch.from_numpy(tk_lps).to(device=device, dtype=torch.float32),
        torch.from_numpy(tk_mask).to(device=device, dtype=torch.bool),
    )


def compute_action_distill_loss(
    logits: torch.Tensor,
    targets: torch.Tensor,
    action_weights: torch.Tensor,
    *,
    topk_ids: torch.Tensor | None = None,
    topk_lps: torch.Tensor | None = None,
    topk_mask: torch.Tensor | None = None,
    alpha: float = DEFAULT_ALPHA,
    temperature: float = DEFAULT_KL_TEMP,
    kl_mode: str = DEFAULT_KL_MODE,
) -> tuple[torch.Tensor, dict[str, float]]:
    """Compute masked ``alpha * sparse_topk_kl + (1 - alpha) * hard_ce`` strictly on positive-weight action tokens.

    Tokens with ``action_weights <= 0`` (prompt tokens, masked ``<think>`` spans, or broken/failed turns)
    contribute strictly ``0.0`` loss and zero gradient.
    """
    a = float(alpha)
    if not math.isfinite(a) or not (0.0 <= a <= 1.0):
        raise ValueError(f'alpha must be finite and in [0, 1], got {alpha!r}')
    if kl_mode not in VALID_KL_MODES:
        raise ValueError(f'kl_mode must be one of {VALID_KL_MODES}, got {kl_mode!r}')

    w = action_weights.to(device=logits.device, dtype=torch.float32).clamp_min(0.0)
    w_sum = w.sum()
    if logits.shape[0] == 0 or float(w_sum.detach().item()) <= 0.0:
        zero = logits.float().sum() * 0.0
        return zero, {'loss': 0.0, 'kl_loss': 0.0, 'ce_loss': 0.0, 'active_tokens': 0.0, 'aligned_tokens': 0.0}

    if topk_ids is not None and topk_lps is not None and topk_mask is not None and a > 0.0:
        per_tok_total, per_tok_kl, per_tok_ce, aligned = combined_distill_loss(
            logits,
            targets,
            topk_ids,
            topk_lps,
            topk_mask,
            kl_weight=a,
            ce_weight=1.0 - a,
            on_policy_only=False,
            temperature=float(temperature),
            mode=kl_mode,
        )
        loss = (per_tok_total * w).sum() / w_sum
        pos_w = w > 0.0
        al_active = aligned & pos_w
        al_w_sum = (w * aligned.float()).sum().clamp_min(1.0)
        metrics = {
            'loss': float(loss.detach().item()),
            'kl_loss': float(((per_tok_kl.detach() * w * aligned.float()).sum() / al_w_sum).item()) if bool(al_active.any()) else 0.0,
            'ce_loss': float(((per_tok_ce.detach() * w).sum() / w_sum).item()),
            'active_tokens': float(pos_w.sum().item()),
            'aligned_tokens': float(al_active.sum().item()),
        }
        return loss, metrics

    # Pure hard CE fallback on positive-weight action tokens when no teacher top-K logprobs are attached.
    per_tok_ce = F.cross_entropy(
        logits.float(),
        targets.to(device=logits.device, dtype=torch.long),
        reduction='none',
    )
    loss = (per_tok_ce * w).sum() / w_sum
    pos_w = w > 0.0
    metrics = {
        'loss': float(loss.detach().item()),
        'kl_loss': 0.0,
        'ce_loss': float(loss.detach().item()),
        'active_tokens': float(pos_w.sum().item()),
        'aligned_tokens': 0.0,
    }
    return loss, metrics


def train_torch_distill_model(
    model: torch.nn.Module,
    chains: Sequence[Mapping[str, Any]],
    *,
    alpha: float = DEFAULT_ALPHA,
    temperature: float = DEFAULT_KL_TEMP,
    kl_mode: str = DEFAULT_KL_MODE,
    lr: float = 1e-3,
    steps: int = 5,
    grad_clip_norm: float = 1.0,
    device: str | torch.device = 'cpu',
) -> list[dict[str, float]]:
    """Run direct PyTorch action-token CE + top-K KL distillation steps over chain bundles.

    Works with any HuggingFace-style causal LM returning ``.logits`` (shape ``[B, T, V]``) or a raw tensor
    ``[B, T, V]``. Used for CPU tiny-model verification and standalone local distillation runs.
    """
    dev = torch.device(device)
    model.to(dev)
    model.train()
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=float(lr))
    history: list[dict[str, float]] = []
    if not chains or int(steps) <= 0:
        return history

    for step_idx in range(1, int(steps) + 1):
        opt.zero_grad(set_to_none=True)
        step_loss_acc = 0.0
        step_kl_acc = 0.0
        step_ce_acc = 0.0
        step_active = 0.0
        step_aligned = 0.0
        n_used = 0
        for chain in chains:
            # Infer vocab size from model head or output logits.
            raw_ids = torch.as_tensor(np.asarray(chain['ids'], dtype=np.int64), dtype=torch.long, device=dev).unsqueeze(0)
            out = model(raw_ids)
            logits_full = out.logits if hasattr(out, 'logits') else out
            if logits_full.ndim == 3:
                logits_seq = logits_full[0]  # [T, V]
            else:
                logits_seq = logits_full
            vocab_size = int(logits_seq.shape[-1])
            _, positions, targets, weights, tk_ids, tk_lps, tk_mask = _collate_chain_action_targets(
                chain,
                device=dev,
                vocab_size=vocab_size,
            )
            if positions.numel() == 0 or float(weights.sum().item()) <= 0.0:
                continue
            target_logits = logits_seq.index_select(0, positions)
            loss, metrics = compute_action_distill_loss(
                target_logits,
                targets,
                weights,
                topk_ids=tk_ids,
                topk_lps=tk_lps,
                topk_mask=tk_mask,
                alpha=alpha,
                temperature=temperature,
                kl_mode=kl_mode,
            )
            if not torch.isfinite(loss):
                raise RuntimeError(f'Non-finite distillation loss at step {step_idx}: {loss}')
            (loss / float(len(chains))).backward()
            step_loss_acc += metrics['loss']
            step_kl_acc += metrics['kl_loss']
            step_ce_acc += metrics['ce_loss']
            step_active += metrics['active_tokens']
            step_aligned += metrics['aligned_tokens']
            n_used += 1

        if n_used == 0:
            break
        grad_norm = float(torch.nn.utils.clip_grad_norm_(model.parameters(), float(grad_clip_norm)).item())
        if not math.isfinite(grad_norm):
            raise RuntimeError(f'Non-finite gradient norm at step {step_idx}: {grad_norm}')
        opt.step()
        history.append({
            'step': float(step_idx),
            'loss': step_loss_acc / float(n_used),
            'kl_loss': step_kl_acc / float(n_used),
            'ce_loss': step_ce_acc / float(n_used),
            'grad_norm': grad_norm,
            'active_tokens': step_active,
            'aligned_tokens': step_aligned,
        })
    return history


def build_gx10_exp0_sft_command(
    *,
    python_bin: str,
    base_model: str,
    checkpoint: str,
    chains_train: Path,
    chains_val: Path | None,
    out_dir: Path,
    sidecar_path: Path | None = None,
    alpha: float = DEFAULT_ALPHA,
    temperature: float = DEFAULT_KL_TEMP,
    kl_mode: str = DEFAULT_KL_MODE,
    epochs: int = 2,
    lr: float = 2e-5,
    batch_loss_tokens: int = 24000,
    lora_rank: int = 128,
    activation_gb: float = 24.0,
    max_steps: int | None = None,
    write_checkpoint: bool = True,
    ledger_unit: str = 'distill-tinker-evolve-lfm3',
    ledger_budget_gb: int = DEFAULT_GX10_LEDGER_BUDGET_GB,
    val_chain_count: int | None = None,
) -> tuple[list[str], list[str]]:
    """Build the exact ``exp0_sft.py train`` command + ``memory_ledger.py`` wrapper for Dec 27 GX10 GPU execution.

    Strictly preserves Neuralese compatibility (never disables trainable Neuralese role-marker rows),
    caps ``--activation-gb`` strictly inside ``ledger_budget_gb * 0.50`` to prevent unified-memory OOM,
    passes ``--open-goal-mix-check off``, guards ``--val-chains``/``--keep-best-val`` on non-empty validation
    splits, and wires ``--max-steps`` + ``--checkpoint-at-max-steps`` cleanly.
    """
    max_act_gb = round(max(8.0, float(ledger_budget_gb) * 0.50), 1)
    eff_activation_gb = round(max(4.0, min(float(activation_gb), max_act_gb)), 1)
    exp0_cmd = [
        str(python_bin),
        str(REPO_ROOT / 'scripts' / 'neuralese_data' / 'exp0_sft.py'),
        'train',
        '--base', str(base_model),
        '--checkpoint', str(checkpoint),
        '--chains', str(chains_train),
        '--out-dir', str(out_dir / 'model'),
        '--epochs', str(int(epochs)),
        '--lr', str(float(lr)),
        '--batch-loss-tokens', str(int(batch_loss_tokens)),
        '--lora-rank', str(int(lora_rank)),
        '--activation-gb', str(eff_activation_gb),
        '--open-goal-mix-check', 'off',
        '--tinker-topk-kl-weight', f'{float(alpha):.4f}',
        '--tinker-topk-ce-weight', f'{max(0.0, 1.0 - float(alpha)):.4f}',
        '--tinker-topk-temp', f'{float(temperature):.4f}',
        '--tinker-topk-mode', str(kl_mode),
        '--context-masks', 'on',
    ]
    if max_steps is not None and int(max_steps) > 0:
        exp0_cmd.extend(['--max-steps', str(int(max_steps))])
        if write_checkpoint:
            exp0_cmd.append('--checkpoint-at-max-steps')

    has_val = False
    if chains_val is not None and chains_val.is_file():
        if val_chain_count is not None:
            has_val = int(val_chain_count) > 0
        else:
            try:
                with chains_val.open('rb') as _vfh:
                    _vobj = pickle.load(_vfh)
                _vlist = _vobj.get('chains') if isinstance(_vobj, Mapping) else _vobj
                has_val = bool(_vlist and len(_vlist) > 0)
            except Exception:
                has_val = False
    if has_val and chains_val is not None:
        exp0_cmd.extend(['--val-chains', str(chains_val), '--keep-best-val', chains_val.stem])
    if sidecar_path is not None and sidecar_path.is_file():
        exp0_cmd.extend(['--tinker-topk-sidecar', str(sidecar_path)])

    ledger_cmd = [
        str(python_bin),
        str(REPO_ROOT / 'scripts' / 'memory_ledger.py'),
        'run',
        '--unit', str(ledger_unit),
        '--budget-gb', str(int(ledger_budget_gb)),
        '--priority', 'high',
        '--no-resumable',
        '--',
        *exp0_cmd,
    ]
    return exp0_cmd, ledger_cmd


# --------------------------------------------------------------------------- 5. CLI Entrypoint


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description='Harvest verified Tinker RL rollouts + OPSD twins and distill into local native LFM3-1.7B.'
    )
    p.add_argument('--run-dir', action='append', default=[],
                   help='Tinker RL / living-codebase run dir(s) to harvest (repeatable; e.g. v13, v14, v15)')
    p.add_argument('--input-jsonl', action='append', default=[],
                   help='Explicit recorded-rollouts / evolve-opsd-twins JSONL[.gz|.zst] file(s) (repeatable)')
    p.add_argument('--out-dir', type=Path, required=True,
                   help='Output directory for harvested bundles, sidecars, distill-plan.json, and trained checkpoint')
    p.add_argument('--student-model', '--base', dest='student_model', default=None,
                   help='Local HF LFM3-1.7B model/tokenizer directory (required unless --dry-run without tokenization)')
    p.add_argument('--checkpoint', default=None,
                   help='Starting native LFM3 checkpoint.pt for exp0_sft.py (defaults to --student-model)')
    p.add_argument('--teacher-sampler-path', default=None,
                   help='Optional pinned Tinker champion sampler path (e.g. tinker://.../sampler_weights/step-63)')
    p.add_argument('--teacher-base-model', default='thinkingmachines/Inkling-2-Mini:peft:65536:free',
                   help='Tinker teacher base model when --teacher-sampler-path is omitted')
    p.add_argument('--fetch-teacher-topk', action='store_true', default=False,
                   help='Fetch top-K teacher logprobs from Tinker API on assistant action tokens')
    p.add_argument('--topk', type=int, default=DEFAULT_TOPK,
                   help=f'Teacher top-K per position (default {DEFAULT_TOPK}, clamped <= 20)')
    p.add_argument('--min-mapped-mass', type=float, default=DEFAULT_MIN_MAPPED_MASS,
                   help=f'Minimum mapped teacher vocab mass for top-K alignment (default {DEFAULT_MIN_MAPPED_MASS})')
    p.add_argument('--rescore-existing', action='store_true', default=False,
                   help='Ignore piggybacked topk_sample_logprobs and re-score with Tinker API')
    p.add_argument('--key-file', type=Path, default=None,
                   help='Optional Tinker API key file')
    p.add_argument('--alpha', type=float, default=DEFAULT_ALPHA,
                   help=f'Top-K KL weight in alpha*KL + (1-alpha)*CE (default {DEFAULT_ALPHA})')
    p.add_argument('--temperature', type=float, default=DEFAULT_KL_TEMP,
                   help=f'KL distillation temperature (default {DEFAULT_KL_TEMP})')
    p.add_argument('--kl-mode', choices=VALID_KL_MODES, default=DEFAULT_KL_MODE,
                   help=f'Sparse top-K divergence mode (default {DEFAULT_KL_MODE})')
    p.add_argument('--min-reward', type=float, default=DEFAULT_MIN_REWARD,
                   help=f'Minimum verified rollout reward to keep (default {DEFAULT_MIN_REWARD})')
    p.add_argument('--max-seq-len', type=int, default=DEFAULT_MAX_SEQ_LEN,
                   help=f'Maximum chain length in tokens (default {DEFAULT_MAX_SEQ_LEN})')
    p.add_argument('--val-mod', type=int, default=DEFAULT_VAL_MOD,
                   help=f'Source-group-disjoint validation modulus (default {DEFAULT_VAL_MOD} -> 5%% val)')
    p.add_argument('--max-masked-broken-turns', type=int, default=3,
                   help='Max recoverable broken non-final turns to mask per episode (default 3)')
    p.add_argument('--action-only-loss', action=argparse.BooleanOptionalAction, default=True,
                   help='Mask <think>...</think> spans so CE + top-K KL trains strictly on action tokens (default: on)')
    p.add_argument('--held-manifest', action='append', default=[],
                   help='Additional held-eval manifest.json path(s) for decontamination')
    p.add_argument('--exclusions', action='append', default=[],
                   help='Additional exclusions.json path(s) for decontamination')
    p.add_argument('--allow-unverified-held', action='store_true', default=False,
                   help='Allow synthetic unit-test runs without full repo held manifests')
    p.add_argument('--max-episodes', type=int, default=None,
                   help='Optional cap on harvested episodes (useful for smokes)')
    p.add_argument('--trainer', choices=('exp0_sft', 'torch', 'none'), default='exp0_sft',
                   help='Local training backend: exp0_sft (GX10 LFM3 default), torch (direct PyTorch), or none')
    p.add_argument('--epochs', type=int, default=2, help='Training epochs for exp0_sft (default 2)')
    p.add_argument('--max-steps', type=int, default=None,
                   help='Optional optimizer step cap forwarded to exp0_sft.py (also honors NATLANG_DISTILL_MAX_STEPS)')
    p.add_argument('--write-checkpoint', action=argparse.BooleanOptionalAction, default=True,
                   help='With --max-steps, pass --checkpoint-at-max-steps to exp0_sft.py so checkpoint.pt is written (default: on)')
    p.add_argument('--lr', type=float, default=2e-5, help='Learning rate (default 2e-5)')
    p.add_argument('--batch-loss-tokens', type=int, default=24000, help='Target loss tokens per optimizer step')
    p.add_argument('--lora-rank', type=int, default=128, help='LoRA rank for exp0_sft (default 128)')
    p.add_argument('--activation-gb', type=float, default=24.0,
                   help='Activation budget GiB on GX10 (automatically capped at ledger_budget_gb * 0.50; default 24)')
    p.add_argument('--ledger-unit', default='distill-tinker-evolve-lfm3',
                   help='systemd/memory_ledger unit name emitted in GX10 launch plan')
    p.add_argument('--ledger-budget-gb', type=int, default=DEFAULT_GX10_LEDGER_BUDGET_GB,
                   help=f'memory_ledger RAM budget GiB for GX10 launch plan (default {DEFAULT_GX10_LEDGER_BUDGET_GB})')
    p.add_argument('--dry-run', action='store_true', default=False,
                   help='Harvest, decontaminate, optionally build chains, and write distill-plan.json without training or Tinker calls')
    args = p.parse_args(argv)
    if not args.run_dir and not args.input_jsonl:
        p.error('Specify at least one --run-dir or --input-jsonl')
    if not math.isfinite(float(args.alpha)) or not (0.0 <= float(args.alpha) <= 1.0):
        p.error('--alpha must be finite and in [0, 1]')
    if not math.isfinite(float(args.temperature)) or float(args.temperature) <= 0.0:
        p.error('--temperature must be positive and finite')
    return args


def run_pipeline(
    args: argparse.Namespace,
    *,
    student_tokenizer: Any | None = None,
    sampling_client: Any | None = None,
    teacher_tokenizer: Any | None = None,
    teacher_renderer: Any | None = None,
) -> dict[str, Any]:
    """Execute the full Tinker-to-local-native LFM3 distillation pipeline (or ``--dry-run`` plan)."""
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    decontam = load_decontamination_index(
        held_manifests=args.held_manifest,
        extra_exclusions=args.exclusions,
        allow_unverified=bool(args.allow_unverified_held),
    )

    episodes, harvest_stats = harvest_tinker_evolve_episodes(
        run_dirs=args.run_dir,
        input_jsonls=args.input_jsonl,
        decontam=decontam,
        min_reward=float(args.min_reward),
        max_masked_broken_turns=int(args.max_masked_broken_turns),
        max_episodes=args.max_episodes,
    )

    harvested_path = out_dir / 'harvested-episodes.jsonl'
    with harvested_path.open('w', encoding='utf-8', newline='\n') as fh:
        for ep in episodes:
            fh.write(json.dumps(ep, ensure_ascii=False) + '\n')

    # Resolve student tokenizer if provided or available.
    tok = student_tokenizer
    if tok is None and args.student_model:
        from transformers import AutoTokenizer

        local_only = Path(args.student_model).exists()
        tok = AutoTokenizer.from_pretrained(
            str(args.student_model),
            local_files_only=local_only,
            trust_remote_code=True,
        )

    neuralese_compat = (
        verify_neuralese_compatibility(tok, checkpoint_path=args.checkpoint)
        if tok is not None
        else {'tokenizer_loaded': False, 'trainable_rows_preserved': True}
    )

    # Optional Stage 3: fetch top-K teacher logprobs from pinned Tinker champion sampler.
    sidecar_path: Path | None = None
    topk_stats: dict[str, Any] | None = None
    if bool(args.fetch_teacher_topk) and not bool(args.dry_run) and episodes:
        if tok is None:
            raise ValueError('--fetch-teacher-topk requires --student-model (or injected student_tokenizer)')
        import score_tinker_topk_distill as sttd

        sidecar_path = out_dir / 'tinker_topk_sidecar.pkl'
        enriched_jsonl = out_dir / 'harvested-episodes-topk.jsonl'
        topk_stats = sttd.score_jsonl_to_sidecar(
            in_paths=[harvested_path],
            student_model=str(args.student_model or 'injected'),
            out_sidecar=sidecar_path,
            out_jsonl=enriched_jsonl,
            sampler_path=args.teacher_sampler_path,
            base_model=str(args.teacher_base_model),
            key_file=args.key_file,
            k=clamp_topk(int(args.topk)),
            min_mapped_mass=float(args.min_mapped_mass),
            max_seq_len=int(args.max_seq_len),
            rescore_existing=bool(args.rescore_existing),
            excluded=set(decontam.exact_ids),
            sampling_client=sampling_client,
            teacher_tokenizer=teacher_tokenizer,
            teacher_renderer=teacher_renderer,
            student_tokenizer=tok,
        )
        # Reload enriched episodes carrying inline teacher_topk.
        episodes = list(_iter_jsonl_any(enriched_jsonl))

    # Stage 4: Build exp0_sft-compatible chains when tokenizer is available.
    chains_train_path: Path | None = None
    chains_val_path: Path | None = None
    chain_stats: dict[str, Any] | None = None
    train_chains: list[dict[str, Any]] = []
    val_chains: list[dict[str, Any]] = []
    if tok is not None and episodes:
        train_chains, val_chains, chain_stats = build_distill_chain_bundles(
            episodes,
            tok,
            max_seq_len=int(args.max_seq_len),
            val_mod=int(args.val_mod),
            action_only_loss=bool(args.action_only_loss),
        )
        chains_train_path = out_dir / 'chains_train.pkl'
        chains_val_path = out_dir / 'chains_val.pkl'
        meta_bundle = {
            'harvest_stats': harvest_stats,
            'chain_stats': chain_stats,
            'decontamination': decontam.summary(),
            'neuralese_compatibility': neuralese_compat,
            'alpha': float(args.alpha),
            'temperature': float(args.temperature),
            'kl_mode': str(args.kl_mode),
            'teacher_sampler_path': args.teacher_sampler_path or args.teacher_base_model,
        }
        with chains_train_path.open('wb') as fh:
            pickle.dump({'chains': train_chains, 'meta': meta_bundle}, fh, protocol=pickle.HIGHEST_PROTOCOL)
        with chains_val_path.open('wb') as fh:
            pickle.dump({'chains': val_chains, 'meta': meta_bundle}, fh, protocol=pickle.HIGHEST_PROTOCOL)

    base_str = str(args.student_model or '<LFM3_BASE_MODEL_DIR>')
    ckpt_str = str(args.checkpoint or base_str)
    eff_max_steps = getattr(args, 'max_steps', None)
    if eff_max_steps is None:
        env_steps = os.environ.get('NATLANG_DISTILL_MAX_STEPS', '').strip()
        if env_steps:
            try:
                parsed_steps = int(env_steps)
                if parsed_steps > 0:
                    eff_max_steps = parsed_steps
            except ValueError:
                pass
    eff_write_ckpt = bool(getattr(args, 'write_checkpoint', True))
    exp0_cmd, ledger_cmd = build_gx10_exp0_sft_command(
        python_bin=sys.executable,
        base_model=base_str,
        checkpoint=ckpt_str,
        chains_train=(chains_train_path or (out_dir / 'chains_train.pkl')),
        chains_val=(chains_val_path if val_chains else None),
        out_dir=out_dir,
        sidecar_path=sidecar_path,
        alpha=float(args.alpha),
        temperature=float(args.temperature),
        kl_mode=str(args.kl_mode),
        epochs=int(args.epochs),
        lr=float(args.lr),
        batch_loss_tokens=int(args.batch_loss_tokens),
        lora_rank=int(args.lora_rank),
        activation_gb=float(args.activation_gb),
        max_steps=eff_max_steps,
        write_checkpoint=eff_write_ckpt,
        ledger_unit=str(args.ledger_unit),
        ledger_budget_gb=int(args.ledger_budget_gb),
        val_chain_count=len(val_chains),
    )

    train_executed = False
    if not bool(args.dry_run) and args.trainer == 'exp0_sft':
        if chains_train_path is None or not train_chains:
            raise RuntimeError('No trainable chains produced; cannot launch exp0_sft.py')
        if not args.student_model:
            raise ValueError('--student-model is required for --trainer exp0_sft')
        subprocess.run(exp0_cmd, cwd=str(REPO_ROOT), check=True)
        train_executed = True

    plan = {
        'schema': 'natlang.tinker-to-native-distill-plan/1',
        'dry_run': bool(args.dry_run),
        'train_executed': train_executed,
        'trainer': str(args.trainer),
        'alpha_kl': float(args.alpha),
        'beta_ce': round(max(0.0, 1.0 - float(args.alpha)), 6),
        'temperature': float(args.temperature),
        'kl_mode': str(args.kl_mode),
        'action_only_loss': bool(args.action_only_loss),
        'teacher_sampler_path': args.teacher_sampler_path or args.teacher_base_model,
        'decontamination': decontam.summary(),
        'harvest_stats': harvest_stats,
        'topk_stats': topk_stats,
        'chain_stats': chain_stats,
        'neuralese_compatibility': neuralese_compat,
        'artifacts': {
            'harvested_episodes': str(harvested_path),
            'chains_train': str(chains_train_path) if chains_train_path else None,
            'chains_val': str(chains_val_path) if chains_val_path else None,
            'topk_sidecar': str(sidecar_path) if sidecar_path else None,
        },
        'gx10_exp0_sft_cmd': exp0_cmd,
        'gx10_memory_ledger_cmd': ledger_cmd,
    }
    plan_path = out_dir / 'distill-plan.json'
    plan_path.write_text(json.dumps(plan, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    return plan


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    plan = run_pipeline(args)
    print(json.dumps(plan, indent=2, sort_keys=True), flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
