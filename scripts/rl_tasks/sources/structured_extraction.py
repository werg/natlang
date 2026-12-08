"""Real-document structured extraction, triage, and strict blind-parent Neuralese batch tasks.

Directly addresses two core held-out capability gaps with strictly real, permissively-licensed
public document datasets (zero synthetic task worlds, zero procedural generation):

1. `system1_extract`: fast strict typed-schema extraction on real noisy OCR documents
   (CORD-v2 receipts CC-BY-4.0, ICDAR2019-SROIE invoices CC-BY-4.0, FinQA SEC excerpts MIT,
   and NuExtract-style structured JSONL records with explicit per-row permissive licenses).
2. `system1_triage`: two-stage structured extract -> finite `readout: decision` triage chain
   (`"auto_approve" | "manager_review" | "audit_hold"`), with exact programmatic oracles.
3. `strict_neuralese_batch`: multi-document blind-parent Neuralese bottleneck! Raw documents
   live behind a read-only `documents` host service scoped exclusively to
   `reconcile_batch/inspect_document.nl` via `semantics.service_scopes`. Each isolated child
   worker returns ONLY a strict opaque `Neuralese<DocumentAssessment>` handle (`{ doc_id }`
   in default `'strict_handle'` mode, zero vendor/total/prose in visible JSON), and the blind
   parent synthesizes cross-document reconciliation (`highest_spend_doc_id`, `budget_status`,
   `anomaly_flag`) purely through `readout: decision` calls consuming the Neuralese handles.
"""
from __future__ import annotations

import argparse
import ast
import collections
from collections.abc import Iterable, Mapping, Sequence
import copy
import json
import math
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

from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, text_digest, unit_split  # noqa: E402

SOURCE = 'structured_extraction'
UPSTREAM_CORD = 'naver-clova-ix/cord-v2'
UPSTREAM_SROIE = 'jsdnrs/ICDAR2019-SROIE'
UPSTREAM_FINQA = 'czyssrs/FinQA'

PERMISSIVE_LICENSES: frozenset[str] = frozenset({
    'Apache-2.0',
    'MIT',
    'CC-BY-4.0',
    'CC-BY-3.0',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'ISC',
    'PSF-2.0',
    'CC0-1.0',
})

MODES: tuple[str, ...] = ('system1_extract', 'system1_triage', 'strict_neuralese_batch')
BOTTLENECK_MODES: tuple[str, ...] = ('strict_handle', 'structured')
DEFAULT_BOTTLENECK_MODE = 'strict_handle'

PAYMENT_METHODS: tuple[str, ...] = ('cash', 'card', 'emoney', 'unknown')
PAYMENT_METHOD_T = '"cash" | "card" | "emoney" | "unknown"'

TRIAGE_TIERS: tuple[str, ...] = ('auto_approve', 'manager_review', 'audit_hold')
TRIAGE_TIER_T = '"auto_approve" | "manager_review" | "audit_hold"'

BUDGET_STATUSES: tuple[str, ...] = ('within_budget', 'over_budget')
BUDGET_STATUS_T = '"within_budget" | "over_budget"'

ANOMALY_FLAGS: tuple[str, ...] = ('clean', 'duplicate_vendor', 'single_doc_over_cap', 'both')
ANOMALY_FLAG_T = '"clean" | "duplicate_vendor" | "single_doc_over_cap" | "both"'

STRICT_DOC_ASSESSMENT_T = '{ doc_id: string }'
STRUCTURED_DOC_ASSESSMENT_T = '{ doc_id: string; vendor: string; total: number; has_tax: boolean }'

SROIE_EXTRACT_T = '{ doc_id: string; vendor: string; date: string; total: number }'
CORD_EXTRACT_T = (
    '{ doc_id: string; total: number; line_item_count: number; '
    'payment_method: PaymentMethod; has_tax: boolean }'
)
FINQA_EXTRACT_T = '{ doc_id: string; entity: string; fiscal_year: string; value: number }'
TRIAGE_SUMMARY_T = '{ total: number; has_tax: boolean; line_item_count: number }'
TRIAGE_RESULT_T = '{ doc_id: string; total: number; triage_tier: TriageTier }'
BATCH_RESULT_T = (
    '{ batch_id: string; highest_spend_doc_id: DocSlot; '
    'budget_status: BudgetStatus; anomaly_flag: AnomalyFlag }'
)

# Deterministic real-world threshold brackets per dataset currency.
DATASET_TRIAGE_THRESHOLDS: dict[str, tuple[float, float]] = {
    # (manager_review_min, audit_hold_min)
    'sroie': (40.0, 150.0),         # Malaysian Ringgit (MYR)
    'cord_v2': (50000.0, 200000.0), # Indonesian Rupiah (IDR)
    'finqa': (100.0, 1000.0),       # Financial report figures
    'nuextract': (100.0, 1000.0),
}

DOCUMENTS_SERVICE_TEMPLATE = r'''const BATCH_ID: string = __BATCH_ID__;
const DOCUMENTS: Record<string, string> = __DOCUMENTS__;

/** Return all isolated document slot identifiers in this batch in order. */
export function list_documents(): string[] {
  return Object.keys(DOCUMENTS);
}

/** Read the exact raw OCR / document text of one isolated document by doc_id. */
export function read_document(args: { doc_id: string }): string {
  if (!Object.prototype.hasOwnProperty.call(DOCUMENTS, args.doc_id)) {
    throw new Error(`Unknown document ${args.doc_id} in ${BATCH_ID}`);
  }
  return DOCUMENTS[args.doc_id];
}
'''


# ------------------------------------------------------------------ helpers & validation

def validate_permissive_license(license_: str) -> str:
    value = str(license_ or '').strip()
    if value not in PERMISSIVE_LICENSES:
        raise ValueError(
            f'license {value!r} is not in PERMISSIVE_LICENSES ({sorted(PERMISSIVE_LICENSES)}); '
            'only permissively-licensed real datasets are allowed'
        )
    return value


def _validate_bottleneck_mode(bottleneck_mode: str) -> str:
    if bottleneck_mode not in BOTTLENECK_MODES:
        raise ValueError(
            f'unknown bottleneck_mode {bottleneck_mode!r}; expected one of {BOTTLENECK_MODES}'
        )
    return bottleneck_mode


def _nl_file_with_header(
    args: dict[str, str],
    returns: str,
    body: str,
    *,
    types: dict[str, str] | None = None,
    readout: str | None = None,
) -> str:
    """Format a `.nl` file with YAML frontmatter supporting `readout:` and `types:`."""
    base = nl_file(args, returns, body)
    extra_lines: list[str] = []
    if readout:
        extra_lines.append(f'readout: {readout}')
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


def _norm_ws(text: str) -> str:
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def parse_idr_amount(raw: Any) -> int | None:
    """Parse an Indonesian Rupiah integer amount from CORD-v2 OCR strings.

    CORD-v2 receipts format thousands with `,` or `.` (e.g. "54,600", "36.001", "1,591,600",
    "27500", "Rp 45.000", "50,000.00"). Returns None for ambiguous or non-numeric strings.
    """
    if isinstance(raw, bool) or raw is None:
        return None
    if isinstance(raw, int):
        return raw if raw >= 0 else None
    if isinstance(raw, float):
        return int(round(raw)) if math.isfinite(raw) and raw >= 0 and abs(raw - round(raw)) < 1e-6 else None
    text = str(raw).strip()
    if not text:
        return None
    # Strip currency prefix/suffix and spaces.
    cleaned = re.sub(r'(?i)^(rp\.?|idr)\s*', '', text)
    cleaned = re.sub(r'\s+', '', cleaned)
    # Strip trailing .00 or ,00 decimal cents if preceded by >= 3 digits or separator.
    cleaned = re.sub(r'(?<=\d)[.,]00$', '', cleaned)
    # Must be digits with optional 3-digit group separators (`.` or `,`).
    if re.fullmatch(r'\d+', cleaned):
        return int(cleaned)
    if re.fullmatch(r'\d{1,3}(?:[.,]\d{3})+', cleaned):
        return int(re.sub(r'[.,]', '', cleaned))
    return None


