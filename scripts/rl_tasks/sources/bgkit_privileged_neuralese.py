"""Privileged-information parent-blind Neuralese lambda tasks from `bgkit` datasets.

Transforms `bgkit` prompted-compression datasets into runtime-enforced parent-blind typed
Natlang workflows (replacing prompted passage/subtree/session compression with child Neuralese
lambdas whose raw data service is strictly hidden from the parent via `semantics.service_scopes`),
while preserving a clean separation between genuine multi-file Neuralese workflows and flat
agentic tasks running in the exact same `natlang.program/2` harness:

Dataset mapping (deep Neuralese-lambda workflows vs flat agentic tasks):
- **Deep parent-blind Neuralese workflows + unified flat Natlang-harness counterparts (built here):**
  1. `pubmed` (`qiaojin/PubMedQA` ONLY — NOT `provenance/pubmedqa.jsonl` or `pubmed_v1/`,
     1,000 expert-labelled biomedical abstracts -> 996 held-disjoint studies keyed
     `pubmedqa:<pubid>`): `adjudicate_study.nl` -> parallel `inspect_section.nl` (reads raw
     abstract sections via child-scoped `study` host service, returns `Neuralese<SectionNote>`)
     -> `render_verdict.nl` (`readout: decision`, exact 3-way `"yes" | "no" | "maybe"` oracle).
  2. `repo_tree` (`bgkit2/tasks/repo_tree_v6.parquet` + `repo_tree_v6_heldout.parquet` +
     `eval_repos_heldout.txt`, keyed `git:<owner>/<repo>` to match `git_history.py`, with
     bug-loc file-stem leakage filtered out): supports both `neuralese_tree` (parent-blind
     3-file Neuralese subtree lambdas + 4-way `readout: decision`) and `flat_agentic`
     (single root with direct `repo` access and exact file-path oracle).
  3. `repo_localisation` (`bgkit2/tasks/repo_localisation_tasks_v3.jsonl` +
     `repo_localisation_tasks_heldout.jsonl` + bare git snapshots at `parent_commit` from
     `bgkit-data/repos`, keyed `git:<owner>/<repo>`): real bug-fix localisation strictly filtered
     to `len(files) == 1`, `len(functions) == 1`, `file_stem_in_message is not True`, and
     `repo not in eval_repos_heldout` for train/dev; read-only UTF-8 snapshot at `parent_commit`
     (zero git history/blame exposed); supports both `neuralese_tree` (parent-blind) and
     `flat_agentic` (direct `list_files`/`search`/`read_file` with exact file-path oracle).
  4. `memory_verbatim` (`bgkit2/tasks/memory_qa_s2_ua.parquet`): long-horizon dated conversation
     memory strictly filtered to exact `qtype == 'abstention'` OR short verbatim answers
     (`1..6` words occurring verbatim case-insensitively in session transcripts; paraphrased
     teacher prose rejected), keyed by bare Chronicles episode ID
     (`memory-episode:chronicles:<ep>`) with `held-v3` episodes `{22544, 77644, 125155}` and
     `memory_qa_v2_pairs` overlaps explicitly excluded; supports both `deep_neuralese`
     (4 chronological session chunks `ch-1..ch-4` behind child-scoped `memory` service +
     5-way `"ch-1" | "ch-2" | "ch-3" | "ch-4" | "not_mentioned"` `readout: decision`) and
     `flat_agentic` (single root with `list_sessions`/`search`/`read_session`).
- **Existing flat codebase/agentic `bgkit` sources left untouched:**
  - Flat SWE/tool datasets (`agent_swe_lfm`, `code_swe_*`, `agent_tool_slots`, `tool_digest_v2`)
    stay flat agentic tasks in their existing sources without artificial forced nesting, and
    `tool_digest_v2` is excluded here because its targets are free-form prose digests.

Bottleneck modes (all Neuralese workflow modes):
- `'strict_handle'` (default): child returns ONLY a minimal handle (`{ section_id, relevant }`,
  `{ subtree_id, relevant }`, or `{ chunk_id, relevant }`) wrapped in `Neuralese<...>` with ZERO
  prose summary, ZERO polarity, and ZERO file paths in visible JSON — forcing clinical polarity,
  symbol definitions, bug root causes, and dated conversational facts to travel through transmitted
  Neuralese state into `readout: decision`.
- `'structured'` (opt-in): child also emits structured text fields for controlled A/B comparison.
"""
from __future__ import annotations

import argparse
import collections
from collections.abc import Mapping, Sequence
import json
import os
from pathlib import Path
import random
import re
import subprocess
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.hashing import sha256_file_hex as sha256_file  # noqa: E402
from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import distinct_wrong, jsonl_write, make_case, nl_file, text_digest  # noqa: E402

SOURCE = 'bgkit_privileged'
BENCHMARK_NAME = 'bgkit_privileged_neuralese'
FAMILIES: tuple[str, ...] = ('pubmed', 'repo_tree', 'repo_localisation', 'memory_verbatim')
BOTTLENECK_MODES: tuple[str, ...] = ('strict_handle', 'structured')
DEFAULT_BOTTLENECK_MODE = 'strict_handle'
REPO_WORKFLOW_MODES: tuple[str, ...] = ('neuralese_tree', 'flat_agentic')
DEFAULT_REPO_WORKFLOW_MODE = 'neuralese_tree'
MEMORY_WORKFLOW_MODES: tuple[str, ...] = ('deep_neuralese', 'flat_agentic')
DEFAULT_MEMORY_WORKFLOW_MODE = 'deep_neuralese'

PUBMED_FAMILY = 'pubmed_adjudication'
REPO_TREE_FAMILY = 'repo_navigation'
REPO_FLAT_FAMILY = 'repo_navigation_flat'
REPO_LOC_FAMILY = 'repo_localisation'
REPO_LOC_FLAT_FAMILY = 'repo_localisation_flat'
MEMORY_FAMILY = 'memory_verbatim'
MEMORY_FLAT_FAMILY = 'memory_verbatim_flat'

PUBMED_VERDICTS: tuple[str, ...] = ('yes', 'no', 'maybe')
PUBMED_VERDICT_T = '"yes" | "no" | "maybe"'
STRICT_SECTION_NOTE_T = '{ section_id: string; relevant: boolean }'
STRUCTURED_SECTION_NOTE_T = (
    '{ section_id: string; label: string; relevant: boolean; '
    'stance: "supports_yes" | "supports_no" | "mixed" | "background"; summary: string }'
)
MAX_PUBMED_SECTIONS = 4

SUBTREE_SLOTS: tuple[str, ...] = ('st-1', 'st-2', 'st-3', 'st-4')
SUBTREE_SLOT_T = '"st-1" | "st-2" | "st-3" | "st-4"'
STRICT_SUBTREE_NOTE_T = '{ subtree_id: string; relevant: boolean }'
STRUCTURED_SUBTREE_NOTE_T = (
    '{ subtree_id: string; relevant: boolean; matched_files: string[]; summary: string }'
)
DEFAULT_MAX_FILES_PER_SUBTREE = 3
DEFAULT_MAX_FILE_CHARS = 4500
DEFAULT_MAX_SUBTREE_CHARS = 7500

GENERIC_FILE_STEMS: frozenset[str] = frozenset({
    'init', '__init__', 'main', '__main__', 'test', 'tests', 'util', 'utils',
    'helper', 'helpers', 'common', 'base', 'core', 'index', 'app', 'run', 'cli', 'lib',
})
SOURCE_CODE_EXTS: frozenset[str] = frozenset({
    '.py', '.js', '.ts', '.tsx', '.jsx', '.go', '.rs', '.java', '.kt', '.c', '.cc',
    '.cpp', '.h', '.hpp', '.cs', '.rb', '.php', '.swift', '.scala', '.sh', '.lua',
})
GIT_ENV: dict[str, str] = {
    **{k: v for k, v in os.environ.items() if not k.startswith('GIT_')},
    'LC_ALL': 'C',
    'GIT_CONFIG_NOSYSTEM': '1',
    'GIT_CONFIG_GLOBAL': '/dev/null',
    'GIT_PAGER': 'cat',
    'GIT_TERMINAL_PROMPT': '0',
}

# Held-v3 Chronicles memory episode IDs explicitly excluded by bare numeric ID
# (guards against source-prefix renaming across memory_agent_v2 / memory_qa_s2_ua / memory_qa_v2_pairs).
HELD_V3_MEMORY_EPISODES: frozenset[int] = frozenset({22544, 77644, 125155})
MEMORY_CHUNK_IDS: tuple[str, ...] = ('ch-1', 'ch-2', 'ch-3', 'ch-4')
MEMORY_SLOTS: tuple[str, ...] = ('ch-1', 'ch-2', 'ch-3', 'ch-4', 'not_mentioned')
MEMORY_SLOT_T = '"ch-1" | "ch-2" | "ch-3" | "ch-4" | "not_mentioned"'
STRICT_MEMORY_NOTE_T = '{ chunk_id: string; relevant: boolean }'
STRUCTURED_MEMORY_NOTE_T = (
    '{ chunk_id: string; relevant: boolean; matched_dates: string[]; summary: string }'
)
MEMORY_ABSTENTION_ANSWER = 'NOT_MENTIONED'
DEFAULT_MAX_MEMORY_CHUNK_CHARS = 7500
DEFAULT_MAX_MEMORY_SESSION_CHARS = 3000

STUDY_SERVICE_TEMPLATE = r'''const STUDY_ID: string = __STUDY_ID__;
const SECTIONS: Record<string, { label: string; text: string }> = __SECTIONS__;

/** Return all abstract sections for this study in document order. */
export function list_sections(): { section_id: string; label: string }[] {
  return Object.entries(SECTIONS).map(([section_id, entry]) => ({
    section_id,
    label: entry.label,
  }));
}

/** Read the exact raw text of one abstract section by section_id. */
export function read_section(args: { section_id: string }): string {
  if (!Object.prototype.hasOwnProperty.call(SECTIONS, args.section_id)) {
    throw new Error(`Unknown section ${args.section_id} for ${STUDY_ID}`);
  }
  const entry = SECTIONS[args.section_id];
  return `[${entry.label}]\n${entry.text}`;
}
'''

REPO_SERVICE_TEMPLATE = r'''const REPO_NAME: string = __REPO_NAME__;
const SUBTREES: Record<string, { directory: string; files: { path: string; content: string }[] }> = __SUBTREES__;
const FILES: Record<string, string> = __FILES__;

/** List all candidate repository subtrees with their directory label and file count. */
export function list_subtrees(): { subtree_id: string; directory: string; file_count: number }[] {
  return Object.entries(SUBTREES).map(([subtree_id, st]) => ({
    subtree_id,
    directory: st.directory,
    file_count: st.files.length,
  }));
}

/** List file paths in one subtree, or across all candidate subtrees when subtree_id is omitted. */
export function list_files(args: { subtree_id?: string } = {}): string[] {
  const sid = args?.subtree_id;
  if (sid !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(SUBTREES, sid)) {
      throw new Error(`Unknown subtree ${sid} for ${REPO_NAME}`);
    }
    return SUBTREES[sid].files.map((f) => f.path);
  }
  return Object.keys(FILES);
}

/** Read all raw source files belonging to one repository subtree. */
export function read_subtree(args: { subtree_id: string }): { path: string; content: string }[] {
  if (!Object.prototype.hasOwnProperty.call(SUBTREES, args.subtree_id)) {
    throw new Error(`Unknown subtree ${args.subtree_id} for ${REPO_NAME}`);
  }
  return SUBTREES[args.subtree_id].files.map((f) => ({ path: f.path, content: f.content }));
}

/** Read the raw source text of one file by repository-relative path. */
export function read_file(args: { path: string }): string {
  if (!Object.prototype.hasOwnProperty.call(FILES, args.path)) {
    throw new Error(`Unknown file ${args.path} in ${REPO_NAME}`);
  }
  return FILES[args.path];
}
'''

FLAT_REPO_LOCALISATION_SERVICE_TEMPLATE = REPO_SERVICE_TEMPLATE + r'''
/** Case-insensitive text search over the read-only snapshot files (no git history or blame). */
export function search(args: { query: string; subtree_id?: string; max_hits?: number }): { path: string; line: number; text: string }[] {
  const needle = String(args?.query ?? '').toLowerCase();
  if (!needle) return [];
  const cap = Math.max(1, Math.min(50, Number(args?.max_hits ?? 20)));
  const scopePaths = args?.subtree_id !== undefined ? list_files({ subtree_id: args.subtree_id }) : Object.keys(FILES);
  const hits: { path: string; line: number; text: string }[] = [];
  for (const p of scopePaths) {
    const lines = (FILES[p] ?? '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        hits.push({ path: p, line: i + 1, text: lines[i].slice(0, 200) });
        if (hits.length >= cap) return hits;
      }
    }
  }
  return hits;
}
'''

MEMORY_SERVICE_TEMPLATE = r'''const EPISODE_ID: string = __EPISODE_ID__;
const CHUNKS: Record<string, { date_range: string; sessions: { session_id: string; header: string; text: string }[] }> = __CHUNKS__;
const SESSIONS: Record<string, { chunk_id: string; header: string; text: string }> = __SESSIONS__;

/** List the 4 chronological conversation chunks (oldest to newest). */
export function list_chunks(): { chunk_id: string; session_count: number; date_range: string }[] {
  return Object.entries(CHUNKS).map(([chunk_id, ch]) => ({
    chunk_id,
    session_count: ch.sessions.length,
    date_range: ch.date_range,
  }));
}

/** Read all dated conversation sessions belonging to one chronological chunk. */
export function read_chunk(args: { chunk_id: string }): { session_id: string; header: string; text: string }[] {
  if (!Object.prototype.hasOwnProperty.call(CHUNKS, args.chunk_id)) {
    throw new Error(`Unknown chunk ${args.chunk_id} for ${EPISODE_ID}`);
  }
  return CHUNKS[args.chunk_id].sessions.map((s) => ({
    session_id: s.session_id,
    header: s.header,
    text: s.text,
  }));
}

/** List dated sessions in one chunk, or across the whole conversation history when chunk_id is omitted. */
export function list_sessions(args: { chunk_id?: string } = {}): { session_id: string; chunk_id: string; header: string }[] {
  const cid = args?.chunk_id;
  if (cid !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(CHUNKS, cid)) {
      throw new Error(`Unknown chunk ${cid} for ${EPISODE_ID}`);
    }
    return CHUNKS[cid].sessions.map((s) => ({ session_id: s.session_id, chunk_id: cid, header: s.header }));
  }
  return Object.entries(SESSIONS).map(([session_id, s]) => ({
    session_id,
    chunk_id: s.chunk_id,
    header: s.header,
  }));
}

/** Read the raw transcript of one dated conversation session by session_id. */
export function read_session(args: { session_id: string }): string {
  if (!Object.prototype.hasOwnProperty.call(SESSIONS, args.session_id)) {
    throw new Error(`Unknown session ${args.session_id} for ${EPISODE_ID}`);
  }
  return SESSIONS[args.session_id].text;
}

/** Case-insensitive text search across dated conversation sessions. */
export function search(args: { query: string; max_hits?: number }): { session_id: string; chunk_id: string; snippet: string }[] {
  const needle = String(args?.query ?? '').toLowerCase();
  if (!needle) return [];
  const cap = Math.max(1, Math.min(30, Number(args?.max_hits ?? 15)));
  const hits: { session_id: string; chunk_id: string; snippet: string }[] = [];
  for (const [session_id, entry] of Object.entries(SESSIONS)) {
    const idx = entry.text.toLowerCase().indexOf(needle);
    if (idx !== -1) {
      const start = Math.max(0, idx - 80);
      const end = Math.min(entry.text.length, idx + needle.length + 120);
      hits.push({ session_id, chunk_id: entry.chunk_id, snippet: entry.text.slice(start, end) });
      if (hits.length >= cap) break;
    }
  }
  return hits;
}
'''


