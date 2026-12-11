"""Strict blind-parent multi-document fan-in & sequential-hop Neuralese task source.

100% real-data tasks built exclusively from cached open-license HuggingFace datasets
(zero procedural generation, zero synthetic worlds, zero held-out leaks):

- MuSiQue (`bdsaglam/musique`, CC-BY-4.0): real 2/3/4-hop multi-document QA with explicit
  `question_decomposition` and supporting/distractor `paragraphs`.
- DROP (`ucinlp/drop`, CC-BY-SA-4.0): real discrete numerical/counting/comparison/span
  reasoning over long Wikipedia passages.
- QuALITY (`emozilla/quality`, CC-BY-4.0): real ~4,000-word long-document multiple-choice
  reading comprehension.

Closes two core Neuralese bottleneck gaps with runtime-enforced parent blindness via
`semantics.service_scopes`:

1. `strict_multidoc_fanin`:
   - Splits MuSiQue paragraphs / DROP passages / QuALITY articles into 4-6 isolated chunks
     behind a read-only `doc_chunk` host service scoped exclusively to
     `answer_multidoc_fanin/inspect_chunk.nl`.
   - Each child reads ONLY its assigned chunk via `doc_chunk.read(chunk_id)` and returns an
     opaque `Neuralese<string>` compressed semantic digest carrying the relevant narrative clues,
     facts, entities, numbers, or option support/elimination evidence from that chunk.
   - The blind parent orchestrates parallel chunk inspection and passes `Neuralese<string>[]`
     directly into `synthesize_choice` / `synthesize_answer` without ever reading any chunk text
     or calling `read(...)` on the handles.

2. `strict_sequential_hop_chain`:
   - Built directly from MuSiQue's real 2-hop, 3-hop, and 4-hop `question_decomposition` chains.
   - Each hop `h` has its own isolated service `hop_h` holding ONLY hop `h`'s paragraph bucket
     (1 true supporting paragraph + 2-3 disjoint distractor paragraphs), scoped exclusively to
     `solve_hop_chain/inspect_hop_h.nl` via `semantics.service_scopes`.
   - Stage 1 (`inspect_hop_1`) inspects `hop_1` and returns an opaque `Neuralese<string>` bridge
     digest carrying stage 1's resolved `#1` entity/answer and supporting fact.
   - Stage `h >= 2` (`inspect_hop_h`) receives `Neuralese<string>` (`prev_state`), inspects ONLY
     `hop_h` (cannot see earlier or later hops' paragraphs!), and returns an opaque
     `Neuralese<string>` bridge digest carrying the updated chain state and resolved `#h` entity.
   - The blind parent passes the final `Neuralese<string>` handle directly into `finalize_answer`
     (cannot read ANY paragraphs or call `read(...)` on handles) to emit the exact verified answer.
"""
from __future__ import annotations

import argparse
import collections
from collections.abc import Iterable, Mapping, Sequence
import glob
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

from natlang_neuralese.common.paths import resolve_str  # noqa: E402
from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, text_digest, unit_split, validate_nl_type_expr  # noqa: E402

SOURCE = 'strict_multidoc_neuralese'
REVISION = '20261209'

DATASETS: tuple[str, ...] = ('musique', 'drop', 'quality')
MODES: tuple[str, ...] = ('strict_multidoc_fanin', 'strict_sequential_hop_chain')

UPSTREAM_MUSIQUE = 'bdsaglam/musique'
UPSTREAM_DROP = 'ucinlp/drop'
UPSTREAM_QUALITY = 'emozilla/quality'

LICENSE_MUSIQUE = 'CC-BY-4.0'
LICENSE_DROP = 'CC-BY-SA-4.0'
LICENSE_QUALITY = 'CC-BY-4.0'

LETTERS = 'ABCD'
CHOICE_T = '"A" | "B" | "C" | "D"'

QA_SPAN_ORACLE: dict[str, Any] = {'level': 'span', 'normalization': 'qa', 'threshold': 0.8}