def parse_decimal_amount(raw: Any) -> float | None:
    """Parse a standard decimal currency amount (e.g. SROIE MYR/USD: '193.00', '$8.20', '1,234.50')."""
    if isinstance(raw, bool) or raw is None:
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return round(val, 2) if math.isfinite(val) and val > 0 else None
    text = str(raw).strip()
    if not text:
        return None
    cleaned = re.sub(r'(?i)^(rm|myr|usd|sgd|gbp|eur|\$|£|€)\s*', '', text)
    cleaned = re.sub(r'\s+', '', cleaned)
    # Accept standard comma-grouped decimals or plain decimals.
    if re.fullmatch(r'\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?', cleaned):
        val = float(cleaned.replace(',', ''))
        return round(val, 2) if val > 0 else None
    if re.fullmatch(r'\d+(?:\.\d{1,2})?', cleaned):
        val = float(cleaned)
        return round(val, 2) if val > 0 else None
    return None


def _reconstruct_cord_ocr_text(gt: Mapping[str, Any]) -> str:
    """Reconstruct authentic reading-order receipt text from CORD-v2 `valid_line` quads."""
    words_with_pos: list[tuple[int, int, str]] = []
    for line in gt.get('valid_line') or ():
        if not isinstance(line, Mapping):
            continue
        for w in line.get('words') or ():
            if not isinstance(w, Mapping):
                continue
            tok = str(w.get('text') or '').strip()
            if not tok:
                continue
            quad = w.get('quad') or {}
            y = int(quad.get('y1', 0))
            x = int(quad.get('x1', 0))
            words_with_pos.append((y, x, tok))
    if not words_with_pos:
        return ''
    words_with_pos.sort(key=lambda item: (item[0], item[1]))
    # Group words whose vertical y1 coordinates are within 14px into one receipt line.
    lines: list[list[tuple[int, str]]] = []
    last_y: int | None = None
    for y, x, tok in words_with_pos:
        if last_y is None or abs(y - last_y) > 14:
            lines.append([(x, tok)])
            last_y = y
        else:
            lines[-1].append((x, tok))
    rendered = []
    for row in lines:
        row.sort(key=lambda item: item[0])
        rendered.append(' '.join(tok for _, tok in row))
    return '\n'.join(rendered)


def _iter_parquet_rows(path: Path, columns: Sequence[str]) -> list[dict[str, Any]]:
    import pyarrow.parquet as pq

    pf = pq.ParquetFile(path)
    present = [c for c in columns if c in pf.schema_arrow.names]
    return pq.read_table(path, columns=present).to_pylist()


def _resolve_hf_snapshot_parquets(cache_dir: Path) -> list[Path]:
    """Locate parquet files inside an HF hub cache directory or a direct directory."""
    if cache_dir.is_file():
        return [cache_dir]
    direct = sorted(cache_dir.glob('*.parquet'))
    if direct:
        return direct
    data_sub = cache_dir / 'data'
    if data_sub.is_dir():
        found = sorted(data_sub.glob('*.parquet'))
        if found:
            return found
    snaps = cache_dir / 'snapshots'
    if snaps.is_dir():
        for snap in sorted(snaps.iterdir(), reverse=True):
            found = sorted((snap / 'data').glob('*.parquet')) if (snap / 'data').is_dir() else sorted(snap.glob('*.parquet'))
            if found:
                return found
    return []


def default_vision_cache_dir(repo_folder: str) -> Path:
    """Resolve HF vision dataset cache dir via logical `data_hdd` root (no hardcoded machine paths)."""
    return resolve('data_hdd', 'hf-cache-vision', 'hub', repo_folder)


# ------------------------------------------------------------------ real dataset loaders

def parse_cord_v2_row(gt: Mapping[str, Any], *, split_hint: str, row_index: int) -> dict[str, Any] | None:
    """Parse one CORD-v2 `ground_truth` dict into a normalized real-document record."""
    if not isinstance(gt, Mapping):
        return None
    gt_parse = gt.get('gt_parse')
    if not isinstance(gt_parse, Mapping):
        return None
    total_obj = gt_parse.get('total')
    if isinstance(total_obj, list):
        total_obj = total_obj[0] if total_obj and isinstance(total_obj[0], Mapping) else {}
    if not isinstance(total_obj, Mapping):
        return None
    total_val = parse_idr_amount(total_obj.get('total_price'))
    if total_val is None or total_val <= 0:
        return None

    menu_raw = gt_parse.get('menu')
    if isinstance(menu_raw, Mapping):
        menu_items = [menu_raw]
    elif isinstance(menu_raw, list):
        menu_items = [m for m in menu_raw if isinstance(m, Mapping)]
    else:
        menu_items = []
    named_items = [m for m in menu_items if _norm_ws(str(m.get('nm') or ''))]
    if not named_items:
        return None

    # Payment method: unambiguous single payment indicator.
    has_card = bool(total_obj.get('creditcardprice'))
    has_emoney = bool(total_obj.get('emoneyprice'))
    has_cash = bool(total_obj.get('cashprice'))
    active_methods = [
        name for name, flag in (('card', has_card), ('emoney', has_emoney), ('cash', has_cash)) if flag
    ]
    if len(active_methods) > 1:
        # Split-tender receipt; skip so single-label payment_method oracle stays 100% unambiguous.
        return None
    payment_method = active_methods[0] if active_methods else 'unknown'

    sub_total = gt_parse.get('sub_total')
    if isinstance(sub_total, list):
        sub_total = sub_total[0] if sub_total and isinstance(sub_total[0], Mapping) else {}
    has_tax = isinstance(sub_total, Mapping) and bool(sub_total.get('tax_price'))

    raw_text = _reconstruct_cord_ocr_text(gt)
    if not raw_text or len(raw_text) < 20:
        return None

    meta = gt.get('meta') if isinstance(gt.get('meta'), Mapping) else {}
    raw_split = str(meta.get('split') or split_hint or 'train').lower()
    upstream_split = 'validation' if raw_split in ('valid', 'val', 'validation', 'dev') else (
        'test' if raw_split == 'test' else 'train'
    )
    image_id = meta.get('image_id', row_index)
    doc_key = f'{upstream_split}:{image_id}'
    digest = text_digest(_norm_ws(raw_text).lower())[:16]

    # Pick a clean vendor/receipt anchor from the first non-numeric line if available, else item anchor.
    first_line = next((ln.strip() for ln in raw_text.splitlines() if ln.strip()), '')
    vendor = _norm_ws(first_line)[:64] or _norm_ws(str(named_items[0].get('nm')))[:64]

    return {
        'doc_id': f'cord-v2:{doc_key}',
        'dataset': 'cord_v2',
        'upstream': UPSTREAM_CORD,
        'upstream_id': doc_key,
        'upstream_split': upstream_split,
        'license': validate_permissive_license('CC-BY-4.0'),
        'source_groups': sorted({f'cord-v2:{doc_key}', f'cord-v2:sha:{digest}'}),
        'raw_text': raw_text,
        'text_sha256': digest,
        'fields': {
            'vendor': vendor,
            'date': '',
            'total': float(total_val),
            'total_int': int(total_val),
            'currency': 'IDR',
            'line_item_count': len(named_items),
            'payment_method': payment_method,
            'has_tax': bool(has_tax),
        },
    }


