"""OOLONG Long-Context Semantic Aggregation & Pairwise Reasoning RL task source.

100% real-data tasks built from HuggingFace `oolongbench/oolong-synth` (MIT license, gated=False).
Selects authentic ~3.5k-24k char aggregation, counting, distributional, user-slice, and timeline
pairwise reasoning windows so our 1.7B model MUST inspect chunks via `eval` + focused semantic
helper calls rather than guessing in one pass.

Three complementary NatLang RLM program shapes:

1. `oolong_chunk_decision`:
   - Exposes parsed `Date || User || Instance` chunks through a read-only `dataset_store` service.
   - Provides a `readout: decision` classifier child (`classify_item.nl`) over the dataset's exact
     finite label union.
   - Root inspects/filters records in `eval`, classifies items via `decide(classify_item, ...)`,
     and computes the exact count, argmax/argmin, or pairwise comparison in TypeScript.

2. `oolong_chunk_json`:
   - Exposes chunks bounded to `<= 10` items each through `dataset_store` so small models can
     accurately classify and tally every chunk without mental overflow.
   - Provides a `readout: json` structured chunk extractor (`extract_chunk_counts.nl`) returning
     a typed per-chunk tally record `{ chunk_id: string; counts: Record<string, number> }`.
   - Root batches chunks via `eval`, combines structured JSON tallies in TypeScript, and returns
     the exact verified answer (with OOLONG's standard `0.75 ** abs(pred - gold)` graded proximity
     reward via `numeric_proximity.mjs` on numeric count questions).

3. `oolong_neuralese_fanin`:
   - Enforces runtime parent blindness via `semantics.service_scopes`: ONLY `inspect_chunk.nl`
     may read `dataset_store`.
   - Partitions records into 3-4 chunks; each child reads and prints its assigned chunk in Turn 1
     and returns an opaque `Neuralese<string>` semantic digest of per-chunk label/user/date counts
     and key evidence in Turn 2 (2 turns per chunk -> ~11 model calls total).
   - Blind parent fans in `Neuralese<string>[]` directly into `synthesize_answer.nl`
     (`readout: decision` for finite labels/comparisons, typed synthesis for numeric/user/date answers).
"""
from __future__ import annotations

import argparse
import ast
import collections
from collections.abc import Mapping, Sequence
import datetime
import hashlib
import json
import os
from pathlib import Path
import random
import re
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, text_digest  # noqa: E402

SOURCE = 'oolong_rl'
REVISION = '20261209'
UPSTREAM = 'oolongbench/oolong-synth'
LICENSE = 'MIT'

SHAPES: tuple[str, ...] = (
    'oolong_chunk_decision',
    'oolong_chunk_json',
    'oolong_neuralese_fanin',
)

# Small parquet shards (<= 15 MB each) covering 1k-32k token contexts across all 10 datasets.
DEFAULT_SMALL_SHARDS: tuple[str, ...] = (
    'data/test-00000-of-00041.parquet',
    'data/test-00001-of-00041.parquet',
    'data/test-00002-of-00041.parquet',
    'data/test-00003-of-00041.parquet',
    'data/test-00004-of-00041.parquet',
    'data/test-00007-of-00041.parquet',
    'data/test-00008-of-00041.parquet',
    'data/test-00009-of-00041.parquet',
    'data/test-00010-of-00041.parquet',
    'data/test-00011-of-00041.parquet',
    'data/test-00015-of-00041.parquet',
    'data/test-00016-of-00041.parquet',
    'data/test-00017-of-00041.parquet',
    'data/test-00020-of-00041.parquet',
    'data/test-00021-of-00041.parquet',
    'data/test-00023-of-00041.parquet',
    'data/test-00024-of-00041.parquet',
    'data/test-00025-of-00041.parquet',
    'data/test-00028-of-00041.parquet',
    'data/test-00029-of-00041.parquet',
    'data/validation-00000-of-00009.parquet',
    'data/validation-00001-of-00009.parquet',
    'data/validation-00002-of-00009.parquet',
    'data/validation-00003-of-00009.parquet',
)

# Exact canonical label sets per upstream OOLONG-synth dataset.
DATASET_LABELS: dict[str, tuple[str, ...]] = {
    'metaphors': ('correct', 'incorrect'),
    'negation': ('True', 'False'),
    'formality': ('formal', 'informal'),
    'imdb': ('positive', 'negative'),
    'app_reviews': ('positive', 'negative'),
    'multinli': ('entailment', 'contradiction', 'neutral'),
    'agnews': ('Sports', 'World', 'Business', 'Sci/Tech'),
    'spam': ('ham', 'spam'),
    'trec_coarse': (
        'description and abstract concept',
        'entity',
        'location',
        'numeric value',
        'abbreviation',
        'human being',
    ),
    'yahoo': (
        'Entertainment & Music',
        'Politics & Government',
        'Education & Reference',
        'Family & Relationships',
        'Society & Culture',
        'Science & Mathematics',
        'Sports',
        'Health',
        'Computers & Internet',
        'Business & Finance',
    ),
}

DATASET_CLASSIFY_HINTS: dict[str, str] = {
    'metaphors': (
        'Each record contains a metaphorical statement and a candidate literal interpretation '
        'separated by " <--> ". Decide whether the literal interpretation is "correct" or "incorrect".'
    ),
    'negation': (
        'Each record is a factual claim (often with negation). Decide whether the claim is "True" or "False".'
    ),
    'formality': (
        'Decide whether the sentence is written in a "formal" or "informal" style.'
    ),
    'imdb': (
        'Decide whether the movie review expresses "positive" or "negative" sentiment.'
    ),
    'app_reviews': (
        'Decide whether the software application review expresses "positive" or "negative" sentiment.'
    ),
    'multinli': (
        'Each record has two sentences separated by " -> ". Decide whether the second sentence '
        'is "entailment", "contradiction", or "neutral" with respect to the first.'
    ),
    'agnews': (
        'Classify the news article headline and lead into one of: "Sports", "World", "Business", "Sci/Tech".'
    ),
    'spam': (
        'Decide whether the text message is "spam" (unsolicited ads/prizes/scams) or "ham" (ordinary message).'
    ),
    'trec_coarse': (
        'Classify the general-knowledge question by the type of answer it asks for: '
        '"description and abstract concept", "entity", "location", "numeric value", "abbreviation", or "human being".'
    ),
    'yahoo': (
        'Classify the Yahoo Answers question into its exact topic category.'
    ),
}