# ------------------------------------------------------------------ path & validation helpers

def default_bgkit_tasks_dir() -> Path:
    """Resolve `bgkit2/tasks` via `NATLANG_BGKIT_TASKS` or the user home NVMe default."""
    override = os.environ.get('NATLANG_BGKIT_TASKS')
    if override:
        return Path(override).expanduser()
    return Path.home() / 'bgkit-data-nvme' / 'bgkit2' / 'tasks'


def default_bgkit_repos_dir() -> Path:
    """Resolve bare git repositories (`bgkit-data/repos`) without hardcoded machine paths."""
    override = os.environ.get('NATLANG_BGKIT_REPOS')
    if override:
        return Path(override).expanduser()
    return resolve('data_hdd', 'bgkit-data', 'repos')


def default_pubmed_path() -> Path:
    """Resolve expert-labelled PubMedQA parquet without hardcoded machine paths."""
    override = os.environ.get('NATLANG_PUBMEDQA_PARQUET')
    if override:
        return Path(override).expanduser()
    return resolve(
        'data_hdd',
        'natlang-development-data',
        'data',
        'decision-sources',
        'qiaojin__PubMedQA',
        'pqa_labeled',
        'train',
        '0000.parquet',
    )


def default_lfm25_tokenizer_path() -> Path | None:
    """Locate the LFM2.5 tokenizer JSON used to encode `repo_tree_v6*.repos.parquet` `file_ids`."""
    override = os.environ.get('NATLANG_BGKIT_TOKENIZER')
    if override:
        path = Path(override).expanduser()
        return path if path.exists() else None
    hf_hub = Path(os.environ.get('HF_HUB_CACHE') or Path.home() / '.cache' / 'huggingface' / 'hub')
    candidates = sorted(hf_hub.glob('models--LiquidAI--LFM2.5-*/snapshots/*/tokenizer.json'))
    if candidates:
        return candidates[0]
    models_root = resolve('models')
    if models_root.exists():
        local = sorted(models_root.glob('*LFM2.5*/tokenizer.json'))
        if local:
            return local[0]
    return None


def _validate_bottleneck_mode(bottleneck_mode: str) -> str:
    if bottleneck_mode not in BOTTLENECK_MODES:
        raise ValueError(
            f'unknown bottleneck_mode {bottleneck_mode!r}; expected one of {BOTTLENECK_MODES}'
        )
    return bottleneck_mode


def _validate_repo_workflow_mode(workflow_mode: str) -> str:
    if workflow_mode not in REPO_WORKFLOW_MODES:
        raise ValueError(
            f'unknown repo workflow_mode {workflow_mode!r}; expected one of {REPO_WORKFLOW_MODES}'
        )
    return workflow_mode


def _validate_memory_workflow_mode(workflow_mode: str) -> str:
    if workflow_mode not in MEMORY_WORKFLOW_MODES:
        raise ValueError(
            f'unknown memory workflow_mode {workflow_mode!r}; expected one of {MEMORY_WORKFLOW_MODES}'
        )
    return workflow_mode


def _validate_families(families: Sequence[str]) -> tuple[str, ...]:
    out: list[str] = []
    for fam in families:
        if fam not in FAMILIES:
            raise ValueError(f'unknown family {fam!r}; expected subset of {FAMILIES}')
        if fam not in out:
            out.append(fam)
    if not out:
        raise ValueError('at least one family must be selected')
    return tuple(out)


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


def _case_split_label(split: str) -> str:
    """Map benchmark split names (`train`/`dev`/`confirm`) to `common.py` split labels."""
    return 'confirmation' if split in ('confirm', 'confirmation', 'test', 'eval') else split


# ------------------------------------------------------------------ held-out exclusion