def load_cord_v2(
    cache_dir: str | Path | None = None,
    *,
    splits: Sequence[str] = ('train', 'validation', 'test'),
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Load real CORD-v2 receipts from HF parquet cache or offline JSONL fixture."""
    root = Path(cache_dir) if cache_dir is not None else default_vision_cache_dir('datasets--naver-clova-ix--cord-v2')
    wanted = {s.lower() for s in splits}
    records: list[dict[str, Any]] = []

    if root.is_file() and root.suffix == '.jsonl':
        for idx, line in enumerate(root.read_text(encoding='utf-8').splitlines()):
            if not line.strip():
                continue
            row = json.loads(line)
            gt = json.loads(row['ground_truth']) if isinstance(row.get('ground_truth'), str) else row.get('ground_truth', row)
            rec = parse_cord_v2_row(gt, split_hint=str(row.get('split', 'train')), row_index=idx)
            if rec and rec['upstream_split'] in wanted:
                records.append(rec)
                if limit and len(records) >= limit:
                    break
        return _deduplicate_records(records)

    parquets = _resolve_hf_snapshot_parquets(root)
    row_counter = 0
    for pq_path in parquets:
        fname = pq_path.name.lower()
        split_hint = 'validation' if fname.startswith(('val', 'dev')) else ('test' if fname.startswith('test') else 'train')
        if split_hint not in wanted:
            continue
        for row in _iter_parquet_rows(pq_path, ('ground_truth',)):
            raw_gt = row.get('ground_truth')
            gt = json.loads(raw_gt) if isinstance(raw_gt, str) else raw_gt
            rec = parse_cord_v2_row(gt, split_hint=split_hint, row_index=row_counter)
            row_counter += 1
            if rec and rec['upstream_split'] in wanted:
                records.append(rec)
                if limit and len(records) >= limit:
                    return _deduplicate_records(records)
    return _deduplicate_records(records)


def _parse_sroie_words(raw_words: Any) -> list[str]:
    if isinstance(raw_words, list):
        return [str(w).strip() for w in raw_words if str(w).strip()]
    if isinstance(raw_words, str):
        text = raw_words.strip()
        if text.startswith('['):
            try:
                parsed = ast.literal_eval(text)
                if isinstance(parsed, list):
                    return [str(w).strip() for w in parsed if str(w).strip()]
            except (SyntaxError, ValueError):
                pass
        return [ln.strip() for ln in text.splitlines() if ln.strip()]
    return []


def parse_sroie_row(row: Mapping[str, Any], *, split_hint: str) -> dict[str, Any] | None:
    """Parse one ICDAR2019-SROIE row into a normalized real-document record."""
    if not isinstance(row, Mapping):
        return None
    ent = row.get('entities')
    if isinstance(ent, str):
        try:
            ent = json.loads(ent)
        except json.JSONDecodeError:
            return None
    if not isinstance(ent, Mapping):
        return None

    key = _norm_ws(str(row.get('key') or ''))
    vendor = _norm_ws(str(ent.get('company') or ''))
    date_str = _norm_ws(str(ent.get('date') or ''))
    total_val = parse_decimal_amount(ent.get('total'))
    if not key or not vendor or not date_str or total_val is None:
        return None

    words = _parse_sroie_words(row.get('words'))
    raw_text = '\n'.join(words)
    if not raw_text or len(raw_text) < 20:
        return None

    # Require the gold vendor (at least first token) and date string to appear in the OCR text
    # so the extraction task is strictly solvable from the raw OCR text without hallucination.
    text_lower = raw_text.lower()
    if date_str.lower() not in text_lower:
        return None
    if vendor.lower() not in text_lower:
        return None

    has_tax = bool(re.search(r'(?i)\b(gst|tax|sst|vat)\b', raw_text))
    upstream_split = 'test' if split_hint in ('test', 'validation', 'dev') else 'train'
    digest = text_digest(_norm_ws(raw_text).lower())[:16]

    return {
        'doc_id': f'sroie:{key}',
        'dataset': 'sroie',
        'upstream': UPSTREAM_SROIE,
        'upstream_id': key,
        'upstream_split': upstream_split,
        'license': validate_permissive_license('CC-BY-4.0'),
        'source_groups': sorted({f'sroie:{key}', f'sroie:sha:{digest}'}),
        'raw_text': raw_text,
        'text_sha256': digest,
        'fields': {
            'vendor': vendor,
            'date': date_str,
            'address': _norm_ws(str(ent.get('address') or '')),
            'total': total_val,
            'currency': 'MYR',
            'line_item_count': max(1, len(words) // 6),
            'payment_method': 'unknown',
            'has_tax': has_tax,
        },
    }


def load_sroie(
    cache_dir: str | Path | None = None,
    *,
    splits: Sequence[str] = ('train', 'test'),
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Load real ICDAR2019-SROIE invoices from HF parquet cache or offline JSONL fixture."""
    root = Path(cache_dir) if cache_dir is not None else default_vision_cache_dir('datasets--jsdnrs--ICDAR2019-SROIE')
    wanted = {s.lower() for s in splits}
    records: list[dict[str, Any]] = []

    if root.is_file() and root.suffix == '.jsonl':
        for line in root.read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            split_hint = str(row.get('split', 'train')).lower()
            if split_hint not in wanted:
                continue
            rec = parse_sroie_row(row, split_hint=split_hint)
            if rec:
                records.append(rec)
                if limit and len(records) >= limit:
                    break
        return _deduplicate_records(records)

    parquets = _resolve_hf_snapshot_parquets(root)
    for pq_path in parquets:
        fname = pq_path.name.lower()
        split_hint = 'test' if fname.startswith('test') else ('validation' if fname.startswith(('val', 'dev')) else 'train')
        if split_hint not in wanted:
            continue
        for row in _iter_parquet_rows(pq_path, ('key', 'entities', 'words')):
            rec = parse_sroie_row(row, split_hint=split_hint)
            if rec:
                records.append(rec)
                if limit and len(records) >= limit:
                    return _deduplicate_records(records)
    return _deduplicate_records(records)


def load_finqa_records(
    data_dir: str | Path | None = None,
    *,
    splits: Sequence[str] = ('train', 'dev', 'test'),
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Load real FinQA SEC filing excerpts (MIT) preserving `finqa-page:{filename}` custody groups."""
    root = Path(data_dir) if data_dir is not None else resolve('data_nvme', 'external-rl-sources', 'finqa')
    records: list[dict[str, Any]] = []
    for split in splits:
        path = root if root.is_file() else (root / f'{split}.jsonl')
        if not path.exists():
            continue
        for line in path.read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            qa = row.get('qa') or {}
            exe_ans = qa.get('exe_ans')
            if isinstance(exe_ans, bool) or not isinstance(exe_ans, (int, float)) or not math.isfinite(float(exe_ans)):
                continue
            filename = str(row.get('filename') or '').strip()
            rid = str(row.get('id') or '').strip()
            if not filename or not rid:
                continue
            parts = filename.split('/')
            entity = parts[0] if parts else 'UNKNOWN'
            fiscal_year = parts[1] if len(parts) > 1 else 'unknown'
            pre = [str(s).strip() for s in (row.get('pre_text') or ()) if str(s).strip() not in ('', '.')]
            post = [str(s).strip() for s in (row.get('post_text') or ()) if str(s).strip() not in ('', '.')]
            table_lines = [' | '.join(str(c).strip() for c in r) for r in (row.get('table_ori') or ())]
            raw_text = '\n'.join([
                f'Filing: {filename}',
                f'Question: {qa.get("question", "")}',
                *pre,
                '--- TABLE ---',
                *table_lines,
                '--- NOTES ---',
                *post,
            ]).strip()
            digest = text_digest(_norm_ws(raw_text).lower())[:16]
            val = round(float(exe_ans), 4)
            records.append({
                'doc_id': f'finqa:{rid}',
                'dataset': 'finqa',
                'upstream': UPSTREAM_FINQA,
                'upstream_id': rid,
                'upstream_split': 'validation' if split in ('dev', 'test') else 'train',
                'license': validate_permissive_license('MIT'),
                # Exact same page group convention as scripts/rl_tasks/sources/numeric.py for held exclusion.
                'source_groups': sorted({f'finqa-page:{filename}', f'finqa:sha:{digest}'}),
                'raw_text': raw_text,
                'text_sha256': digest,
                'fields': {
                    'vendor': entity,
                    'entity': entity,
                    'fiscal_year': fiscal_year,
                    'date': fiscal_year,
                    'question': str(qa.get('question') or ''),
                    'total': abs(val) if abs(val) > 0 else 1.0,
                    'value': val,
                    'currency': 'USD',
                    'line_item_count': max(1, len(table_lines)),
                    'payment_method': 'unknown',
                    'has_tax': 'tax' in raw_text.lower(),
                },
            })
            if limit and len(records) >= limit:
                return _deduplicate_records(records)
        if root.is_file():
            break
    return _deduplicate_records(records)


def load_structured_jsonl(path: str | Path) -> list[dict[str, Any]]:
    """Load real NuExtract / SEC / structured JSONL records with mandatory permissive per-row license.

    Expected row schema:
      {
        "doc_id": "...",
        "dataset": "nuextract" (or custom name),
        "upstream": "numind/NuExtract-..." (exact upstream source),
        "split": "train" | "validation" | "test",
        "license": "Apache-2.0" | "MIT" | "CC-BY-4.0" | ...,
        "text": "...raw real document text...",
        "fields": { "vendor": "...", "date": "...", "total": 123.45, ... }
      }
    """
    src = Path(path)
    records: list[dict[str, Any]] = []
    for idx, line in enumerate(src.read_text(encoding='utf-8').splitlines()):
        if not line.strip():
            continue
        row = json.loads(line)
        license_ = validate_permissive_license(row.get('license', ''))
        dataset = str(row.get('dataset') or 'nuextract').strip()
        upstream = str(row.get('upstream') or '').strip()
        doc_id = str(row.get('doc_id') or '').strip()
        raw_text = str(row.get('text') or '').strip()
        fields = row.get('fields')
        if not upstream or not doc_id or not raw_text or not isinstance(fields, Mapping) or not fields:
            raise ValueError(f'row {idx} in {src} missing required upstream/doc_id/text/fields')
        split_raw = str(row.get('split') or 'train').lower()
        upstream_split = 'validation' if split_raw in ('val', 'validation', 'dev') else (
            'test' if split_raw == 'test' else 'train'
        )
        digest = text_digest(_norm_ws(raw_text).lower())[:16]
        extra_groups = [str(g) for g in (row.get('source_groups') or ())]
        groups = sorted({f'{dataset}:{doc_id}', f'{dataset}:sha:{digest}', *extra_groups})
        norm_fields = dict(fields)
        if 'total' in norm_fields and isinstance(norm_fields['total'], (int, float)) and not isinstance(norm_fields['total'], bool):
            norm_fields['total'] = round(float(norm_fields['total']), 2)
        records.append({
            'doc_id': f'{dataset}:{doc_id}' if ':' not in doc_id else doc_id,
            'dataset': dataset,
            'upstream': upstream,
            'upstream_id': doc_id,
            'upstream_split': upstream_split,
            'license': license_,
            'source_groups': groups,
            'raw_text': raw_text,
            'text_sha256': digest,
            'fields': norm_fields,
        })
    return _deduplicate_records(records)


def _deduplicate_records(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Deduplicate identical normalized OCR texts; cross-split duplicates pin strictly to train."""
    by_digest: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in records:
        by_digest[f'{rec["dataset"]}|{rec["text_sha256"]}'].append(rec)
    out: list[dict[str, Any]] = []
    for key in sorted(by_digest):
        group = by_digest[key]
        canonical = copy.deepcopy(group[0])
        splits = {r['upstream_split'] for r in group}
        if len(splits) > 1:
            canonical['upstream_split'] = 'train'
        all_groups: set[str] = set()
        for r in group:
            all_groups.update(r['source_groups'])
        canonical['source_groups'] = sorted(all_groups)
        out.append(canonical)
    out.sort(key=lambda r: (r['dataset'], r['doc_id']))
    return out


# ------------------------------------------------------------------ deterministic triage & batch oracles

def evaluate_triage_tier(
    total: float,
    *,
    has_tax: bool,
    manager_min: float,
    audit_min: float,
) -> str:
    """Exact deterministic triage policy from extracted total & tax flag."""
    if total >= audit_min or (has_tax and total >= manager_min * 1.5):
        return 'audit_hold'
    if total >= manager_min:
        return 'manager_review'
    return 'auto_approve'


def evaluate_batch_reconciliation(
    slot_records: Sequence[tuple[str, Mapping[str, Any]]],
    *,
    budget_limit: float,
    single_doc_cap: float,
) -> dict[str, str]:
    """Exact deterministic multi-document reconciliation oracle."""
    totals = [(slot_id, float(rec['fields']['total'])) for slot_id, rec in slot_records]
    highest_slot = max(totals, key=lambda item: item[1])[0]
    batch_total = sum(val for _, val in totals)
    budget_status = 'over_budget' if batch_total > budget_limit else 'within_budget'

    vendors = [_norm_ws(str(rec['fields'].get('vendor') or '')).lower() for _, rec in slot_records]
    non_empty_vendors = [v for v in vendors if v]
    has_dup_vendor = len(non_empty_vendors) != len(set(non_empty_vendors))
    has_over_cap = any(val > single_doc_cap for _, val in totals)

    if has_dup_vendor and has_over_cap:
        anomaly_flag = 'both'
    elif has_dup_vendor:
        anomaly_flag = 'duplicate_vendor'
    elif has_over_cap:
        anomaly_flag = 'single_doc_over_cap'
    else:
        anomaly_flag = 'clean'

    return {
        'highest_spend_doc_id': highest_slot,
        'budget_status': budget_status,
        'anomaly_flag': anomaly_flag,
    }


# ------------------------------------------------------------------ program builders

def build_extract_case(record: Mapping[str, Any], *, split: str | None = None) -> dict[str, Any]:
    """Build a `system1_extract` `natlang.program/2` case from one real document record."""
    ds = record['dataset']
    doc_id = record['doc_id']
    fields = record['fields']

    if ds == 'sroie':
        expected = {
            'doc_id': doc_id,
            'vendor': fields['vendor'],
            'date': fields['date'],
            'total': round(float(fields['total']), 2),
        }
        root_types = {'ExtractedInvoice': SROIE_EXTRACT_T}
        root_text = _nl_file_with_header(
            args={'doc_id': 'string', 'document_text': 'string'},
            returns='ExtractedInvoice',
            types=root_types,
            body=(
                'Extract the exact structured invoice fields from the raw OCR receipt text in document_text.\n\n'
                'Return a strict JSON object `{ doc_id, vendor, date, total }` where:\n'
                '- `doc_id` equals the input `doc_id`,\n'
                '- `vendor` is the exact company/merchant name printed on the receipt,\n'
                '- `date` is the exact receipt date string as printed (date only, without time),\n'
                '- `total` is the final numeric total amount paid (number, rounded to 2 decimal places).'
            ),
        )
        extra_files: dict[str, str] = {}
        wrong = [
            {**expected, 'total': round(expected['total'] + 10.0, 2)},
            {**expected, 'vendor': 'UNRELATED TRADING SDN BHD'},
            {**expected, 'date': '01/01/1999'},
        ]
        aliases = [{'total': expected['total'], 'date': expected['date'], 'vendor': expected['vendor'], 'doc_id': doc_id}]
        smoke_spec = {
            'name': 'system1_extract_sroie',
            'program': 'extract-document',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['return_result', {'status': 'success', 'value': expected}]],
                'children': {},
            },
        }
        level = 1

    elif ds == 'cord_v2':
        expected = {
            'doc_id': doc_id,
            'total': int(fields['total_int']),
            'line_item_count': int(fields['line_item_count']),
            'payment_method': str(fields['payment_method']),
            'has_tax': bool(fields['has_tax']),
        }
        root_types = {
            'PaymentMethod': PAYMENT_METHOD_T,
            'ExtractedReceipt': CORD_EXTRACT_T,
        }
        root_text = _nl_file_with_header(
            args={'doc_id': 'string', 'document_text': 'string'},
            returns='ExtractedReceipt',
            types=root_types,
            body=(
                'Extract the exact structured receipt fields from the raw OCR text in document_text.\n\n'
                '1. Classify the payment method using `const payment_method = (await decide(classify_payment_method, document_text)).value;`.\n'
                '2. Extract `total` (integer total amount paid in receipt currency units), `line_item_count` '
                '(exact number of menu line items), and `has_tax` (true if a tax line appears, else false).\n'
                '3. Return `{ doc_id, total, line_item_count, payment_method, has_tax }`.'
            ),
        )
        child_payment = _nl_file_with_header(
            args={'document_text': 'string'},
            returns=PAYMENT_METHOD_T,
            readout='decision',
            body=(
                'Decide how this receipt was paid from document_text:\n'
                '- "cash" if a cash payment line is printed,\n'
                '- "card" if a credit/debit card payment line is printed,\n'
                '- "emoney" if an e-money / digital wallet payment line is printed,\n'
                '- "unknown" if no payment tender is specified.'
            ),
        )
        extra_files = {'extract_document/classify_payment_method.nl': child_payment}
        alt_payment = next(p for p in PAYMENT_METHODS if p != expected['payment_method'])
        wrong = [
            {**expected, 'total': expected['total'] + 5000},
            {**expected, 'line_item_count': expected['line_item_count'] + 1},
            {**expected, 'payment_method': alt_payment},
            {**expected, 'has_tax': not expected['has_tax']},
        ]
        aliases = [{
            'has_tax': expected['has_tax'],
            'payment_method': expected['payment_method'],
            'line_item_count': expected['line_item_count'],
            'total': expected['total'],
            'doc_id': doc_id,
        }]
        smoke_code = (
            'const payment_method = (await decide(classify_payment_method, document_text)).value;\n'
            f'return {{ doc_id, total: {json.dumps(expected["total"])}, '
            f'line_item_count: {json.dumps(expected["line_item_count"])}, '
            f'payment_method, has_tax: {json.dumps(expected["has_tax"])} }};'
        )
        smoke_spec = {
            'name': 'system1_extract_cord_v2',
            'program': 'extract-document',
            'depth': 2,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 2,
            'smoke': {
                'root': [['eval', {'code': smoke_code, 'finish': True}]],
                'children': {'classify_payment_method': expected['payment_method']},
            },
        }
        level = 2

    elif ds == 'finqa':
        expected = {
            'doc_id': doc_id,
            'entity': str(fields['entity']),
            'fiscal_year': str(fields['fiscal_year']),
            'value': round(float(fields['value']), 4),
        }
        root_types = {'FinQAExtract': FINQA_EXTRACT_T}
        root_text = _nl_file_with_header(
            args={'doc_id': 'string', 'document_text': 'string'},
            returns='FinQAExtract',
            types=root_types,
            body=(
                'Read the SEC filing table and text excerpt in document_text and extract `{ doc_id, entity, fiscal_year, value }`.\n'
                'Compute `value` in eval from the report figures to answer the embedded Question (rounded to 4 decimal places).'
            ),
        )
        extra_files = {}
        wrong = [
            {**expected, 'value': round(expected['value'] + 17.25, 4)},
            {**expected, 'entity': 'WRONG_TICKER'},
        ]
        aliases = [{'value': expected['value'], 'fiscal_year': expected['fiscal_year'], 'entity': expected['entity'], 'doc_id': doc_id}]
        smoke_spec = {
            'name': 'system1_extract_finqa',
            'program': 'extract-document',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['return_result', {'status': 'success', 'value': expected}]],
                'children': {},
            },
        }
        level = 2

    else:
        # Generic NuExtract / real JSONL structured record.
        expected = {'doc_id': doc_id, **{k: fields[k] for k in sorted(fields)}}
        type_parts = ['doc_id: string']
        for k in sorted(fields):
            v = fields[k]
            if isinstance(v, bool):
                ts_t = 'boolean'
            elif isinstance(v, (int, float)):
                ts_t = 'number'
            elif isinstance(v, list):
                ts_t = 'string[]'
            else:
                ts_t = 'string'
            type_parts.append(f'{k}: {ts_t}')
        record_type = '{ ' + '; '.join(type_parts) + ' }'
        root_types = {'ExtractedRecord': record_type}
        root_text = _nl_file_with_header(
            args={'doc_id': 'string', 'document_text': 'string'},
            returns='ExtractedRecord',
            types=root_types,
            body=(
                'Extract the exact structured schema fields defined by ExtractedRecord from document_text.\n'
                'Return a JSON object containing `doc_id` and every declared schema field with exact values from the document.'
            ),
        )
        extra_files = {}
        wrong = []
        for k in sorted(fields):
            v = fields[k]
            if isinstance(v, bool):
                wrong.append({**expected, k: not v})
            elif isinstance(v, (int, float)):
                wrong.append({**expected, k: round(float(v) + 13.0, 2)})
            elif isinstance(v, str):
                wrong.append({**expected, k: v + ' [WRONG]'})
            if len(wrong) >= 2:
                break
        if not wrong:
            wrong.append({**expected, 'doc_id': doc_id + ':wrong'})
        aliases = [{k: expected[k] for k in reversed(list(expected))}]
        smoke_spec = {
            'name': f'system1_extract_{ds}',
            'program': 'extract-document',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['return_result', {'status': 'success', 'value': expected}]],
                'children': {},
            },
        }
        level = 1

    eff_split = split or unit_split(f'{ds}:{record["upstream_id"]}', record['upstream_split'])
    case = make_case(
        source=SOURCE,
        family=f'system1_extract_{ds}',
        shape=f'system1-extract-{ds}',
        upstream=record['upstream'],
        upstream_id=f'extract:{record["upstream_id"]}',
        upstream_split=record['upstream_split'],
        unit=f'{ds}:{record["upstream_id"]}',
        groups=list(record['source_groups']),
        root_name='extract_document',
        args={'doc_id': 'string', 'document_text': 'string'},
        returns=next(iter(reversed(list(root_types.keys())))),
        instruction='',
        inputs={'doc_id': doc_id, 'document_text': record['raw_text']},
        expected=expected,
        oracle='exact',
        level=level,
        license_=record['license'],
        extra_files=extra_files,
        slice_='inline_placement',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        split=eff_split,
        framing='plain',
    )
    case['semantics']['files']['extract_document.nl'] = root_text
    case['source_groups'] = list(record['source_groups'])
    case['curriculum']['split_group'] = record['source_groups'][0]
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['structured_extraction'] = {
        'mode': 'system1_extract',
        'dataset': ds,
        'doc_id': doc_id,
        'license': record['license'],
    }
    return case