COMPARISON_FORMS: dict[str, tuple[str, ...]] = {
    'than': ('more common than', 'less common than', 'same frequency as'),
    'plain': ('more common', 'less common', 'the same frequency'),
}

MIN_CONTEXT_CHARS = 2000
MAX_CONTEXT_CHARS = 48000
MIN_CHUNKS = 3
MAX_CHUNKS = 7
FANIN_MIN_CHUNKS = 3
FANIN_MAX_CHUNKS = 6
JSON_MAX_ITEMS_PER_CHUNK = 5
NUMERIC_PROXIMITY_DECAY = 0.75
NUMERIC_PROXIMITY_VERIFIER_PATH = 'training/semantic_fp_tasks/verifiers/numeric_proximity.mjs'
CHUNK_COUNTS_T = '{ chunk_id: string; item_labels: string[]; counts: Record<string, number> }'

DATASET_STORE_SERVICE_TEMPLATE = r'''const WINDOW_ID: string = __WINDOW_ID__;
const TASK_HEADER: string = __TASK_HEADER__;
const CHUNKS: Record<string, { idx: number; date: string; user: string; text: string }[]> = __CHUNKS__;

/** Return the dataset header describing the label taxonomy for this window. */
export function header(): string {
  return TASK_HEADER;
}

/** List all chunk identifiers in document order. */
export function list_chunks(): string[] {
  return Object.keys(CHUNKS);
}

/** Return total number of records across all chunks. */
export function total_records(): number {
  let n = 0;
  for (const list of Object.values(CHUNKS)) n += list.length;
  return n;
}

/** Read all structured records in one chunk by chunk_id. */
export function read_chunk(chunk_id: string): { idx: number; date: string; user: string; text: string }[] {
  if (!Object.prototype.hasOwnProperty.call(CHUNKS, chunk_id)) {
    throw new Error(`Unknown chunk ${chunk_id} in ${WINDOW_ID}`);
  }
  return CHUNKS[chunk_id].map(r => ({ ...r }));
}
'''


# ------------------------------------------------------------------ formatting & parsing helpers

def _clean_text(text: str) -> str:
    """Normalize non-standard Unicode line breaks (LS/PS/NEL/VT/FF/CR) so JSONL stays strictly single-line."""
    return re.sub(r'[\r\u2028\u2029\x85\x0b\x0c]+', '\n', str(text or '')).strip()


def _norm_ws(text: str) -> str:
    return re.sub(r'\s+', ' ', _clean_text(text)).strip()


def _norm_key(text: str) -> str:
    return _norm_ws(text).lower()


def _nl_file_with_header(
    args: dict[str, str],
    returns: str,
    body: str,
    *,
    types: dict[str, str] | None = None,
    readout: str | None = None,
    budget: dict[str, int] | None = None,
) -> str:
    base = nl_file(args, returns, body)
    extra_lines: list[str] = []
    if readout:
        extra_lines.append(f'readout: {readout}')
    if budget:
        entries = ', '.join(f'{k}: {int(v)}' for k, v in budget.items())
        extra_lines.append(f'budget: {{ {entries} }}')
    if types:
        extra_lines.append('types:')
        for name, type_expr in types.items():
            extra_lines.append(f'  {name}: {json.dumps(type_expr)}')
    if not extra_lines:
        return base
    marker = '\n---\n'
    pos = base.find(marker)
    assert pos != -1
    return base[:pos] + '\n' + '\n'.join(extra_lines) + base[pos:]


def _union_type(options: Sequence[str]) -> str:
    return ' | '.join(json.dumps(str(opt)) for opt in options)


def parse_oolong_answer(raw_answer: str, answer_type: str) -> tuple[Any, list[Any]] | None:
    """Parse OOLONG-synth `answer` string (Python list repr) into `(expected, aliases)`.

    Returns None when the answer is empty, multi-valued/ambiguous, or unparseable.
    """
    text = str(raw_answer or '').strip()
    if not text:
        return None
    # Handle `[datetime.date(YYYY, M, D)]` directly before ast.literal_eval.
    date_match = re.fullmatch(r'\[datetime\.date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)\]', text)
    if date_match:
        y, m, d = (int(date_match.group(1)), int(date_match.group(2)), int(date_match.group(3)))
        dt = datetime.date(y, m, d)
        mmddyyyy = dt.strftime('%m/%d/%Y')
        iso = dt.strftime('%Y-%m-%d')
        pretty = dt.strftime('%b %d, %Y')
        return mmddyyyy, [iso, pretty]

    try:
        parsed = ast.literal_eval(text)
    except (SyntaxError, ValueError):
        return None
    if isinstance(parsed, list):
        if len(parsed) != 1:
            return None
        val = parsed[0]
    else:
        val = parsed

    atype = str(answer_type or '')
    if atype == 'ANSWER_TYPE.NUMERIC':
        if isinstance(val, bool):
            return None
        if isinstance(val, (int, float)):
            iv = int(val) if float(val).is_integer() else float(val)
            return iv, []
        if isinstance(val, str) and re.fullmatch(r'-?\d+', val.strip()):
            return int(val.strip()), []
        return None

    if atype == 'ANSWER_TYPE.USER':
        sval = str(val).strip()
        if not sval:
            return None
        return sval, []

    if atype in ('ANSWER_TYPE.LABEL', 'ANSWER_TYPE.COMPARISON', 'ANSWER_TYPE.MONTH_YEAR', 'ANSWER_TYPE.DATE'):
        sval = _norm_ws(str(val))
        if not sval:
            return None
        return sval, []

    return None


def strip_format_boilerplate(question: str) -> str:
    """Remove OOLONG's prose formatting instruction ('Give your final answer in the form...')
    so the NatLang return type contract is the single source of truth."""
    q = _norm_ws(question)
    q = re.sub(r'\s*Give your final answer in the form\b.*$', '', q, flags=re.IGNORECASE).strip()
    return q