MIN_CHUNKS = 4
MAX_CHUNKS = 6
MIN_DROP_PASSAGE_CHARS = 600
PREFERRED_DROP_PASSAGE_CHARS = 800
MAX_QA_ANSWER_WORDS = 7
QA_HEDGE_WORDS: frozenset[str] = frozenset({
    'or', 'and', 'nor', 'either', 'neither', 'not', 'no', 'never',
    'maybe', 'perhaps', 'possibly', 'probably', 'unclear', 'unknown',
})
STOPWORDS: frozenset[str] = frozenset({'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'with'})

DOC_CHUNK_SERVICE_TEMPLATE = r'''const CASE_ID: string = __CASE_ID__;
const CHUNKS: Record<string, string> = __CHUNKS__;

/** Return all isolated document chunk identifiers in document order. */
export function list_chunks(): string[] {
  return Object.keys(CHUNKS);
}

/** Read the exact raw text of one isolated document chunk by chunk_id. */
export function read(chunk_id: string): string {
  if (!Object.prototype.hasOwnProperty.call(CHUNKS, chunk_id)) {
    throw new Error(`Unknown chunk ${chunk_id} in ${CASE_ID}`);
  }
  return CHUNKS[chunk_id];
}
'''

HOP_BUCKET_SERVICE_TEMPLATE = r'''const HOP_ID: string = __HOP_ID__;
const PARAGRAPHS: { id: string; title: string; text: string }[] = __PARAGRAPHS__;

/** List the paragraph IDs and titles in this hop's isolated bucket. */
export function list_paragraphs(): { id: string; title: string }[] {
  return PARAGRAPHS.map(({ id, title }) => ({ id, title }));
}

/** Read all paragraphs in this hop's isolated bucket (1 supporting + distractors). */
export function read_bucket(): { id: string; title: string; text: string }[] {
  return PARAGRAPHS.map(p => ({ ...p }));
}

/** Read one paragraph from this hop's isolated bucket by paragraph id. */
export function read_paragraph(paragraph_id: string): { id: string; title: string; text: string } {
  const hit = PARAGRAPHS.find(p => p.id === paragraph_id);
  if (!hit) {
    throw new Error(`Unknown paragraph ${paragraph_id} in ${HOP_ID}`);
  }
  return { ...hit };
}
'''


# ------------------------------------------------------------------ normalization & helpers

def _norm_ws(text: str) -> str:
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def _norm_key(text: str) -> str:
    return _norm_ws(text).lower()


def _qa_tokens(text: str) -> list[str]:
    cleaned = re.sub(r'[^a-z0-9\s]', ' ', str(text or '').lower())
    return [tok for tok in cleaned.split() if tok and tok not in ('a', 'an', 'the')]


def _qa_numbers(text: str) -> list[str]:
    return re.findall(r'-?\d+(?:\.\d+)?', str(text or '').replace(',', ''))


def _parse_number(text: str) -> float | None:
    cleaned = str(text or '').replace(',', '').strip()
    if re.fullmatch(r'-?\d+(?:\.\d+)?', cleaned):
        return float(cleaned)
    return None


def _is_clean_qa_string_answer(answer: str) -> bool:
    """Filter out answers that are empty, overly long, or trigger QA containment-hedge edge cases."""
    ans = _norm_ws(answer)
    if not ans:
        return False
    toks = _qa_tokens(ans)
    if not toks or len(toks) > MAX_QA_ANSWER_WORDS:
        return False
    # `verify.mjs` perturbs strings with `v + " and something else entirely"`. In `oracles.ts`,
    # `containsQaSpan` accepts a perturbation when `len(want) >= 4` and `"and"` is already in `want`.
    if len(toks) >= 4 and 'and' in toks:
        return False
    return True


def _nl_file_with_header(
    args: dict[str, str],
    returns: str,
    body: str,
    *,
    types: dict[str, str] | None = None,
    readout: str | None = None,
    budget: dict[str, int] | None = None,
) -> str:
    """Format a `.nl` file with YAML frontmatter supporting `readout:`, `budget:`, and `types:`."""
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
            validate_nl_type_expr(type_expr, field=f'types.{name}')
            extra_lines.append(f'  {name}: {json.dumps(type_expr)}')
    if not extra_lines:
        return base
    marker = '\n---\n'
    pos = base.find(marker)
    assert pos != -1
    return base[:pos] + '\n' + '\n'.join(extra_lines) + base[pos:]


def _select_safe_wrong_strings(
    gold: str,
    aliases: Sequence[str],
    pool: Sequence[str],
    *,
    count: int = 2,
    start_offset: int = 0,
) -> list[str]:
    """Select real distractor string answers from the dataset that cannot match gold under QA F1/containment."""
    gold_lower = _norm_key(gold)
    if gold_lower in ('yes', 'no'):
        return ['no' if gold_lower == 'yes' else 'yes']

    gold_variants = [gold, *(a for a in aliases if a)]
    gold_norms = {_norm_key(v) for v in gold_variants}
    gold_token_sets = [set(_qa_tokens(v)) for v in gold_variants if _qa_tokens(v)]
    gold_nums = {tuple(_qa_numbers(v)) for v in gold_variants if _qa_numbers(v)}
    gold_content = {t for ts in gold_token_sets for t in ts if t not in STOPWORDS}

    n = len(pool)
    if n == 0:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for i in range(n):
        cand = _norm_ws(pool[(start_offset + i) % n])
        if not cand:
            continue
        ck = _norm_key(cand)
        if ck in seen or ck in gold_norms or ck in ('yes', 'no'):
            continue
        ctoks = _qa_tokens(cand)
        if not ctoks or len(ctoks) > MAX_QA_ANSWER_WORDS:
            continue
        cset = set(ctoks)
        # Reject any candidate sharing content tokens, substring containment, or numbers with gold/aliases.
        if cset & gold_content:
            continue
        if any(gv in ck or ck in gv for gv in gold_norms if len(gv) >= 3):
            continue
        cnums = tuple(_qa_numbers(cand))
        if cnums and cnums in gold_nums:
            continue
        seen.add(ck)
        out.append(cand)
        if len(out) >= count:
            break
    return out


def _select_safe_wrong_numbers(
    gold: int | float,
    pool: Sequence[int | float],
    *,
    count: int = 2,
    start_offset: int = 0,
) -> list[int | float]:
    """Select real distractor numbers from the dataset distinct from gold."""
    out: list[int | float] = []
    seen: set[float] = {float(gold)}
    n = len(pool)
    for i in range(n):
        cand = pool[(start_offset + i) % n]
        if float(cand) in seen:
            continue
        seen.add(float(cand))
        out.append(cand)
        if len(out) >= count:
            break
    fallback = 1
    while len(out) < count:
        cand = (int(gold) + fallback) if isinstance(gold, int) else round(float(gold) + fallback, 2)
        if float(cand) not in seen:
            seen.add(float(cand))
            out.append(cand)
        fallback += 3
    return out


# ------------------------------------------------------------------ HF cache & dataset loaders

def default_hf_cache_dir() -> Path:
    env_cache = os.environ.get('HF_DATASETS_CACHE', '').strip()
    if env_cache and Path(env_cache).exists():
        return Path(env_cache)
    candidates = [
        Path.home() / '.cache' / 'huggingface' / 'datasets',
        Path.home() / '.cache' / 'huggingface' / 'datasets',
    ]
    for cand in candidates:
        if cand.exists():
            return cand
    return candidates[0]


def _resolve_split_files(
    dataset_slug: str,
    prefix: str,
    explicit_dir: str | Path | None = None,
    hf_cache_dir: str | Path | None = None,
) -> dict[str, Path]:
    """Locate train and validation Arrow or JSONL files for a cached HF dataset."""
    root = Path(explicit_dir) if explicit_dir is not None else (
        (Path(hf_cache_dir) if hf_cache_dir is not None else default_hf_cache_dir()) / dataset_slug
    )
    if not root.exists():
        raise FileNotFoundError(f'dataset cache directory does not exist: {root}')

    found: dict[str, Path] = {}
    for split in ('train', 'validation'):
        # Prefer JSONL when explicitly placed in a test directory, else HF cached Arrow shards.
        patterns = [
            f'{prefix}-{split}.jsonl',
            f'{split}.jsonl',
            f'{prefix}-{split}.arrow',
            f'**/{prefix}-{split}.arrow',
            f'**/{split}.jsonl',
        ]
        for pat in patterns:
            matches = sorted(root.glob(pat))
            if matches:
                found[split] = matches[0]
                break
    if not found:
        raise FileNotFoundError(f'no train/validation arrow or jsonl files found under {root}')
    return found


def _read_table_rows(path: Path) -> list[dict[str, Any]]:
    if path.suffix == '.jsonl':
        rows: list[dict[str, Any]] = []
        with open(path, encoding='utf-8') as handle:
            for line in handle:
                if line.strip():
                    rows.append(json.loads(line))
        return rows
    if path.suffix == '.arrow':
        import pyarrow as pa
        import pyarrow.ipc as ipc
        with pa.memory_map(str(path), 'r') as src:
            reader = ipc.open_stream(src)
            return reader.read_all().to_pylist()
    raise ValueError(f'unsupported dataset file extension: {path}')


def _musique_seed_ids(item_id: str, decomp: Sequence[Mapping[str, Any]] = ()) -> list[str]:
    seeds: set[str] = set()
    if '__' in item_id:
        for part in item_id.split('__', 1)[1].split('_'):
            if part.isdigit():
                seeds.add(part)
    for step in decomp:
        sid = step.get('id')
        if sid is not None and str(sid).isdigit():
            seeds.add(str(sid))
    return sorted(seeds)


def load_musique(
    musique_dir: str | Path | None = None,
    *,
    hf_cache_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Load real answerable MuSiQue 2/3/4-hop records with full `question_decomposition` and `paragraphs`."""
    split_files = _resolve_split_files('bdsaglam___musique', 'musique', musique_dir, hf_cache_dir)
    records: list[dict[str, Any]] = []
    for split, path in sorted(split_files.items()):
        for row in _read_table_rows(path):
            if not row.get('answerable', True):
                continue
            item_id = str(row.get('id') or '').strip()
            question = _norm_ws(row.get('question') or '')
            answer = _norm_ws(row.get('answer') or '')
            if not item_id or not question or not _is_clean_qa_string_answer(answer):
                continue
            paragraphs = list(row.get('paragraphs') or ())
            decomp = list(row.get('question_decomposition') or ())
            if len(paragraphs) < MIN_CHUNKS or len(decomp) < 2:
                continue
            # Validate paragraph support indices for every hop.
            para_by_idx = {int(p['idx']): p for p in paragraphs if 'idx' in p}
            supp_idxs = [step.get('paragraph_support_idx') for step in decomp]
            if any(s is None or int(s) not in para_by_idx for s in supp_idxs):
                continue
            supp_int = [int(s) for s in supp_idxs]
            if len(set(supp_int)) != len(supp_int):
                continue
            aliases = [
                _norm_ws(a) for a in (row.get('answer_aliases') or ())
                if _norm_ws(a) and _norm_key(a) != _norm_key(answer) and _is_clean_qa_string_answer(a)
            ]
            aliases = list(dict.fromkeys(aliases))
            seeds = _musique_seed_ids(item_id, decomp)
            q_hash = text_digest(_norm_key(question))[:16]
            groups = sorted({
                f'musique:{item_id}',
                f'ext-unit:musique:{item_id}',
                *(f'musique:seed:{s}' for s in seeds),
                f'strict-multidoc:musique-q:{q_hash}',
            })
            # Check hop topology: linear sequential chains have deps [[], [1], [2], ...].
            deps = [[int(m) for m in re.findall(r'#(\d+)', str(s.get('question') or ''))] for s in decomp]
            is_linear = (
                len(decomp) in (2, 3, 4)
                and deps[0] == []
                and all(deps[i] == [i] for i in range(1, len(decomp)))
            )
            # Ensure earlier bridge answers are never leaked verbatim in later decomposed subquestions.
            bridge_leaked = False
            for h_idx in range(1, len(decomp)):
                sub_q = _norm_key(decomp[h_idx].get('question') or '')
                for prev_idx in range(h_idx):
                    prev_ans = _norm_key(decomp[prev_idx].get('answer') or '')
                    if len(prev_ans) >= 4 and prev_ans in sub_q:
                        bridge_leaked = True
                        break
                if bridge_leaked:
                    break
            records.append({
                'dataset': 'musique',
                'upstream': UPSTREAM_MUSIQUE,
                'license': LICENSE_MUSIQUE,
                'upstream_split': split,
                'id': item_id,
                'unit': item_id,
                'question': question,
                'answer': answer,
                'aliases': aliases,
                'paragraphs': [
                    {
                        'idx': int(p['idx']),
                        'title': _norm_ws(p.get('title') or f'Paragraph {p["idx"]}'),
                        'text': _norm_ws(p.get('paragraph_text') or p.get('text') or ''),
                        'is_supporting': bool(p.get('is_supporting')),
                    }
                    for p in paragraphs
                    if _norm_ws(p.get('paragraph_text') or p.get('text') or '')
                ],
                'decomposition': [
                    {
                        'id': str(s.get('id') or ''),
                        'question': _norm_ws(s.get('question') or ''),
                        'answer': _norm_ws(s.get('answer') or ''),
                        'paragraph_support_idx': int(s['paragraph_support_idx']),
                    }
                    for s in decomp
                ],
                'hops': len(decomp),
                'is_linear_chain': is_linear and not bridge_leaked,
                'seeds': seeds,
                'q_hash': q_hash,
                'passage_hashes': [],
                'source_groups': groups,
            })
    return records


def load_drop(
    drop_dir: str | Path | None = None,
    *,
    hf_cache_dir: str | Path | None = None,
    min_passage_chars: int = MIN_DROP_PASSAGE_CHARS,
) -> list[dict[str, Any]]:
    """Load real long-passage DROP records (numeric and span/date reasoning)."""
    split_files = _resolve_split_files('ucinlp___drop', 'drop', drop_dir, hf_cache_dir)
    records: list[dict[str, Any]] = []
    for split, path in sorted(split_files.items()):
        for row in _read_table_rows(path):
            passage = str(row.get('passage') or '').strip()
            question = _norm_ws(row.get('question') or '')
            section_id = str(row.get('section_id') or '').strip()
            query_id = str(row.get('query_id') or '').strip()
            if not passage or len(passage) < min_passage_chars or not question or not section_id or not query_id:
                continue
            ans_obj = row.get('answers_spans') or {}
            raw_spans = [_norm_ws(s) for s in (ans_obj.get('spans') or ()) if _norm_ws(s)]
            spans = list(dict.fromkeys(raw_spans))
            types = list(ans_obj.get('types') or ())
            if not spans:
                continue
            if split == 'train' and len(spans) != 1:
                continue
            if split == 'validation' and len({s.lower() for s in spans}) > 1 and len(set(types)) > 1:
                continue
            gold_raw = spans[0]
            num = _parse_number(gold_raw)
            if num is not None and all(_parse_number(s) == num for s in spans):
                answer_kind = 'number'
                expected: int | float | str = int(num) if num.is_integer() else num
                aliases: list[str] = []
            else:
                if not _is_clean_qa_string_answer(gold_raw):
                    continue
                answer_kind = types[0] if types else 'span'
                expected = gold_raw
                aliases = [s for s in spans[1:] if _norm_key(s) != _norm_key(gold_raw) and _is_clean_qa_string_answer(s)]

            passage_hash = text_digest(_norm_key(passage))[:16]
            q_hash = text_digest(_norm_key(question))[:16]
            unit = f'drop-passage:{section_id}'
            groups = sorted({
                unit,
                f'ext-unit:drop:{unit}',
                f'strict-multidoc:drop-passage:{passage_hash}',
                f'strict-multidoc:drop-q:{q_hash}',
            })
            records.append({
                'dataset': 'drop',
                'upstream': UPSTREAM_DROP,
                'license': LICENSE_DROP,
                'upstream_split': split,
                'id': query_id,
                'section_id': section_id,
                'unit': unit,
                'question': question,
                'passage': passage,
                'answer': expected,
                'answer_kind': answer_kind,
                'aliases': aliases,
                'q_hash': q_hash,
                'passage_hashes': [passage_hash],
                'source_groups': groups,
            })
    return records


def load_quality(
    quality_dir: str | Path | None = None,
    *,
    hf_cache_dir: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Load real QuALITY ~4,000-word long-document multiple-choice reading comprehension records."""
    split_files = _resolve_split_files('emozilla___quality', 'quality', quality_dir, hf_cache_dir)
    records: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()
    for split, path in sorted(split_files.items()):
        for row in _read_table_rows(path):
            article = str(row.get('article') or '').strip()
            question = _norm_ws(row.get('question') or '')
            options_list = [_norm_ws(o) for o in (row.get('options') or ())]
            ans_idx = row.get('answer')
            if not article or not question or len(options_list) != 4:
                continue
            if not isinstance(ans_idx, int) or ans_idx not in (0, 1, 2, 3):
                continue
            raw_article_hash = text_digest(article)[:16]
            norm_article_hash = text_digest(_norm_key(article))[:16]
            q_hash = text_digest(_norm_key(question))[:16]
            dedup_key = (norm_article_hash, q_hash)
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            unit = f'quality-article:{raw_article_hash}'
            qid = f'{unit}:{text_digest(question)[:10]}'
            options = {LETTERS[i]: options_list[i] for i in range(4)}
            gold = LETTERS[ans_idx]
            groups = sorted({
                unit,
                f'ext-unit:quality:{unit}',
                f'ext-unit:composed:{unit}',
                f'strict-multidoc:quality-article:{norm_article_hash}',
                f'strict-multidoc:quality-q:{q_hash}',
            })
            records.append({
                'dataset': 'quality',
                'upstream': UPSTREAM_QUALITY,
                'license': LICENSE_QUALITY,
                'upstream_split': split,
                'id': qid,
                'unit': unit,
                'question': question,
                'article': article,
                'options': options,
                'answer': gold,
                'hard': bool(row.get('hard', False)),
                'aliases': [],
                'q_hash': q_hash,
                'passage_hashes': [raw_article_hash, norm_article_hash],
                'source_groups': groups,
            })
    return records


# ------------------------------------------------------------------ held-set exclusion audit

def _default_protected_musique_path() -> Path:
    return Path(resolve_str('data_nvme', 'broad-rl-tasks-20261031', 'protected-musique-groups.txt'))


def collect_pending_source_review_groups(*, repo: str | Path | None = None) -> set[str]:
    """Read `training/source-reviews/holds.jsonl` so pending upstream annotation holds are never emitted."""
    root = Path(repo) if repo is not None else REPO_ROOT
    holds_path = root / 'training' / 'source-reviews' / 'holds.jsonl'
    if not holds_path.exists():
        return set()
    blocked: set[str] = set()
    with open(holds_path, encoding='utf-8') as handle:
        for line in handle:
            if not line.strip():
                continue
            entry = json.loads(line)
            if entry.get('status') != 'pending':
                continue
            if entry.get('sourceRevision') or entry.get('sourceSnapshotSha256'):
                continue
            for grp in entry.get('sourceGroups') or ():
                if isinstance(grp, str) and grp:
                    blocked.add(grp)
            ds = str(entry.get('dataset') or '').strip()
            if ds:
                for ident in [entry.get('id'), *(entry.get('aliases') or ())]:
                    if isinstance(ident, str) and ident:
                        blocked.add(f'{ds}:{ident}')
    return blocked


def collect_held_signatures(
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
    protected_musique_path: str | Path | None = None,
) -> dict[str, Any]:
    """Collect held task IDs, source/split groups, and question/passage hashes across ALL held manifests."""
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    paths: list[Path] = []
    seen_paths: set[str] = set()

    def _enqueue(p: str | Path | None) -> None:
        if p is None:
            return
        real = os.path.realpath(p)
        if real not in seen_paths and Path(real).exists():
            seen_paths.add(real)
            paths.append(Path(real))

    _enqueue(held_manifest)
    for _, mp in manifests:
        _enqueue(mp)
    for ep in extra:
        _enqueue(ep)

    held_ids: set[str] = set()
    held_groups: set[str] = set()
    held_q_hashes: set[str] = set()
    held_passage_hashes: set[str] = set()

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
                        sg = ((row.get('curriculum') or {}).get('split_group'))
                        if sg:
                            held_groups.add(str(sg))
                        inputs = (row.get('semantics') or {}).get('inputs') or {}
                        q = inputs.get('question')
                        if isinstance(q, str) and q.strip():
                            held_q_hashes.add(text_digest(_norm_key(q))[:16])
                        for field in ('passage', 'article'):
                            txt = inputs.get(field)
                            if isinstance(txt, str) and txt.strip():
                                held_passage_hashes.add(text_digest(txt.strip())[:16])
                                held_passage_hashes.add(text_digest(_norm_key(txt))[:16])

    prot_path = Path(protected_musique_path) if protected_musique_path is not None else _default_protected_musique_path()
    if prot_path.exists():
        held_groups |= set(prot_path.read_text(encoding='utf-8').split())

    return {
        'held_ids': held_ids,
        'held_groups': held_groups,
        'held_question_hashes': held_q_hashes,
        'held_passage_hashes': held_passage_hashes,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def is_record_held_blocked(record: Mapping[str, Any], signatures: Mapping[str, Any]) -> bool:
    """Return True if a candidate record collides with any held ID, source group, question, or passage hash."""
    if str(record.get('id') or '') in signatures['held_ids']:
        return True
    if set(record.get('source_groups') or ()) & signatures['held_groups']:
        return True
    q_hash = record.get('q_hash')
    if q_hash and q_hash in signatures['held_question_hashes']:
        return True
    for ph in record.get('passage_hashes') or ():
        if ph in signatures['held_passage_hashes']:
            return True
    return False


def verify_zero_held_overlap(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
    protected_musique_path: str | Path | None = None,
) -> dict[str, Any]:
    """Fail-closed held-set verification checking BOTH `held_eval.training_exclusion_ids()` AND content hashes."""
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    excluded = held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo)
    sigs = collect_held_signatures(
        held_manifest=held_manifest,
        extra=extra,
        repo=repo,
        protected_musique_path=protected_musique_path,
    )
    content_hits: list[str] = []
    for case in cases:
        cid = case['id']
        if cid in sigs['held_ids']:
            content_hits.append(cid)
            continue
        if set(case.get('source_groups') or ()) & sigs['held_groups']:
            content_hits.append(cid)
            continue
        meta = (case.get('curriculum') or {}).get('external', {}).get('strict_multidoc_neuralese') or {}
        if meta.get('q_hash') in sigs['held_question_hashes']:
            content_hits.append(cid)
            continue
        if any(ph in sigs['held_passage_hashes'] for ph in (meta.get('passage_hashes') or ())):
            content_hits.append(cid)
            continue

    total_overlap = len(set(excluded) | set(content_hits))
    if total_overlap > 0:
        sample = sorted(set(excluded) | set(content_hits))[:10]
        raise ValueError(
            f'strict_multidoc_neuralese cases overlap held sets: {total_overlap} cases '
            f'(held_eval={len(excluded)}, content/group={len(content_hits)}, sample={sample})'
        )
    return {
        'verified': True,
        'checked_cases': len(cases),
        'overlap_count': 0,
        'content_hash_overlap_count': 0,
        'held_manifest_roles': [role for role, _ in manifests],
    }


# ------------------------------------------------------------------ chunking & hop bucketing

def partition_text_chunks(
    text: str,
    *,
    min_chunks: int = MIN_CHUNKS,
    max_chunks: int = MAX_CHUNKS,
    target_chunks: int | None = None,
) -> list[dict[str, str]]:
    """Split a long passage or article into 4-6 clean, non-empty, span-preserving chunks."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError('cannot chunk empty document text')

    if target_chunks is None:
        if len(cleaned) >= 24000:
            k = 6
        elif len(cleaned) >= 15000 or (2800 <= len(cleaned) < 10000):
            k = 5
        elif len(cleaned) >= 1600:
            k = 5
        else:
            k = 4
    else:
        k = max(min_chunks, min(max_chunks, target_chunks))

    # Prefer natural paragraph breaks first, then sentence breaks, then whitespace-safe word slices.
    units = [p.strip() for p in re.split(r'\n\s*\n+', cleaned) if p.strip()]
    joiner = '\n\n'
    if len(units) < k:
        units = [s.strip() for s in re.split(r'(?<=[.!?])\s+', cleaned) if s.strip()]
        joiner = ' '
    if len(units) < k:
        words = cleaned.split()
        if len(words) < k:
            raise ValueError(f'document has fewer than {k} words ({len(words)})')
        units = words
        joiner = ' '

    # Balanced greedy DP/cut partitioning by cumulative character length.
    total_chars = sum(len(u) for u in units)
    cum = [0]
    for u in units:
        cum.append(cum[-1] + len(u))

    n_units = len(units)
    cuts = [0]
    for m in range(1, k):
        target_pos = (total_chars * m) / k
        lo = cuts[-1] + 1
        hi = n_units - (k - m)
        best = min(range(lo, hi + 1), key=lambda idx: (abs(cum[idx] - target_pos), idx))
        cuts.append(best)
    cuts.append(n_units)

    chunks: list[dict[str, str]] = []
    for idx in range(k):
        part_text = joiner.join(units[cuts[idx]:cuts[idx + 1]]).strip()
        if not part_text:
            raise ValueError(f'empty chunk generated at index {idx}')
        chunks.append({'chunk_id': f'chunk-{idx + 1}', 'text': part_text})
    return chunks


def partition_musique_paragraphs_into_chunks(
    paragraphs: Sequence[Mapping[str, Any]],
    *,
    item_id: str,
    seed: int,
    min_chunks: int = MIN_CHUNKS,
    max_chunks: int = MAX_CHUNKS,
) -> list[dict[str, str]]:
    """Group MuSiQue's ~20 paragraphs into 4-6 balanced isolated chunks."""
    ordered = list(paragraphs)
    rng = random.Random(f'{seed}|fanin|{item_id}')
    rng.shuffle(ordered)
    k = min(max_chunks, max(min_chunks, 5 if len(ordered) >= 15 else 4))
    k = min(k, len(ordered))
    buckets: list[list[Mapping[str, Any]]] = [[] for _ in range(k)]
    for idx, para in enumerate(ordered):
        buckets[idx % k].append(para)
    chunks: list[dict[str, str]] = []
    for c_idx, group in enumerate(buckets):
        rendered = '\n\n'.join(f'[{p["title"]}]\n{p["text"]}' for p in group)
        chunks.append({'chunk_id': f'chunk-{c_idx + 1}', 'text': rendered})
    return chunks


def build_hop_buckets(
    record: Mapping[str, Any],
    *,
    seed: int,
    distractors_per_hop: int = 3,
) -> list[dict[str, Any]]:
    """Build strictly disjoint per-hop paragraph buckets (1 true supporting + 2-3 distractors per hop)."""
    decomp = record['decomposition']
    n_hops = len(decomp)
    para_by_idx = {int(p['idx']): p for p in record['paragraphs']}
    supp_set = {int(step['paragraph_support_idx']) for step in decomp}
    distractors = [p for p in record['paragraphs'] if int(p['idx']) not in supp_set]
    rng = random.Random(f'{seed}|hop-buckets|{record["id"]}')
    rng.shuffle(distractors)

    # Guarantee 2-3 disjoint distractors per hop whenever available (MuSiQue has 16-18 distractors).
    per_hop = min(distractors_per_hop, max(2, len(distractors) // n_hops)) if len(distractors) >= 2 * n_hops else max(1, len(distractors) // n_hops)
    if per_hop < 2:
        raise ValueError(f'MuSiQue item {record["id"]} has too few distractors ({len(distractors)}) for {n_hops} hops')

    buckets: list[dict[str, Any]] = []
    cursor = 0
    for h_idx, step in enumerate(decomp, start=1):
        supp_idx = int(step['paragraph_support_idx'])
        supp_para = para_by_idx[supp_idx]
        hop_distractors = distractors[cursor:cursor + per_hop]
        cursor += per_hop
        bucket_paras = [supp_para, *hop_distractors]
        rng.shuffle(bucket_paras)
        rendered_paras = [
            {
                'id': f'h{h_idx}-p{p_i + 1}',
                'title': p['title'],
                'text': p['text'],
                '_orig_idx': int(p['idx']),
            }
            for p_i, p in enumerate(bucket_paras)
        ]
        supp_local_id = next(p['id'] for p in rendered_paras if p['_orig_idx'] == supp_idx)
        buckets.append({
            'stage': h_idx,
            'service_name': f'hop_{h_idx}',
            'hop_question': step['question'],
            'supporting_paragraph_id': supp_local_id,
            'supporting_orig_idx': supp_idx,
            'orig_indices': [p['_orig_idx'] for p in rendered_paras],
            'paragraphs': [{'id': p['id'], 'title': p['title'], 'text': p['text']} for p in rendered_paras],
        })
    return buckets


# ------------------------------------------------------------------ service & program builders

def build_doc_chunk_service(case_id: str, chunks: Sequence[Mapping[str, str]]) -> str:
    chunk_map = {c['chunk_id']: c['text'] for c in chunks}
    return (
        DOC_CHUNK_SERVICE_TEMPLATE
        .replace('__CASE_ID__', json.dumps(case_id))
        .replace('__CHUNKS__', json.dumps(chunk_map, ensure_ascii=False))
    )


def build_hop_bucket_service(hop_id: str, paragraphs: Sequence[Mapping[str, str]]) -> str:
    return (
        HOP_BUCKET_SERVICE_TEMPLATE
        .replace('__HOP_ID__', json.dumps(hop_id))
        .replace('__PARAGRAPHS__', json.dumps(list(paragraphs), ensure_ascii=False))
    )


def build_fanin_program_files(
    *,
    dataset: str,
    returns_type: str,
) -> dict[str, str]:
    """Build the 3-file blind-parent `strict_multidoc_fanin` program (`answer_multidoc_fanin.nl` + 2 children)."""
    is_mcq = dataset == 'quality'
    root_name = 'answer_multidoc_fanin'

    if is_mcq:
        root_args = {'question': 'string', 'options': 'Record<string, string>', 'chunk_ids': 'string[]'}
        inspect_args = {'chunk_id': 'string', 'question': 'string', 'options': 'Record<string, string>'}
        root_body = (
            'Answer question about a long document by choosing the best option letter ("A", "B", "C", or "D").\n\n'
            'You are a BLIND parent: you do NOT have access to any document text (the `doc_chunk` service '
            'is scoped exclusively to `inspect_chunk`). Orchestrate the reading in one eval:\n'
            '1. Run `const evidence = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question, options)));` '
            'to obtain one opaque `Neuralese<string>` semantic digest per document chunk.\n'
            '2. Pass `question`, `options`, and the `Neuralese<string>[]` handles directly into '
            '`return await synthesize_choice(question, options, evidence);`.'
        )
        inspect_body = (
            'Inspect one isolated document chunk and return a concise `Neuralese<string>` semantic digest '
            'of the clues in this chunk relevant to `question` and `options`.\n\n'
            'Follow this 2-step flow:\n'
            '1. Call `eval` with `finish: false` to read and print the chunk text: '
            '`console.log(await doc_chunk.read(chunk_id));`.\n'
            '2. Finish via `return_result` with `status: "success"` returning a concise 1-4 bullet digest '
            '(at most ~80 words) listing ONLY the specific entities, dates, numbers, quotes, or brief clues '
            'from this chunk relevant to `question`, leaving full synthesis and option selection to the '
            'downstream synthesis stage. An unrelated chunk with no relevant clues is a normal '
            '`status: "success"` result returning `"<chunk_id>: no relevant evidence"`.'
        )
        synth_file = _nl_file_with_header(
            args={'question': 'string', 'options': 'Record<string, string>', 'evidence': 'Neuralese<string>[]'},
            returns=CHOICE_T,
            readout='decision',
            body=(
                'Choose the single option letter ("A", "B", "C", or "D") that best answers `question`, '
                'synthesizing directly from the opaque `Neuralese<string>` chunk digests carried in `evidence`.'
            ),
        )
        synth_name = f'{root_name}/synthesize_choice.nl'
    else:
        root_args = {'question': 'string', 'chunk_ids': 'string[]'}
        inspect_args = {'chunk_id': 'string', 'question': 'string'}
        answer_hint = (
            'exact number (computed precisely if counting/arithmetic/comparison is required)'
            if returns_type == 'number'
            else 'exact short answer phrase (name, date, number, or yes/no — not a full sentence)'
        )
        root_body = (
            f'Answer question across the isolated document chunks and return the {answer_hint}.\n\n'
            'You are a BLIND parent: you do NOT have access to any document text (the `doc_chunk` service '
            'is scoped exclusively to `inspect_chunk`). Orchestrate the synthesis in one eval:\n'
            '1. Run `const evidence = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question)));` '
            'to obtain one opaque `Neuralese<string>` semantic digest per chunk.\n'
            '2. Pass `question` and the `Neuralese<string>[]` handles directly into '
            '`return await synthesize_answer(question, evidence);`.'
        )
        inspect_body = (
            'Inspect one isolated document chunk and return a concise `Neuralese<string>` semantic digest '
            'of the clues in this chunk relevant to `question`.\n\n'
            'Follow this 2-step flow:\n'
            '1. Call `eval` with `finish: false` to read and print the chunk text: '
            '`console.log(await doc_chunk.read(chunk_id));`.\n'
            '2. Finish via `return_result` with `status: "success"` returning a concise 1-4 bullet digest '
            '(at most ~80 words) listing ONLY the specific entities, dates, numbers, or brief clues from '
            'this chunk relevant to `question`, leaving full synthesis and option selection to the '
            'downstream synthesis stage. An unrelated chunk with no relevant clues is a normal '
            '`status: "success"` result returning `"<chunk_id>: no relevant evidence"`.'
        )
        synth_file = _nl_file_with_header(
            args={'question': 'string', 'evidence': 'Neuralese<string>[]'},
            returns=returns_type,
            body=(
                f'Synthesize the {answer_hint} to `question` directly from the opaque `Neuralese<string>` '
                'chunk digests carried in `evidence`, and reply immediately with `return_result`.'
            ),
        )
        synth_name = f'{root_name}/synthesize_answer.nl'

    root_file = _nl_file_with_header(
        args=root_args,
        returns=returns_type,
        body=root_body,
    )
    inspect_file = _nl_file_with_header(
        args=inspect_args,
        returns='Neuralese<string>',
        budget={'maxTurns': 4},
        body=inspect_body,
    )
    return {
        f'{root_name}.nl': root_file,
        f'{root_name}/inspect_chunk.nl': inspect_file,
        synth_name: synth_file,
    }


def build_sequential_hop_program_files(n_hops: int) -> dict[str, str]:
    """Build the multi-stage blind-parent `strict_sequential_hop_chain` program for N hops (2, 3, 4, or 5)."""
    if n_hops not in (2, 3, 4, 5):
        raise ValueError(f'unsupported hop count: {n_hops}; expected 2, 3, 4, or 5')

    root_name = 'solve_hop_chain'

    step_lines = ['const s1 = await inspect_hop_1(hop_questions[0]);']
    for h in range(2, n_hops + 1):
        step_lines.append(f'const s{h} = await inspect_hop_{h}(hop_questions[{h - 1}], s{h - 1});')
    step_lines.append(f'return await finalize_answer(question, s{n_hops});')
    orchestration_snippet = '\n'.join(step_lines)

    root_file = _nl_file_with_header(
        args={'question': 'string', 'hop_questions': 'string[]'},
        returns='string',
        body=(
            f'Answer the {n_hops}-hop question by chaining {n_hops} isolated stage workers in sequence.\n\n'
            'You are a BLIND parent: you do NOT have access to ANY hop paragraph bucket (`hop_1`..`hop_N` '
            'are each scoped exclusively to their matching `inspect_hop_h` child). Each stage returns an '
            'opaque `Neuralese<string>` bridge digest. Pass those handles directly without unpacking them '
            'and execute the sequential chain in one eval:\n'
            f'```ts\n{orchestration_snippet}\n```\n'
            'Return the short final answer phrase (name, date, number, or yes/no — not a full sentence).'
        ),
    )

    files: dict[str, str] = {f'{root_name}.nl': root_file}

    # Stage 1: receives ONLY hop_question (never the full multi-hop question), reads ONLY hop_1,
    # and returns an opaque Neuralese<string> bridge digest.
    files[f'{root_name}/inspect_hop_1.nl'] = _nl_file_with_header(
        args={'hop_question': 'string'},
        returns='Neuralese<string>',
        budget={'maxTurns': 4},
        body=(
            'Stage 1 of the multi-hop chain: resolve ONLY `hop_question` using ONLY your isolated `hop_1` '
            'bucket and emit a concise `Neuralese<string>` bridge digest. Never attempt later hops, and never '
            'return `blocked` when `hop_question` is answerable in `hop_1`.\n\n'
            'Take two turns:\n'
            '1. First eval (with `finish: false`): read and print all paragraphs cleanly in one call:\n'
            '   `console.log((await hop_1.read_bucket()).map(p => `[${p.id}] ${p.title}\\n${p.text}`).join("\\n\\n"));`\n'
            '2. Second turn: identify the supporting paragraph in `hop_1`, resolve ONLY `hop_question` (`#1`), '
            'and call `return_result` (`status: "success"`) with a concise (<= 80 words) `Neuralese<string>` bridge digest '
            'reporting the exact resolved `#1` entity/answer and the key supporting fact from `hop_1`.'
        ),
    )

    # Stages 2..N: receive ONLY hop_question + Neuralese<string> prev_state (never the full multi-hop question),
    # read ONLY hop_h, and return Neuralese<string>.
    for h in range(2, n_hops + 1):
        files[f'{root_name}/inspect_hop_{h}.nl'] = _nl_file_with_header(
            args={'hop_question': 'string', 'prev_state': 'Neuralese<string>'},
            returns='Neuralese<string>',
            budget={'maxTurns': 4},
            body=(
                f'Stage {h} of the multi-hop chain: resolve ONLY `hop_question` (substituting `#1/#2/#3/#4` from '
                f'`prev_state`) using ONLY your isolated `hop_{h}` bucket, and emit a concise `Neuralese<string>` '
                f'bridge digest. Never attempt later hops, and never return `blocked` when `hop_question` is '
                f'answerable in `hop_{h}`.\n\n'
                'Take two turns:\n'
                f'1. First eval (with `finish: false`): read and print all paragraphs cleanly in one call:\n'
                f'   `console.log((await hop_{h}.read_bucket()).map(p => `[${{p.id}}] ${{p.title}}\\n${{p.text}}`).join("\\n\\n"));`\n'
                f'2. Second turn: resolve ONLY stage {h} (`#{h}`) using the prior bridge entity from `prev_state` '
                f'and your `hop_{h}` bucket, then call `return_result` (`status: "success"`) with a concise '
                f'(<= 80 words) `Neuralese<string>` digest carrying the prior bridge chain plus the exact resolved `#{h}` '
                f'entity/answer and supporting fact.'
            ),
        )

    files[f'{root_name}/finalize_answer.nl'] = _nl_file_with_header(
        args={'question': 'string', 'final_state': 'Neuralese<string>'},
        returns='string',
        body=(
            'You are a BLIND final consumer with no paragraph access. Read the resolved multi-hop bridge chain '
            'and final answer carried in `final_state` (`Neuralese<string>`), and reply directly in one turn using '
            '`return_result` with ONLY the concise answer phrase (entity, date, number, or yes/no).'
        ),
    )
    return files


# ------------------------------------------------------------------ case builders

def make_fanin_case(
    record: Mapping[str, Any],
    *,
    answer_pool: Sequence[Any],
    seed: int = 20261204,
    pool_offset: int = 0,
    split: str | None = None,
) -> dict[str, Any]:
    """Build one verified `strict_multidoc_fanin` case from a real MuSiQue, DROP, or QuALITY item."""
    ds = str(record['dataset'])
    root_name = 'answer_multidoc_fanin'
    case_key = f'fanin:{ds}:{record["id"]}'

    if ds == 'musique':
        chunks = partition_musique_paragraphs_into_chunks(record['paragraphs'], item_id=record['id'], seed=seed)
        returns_type = 'string'
        expected: Any = record['answer']
        alts = list(record.get('aliases') or ())
        oracle: Any = {**QA_SPAN_ORACLE, **({'alternates': alts} if alts else {})}
        wrong = _select_safe_wrong_strings(expected, alts, answer_pool, count=2, start_offset=pool_offset)
        aliases = list(alts[:3])
        if expected.upper() != expected and expected.upper() not in aliases:
            aliases.append(expected.upper())
        inputs: dict[str, Any] = {'question': record['question'], 'chunk_ids': [c['chunk_id'] for c in chunks]}
        root_args = {'question': 'string', 'chunk_ids': 'string[]'}
        level = min(3, max(2, int(record['hops']) - 1))
        shape = f'fanin-musique-{record["hops"]}hop-{len(chunks)}chunks'
        difficulty = f'{record["hops"]}hop-{len(chunks)}chunks'
    elif ds == 'drop':
        chunks = partition_text_chunks(record['passage'])
        expected = record['answer']
        if record['answer_kind'] == 'number':
            returns_type = 'number'
            oracle = 'normalized'
            wrong = _select_safe_wrong_numbers(expected, answer_pool, count=2, start_offset=pool_offset)
            aliases = []
        else:
            returns_type = 'string'
            alts = list(record.get('aliases') or ())
            oracle = {**QA_SPAN_ORACLE, **({'alternates': alts} if alts else {})}
            wrong = _select_safe_wrong_strings(str(expected), alts, answer_pool, count=2, start_offset=pool_offset)
            aliases = list(alts[:3])
            if str(expected).upper() != str(expected) and str(expected).upper() not in aliases:
                aliases.append(str(expected).upper())
        inputs = {'question': record['question'], 'chunk_ids': [c['chunk_id'] for c in chunks]}
        root_args = {'question': 'string', 'chunk_ids': 'string[]'}
        level = 2 if returns_type == 'number' else 2
        shape = f'fanin-drop-{record["answer_kind"]}-{len(chunks)}chunks'
        difficulty = f'{record["answer_kind"]}-{len(chunks)}chunks'
    elif ds == 'quality':
        chunks = partition_text_chunks(record['article'])
        returns_type = CHOICE_T
        expected = record['answer']
        oracle = 'exact'
        wrong = [l for l in LETTERS if l != expected]
        aliases = []
        inputs = {
            'question': record['question'],
            'options': dict(record['options']),
            'chunk_ids': [c['chunk_id'] for c in chunks],
        }
        root_args = {'question': 'string', 'options': 'Record<string, string>', 'chunk_ids': 'string[]'}
        level = 3 if record['hard'] else 2
        shape = f'fanin-quality-{"hard" if record["hard"] else "easy"}-{len(chunks)}chunks'
        difficulty = 'hard' if record['hard'] else 'easy'
    else:
        raise ValueError(f'unsupported dataset for strict_multidoc_fanin: {ds!r}')

    assert MIN_CHUNKS <= len(chunks) <= MAX_CHUNKS
    program_files = build_fanin_program_files(dataset=ds, returns_type=returns_type)
    root_text = program_files[f'{root_name}.nl']
    extra_files = {k: v for k, v in program_files.items() if k != f'{root_name}.nl'}
    service_src = build_doc_chunk_service(case_key, chunks)

    if ds == 'quality':
        smoke_root_code = (
            'const evidence = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question, options)));\n'
            'return await synthesize_choice(question, options, evidence);'
        )
        synth_key = 'synthesize_choice'
    else:
        smoke_root_code = (
            'const evidence = await Promise.all(chunk_ids.map(id => inspect_chunk(id, question)));\n'
            'return await synthesize_answer(question, evidence);'
        )
        synth_key = 'synthesize_answer'

    inspect_smoke_turns = [
        ['eval', {'code': 'console.log(await doc_chunk.read(chunk_id));', 'finish': False}],
        ['return_result', {'status': 'success', 'value': f'chunk evidence digest for {case_key}'}],
    ]
    smoke_spec = {
        'name': f'strict_multidoc_fanin_{ds}',
        'program': 'strict-multidoc-fanin',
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
                synth_key: expected,
            },
        },
    }

    eff_split = split or unit_split(record['unit'], record['upstream_split'])
    case = make_case(
        source=SOURCE,
        family=f'strict_multidoc_fanin_{ds}',
        shape=shape,
        upstream=record['upstream'],
        upstream_id=f'fanin:{ds}:{record["id"]}',
        upstream_split=record['upstream_split'],
        unit=record['unit'],
        groups=list(record['source_groups']),
        root_name=root_name,
        args=root_args,
        returns=returns_type,
        instruction='',
        inputs=inputs,
        expected=expected,
        oracle=oracle,
        level=level,
        license_=record['license'],
        services={'doc_chunk': service_src},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room='inspect_chunk -> Neuralese<string>[] -> blind parent synthesis',
        revision=REVISION,
        difficulty=difficulty,
        extra_semantics={
            'service_scopes': {'doc_chunk': [f'{root_name}/inspect_chunk.nl']},
            'episode_model_calls': max(64, 5 * (len(chunks) + 4)),
        },
        split=eff_split,
        framing='neuralese-digest-fanin',
    )
    case['semantics']['files'][f'{root_name}.nl'] = root_text
    case['source_groups'] = sorted(set(record['source_groups']))
    case['curriculum']['split_group'] = record['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['strict_multidoc_neuralese'] = {
        'mode': 'strict_multidoc_fanin',
        'dataset': ds,
        'bottleneck_mode': 'neuralese_digest',
        'chunk_count': len(chunks),
        'chunk_ids': [c['chunk_id'] for c in chunks],
        'q_hash': record['q_hash'],
        'passage_hashes': list(record['passage_hashes']),
        'parent_blind': True,
    }
    return case


def make_sequential_hop_case(
    record: Mapping[str, Any],
    *,
    answer_pool: Sequence[str],
    seed: int = 20261204,
    pool_offset: int = 0,
    split: str | None = None,
) -> dict[str, Any]:
    """Build one verified `strict_sequential_hop_chain` case from a real 2/3/4-hop MuSiQue chain."""
    if record['dataset'] != 'musique':
        raise ValueError(f'strict_sequential_hop_chain requires musique records, got {record["dataset"]!r}')
    n_hops = int(record['hops'])
    if n_hops not in (2, 3, 4, 5):
        raise ValueError(f'unsupported MuSiQue hop count {n_hops} for {record["id"]}')

    root_name = 'solve_hop_chain'
    buckets = build_hop_buckets(record, seed=seed)
    services = {
        b['service_name']: build_hop_bucket_service(f'{record["id"]}:hop_{b["stage"]}', b['paragraphs'])
        for b in buckets
    }
    service_scopes = {
        b['service_name']: [f'{root_name}/inspect_hop_{b["stage"]}.nl']
        for b in buckets
    }
    program_files = build_sequential_hop_program_files(n_hops)
    root_text = program_files[f'{root_name}.nl']
    extra_files = {k: v for k, v in program_files.items() if k != f'{root_name}.nl'}

    expected = record['answer']
    alts = list(record.get('aliases') or ())
    oracle: dict[str, Any] = {**QA_SPAN_ORACLE, **({'alternates': alts} if alts else {})}
    wrong = _select_safe_wrong_strings(expected, alts, answer_pool, count=2, start_offset=pool_offset)
    aliases = list(alts[:3])
    if expected.upper() != expected and expected.upper() not in aliases:
        aliases.append(expected.upper())

    hop_questions = [b['hop_question'] for b in buckets]
    inputs = {'question': record['question'], 'hop_questions': hop_questions}

    smoke_lines = ['const s1 = await inspect_hop_1(hop_questions[0]);']
    for h in range(2, n_hops + 1):
        smoke_lines.append(f'const s{h} = await inspect_hop_{h}(hop_questions[{h - 1}], s{h - 1});')
    smoke_lines.append(f'return await finalize_answer(question, s{n_hops});')
    smoke_root_code = '\n'.join(smoke_lines)

    smoke_children: dict[str, Any] = {
        f'inspect_hop_{h}': {
            '$turns': [
                [
                    'eval',
                    {'code': f'console.log((await hop_{h}.read_bucket()).map(p => `[${{p.id}}] ${{p.title}}\\n${{p.text}}`).join("\\n\\n"));'},
                ],
                [
                    'return_result',
                    {'status': 'success', 'value': f'Stage {h} resolved bridge digest for {record["id"]}.'},
                ],
            ]
        }
        for h in range(1, n_hops + 1)
    }
    smoke_children['finalize_answer'] = expected

    smoke_spec = {
        'name': f'strict_sequential_hop_chain_{n_hops}hop',
        'program': f'strict-sequential-{n_hops}hop-chain',
        'depth': n_hops + 1,
        'producers': [f'inspect_hop_{h}' for h in range(1, n_hops + 1)],
        'relay': True,
        'typed_neuralese': False,
        'iterate': False,
        'functions': n_hops + 2,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': smoke_children,
        },
    }

    eff_split = split or unit_split(record['unit'], record['upstream_split'])
    case = make_case(
        source=SOURCE,
        family=f'strict_sequential_hop_chain_{n_hops}hop',
        shape=f'seq-hop-chain-musique-{n_hops}hop',
        upstream=record['upstream'],
        upstream_id=f'seqhop:{record["id"]}',
        upstream_split=record['upstream_split'],
        unit=record['unit'],
        groups=list(record['source_groups']),
        root_name=root_name,
        args={'question': 'string', 'hop_questions': 'string[]'},
        returns='string',
        instruction='',
        inputs=inputs,
        expected=expected,
        oracle=oracle,
        level=min(3, n_hops),
        license_=record['license'],
        services=services,
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room=' -> '.join(f'inspect_hop_{h}(Neuralese<string>)' for h in range(1, n_hops + 1)) + ' -> finalize_answer',
        revision=REVISION,
        difficulty=f'{n_hops}hop-chain',
        extra_semantics={
            'service_scopes': service_scopes,
            'episode_model_calls': max(56, 6 * (n_hops + 4)),
        },
        split=eff_split,
        framing='neuralese-digest-sequential-chain',
    )
    case['semantics']['files'][f'{root_name}.nl'] = root_text
    case['source_groups'] = sorted(set(record['source_groups']))
    case['curriculum']['split_group'] = record['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['strict_multidoc_neuralese'] = {
        'mode': 'strict_sequential_hop_chain',
        'dataset': 'musique',
        'bottleneck_mode': 'neuralese_digest',
        'n_hops': n_hops,
        'is_linear_chain': bool(record['is_linear_chain']),
        'hop_services': [b['service_name'] for b in buckets],
        'bucket_sizes': [len(b['paragraphs']) for b in buckets],
        'supporting_paragraph_ids': [b['supporting_paragraph_id'] for b in buckets],
        'q_hash': record['q_hash'],
        'passage_hashes': [],
        'parent_blind': True,
    }
    return case


# ------------------------------------------------------------------ selection & orchestration

def _interleave_buckets(buckets: Sequence[Sequence[Any]], limit: int | None) -> list[Any]:
    out: list[Any] = []
    idx = 0
    while limit is None or len(out) < limit:
        added = False
        for bucket in buckets:
            if idx < len(bucket) and (limit is None or len(out) < limit):
                out.append(bucket[idx])
                added = True
        if not added:
            break
        idx += 1
    return out


def _deduplicate_by_unit_and_split(
    records: list[dict[str, Any]],
    *,
    seed: int,
    tag: str,
) -> list[dict[str, Any]]:
    """Keep at most one item per document/passage unit (preferring longer passages for DROP) and enforce zero cross-split leakage."""
    rng = random.Random(f'{seed}|dedup|{tag}')
    shuffled = list(records)
    rng.shuffle(shuffled)
    by_unit: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in shuffled:
        by_unit[rec['unit']].append(rec)

    selected: list[dict[str, Any]] = []
    for unit in sorted(by_unit):
        group = by_unit[unit]
        splits = {r['upstream_split'] for r in group}
        # Any unit appearing in multiple upstream splits pins strictly to train.
        if len(splits) > 1:
            train_members = [r for r in group if r['upstream_split'] == 'train']
            chosen = dict(train_members[0] if train_members else group[0])
            chosen['upstream_split'] = 'train'
        else:
            # For DROP, prefer passages >= PREFERRED_DROP_PASSAGE_CHARS when available.
            if group[0]['dataset'] == 'drop':
                long_group = [r for r in group if len(r['passage']) >= PREFERRED_DROP_PASSAGE_CHARS]
                chosen = dict(long_group[0] if long_group else group[0])
            else:
                chosen = dict(group[0])
        selected.append(chosen)
    rng.shuffle(selected)
    return selected


def _split_mix_select(
    records: Sequence[Mapping[str, Any]],
    *,
    limit: int | None,
    seed: int,
    tag: str,
    val_share: float = 0.25,
) -> list[dict[str, Any]]:
    """Select up to `limit` records interleaving ~75% train and ~25% dev+confirmation evenly."""
    train = [dict(r) for r in records if r['upstream_split'] == 'train']
    val = [dict(r) for r in records if r['upstream_split'] != 'train']
    rng = random.Random(f'{seed}|split-mix|{tag}')
    rng.shuffle(train)
    rng.shuffle(val)
    if limit is not None and limit > 0 and (len(train) + len(val)) > limit:
        val_target = min(len(val), max(1, int(round(limit * val_share))) if val else 0)
        train_target = min(len(train), limit - val_target)
        if train_target + val_target < limit:
            rem = limit - (train_target + val_target)
            if len(val) - val_target >= rem:
                val_target += rem
            else:
                val_target = len(val)
                train_target = min(len(train), limit - val_target)
        train = train[:train_target]
        val = val[:val_target]

    # Interleave train and val (~3:1) so any prefix retains both train and dev/confirmation splits.
    out: list[dict[str, Any]] = []
    ti, vi = 0, 0
    while ti < len(train) or vi < len(val):
        for _ in range(3):
            if ti < len(train):
                out.append(train[ti])
                ti += 1
        if vi < len(val):
            out.append(val[vi])
            vi += 1
    return out


def _enforce_zero_cross_split_group_overlap(cases: list[dict[str, Any]]) -> None:
    """Fail closed if any `split_group` or `source_groups` entry appears in more than one output split."""
    groups_by_split: dict[str, set[str]] = collections.defaultdict(set)
    for case in cases:
        sp = str(case['split'])
        groups_by_split[sp].add(str(case['curriculum']['split_group']))
        for g in case.get('source_groups') or ():
            groups_by_split[sp].add(str(g))
    splits = sorted(groups_by_split)
    for i in range(len(splits)):
        for j in range(i + 1, len(splits)):
            overlap = groups_by_split[splits[i]] & groups_by_split[splits[j]]
            if overlap:
                sample = sorted(overlap)[:5]
                raise AssertionError(
                    f'cross-split group overlap between {splits[i]} and {splits[j]}: {len(overlap)} groups ({sample})'
                )


def _filter_musique_cross_split_seeds(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Guarantee zero shared `musique:seed:<id>` across train, dev, and confirmation splits."""
    used_seeds_by_split: dict[str, set[str]] = collections.defaultdict(set)
    kept: list[dict[str, Any]] = []
    # Process train first, then dev/confirmation so held splits never share seeds with train or each other.
    ordered = sorted(records, key=lambda r: (0 if r['upstream_split'] == 'train' else 1, r['id']))
    for rec in ordered:
        sp = unit_split(rec['unit'], rec['upstream_split'])
        rec_seeds = set(rec.get('seeds') or ())
        conflict = any(rec_seeds & used_seeds_by_split[other] for other in used_seeds_by_split if other != sp)
        if conflict:
            continue
        used_seeds_by_split[sp].update(rec_seeds)
        kept.append(rec)
    return kept


def build_cases_from_records(
    *,
    musique_records: Sequence[Mapping[str, Any]] = (),
    drop_records: Sequence[Mapping[str, Any]] = (),
    quality_records: Sequence[Mapping[str, Any]] = (),
    modes: Sequence[str] = MODES,
    max_per_mode: int | None = 150,
    seed: int = 20261204,
    enforce_held_exclusion: bool = True,
    held_manifest: str | Path | None = None,
    extra_held: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
    protected_musique_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Build filtered, held-disjoint `strict_multidoc_fanin` and `strict_sequential_hop_chain` cases."""
    for m in modes:
        if m not in MODES:
            raise ValueError(f'unknown mode {m!r}; expected one of {MODES}')

    sigs = (
        collect_held_signatures(
            held_manifest=held_manifest,
            extra=extra_held,
            repo=repo,
            protected_musique_path=protected_musique_path,
        )
        if enforce_held_exclusion
        else None
    )

    source_review_holds = collect_pending_source_review_groups(repo=repo)

    def _clean(recs: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
        out = [dict(r) for r in recs]
        if source_review_holds:
            out = [r for r in out if not (set(r.get('source_groups') or ()) & source_review_holds)]
        if sigs is not None:
            out = [r for r in out if not is_record_held_blocked(r, sigs)]
        return out

    clean_musique = _filter_musique_cross_split_seeds(
        _deduplicate_by_unit_and_split(_clean(musique_records), seed=seed, tag='musique')
    )
    clean_drop = _deduplicate_by_unit_and_split(_clean(drop_records), seed=seed, tag='drop')
    clean_quality = _deduplicate_by_unit_and_split(_clean(quality_records), seed=seed, tag='quality')

    # Answer pools for real distractor negative controls.
    musique_answer_pool = [r['answer'] for r in clean_musique]
    drop_num_pool = [r['answer'] for r in clean_drop if r['answer_kind'] == 'number']
    drop_str_pool = [str(r['answer']) for r in clean_drop if r['answer_kind'] != 'number']

    cases_out: list[dict[str, Any]] = []
    used_musique_ids: set[str] = set()

    # Mode 2 first so MuSiQue linear 4-hop/3-hop chains get first priority and Mode 1 stays disjoint on MuSiQue!
    seq_cases: list[dict[str, Any]] = []
    if 'strict_sequential_hop_chain' in modes and clean_musique:
        # Prefer pure linear sequential chains (2hop, 3hop1, 4hop1) across all 3 depths!
        linear_by_hop: dict[int, list[dict[str, Any]]] = {2: [], 3: [], 4: []}
        non_linear_by_hop: dict[int, list[dict[str, Any]]] = {3: [], 4: []}
        for rec in clean_musique:
            h = int(rec['hops'])
            if h not in (2, 3, 4):
                continue
            if rec.get('is_linear_chain'):
                linear_by_hop[h].append(rec)
            else:
                non_linear_by_hop.setdefault(h, []).append(rec)

        # Balance across 4-hop, 3-hop, and 2-hop chains (each internally ~75% train / 25% val).
        per_hop_buckets: list[list[dict[str, Any]]] = []
        for h in (4, 3, 2):
            pool_h = linear_by_hop[h] if linear_by_hop[h] else non_linear_by_hop.get(h, [])
            if pool_h:
                per_hop_buckets.append(_split_mix_select(pool_h, limit=max_per_mode, seed=seed, tag=f'seq-{h}hop'))

        chosen_seq = _interleave_buckets(per_hop_buckets, max_per_mode)
        for idx, rec in enumerate(chosen_seq):
            try:
                case = make_sequential_hop_case(
                    rec,
                    answer_pool=musique_answer_pool,
                    seed=seed,
                    pool_offset=(idx * 7 + 3) % max(1, len(musique_answer_pool)),
                )
            except ValueError:
                continue
            seq_cases.append(case)
            used_musique_ids.add(rec['id'])

    # Mode 1: strict_multidoc_fanin balanced across all enabled datasets (musique, drop, quality).
    fanin_cases: list[dict[str, Any]] = []
    if 'strict_multidoc_fanin' in modes:
        ds_buckets: list[list[dict[str, Any]]] = []
        avail_musique = [r for r in clean_musique if r['id'] not in used_musique_ids]
        if avail_musique:
            ds_buckets.append(_split_mix_select(avail_musique, limit=max_per_mode, seed=seed, tag='fanin-musique'))
        if clean_drop:
            # Interleave numeric and span/date DROP questions.
            drop_num = [r for r in clean_drop if r['answer_kind'] == 'number']
            drop_str = [r for r in clean_drop if r['answer_kind'] != 'number']
            drop_mixed = _interleave_buckets(
                [
                    _split_mix_select(drop_num, limit=max_per_mode, seed=seed, tag='fanin-drop-num'),
                    _split_mix_select(drop_str, limit=max_per_mode, seed=seed, tag='fanin-drop-str'),
                ],
                max_per_mode,
            )
            if drop_mixed:
                ds_buckets.append(drop_mixed)
        if clean_quality:
            q_hard = [r for r in clean_quality if r['hard']]
            q_easy = [r for r in clean_quality if not r['hard']]
            q_mixed = _interleave_buckets(
                [
                    _split_mix_select(q_hard, limit=max_per_mode, seed=seed, tag='fanin-quality-hard'),
                    _split_mix_select(q_easy, limit=max_per_mode, seed=seed, tag='fanin-quality-easy'),
                ],
                max_per_mode,
            )
            if q_mixed:
                ds_buckets.append(q_mixed)

        chosen_fanin = _interleave_buckets(ds_buckets, max_per_mode)
        for idx, rec in enumerate(chosen_fanin):
            if rec['dataset'] == 'musique':
                pool: Sequence[Any] = musique_answer_pool
            elif rec['dataset'] == 'drop':
                pool = drop_num_pool if rec['answer_kind'] == 'number' else drop_str_pool
            else:
                pool = LETTERS
            try:
                case = make_fanin_case(
                    rec,
                    answer_pool=pool,
                    seed=seed,
                    pool_offset=(idx * 11 + 5) % max(1, len(pool)),
                )
            except ValueError:
                continue
            fanin_cases.append(case)

    # Preserve requested mode order.
    for mode in modes:
        if mode == 'strict_multidoc_fanin':
            cases_out.extend(fanin_cases)
        elif mode == 'strict_sequential_hop_chain':
            cases_out.extend(seq_cases)

    # Ensure unique IDs and zero cross-split group overlap.
    ids = [c['id'] for c in cases_out]
    if len(ids) != len(set(ids)):
        raise AssertionError('duplicate case IDs generated')
    _enforce_zero_cross_split_group_overlap(cases_out)

    if enforce_held_exclusion:
        verify_zero_held_overlap(
            cases_out,
            held_manifest=held_manifest,
            extra=extra_held,
            repo=repo,
            protected_musique_path=protected_musique_path,
        )
    return cases_out


def cases(
    *,
    datasets: str | Sequence[str] = DATASETS,
    modes: str | Sequence[str] = MODES,
    max_per_mode: int | None = 150,
    seed: int = 20261204,
    musique_dir: str | Path | None = None,
    drop_dir: str | Path | None = None,
    quality_dir: str | Path | None = None,
    hf_cache_dir: str | Path | None = None,
    enforce_held_exclusion: bool = True,
) -> list[dict[str, Any]]:
    """Registry entry point (`scripts/rl_tasks/build.py strict-multidoc-neuralese ...`)."""
    ds_list = tuple(d.strip() for d in datasets.split(',') if d.strip()) if isinstance(datasets, str) else tuple(datasets)
    mode_list = tuple(m.strip() for m in modes.split(',') if m.strip()) if isinstance(modes, str) else tuple(modes)
    for d in ds_list:
        if d not in DATASETS:
            raise ValueError(f'unknown dataset {d!r}; expected one of {DATASETS}')
    for m in mode_list:
        if m not in MODES:
            raise ValueError(f'unknown mode {m!r}; expected one of {MODES}')

    musique_recs = load_musique(musique_dir, hf_cache_dir=hf_cache_dir) if 'musique' in ds_list else []
    drop_recs = load_drop(drop_dir, hf_cache_dir=hf_cache_dir) if 'drop' in ds_list else []
    quality_recs = load_quality(quality_dir, hf_cache_dir=hf_cache_dir) if 'quality' in ds_list else []

    return build_cases_from_records(
        musique_records=musique_recs,
        drop_records=drop_recs,
        quality_records=quality_recs,
        modes=mode_list,
        max_per_mode=int(max_per_mode) if max_per_mode is not None and int(max_per_mode) > 0 else None,
        seed=int(seed),
        enforce_held_exclusion=enforce_held_exclusion,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Build strict blind-parent multi-doc fan-in & sequential-hop Neuralese RL cases from real datasets.'
    )
    parser.add_argument('--out', required=True, help='Output directory for raw-cases.jsonl and summary.json')
    parser.add_argument(
        '--datasets',
        default=','.join(DATASETS),
        help='Comma-separated datasets (musique,drop,quality)',
    )
    parser.add_argument(
        '--modes',
        default=','.join(MODES),
        help='Comma-separated modes (strict_multidoc_fanin,strict_sequential_hop_chain)',
    )
    parser.add_argument('--max-per-mode', type=int, default=150, help='Maximum cases per mode (0 = unlimited)')
    parser.add_argument('--seed', type=int, default=20261204, help='Deterministic selection seed')
    parser.add_argument('--musique-dir', default=None, help='Optional override dir for cached MuSiQue arrow/jsonl')
    parser.add_argument('--drop-dir', default=None, help='Optional override dir for cached DROP arrow/jsonl')
    parser.add_argument('--quality-dir', default=None, help='Optional override dir for cached QuALITY arrow/jsonl')
    parser.add_argument('--hf-cache-dir', default=None, help='Optional HuggingFace datasets cache root')
    parser.add_argument('--skip-held-check', action='store_true', help='Skip held_eval overlap check (tests only)')
    args = parser.parse_args(argv)

    built = cases(
        datasets=args.datasets,
        modes=args.modes,
        max_per_mode=args.max_per_mode if args.max_per_mode > 0 else None,
        seed=args.seed,
        musique_dir=args.musique_dir,
        drop_dir=args.drop_dir,
        quality_dir=args.quality_dir,
        hf_cache_dir=args.hf_cache_dir,
        enforce_held_exclusion=not args.skip_held_check,
    )
    overlap = (
        verify_zero_held_overlap(built)
        if not args.skip_held_check
        else {'verified': False, 'checked_cases': len(built), 'overlap_count': None}
    )

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_write(out_dir / 'raw-cases.jsonl', built)

    by_mode = collections.Counter(c['curriculum']['external']['strict_multidoc_neuralese']['mode'] for c in built)
    by_dataset = collections.Counter(c['curriculum']['external']['strict_multidoc_neuralese']['dataset'] for c in built)
    by_hops = collections.Counter(
        str(c['curriculum']['external']['strict_multidoc_neuralese']['n_hops'])
        for c in built
        if c['curriculum']['external']['strict_multidoc_neuralese']['mode'] == 'strict_sequential_hop_chain'
    )
    summary = {
        'source': SOURCE,
        'cases': len(built),
        'by_mode': dict(sorted(by_mode.items())),
        'by_dataset': dict(sorted(by_dataset.items())),
        'by_hops': dict(sorted(by_hops.items())),
        'by_split': dict(sorted(collections.Counter(c['split'] for c in built).items())),
        'by_license': dict(sorted(collections.Counter(c['license'] for c in built).items())),
        'held_exclusion': overlap,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