def build_triage_case(record: Mapping[str, Any], *, split: str | None = None) -> dict[str, Any]:
    """Build a `system1_triage` extract -> `readout: decision` chain case."""
    ds = record['dataset']
    doc_id = record['doc_id']
    fields = record['fields']
    total = round(float(fields['total']), 2)
    if ds == 'cord_v2':
        total = int(fields['total_int'])
    has_tax = bool(fields.get('has_tax', False))
    line_item_count = int(fields.get('line_item_count', 1))
    manager_min, audit_min = DATASET_TRIAGE_THRESHOLDS.get(ds, (100.0, 1000.0))
    tier = evaluate_triage_tier(float(total), has_tax=has_tax, manager_min=manager_min, audit_min=audit_min)

    expected = {
        'doc_id': doc_id,
        'total': total,
        'triage_tier': tier,
    }
    policy = {
        'manager_review_min': manager_min,
        'audit_hold_min': audit_min,
        'tax_audit_min': round(manager_min * 1.5, 2),
    }

    root_types = {
        'TriageTier': TRIAGE_TIER_T,
        'TriageSummary': TRIAGE_SUMMARY_T,
        'TriagePolicy': '{ manager_review_min: number; audit_hold_min: number; tax_audit_min: number }',
        'TriageResult': TRIAGE_RESULT_T,
    }
    root_text = _nl_file_with_header(
        args={'doc_id': 'string', 'document_text': 'string', 'policy': 'TriagePolicy'},
        returns='TriageResult',
        types=root_types,
        body=(
            'Triage the receipt/invoice in document_text using a two-step structured decision chain:\n'
            '1. Extract structured fields with `const summary = await extract_summary(document_text);`.\n'
            '2. Decide the triage tier with `const triage_tier = (await decide(classify_triage, summary, policy)).value;`.\n'
            '3. Return `{ doc_id, total: summary.total, triage_tier }`.'
        ),
    )
    extract_summary_nl = _nl_file_with_header(
        args={'document_text': 'string'},
        returns='TriageSummary',
        types={'TriageSummary': TRIAGE_SUMMARY_T},
        body=(
            'Extract `{ total, has_tax, line_item_count }` from the raw OCR document_text:\n'
            '- `total`: exact final total amount paid as a number,\n'
            '- `has_tax`: true if any tax/GST/SST/VAT line is present, else false,\n'
            '- `line_item_count`: integer count of line items.'
        ),
    )
    classify_triage_nl = _nl_file_with_header(
        args={'summary': 'TriageSummary', 'policy': 'TriagePolicy'},
        returns=TRIAGE_TIER_T,
        types={
            'TriageSummary': TRIAGE_SUMMARY_T,
            'TriagePolicy': '{ manager_review_min: number; audit_hold_min: number; tax_audit_min: number }',
        },
        readout='decision',
        body=(
            'Apply the expense triage policy to summary:\n'
            '- Return "audit_hold" if summary.total >= policy.audit_hold_min '
            'OR (summary.has_tax is true AND summary.total >= policy.tax_audit_min).\n'
            '- Otherwise return "manager_review" if summary.total >= policy.manager_review_min.\n'
            '- Otherwise return "auto_approve".'
        ),
    )

    alt_tiers = [t for t in TRIAGE_TIERS if t != tier]
    wrong = [
        {**expected, 'triage_tier': alt_tiers[0]},
        {**expected, 'triage_tier': alt_tiers[1]},
        {**expected, 'total': (total + 5000 if isinstance(total, int) else round(total + 25.0, 2))},
    ]
    aliases = [{'triage_tier': tier, 'total': total, 'doc_id': doc_id}]

    smoke_root_code = (
        'const summary = await extract_summary(document_text);\n'
        'const triage_tier = (await decide(classify_triage, summary, policy)).value;\n'
        'return { doc_id, total: summary.total, triage_tier };'
    )
    smoke_spec = {
        'name': f'system1_triage_{ds}',
        'program': 'triage-document',
        'depth': 2,
        'producers': [],
        'relay': False,
        'typed_neuralese': False,
        'iterate': False,
        'functions': 3,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'extract_summary': {'total': total, 'has_tax': has_tax, 'line_item_count': line_item_count},
                'classify_triage': tier,
            },
        },
    }

    eff_split = split or unit_split(f'{ds}:{record["upstream_id"]}', record['upstream_split'])
    case = make_case(
        source=SOURCE,
        family=f'system1_triage_{ds}',
        shape=f'system1-triage-{ds}',
        upstream=record['upstream'],
        upstream_id=f'triage:{record["upstream_id"]}',
        upstream_split=record['upstream_split'],
        unit=f'{ds}:{record["upstream_id"]}',
        groups=list(record['source_groups']),
        root_name='triage_document',
        args={'doc_id': 'string', 'document_text': 'string', 'policy': 'TriagePolicy'},
        returns='TriageResult',
        instruction='',
        inputs={'doc_id': doc_id, 'document_text': record['raw_text'], 'policy': policy},
        expected=expected,
        oracle='exact',
        level=2,
        license_=record['license'],
        extra_files={
            'triage_document/extract_summary.nl': extract_summary_nl,
            'triage_document/classify_triage.nl': classify_triage_nl,
        },
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        split=eff_split,
        framing='plain',
    )
    case['semantics']['files']['triage_document.nl'] = root_text
    case['source_groups'] = list(record['source_groups'])
    case['curriculum']['split_group'] = record['source_groups'][0]
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['structured_extraction'] = {
        'mode': 'system1_triage',
        'dataset': ds,
        'doc_id': doc_id,
        'license': record['license'],
        'policy': policy,
    }
    return case