def parse_oolong_context(context_text: str) -> tuple[str, list[dict[str, Any]]]:
    """Extract the dataset header and structured `Date || User || Instance` records."""
    lines = str(context_text or '').splitlines()
    header_lines: list[str] = []
    records: list[dict[str, Any]] = []
    record_re = re.compile(r'^Date:\s*(.+?)\s*\|\|\s*User:\s*(.+?)\s*\|\|\s*Instance:\s*(.*)$')
    started = False
    for line in lines:
        m = record_re.match(line.strip())
        if m:
            started = True
            records.append({
                'idx': len(records),
                'date': m.group(1).strip(),
                'user': m.group(2).strip(),
                'text': m.group(3).strip(),
            })
        elif not started:
            if line.strip():
                header_lines.append(line.strip())
    header = '\n'.join(header_lines).strip()
    return header, records


def partition_records_into_chunks(
    records: Sequence[Mapping[str, Any]],
    *,
    min_chunks: int = MIN_CHUNKS,
    max_chunks: int = MAX_CHUNKS,
    max_items_per_chunk: int | None = None,
) -> list[tuple[str, list[dict[str, Any]]]]:
    """Partition structured records evenly into contiguous chunks.

    When `max_items_per_chunk` is set, increases chunk count above `max_chunks` as needed
    so every chunk contains at most `max_items_per_chunk` records.
    """
    n = len(records)
    if n < min_chunks:
        raise ValueError(f'too few records ({n}) to form {min_chunks} chunks')
    if n >= 60:
        k = max_chunks
    elif n >= 25:
        k = min(max_chunks, max(min_chunks, 4))
    else:
        k = min_chunks
    if max_items_per_chunk is not None:
        if max_items_per_chunk < 1:
            raise ValueError(f'max_items_per_chunk must be >= 1, got {max_items_per_chunk}')
        min_needed = (n + max_items_per_chunk - 1) // max_items_per_chunk
        eff_max = max(max_chunks, min_needed)
        k = max(k, min_needed)
    else:
        eff_max = max_chunks
    k = max(min_chunks, min(eff_max, min(k, n)))
    chunks: list[tuple[str, list[dict[str, Any]]]] = []
    for i in range(k):
        lo = (i * n) // k
        hi = ((i + 1) * n) // k
        part = [dict(r) for r in records[lo:hi]]
        if part:
            chunks.append((f'chunk_{i + 1}', part))
    return chunks


def _comparison_options_for_answer(answer: str) -> tuple[str, ...]:
    low = answer.lower()
    if low in COMPARISON_FORMS['than']:
        return COMPARISON_FORMS['than']
    if low in COMPARISON_FORMS['plain']:
        return COMPARISON_FORMS['plain']
    return COMPARISON_FORMS['than']


def _is_degenerate_question(question: str, dataset: str) -> bool:
    """Filter out OOLONG subset questions that leak a single remaining label in their prompt."""
    m = re.search(r'where answer is one of the labels:\s*(.+?)\.?\s*$', question, flags=re.IGNORECASE)
    if m:
        listed = [x.strip() for x in m.group(1).split(',') if x.strip()]
        if len(listed) <= 1:
            return True
    return dataset not in DATASET_LABELS


# ------------------------------------------------------------------ dataset loader

def load_oolong_synth_rows(
    *,
    shards: Sequence[str] = DEFAULT_SMALL_SHARDS,
    local_dir: str | Path | None = None,
    min_chars: int = MIN_CONTEXT_CHARS,
    max_chars: int = MAX_CONTEXT_CHARS,
) -> list[dict[str, Any]]:
    """Load real rows from cached/downloaded HuggingFace `oolongbench/oolong-synth` parquet shards."""
    import pyarrow.parquet as pq

    paths: list[tuple[str, Path]] = []
    if local_dir is not None:
        root = Path(local_dir)
        for p in sorted(root.glob('*.jsonl')) + sorted(root.glob('*.parquet')):
            split_hint = 'validation' if 'val' in p.name.lower() or 'dev' in p.name.lower() else 'test'
            paths.append((split_hint, p))
    else:
        from huggingface_hub import hf_hub_download
        for sh in shards:
            split_hint = 'validation' if 'validation' in sh else 'test'
            p = Path(hf_hub_download(UPSTREAM, sh, repo_type='dataset'))
            paths.append((split_hint, p))

    records: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    cols = [
        'id', 'context_len', 'dataset', 'context_window_text', 'question',
        'task_group', 'task', 'answer', 'answer_type', 'num_labels', 'context_window_id',
    ]

    def _process_row(row: Mapping[str, Any], split_hint: str) -> None:
        rid = str(row.get('id') or '').strip()
        if not rid or rid in seen_ids:
            return
        ds = str(row.get('dataset') or '').strip()
        raw_q = str(row.get('question') or '').strip()
        if not ds or not raw_q or _is_degenerate_question(raw_q, ds):
            return
        ctx = _clean_text(row.get('context_window_text') or '')
        if not (min_chars <= len(ctx) <= max_chars):
            return
        parsed_ans = parse_oolong_answer(str(row.get('answer') or ''), str(row.get('answer_type') or ''))
        if parsed_ans is None:
            return
        expected, aliases = parsed_ans
        atype = str(row.get('answer_type') or '')
        labels = DATASET_LABELS[ds]
        # Verify label answers match the canonical dataset label set (case-normalized match).
        if atype == 'ANSWER_TYPE.LABEL':
            label_by_low = {lb.lower(): lb for lb in labels}
            canon = label_by_low.get(str(expected).lower())
            if canon is None:
                return
            expected = canon

        header, parsed_records = parse_oolong_context(ctx)
        if len(parsed_records) < MIN_CHUNKS:
            return

        win_id = str(row.get('context_window_id') or rid)
        clean_q = strip_format_boilerplate(raw_q)
        if not clean_q:
            return
        q_hash = text_digest(_norm_key(clean_q))[:16]
        ctx_hash = text_digest(_norm_key(ctx))[:16]
        unit = f'oolong-ctx:{ds}:{ctx_hash}'
        groups = sorted({
            unit,
            f'ext-unit:{SOURCE}:{unit}',
            f'oolong:{ds}:ctx:{ctx_hash}',
            f'oolong-window:{ds}:{win_id}',
        })
        seen_ids.add(rid)
        records.append({
            'id': rid,
            'upstream_split': split_hint,
            'dataset': ds,
            'context_len': int(row.get('context_len') or 0),
            'context_chars': len(ctx),
            'context_window_id': win_id,
            'task_group': str(row.get('task_group') or 'counting'),
            'task': str(row.get('task') or ''),
            'answer_type': atype,
            'question': clean_q,
            'expected': expected,
            'aliases': aliases,
            'labels': list(labels),
            'header': header,
            'records': parsed_records,
            'unit': unit,
            'q_hash': q_hash,
            'ctx_hash': ctx_hash,
            'source_groups': groups,
        })

    for split_hint, path in paths:
        if path.suffix == '.jsonl':
            for line in path.read_text(encoding='utf-8').splitlines():
                if line.strip():
                    _process_row(json.loads(line), split_hint)
        else:
            pf = pq.ParquetFile(path)
            present = [c for c in cols if c in pf.schema_arrow.names]
            for batch in pf.iter_batches(batch_size=256, columns=present):
                for row in batch.to_pylist():
                    _process_row(row, split_hint)

    records.sort(key=lambda r: (r['dataset'], r['context_window_id'], r['id']))
    return records