def verify_zero_held_overlap(
    cases: Sequence[Mapping[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    """Verify zero overlap with `held_eval.training_exclusion_ids()`, failing closed on overlap."""
    from natlang_neuralese.rl import held_eval

    case_list = list(cases)
    manifests = held_eval.held_manifests(repo=repo)
    excluded = held_eval.training_exclusion_ids(case_list, held_manifest=held_manifest, extra=extra, repo=repo)
    if excluded:
        sample = sorted(excluded)[:10]
        raise ValueError(
            f'bgkit_privileged cases overlap held_eval.training_exclusion_ids(): '
            f'{len(excluded)} cases (sample: {sample})'
        )
    return {
        'verified': True,
        'checked_cases': len(case_list),
        'overlap_count': 0,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def _held_excluded_pubids(
    pubids: Sequence[str],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> frozenset[str]:
    from natlang_neuralese.rl import held_eval

    probes = [
        {
            'id': pid,
            'source_groups': [f'pubmedqa:{pid}'],
            'curriculum': {'split_group': f'pubmedqa:{pid}'},
        }
        for pid in pubids
    ]
    return held_eval.training_exclusion_ids(probes, held_manifest=held_manifest, extra=extra, repo=repo)


# ------------------------------------------------------------------ Family A: PubMedQA

def coalesce_pubmed_sections(
    sections: Sequence[Mapping[str, str]],
    *,
    max_sections: int = MAX_PUBMED_SECTIONS,
) -> list[dict[str, str]]:
    """Coalesce an abstract's labelled sections into 2..`max_sections` chunks preserving verbatim text.

    Keeping at most 4 sections bounds each episode to ~5-10 model calls while preserving every
    section's heading and full text verbatim.
    """
    cleaned = [
        {'label': str(s['label']).strip() or 'Section', 'text': str(s['text']).strip()}
        for s in sections
        if str(s.get('text', '')).strip()
    ]
    if len(cleaned) < 2:
        raise ValueError(f'PubMedQA study requires >= 2 non-empty sections, got {len(cleaned)}')
    if max_sections < 2:
        raise ValueError(f'max_sections must be >= 2, got {max_sections}')

    grouped: list[dict[str, str]]
    if len(cleaned) <= max_sections:
        grouped = cleaned
    else:
        total_chars = sum(len(s['text']) for s in cleaned)
        target = max(1, total_chars / max_sections)
        grouped = []
        idx = 0
        n = len(cleaned)
        for bucket_idx in range(max_sections):
            remaining_buckets = max_sections - bucket_idx - 1
            max_end = n - remaining_buckets
            acc_labels: list[str] = []
            acc_texts: list[str] = []
            acc_len = 0
            while idx < max_end:
                entry = cleaned[idx]
                acc_labels.append(entry['label'])
                acc_texts.append(f'[{entry["label"]}]\n{entry["text"]}' if len(acc_labels) > 1 else entry['text'])
                acc_len += len(entry['text'])
                idx += 1
                if bucket_idx < max_sections - 1 and acc_len >= target:
                    break
            if len(acc_labels) > 1:
                # Add header to first entry too when multiple sections were merged.
                first_body = acc_texts[0]
                acc_texts[0] = f'[{acc_labels[0]}]\n{first_body}'
                label = ' + '.join(acc_labels)
                text = '\n\n'.join(acc_texts)
            else:
                label = acc_labels[0]
                text = acc_texts[0]
            grouped.append({'label': label, 'text': text})

    return [
        {
            'section_id': f'sec-{i + 1}',
            'label': entry['label'],
            'text': entry['text'],
        }
        for i, entry in enumerate(grouped)
    ]


def pubmed_split_for_pubid(pubid: str, *, salt: str = 'bgkit-privileged-pubmed-20261203') -> str:
    """Deterministic pubid-level split (`train` 80% / `dev` 10% / `confirm` 10%)."""
    bucket = int(text_digest(f'{salt}|{pubid}')[:8], 16) % 100
    if bucket < 80:
        return 'train'
    if bucket < 90:
        return 'dev'
    return 'confirm'


def load_pubmedqa(
    parquet_path: str | Path | None = None,
    *,
    exclude_held: bool = True,
    held_manifest: str | Path | None = None,
    repo: str | Path | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load expert-labelled PubMedQA studies with held-out exclusion and pubid-level splits."""
    import pyarrow.parquet as pq

    path = Path(parquet_path) if parquet_path is not None else default_pubmed_path()
    if not path.exists():
        raise FileNotFoundError(f'missing PubMedQA parquet: {path}')
    rows = pq.read_table(path).to_pylist()
    raw_items: list[dict[str, Any]] = []
    skipped_invalid = 0
    for r in rows:
        decision = str(r.get('final_decision') or '').strip().lower()
        ctx = r.get('context') or {}
        labels = ctx.get('labels') or []
        texts = ctx.get('contexts') or []
        if decision not in PUBMED_VERDICTS or len(labels) != len(texts):
            skipped_invalid += 1
            continue
        raw_sections = [
            {'label': str(lbl).strip().title() or 'Section', 'text': str(txt).strip()}
            for lbl, txt in zip(labels, texts)
            if str(txt).strip()
        ]
        if len(raw_sections) < 2:
            skipped_invalid += 1
            continue
        pubid = str(r['pubid']).strip()
        sections = coalesce_pubmed_sections(raw_sections)
        raw_items.append({
            'pubid': pubid,
            'group': f'pubmedqa:{pubid}',
            'split': pubmed_split_for_pubid(pubid),
            'question': str(r['question']).strip(),
            'answer': decision,
            'sections': sections,
            'raw_section_count': len(raw_sections),
            'long_answer': str(r.get('long_answer') or '').strip(),
        })

    excluded_ids: frozenset[str] = frozenset()
    if exclude_held and raw_items:
        excluded_ids = _held_excluded_pubids(
            [item['pubid'] for item in raw_items],
            held_manifest=held_manifest,
            repo=repo,
        )
    items = [item for item in raw_items if item['pubid'] not in excluded_ids]
    items.sort(key=lambda item: (item['split'], item['pubid']))
    split_counts = collections.Counter(item['split'] for item in items)
    meta = {
        'parquet_sha256': sha256_file(path),
        'total_raw_rows': len(rows),
        'skipped_invalid': skipped_invalid,
        'held_excluded_count': len(excluded_ids),
        'kept_studies': len(items),
        'split_counts': dict(sorted(split_counts.items())),
    }
    return items, meta


def build_pubmed_service(study_id: str, sections: Sequence[Mapping[str, str]]) -> str:
    """Build the read-only `study` TypeScript host service for one PubMedQA study."""
    sec_map = {
        str(s['section_id']): {'label': str(s['label']), 'text': str(s['text'])}
        for s in sections
    }
    return (
        STUDY_SERVICE_TEMPLATE
        .replace('__STUDY_ID__', json.dumps(study_id))
        .replace('__SECTIONS__', json.dumps(sec_map, ensure_ascii=False))
    )


def build_pubmed_program_files(*, bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE) -> dict[str, str]:
    """Build the 3-file parent-blind Natlang workflow for biomedical evidence adjudication."""
    _validate_bottleneck_mode(bottleneck_mode)
    strict = bottleneck_mode == 'strict_handle'
    note_t = STRICT_SECTION_NOTE_T if strict else STRUCTURED_SECTION_NOTE_T
    root_types = {
        'StudyVerdict': PUBMED_VERDICT_T,
        'SectionNote': note_t,
    }
    child_types = {'SectionNote': note_t}

    adjudicate_study = _nl_file_with_header(
        args={'study_id': 'string', 'question': 'string', 'section_ids': 'string[]'},
        returns='StudyVerdict',
        types=root_types,
        body=(
            'Adjudicate the biomedical research question for study_id ("yes", "no", or "maybe").\n\n'
            'You do NOT have direct access to the raw abstract text (the read-only study service is scoped '
            'exclusively to inspect_section). Orchestrate the adjudication in one eval:\n'
            '1. Run `const notes = await Promise.all(section_ids.map(id => inspect_section(study_id, id, question)));` '
            'to inspect every section in parallel as `Neuralese<SectionNote>` values.\n'
            '2. Call `const verdict = (await decide(render_verdict, question, notes)).value;` passing ONLY '
            '`question` and `notes`.\n'
            '3. Return `verdict`.'
        ),
    )

    if strict:
        inspect_body = (
            'Read one labelled section of biomedical study study_id and encode its clinical findings and '
            'direction of evidence for question into the returned private `Neuralese<SectionNote>` state.\n\n'
            '1. Read the raw section text using `await study.read_section({ section_id })`.\n'
            '2. Carefully note whether this section provides evidence bearing on question (methods, quantitative '
            'results, caveats, or conclusions).\n'
            '3. Return ONLY `{ section_id, relevant }` (boolean `relevant` indicating whether the section bears on '
            'question); your full reading of polarity, effect size, and caveats travels via the Neuralese state.'
        )
    else:
        inspect_body = (
            'Read one labelled section of biomedical study study_id and produce a private typed `Neuralese<SectionNote>` '
            'summarizing its evidence for question.\n\n'
            '1. Read the raw section text using `await study.read_section({ section_id })`.\n'
            '2. Determine the section label, whether it bears on question (`relevant`), its stance '
            '(`"supports_yes"`, `"supports_no"`, `"mixed"`, or `"background"`), and a concise `summary` of key findings.\n'
            '3. Return `{ section_id, label, relevant, stance, summary }`.'
        )

    inspect_section = _nl_file_with_header(
        args={'study_id': 'string', 'section_id': 'string', 'question': 'string'},
        returns='Neuralese<SectionNote>',
        types=child_types,
        body=inspect_body,
    )

    render_verdict = _nl_file_with_header(
        args={'question': 'string', 'notes': 'Neuralese<SectionNote>[]'},
        returns=PUBMED_VERDICT_T,
        types=child_types,
        readout='decision',
        body=(
            'Adjudicate question using ONLY the per-section `Neuralese<SectionNote>` readings in notes.\n\n'
            '- Return "yes" when the study findings clearly support an affirmative answer.\n'
            '- Return "no" when the study findings clearly support a negative answer.\n'
            '- Return "maybe" when the findings are mixed, conditional, partial, or inconclusive.'
        ),
    )

    return {
        'adjudicate_study.nl': adjudicate_study,
        'adjudicate_study/inspect_section.nl': inspect_section,
        'adjudicate_study/render_verdict.nl': render_verdict,
    }


def _pubmed_smoke_spec(
    expected: str,
    *,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, Any]:
    root_code = (
        'const notes = await Promise.all(section_ids.map(id => inspect_section(study_id, id, question)));\n'
        'return (await decide(render_verdict, question, notes)).value;'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const text = await study.read_section({ section_id });\n'
            'return { section_id, relevant: text.length > 0 };'
        )
    else:
        inspect_code = (
            'const text = await study.read_section({ section_id });\n'
            'return { section_id, label: section_id, relevant: text.length > 0, '
            'stance: "background", summary: text.slice(0, 120) };'
        )
    return {
        'name': f'{BENCHMARK_NAME}_pubmed',
        'program': 'adjudicate-study',
        'depth': 2,
        'producers': ['inspect_section'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 3,
        'smoke': {
            'root': [['eval', {'code': root_code, 'finish': True}]],
            'children': {
                'inspect_section': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'render_verdict': expected,
            },
        },
    }


def make_pubmed_case(
    item: Mapping[str, Any],
    *,
    split: str | None = None,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, Any]:
    """Convert one PubMedQA study into a parent-blind `natlang.program/2` Neuralese lambda case."""
    _validate_bottleneck_mode(bottleneck_mode)
    pubid = str(item['pubid'])
    study_id = f'pubmed-{pubid}'
    group = str(item.get('group') or f'pubmedqa:{pubid}')
    sections = list(item['sections'])
    section_ids = [str(s['section_id']) for s in sections]
    expected = str(item['answer'])
    if expected not in PUBMED_VERDICTS:
        raise ValueError(f'unexpected PubMedQA verdict {expected!r}')

    program_files = build_pubmed_program_files(bottleneck_mode=bottleneck_mode)
    root_text = program_files['adjudicate_study.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'adjudicate_study.nl'}
    study_service = build_pubmed_service(study_id, sections)

    eff_split = _case_split_label(split or str(item.get('split') or 'train'))
    wrong = [v for v in PUBMED_VERDICTS if v != expected]
    episode_budget = max(16, 2 * (1 + len(sections) * 2 + 1))

    case = make_case(
        source=SOURCE,
        family=PUBMED_FAMILY,
        shape=f'pubmed-blind-{bottleneck_mode}-s{len(sections)}',
        upstream='qiaojin/PubMedQA',
        upstream_id=pubid,
        upstream_split=str(item.get('split') or 'train'),
        unit=group,
        groups=[group],
        root_name='adjudicate_study',
        args={'study_id': 'string', 'question': 'string', 'section_ids': 'string[]'},
        returns='StudyVerdict',
        instruction='',
        inputs={'study_id': study_id, 'question': str(item['question']), 'section_ids': section_ids},
        expected=expected,
        oracle='exact',
        level=2 if expected == 'maybe' else 1,
        license_='MIT',
        services={'study': study_service},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=[],
        neuralese_room='inspect_section -> Neuralese<SectionNote>[] -> render_verdict',
        difficulty=f'sections-{len(sections)}-{expected}',
        extra_semantics={
            'service_scopes': {'study': ['adjudicate_study/inspect_section.nl']},
            'episode_model_calls': episode_budget,
        },
        split=eff_split,
        framing=f'neuralese-privileged-{bottleneck_mode}',
    )

    case['semantics']['files']['adjudicate_study.nl'] = root_text
    case['source_groups'] = [group]
    case['curriculum']['split_group'] = group
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = _pubmed_smoke_spec(expected, bottleneck_mode=bottleneck_mode)
    case['curriculum']['external']['bgkit_privileged'] = {
        'benchmark': BENCHMARK_NAME,
        'family': 'pubmed',
        'workflow_mode': 'neuralese_tree',
        'bottleneck_mode': bottleneck_mode,
        'pubid': pubid,
        'study_id': study_id,
        'section_count': len(sections),
        'raw_section_count': int(item.get('raw_section_count', len(sections))),
        'parent_blind': True,
    }
    return case


# ------------------------------------------------------------------ Family B: Repo Tree Navigation

BACKTICK_RE = re.compile(r'`([^`]+)`')
IDENT_RE = re.compile(r'[A-Za-z_][A-Za-z0-9_]{2,}')


def _question_kind(question: str) -> str:
    q = question.strip()
    if q.startswith('Which file defines the function'):
        return 'def_func'
    if q.startswith('Which file defines the class'):
        return 'def_class'
    if q.startswith('Which modules import'):
        return 'import'
    if q.startswith('Which files read the constant'):
        return 'const'
    if q.startswith('Which files read the environment variable'):
        return 'envvar'
    if q.startswith('Which files read the config key'):
        return 'config_key'
    if q.startswith('This repository has a bug:'):
        return 'bug_loc'
    return 'other'


def is_bug_loc_stem_leak(question: str, gold_path: str) -> bool:
    """Return True when a non-generic gold file stem (`len >= 4`) leaks verbatim in the bug message."""
    stem = Path(gold_path).stem.lower()
    if len(stem) < 4 or stem in GENERIC_FILE_STEMS:
        return False
    return stem in question.lower()


def window_file_content(
    content: str,
    question: str,
    *,
    max_chars: int = DEFAULT_MAX_FILE_CHARS,
) -> str:
    """Keep a file verbatim if <= `max_chars`; otherwise preserve an answer-centered window."""
    if len(content) <= max_chars:
        return content

    symbols = [s.strip() for s in BACKTICK_RE.findall(question) if s.strip()]
    match_pos = -1
    for sym in symbols:
        # Prefer definition sites (`def sym` / `class sym`) when present.
        for pat in (f'def {sym}', f'class {sym}', f'{sym} =', sym):
            pos = content.find(pat)
            if pos != -1:
                match_pos = pos
                break
        if match_pos != -1:
            break

    if match_pos == -1:
        # For bug-localization prompts without backticks, check distinctive identifiers.
        stop = {'This', 'repository', 'has', 'bug', 'Fix', 'Which', 'file', 'and', 'function', 'need', 'change', 'the', 'for', 'with', 'from', 'into'}
        tokens = [t for t in IDENT_RE.findall(question) if t not in stop and len(t) >= 4]
        for tok in sorted(tokens, key=len, reverse=True)[:6]:
            pos = content.lower().find(tok.lower())
            if pos != -1:
                match_pos = pos
                break

    if match_pos != -1:
        half = max_chars // 2
        start = max(0, match_pos - half)
        end = min(len(content), start + max_chars)
        if end - start < max_chars:
            start = max(0, end - max_chars)
        # Snap to clean line boundaries when feasible.
        if start > 0:
            nl = content.find('\n', start)
            if nl != -1 and nl < match_pos:
                start = nl + 1
        if end < len(content):
            nl = content.rfind('\n', match_pos, end)
            if nl != -1 and nl > match_pos:
                end = nl
        prefix = '# ... [truncated earlier lines] ...\n' if start > 0 else ''
        suffix = '\n# ... [truncated later lines] ...' if end < len(content) else ''
        return prefix + content[start:end] + suffix

    head_budget = int(max_chars * 0.68)
    tail_budget = max_chars - head_budget - 40
    return (
        content[:head_budget].rstrip()
        + '\n# ... [middle truncated] ...\n'
        + content[-max(200, tail_budget):].lstrip()
    )


def _dir_prefix(path: str) -> str:
    if '/' not in path:
        return '.'
    return path.rsplit('/', 1)[0]


def _top_prefix(path: str) -> str:
    if '/' not in path:
        return '.'
    return path.split('/', 1)[0]


def partition_repo_subtrees(
    repo: str,
    paths: Sequence[str],
    contents_by_path: Mapping[str, str],
    gold_path: str,
    question: str,
    *,
    num_subtrees: int = len(SUBTREE_SLOTS),
    max_files_per_subtree: int = DEFAULT_MAX_FILES_PER_SUBTREE,
    max_file_chars: int = DEFAULT_MAX_FILE_CHARS,
    max_subtree_chars: int = DEFAULT_MAX_SUBTREE_CHARS,
    seed: int = 20261203,
) -> tuple[list[dict[str, Any]], str]:
    """Partition a repository slice into `num_subtrees` disjoint directory-coherent subtrees.

    Always preserves `gold_path` inside its real directory subtree alongside sibling files and
    3 distractor subtrees from the same repository (prioritizing same-top-level-package or
    symbol-mentioning distractors). Subtree slot IDs (`st-1`..`st-4`) are deterministically
    shuffled so the gold subtree is uniformly balanced across slots.
    """
    if num_subtrees != len(SUBTREE_SLOTS):
        raise ValueError(f'num_subtrees must equal {len(SUBTREE_SLOTS)}, got {num_subtrees}')
    unique_paths = list(dict.fromkeys(str(p) for p in paths if p in contents_by_path))
    if gold_path not in contents_by_path:
        raise ValueError(f'gold_path {gold_path!r} missing from contents_by_path for {repo}')
    if gold_path not in unique_paths:
        unique_paths.insert(0, gold_path)
    if len(unique_paths) < num_subtrees:
        raise ValueError(f'repo {repo} has only {len(unique_paths)} files, fewer than {num_subtrees}')

    rng = random.Random(f'{seed}|{repo}|{question}|{gold_path}')
    gold_dir = _dir_prefix(gold_path)
    gold_top = _top_prefix(gold_path)
    symbols = [s.strip() for s in BACKTICK_RE.findall(question) if s.strip()]

    by_dir: dict[str, list[str]] = collections.defaultdict(list)
    for p in unique_paths:
        by_dir[_dir_prefix(p)].append(p)

    # 1. Build gold subtree: gold file + up to (max_files_per_subtree - 1) sibling files from gold_dir.
    gold_siblings = [p for p in by_dir[gold_dir] if p != gold_path]
    rng.shuffle(gold_siblings)
    # Keep enough files outside the gold subtree so the remaining 3 subtrees are guaranteed non-empty.
    other_pool_size = len(unique_paths) - 1
    max_gold_siblings = min(max_files_per_subtree - 1, max(0, other_pool_size - (num_subtrees - 1)))

    gold_files: list[dict[str, str]] = []
    gold_text = window_file_content(contents_by_path[gold_path], question, max_chars=max_file_chars)
    gold_files.append({'path': gold_path, 'content': gold_text})
    gold_chars = len(gold_text)
    used_paths = {gold_path}
    for sib in gold_siblings:
        if len(gold_files) >= 1 + max_gold_siblings:
            break
        remaining_budget = max_subtree_chars - gold_chars
        if remaining_budget < 400:
            break
        sib_text = window_file_content(
            contents_by_path[sib], question, max_chars=min(max_file_chars, remaining_budget),
        )
        gold_files.append({'path': sib, 'content': sib_text})
        gold_chars += len(sib_text)
        used_paths.add(sib)

    # 2. Build 3 distractor subtrees from remaining files, preferring distinct real directories
    #    (same top-level package or symbol-referencing files first as realistic hard distractors).
    remaining_by_dir: dict[str, list[str]] = collections.defaultdict(list)
    for p in unique_paths:
        if p not in used_paths:
            remaining_by_dir[_dir_prefix(p)].append(p)

    def _dir_priority(d: str) -> tuple[int, int, str]:
        d_files = remaining_by_dir[d]
        mentions_sym = 1 if (symbols and any(any(sym in contents_by_path[p] for sym in symbols) for p in d_files[:6])) else 0
        same_top = 1 if _top_prefix(d_files[0]) == gold_top else 0
        # Sort descending by (mentions_sym, same_top), with deterministic random tie-break.
        tie = text_digest(f'{seed}|{repo}|{question}|{d}')[:8]
        return (-mentions_sym, -same_top, tie)

    candidate_dirs = sorted(remaining_by_dir.keys(), key=_dir_priority)
    distractor_groups: list[tuple[str, list[str]]] = []

    if len(candidate_dirs) >= num_subtrees - 1:
        for d in candidate_dirs[: num_subtrees - 1]:
            d_files = list(remaining_by_dir[d])
            rng.shuffle(d_files)
            distractor_groups.append((d, d_files[:max_files_per_subtree]))
    else:
        # Repo has < 4 distinct directories: partition remaining files into 3 disjoint non-empty chunks.
        rem_files = [p for p in unique_paths if p not in used_paths]
        rng.shuffle(rem_files)
        needed = num_subtrees - 1
        # Cap total distractor files to needed * max_files_per_subtree while keeping every chunk non-empty.
        selected = rem_files[: needed * max_files_per_subtree]
        buckets: list[list[str]] = [[] for _ in range(needed)]
        for i, p in enumerate(selected):
            buckets[i % needed].append(p)
        for idx, b in enumerate(buckets):
            label = f'{_dir_prefix(b[0])}#part-{idx + 1}'
            distractor_groups.append((label, b))

    raw_subtrees: list[dict[str, Any]] = [
        {'directory': gold_dir, 'files': gold_files, 'is_gold': True},
    ]
    for d_label, d_paths in distractor_groups:
        st_files: list[dict[str, str]] = []
        st_chars = 0
        for p in d_paths:
            if st_files and max_subtree_chars - st_chars < 400:
                break
            budget = min(max_file_chars, max(400, max_subtree_chars - st_chars))
            txt = window_file_content(contents_by_path[p], question, max_chars=budget)
            st_files.append({'path': p, 'content': txt})
            st_chars += len(txt)
        raw_subtrees.append({'directory': d_label, 'files': st_files, 'is_gold': False})

    rng.shuffle(raw_subtrees)
    subtrees: list[dict[str, Any]] = []
    gold_subtree_id = ''
    for slot_id, st in zip(SUBTREE_SLOTS, raw_subtrees):
        if st['is_gold']:
            gold_subtree_id = slot_id
        subtrees.append({
            'subtree_id': slot_id,
            'directory': st['directory'],
            'files': st['files'],
        })
    assert gold_subtree_id in SUBTREE_SLOTS
    return subtrees, gold_subtree_id


def load_heldout_repo_names(bgkit_tasks_dir: str | Path | None = None) -> frozenset[str]:
    """Load the official `eval_repos_heldout.txt` repository holdout list."""
    root = Path(bgkit_tasks_dir) if bgkit_tasks_dir is not None else default_bgkit_tasks_dir()
    path = root / 'eval_repos_heldout.txt'
    if not path.exists():
        raise FileNotFoundError(f'missing heldout repo list: {path}')
    return frozenset(line.strip() for line in path.read_text(encoding='utf-8').splitlines() if line.strip())


def load_repo_tree(
    bgkit_tasks_dir: str | Path | None = None,
    *,
    splits: Sequence[str] = ('train', 'dev', 'confirm'),
    limit_per_split: Mapping[str, int | None] | None = None,
    max_per_repo: int | None = 4,
    seed: int = 20261203,
    tokenizer_path: str | Path | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load `repo_tree_v6` + `repo_tree_v6_heldout` items with strict repo-level split disjointness.

    Decodes file contents lazily ONLY for the repositories actually selected in `splits`,
    keeping split builds fast (<1-2 s for typical benchmark sizes) and 100% NVMe-local.
    """
    import pyarrow.parquet as pq
    from tokenizers import Tokenizer

    root = Path(bgkit_tasks_dir) if bgkit_tasks_dir is not None else default_bgkit_tasks_dir()
    heldout_repos = load_heldout_repo_names(root)

    tok_file = Path(tokenizer_path) if tokenizer_path is not None else default_lfm25_tokenizer_path()
    if tok_file is None or not tok_file.exists():
        raise FileNotFoundError(
            'LFM2.5 tokenizer.json not found; set NATLANG_BGKIT_TOKENIZER or pass tokenizer_path'
        )

    train_q_path = root / 'repo_tree_v6.parquet'
    train_r_path = root / 'repo_tree_v6.parquet.repos.parquet'
    held_q_path = root / 'repo_tree_v6_heldout.parquet'
    held_r_path = root / 'repo_tree_v6_heldout.parquet.repos.parquet'
    for p in (train_q_path, train_r_path, held_q_path, held_r_path):
        if not p.exists():
            raise FileNotFoundError(f'missing repo_tree_v6 file: {p}')

    main_rows = pq.read_table(train_q_path).to_pylist()
    held_rows = pq.read_table(held_q_path).to_pylist()

    # Enforce strict repo-level barriers before selection and filter bug-loc file-stem leaks.
    by_split: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
    train_repo_set: set[str] = set()
    dev_repo_set: set[str] = set()
    confirm_repo_set: set[str] = set()
    skipped_stem_leaks = 0

    for idx, r in enumerate(main_rows):
        repo = str(r['repo']).strip()
        if int(r['n_files']) < len(SUBTREE_SLOTS):
            continue
        if repo in heldout_repos:
            raise AssertionError(f'heldout repo {repo!r} appeared inside repo_tree_v6.parquet')
        question = str(r['question']).strip()
        answer = str(r['answer']).strip()
        if _question_kind(question) == 'bug_loc' and is_bug_loc_stem_leak(question, answer):
            skipped_stem_leaks += 1
            continue
        sp = 'train' if r['split'] == 'train' else 'dev'
        if sp == 'train':
            train_repo_set.add(repo)
        else:
            dev_repo_set.add(repo)
        by_split[sp].append({
            'row_index': idx,
            'source_file': 'repo_tree_v6.parquet',
            'repos_file': train_r_path,
            'repo': repo,
            'question': question,
            'answer': answer,
            'n_files': int(r['n_files']),
            'upstream_split': str(r['split']),
            'split': sp,
        })

    if train_repo_set & dev_repo_set:
        raise AssertionError(f'repo overlap between train and dev: {sorted(train_repo_set & dev_repo_set)[:5]}')

    for idx, r in enumerate(held_rows):
        repo = str(r['repo']).strip()
        if int(r['n_files']) < len(SUBTREE_SLOTS):
            continue
        if repo in train_repo_set or repo in dev_repo_set:
            raise AssertionError(f'heldout repo {repo!r} overlaps train/dev')
        question = str(r['question']).strip()
        answer = str(r['answer']).strip()
        if _question_kind(question) == 'bug_loc' and is_bug_loc_stem_leak(question, answer):
            skipped_stem_leaks += 1
            continue
        confirm_repo_set.add(repo)
        by_split['confirm'].append({
            'row_index': idx,
            'source_file': 'repo_tree_v6_heldout.parquet',
            'repos_file': held_r_path,
            'repo': repo,
            'question': question,
            'answer': answer,
            'n_files': int(r['n_files']),
            'upstream_split': str(r['split']),
            'split': 'confirm',
        })

    # Select balanced questions per split (capping per repo so diversity stays high).
    selected: list[dict[str, Any]] = []
    wanted_splits = tuple(splits)
    for sp in wanted_splits:
        pool = list(by_split.get(sp, ()))
        rng = random.Random(f'{seed}|repo_tree|{sp}')
        rng.shuffle(pool)
        per_repo_counts: collections.Counter[str] = collections.Counter()
        cap = (limit_per_split or {}).get(sp)
        chosen: list[dict[str, Any]] = []
        for entry in pool:
            if max_per_repo is not None and max_per_repo > 0 and per_repo_counts[entry['repo']] >= max_per_repo:
                continue
            per_repo_counts[entry['repo']] += 1
            chosen.append(entry)
            if cap is not None and cap > 0 and len(chosen) >= cap:
                break
        chosen.sort(key=lambda e: (e['repo'], e['row_index']))
        selected.extend(chosen)

    # Decode ONLY the repositories needed by the selected items.
    needed_by_file: dict[Path, set[str]] = collections.defaultdict(set)
    for entry in selected:
        needed_by_file[entry['repos_file']].add(entry['repo'])

    tokenizer = Tokenizer.from_file(str(tok_file))
    decoded_repos: dict[str, tuple[list[str], dict[str, str]]] = {}
    for repos_file, needed_repos in needed_by_file.items():
        tbl = pq.read_table(
            repos_file,
            columns=['repo', 'paths', 'file_ids'],
            filters=[('repo', 'in', sorted(needed_repos))],
        )
        for r in tbl.to_pylist():
            repo = str(r['repo']).strip()
            if repo not in needed_repos:
                continue
            paths = [str(p) for p in r['paths']]
            fids = r['file_ids']
            contents = {
                p: tokenizer.decode(ids, skip_special_tokens=False)
                for p, ids in zip(paths, fids)
            }
            decoded_repos[repo] = (paths, contents)

    items: list[dict[str, Any]] = []
    for entry in selected:
        repo = entry['repo']
        if repo not in decoded_repos:
            continue
        paths, contents = decoded_repos[repo]
        if entry['answer'] not in contents or len(paths) < len(SUBTREE_SLOTS):
            continue
        items.append({
            'id': f'{repo}:{entry["row_index"]}',
            'repo': repo,
            'group': f'git:{repo}',
            'split': entry['split'],
            'upstream_split': entry['upstream_split'],
            'question': entry['question'],
            'answer_path': entry['answer'],
            'question_kind': _question_kind(entry['question']),
            'paths': paths,
            'contents_by_path': contents,
        })

    split_counts = collections.Counter(item['split'] for item in items)
    meta = {
        'eval_repos_heldout_count': len(heldout_repos),
        'skipped_bug_loc_stem_leak': skipped_stem_leaks,
        'total_available': {k: len(v) for k, v in by_split.items()},
        'available_repos': {
            'train': len(train_repo_set),
            'dev': len(dev_repo_set),
            'confirm': len(confirm_repo_set),
        },
        'train_repos': sorted(train_repo_set),
        'dev_repos': sorted(dev_repo_set),
        'selected_counts': dict(sorted(split_counts.items())),
        'decoded_repo_count': len(decoded_repos),
    }
    return items, meta


def build_repo_service(repo_name: str, subtrees: Sequence[Mapping[str, Any]]) -> str:
    """Build the read-only `repo` TypeScript host service shared by both workflow modes."""
    st_map: dict[str, dict[str, Any]] = {}
    file_map: dict[str, str] = {}
    for st in subtrees:
        sid = str(st['subtree_id'])
        files = [{'path': str(f['path']), 'content': str(f['content'])} for f in st['files']]
        st_map[sid] = {'directory': str(st['directory']), 'files': files}
        for f in files:
            file_map[f['path']] = f['content']
    return (
        REPO_SERVICE_TEMPLATE
        .replace('__REPO_NAME__', json.dumps(repo_name))
        .replace('__SUBTREES__', json.dumps(st_map, ensure_ascii=False))
        .replace('__FILES__', json.dumps(file_map, ensure_ascii=False))
    )


def build_repo_program_files(
    *,
    workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build the Natlang program files for `repo_tree` in either `neuralese_tree` or `flat_agentic` mode."""
    _validate_repo_workflow_mode(workflow_mode)
    _validate_bottleneck_mode(bottleneck_mode)

    if workflow_mode == 'flat_agentic':
        flat_root = _nl_file_with_header(
            args={'repo_name': 'string', 'question': 'string', 'subtree_ids': 'string[]'},
            returns='string',
            body=(
                'Locate the exact repository-relative file path in `repo_name` that answers `question`.\n\n'
                'You have direct read-only access to the `repo` host service (`repo.list_subtrees()`, '
                '`repo.list_files({ subtree_id })`, `repo.read_subtree({ subtree_id })`, and '
                '`repo.read_file({ path })`). Inspect the candidate subtrees and files directly in eval, '
                'verify which file defines the queried symbol, reads the queried key/constant/env var, '
                'imports the queried module, or needs the bug fix, and return ONLY that exact '
                'repository-relative file path string.'
            ),
        )
        return {'locate_in_repo.nl': flat_root}

    strict = bottleneck_mode == 'strict_handle'
    note_t = STRICT_SUBTREE_NOTE_T if strict else STRUCTURED_SUBTREE_NOTE_T
    root_types = {
        'SubtreeSlot': SUBTREE_SLOT_T,
        'SubtreeNote': note_t,
    }
    child_types = {'SubtreeNote': note_t}

    locate_in_repo = _nl_file_with_header(
        args={'repo_name': 'string', 'question': 'string', 'subtree_ids': 'string[]'},
        returns='SubtreeSlot',
        types=root_types,
        body=(
            'Identify which candidate repository subtree in `subtree_ids` holds the file that answers `question` '
            'for repository `repo_name`.\n\n'
            'You do NOT have direct access to raw repository files (the read-only `repo` service is scoped '
            'exclusively to `inspect_subtree`). Orchestrate the search in one eval:\n'
            '1. Run `const notes = await Promise.all(subtree_ids.map(id => inspect_subtree(repo_name, id, question)));` '
            'to inspect every subtree in parallel as `Neuralese<SubtreeNote>` values.\n'
            '2. Call `const winner = (await decide(select_subtree, question, notes)).value;` passing ONLY '
            '`question` and `notes`.\n'
            '3. Return `winner`.'
        ),
    )

    if strict:
        inspect_body = (
            'Inspect one candidate subtree of repository `repo_name` and encode its code contents relevant to '
            '`question` into the returned private `Neuralese<SubtreeNote>` state.\n\n'
            '1. Read the raw source files of this subtree via `await repo.read_subtree({ subtree_id })`.\n'
            '2. Examine definitions, classes, imports, constants, config keys, environment variables, and logic '
            'bearing on `question` (distinguishing definitions from mere callers/references).\n'
            '3. Return ONLY `{ subtree_id, relevant }` (boolean `relevant` indicating whether this subtree '
            'contains code bearing on `question`); symbol locations and implementation details travel via the '
            'Neuralese state.'
        )
    else:
        inspect_body = (
            'Inspect one candidate subtree of repository `repo_name` and produce a private typed `Neuralese<SubtreeNote>` '
            'summarizing what files bear on `question`.\n\n'
            '1. Read the raw source files of this subtree via `await repo.read_subtree({ subtree_id })`.\n'
            '2. Record whether this subtree bears on `question` (`relevant`), any matching file paths '
            '(`matched_files`), and a concise `summary` of relevant definitions/imports/logic.\n'
            '3. Return `{ subtree_id, relevant, matched_files, summary }`.'
        )

    inspect_subtree = _nl_file_with_header(
        args={'repo_name': 'string', 'subtree_id': 'string', 'question': 'string'},
        returns='Neuralese<SubtreeNote>',
        types=child_types,
        body=inspect_body,
    )

    select_subtree = _nl_file_with_header(
        args={'question': 'string', 'notes': 'Neuralese<SubtreeNote>[]'},
        returns=SUBTREE_SLOT_T,
        types=child_types,
        readout='decision',
        body=(
            'Choose which repository subtree ("st-1", "st-2", "st-3", or "st-4") contains the file that '
            'answers `question`, using ONLY the per-subtree `Neuralese<SubtreeNote>` readings in `notes`.\n\n'
            'Distinguish the subtree that actually defines the requested symbol, reads the queried '
            'constant/env/config key, imports the target module, or holds the buggy implementation from '
            'subtrees that merely reference it.'
        ),
    )

    return {
        'locate_in_repo.nl': locate_in_repo,
        'locate_in_repo/inspect_subtree.nl': inspect_subtree,
        'locate_in_repo/select_subtree.nl': select_subtree,
    }


def _repo_smoke_spec(
    expected: str,
    *,
    workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, Any]:
    if workflow_mode == 'flat_agentic':
        flat_code = (
            'const files = await repo.list_files({});\n'
            f'const target = files.find(p => p === {json.dumps(expected)});\n'
            'if (!target) throw new Error("expected file not found in repo service");\n'
            'const content = await repo.read_file({ path: target });\n'
            'if (!content) throw new Error("empty file content");\n'
            'return target;'
        )
        return {
            'name': f'{BENCHMARK_NAME}_repo_flat',
            'program': 'locate-in-repo-flat',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['eval', {'code': flat_code, 'finish': True}]],
                'children': {},
            },
        }

    root_code = (
        'const notes = await Promise.all(subtree_ids.map(id => inspect_subtree(repo_name, id, question)));\n'
        'return (await decide(select_subtree, question, notes)).value;'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const files = await repo.read_subtree({ subtree_id });\n'
            'return { subtree_id, relevant: files.length > 0 };'
        )
    else:
        inspect_code = (
            'const files = await repo.read_subtree({ subtree_id });\n'
            'return { subtree_id, relevant: files.length > 0, '
            'matched_files: files.map(f => f.path), summary: `Inspected ${files.length} files` };'
        )
    return {
        'name': f'{BENCHMARK_NAME}_repo_tree',
        'program': 'locate-in-repo',
        'depth': 2,
        'producers': ['inspect_subtree'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 3,
        'smoke': {
            'root': [['eval', {'code': root_code, 'finish': True}]],
            'children': {
                'inspect_subtree': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'select_subtree': expected,
            },
        },
    }


def make_repo_case(
    item: Mapping[str, Any],
    *,
    split: str | None = None,
    workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    seed: int = 20261203,
) -> dict[str, Any]:
    """Convert one `repo_tree_v6` item into either a parent-blind Neuralese tree case or a flat agentic case."""
    _validate_repo_workflow_mode(workflow_mode)
    _validate_bottleneck_mode(bottleneck_mode)

    repo = str(item['repo'])
    question = str(item['question'])
    gold_path = str(item['answer_path'])
    group = str(item.get('group') or f'git:{repo}')
    subtrees, gold_subtree_id = partition_repo_subtrees(
        repo,
        item['paths'],
        item['contents_by_path'],
        gold_path,
        question,
        seed=seed,
    )
    subtree_ids = [st['subtree_id'] for st in subtrees]
    all_slice_paths = [f['path'] for st in subtrees for f in st['files']]
    repo_service = build_repo_service(repo, subtrees)
    program_files = build_repo_program_files(workflow_mode=workflow_mode, bottleneck_mode=bottleneck_mode)
    root_text = program_files['locate_in_repo.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'locate_in_repo.nl'}

    is_neuralese = workflow_mode == 'neuralese_tree'
    expected = gold_subtree_id if is_neuralese else gold_path
    if is_neuralese:
        wrong = [slot for slot in SUBTREE_SLOTS if slot != gold_subtree_id]
        family = REPO_TREE_FAMILY
        shape = f'repo-tree-{bottleneck_mode}-{item.get("question_kind", "loc")}'
        returns = 'SubtreeSlot'
        slice_ = 'nested_scoped'
        framing = f'neuralese-privileged-{bottleneck_mode}'
        neuralese_room = 'inspect_subtree -> Neuralese<SubtreeNote>[] -> select_subtree'
        extra_semantics: dict[str, Any] = {
            'service_scopes': {'repo': ['locate_in_repo/inspect_subtree.nl']},
            'episode_model_calls': 24,
        }
    else:
        wrong = [p for p in all_slice_paths if p != gold_path][:3]
        family = REPO_FLAT_FAMILY
        shape = f'repo-flat-{item.get("question_kind", "loc")}'
        returns = 'string'
        slice_ = 'observation_followup'
        framing = 'flat-agentic'
        neuralese_room = ''
        extra_semantics = {
            'episode_model_calls': 24,
        }

    eff_split = _case_split_label(split or str(item.get('split') or 'train'))
    q_kind = str(item.get('question_kind') or _question_kind(question))
    level = 3 if q_kind == 'bug_loc' else 2

    case = make_case(
        source=SOURCE,
        family=family,
        shape=shape,
        upstream='bgkit/repo_tree_v6',
        upstream_id=str(item['id']),
        upstream_split=str(item.get('upstream_split') or item.get('split') or 'train'),
        unit=group,
        groups=[group],
        root_name='locate_in_repo',
        args={'repo_name': 'string', 'question': 'string', 'subtree_ids': 'string[]'},
        returns=returns,
        instruction='',
        inputs={'repo_name': repo, 'question': question, 'subtree_ids': subtree_ids},
        expected=expected,
        oracle='exact',
        level=level,
        license_='LicenseRef-bgkit-github-repos',
        license_note='public GitHub repository source files curated in bgkit repo_tree_v6',
        services={'repo': repo_service},
        extra_files=extra_files,
        slice_=slice_,
        domain='relational' if is_neuralese else 'actor',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=[],
        neuralese_room=neuralese_room,
        difficulty=f'{q_kind}-files-{len(all_slice_paths)}',
        extra_semantics=extra_semantics,
        split=eff_split,
        framing=framing,
    )

    case['semantics']['files']['locate_in_repo.nl'] = root_text
    case['source_groups'] = [group]
    case['curriculum']['split_group'] = group
    if is_neuralese:
        case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = _repo_smoke_spec(
        expected, workflow_mode=workflow_mode, bottleneck_mode=bottleneck_mode,
    )
    case['curriculum']['external']['bgkit_privileged'] = {
        'benchmark': BENCHMARK_NAME,
        'family': 'repo_tree',
        'workflow_mode': workflow_mode,
        'bottleneck_mode': bottleneck_mode if is_neuralese else 'none',
        'repo': repo,
        'question_kind': q_kind,
        'gold_path': gold_path,
        'gold_subtree_id': gold_subtree_id,
        'subtree_files': {st['subtree_id']: [f['path'] for f in st['files']] for st in subtrees},
        'parent_blind': is_neuralese,
    }
    return case


# ------------------------------------------------------------------ Family C: Repo Localisation (bare git at parent_commit)

def _is_source_path(path: str) -> bool:
    return Path(path).suffix.lower() in SOURCE_CODE_EXTS


def _git_batch_read_blobs(
    repo_dir: Path,
    commit: str,
    paths: Sequence[str],
) -> dict[str, str]:
    """Read multiple UTF-8 file blobs from a bare git repo at `commit` in one `cat-file --batch` call."""
    if not paths:
        return {}
    specs = [f'{commit}:{p}' for p in paths]
    payload = ('\n'.join(specs) + '\n').encode('utf-8')
    proc = subprocess.run(
        ['git', '-C', str(repo_dir), 'cat-file', '--batch'],
        input=payload,
        capture_output=True,
        env=GIT_ENV,
        check=False,
    )
    if proc.returncode != 0:
        return {}
    buf = proc.stdout
    pos = 0
    out: dict[str, str] = {}
    for p in paths:
        nl = buf.find(b'\n', pos)
        if nl == -1:
            break
        header = buf[pos:nl].decode('utf-8', errors='replace')
        pos = nl + 1
        parts = header.split()
        if len(parts) >= 2 and parts[-1] == 'missing':
            continue
        if len(parts) < 3:
            break
        obj_type = parts[1]
        try:
            size = int(parts[2])
        except ValueError:
            break
        raw = buf[pos : pos + size]
        pos += size + 1  # skip trailing newline
        if obj_type != 'blob' or b'\x00' in raw or size > 400_000:
            continue
        text = raw.decode('utf-8', errors='replace')
        if text.strip():
            out[p] = text
    return out


def read_bare_git_snapshot(
    repo_dir: Path,
    parent_commit: str,
    gold_path: str,
    question: str,
    *,
    max_candidate_files: int = 24,
    seed: int = 20261203,
) -> tuple[list[str], dict[str, str]] | None:
    """Read a read-only UTF-8 snapshot of candidate source files at `parent_commit` (NO git history)."""
    if not repo_dir.is_dir():
        return None
    ls_proc = subprocess.run(
        ['git', '-C', str(repo_dir), 'ls-tree', '-r', '--name-only', parent_commit],
        capture_output=True,
        text=True,
        env=GIT_ENV,
        check=False,
    )
    if ls_proc.returncode != 0:
        return None
    all_paths = [line.strip() for line in ls_proc.stdout.splitlines() if line.strip()]
    if gold_path not in all_paths:
        return None

    gold_ext = Path(gold_path).suffix.lower()
    source_paths = [p for p in all_paths if _is_source_path(p) or p == gold_path]
    if len(source_paths) < len(SUBTREE_SLOTS):
        return None

    # Pre-select a compact directory-diverse candidate set before invoking `git cat-file --batch`.
    rng = random.Random(f'{seed}|git-snap|{parent_commit}|{gold_path}|{question}')
    gold_dir = _dir_prefix(gold_path)
    gold_top = _top_prefix(gold_path)

    by_dir: dict[str, list[str]] = collections.defaultdict(list)
    for p in source_paths:
        by_dir[_dir_prefix(p)].append(p)

    selected: list[str] = [gold_path]
    gold_sibs = [p for p in by_dir[gold_dir] if p != gold_path]
    rng.shuffle(gold_sibs)
    selected.extend(gold_sibs[:4])

    other_dirs = [d for d in by_dir if d != gold_dir]
    # Prefer same top-level package and same file extension for realistic hard distractors.
    other_dirs.sort(
        key=lambda d: (
            0 if _top_prefix(by_dir[d][0]) == gold_top else 1,
            0 if any(Path(p).suffix.lower() == gold_ext for p in by_dir[d][:4]) else 1,
            text_digest(f'{seed}|{parent_commit}|{d}')[:8],
        )
    )
    for d in other_dirs:
        if len(selected) >= max_candidate_files:
            break
        d_files = list(by_dir[d])
        rng.shuffle(d_files)
        for p in d_files[:3]:
            if len(selected) >= max_candidate_files:
                break
            if p not in selected:
                selected.append(p)

    # If repo had very few directories, top up from remaining source paths.
    if len(selected) < min(max_candidate_files, len(source_paths)):
        rem = [p for p in source_paths if p not in set(selected)]
        rng.shuffle(rem)
        selected.extend(rem[: max_candidate_files - len(selected)])

    blobs = _git_batch_read_blobs(repo_dir, parent_commit, selected)
    if gold_path not in blobs or len(blobs) < len(SUBTREE_SLOTS):
        return None
    kept_paths = [p for p in selected if p in blobs]
    return kept_paths, blobs


def _repo_loc_split_for_repo(
    repo: str,
    *,
    pinned_train_repos: frozenset[str] = frozenset(),
    pinned_dev_repos: frozenset[str] = frozenset(),
    salt: str = 'bgkit-privileged-repoloc-20261203',
) -> str:
    if repo in pinned_dev_repos:
        return 'dev'
    if repo in pinned_train_repos:
        return 'train'
    bucket = int(text_digest(f'{salt}|{repo}')[:8], 16) % 100
    return 'train' if bucket < 90 else 'dev'


def load_repo_localisation(
    bgkit_tasks_dir: str | Path | None = None,
    *,
    bgkit_repos_dir: str | Path | None = None,
    splits: Sequence[str] = ('train', 'dev', 'confirm'),
    limit_per_split: Mapping[str, int | None] | None = None,
    max_per_repo: int | None = 4,
    pinned_train_repos: Sequence[str] = (),
    pinned_dev_repos: Sequence[str] = (),
    seed: int = 20261203,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load real git bug-fix localisation tasks at `parent_commit` with strict defect filters.

    Enforces:
    - `len(files) == 1` AND `len(functions) == 1` (drops ambiguous multi-function commits)
    - `file_stem_in_message is not True` AND `not is_bug_loc_stem_leak(...)`
    - `repo not in eval_repos_heldout.txt` for `train`/`dev` (reserves heldout JSONL for `confirm`)
    - Read-only UTF-8 snapshot at `parent_commit` from `bgkit-data/repos` (NO git history/blame).
    """
    root = Path(bgkit_tasks_dir) if bgkit_tasks_dir is not None else default_bgkit_tasks_dir()
    repos_root = Path(bgkit_repos_dir) if bgkit_repos_dir is not None else default_bgkit_repos_dir()
    heldout_repos = load_heldout_repo_names(root)

    v3_path = root / 'repo_localisation_tasks_v3.jsonl'
    held_path = root / 'repo_localisation_tasks_heldout.jsonl'
    for p in (v3_path, held_path):
        if not p.exists():
            raise FileNotFoundError(f'missing repo_localisation file: {p}')

    pinned_train = frozenset(pinned_train_repos)
    pinned_dev = frozenset(pinned_dev_repos)

    by_split: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
    train_repos: set[str] = set()
    dev_repos: set[str] = set()
    confirm_repos: set[str] = set()
    stats = collections.Counter()

    def _ingest(path: Path, *, is_heldout: bool) -> None:
        with path.open(encoding='utf-8') as fh:
            for line_no, raw_line in enumerate(fh):
                if not raw_line.strip():
                    continue
                r = json.loads(raw_line)
                stats['raw_total'] += 1
                files = r.get('files') or []
                funcs = r.get('functions') or []
                if len(files) != 1 or len(funcs) != 1:
                    stats['skipped_multi_target'] += 1
                    continue
                gold_path = str(files[0]).strip()
                gold_func = str(funcs[0]).strip()
                question = str(r.get('question') or '').strip()
                if r.get('file_stem_in_message') is True or is_bug_loc_stem_leak(question, gold_path):
                    stats['skipped_stem_leak'] += 1
                    continue
                repo = str(r.get('repo') or '').strip()
                parent_commit = str(r.get('parent_commit') or '').strip()
                if not repo or not parent_commit or not gold_path:
                    stats['skipped_missing_fields'] += 1
                    continue
                if not is_heldout and repo in heldout_repos:
                    raise AssertionError(f'heldout repo {repo!r} appeared inside {path.name}')
                if is_heldout:
                    if repo in train_repos or repo in dev_repos:
                        raise AssertionError(f'heldout repo {repo!r} overlaps train/dev in repo_localisation')
                    sp = 'confirm'
                    confirm_repos.add(repo)
                else:
                    sp = _repo_loc_split_for_repo(
                        repo,
                        pinned_train_repos=pinned_train,
                        pinned_dev_repos=pinned_dev,
                    )
                    if sp == 'train':
                        train_repos.add(repo)
                    else:
                        dev_repos.add(repo)
                by_split[sp].append({
                    'task_id': str(r.get('task_id') or f'loc-{line_no}'),
                    'repo': repo,
                    'parent_commit': parent_commit,
                    'question': question,
                    'message': str(r.get('message') or '').strip(),
                    'answer_path': gold_path,
                    'answer_function': gold_func,
                    'upstream_split': 'eval' if is_heldout else 'train',
                    'split': sp,
                })

    _ingest(v3_path, is_heldout=False)
    _ingest(held_path, is_heldout=True)

    if train_repos & dev_repos:
        raise AssertionError(f'repo overlap between train and dev in repo_localisation: {sorted(train_repos & dev_repos)[:5]}')

    items: list[dict[str, Any]] = []
    skipped_git_unavailable = 0
    for sp in tuple(splits):
        pool = list(by_split.get(sp, ()))
        rng = random.Random(f'{seed}|repo_localisation|{sp}')
        rng.shuffle(pool)
        cap = (limit_per_split or {}).get(sp)
        per_repo_counts: collections.Counter[str] = collections.Counter()
        chosen: list[dict[str, Any]] = []
        for entry in pool:
            repo = entry['repo']
            if max_per_repo is not None and max_per_repo > 0 and per_repo_counts[repo] >= max_per_repo:
                continue
            snap = read_bare_git_snapshot(
                repos_root / repo,
                entry['parent_commit'],
                entry['answer_path'],
                entry['question'],
                seed=seed,
            )
            if snap is None:
                skipped_git_unavailable += 1
                continue
            paths, contents = snap
            per_repo_counts[repo] += 1
            chosen.append({
                'id': f'{repo}:{entry["task_id"]}',
                'task_id': entry['task_id'],
                'repo': repo,
                'group': f'git:{repo}',
                'parent_commit': entry['parent_commit'],
                'split': sp,
                'upstream_split': entry['upstream_split'],
                'question': entry['question'],
                'message': entry['message'],
                'answer_path': entry['answer_path'],
                'answer_function': entry['answer_function'],
                'question_kind': 'bug_loc',
                'paths': paths,
                'contents_by_path': contents,
            })
            if cap is not None and cap > 0 and len(chosen) >= cap:
                break
        chosen.sort(key=lambda e: (e['repo'], e['task_id']))
        items.extend(chosen)

    split_counts = collections.Counter(item['split'] for item in items)
    meta = {
        'eval_repos_heldout_count': len(heldout_repos),
        'filter_stats': dict(sorted(stats.items())),
        'skipped_git_unavailable': skipped_git_unavailable,
        'filtered_available': {k: len(v) for k, v in by_split.items()},
        'available_repos': {
            'train': len(train_repos),
            'dev': len(dev_repos),
            'confirm': len(confirm_repos),
        },
        'selected_counts': dict(sorted(split_counts.items())),
    }
    return items, meta


def build_flat_repo_localisation_service(repo_name: str, subtrees: Sequence[Mapping[str, Any]]) -> str:
    """Build the read-only snapshot `repo` service with `search` for flat bug-fix localisation."""
    st_map: dict[str, dict[str, Any]] = {}
    file_map: dict[str, str] = {}
    for st in subtrees:
        sid = str(st['subtree_id'])
        files = [{'path': str(f['path']), 'content': str(f['content'])} for f in st['files']]
        st_map[sid] = {'directory': str(st['directory']), 'files': files}
        for f in files:
            file_map[f['path']] = f['content']
    return (
        FLAT_REPO_LOCALISATION_SERVICE_TEMPLATE
        .replace('__REPO_NAME__', json.dumps(repo_name))
        .replace('__SUBTREES__', json.dumps(st_map, ensure_ascii=False))
        .replace('__FILES__', json.dumps(file_map, ensure_ascii=False))
    )


def make_repo_localisation_case(
    item: Mapping[str, Any],
    *,
    split: str | None = None,
    workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    seed: int = 20261203,
) -> dict[str, Any]:
    """Convert one bare-git `repo_localisation` item into a parent-blind Neuralese or flat agentic case."""
    _validate_repo_workflow_mode(workflow_mode)
    _validate_bottleneck_mode(bottleneck_mode)

    repo = str(item['repo'])
    question = str(item['question'])
    gold_path = str(item['answer_path'])
    gold_func = str(item.get('answer_function') or '')
    group = str(item.get('group') or f'git:{repo}')
    subtrees, gold_subtree_id = partition_repo_subtrees(
        repo,
        item['paths'],
        item['contents_by_path'],
        gold_path,
        question,
        seed=seed,
    )
    subtree_ids = [st['subtree_id'] for st in subtrees]
    all_slice_paths = [f['path'] for st in subtrees for f in st['files']]

    is_neuralese = workflow_mode == 'neuralese_tree'
    repo_service = (
        build_repo_service(repo, subtrees)
        if is_neuralese
        else build_flat_repo_localisation_service(repo, subtrees)
    )
    program_files = build_repo_program_files(workflow_mode=workflow_mode, bottleneck_mode=bottleneck_mode)
    if not is_neuralese:
        program_files['locate_in_repo.nl'] = _nl_file_with_header(
            args={'repo_name': 'string', 'question': 'string', 'subtree_ids': 'string[]'},
            returns='string',
            body=(
                'Locate the exact repository-relative file path in `repo_name` that needs to change to fix the bug '
                'described in `question`.\n\n'
                'You have direct read-only access to the `repo` snapshot service (`repo.list_subtrees()`, '
                '`repo.list_files({ subtree_id })`, `repo.search({ query })`, `repo.read_subtree({ subtree_id })`, '
                'and `repo.read_file({ path })`). Inspect the files directly in eval and return ONLY that exact '
                'repository-relative file path string.'
            ),
        )
    root_text = program_files['locate_in_repo.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'locate_in_repo.nl'}

    expected = gold_subtree_id if is_neuralese else gold_path
    if is_neuralese:
        wrong = [slot for slot in SUBTREE_SLOTS if slot != gold_subtree_id]
        family = REPO_LOC_FAMILY
        shape = f'repo-loc-{bottleneck_mode}'
        returns = 'SubtreeSlot'
        slice_ = 'nested_scoped'
        framing = f'neuralese-privileged-{bottleneck_mode}'
        neuralese_room = 'inspect_subtree -> Neuralese<SubtreeNote>[] -> select_subtree'
        extra_semantics: dict[str, Any] = {
            'service_scopes': {'repo': ['locate_in_repo/inspect_subtree.nl']},
            'episode_model_calls': 24,
        }
    else:
        wrong = [p for p in all_slice_paths if p != gold_path][:3]
        family = REPO_LOC_FLAT_FAMILY
        shape = 'repo-loc-flat'
        returns = 'string'
        slice_ = 'observation_followup'
        framing = 'flat-agentic'
        neuralese_room = ''
        extra_semantics = {
            'episode_model_calls': 24,
        }

    eff_split = _case_split_label(split or str(item.get('split') or 'train'))
    case = make_case(
        source=SOURCE,
        family=family,
        shape=shape,
        upstream='bgkit/repo_localisation_v3',
        upstream_id=str(item['id']),
        upstream_split=str(item.get('upstream_split') or item.get('split') or 'train'),
        unit=group,
        groups=[group],
        root_name='locate_in_repo',
        args={'repo_name': 'string', 'question': 'string', 'subtree_ids': 'string[]'},
        returns=returns,
        instruction='',
        inputs={'repo_name': repo, 'question': question, 'subtree_ids': subtree_ids},
        expected=expected,
        oracle='exact',
        level=3,
        license_='LicenseRef-bgkit-github-repos',
        license_note='public GitHub repository snapshots at parent_commit curated in bgkit repo_localisation_v3',
        services={'repo': repo_service},
        extra_files=extra_files,
        slice_=slice_,
        domain='relational' if is_neuralese else 'actor',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=[],
        neuralese_room=neuralese_room,
        difficulty=f'bug_loc-files-{len(all_slice_paths)}',
        extra_semantics=extra_semantics,
        split=eff_split,
        framing=framing,
    )

    case['semantics']['files']['locate_in_repo.nl'] = root_text
    case['source_groups'] = [group]
    case['curriculum']['split_group'] = group
    if is_neuralese:
        case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = _repo_smoke_spec(
        expected, workflow_mode=workflow_mode, bottleneck_mode=bottleneck_mode,
    )
    case['curriculum']['external']['bgkit_privileged'] = {
        'benchmark': BENCHMARK_NAME,
        'family': 'repo_localisation',
        'workflow_mode': workflow_mode,
        'bottleneck_mode': bottleneck_mode if is_neuralese else 'none',
        'repo': repo,
        'parent_commit': str(item.get('parent_commit') or ''),
        'question_kind': 'bug_loc',
        'gold_path': gold_path,
        'gold_function': gold_func,
        'gold_subtree_id': gold_subtree_id,
        'subtree_files': {st['subtree_id']: [f['path'] for f in st['files']] for st in subtrees},
        'parent_blind': is_neuralese,
        'git_history_exposed': False,
    }
    return case


# ------------------------------------------------------------------ Family D: Verbatim-Verified Memory (memory_qa_s2_ua)

ASKED_ON_RE = re.compile(r'^\(asked on [^()]*(?:\([^()]*\)[^()]*)*\)\s*')


def _session_header(text: str, idx: int) -> str:
    first = text.splitlines()[0].strip() if text.strip() else ''
    return first[:100] if first else f'session-{idx + 1}'


def _window_memory_session(text: str, needle: str | None, *, max_chars: int = DEFAULT_MAX_MEMORY_SESSION_CHARS) -> str:
    if len(text) <= max_chars:
        return text
    header = _session_header(text, 0)
    if needle:
        pos = text.lower().find(needle.lower())
        if pos != -1:
            half = max_chars // 2
            start = max(0, pos - half)
            end = min(len(text), start + max_chars)
            if end - start < max_chars:
                start = max(0, end - max_chars)
            body = text[start:end]
            if start > 0 and not body.startswith(header):
                return f'{header}\n...\n{body}'
            return body
    return text[:max_chars].rstrip()


def coalesce_memory_sessions(
    sessions: Sequence[str],
    target: str,
    qtype: str,
    *,
    max_chunk_chars: int = DEFAULT_MAX_MEMORY_CHUNK_CHARS,
    max_session_chars: int = DEFAULT_MAX_MEMORY_SESSION_CHARS,
) -> tuple[list[dict[str, Any]], str]:
    """Coalesce chronological sessions into 4 bounded chunks (`ch-1..ch-4`) and compute gold slot.

    - `qtype == 'abstention'` -> gold slot is `'not_mentioned'`.
    - Verbatim non-abstention -> guarantees answer-bearing session(s) are preserved intact and
      returns the latest chronological chunk (`ch-1..ch-4`) containing the exact verbatim answer.
    """
    cleaned = [str(s).strip() for s in sessions if str(s).strip()]
    if len(cleaned) < len(MEMORY_CHUNK_IDS):
        raise ValueError(f'memory episode requires >= {len(MEMORY_CHUNK_IDS)} sessions, got {len(cleaned)}')

    n = len(cleaned)
    n_chunks = len(MEMORY_CHUNK_IDS)
    is_abstention = qtype == 'abstention'
    needle = None if is_abstention else target.strip()
    needle_low = needle.lower() if needle else ''

    # Partition session indices into 4 contiguous chronological slices.
    slices: list[list[int]] = []
    for k in range(n_chunks):
        lo = (n * k) // n_chunks
        hi = (n * (k + 1)) // n_chunks
        slices.append(list(range(lo, hi)))

    chunks: list[dict[str, Any]] = []
    gold_slot = 'not_mentioned'

    for chunk_id, idxs in zip(MEMORY_CHUNK_IDS, slices):
        hit_idxs = [i for i in idxs if needle_low and needle_low in cleaned[i].lower()]
        # Always include answer-bearing sessions first (if any), then chronological neighbors within budget.
        chosen_idxs: list[int] = []
        chosen_set: set[int] = set()
        used_chars = 0

        for i in hit_idxs:
            txt = _window_memory_session(cleaned[i], needle, max_chars=max_session_chars)
            if chosen_idxs and used_chars + len(txt) > max_chunk_chars:
                continue
            chosen_idxs.append(i)
            chosen_set.add(i)
            used_chars += len(txt)

        # Sample evenly across remaining indices in this slice to stay representative and bounded.
        remaining = [i for i in idxs if i not in chosen_set]
        if remaining:
            step = max(1, len(remaining) // 4)
            ordered_rem = remaining[::step] + [i for i in remaining if i not in set(remaining[::step])]
            for i in ordered_rem:
                txt = _window_memory_session(cleaned[i], None, max_chars=max_session_chars)
                if chosen_idxs and used_chars + len(txt) > max_chunk_chars:
                    if len(chosen_idxs) >= 1:
                        continue
                chosen_idxs.append(i)
                chosen_set.add(i)
                used_chars += len(txt)
                if used_chars >= max_chunk_chars:
                    break

        chosen_idxs.sort()
        chunk_sessions = []
        for i in chosen_idxs:
            is_hit = i in set(hit_idxs)
            txt = _window_memory_session(cleaned[i], needle if is_hit else None, max_chars=max_session_chars)
            chunk_sessions.append({
                'session_id': f'sess-{i + 1:03d}',
                'header': _session_header(cleaned[i], i),
                'text': txt,
            })
        if hit_idxs and any(needle_low in s['text'].lower() for s in chunk_sessions):
            gold_slot = chunk_id

        first_hdr = chunk_sessions[0]['header']
        last_hdr = chunk_sessions[-1]['header']
        chunks.append({
            'chunk_id': chunk_id,
            'date_range': f'{first_hdr} .. {last_hdr}' if first_hdr != last_hdr else first_hdr,
            'sessions': chunk_sessions,
        })

    if not is_abstention and gold_slot == 'not_mentioned':
        raise ValueError(f'verbatim target {target!r} not preserved in any chunk')
    return chunks, gold_slot


def _memory_split_for_episode(ep: int, upstream_split: str, *, salt: str = 'bgkit-privileged-memory-20261203') -> str:
    if upstream_split != 'train':
        return 'confirm'
    bucket = int(text_digest(f'{salt}|{ep}')[:8], 16) % 100
    if bucket < 85:
        return 'train'
    if bucket < 95:
        return 'dev'
    return 'confirm'


def load_memory_verbatim(
    bgkit_tasks_dir: str | Path | None = None,
    *,
    splits: Sequence[str] = ('train', 'dev', 'confirm'),
    limit_per_split: Mapping[str, int | None] | None = None,
    exclude_v2_pairs: bool = True,
    seed: int = 20261203,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Load verbatim-verified + abstention episodes from `memory_qa_s2_ua.parquet`.

    Strict guards:
    - Keeps ONLY `qtype == 'abstention'` OR non-abstention answers with `1 <= len(words) <= 6`
      occurring verbatim (case-insensitively) inside at least one session transcript.
    - Explicitly excludes `HELD_V3_MEMORY_EPISODES = {22544, 77644, 125155}` by bare numeric ID.
    - Deduplicates against `memory_qa_v2_pairs.parquet` episode IDs when `exclude_v2_pairs=True`.
    - Keys every item as `memory-episode:chronicles:<ep>`.
    """
    import pyarrow.parquet as pq

    root = Path(bgkit_tasks_dir) if bgkit_tasks_dir is not None else default_bgkit_tasks_dir()
    s2_path = root / 'memory_qa_s2_ua.parquet'
    if not s2_path.exists():
        raise FileNotFoundError(f'missing memory_qa_s2_ua.parquet: {s2_path}')

    v2_episodes: set[int] = set()
    v2_path = root / 'memory_qa_v2_pairs.parquet'
    if exclude_v2_pairs and v2_path.exists():
        for r in pq.read_table(v2_path, columns=['meta']).to_pylist():
            v2_episodes.add(int(json.loads(r['meta'])['episode']))

    stats = collections.Counter()
    by_split: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
    seen_episodes: set[int] = set()
    answer_pool: list[str] = []

    pf = pq.ParquetFile(s2_path)
    row_idx = 0
    for batch in pf.iter_batches(batch_size=256, columns=['context', 'prompt', 'target', 'split', 'meta']):
        for r in batch.to_pylist():
            idx = row_idx
            row_idx += 1
            stats['raw_total'] += 1
            meta = json.loads(r['meta'])
            ep = int(meta['episode'])
            if ep in HELD_V3_MEMORY_EPISODES:
                stats['excluded_held_v3'] += 1
                continue
            if ep in v2_episodes:
                stats['excluded_v2_pairs'] += 1
                continue
            if ep in seen_episodes:
                stats['skipped_duplicate_episode'] += 1
                continue

            qtype = str(meta.get('qtype') or '').strip()
            target = str(r['target'] or '').strip()
            if qtype != 'abstention':
                words = target.split()
                if not (1 <= len(words) <= 6):
                    stats['rejected_non_verbatim_or_long'] += 1
                    continue
                qa_tokens = [
                    w for w in re.sub(r'[^a-z0-9\s]+', ' ', target.lower()).split()
                    if w not in {'a', 'an', 'the'}
                ]
                if not qa_tokens:
                    stats['rejected_non_verbatim_or_long'] += 1
                    continue
                if target.lower() not in str(r['context']).lower():
                    stats['rejected_non_verbatim_or_long'] += 1
                    continue

            sessions = json.loads(r['context'])
            if not isinstance(sessions, list) or len(sessions) < len(MEMORY_CHUNK_IDS):
                stats['skipped_too_few_sessions'] += 1
                continue

            if qtype == 'abstention':
                stats['kept_abstention'] += 1
            else:
                t_low = target.lower()
                if not any(t_low in str(s).lower() for s in sessions):
                    stats['rejected_non_verbatim_or_long'] += 1
                    continue
                stats['kept_verbatim'] += 1
                answer_pool.append(target)

            seen_episodes.add(ep)
            raw_prompt = json.loads(r['prompt'])[0]
            question = ASKED_ON_RE.sub('', str(raw_prompt)).strip()
            asked_on = str(meta.get('asked_on') or '').strip()
            sp = _memory_split_for_episode(ep, str(r['split']))
            by_split[sp].append({
                'id': f'chronicles-{ep}:{idx}',
                'episode': ep,
                'group': f'memory-episode:chronicles:{ep}',
                'split': sp,
                'upstream_split': str(r['split']),
                'qtype': qtype,
                'asked_on': asked_on,
                'question': question,
                'target': MEMORY_ABSTENTION_ANSWER if qtype == 'abstention' else target,
                'raw_target': target,
                'sessions': sessions,
                'n_sessions': len(sessions),
            })

    items: list[dict[str, Any]] = []
    for sp in tuple(splits):
        pool = list(by_split.get(sp, ()))
        rng = random.Random(f'{seed}|memory_verbatim|{sp}')
        rng.shuffle(pool)
        cap = (limit_per_split or {}).get(sp)
        if cap is not None and cap > 0 and len(pool) > cap:
            pool = pool[:cap]
        pool.sort(key=lambda e: e['episode'])
        for entry in pool:
            entry['distractor_pool'] = answer_pool
        items.extend(pool)

    split_counts = collections.Counter(item['split'] for item in items)
    meta = {
        'held_v3_explicit_exclusions': sorted(HELD_V3_MEMORY_EPISODES),
        'v2_pairs_excluded_episode_count': len(v2_episodes),
        'filter_stats': dict(sorted(stats.items())),
        'filtered_available': {k: len(v) for k, v in by_split.items()},
        'selected_counts': dict(sorted(split_counts.items())),
    }
    return items, meta


def build_memory_service(episode_id: str, chunks: Sequence[Mapping[str, Any]]) -> str:
    """Build the read-only `memory` TypeScript host service shared by both workflow modes."""
    ch_map: dict[str, dict[str, Any]] = {}
    sess_map: dict[str, dict[str, str]] = {}
    for ch in chunks:
        cid = str(ch['chunk_id'])
        sess_list = [
            {'session_id': str(s['session_id']), 'header': str(s['header']), 'text': str(s['text'])}
            for s in ch['sessions']
        ]
        ch_map[cid] = {'date_range': str(ch['date_range']), 'sessions': sess_list}
        for s in sess_list:
            sess_map[s['session_id']] = {'chunk_id': cid, 'header': s['header'], 'text': s['text']}
    return (
        MEMORY_SERVICE_TEMPLATE
        .replace('__EPISODE_ID__', json.dumps(episode_id))
        .replace('__CHUNKS__', json.dumps(ch_map, ensure_ascii=False))
        .replace('__SESSIONS__', json.dumps(sess_map, ensure_ascii=False))
    )


def build_memory_program_files(
    *,
    workflow_mode: str = DEFAULT_MEMORY_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build Natlang program files for `memory_verbatim` in `deep_neuralese` or `flat_agentic` mode."""
    _validate_memory_workflow_mode(workflow_mode)
    _validate_bottleneck_mode(bottleneck_mode)

    if workflow_mode == 'flat_agentic':
        flat_root = _nl_file_with_header(
            args={'episode_id': 'string', 'asked_on': 'string', 'question': 'string', 'chunk_ids': 'string[]'},
            returns='string',
            body=(
                'Answer `question` (asked at `asked_on`) from the dated conversation history in `episode_id`.\n\n'
                'You have direct read-only access to the `memory` host service (`memory.list_sessions()`, '
                '`memory.search({ query })`, `memory.read_session({ session_id })`, and '
                '`memory.read_chunk({ chunk_id })`). Newer sessions override older ones. Return ONLY the short '
                'verbatim answer phrase from the conversations, or return exactly `"NOT_MENTIONED"` if the '
                'conversations never mention the answer.'
            ),
        )
        return {'answer_from_memory.nl': flat_root}

    strict = bottleneck_mode == 'strict_handle'
    note_t = STRICT_MEMORY_NOTE_T if strict else STRUCTURED_MEMORY_NOTE_T
    root_types = {
        'MemorySlot': MEMORY_SLOT_T,
        'ChunkNote': note_t,
    }
    child_types = {'ChunkNote': note_t}

    adjudicate_memory = _nl_file_with_header(
        args={'episode_id': 'string', 'asked_on': 'string', 'question': 'string', 'chunk_ids': 'string[]'},
        returns='MemorySlot',
        types=root_types,
        body=(
            'Identify which chronological conversation chunk in `chunk_ids` (`ch-1` oldest .. `ch-4` newest) '
            'contains the latest current answer to `question` (asked at `asked_on`), or `"not_mentioned"` if '
            'the conversations never answer `question`.\n\n'
            'You do NOT have direct access to raw transcripts (the read-only `memory` service is scoped '
            'exclusively to `inspect_chunk`). Orchestrate the lookup in one eval:\n'
            '1. Run `const notes = await Promise.all(chunk_ids.map(id => inspect_chunk(episode_id, id, asked_on, question)));` '
            'to inspect every chronological chunk in parallel as `Neuralese<ChunkNote>` values.\n'
            '2. Call `const slot = (await decide(select_chunk, asked_on, question, notes)).value;` passing ONLY '
            '`asked_on`, `question`, and `notes`.\n'
            '3. Return `slot`.'
        ),
    )

    if strict:
        inspect_body = (
            'Read one chronological chunk of dated conversations for `episode_id` and encode every fact, date, '
            'preference, or update bearing on `question` (asked at `asked_on`) into the returned private '
            '`Neuralese<ChunkNote>` state.\n\n'
            '1. Read the raw sessions in this chunk via `await memory.read_chunk({ chunk_id })`.\n'
            '2. Note whether this chunk mentions facts answering or updating `question`.\n'
            '3. Return ONLY `{ chunk_id, relevant }` (boolean `relevant`); the specific dated facts and updates '
            'travel via the Neuralese state.'
        )
    else:
        inspect_body = (
            'Read one chronological chunk of dated conversations for `episode_id` and produce a private typed '
            '`Neuralese<ChunkNote>` summarizing facts relevant to `question` (asked at `asked_on`).\n\n'
            '1. Read the raw sessions in this chunk via `await memory.read_chunk({ chunk_id })`.\n'
            '2. Record whether this chunk bears on `question` (`relevant`), any relevant session dates '
            '(`matched_dates`), and a concise `summary` of what was said.\n'
            '3. Return `{ chunk_id, relevant, matched_dates, summary }`.'
        )

    inspect_chunk = _nl_file_with_header(
        args={'episode_id': 'string', 'chunk_id': 'string', 'asked_on': 'string', 'question': 'string'},
        returns='Neuralese<ChunkNote>',
        types=child_types,
        body=inspect_body,
    )

    select_chunk = _nl_file_with_header(
        args={'asked_on': 'string', 'question': 'string', 'notes': 'Neuralese<ChunkNote>[]'},
        returns=MEMORY_SLOT_T,
        types=child_types,
        readout='decision',
        body=(
            'Using ONLY the chronological `Neuralese<ChunkNote>` readings in `notes` (`ch-1` oldest .. `ch-4` newest), '
            'choose which chunk contains the latest current answer to `question` (asked at `asked_on`), or return '
            '`"not_mentioned"` if none of the chunks answer `question`.\n\n'
            'When a newer chunk updates or overrides an earlier statement, choose the newer chunk.'
        ),
    )

    return {
        'adjudicate_memory.nl': adjudicate_memory,
        'adjudicate_memory/inspect_chunk.nl': inspect_chunk,
        'adjudicate_memory/select_chunk.nl': select_chunk,
    }


def _memory_smoke_spec(
    expected: str,
    *,
    workflow_mode: str = DEFAULT_MEMORY_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    is_abstention: bool = False,
) -> dict[str, Any]:
    if workflow_mode == 'flat_agentic':
        if is_abstention:
            flat_code = (
                'const sessions = await memory.list_sessions({});\n'
                'if (!sessions.length) throw new Error("no sessions in memory service");\n'
                f'return {json.dumps(expected)};'
            )
        else:
            flat_code = (
                f'const hits = await memory.search({{ query: {json.dumps(expected)} }});\n'
                'if (!hits.length) throw new Error("verbatim answer not found via memory.search");\n'
                'const text = await memory.read_session({ session_id: hits[0].session_id });\n'
                'if (!text) throw new Error("empty session text");\n'
                f'return {json.dumps(expected)};'
            )
        return {
            'name': f'{BENCHMARK_NAME}_memory_flat',
            'program': 'answer-from-memory-flat',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['eval', {'code': flat_code, 'finish': True}]],
                'children': {},
            },
        }

    root_code = (
        'const notes = await Promise.all(chunk_ids.map(id => inspect_chunk(episode_id, id, asked_on, question)));\n'
        'return (await decide(select_chunk, asked_on, question, notes)).value;'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const sessions = await memory.read_chunk({ chunk_id });\n'
            'return { chunk_id, relevant: sessions.length > 0 };'
        )
    else:
        inspect_code = (
            'const sessions = await memory.read_chunk({ chunk_id });\n'
            'return { chunk_id, relevant: sessions.length > 0, '
            'matched_dates: sessions.map(s => s.header).slice(0, 2), summary: `Inspected ${sessions.length} sessions` };'
        )
    return {
        'name': f'{BENCHMARK_NAME}_memory_deep',
        'program': 'adjudicate-memory',
        'depth': 2,
        'producers': ['inspect_chunk'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 3,
        'smoke': {
            'root': [['eval', {'code': root_code, 'finish': True}]],
            'children': {
                'inspect_chunk': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'select_chunk': expected,
            },
        },
    }


def make_memory_case(
    item: Mapping[str, Any],
    *,
    split: str | None = None,
    workflow_mode: str = DEFAULT_MEMORY_WORKFLOW_MODE,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    distractor_pool: Sequence[str] = (),
) -> dict[str, Any]:
    """Convert one verbatim-verified or abstention `memory_qa_s2_ua` item into a Natlang case."""
    _validate_memory_workflow_mode(workflow_mode)
    _validate_bottleneck_mode(bottleneck_mode)

    ep = int(item['episode'])
    if ep in HELD_V3_MEMORY_EPISODES:
        raise ValueError(f'refusing to build held-v3 excluded memory episode {ep}')
    episode_id = f'chronicles-{ep}'
    group = str(item.get('group') or f'memory-episode:chronicles:{ep}')
    qtype = str(item['qtype'])
    is_abstention = qtype == 'abstention'
    target = MEMORY_ABSTENTION_ANSWER if is_abstention else str(item['target']).strip()

    chunks, gold_slot = coalesce_memory_sessions(item['sessions'], target, qtype)
    chunk_ids = [ch['chunk_id'] for ch in chunks]
    memory_service = build_memory_service(episode_id, chunks)
    program_files = build_memory_program_files(workflow_mode=workflow_mode, bottleneck_mode=bottleneck_mode)

    is_deep = workflow_mode == 'deep_neuralese'
    root_name = 'adjudicate_memory' if is_deep else 'answer_from_memory'
    root_file = f'{root_name}.nl'
    root_text = program_files[root_file]
    extra_files = {k: v for k, v in program_files.items() if k != root_file}

    if is_deep:
        expected = gold_slot
        oracle: Any = 'exact'
        wrong = [slot for slot in MEMORY_SLOTS if slot != gold_slot]
        aliases: list[str] = []
        family = MEMORY_FAMILY
        shape = f'memory-deep-{bottleneck_mode}-{"abst" if is_abstention else "verb"}'
        returns = 'MemorySlot'
        slice_ = 'nested_scoped'
        framing = f'neuralese-privileged-{bottleneck_mode}'
        neuralese_room = 'inspect_chunk -> Neuralese<ChunkNote>[] -> select_chunk'
        extra_semantics: dict[str, Any] = {
            'service_scopes': {'memory': ['adjudicate_memory/inspect_chunk.nl']},
            'episode_model_calls': 24,
        }
    else:
        expected = target
        oracle = 'exact' if is_abstention else {'level': 'normalized', 'normalization': 'qa'}
        pool = list(distractor_pool or item.get('distractor_pool') or (
            'Ballet classes', 'Green tea', 'Seattle', 'Three times a week',
        ))
        wrong = distinct_wrong(expected, pool, 3)
        if not is_abstention and MEMORY_ABSTENTION_ANSWER not in wrong:
            wrong = [MEMORY_ABSTENTION_ANSWER, *wrong[:2]]
        aliases = [] if is_abstention else [expected.upper()]
        family = MEMORY_FLAT_FAMILY
        shape = f'memory-flat-{"abst" if is_abstention else "verb"}'
        returns = 'string'
        slice_ = 'observation_followup'
        framing = 'flat-agentic'
        neuralese_room = ''
        extra_semantics = {
            'episode_model_calls': 24,
        }

    eff_split = _case_split_label(split or str(item.get('split') or 'train'))
    case = make_case(
        source=SOURCE,
        family=family,
        shape=shape,
        upstream='bgkit/memory_qa_s2_ua',
        upstream_id=str(item['id']),
        upstream_split=str(item.get('upstream_split') or item.get('split') or 'train'),
        unit=group,
        groups=[group],
        root_name=root_name,
        args={'episode_id': 'string', 'asked_on': 'string', 'question': 'string', 'chunk_ids': 'string[]'},
        returns=returns,
        instruction='',
        inputs={
            'episode_id': episode_id,
            'asked_on': str(item.get('asked_on') or ''),
            'question': str(item['question']),
            'chunk_ids': chunk_ids,
        },
        expected=expected,
        oracle=oracle,
        level=2 if is_abstention else 3,
        license_='LicenseRef-bgkit-chronicles-memory',
        license_note='Conversation Chronicles transcripts; abstentions and strictly verbatim short answers only',
        services={'memory': memory_service},
        extra_files=extra_files,
        slice_=slice_,
        domain='relational' if is_deep else 'actor',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room=neuralese_room,
        difficulty=f'{qtype}-s{item.get("n_sessions", len(item["sessions"]))}',
        extra_semantics=extra_semantics,
        split=eff_split,
        framing=framing,
    )

    case['semantics']['files'][root_file] = root_text
    case['source_groups'] = [group]
    case['curriculum']['split_group'] = group
    if is_deep:
        case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = _memory_smoke_spec(
        expected,
        workflow_mode=workflow_mode,
        bottleneck_mode=bottleneck_mode,
        is_abstention=is_abstention,
    )
    case['curriculum']['external']['bgkit_privileged'] = {
        'benchmark': BENCHMARK_NAME,
        'family': 'memory_verbatim',
        'workflow_mode': workflow_mode,
        'bottleneck_mode': bottleneck_mode if is_deep else 'none',
        'episode': ep,
        'episode_id': episode_id,
        'qtype': qtype,
        'is_abstention': is_abstention,
        'gold_slot': gold_slot,
        'gold_verbatim': target,
        'parent_blind': is_deep,
    }
    return case


# ------------------------------------------------------------------ split builder & CLI

def _select_rows(rows: Sequence[dict[str, Any]], limit: int | None, seed: int, tag: str) -> list[dict[str, Any]]:
    ordered = list(rows)
    if limit is not None and limit > 0 and len(ordered) > limit:
        rng = random.Random(f'{seed}|{tag}')
        rng.shuffle(ordered)
        ordered = ordered[:limit]
        ordered.sort(key=lambda r: r['id'])
    return ordered


def build_split(
    out_dir: str | Path,
    *,
    families: Sequence[str] = FAMILIES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    repo_workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    memory_workflow_mode: str = DEFAULT_MEMORY_WORKFLOW_MODE,
    train_size: int = 200,
    dev_size: int = 50,
    confirm_size: int = 100,
    max_per_repo: int = 4,
    seed: int = 20261203,
    bgkit_tasks_dir: str | Path | None = None,
    bgkit_repos_dir: str | Path | None = None,
    pubmed_path: str | Path | None = None,
    tokenizer_path: str | Path | None = None,
    exclude_v2_memory_pairs: bool = True,
    verify_held: bool = True,
) -> dict[str, Any]:
    """Build pinned `train`/`dev`/`confirm` splits and `split.json` with strict custody receipts."""
    eff_families = _validate_families(families)
    _validate_bottleneck_mode(bottleneck_mode)
    _validate_repo_workflow_mode(repo_workflow_mode)
    _validate_memory_workflow_mode(memory_workflow_mode)

    split_cases: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
    family_counts: dict[str, dict[str, int]] = {}
    provenance: dict[str, Any] = {}
    heldout_repos: frozenset[str] = frozenset()
    pinned_train_repos: tuple[str, ...] = ()
    pinned_dev_repos: tuple[str, ...] = ()

    size_caps = {'train': train_size, 'dev': dev_size, 'confirm': confirm_size}

    if 'pubmed' in eff_families:
        pub_items, pub_meta = load_pubmedqa(pubmed_path, exclude_held=verify_held)
        provenance['pubmed'] = pub_meta
        pub_by_split: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
        for item in pub_items:
            pub_by_split[item['split']].append(item)
        family_counts['pubmed'] = {}
        for sp in ('train', 'dev', 'confirm'):
            chosen = _select_rows(
                [make_pubmed_case(it, split=sp, bottleneck_mode=bottleneck_mode) for it in pub_by_split[sp]],
                size_caps[sp],
                seed,
                f'pubmed-{sp}',
            )
            split_cases[sp].extend(chosen)
            family_counts['pubmed'][sp] = len(chosen)

    if 'repo_tree' in eff_families:
        heldout_repos = load_heldout_repo_names(bgkit_tasks_dir)
        repo_items, repo_meta = load_repo_tree(
            bgkit_tasks_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            max_per_repo=max_per_repo,
            seed=seed,
            tokenizer_path=tokenizer_path,
        )
        pinned_train_repos = tuple(repo_meta.pop('train_repos', ()))
        pinned_dev_repos = tuple(repo_meta.pop('dev_repos', ()))
        provenance['repo_tree'] = repo_meta
        family_counts['repo_tree'] = {'train': 0, 'dev': 0, 'confirm': 0}
        for item in repo_items:
            sp = item['split']
            case = make_repo_case(
                item,
                split=sp,
                workflow_mode=repo_workflow_mode,
                bottleneck_mode=bottleneck_mode,
                seed=seed,
            )
            split_cases[sp].append(case)
            family_counts['repo_tree'][sp] += 1

    if 'repo_localisation' in eff_families:
        if not heldout_repos:
            heldout_repos = load_heldout_repo_names(bgkit_tasks_dir)
        loc_items, loc_meta = load_repo_localisation(
            bgkit_tasks_dir,
            bgkit_repos_dir=bgkit_repos_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            max_per_repo=max_per_repo,
            pinned_train_repos=pinned_train_repos,
            pinned_dev_repos=pinned_dev_repos,
            seed=seed,
        )
        provenance['repo_localisation'] = loc_meta
        family_counts['repo_localisation'] = {'train': 0, 'dev': 0, 'confirm': 0}
        for item in loc_items:
            sp = item['split']
            case = make_repo_localisation_case(
                item,
                split=sp,
                workflow_mode=repo_workflow_mode,
                bottleneck_mode=bottleneck_mode,
                seed=seed,
            )
            split_cases[sp].append(case)
            family_counts['repo_localisation'][sp] += 1

    if 'memory_verbatim' in eff_families:
        mem_items, mem_meta = load_memory_verbatim(
            bgkit_tasks_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            exclude_v2_pairs=exclude_v2_memory_pairs,
            seed=seed,
        )
        provenance['memory_verbatim'] = mem_meta
        family_counts['memory_verbatim'] = {'train': 0, 'dev': 0, 'confirm': 0}
        for item in mem_items:
            sp = item['split']
            case = make_memory_case(
                item,
                split=sp,
                workflow_mode=memory_workflow_mode,
                bottleneck_mode=bottleneck_mode,
            )
            split_cases[sp].append(case)
            family_counts['memory_verbatim'][sp] += 1

    # Fail closed on any cross-split group overlap, heldout-repo leakage, or held-v3 memory episode leakage.
    groups_by_split = {
        sp: {r['curriculum']['split_group'] for r in rows}
        for sp, rows in split_cases.items()
    }
    if (
        (groups_by_split['train'] & groups_by_split['dev'])
        or (groups_by_split['train'] & groups_by_split['confirm'])
        or (groups_by_split['dev'] & groups_by_split['confirm'])
    ):
        raise AssertionError('cross-split split_group overlap detected')

    if heldout_repos:
        for sp in ('train', 'dev'):
            leaked = [
                r['curriculum']['external']['bgkit_privileged']['repo']
                for r in split_cases[sp]
                if r['curriculum']['external']['bgkit_privileged'].get('family') in ('repo_tree', 'repo_localisation')
                and r['curriculum']['external']['bgkit_privileged'].get('repo') in heldout_repos
            ]
            if leaked:
                raise AssertionError(f'eval_repos_heldout repo leaked into {sp}: {leaked[:5]}')

    for sp, rows in split_cases.items():
        leaked_mem = [
            r['curriculum']['external']['bgkit_privileged']['episode']
            for r in rows
            if r['curriculum']['external']['bgkit_privileged'].get('family') == 'memory_verbatim'
            and int(r['curriculum']['external']['bgkit_privileged']['episode']) in HELD_V3_MEMORY_EPISODES
        ]
        if leaked_mem:
            raise AssertionError(f'held-v3 memory episode leaked into {sp}: {leaked_mem}')

    all_cases = split_cases['train'] + split_cases['dev'] + split_cases['confirm']
    held_receipt = (
        verify_zero_held_overlap(all_cases)
        if verify_held
        else {'verified': False, 'reason': 'skipped_by_caller', 'checked_cases': len(all_cases), 'overlap_count': None}
    )

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    split_files: dict[str, dict[str, Any]] = {}
    for sp in ('train', 'dev', 'confirm'):
        sub = out / sp
        sub.mkdir(parents=True, exist_ok=True)
        cases_path = sub / 'cases.jsonl'
        jsonl_write(cases_path, split_cases[sp])
        split_files[sp] = {
            'path': f'{sp}/cases.jsonl',
            'count': len(split_cases[sp]),
            'sha256': sha256_file(cases_path),
        }

    manifest = {
        'schema': 'natlang.bgkit-privileged-split/2',
        'benchmark': BENCHMARK_NAME,
        'source': SOURCE,
        'families': list(eff_families),
        'bottleneck_mode': bottleneck_mode,
        'repo_workflow_mode': repo_workflow_mode,
        'memory_workflow_mode': memory_workflow_mode,
        'seed': seed,
        'provenance': provenance,
        'leakage_receipt': {
            'cross_split_group_overlap': 0,
            'heldout_repos_in_train_or_dev': 0,
            'held_v3_memory_episodes_excluded': sorted(HELD_V3_MEMORY_EPISODES),
            'distinct_split_groups': {sp: len(groups_by_split[sp]) for sp in ('train', 'dev', 'confirm')},
        },
        'held_exclusion': held_receipt,
        'counts': {sp: len(split_cases[sp]) for sp in ('train', 'dev', 'confirm')},
        'family_counts': family_counts,
        'files': split_files,
    }
    (out / 'split.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    return manifest


def cases(
    *,
    families: Sequence[str] = FAMILIES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    repo_workflow_mode: str = DEFAULT_REPO_WORKFLOW_MODE,
    memory_workflow_mode: str = DEFAULT_MEMORY_WORKFLOW_MODE,
    train_size: int = 200,
    dev_size: int = 50,
    confirm_size: int = 100,
    max_per_repo: int = 4,
    seed: int = 20261203,
    bgkit_tasks_dir: str | Path | None = None,
    bgkit_repos_dir: str | Path | None = None,
    pubmed_path: str | Path | None = None,
    tokenizer_path: str | Path | None = None,
    exclude_v2_memory_pairs: bool = True,
    verify_held: bool = True,
) -> list[dict[str, Any]]:
    """Build in-memory list of cases across `train`, `dev`, and `confirmation` splits."""
    eff_families = _validate_families(families)
    _validate_bottleneck_mode(bottleneck_mode)
    _validate_repo_workflow_mode(repo_workflow_mode)
    _validate_memory_workflow_mode(memory_workflow_mode)
    size_caps = {'train': train_size, 'dev': dev_size, 'confirm': confirm_size}
    out: list[dict[str, Any]] = []
    pinned_train_repos: tuple[str, ...] = ()
    pinned_dev_repos: tuple[str, ...] = ()

    if 'pubmed' in eff_families:
        pub_items, _ = load_pubmedqa(pubmed_path, exclude_held=verify_held)
        by_sp: dict[str, list[dict[str, Any]]] = {'train': [], 'dev': [], 'confirm': []}
        for it in pub_items:
            by_sp[it['split']].append(it)
        for sp in ('train', 'dev', 'confirm'):
            out.extend(_select_rows(
                [make_pubmed_case(it, split=sp, bottleneck_mode=bottleneck_mode) for it in by_sp[sp]],
                size_caps[sp],
                seed,
                f'pubmed-{sp}',
            ))

    if 'repo_tree' in eff_families:
        repo_items, repo_meta = load_repo_tree(
            bgkit_tasks_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            max_per_repo=max_per_repo,
            seed=seed,
            tokenizer_path=tokenizer_path,
        )
        pinned_train_repos = tuple(repo_meta.get('train_repos', ()))
        pinned_dev_repos = tuple(repo_meta.get('dev_repos', ()))
        for it in repo_items:
            out.append(make_repo_case(
                it,
                split=it['split'],
                workflow_mode=repo_workflow_mode,
                bottleneck_mode=bottleneck_mode,
                seed=seed,
            ))

    if 'repo_localisation' in eff_families:
        loc_items, _ = load_repo_localisation(
            bgkit_tasks_dir,
            bgkit_repos_dir=bgkit_repos_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            max_per_repo=max_per_repo,
            pinned_train_repos=pinned_train_repos,
            pinned_dev_repos=pinned_dev_repos,
            seed=seed,
        )
        for it in loc_items:
            out.append(make_repo_localisation_case(
                it,
                split=it['split'],
                workflow_mode=repo_workflow_mode,
                bottleneck_mode=bottleneck_mode,
                seed=seed,
            ))

    if 'memory_verbatim' in eff_families:
        mem_items, _ = load_memory_verbatim(
            bgkit_tasks_dir,
            splits=('train', 'dev', 'confirm'),
            limit_per_split=size_caps,
            exclude_v2_pairs=exclude_v2_memory_pairs,
            seed=seed,
        )
        for it in mem_items:
            out.append(make_memory_case(
                it,
                split=it['split'],
                workflow_mode=memory_workflow_mode,
                bottleneck_mode=bottleneck_mode,
            ))

    if verify_held:
        verify_zero_held_overlap(out)
    return out


# ------------------------------------------------------------------ CLI

def _build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description='BGKit privileged-information Neuralese lambda task builder')
    sub = ap.add_subparsers(dest='command', required=True)

    sp = sub.add_parser('build-split', help='Emit train/dev/confirm JSONL splits and split.json')
    sp.add_argument('--out', required=True, help='Destination benchmark directory')
    sp.add_argument(
        '--families',
        nargs='+',
        default=list(FAMILIES),
        choices=list(FAMILIES),
        help='Families to include (default: pubmed repo_tree repo_localisation memory_verbatim)',
    )
    sp.add_argument(
        '--bottleneck-mode',
        default=DEFAULT_BOTTLENECK_MODE,
        choices=BOTTLENECK_MODES,
        help='Neuralese child return surface: "strict_handle" (default, minimal handle only) or "structured"',
    )
    sp.add_argument(
        '--repo-workflow-mode',
        default=DEFAULT_REPO_WORKFLOW_MODE,
        choices=REPO_WORKFLOW_MODES,
        help='Repo workflow mode: "neuralese_tree" (default, parent-blind Neuralese) or "flat_agentic"',
    )
    sp.add_argument(
        '--memory-workflow-mode',
        default=DEFAULT_MEMORY_WORKFLOW_MODE,
        choices=MEMORY_WORKFLOW_MODES,
        help='Memory workflow mode: "deep_neuralese" (default, parent-blind Neuralese) or "flat_agentic"',
    )
    sp.add_argument('--train-size', type=int, default=200, help='Max cases per family in train/cases.jsonl (0 = all)')
    sp.add_argument('--dev-size', type=int, default=50, help='Max cases per family in dev/cases.jsonl (0 = all)')
    sp.add_argument('--confirm-size', type=int, default=100, help='Max cases per family in confirm/cases.jsonl (0 = all)')
    sp.add_argument('--max-per-repo', type=int, default=4, help='Max questions per repository (0 = all)')
    sp.add_argument('--bgkit-tasks-dir', default=None, help='Path to bgkit2/tasks directory')
    sp.add_argument('--bgkit-repos-dir', default=None, help='Path to bgkit-data/repos bare git repositories')
    sp.add_argument('--pubmed-path', default=None, help='Path to PubMedQA pqa_labeled parquet')
    sp.add_argument('--tokenizer-path', default=None, help='Path to LFM2.5 tokenizer.json')
    sp.add_argument('--include-v2-memory-pairs', action='store_true', help='Do not deduplicate against memory_qa_v2_pairs')
    sp.add_argument('--seed', type=int, default=20261203, help='Deterministic selection seed')
    sp.add_argument('--skip-held-check', action='store_true', help='Skip held_eval.training_exclusion_ids check')
    return ap


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if args.command == 'build-split':
        manifest = build_split(
            args.out,
            families=args.families,
            bottleneck_mode=args.bottleneck_mode,
            repo_workflow_mode=args.repo_workflow_mode,
            memory_workflow_mode=args.memory_workflow_mode,
            train_size=args.train_size if args.train_size > 0 else 0,
            dev_size=args.dev_size if args.dev_size > 0 else 0,
            confirm_size=args.confirm_size if args.confirm_size > 0 else 0,
            max_per_repo=args.max_per_repo if args.max_per_repo > 0 else 0,
            seed=args.seed,
            bgkit_tasks_dir=args.bgkit_tasks_dir,
            bgkit_repos_dir=args.bgkit_repos_dir,
            pubmed_path=args.pubmed_path,
            tokenizer_path=args.tokenizer_path,
            exclude_v2_memory_pairs=not args.include_v2_memory_pairs,
            verify_held=not args.skip_held_check,
        )
        print(json.dumps({
            'benchmark': manifest['benchmark'],
            'families': manifest['families'],
            'bottleneck_mode': manifest['bottleneck_mode'],
            'repo_workflow_mode': manifest['repo_workflow_mode'],
            'memory_workflow_mode': manifest['memory_workflow_mode'],
            'counts': manifest['counts'],
            'family_counts': manifest['family_counts'],
            'leakage_receipt': manifest['leakage_receipt'],
            'held_exclusion': manifest['held_exclusion'],
        }, indent=2))
        return 0
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