def build_documents_service(batch_id: str, slot_records: Sequence[tuple[str, Mapping[str, Any]]]) -> str:
    """Build the read-only `documents` TypeScript host service for one isolated multi-doc batch."""
    doc_map = {slot_id: rec['raw_text'] for slot_id, rec in slot_records}
    return (
        DOCUMENTS_SERVICE_TEMPLATE
        .replace('__BATCH_ID__', json.dumps(batch_id))
        .replace('__DOCUMENTS__', json.dumps(doc_map, ensure_ascii=False))
    )


def build_batch_program_files(
    slot_ids: Sequence[str],
    *,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build the 5-file blind-parent Neuralese batch reconciliation program."""
    _validate_bottleneck_mode(bottleneck_mode)
    strict = bottleneck_mode == 'strict_handle'
    doc_slot_t = ' | '.join(json.dumps(s) for s in slot_ids)
    assessment_t = STRICT_DOC_ASSESSMENT_T if strict else STRUCTURED_DOC_ASSESSMENT_T

    shared_types = {
        'DocSlot': doc_slot_t,
        'BudgetStatus': BUDGET_STATUS_T,
        'AnomalyFlag': ANOMALY_FLAG_T,
        'DocumentAssessment': assessment_t,
        'BatchResult': BATCH_RESULT_T,
    }

    reconcile_batch = _nl_file_with_header(
        args={
            'batch_id': 'string',
            'doc_ids': 'string[]',
            'budget_limit': 'number',
            'single_doc_cap': 'number',
        },
        returns='BatchResult',
        types=shared_types,
        body=(
            'Reconcile the batch of isolated expense documents identified by doc_ids.\n\n'
            'You are a BLIND parent: you do NOT have access to raw document text (the `documents` service '
            'is strictly scoped to `inspect_document`). Orchestrate the reconciliation in one eval:\n'
            '1. Run `const assessments = await Promise.all(doc_ids.map(id => inspect_document(id)));` '
            'to obtain one private `Neuralese<DocumentAssessment>` handle per document.\n'
            '2. Call `const highest_spend_doc_id = (await decide(find_highest_spend, assessments)).value;` '
            'passing ONLY `assessments`.\n'
            '3. Call `const budget_status = (await decide(check_budget_status, assessments, budget_limit)).value;`.\n'
            '4. Call `const anomaly_flag = (await decide(flag_anomaly, assessments, single_doc_cap)).value;`.\n'
            '5. Return `{ batch_id, highest_spend_doc_id, budget_status, anomaly_flag }`.'
        ),
    )

    if strict:
        inspect_body = (
            'Inspect one isolated document and encode its vendor, date, total amount, line items, and tax details '
            'into the returned private `Neuralese<DocumentAssessment>` state.\n\n'
            '1. Read the raw document text using `await documents.read_document({ doc_id })`.\n'
            '2. Return ONLY the opaque handle `{ doc_id }`.'
        )
    else:
        inspect_body = (
            'Inspect one isolated document and return its structured assessment.\n\n'
            '1. Read the raw document text using `await documents.read_document({ doc_id })`.\n'
            '2. Extract `vendor`, `total` (number), and `has_tax` (boolean).\n'
            '3. Return `{ doc_id, vendor, total, has_tax }`.'
        )

    inspect_document = _nl_file_with_header(
        args={'doc_id': 'string'},
        returns='Neuralese<DocumentAssessment>',
        types={'DocumentAssessment': assessment_t},
        body=inspect_body,
    )

    find_highest_spend = _nl_file_with_header(
        args={'assessments': 'Neuralese<DocumentAssessment>[]'},
        returns=doc_slot_t,
        types={'DocumentAssessment': assessment_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<DocumentAssessment>` handles in assessments, decide which document slot '
            'has the strictly highest total spend.'
        ),
    )

    check_budget_status = _nl_file_with_header(
        args={'assessments': 'Neuralese<DocumentAssessment>[]', 'budget_limit': 'number'},
        returns=BUDGET_STATUS_T,
        types={'DocumentAssessment': assessment_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<DocumentAssessment>` handles in assessments, decide whether the combined '
            'total spend across all documents in the batch exceeds budget_limit ("over_budget") or stays at or '
            'below budget_limit ("within_budget").'
        ),
    )

    flag_anomaly = _nl_file_with_header(
        args={'assessments': 'Neuralese<DocumentAssessment>[]', 'single_doc_cap': 'number'},
        returns=ANOMALY_FLAG_T,
        types={'DocumentAssessment': assessment_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<DocumentAssessment>` handles in assessments, check two batch anomalies:\n'
            '- duplicate vendor: two or more documents in the batch come from the same merchant/vendor;\n'
            '- single document over cap: at least one document has total > single_doc_cap.\n'
            'Return "both", "duplicate_vendor", "single_doc_over_cap", or "clean".'
        ),
    )

    return {
        'reconcile_batch.nl': reconcile_batch,
        'reconcile_batch/inspect_document.nl': inspect_document,
        'reconcile_batch/find_highest_spend.nl': find_highest_spend,
        'reconcile_batch/check_budget_status.nl': check_budget_status,
        'reconcile_batch/flag_anomaly.nl': flag_anomaly,
    }


def build_strict_neuralese_batch_case(
    records: Sequence[Mapping[str, Any]],
    *,
    batch_index: int,
    split: str,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    rng: random.Random | None = None,
) -> dict[str, Any] | None:
    """Build one `strict_neuralese_batch` blind-parent case from 3-5 real documents in one split."""
    _validate_bottleneck_mode(bottleneck_mode)
    if len(records) < 3:
        return None
    # Verify strictly unique highest total so argmax oracle has zero tie ambiguity.
    totals = sorted((float(r['fields']['total']) for r in records), reverse=True)
    if totals[0] <= totals[1]:
        return None

    ds = records[0]['dataset']
    licenses = sorted({validate_permissive_license(r['license']) for r in records})
    license_label = licenses[0] if len(licenses) == 1 else ' AND '.join(licenses)
    slot_records = [(f'doc-{i + 1}', rec) for i, rec in enumerate(records)]
    slot_ids = [s for s, _ in slot_records]

    batch_total = sum(float(rec['fields']['total']) for _, rec in slot_records)
    max_total = totals[0]
    second_total = totals[1]
    local_rng = rng or random.Random(f'batch:{ds}:{batch_index}')

    # Choose clean realistic budget_limit (50% within / 50% over) and single_doc_cap with clear margin.
    if batch_index % 2 == 0:
        budget_limit = round(batch_total * 0.85, 2)
    else:
        budget_limit = round(batch_total * 1.15, 2)
    if batch_index % 3 == 0:
        single_doc_cap = round((max_total + second_total) / 2.0, 2)
    else:
        single_doc_cap = round(max_total * 1.25, 2)
    if ds == 'cord_v2':
        budget_limit = float(int(round(budget_limit)))
        single_doc_cap = float(int(round(single_doc_cap)))

    reconciled = evaluate_batch_reconciliation(
        slot_records,
        budget_limit=budget_limit,
        single_doc_cap=single_doc_cap,
    )
    batch_key = '|'.join(r['doc_id'] for _, r in slot_records)
    batch_id = f'batch-{ds}-{text_digest(batch_key)[:10]}'
    expected = {
        'batch_id': batch_id,
        **reconciled,
    }

    program_files = build_batch_program_files(slot_ids, bottleneck_mode=bottleneck_mode)
    root_text = program_files['reconcile_batch.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'reconcile_batch.nl'}
    docs_service = build_documents_service(batch_id, slot_records)

    other_slot = next(s for s in slot_ids if s != expected['highest_spend_doc_id'])
    other_budget = next(b for b in BUDGET_STATUSES if b != expected['budget_status'])
    other_anomaly = next(a for a in ANOMALY_FLAGS if a != expected['anomaly_flag'])
    wrong = [
        {**expected, 'highest_spend_doc_id': other_slot},
        {**expected, 'budget_status': other_budget},
        {**expected, 'anomaly_flag': other_anomaly},
    ]
    aliases = [{
        'anomaly_flag': expected['anomaly_flag'],
        'budget_status': expected['budget_status'],
        'highest_spend_doc_id': expected['highest_spend_doc_id'],
        'batch_id': batch_id,
    }]

    smoke_root_code = (
        'const assessments = await Promise.all(doc_ids.map(id => inspect_document(id)));\n'
        'const highest_spend_doc_id = (await decide(find_highest_spend, assessments)).value;\n'
        'const budget_status = (await decide(check_budget_status, assessments, budget_limit)).value;\n'
        'const anomaly_flag = (await decide(flag_anomaly, assessments, single_doc_cap)).value;\n'
        'return { batch_id, highest_spend_doc_id, budget_status, anomaly_flag };'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const _raw = await documents.read_document({ doc_id });\n'
            'if (!_raw) throw new Error("empty document");\n'
            'return { doc_id };'
        )
    else:
        slot_values = {
            slot_id: {
                'doc_id': slot_id,
                'vendor': str(rec['fields'].get('vendor', '')),
                'total': float(rec['fields']['total']),
                'has_tax': bool(rec['fields'].get('has_tax', False)),
            }
            for slot_id, rec in slot_records
        }
        inspect_code = (
            'const _raw = await documents.read_document({ doc_id });\n'
            'if (!_raw) throw new Error("empty document");\n'
            f'const TABLE: Record<string, {STRUCTURED_DOC_ASSESSMENT_T}> = {json.dumps(slot_values, ensure_ascii=False)};\n'
            'return TABLE[doc_id];'
        )

    smoke_spec = {
        'name': f'strict_neuralese_batch_{ds}',
        'program': 'reconcile-batch',
        'depth': 2,
        'producers': ['inspect_document'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 5,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'inspect_document': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'find_highest_spend': expected['highest_spend_doc_id'],
                'check_budget_status': expected['budget_status'],
                'flag_anomaly': expected['anomaly_flag'],
            },
        },
    }

    all_groups = sorted({g for _, rec in slot_records for g in rec['source_groups']} | {f'batch:{batch_id}'})
    upstream_set = sorted({rec['upstream'] for _, rec in slot_records})
    case_split = 'confirmation' if split in ('confirm', 'confirmation', 'test') else split
    episode_budget = max(32, 2 * (2 + len(slot_ids) * 2 + 3))

    case = make_case(
        source=SOURCE,
        family=f'strict_neuralese_batch_{ds}',
        shape=f'strict-neuralese-batch-{ds}-k{len(slot_ids)}',
        upstream=','.join(upstream_set),
        upstream_id=batch_id,
        upstream_split=records[0]['upstream_split'],
        unit=batch_id,
        groups=all_groups,
        root_name='reconcile_batch',
        args={
            'batch_id': 'string',
            'doc_ids': 'string[]',
            'budget_limit': 'number',
            'single_doc_cap': 'number',
        },
        returns='BatchResult',
        instruction='',
        inputs={
            'batch_id': batch_id,
            'doc_ids': slot_ids,
            'budget_limit': budget_limit,
            'single_doc_cap': single_doc_cap,
        },
        expected=expected,
        oracle='exact',
        level=3,
        license_=license_label,
        services={'documents': docs_service},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room='inspect_document -> Neuralese<DocumentAssessment>[] -> blind reconciliation decisions',
        difficulty=f'docs-{len(slot_ids)}',
        extra_semantics={
            'service_scopes': {'documents': ['reconcile_batch/inspect_document.nl']},
            'episode_model_calls': episode_budget,
        },
        split=case_split,
        framing='neuralese-typed',
    )
    case['semantics']['files']['reconcile_batch.nl'] = root_text
    case['source_groups'] = all_groups
    case['curriculum']['split_group'] = all_groups[0]
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['structured_extraction'] = {
        'mode': 'strict_neuralese_batch',
        'dataset': ds,
        'batch_id': batch_id,
        'bottleneck_mode': bottleneck_mode,
        'documents': [
            {
                'slot_id': slot_id,
                'doc_id': rec['doc_id'],
                'license': rec['license'],
                'total': rec['fields']['total'],
                'vendor': rec['fields'].get('vendor', ''),
            }
            for slot_id, rec in slot_records
        ],
        'budget_limit': budget_limit,
        'single_doc_cap': single_doc_cap,
        'batch_total': round(batch_total, 2),
    }
    return case


# ------------------------------------------------------------------ held exclusion & batching

def filter_held_excluded(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> tuple[list[dict[str, Any]], set[str]]:
    """Remove any case overlapping `held_eval.training_exclusion_ids()`."""
    from natlang_neuralese.rl import held_eval

    excluded = set(held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo))
    kept = [c for c in cases if c['id'] not in excluded]
    return kept, excluded


def verify_zero_held_overlap(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    """Fail-closed check that zero emitted cases overlap `held_eval.training_exclusion_ids()`."""
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    excluded = held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo)
    if excluded:
        sample = sorted(excluded)[:10]
        raise ValueError(
            f'structured_extraction cases overlap held_eval.training_exclusion_ids(): '
            f'{len(excluded)} cases (sample: {sample})'
        )
    return {
        'verified': True,
        'checked_cases': len(cases),
        'overlap_count': 0,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def _partition_batches(
    records: list[dict[str, Any]],
    *,
    batch_size: int = 4,
    seed: int = 20261204,
) -> list[tuple[str, list[dict[str, Any]]]]:
    """Group real documents into same-split batches of `batch_size` without reusing documents across splits."""
    by_bucket: dict[tuple[str, str], list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in records:
        sp = unit_split(f'{rec["dataset"]}:{rec["upstream_id"]}', rec['upstream_split'])
        by_bucket[(rec['dataset'], sp)].append(rec)

    batches: list[tuple[str, list[dict[str, Any]]]] = []
    for (ds, sp), items in sorted(by_bucket.items()):
        rng = random.Random(f'{seed}|batch|{ds}|{sp}')
        pool = list(items)
        rng.shuffle(pool)
        # Partition into non-overlapping batches; ensure unique argmax total per batch.
        i = 0
        while i + batch_size <= len(pool):
            chunk = pool[i : i + batch_size]
            i += batch_size
            totals = sorted((float(r['fields']['total']) for r in chunk), reverse=True)
            if totals[0] > totals[1]:
                batches.append((sp, chunk))
    return batches


def _interleave_by_dataset(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Round-robin interleave records across datasets so capped builds stay balanced."""
    buckets: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in records:
        buckets[rec['dataset']].append(rec)
    ordered_keys = sorted(buckets)
    out: list[dict[str, Any]] = []
    idx = 0
    while True:
        added = False
        for k in ordered_keys:
            if idx < len(buckets[k]):
                out.append(buckets[k][idx])
                added = True
        if not added:
            break
        idx += 1
    return out


def build_cases_from_records(
    records: Sequence[Mapping[str, Any]],
    *,
    modes: Sequence[str] = MODES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    batch_size: int = 4,
    seed: int = 20261204,
    max_per_mode: int | None = None,
    enforce_held_exclusion: bool = True,
    held_manifest: str | Path | None = None,
    extra_held: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Convert normalized real-document records into verified `natlang.program/2` cases."""
    _validate_bottleneck_mode(bottleneck_mode)
    for m in modes:
        if m not in MODES:
            raise ValueError(f'unknown mode {m!r}; expected one of {MODES}')

    norm_records = _interleave_by_dataset(_deduplicate_records([dict(r) for r in records]))
    out: list[dict[str, Any]] = []

    if 'system1_extract' in modes:
        selected = norm_records[:max_per_mode] if max_per_mode else norm_records
        for rec in selected:
            out.append(build_extract_case(rec))

    if 'system1_triage' in modes:
        triage_eligible = [r for r in norm_records if isinstance(r['fields'].get('total'), (int, float))]
        selected = triage_eligible[:max_per_mode] if max_per_mode else triage_eligible
        for rec in selected:
            out.append(build_triage_case(rec))

    if 'strict_neuralese_batch' in modes:
        batch_eligible = [r for r in norm_records if isinstance(r['fields'].get('total'), (int, float))]
        batches = _partition_batches(batch_eligible, batch_size=batch_size, seed=seed)
        if max_per_mode:
            # Round-robin across datasets for batches too.
            by_ds: dict[str, list[tuple[str, list[dict[str, Any]]]]] = collections.defaultdict(list)
            for sp, chunk in batches:
                by_ds[chunk[0]['dataset']].append((sp, chunk))
            interleaved_batches: list[tuple[str, list[dict[str, Any]]]] = []
            keys = sorted(by_ds)
            idx = 0
            while len(interleaved_batches) < max_per_mode:
                added = False
                for k in keys:
                    if idx < len(by_ds[k]) and len(interleaved_batches) < max_per_mode:
                        interleaved_batches.append(by_ds[k][idx])
                        added = True
                if not added:
                    break
                idx += 1
            batches = interleaved_batches
        for idx, (sp, chunk) in enumerate(batches):
            case = build_strict_neuralese_batch_case(
                chunk,
                batch_index=idx,
                split=sp,
                bottleneck_mode=bottleneck_mode,
            )
            if case is not None:
                out.append(case)

    if enforce_held_exclusion:
        out, _ = filter_held_excluded(out, held_manifest=held_manifest, extra=extra_held, repo=repo)
    return out


def cases(
    *,
    datasets: str | Sequence[str] = ('cord_v2', 'sroie'),
    modes: str | Sequence[str] = MODES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    batch_size: int = 4,
    limit_per_dataset: int | None = None,
    max_per_mode: int | None = None,
    cord_dir: str | Path | None = None,
    sroie_dir: str | Path | None = None,
    finqa_dir: str | Path | None = None,
    jsonl_path: str | Path | None = None,
    seed: int = 20261204,
) -> list[dict[str, Any]]:
    """Registry entry point (`scripts/rl_tasks/build.py structured-extraction ...`)."""
    ds_list = tuple(d.strip() for d in datasets.split(',')) if isinstance(datasets, str) else tuple(datasets)
    mode_list = tuple(m.strip() for m in modes.split(',')) if isinstance(modes, str) else tuple(modes)
    all_records: list[dict[str, Any]] = []
    if 'cord_v2' in ds_list:
        all_records.extend(load_cord_v2(cord_dir, limit=limit_per_dataset))
    if 'sroie' in ds_list:
        all_records.extend(load_sroie(sroie_dir, limit=limit_per_dataset))
    if 'finqa' in ds_list:
        all_records.extend(load_finqa_records(finqa_dir, limit=limit_per_dataset))
    if jsonl_path is not None:
        all_records.extend(load_structured_jsonl(jsonl_path))
    return build_cases_from_records(
        all_records,
        modes=mode_list,
        bottleneck_mode=bottleneck_mode,
        batch_size=int(batch_size),
        seed=int(seed),
        max_per_mode=int(max_per_mode) if max_per_mode is not None else None,
        enforce_held_exclusion=True,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Build real-document structured extraction & blind-parent Neuralese cases.')
    parser.add_argument('--out', required=True, help='Output directory for raw-cases.jsonl and summary.json')
    parser.add_argument('--datasets', default='cord_v2,sroie', help='Comma-separated datasets (cord_v2,sroie,finqa)')
    parser.add_argument('--modes', default=','.join(MODES), help='Comma-separated modes')
    parser.add_argument('--bottleneck-mode', default=DEFAULT_BOTTLENECK_MODE, choices=BOTTLENECK_MODES)
    parser.add_argument('--batch-size', type=int, default=4)
    parser.add_argument('--limit-per-dataset', type=int, default=None)
    parser.add_argument('--max-per-mode', type=int, default=None)
    parser.add_argument('--cord-dir', default=None)
    parser.add_argument('--sroie-dir', default=None)
    parser.add_argument('--finqa-dir', default=None)
    parser.add_argument('--jsonl', default=None)
    parser.add_argument('--seed', type=int, default=20261204)
    args = parser.parse_args(argv)

    built = cases(
        datasets=args.datasets,
        modes=args.modes,
        bottleneck_mode=args.bottleneck_mode,
        batch_size=args.batch_size,
        limit_per_dataset=args.limit_per_dataset,
        max_per_mode=args.max_per_mode,
        cord_dir=args.cord_dir,
        sroie_dir=args.sroie_dir,
        finqa_dir=args.finqa_dir,
        jsonl_path=args.jsonl,
        seed=args.seed,
    )
    overlap = verify_zero_held_overlap(built)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_write(out_dir / 'raw-cases.jsonl', built)
    summary = {
        'source': SOURCE,
        'cases': len(built),
        'by_mode': dict(collections.Counter(c['curriculum']['external']['structured_extraction']['mode'] for c in built)),
        'by_split': dict(collections.Counter(c['split'] for c in built)),
        'by_license': dict(collections.Counter(c['license'] for c in built)),
        'held_exclusion': overlap,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