# ------------------------------------------------------------------ held-set exclusion

def collect_held_signatures(
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    paths: list[Path] = []
    seen: set[str] = set()

    def _enqueue(p: str | Path | None) -> None:
        if p is None:
            return
        real = os.path.realpath(p)
        if real not in seen and Path(real).exists():
            seen.add(real)
            paths.append(Path(real))

    _enqueue(held_manifest)
    for _, mp in manifests:
        _enqueue(mp)
    for ep in extra:
        _enqueue(ep)

    held_ids: set[str] = set()
    held_groups: set[str] = set()
    held_q_hashes: set[str] = set()

    idx = 0
    while idx < len(paths):
        mp = paths[idx]
        idx += 1
        data = json.loads(mp.read_text(encoding='utf-8'))
        for earlier in data.get('also_excludes') or ():
            _enqueue(earlier.get('path'))
        if data.get('schema') == held_eval.RESERVATIONS_SCHEMA:
            held_groups |= set(data.get('groups') or ())
            continue
        for task in data.get('tasks') or ():
            if task.get('id'):
                held_ids.add(str(task['id']))
            if task.get('split_group'):
                held_groups.add(str(task['split_group']))
        held_groups |= set(data.get('excluded_split_groups') or ())
        if 'cases' in data and isinstance(data['cases'], Mapping):
            cases_file = mp.parent / data['cases']['path']
            if cases_file.exists():
                with open(cases_file, encoding='utf-8') as handle:
                    for line in handle:
                        if not line.strip():
                            continue
                        row = json.loads(line)
                        if row.get('id'):
                            held_ids.add(str(row['id']))
                        held_groups |= set(row.get('source_groups') or ())
                        sg = (row.get('curriculum') or {}).get('split_group')
                        if sg:
                            held_groups.add(str(sg))
                        inputs = (row.get('semantics') or {}).get('inputs') or {}
                        q = inputs.get('question')
                        if isinstance(q, str) and q.strip():
                            held_q_hashes.add(text_digest(_norm_key(q))[:16])

    return {
        'held_ids': held_ids,
        'held_groups': held_groups,
        'held_q_hashes': held_q_hashes,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def verify_zero_held_overlap(
    cases_list: Sequence[Mapping[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    """Fail-closed held-set verification checking BOTH `held_eval.training_exclusion_ids()` AND held signatures."""
    from natlang_neuralese.rl import held_eval

    excluded = held_eval.training_exclusion_ids(list(cases_list), held_manifest=held_manifest, extra=extra, repo=repo)
    sigs = collect_held_signatures(held_manifest=held_manifest, extra=extra, repo=repo)
    extra_hits: list[str] = []
    for case in cases_list:
        cid = str(case['id'])
        if cid in sigs['held_ids']:
            extra_hits.append(cid)
            continue
        if set(case.get('source_groups') or ()) & sigs['held_groups']:
            extra_hits.append(cid)
            continue
        meta = ((case.get('curriculum') or {}).get('external') or {}).get(SOURCE) or {}
        if meta.get('q_hash') in sigs['held_q_hashes']:
            extra_hits.append(cid)
            continue

    combined = sorted(set(excluded) | set(extra_hits))
    if combined:
        raise ValueError(
            f'{SOURCE} cases overlap held sets: {len(combined)} cases (sample={combined[:8]})'
        )
    return {
        'verified': True,
        'checked_cases': len(cases_list),
        'overlap_count': 0,
        'held_manifest_roles': sigs['held_manifest_roles'],
    }


# ------------------------------------------------------------------ return type, oracle & distractors

def _answer_contract(record: Mapping[str, Any]) -> tuple[str, Any, list[Any], list[Any]]:
    """Return `(returns_type, oracle, wrong_answers, alias_answers)` for one OOLONG record."""
    atype = record['answer_type']
    expected = record['expected']
    aliases = list(record.get('aliases') or ())

    if atype == 'ANSWER_TYPE.LABEL':
        labels = list(record['labels'])
        returns_t = _union_type(labels)
        wrong = [lb for lb in labels if lb != expected][:3]
        return returns_t, 'exact', wrong, []

    if atype == 'ANSWER_TYPE.COMPARISON':
        opts = _comparison_options_for_answer(str(expected))
        returns_t = _union_type(opts)
        wrong = [o for o in opts if o != expected]
        return returns_t, 'exact', wrong, []

    if atype == 'ANSWER_TYPE.NUMERIC':
        val = expected
        if isinstance(val, int):
            wrong = [val + 1, max(0, val - 1) if val > 0 else val + 2, val + 5]
        else:
            wrong = [round(float(val) + 1.0, 2), round(float(val) + 3.0, 2)]
        # Deduplicate wrong answers against expected.
        wrong = [w for w in dict.fromkeys(wrong) if w != val]
        return 'number', 'exact', wrong, []

    if atype == 'ANSWER_TYPE.USER':
        users = list(dict.fromkeys(str(r['user']) for r in record['records'] if str(r['user']) != str(expected)))
        wrong = users[:3]
        while len(wrong) < 2:
            wrong.append(f'9999{len(wrong)}')
        return 'string', 'normalized', wrong, []

    if atype == 'ANSWER_TYPE.DATE':
        wrong = ['01/01/1999', '12/31/2001']
        if str(expected) in wrong:
            wrong = ['02/02/1998', '11/11/2002']
        oracle = {'level': 'normalized', 'alternates': aliases} if aliases else 'normalized'
        return 'string', oracle, wrong, aliases

    # ANSWER_TYPE.MONTH_YEAR
    wrong = ['January 1999', 'December 2001']
    if str(expected) in wrong:
        wrong = ['March 1998', 'November 2002']
    return 'string', 'normalized', wrong, aliases


def _numeric_proximity_verifier(expected: int | float) -> dict[str, Any]:
    """Build a `trusted_exact_verifier` binding for OOLONG numeric count tasks (`0.75 ** abs(pred - gold)`)."""
    verifier_file = REPO_ROOT / NUMERIC_PROXIMITY_VERIFIER_PATH
    if not verifier_file.is_file():
        raise FileNotFoundError(f'numeric proximity verifier not found: {verifier_file}')
    return {
        'path': NUMERIC_PROXIMITY_VERIFIER_PATH,
        'sha256': hashlib.sha256(verifier_file.read_bytes()).hexdigest(),
        'oracle': {
            'value': expected,
            'decay': NUMERIC_PROXIMITY_DECAY,
        },
    }


def _build_dataset_store_service(window_id: str, header: str, chunks: Sequence[tuple[str, list[dict[str, Any]]]]) -> str:
    chunk_map = {cid: recs for cid, recs in chunks}
    return (
        DATASET_STORE_SERVICE_TEMPLATE
        .replace('__WINDOW_ID__', json.dumps(window_id))
        .replace('__TASK_HEADER__', json.dumps(header))
        .replace('__CHUNKS__', json.dumps(chunk_map, ensure_ascii=False))
    )


# ------------------------------------------------------------------ program builders

def make_oolong_case(
    record: Mapping[str, Any],
    *,
    shape: str,
    split: str,
) -> dict[str, Any]:
    """Convert one real OOLONG-synth record into a verified `natlang.program/2` RL case."""
    if shape not in SHAPES:
        raise ValueError(f'unknown shape {shape!r}; expected one of {SHAPES}')

    if shape == 'oolong_neuralese_fanin':
        chunks = partition_records_into_chunks(
            record['records'],
            min_chunks=FANIN_MIN_CHUNKS,
            max_chunks=FANIN_MAX_CHUNKS,
        )
    elif shape == 'oolong_chunk_json':
        chunks = partition_records_into_chunks(
            record['records'],
            min_chunks=MIN_CHUNKS,
            max_chunks=MAX_CHUNKS,
            max_items_per_chunk=JSON_MAX_ITEMS_PER_CHUNK,
        )
    else:
        chunks = partition_records_into_chunks(
            record['records'],
            min_chunks=MIN_CHUNKS,
            max_chunks=MAX_CHUNKS,
        )
    chunk_ids = [cid for cid, _ in chunks]
    max_chunk_items = max(len(recs) for _, recs in chunks)
    service_src = _build_dataset_store_service(record['context_window_id'], record['header'], chunks)
    returns_t, oracle, wrong, aliases = _answer_contract(record)
    expected = record['expected']
    ds = record['dataset']
    labels = list(record['labels'])
    label_union_t = _union_type(labels)
    classify_hint = DATASET_CLASSIFY_HINTS[ds]
    is_finite_answer = record['answer_type'] in ('ANSWER_TYPE.LABEL', 'ANSWER_TYPE.COMPARISON')

    inputs = {
        'question': record['question'],
        'chunk_ids': chunk_ids,
        'labels': labels,
    }
    root_args = {
        'question': 'string',
        'chunk_ids': 'string[]',
        'labels': 'string[]',
    }
    if shape == 'oolong_chunk_decision':
        # Prompt fans out classify_item(r.text) over target records; scale ceiling generously
        # to record count so unfiltered queries (up to 164+ records) never exhaust the call budget.
        episode_budget = max(48, 2 * (len(record['records']) + 8))
    elif shape == 'oolong_neuralese_fanin':
        episode_budget = max(64, 3 * (4 + len(chunk_ids) * 5))
    else:
        episode_budget = max(56, 2 * (4 + len(chunk_ids) * 5))
    extra_semantics: dict[str, Any] = {
        'episode_model_calls': episode_budget,
    }
    if record['answer_type'] == 'ANSWER_TYPE.NUMERIC':
        extra_semantics['trusted_exact_verifier'] = _numeric_proximity_verifier(expected)

    if shape == 'oolong_chunk_decision':
        root_name = 'solve_oolong_decision'
        root_text = _nl_file_with_header(
            args=root_args,
            returns=returns_t,
            body=(
                'You are answering an exact long-context aggregation question over structured records stored in '
                'the `dataset_store` service (`header()`, `list_chunks()`, `read_chunk(chunk_id)`).\n\n'
                'Complete the full pipeline in ONE `eval` call:\n'
                '1. Load all chunks in parallel with '
                '`const allRecs = (await Promise.all(chunk_ids.map(cid => dataset_store.read_chunk(cid)))).flat();` '
                '(and call `await dataset_store.header()` if you need the taxonomy note).\n'
                '2. Filter `allRecs` in TypeScript when `question` restricts by user ID, date, or month; for '
                'purely structural counts (dates/users), compute directly in TypeScript.\n'
                '3. When semantic labels are required, classify the relevant records in parallel via '
                '`await Promise.all(targetRecs.map(r => classify_item(r.text)))` and aggregate the exact counts, '
                'argmax/argmin, or pairwise comparison in TypeScript.\n'
                '4. Return the exact value matching the declared return type.'
            ),
        )
        child_classify = _nl_file_with_header(
            args={'text': 'string'},
            returns=label_union_t,
            readout='decision',
            body=classify_hint,
        )
        extra_files = {f'{root_name}/classify_item.nl': child_classify}
        smoke_root_code = (
            'const allRecs = (await Promise.all(chunk_ids.map(cid => dataset_store.read_chunk(cid)))).flat();\n'
            'if (allRecs.length > 0) { await classify_item(allRecs[0].text); }\n'
            f'return {json.dumps(expected)};'
        )
        smoke_spec = {
            'name': 'oolong_chunk_decision',
            'program': 'oolong-chunk-decision',
            'depth': 2,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 2,
            'smoke': {
                'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
                'children': {'classify_item': labels[0]},
            },
        }
        framing = 'rlm-chunk-decision'
        neuralese_room = 'dataset_store chunk scan -> readout: decision classify_item -> TS aggregation'
        level = 2 if record['context_chars'] <= 12000 else 3

    elif shape == 'oolong_chunk_json':
        root_name = 'solve_oolong_json'
        root_text = _nl_file_with_header(
            args=root_args,
            returns=returns_t,
            body=(
                'You are answering an exact long-context aggregation question over structured records stored in '
                'the `dataset_store` service (`header()`, `list_chunks()`, `read_chunk(chunk_id)`).\n\n'
                'Complete the full pipeline in ONE `eval` call:\n'
                '1. Load and tally all chunks in parallel with '
                '`Promise.all(chunk_ids.map(async cid => { const recs = await dataset_store.read_chunk(cid); '
                '/* apply any user/date filter */ return await extract_chunk_counts(cid, JSON.stringify(filtered), labels); }))`.\n'
                '2. For purely structural questions (user/date counts without semantic labels), load all chunks '
                'in parallel via `Promise.all(chunk_ids.map(cid => dataset_store.read_chunk(cid)))` and compute directly in TypeScript.\n'
                '3. Sum per-chunk counts in TypeScript and return the exact final count, label, or comparison.'
            ),
        )
        child_json = _nl_file_with_header(
            args={'chunk_id': 'string', 'records_json': 'string', 'labels': 'string[]'},
            returns='ChunkCounts',
            types={'ChunkCounts': CHUNK_COUNTS_T},
            readout='json',
            body=(
                f'{classify_hint}\n\n'
                'Classify every item in `records_json` in input order into exactly one label from `labels`, '
                'and return the strict JSON object `{ chunk_id, item_labels, counts }` where `item_labels` lists '
                'the chosen label for each item in order and `counts` maps every label in `labels` to its exact '
                'integer count in `item_labels` (include zero counts).'
            ),
        )
        extra_files = {f'{root_name}/extract_chunk_counts.nl': child_json}
        zero_counts = {lb: 0 for lb in labels}
        smoke_root_code = (
            'const stats = await Promise.all(chunk_ids.map(async cid => {\n'
            '  const recs = await dataset_store.read_chunk(cid);\n'
            '  return await extract_chunk_counts(cid, JSON.stringify(recs.slice(0, 2)), labels);\n'
            '}));\n'
            'if (stats.length !== chunk_ids.length) throw new Error("missing chunk stats");\n'
            f'return {json.dumps(expected)};'
        )
        smoke_spec = {
            'name': 'oolong_chunk_json',
            'program': 'oolong-chunk-json',
            'depth': 2,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 2,
            'smoke': {
                'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
                'children': {'extract_chunk_counts': {'chunk_id': chunk_ids[0], 'item_labels': [], 'counts': zero_counts}},
            },
        }
        framing = 'rlm-chunk-json'
        neuralese_room = 'dataset_store chunk scan -> readout: json extract_chunk_counts -> TS aggregation'
        level = 2 if record['context_chars'] <= 12000 else 3

    else:
        # shape == 'oolong_neuralese_fanin' (strict blind-parent Neuralese<string> semantic digest fan-in)
        root_name = 'solve_oolong_fanin'
        extra_semantics['service_scopes'] = {
            'dataset_store': [f'{root_name}/inspect_chunk.nl'],
        }
        root_text = _nl_file_with_header(
            args=root_args,
            returns=returns_t,
            body=(
                'You are the blind orchestrator for an exact long-context aggregation question. '
                'You CANNOT read `dataset_store` directly.\n\n'
                'Complete orchestration in ONE `eval` call:\n'
                '1. Fan out `inspect_chunk(question, chunk_id, labels)` across every `chunk_id` in `chunk_ids` '
                'in parallel via `const summaries = await Promise.all(chunk_ids.map(cid => inspect_chunk(question, cid, labels)));`.\n'
                '2. Each child returns an opaque `Neuralese<string>` semantic digest carrying its chunk\'s '
                'label, user, and date counts plus key evidence.\n'
                '3. Pass `question`, `labels`, and `summaries` directly into '
                '`return await synthesize_answer(question, labels, summaries);` and return its exact answer.'
            ),
        )
        child_inspect = _nl_file_with_header(
            args={'question': 'string', 'chunk_id': 'string', 'labels': 'string[]'},
            returns='Neuralese<string>',
            budget={'maxTurns': 4},
            body=(
                f'{classify_hint}\n\n'
                'Your sole assignment is the single chunk identified by `chunk_id`. Finish in TWO turns:\n'
                '1. Turn 1: Run one `eval` call with `finish: false` to read your assigned chunk and print every record to stdout '
                'so all records appear in your context:\n'
                '   `const recs = await dataset_store.read_chunk(chunk_id); '
                'console.log(recs.map(r => `[${r.idx}] ${r.date} | ${r.user} | ${r.text}`).join("\\n"));`\n'
                '2. Turn 2: Read every printed record, classify each relevant record into `labels`, and call '
                '`return_result` (`status: "success"`) with a concise structured summary string reporting:\n'
                '   - `chunk_id` and total records inspected,\n'
                '   - exact count for EVERY label in `labels` in this chunk (plus any user/date-filtered sub-counts asked by `question`),\n'
                '   - for timeline/date questions, exact per-date counts in chronological order plus earliest and latest matching dates,\n'
                '   - exact per-user counts and key matching records needed to answer `question`.'
            ),
        )
        synth_readout = 'decision' if is_finite_answer else None
        child_synth = _nl_file_with_header(
            args={
                'question': 'string',
                'labels': 'string[]',
                'chunk_summaries': 'Neuralese<string>[]',
            },
            returns=returns_t,
            readout=synth_readout,
            body=(
                'Synthesize the exact answer to `question` across all `Neuralese<string>` chunk digests in '
                '`chunk_summaries` from the isolated chunk inspectors. Combine their per-chunk label, user, '
                'and date counts precisely and return ONLY the exact value matching the declared return type.'
            ),
        )
        extra_files = {
            f'{root_name}/inspect_chunk.nl': child_inspect,
            f'{root_name}/synthesize_answer.nl': child_synth,
        }
        smoke_root_code = (
            'const summaries = await Promise.all(chunk_ids.map(cid => inspect_chunk(question, cid, labels)));\n'
            'return await synthesize_answer(question, labels, summaries);'
        )
        inspect_smoke_code = (
            'const recs = await dataset_store.read_chunk(chunk_id);\n'
            'console.log(recs.map(r => `[${r.idx}] ${r.date} | ${r.user} | ${r.text}`).join("\\n"));'
        )
        inspect_smoke_turns = [
            ['eval', {'code': inspect_smoke_code}],
            ['return_result', {'status': 'success', 'value': f'{chunk_ids[0]}: inspected records; label counts verified for {labels[0]}.'}],
        ]
        smoke_spec = {
            'name': 'oolong_neuralese_fanin',
            'program': 'oolong-neuralese-fanin',
            'depth': 2,
            'producers': ['inspect_chunk'],
            'relay': True,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 3,
            'smoke': {
                'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
                'children': {
                    'inspect_chunk': {'$turns': inspect_smoke_turns},
                    'synthesize_answer': expected,
                },
            },
        }
        framing = 'rlm-neuralese-fanin'
        neuralese_room = 'inspect_chunk -> Neuralese<string>[] -> blind synthesize_answer'
        level = 3

    case = make_case(
        source=SOURCE,
        family=f'{shape}_{record["task_group"]}',
        shape=shape,
        upstream=UPSTREAM,
        upstream_id=f'{ds}:{record["id"]}',
        upstream_split=record['upstream_split'],
        unit=record['unit'],
        groups=list(record['source_groups']),
        root_name=root_name,
        args=root_args,
        returns=returns_t,
        instruction='',
        inputs=inputs,
        expected=expected,
        oracle=oracle,
        level=level,
        license_=LICENSE,
        services={'dataset_store': service_src},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room=neuralese_room,
        revision=REVISION,
        difficulty=f'ctx-{record["context_len"]}-{record["task_group"]}',
        extra_semantics=extra_semantics,
        split=split,
        framing=framing,
    )
    case['semantics']['files'][f'{root_name}.nl'] = root_text
    case['source_groups'] = sorted(set(record['source_groups']))
    case['curriculum']['split_group'] = record['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external'][SOURCE] = {
        'shape': shape,
        'dataset': ds,
        'task_group': record['task_group'],
        'task': record['task'],
        'answer_type': record['answer_type'],
        'context_len': record['context_len'],
        'context_chars': record['context_chars'],
        'context_window_id': record['context_window_id'],
        'record_count': len(record['records']),
        'chunk_count': len(chunks),
        'max_chunk_items': max_chunk_items,
        **({'numeric_proximity_decay': NUMERIC_PROXIMITY_DECAY} if record['answer_type'] == 'ANSWER_TYPE.NUMERIC' else {}),
        'q_hash': record['q_hash'],
        'ctx_hash': record['ctx_hash'],
        'parent_blind': shape == 'oolong_neuralese_fanin',
    }
    return case


# ------------------------------------------------------------------ selection & split partitioning

def _enforce_zero_cross_split_overlap(cases_list: Sequence[Mapping[str, Any]]) -> None:
    groups_by_split: dict[str, set[str]] = collections.defaultdict(set)
    for c in cases_list:
        sp = str(c['split'])
        groups_by_split[sp].add(str(c['curriculum']['split_group']))
        for g in c.get('source_groups') or ():
            groups_by_split[sp].add(str(g))
    splits = sorted(groups_by_split)
    for i in range(len(splits)):
        for j in range(i + 1, len(splits)):
            overlap = groups_by_split[splits[i]] & groups_by_split[splits[j]]
            if overlap:
                raise AssertionError(
                    f'cross-split overlap between {splits[i]} and {splits[j]}: {sorted(overlap)[:5]}'
                )


def build_cases_from_records(
    records: Sequence[Mapping[str, Any]],
    *,
    train_target: int = 500,
    dev_target: int = 50,
    shapes: Sequence[str] = SHAPES,
    seed: int = 20261206,
    enforce_held_exclusion: bool = True,
    held_manifest: str | Path | None = None,
    extra_held: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Select balanced, window-disjoint train & dev OOLONG cases across datasets, task groups, and shapes."""
    for sh in shapes:
        if sh not in SHAPES:
            raise ValueError(f'unknown shape {sh!r}')

    sigs = (
        collect_held_signatures(held_manifest=held_manifest, extra=extra_held, repo=repo)
        if enforce_held_exclusion
        else None
    )

    clean: list[dict[str, Any]] = []
    for rec in records:
        if sigs is not None:
            if str(rec['id']) in sigs['held_ids']:
                continue
            if set(rec.get('source_groups') or ()) & sigs['held_groups']:
                continue
            if rec.get('q_hash') in sigs['held_q_hashes']:
                continue
        clean.append(dict(rec))

    # Group strictly by `unit` (dataset + context_window_id) so train and dev NEVER share a context window.
    by_unit: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in clean:
        by_unit[rec['unit']].append(rec)

    # Partition units deterministically into dev vs train pools:
    # Prefer upstream `validation` windows for dev, supplemented by held-out units per dataset if needed.
    rng = random.Random(f'{seed}|oolong-split')
    val_units: list[str] = []
    test_units: list[str] = []
    for unit in sorted(by_unit):
        u_splits = {r['upstream_split'] for r in by_unit[unit]}
        if u_splits == {'validation'}:
            val_units.append(unit)
        else:
            test_units.append(unit)
    rng.shuffle(val_units)
    rng.shuffle(test_units)

    # Reserve enough disjoint units for dev_target (~1-2 tasks per unit) while keeping plenty for train.
    dev_units_needed = max(1, min(len(val_units) + len(test_units) // 6, max(dev_target // 2 + 6, 15)))
    dev_units: set[str] = set()
    for u in val_units:
        if len(dev_units) >= dev_units_needed:
            break
        dev_units.add(u)
    if len(dev_units) < dev_units_needed:
        for u in test_units:
            if len(dev_units) >= dev_units_needed:
                break
            dev_units.add(u)

    def _select_from_units(unit_set: set[str], target: int, split_name: str) -> list[dict[str, Any]]:
        if target <= 0 or not unit_set:
            return []
        # Bucket by (dataset, task_group) and interleave for maximum diversity; cap items per unit to avoid redundancy.
        buckets: dict[tuple[str, str], list[dict[str, Any]]] = collections.defaultdict(list)
        sub_rng = random.Random(f'{seed}|select|{split_name}')
        for u in sorted(unit_set):
            items = list(by_unit[u])
            sub_rng.shuffle(items)
            # Pick diverse task types within each window.
            seen_tasks: set[tuple[str, str]] = set()
            chosen_u: list[dict[str, Any]] = []
            for it in items:
                tk = (it['task_group'], it['task'])
                if tk not in seen_tasks:
                    seen_tasks.add(tk)
                    chosen_u.append(it)
            for it in items:
                if it not in chosen_u:
                    chosen_u.append(it)
            for it in chosen_u[:20]:
                buckets[(it['dataset'], it['task_group'])].append(it)

        bucket_keys = sorted(buckets.keys())
        for bk in bucket_keys:
            sub_rng.shuffle(buckets[bk])

        picked: list[dict[str, Any]] = []
        used_ids: set[str] = set()
        idx = 0
        while len(picked) < target:
            progressed = False
            for bk in bucket_keys:
                if len(picked) >= target:
                    break
                b = buckets[bk]
                if idx < len(b):
                    rec = b[idx]
                    if rec['id'] not in used_ids:
                        used_ids.add(rec['id'])
                        picked.append(rec)
                        progressed = True
            if not progressed:
                break
            idx += 1

        # Assign shapes evenly across picked records.
        out_cases: list[dict[str, Any]] = []
        for i, rec in enumerate(picked):
            sh = shapes[i % len(shapes)]
            try:
                out_cases.append(make_oolong_case(rec, shape=sh, split=split_name))
            except ValueError:
                continue
        return out_cases

    train_units = set(by_unit.keys()) - dev_units
    train_cases = _select_from_units(train_units, train_target, 'train')
    dev_cases = _select_from_units(dev_units, dev_target, 'dev')
    all_cases = train_cases + dev_cases

    ids = [c['id'] for c in all_cases]
    if len(ids) != len(set(ids)):
        raise AssertionError('duplicate case IDs generated in oolong_rl')
    _enforce_zero_cross_split_overlap(all_cases)
    if enforce_held_exclusion:
        verify_zero_held_overlap(all_cases, held_manifest=held_manifest, extra=extra_held, repo=repo)
    return all_cases


def cases(
    *,
    train_target: int = 500,
    dev_target: int = 50,
    shapes: str | Sequence[str] = SHAPES,
    seed: int = 20261206,
    local_dir: str | Path | None = None,
    enforce_held_exclusion: bool = True,
) -> list[dict[str, Any]]:
    shape_list = tuple(s.strip() for s in shapes.split(',') if s.strip()) if isinstance(shapes, str) else tuple(shapes)
    rows = load_oolong_synth_rows(local_dir=local_dir)
    return build_cases_from_records(
        rows,
        train_target=int(train_target),
        dev_target=int(dev_target),
        shapes=shape_list,
        seed=int(seed),
        enforce_held_exclusion=enforce_held_exclusion,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Build OOLONG long-context semantic aggregation & pairwise reasoning RL tasks.'
    )
    parser.add_argument('--out', required=True, help='Output directory for train.jsonl, dev.jsonl, raw-cases.jsonl, summary.json')
    parser.add_argument('--train-target', type=int, default=500)
    parser.add_argument('--dev-target', type=int, default=50)
    parser.add_argument('--shapes', default=','.join(SHAPES))
    parser.add_argument('--seed', type=int, default=20261206)
    parser.add_argument('--local-dir', default=None, help='Optional local parquet/jsonl directory override')
    parser.add_argument('--skip-held-check', action='store_true')
    args = parser.parse_args(argv)

    built = cases(
        train_target=args.train_target,
        dev_target=args.dev_target,
        shapes=args.shapes,
        seed=args.seed,
        local_dir=args.local_dir,
        enforce_held_exclusion=not args.skip_held_check,
    )
    overlap = (
        verify_zero_held_overlap(built)
        if not args.skip_held_check
        else {'verified': False, 'checked_cases': len(built), 'overlap_count': None}
    )

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    train_rows = [c for c in built if c['split'] == 'train']
    dev_rows = [c for c in built if c['split'] == 'dev']
    jsonl_write(out_dir / 'train.jsonl', train_rows)
    jsonl_write(out_dir / 'dev.jsonl', dev_rows)
    jsonl_write(out_dir / 'raw-cases.jsonl', built)

    summary = {
        'source': SOURCE,
        'upstream': UPSTREAM,
        'license': LICENSE,
        'cases': len(built),
        'by_split': {'train': len(train_rows), 'dev': len(dev_rows)},
        'by_shape': dict(sorted(collections.Counter(c['curriculum']['shape'] for c in built).items())),
        'by_family': dict(sorted(collections.Counter(c['family'] for c in built).items())),
        'by_dataset': dict(sorted(collections.Counter(c['curriculum']['external'][SOURCE]['dataset'] for c in built).items())),
        'by_task_group': dict(sorted(collections.Counter(c['curriculum']['external'][SOURCE]['task_group'] for c in built).items())),
        'by_answer_type': dict(sorted(collections.Counter(c['curriculum']['external'][SOURCE]['answer_type'] for c in built).items())),
        'held_exclusion': overlap,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
