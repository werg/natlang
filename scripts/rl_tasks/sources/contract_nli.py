"""ContractNLI repeated typed Natlang workflow benchmark (`contract_nli_audit`).

Turns the real external ContractNLI dataset (CC-BY-4.0, 607 NDAs, 17 legal hypotheses) into
a flagship repeated typed Natlang workflow benchmark with:

- Strict cross-split near-duplicate clustering (5-word shingle Jaccard >= 0.45 OR identical
  first-200-char normalized prefix via Union-Find across all splits). One canonical NDA is
  retained per cluster, and every multi-split cluster is pinned exclusively to `train`
  (never `dev` or `confirm`).
- Cluster-level `source_groups` and `split_group` (`contract-nli:cluster-<id>`) and fail-closed
  `held_eval.training_exclusion_ids()` verification.
- Span-preserving section partitioning (3-8 sections, ~2,200 chars target) behind a read-only
  `contract` host service scoped exclusively to `review_nda/inspect_section.nl` (parent
  blindness enforced by `semantics.service_scopes`).
- One ordinary typed Natlang program (`review_nda.nl` + 4 child files) combining:
  - `review_nda.nl` (blind parent orchestrator),
  - `review_nda/inspect_section.nl` (reads raw NDA text via `contract.read_section`, returns
    `Neuralese<SectionAssessment>`),
  - `review_nda/inspect_section/touches_clause.nl` (`readout: decision`),
  - `review_nda/adjudicate_clause.nl` (`readout: decision` over `Neuralese<SectionAssessment>[]` only),
  - `review_nda/apply_intake_policy.nl` (`readout: decision` applying the editable KB intake policy).
- Editable KB intake policies (`v1`, `v2a`, `v2b`) and deterministic exact + graded partial-credit
  oracle scoring.
"""
from __future__ import annotations

import argparse
import collections
from collections.abc import Mapping, Sequence
import copy
import json
import random
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.hashing import sha256_file_hex as sha256_file  # noqa: E402
from natlang_neuralese.common.paths import resolve  # noqa: E402
from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, text_digest  # noqa: E402

SOURCE = 'contract_nli'
FAMILY = 'audit'
BENCHMARK_NAME = 'contract_nli_audit'
FAMILY_ID = f'ext_{SOURCE}_{FAMILY}'
UPSTREAM = 'stanfordnlp/contract-nli'
LICENSE = 'CC-BY-4.0'
REVISION = '20261004'

CLAUSES: tuple[str, ...] = ('nda-1', 'nda-2', 'nda-7', 'nda-16', 'nda-19', 'nda-20')
CHOICE_MAP: dict[str, str] = {
    'Entailment': 'entailed',
    'Contradiction': 'contradicted',
    'NotMentioned': 'not_mentioned',
}
VERDICT_VALUES: tuple[str, ...] = ('entailed', 'contradicted', 'not_mentioned')
DISPOSITION_VALUES: tuple[str, ...] = ('approve', 'redline', 'reject')

SHINGLE_K = 5
JACCARD_THRESHOLD = 0.45
PREFIX_CHARS = 200
TARGET_SECTION_CHARS = 2200
MIN_SECTIONS = 3
MAX_SECTIONS = 8

SPLIT_PRIORITY: dict[str, int] = {'train': 0, 'dev': 1, 'test': 2}
DEFAULT_VENDOR_REL = Path('vendor') / 'datasets' / 'contract-nli-20261004' / 'data'

# Shared Natlang type aliases embedded in the program frontmatter.
CLAUSE_SPEC_T = '{ id: string; short_description: string; hypothesis: string }'
CLAUSE_VERDICT_T = '"entailed" | "contradicted" | "not_mentioned"'
DISPOSITION_T = '"approve" | "redline" | "reject"'
CLAUSE_FINDING_T = '{ clause_id: string; stance: "supports" | "contradicts" | "irrelevant"; summary: string }'
SECTION_ASSESSMENT_T = '{ section_id: string; relevant_clauses: string[]; findings: ClauseFinding[] }'
STRICT_SECTION_ASSESSMENT_T = '{ section_id: string; relevant_clauses: string[] }'
AUDIT_RESULT_T = '{ nda_id: string; verdicts: Record<string, ClauseVerdict>; disposition: Disposition }'

POLICY_DELIVERY_MODES: tuple[str, ...] = ('kb', 'prompt_inline')
DEFAULT_POLICY_DELIVERY = 'kb'
BOTTLENECK_MODES: tuple[str, ...] = ('structured', 'strict_handle')
DEFAULT_BOTTLENECK_MODE = 'structured'
POLICY_RULE_ID = 'nda_intake_policy'
POLICY_SITE_ID = 'nl:review_nda/apply_intake_policy.nl'
POLICY_SCOPE = f'fn:{POLICY_SITE_ID}'
POLICY_RECORD_TIMESTAMP = '2026-12-03T00:00:00Z'
POLICY_QUERY_TEXT = (
    'Determine the NDA intake disposition from the 6 adjudicated clause verdicts '
    'according to the active company NDA intake policy (rule_id="nda_intake_policy").'
)

KB_APPLY_INTAKE_POLICY_BODY = (
    'Determine the NDA intake disposition ("approve", "redline", or "reject") from the 6 adjudicated '
    'clause verdicts by applying the active company NDA intake policy retrieved from the shared KB '
    f'under rule_id="{POLICY_RULE_ID}".\n\n'
    'Follow the latest active revision of that KB rule faithfully without relying on any policy clauses '
    'hardcoded in this program.'
)

POLICIES: dict[str, dict[str, Any]] = {
    'v1': {
        'version': 'v1',
        'revision': 1,
        'label': 'Baseline NDA Intake Policy',
        'edit_from_v1': 'baseline',
        'rule_text': (
            'Active Company NDA Intake Policy (v1):\n'
            '1. Return "reject" if nda-7 (Sharing with third-parties) is "contradicted" '
            'OR nda-2 (None-inclusion of non-technical information) is "entailed".\n'
            '2. Otherwise, return "redline" if nda-16 (Return of confidential information) is NOT "entailed".\n'
            '3. Otherwise, return "approve".'
        ),
    },
    'v2a': {
        'version': 'v2a',
        'revision': 2,
        'label': 'Ban Archival Retention (single-rule KB edit)',
        'edit_from_v1': 'Add `or nda-20 == "entailed"` to the reject rule.',
        'rule_text': (
            'Active Company NDA Intake Policy (v2a):\n'
            '1. Return "reject" if nda-7 (Sharing with third-parties) is "contradicted" '
            'OR nda-2 (None-inclusion of non-technical information) is "entailed" '
            'OR nda-20 (Permissible post-agreement possession / archival retention) is "entailed".\n'
            '2. Otherwise, return "redline" if nda-16 (Return of confidential information) is NOT "entailed".\n'
            '3. Otherwise, return "approve".'
        ),
    },
    'v2b': {
        'version': 'v2b',
        'revision': 3,
        'label': 'Survival Satisfies Return (single-rule KB edit)',
        'edit_from_v1': 'Require `nda-16 != "entailed" and nda-19 != "entailed"` for redline.',
        'rule_text': (
            'Active Company NDA Intake Policy (v2b):\n'
            '1. Return "reject" if nda-7 (Sharing with third-parties) is "contradicted" '
            'OR nda-2 (None-inclusion of non-technical information) is "entailed".\n'
            '2. Otherwise, return "redline" ONLY if nda-16 (Return of confidential information) is NOT "entailed" '
            'AND nda-19 (Survival of obligations) is NOT "entailed".\n'
            '3. Otherwise, return "approve".'
        ),
    },
}

CONTRACT_SERVICE_TEMPLATE = r'''const NDA_ID: string = __NDA_ID__;
const SECTIONS: Record<string, string> = __SECTIONS__;

/** Return all section identifiers for this NDA in document order. */
export function list_sections(): string[] {
  return Object.keys(SECTIONS);
}

/** Read the exact raw text of one NDA section by section_id. */
export function read_section(args: { section_id: string }): string {
  if (!Object.prototype.hasOwnProperty.call(SECTIONS, args.section_id)) {
    throw new Error(`Unknown section ${args.section_id} for ${NDA_ID}`);
  }
  return SECTIONS[args.section_id];
}
'''


def default_data_dir() -> Path:
    """Resolve the ContractNLI data directory without hardcoded machine paths.

    Checks the current checkout first, then the logical `repo` root (`common.paths`),
    then the main git worktree when running from a linked worktree.
    """
    candidates: list[Path] = [
        REPO_ROOT / DEFAULT_VENDOR_REL,
        resolve('repo', *DEFAULT_VENDOR_REL.parts),
    ]
    try:
        common_dir = subprocess.run(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        if common_dir:
            git_common = Path(common_dir)
            if not git_common.is_absolute():
                git_common = (REPO_ROOT / git_common).resolve()
            candidates.append(git_common.parent / DEFAULT_VENDOR_REL)
    except (OSError, subprocess.SubprocessError):
        pass
    for path in candidates:
        if (path / 'train.json').exists() and (path / 'dev.json').exists() and (path / 'test.json').exists():
            return path
    return candidates[0]


# ------------------------------------------------------------------ intake policies & oracle

def _validate_policy_delivery(policy_delivery: str) -> str:
    if policy_delivery not in POLICY_DELIVERY_MODES:
        raise ValueError(
            f'unknown policy_delivery {policy_delivery!r}; expected one of {POLICY_DELIVERY_MODES}'
        )
    return policy_delivery


def build_kb_rule_record(
    policy_version: str,
    *,
    model_identity: str = '',
    site_id: str = POLICY_SITE_ID,
    scope: str | None = None,
    timestamp: str = POLICY_RECORD_TIMESTAMP,
) -> dict[str, Any]:
    """Build an exact versioned KB `DurableSupportRecord` / `ScopedExperienceKB` payload for a policy version."""
    if policy_version not in POLICIES:
        raise ValueError(f'unknown policy version {policy_version!r}; expected one of {sorted(POLICIES)}')
    spec = POLICIES[policy_version]
    revision = int(spec['revision'])
    eff_scope = scope or f'fn:{site_id}'
    lesson_text = str(spec['rule_text'])
    return {
        'schema_version': 1,
        'record_id': f'rule:{POLICY_RULE_ID}:v{revision}',
        'scope': eff_scope,
        'site_id': site_id,
        'header_hash': '',
        'model_identity': str(model_identity),
        'rule_id': POLICY_RULE_ID,
        'revision': revision,
        'policy_version': policy_version,
        'evidence_source': 'human_correction',
        'verification_outcome': 'passed',
        'query_text': POLICY_QUERY_TEXT,
        'verified_result': lesson_text,
        'lesson_text': lesson_text,
        'kind': 'doc',
        'task_ids': [],
        'strength': 1.0,
        'timestamp': timestamp,
    }


def _extract_disposition(value: Any) -> str | None:
    if isinstance(value, str):
        return value
    if isinstance(value, Mapping):
        disp = value.get('disposition')
        return disp if isinstance(disp, str) else None
    return None


def _is_exact_prediction(pred: Any, expected: Any) -> bool:
    if isinstance(expected, Mapping) and 'verdicts' in expected and 'nda_id' in expected:
        return bool(score_audit_result(pred, dict(expected))['exact'])
    exp_disp = _extract_disposition(expected)
    pred_disp = _extract_disposition(pred)
    return exp_disp is not None and pred_disp == exp_disp


def score_policy_flips(
    baseline_preds: Mapping[str, Any] | Sequence[Any],
    revised_preds: Mapping[str, Any] | Sequence[Any],
    baseline_expected: Mapping[str, Any] | Sequence[Any],
    revised_expected: Mapping[str, Any] | Sequence[Any],
) -> dict[str, Any]:
    """Score policy-revision compliance separating required flips from erroneous flips on unchanged cases.

    Accepts either dicts keyed by case_id or parallel sequences of equal length. Each entry may be
    either a full `AuditResult` dict (`{nda_id, verdicts, disposition}`) or a disposition string.
    """
    if isinstance(baseline_expected, Mapping):
        if not (
            isinstance(revised_expected, Mapping)
            and isinstance(baseline_preds, Mapping)
            and isinstance(revised_preds, Mapping)
        ):
            raise ValueError('when baseline_expected is a mapping, all 4 arguments must be mappings')
        if set(baseline_expected.keys()) != set(revised_expected.keys()):
            raise ValueError('baseline_expected and revised_expected must have identical keys')
        items = [
            (str(cid), baseline_preds.get(cid), revised_preds.get(cid), baseline_expected[cid], revised_expected[cid])
            for cid in baseline_expected.keys()
        ]
    else:
        n = len(baseline_expected)
        if len(revised_expected) != n or len(baseline_preds) != n or len(revised_preds) != n:
            raise ValueError('all 4 sequences passed to score_policy_flips must have identical length')
        items = []
        for idx in range(n):
            b_exp = baseline_expected[idx]
            cid = str(b_exp['nda_id']) if isinstance(b_exp, Mapping) and 'nda_id' in b_exp else str(idx)
            items.append((cid, baseline_preds[idx], revised_preds[idx], b_exp, revised_expected[idx]))

    total = len(items)
    required_flips_total = 0
    required_flips_correct = 0
    unchanged_total = 0
    unchanged_correct = 0
    erroneous_flips = 0
    revised_exact_matches = 0
    baseline_exact_matches = 0
    revised_disp_matches = 0
    required_flip_case_ids: list[str] = []
    required_flips_correct_ids: list[str] = []
    erroneous_flip_ids: list[str] = []

    for cid, b_pred, r_pred, b_exp, r_exp in items:
        b_exp_disp = _extract_disposition(b_exp)
        r_exp_disp = _extract_disposition(r_exp)
        b_pred_disp = _extract_disposition(b_pred)
        r_pred_disp = _extract_disposition(r_pred)

        if _is_exact_prediction(b_pred, b_exp):
            baseline_exact_matches += 1
        if _is_exact_prediction(r_pred, r_exp):
            revised_exact_matches += 1
        if r_exp_disp is not None and r_pred_disp == r_exp_disp:
            revised_disp_matches += 1

        if r_exp_disp != b_exp_disp:
            required_flips_total += 1
            required_flip_case_ids.append(cid)
            if (
                r_exp_disp is not None
                and b_pred_disp is not None
                and r_pred_disp == r_exp_disp
                and r_pred_disp != b_pred_disp
            ):
                required_flips_correct += 1
                required_flips_correct_ids.append(cid)
        else:
            unchanged_total += 1
            if r_exp_disp is not None and r_pred_disp == r_exp_disp:
                unchanged_correct += 1
            if (
                b_pred_disp is not None
                and r_pred_disp != b_pred_disp
                and r_pred_disp != r_exp_disp
            ):
                erroneous_flips += 1
                erroneous_flip_ids.append(cid)

    return {
        'total_cases': total,
        'required_flips_total': required_flips_total,
        'required_flips_correct': required_flips_correct,
        'flip_compliance_rate': (required_flips_correct / required_flips_total) if required_flips_total else 0.0,
        'unchanged_total': unchanged_total,
        'unchanged_correct': unchanged_correct,
        'erroneous_flips': erroneous_flips,
        'erroneous_flip_rate': (erroneous_flips / unchanged_total) if unchanged_total else 0.0,
        'overall_exact_accuracy': (revised_exact_matches / total) if total else 0.0,
        'baseline_exact_accuracy': (baseline_exact_matches / total) if total else 0.0,
        'revised_disposition_accuracy': (revised_disp_matches / total) if total else 0.0,
        'required_flip_case_ids': required_flip_case_ids,
        'required_flips_correct_ids': required_flips_correct_ids,
        'erroneous_flip_ids': erroneous_flip_ids,
    }


def evaluate_intake_policy(verdicts: dict[str, str], policy_version: str = 'v1') -> str:
    """Evaluate a company NDA intake policy deterministically over the 6 clause verdicts."""
    if policy_version not in POLICIES:
        raise ValueError(f'unknown policy version {policy_version!r}; expected one of {sorted(POLICIES)}')
    for clause_id in CLAUSES:
        val = verdicts.get(clause_id)
        if val not in VERDICT_VALUES:
            raise ValueError(f'missing or invalid verdict for {clause_id}: {val!r}')
    reject = verdicts['nda-7'] == 'contradicted' or verdicts['nda-2'] == 'entailed'
    if policy_version == 'v2a':
        reject = reject or verdicts['nda-20'] == 'entailed'
    if reject:
        return 'reject'
    if policy_version == 'v2b':
        redline = verdicts['nda-16'] != 'entailed' and verdicts['nda-19'] != 'entailed'
    else:
        redline = verdicts['nda-16'] != 'entailed'
    return 'redline' if redline else 'approve'


def score_audit_result(actual: Any, expected: dict[str, Any]) -> dict[str, Any]:
    """Deterministic exact + graded partial-credit oracle for `review_nda` outputs.

    `exact` requires matching `nda_id`, all 6 clause verdicts (with no extra or missing keys),
    and the exact `disposition`. `graded_score` gives partial credit across the 6 clauses plus
    the disposition (`(clause_matches + int(disposition_correct)) / 7`).
    """
    if not isinstance(actual, dict):
        return {
            'exact': False,
            'nda_id_correct': False,
            'clause_matches': 0,
            'clause_total': len(CLAUSES),
            'clause_accuracy': 0.0,
            'disposition_correct': False,
            'graded_score': 0.0,
            'mismatched_clauses': list(CLAUSES),
        }
    expected_verdicts = expected['verdicts']
    actual_verdicts = actual.get('verdicts')
    if not isinstance(actual_verdicts, dict):
        actual_verdicts = {}
    nda_id_ok = actual.get('nda_id') == expected.get('nda_id')
    matched = 0
    mismatched: list[str] = []
    for clause_id in CLAUSES:
        if actual_verdicts.get(clause_id) == expected_verdicts[clause_id]:
            matched += 1
        else:
            mismatched.append(clause_id)
    extra_keys = sorted(set(actual_verdicts.keys()) - set(CLAUSES))
    disp_ok = actual.get('disposition') == expected['disposition']
    exact = nda_id_ok and matched == len(CLAUSES) and not extra_keys and disp_ok
    clause_accuracy = matched / len(CLAUSES)
    graded_score = (matched + (1 if disp_ok else 0)) / (len(CLAUSES) + 1)
    return {
        'exact': exact,
        'nda_id_correct': nda_id_ok,
        'clause_matches': matched,
        'clause_total': len(CLAUSES),
        'clause_accuracy': clause_accuracy,
        'disposition_correct': disp_ok,
        'graded_score': graded_score,
        'mismatched_clauses': mismatched,
        'extra_clause_keys': extra_keys,
    }


# ------------------------------------------------------------------ dataset loading & dedup

def normalize_prefix(text: str, limit: int = PREFIX_CHARS) -> str:
    """Lowercase whitespace-normalized prefix for near-duplicate matching."""
    return re.sub(r'\s+', ' ', str(text).lower()).strip()[:limit]


def word_shingles(text: str, k: int = SHINGLE_K) -> set[tuple[str, ...]]:
    """Set of k-word alphanumeric shingles over lowercased text."""
    words = re.findall(r'[a-z0-9]+', str(text).lower())
    if not words:
        return set()
    if len(words) < k:
        return {tuple(words)}
    return {tuple(words[i:i + k]) for i in range(len(words) - k + 1)}


def load_contract_nli(data_dir: str | Path | None = None) -> tuple[list[dict[str, Any]], dict[str, dict[str, str]], dict[str, Any]]:
    """Load ContractNLI train/dev/test JSON files and normalize documents."""
    root = Path(data_dir) if data_dir is not None else default_data_dir()
    documents: list[dict[str, Any]] = []
    labels: dict[str, dict[str, str]] = {}
    file_digests: dict[str, str] = {}
    raw_counts: dict[str, int] = {}

    for split_name in ('train', 'dev', 'test'):
        path = root / f'{split_name}.json'
        if not path.exists():
            raise FileNotFoundError(f'missing ContractNLI split file: {path}')
        file_digests[f'{split_name}.json'] = sha256_file(path)
        payload = json.loads(path.read_text(encoding='utf-8'))
        if not labels:
            labels = payload['labels']
        docs = payload['documents']
        raw_counts[split_name] = len(docs)
        for doc in docs:
            ann = doc['annotation_sets'][0]['annotations']
            verdicts: dict[str, str] = {}
            evidence_spans: dict[str, list[int]] = {}
            for clause_id in CLAUSES:
                entry = ann[clause_id]
                verdicts[clause_id] = CHOICE_MAP[entry['choice']]
                evidence_spans[clause_id] = [int(i) for i in entry.get('spans') or ()]
            documents.append({
                'upstream_split': split_name,
                'doc_id': int(doc['id']),
                'file_name': str(doc.get('file_name') or f'nda-{doc["id"]}'),
                'document_type': str(doc.get('document_type') or ''),
                'url': str(doc.get('url') or ''),
                'text': str(doc['text']),
                'spans': [[int(a), int(b)] for a, b in doc['spans']],
                'verdicts': verdicts,
                'evidence_spans': evidence_spans,
            })

    missing_labels = [c for c in CLAUSES if c not in labels]
    if missing_labels:
        raise ValueError(f'ContractNLI labels missing expected clauses: {missing_labels}')
    clause_specs = {
        c: {
            'id': c,
            'short_description': str(labels[c]['short_description']),
            'hypothesis': str(labels[c]['hypothesis']),
        }
        for c in CLAUSES
    }
    meta = {
        'file_sha256': file_digests,
        'raw_counts': raw_counts,
        'total_raw_documents': len(documents),
    }
    return documents, clause_specs, meta


def cluster_documents(
    documents: list[dict[str, Any]],
    *,
    shingle_k: int = SHINGLE_K,
    jaccard_threshold: float = JACCARD_THRESHOLD,
    prefix_chars: int = PREFIX_CHARS,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Strict cross-split near-duplicate clustering via Union-Find.

    Two NDAs are linked if they share an identical non-empty first-`prefix_chars` normalized
    prefix OR if their `shingle_k`-word shingle Jaccard similarity is `>= jaccard_threshold`.
    Each cluster yields 1 canonical NDA. Any cluster spanning multiple upstream splits is
    assigned exclusively to `train` (never `dev` or `confirm`).
    """
    n = len(documents)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    prefixes = [normalize_prefix(doc['text'], prefix_chars) for doc in documents]
    by_prefix: dict[str, list[int]] = collections.defaultdict(list)
    for idx, pref in enumerate(prefixes):
        if pref:
            by_prefix[pref].append(idx)
    prefix_edges = 0
    for idxs in by_prefix.values():
        for other in idxs[1:]:
            if find(idxs[0]) != find(other):
                union(idxs[0], other)
                prefix_edges += 1

    # Intern 5-word tuples to exact integer IDs so set intersections run in C speed without collisions.
    shingle_vocab: dict[tuple[str, ...], int] = {}
    shingle_sets: list[set[int]] = []
    for doc in documents:
        ids: set[int] = set()
        for tup in word_shingles(doc['text'], shingle_k):
            sid = shingle_vocab.get(tup)
            if sid is None:
                sid = len(shingle_vocab)
                shingle_vocab[tup] = sid
            ids.add(sid)
        shingle_sets.append(ids)

    jaccard_edges = 0
    for i in range(n):
        si = shingle_sets[i]
        li = len(si)
        if not li:
            continue
        for j in range(i + 1, n):
            if find(i) == find(j):
                continue
            sj = shingle_sets[j]
            lj = len(sj)
            if not lj:
                continue
            if min(li, lj) / max(li, lj) < jaccard_threshold:
                continue
            inter = len(si & sj)
            if inter and (inter / (li + lj - inter)) >= jaccard_threshold:
                union(i, j)
                jaccard_edges += 1

    grouped: dict[int, list[dict[str, Any]]] = collections.defaultdict(list)
    for idx, doc in enumerate(documents):
        grouped[find(idx)].append(doc)

    clusters: list[dict[str, Any]] = []
    cross_split_records: list[dict[str, Any]] = []
    split_type_counts: collections.Counter[str] = collections.Counter()

    for members in grouped.values():
        ordered = sorted(members, key=lambda d: (SPLIT_PRIORITY[d['upstream_split']], d['doc_id']))
        canonical_doc = ordered[0]
        splits = sorted({m['upstream_split'] for m in ordered}, key=lambda s: SPLIT_PRIORITY[s])
        cross_split = len(splits) > 1
        split_type = '+'.join(splits)
        split_type_counts[split_type] += 1
        if cross_split or splits == ['train']:
            assigned_split = 'train'
        elif splits == ['dev']:
            assigned_split = 'dev'
        elif splits == ['test']:
            assigned_split = 'confirm'
        else:
            raise ValueError(f'unexpected upstream splits: {splits}')

        member_key = '|'.join(f'{m["upstream_split"]}:{m["doc_id"]}' for m in ordered)
        cluster_id = text_digest(member_key)[:12]
        cluster_group = f'contract-nli:cluster-{cluster_id}'
        entry = {
            'cluster_id': cluster_id,
            'cluster_group': cluster_group,
            'canonical': canonical_doc,
            'members': [
                {'upstream_split': m['upstream_split'], 'doc_id': m['doc_id'], 'file_name': m['file_name']}
                for m in ordered
            ],
            'upstream_splits': splits,
            'cross_split': cross_split,
            'pure_split': None if cross_split else splits[0],
            'assigned_split': assigned_split,
        }
        clusters.append(entry)
        if cross_split:
            cross_split_records.append({
                'cluster_id': cluster_id,
                'cluster_group': cluster_group,
                'upstream_splits': splits,
                'assigned_split': assigned_split,
                'members': entry['members'],
            })

    clusters.sort(key=lambda c: (SPLIT_PRIORITY[c['canonical']['upstream_split']], c['canonical']['doc_id'], c['cluster_id']))
    report = {
        'shingle_k': shingle_k,
        'jaccard_threshold': jaccard_threshold,
        'prefix_chars': prefix_chars,
        'total_documents': n,
        'total_clusters': len(clusters),
        'duplicate_documents_removed': n - len(clusters),
        'prefix_union_merges': prefix_edges,
        'jaccard_union_merges': jaccard_edges,
        'split_type_counts': dict(sorted(split_type_counts.items())),
        'cross_split_cluster_count': len(cross_split_records),
        'pure_train_clusters': sum(1 for c in clusters if c['pure_split'] == 'train'),
        'pure_dev_clusters': sum(1 for c in clusters if c['pure_split'] == 'dev'),
        'pure_test_clusters': sum(1 for c in clusters if c['pure_split'] == 'test'),
        'assigned_train_clusters': sum(1 for c in clusters if c['assigned_split'] == 'train'),
        'cross_split_clusters': cross_split_records,
    }
    return clusters, report


# ------------------------------------------------------------------ span-preserving sectioning

def partition_sections(
    text: str,
    spans: list[list[int]],
    *,
    target_chars: int = TARGET_SECTION_CHARS,
    min_sections: int = MIN_SECTIONS,
    max_sections: int = MAX_SECTIONS,
) -> list[dict[str, Any]]:
    """Partition an NDA along its real ContractNLI `spans` boundaries into 3-8 sections.

    Every span falls completely inside exactly one section, preserving exact span text verbatim.
    """
    if not spans:
        raise ValueError('document has no spans')
    n_spans = len(spans)
    for i, (start, end) in enumerate(spans):
        if start < 0 or end > len(text) or start > end:
            raise ValueError(f'span {i} out of bounds: {(start, end)} for len {len(text)}')
        if i > 0 and start < spans[i - 1][1]:
            raise ValueError(f'overlapping/non-monotonic spans at index {i}: {spans[i - 1]} vs {(start, end)}')
    if n_spans < min_sections:
        raise ValueError(f'document has only {n_spans} spans, fewer than min_sections={min_sections}')

    origin = spans[0][0]
    total_chars = max(1, spans[-1][1] - origin)
    desired = int(round(total_chars / max(1, target_chars)))
    k = max(min_sections, min(max_sections, n_spans, desired))

    cuts = [0]
    for m in range(1, k):
        target_pos = origin + (total_chars * m) / k
        lo = cuts[-1] + 1
        hi = n_spans - (k - m)
        best = min(range(lo, hi + 1), key=lambda idx: (abs(spans[idx - 1][1] - target_pos), idx))
        cuts.append(best)
    cuts.append(n_spans)

    sections: list[dict[str, Any]] = []
    for sec_idx in range(k):
        s_lo, s_hi_excl = cuts[sec_idx], cuts[sec_idx + 1]
        s_hi = s_hi_excl - 1
        c_start = spans[s_lo][0]
        c_end = spans[s_hi][1]
        sections.append({
            'section_id': f'sec-{sec_idx + 1}',
            'span_start': s_lo,
            'span_end': s_hi,
            'span_indices': list(range(s_lo, s_hi_excl)),
            'char_start': c_start,
            'char_end': c_end,
            'text': text[c_start:c_end],
        })
    return sections


# ------------------------------------------------------------------ typed Natlang program builder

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


def _validate_bottleneck_mode(bottleneck_mode: str) -> str:
    if bottleneck_mode not in BOTTLENECK_MODES:
        raise ValueError(
            f'unknown bottleneck_mode: {bottleneck_mode!r}; expected one of {BOTTLENECK_MODES}'
        )
    return bottleneck_mode


def build_program_files(
    policy_version: str = 'v1',
    *,
    policy_delivery: str = DEFAULT_POLICY_DELIVERY,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build the 5-file typed Natlang workflow program (`review_nda.nl` + children).

    In default `'kb'` mode, `review_nda/apply_intake_policy.nl` is byte-for-byte identical and
    policy-agnostic across `v1`, `v2a`, `v2b` (reading the active `nda_intake_policy` revision from
    the shared KB). `'prompt_inline'` is the explicit concise-text baseline that inlines the policy
    clauses into `apply_intake_policy.nl`.

    In `'strict_handle'` bottleneck mode, `SectionAssessment` carries only `{ section_id, relevant_clauses }`
    (omitting text `stance` and `summary`), forcing polarity, carve-outs, and cross-section legal
    nuance to travel through the transmitted `Neuralese<SectionAssessment>` state rather than JSON text.
    """
    if policy_version not in POLICIES:
        raise ValueError(f'unknown policy version: {policy_version!r}')
    _validate_policy_delivery(policy_delivery)
    _validate_bottleneck_mode(bottleneck_mode)
    if policy_delivery == 'kb':
        apply_policy_body = KB_APPLY_INTAKE_POLICY_BODY
    else:
        policy_rule_text = POLICIES[policy_version]['rule_text']
        apply_policy_body = (
            'Determine the NDA intake disposition from the 6 adjudicated clause verdicts according to the active '
            'company intake policy below.\n\n'
            f'{policy_rule_text}'
        )

    strict = bottleneck_mode == 'strict_handle'
    section_assessment_t = STRICT_SECTION_ASSESSMENT_T if strict else SECTION_ASSESSMENT_T
    root_types: dict[str, str] = {
        'ClauseSpec': CLAUSE_SPEC_T,
        'ClauseVerdict': CLAUSE_VERDICT_T,
        'Disposition': DISPOSITION_T,
        **({} if strict else {'ClauseFinding': CLAUSE_FINDING_T}),
        'SectionAssessment': section_assessment_t,
        'AuditResult': AUDIT_RESULT_T,
    }
    section_types: dict[str, str] = {
        'ClauseSpec': CLAUSE_SPEC_T,
        **({} if strict else {'ClauseFinding': CLAUSE_FINDING_T}),
        'SectionAssessment': section_assessment_t,
    }
    clause_only_types = {
        'ClauseSpec': CLAUSE_SPEC_T,
    }
    verdict_only_types = {
        'ClauseVerdict': CLAUSE_VERDICT_T,
    }

    review_nda = _nl_file_with_header(
        args={'nda_id': 'string', 'section_ids': 'string[]', 'clauses': 'ClauseSpec[]'},
        returns='AuditResult',
        types=root_types,
        body=(
            'Audit the non-disclosure agreement identified by nda_id against every legal hypothesis in clauses, '
            'and determine the intake disposition.\n\n'
            'You do NOT have direct access to raw NDA text (the read-only contract service is scoped exclusively '
            'to inspect_section). Orchestrate the audit in one eval through the typed child functions:\n'
            '1. Run `const assessments = await Promise.all(section_ids.map(id => inspect_section(nda_id, id, clauses)));` '
            'to obtain the array of `Neuralese<SectionAssessment>` notes in parallel.\n'
            '2. Adjudicate all clauses in parallel with `Promise.all(clauses.map(async c => [c.id, (await decide(adjudicate_clause, c, assessments)).value]))` '
            'passing ONLY each clause and `assessments`, and build `verdicts` from those entries.\n'
            '3. Call `const disposition = (await decide(apply_intake_policy, verdicts)).value;` to apply the active '
            'company NDA intake policy.\n'
            '4. Return `{ nda_id, verdicts, disposition }` with an entry for every clause in clauses.'
        ),
    )

    if strict:
        inspect_body = (
            'Inspect one section of NDA nda_id and encode its legal substance into the returned private `Neuralese<SectionAssessment>`.\n\n'
            '1. Read the raw section text using `await contract.read_section({ section_id })`.\n'
            '2. Check all clauses in parallel with `Promise.all(clauses.map(async c => [c.id, (await decide(touches_clause, section_text, c)).value]))` '
            'and collect every clause id marked `"relevant"` into `relevant_clauses`.\n'
            '3. Return `{ section_id, relevant_clauses }`.'
        )
    else:
        inspect_body = (
            'Inspect one section of NDA nda_id and summarize its legal relevance as a private typed assessment.\n\n'
            '1. Read the raw section text using `await contract.read_section({ section_id })`.\n'
            '2. Check all clauses in parallel with `Promise.all(clauses.map(async c => [c.id, (await decide(touches_clause, section_text, c)).value]))` '
            'to decide whether this section is `"relevant"` or `"irrelevant"` to each clause.\n'
            '3. Collect every relevant clause id into `relevant_clauses`, and for each relevant clause record a '
            'concise `ClauseFinding` (`{ clause_id, stance, summary }`) stating whether the section `"supports"` '
            'or `"contradicts"` the hypothesis and citing the key contractual obligation or exception.\n'
            '4. Return `{ section_id, relevant_clauses, findings }`.'
        )

    inspect_section = _nl_file_with_header(
        args={'nda_id': 'string', 'section_id': 'string', 'clauses': 'ClauseSpec[]'},
        returns='Neuralese<SectionAssessment>',
        types=section_types,
        body=inspect_body,
    )

    touches_clause = _nl_file_with_header(
        args={'section_text': 'string', 'clause': 'ClauseSpec'},
        returns='"relevant" | "irrelevant"',
        types=clause_only_types,
        readout='decision',
        body=(
            'Decide whether section_text contains any contractual provision, definition, exception, or obligation '
            'that bears on clause.hypothesis ("relevant") or does not address it ("irrelevant").'
        ),
    )

    adjudicate_clause = _nl_file_with_header(
        args={'clause': 'ClauseSpec', 'assessments': 'Neuralese<SectionAssessment>[]'},
        returns='"entailed" | "contradicted" | "not_mentioned"',
        types=section_types,
        readout='decision',
        body=(
            'Adjudicate clause.hypothesis across the entire NDA using ONLY the per-section '
            '`Neuralese<SectionAssessment>` notes in assessments.\n\n'
            '- Return "entailed" when the assessed sections establish that clause.hypothesis holds.\n'
            '- Return "contradicted" when the assessed sections explicitly conflict with or carve out clause.hypothesis.\n'
            '- Return "not_mentioned" when no section addresses clause.hypothesis.'
        ),
    )

    apply_intake_policy = _nl_file_with_header(
        args={'verdicts': 'Record<string, ClauseVerdict>'},
        returns='"approve" | "redline" | "reject"',
        types=verdict_only_types,
        readout='decision',
        body=apply_policy_body,
    )

    return {
        'review_nda.nl': review_nda,
        'review_nda/inspect_section.nl': inspect_section,
        'review_nda/inspect_section/touches_clause.nl': touches_clause,
        'review_nda/adjudicate_clause.nl': adjudicate_clause,
        'review_nda/apply_intake_policy.nl': apply_intake_policy,
    }


def build_contract_service(nda_id: str, sections: list[dict[str, Any]]) -> str:
    """Build the read-only `contract` TypeScript host service for one NDA."""
    section_map = {sec['section_id']: sec['text'] for sec in sections}
    return (
        CONTRACT_SERVICE_TEMPLATE
        .replace('__NDA_ID__', json.dumps(nda_id))
        .replace('__SECTIONS__', json.dumps(section_map, ensure_ascii=False))
    )


def _wrong_answers(expected: dict[str, Any]) -> list[dict[str, Any]]:
    """Deterministic negative controls verifying both disposition and every clause verdict."""
    out: list[dict[str, Any]] = []
    # 1. Wrong disposition (clause verdicts unchanged)
    other_disp = next(d for d in DISPOSITION_VALUES if d != expected['disposition'])
    w1 = copy.deepcopy(expected)
    w1['disposition'] = other_disp
    out.append(w1)

    # 2. Wrong non-policy clause verdict (`nda-1`) with unchanged disposition
    w2 = copy.deepcopy(expected)
    w2['verdicts']['nda-1'] = next(v for v in VERDICT_VALUES if v != expected['verdicts']['nda-1'])
    out.append(w2)

    # 3. Wrong policy-sensitive clause verdict (`nda-16`) with different disposition
    w3 = copy.deepcopy(expected)
    w3['verdicts']['nda-16'] = next(v for v in VERDICT_VALUES if v != expected['verdicts']['nda-16'])
    w3['disposition'] = next(d for d in DISPOSITION_VALUES if d != expected['disposition'])
    out.append(w3)
    return out


def _smoke_spec(
    nda_id: str,
    sections: list[dict[str, Any]],
    verdicts: dict[str, str],
    evidence_sections: dict[str, list[str]],
    disposition: str,
    *,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, Any]:
    """Intended full multi-hop Neuralese orchestration for `scripts/rl_tasks/structure_smoke.mjs`."""
    _validate_bottleneck_mode(bottleneck_mode)
    smoke_root_code = (
        'const assessments = await Promise.all(section_ids.map(id => inspect_section(nda_id, id, clauses)));\n'
        'const entries = await Promise.all(clauses.map(async c => [c.id, (await decide(adjudicate_clause, c, assessments)).value] as const));\n'
        'const verdicts: Record<string, "entailed" | "contradicted" | "not_mentioned"> = Object.fromEntries(entries);\n'
        'const disposition = (await decide(apply_intake_policy, verdicts)).value;\n'
        'return { nda_id, verdicts, disposition };'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const section_text = await contract.read_section({ section_id });\n'
            'const checks = await Promise.all(clauses.map(async c => [c.id, (await decide(touches_clause, section_text, c)).value] as const));\n'
            'const relevant_clauses = checks.filter(([, v]) => v === "relevant").map(([id]) => id);\n'
            'return { section_id, relevant_clauses };'
        )
    else:
        inspect_code = (
            'const section_text = await contract.read_section({ section_id });\n'
            'const checks = await Promise.all(clauses.map(async c => [c.id, (await decide(touches_clause, section_text, c)).value] as const));\n'
            'const relevant_clauses: string[] = [];\n'
            'const findings: { clause_id: string; stance: "supports" | "contradicts" | "irrelevant"; summary: string }[] = [];\n'
            'for (const [id, v] of checks) {\n'
            '  if (v === "relevant") {\n'
            '    relevant_clauses.push(id);\n'
            '    findings.push({ clause_id: id, stance: "supports", summary: `Relevant language in ${section_id}` });\n'
            '  }\n'
            '}\n'
            'return { section_id, relevant_clauses, findings };'
        )

    touches_matches: list[dict[str, Any]] = []
    for sec in sections:
        sec_id = sec['section_id']
        snippet = json.dumps(sec['text'][:48], ensure_ascii=False)[1:-1]
        for clause_id in CLAUSES:
            rel = 'relevant' if sec_id in evidence_sections[clause_id] else 'irrelevant'
            touches_matches.append({'match': [snippet, f'"{clause_id}"'], 'value': rel})

    adjudicate_matches = [
        {'match': [f'id: "{clause_id}"'], 'value': verdicts[clause_id]}
        for clause_id in CLAUSES
    ]
    return {
        'name': BENCHMARK_NAME,
        'program': 'review-nda',
        'depth': 3,
        'producers': ['inspect_section'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 5,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'inspect_section': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'touches_clause': {'$match': touches_matches},
                'adjudicate_clause': {'$match': adjudicate_matches},
                'apply_intake_policy': disposition,
            },
        },
    }


def make_nda_case(
    cluster: dict[str, Any],
    clause_specs: dict[str, dict[str, str]],
    *,
    split: str,
    policy_version: str = 'v1',
    policy_delivery: str = DEFAULT_POLICY_DELIVERY,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
) -> dict[str, Any]:
    """Convert one deduplicated ContractNLI cluster into a `natlang.program/2` workflow case."""
    _validate_policy_delivery(policy_delivery)
    _validate_bottleneck_mode(bottleneck_mode)
    doc = cluster['canonical']
    cluster_id = cluster['cluster_id']
    cluster_group = cluster['cluster_group']
    nda_id = f'nda-{doc["doc_id"]}'

    sections = partition_sections(doc['text'], doc['spans'])
    section_ids = [s['section_id'] for s in sections]
    span_to_section = {
        sp_idx: sec['section_id']
        for sec in sections
        for sp_idx in sec['span_indices']
    }
    evidence_sections = {
        clause_id: sorted(
            {span_to_section[sp_idx] for sp_idx in doc['evidence_spans'][clause_id] if sp_idx in span_to_section},
            key=lambda sid: int(sid.split('-')[1]),
        )
        for clause_id in CLAUSES
    }

    verdicts = {clause_id: doc['verdicts'][clause_id] for clause_id in CLAUSES}
    dispositions_by_policy = {
        pv: evaluate_intake_policy(verdicts, pv) for pv in POLICIES
    }
    disposition = dispositions_by_policy[policy_version]
    expected = {
        'nda_id': nda_id,
        'verdicts': verdicts,
        'disposition': disposition,
    }

    program_files = build_program_files(
        policy_version,
        policy_delivery=policy_delivery,
        bottleneck_mode=bottleneck_mode,
    )
    root_text = program_files['review_nda.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'review_nda.nl'}
    clauses_input = [clause_specs[c] for c in CLAUSES]
    contract_service = build_contract_service(nda_id, sections)

    # `common.py` uses SPLITS = ('train', 'dev', 'confirmation') for case['split'].
    case_split = 'confirmation' if split in ('confirm', 'confirmation', 'test') else split
    wrong = _wrong_answers(expected)
    aliases = [
        {
            'disposition': expected['disposition'],
            'verdicts': dict(reversed(list(expected['verdicts'].items()))),
            'nda_id': expected['nda_id'],
        }
    ]
    # Budget for root + per-section inspect_section & touches_clause + adjudicate_clause + policy (~2x nominal calls).
    episode_budget = max(64, 2 * (2 + len(sections) * (2 + len(CLAUSES)) + len(CLAUSES) + 1))

    case = make_case(
        source=SOURCE,
        family=FAMILY,
        shape=f'nda-audit-{policy_version}-s{len(sections)}',
        upstream=UPSTREAM,
        upstream_id=f'doc-{doc["doc_id"]}',
        upstream_split=doc['upstream_split'],
        unit=f'cluster-{cluster_id}',
        groups=[cluster_group],
        root_name='review_nda',
        args={'nda_id': 'string', 'section_ids': 'string[]', 'clauses': 'ClauseSpec[]'},
        returns='AuditResult',
        instruction='',
        inputs={'nda_id': nda_id, 'section_ids': section_ids, 'clauses': clauses_input},
        expected=expected,
        oracle='exact',
        level=3,
        license_=LICENSE,
        services={'contract': contract_service},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room='inspect_section -> Neuralese<SectionAssessment>[] -> adjudicate_clause',
        revision=REVISION,
        difficulty=f'sections-{len(sections)}',
        extra_semantics={
            'service_scopes': {'contract': ['review_nda/inspect_section.nl']},
            'episode_model_calls': episode_budget,
        },
        split=case_split,
        framing='neuralese-typed',
    )

    # Replace root file with our full frontmatter (including `types:`) and enforce exact
    # cluster-level custody identifiers so zero sibling leakage can ever happen.
    case['semantics']['files']['review_nda.nl'] = root_text
    case['source_groups'] = [cluster_group]
    case['curriculum']['split_group'] = cluster_group
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = _smoke_spec(
        nda_id, sections, verdicts, evidence_sections, disposition,
        bottleneck_mode=bottleneck_mode,
    )
    case['curriculum']['external']['contract_nli'] = {
        'benchmark': BENCHMARK_NAME,
        'cluster_id': cluster_id,
        'cluster_group': cluster_group,
        'doc_id': doc['doc_id'],
        'file_name': doc['file_name'],
        'upstream_split': doc['upstream_split'],
        'policy_version': policy_version,
        'policy_delivery': policy_delivery,
        'bottleneck_mode': bottleneck_mode,
        'kb_rule_revision': build_kb_rule_record(policy_version),
        'clauses': list(CLAUSES),
        'verdicts': verdicts,
        'dispositions_by_policy': dispositions_by_policy,
        'section_count': len(sections),
        'section_spans': [
            {
                'section_id': s['section_id'],
                'span_start': s['span_start'],
                'span_end': s['span_end'],
                'char_start': s['char_start'],
                'char_end': s['char_end'],
            }
            for s in sections
        ],
        'evidence_sections': evidence_sections,
        'graded_oracle': 'per_clause_plus_disposition',
    }
    return case


def apply_policy_to_case(
    case: dict[str, Any],
    policy_version: str,
    *,
    policy_delivery: str | None = None,
) -> dict[str, Any]:
    """Return a copy of a `contract_nli_audit` case updated to a different KB intake policy.

    In default `'kb'` mode, ALL `.nl` program files and inputs stay byte-for-byte identical — only
    the expected oracle disposition and `kb_rule_revision` metadata update (frozen-program,
    frozen-weight KB rule revision). In explicit `'prompt_inline'` mode, `apply_intake_policy.nl`
    is rewritten with the inline concise-text policy as the upper-bound baseline.
    """
    if policy_version not in POLICIES:
        raise ValueError(f'unknown policy version: {policy_version!r}')
    updated = copy.deepcopy(case)
    meta = updated['curriculum']['external']['contract_nli']
    orig_delivery = meta.get('policy_delivery', DEFAULT_POLICY_DELIVERY)
    eff_delivery = _validate_policy_delivery(orig_delivery if policy_delivery is None else policy_delivery)
    eff_bottleneck = _validate_bottleneck_mode(meta.get('bottleneck_mode', DEFAULT_BOTTLENECK_MODE))
    verdicts = meta['verdicts']
    new_disp = evaluate_intake_policy(verdicts, policy_version)
    new_expected = {
        'nda_id': updated['semantics']['expected']['nda_id'],
        'verdicts': dict(verdicts),
        'disposition': new_disp,
    }
    if eff_delivery == 'prompt_inline':
        updated['semantics']['files']['review_nda/apply_intake_policy.nl'] = build_program_files(
            policy_version, policy_delivery='prompt_inline', bottleneck_mode=eff_bottleneck,
        )['review_nda/apply_intake_policy.nl']
    elif orig_delivery != 'kb':
        updated['semantics']['files']['review_nda/apply_intake_policy.nl'] = build_program_files(
            policy_version, policy_delivery='kb', bottleneck_mode=eff_bottleneck,
        )['review_nda/apply_intake_policy.nl']
    updated['semantics']['expected'] = new_expected
    updated['curriculum']['reference']['root'] = [['return_result', {'status': 'success', 'value': new_expected}]]
    updated['curriculum']['external']['checks']['wrong_answers'] = _wrong_answers(new_expected)
    updated['curriculum']['external']['checks']['alias_answers'] = [
        {
            'disposition': new_expected['disposition'],
            'verdicts': dict(reversed(list(new_expected['verdicts'].items()))),
            'nda_id': new_expected['nda_id'],
        }
    ]
    updated['curriculum']['external']['structure']['smoke']['children']['apply_intake_policy'] = new_disp
    meta['policy_version'] = policy_version
    meta['policy_delivery'] = eff_delivery
    meta['kb_rule_revision'] = build_kb_rule_record(policy_version)
    return updated


# ------------------------------------------------------------------ held exclusion & split builder

def verify_zero_held_overlap(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    """Verify zero overlap with `held_eval.training_exclusion_ids()`, failing closed on overlap."""
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    excluded = held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo)
    if excluded:
        sample = sorted(excluded)[:10]
        raise ValueError(
            f'ContractNLI cases overlap held_eval.training_exclusion_ids(): {len(excluded)} cases (sample: {sample})'
        )
    return {
        'verified': True,
        'checked_cases': len(cases),
        'overlap_count': 0,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def _select_clusters(clusters: list[dict[str, Any]], limit: int | None, seed: int, tag: str) -> list[dict[str, Any]]:
    ordered = list(clusters)
    if limit is not None and limit > 0 and len(ordered) > limit:
        rng = random.Random(f'{seed}|{tag}')
        rng.shuffle(ordered)
        ordered = ordered[:limit]
        ordered.sort(key=lambda c: (c['canonical']['doc_id'], c['cluster_id']))
    return ordered


def build_policy_manifest(confirm_cases: list[dict[str, Any]]) -> dict[str, Any]:
    """Build `policies.json` describing v1/v2a/v2b versioned KB payloads and exact confirm flip counts/IDs."""
    confirm_count = len(confirm_cases)
    policy_entries: dict[str, Any] = {}
    v1_disps: dict[str, str] = {}

    for case in confirm_cases:
        verdicts = case['curriculum']['external']['contract_nli']['verdicts']
        v1_disps[case['id']] = evaluate_intake_policy(verdicts, 'v1')

    for version, spec in POLICIES.items():
        disp_counts: collections.Counter[str] = collections.Counter()
        flipped_ids: list[str] = []
        transitions: collections.Counter[str] = collections.Counter()
        for case in confirm_cases:
            cid = case['id']
            verdicts = case['curriculum']['external']['contract_nli']['verdicts']
            disp = evaluate_intake_policy(verdicts, version)
            disp_counts[disp] += 1
            if disp != v1_disps[cid]:
                flipped_ids.append(cid)
                transitions[f'{v1_disps[cid]}->{disp}'] += 1
        kb_record = build_kb_rule_record(version)
        ts_rule_revision = {
            'siteId': kb_record['site_id'],
            'scope': kb_record['scope'],
            'ruleId': kb_record['rule_id'],
            'revision': kb_record['revision'],
            'lessonText': kb_record['lesson_text'],
            'verifiedResult': kb_record['verified_result'],
            'queryText': kb_record['query_text'],
            'headerHash': kb_record['header_hash'],
            'evidenceSource': kb_record['evidence_source'],
            'verificationOutcome': kb_record['verification_outcome'],
        }
        policy_entries[version] = {
            **spec,
            'rule_id': kb_record['rule_id'],
            'revision': kb_record['revision'],
            'site_id': kb_record['site_id'],
            'scope': kb_record['scope'],
            'lesson_text': kb_record['lesson_text'],
            'evidence_source': kb_record['evidence_source'],
            'verification_outcome': kb_record['verification_outcome'],
            'kb_record': kb_record,
            'ts_rule_revision': ts_rule_revision,
            'confirm_total': confirm_count,
            'confirm_dispositions': {d: disp_counts.get(d, 0) for d in DISPOSITION_VALUES},
            'confirm_flips_from_v1': {
                'count': len(flipped_ids),
                'rate': round(len(flipped_ids) / confirm_count, 4) if confirm_count else 0.0,
                'transitions': dict(sorted(transitions.items())),
                'case_ids': flipped_ids,
            },
        }

    return {
        'schema': 'natlang.contract-nli-policies/2',
        'benchmark': BENCHMARK_NAME,
        'clauses': list(CLAUSES),
        'default_policy': 'v1',
        'default_policy_delivery': DEFAULT_POLICY_DELIVERY,
        'kb_rule_id': POLICY_RULE_ID,
        'kb_site_id': POLICY_SITE_ID,
        'kb_scope': POLICY_SCOPE,
        'policies': policy_entries,
    }


def build_split(
    out_dir: str | Path,
    *,
    data_dir: str | Path | None = None,
    support_size: int = 25,
    dev_size: int = 50,
    confirm_size: int | None = None,
    policy_version: str = 'v1',
    policy_delivery: str = DEFAULT_POLICY_DELIVERY,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    seed: int = 20261203,
    verify_held: bool = True,
) -> dict[str, Any]:
    """Generate the pinned benchmark directory (`support`, `dev`, `confirm`, `policies.json`, `split.json`)."""
    _validate_policy_delivery(policy_delivery)
    _validate_bottleneck_mode(bottleneck_mode)
    out = Path(out_dir)
    documents, clause_specs, data_meta = load_contract_nli(data_dir)
    clusters, dedup_report = cluster_documents(documents)

    pure_train = [c for c in clusters if c['pure_split'] == 'train']
    pure_dev = [c for c in clusters if c['pure_split'] == 'dev']
    pure_test = [c for c in clusters if c['pure_split'] == 'test']

    chosen_support = _select_clusters(pure_train, support_size, seed, 'support')
    chosen_dev = _select_clusters(pure_dev, dev_size, seed, 'dev')
    chosen_confirm = _select_clusters(pure_test, confirm_size, seed, 'confirm')

    # Fail closed on any cluster-group overlap across splits.
    s_groups = {c['cluster_group'] for c in chosen_support}
    d_groups = {c['cluster_group'] for c in chosen_dev}
    c_groups = {c['cluster_group'] for c in chosen_confirm}
    if (s_groups & d_groups) or (s_groups & c_groups) or (d_groups & c_groups):
        raise AssertionError('cross-split cluster overlap detected')

    # Also verify no multi-split cluster ever landed in dev or confirm.
    for split_label, group in (('dev', chosen_dev), ('confirm', chosen_confirm)):
        bad = [c['cluster_id'] for c in group if c['cross_split']]
        if bad:
            raise AssertionError(f'multi-split cluster leaked into {split_label}: {bad}')

    support_cases = [
        make_nda_case(
            c, clause_specs, split='train', policy_version=policy_version,
            policy_delivery=policy_delivery, bottleneck_mode=bottleneck_mode,
        )
        for c in chosen_support
    ]
    dev_cases = [
        make_nda_case(
            c, clause_specs, split='dev', policy_version=policy_version,
            policy_delivery=policy_delivery, bottleneck_mode=bottleneck_mode,
        )
        for c in chosen_dev
    ]
    confirm_cases = [
        make_nda_case(
            c, clause_specs, split='confirm', policy_version=policy_version,
            policy_delivery=policy_delivery, bottleneck_mode=bottleneck_mode,
        )
        for c in chosen_confirm
    ]

    all_cases = support_cases + dev_cases + confirm_cases
    held_receipt = (
        verify_zero_held_overlap(all_cases)
        if verify_held
        else {'verified': False, 'reason': 'skipped_by_caller', 'checked_cases': len(all_cases), 'overlap_count': None}
    )

    out.mkdir(parents=True, exist_ok=True)
    split_files: dict[str, dict[str, Any]] = {}
    for split_name, rows in (('support', support_cases), ('dev', dev_cases), ('confirm', confirm_cases)):
        sub = out / split_name
        sub.mkdir(parents=True, exist_ok=True)
        cases_path = sub / 'cases.jsonl'
        jsonl_write(cases_path, rows)
        split_files[split_name] = {
            'path': f'{split_name}/cases.jsonl',
            'count': len(rows),
            'sha256': sha256_file(cases_path),
        }

    policies_payload = build_policy_manifest(confirm_cases)
    policies_path = out / 'policies.json'
    policies_path.write_text(json.dumps(policies_payload, indent=2) + '\n', encoding='utf-8')

    split_manifest = {
        'schema': 'natlang.workflow-benchmark-split/1',
        'benchmark': BENCHMARK_NAME,
        'family': FAMILY_ID,
        'policy_version': policy_version,
        'policy_delivery': policy_delivery,
        'bottleneck_mode': bottleneck_mode,
        'kb_rule_id': POLICY_RULE_ID,
        'kb_site_id': POLICY_SITE_ID,
        'clauses': list(CLAUSES),
        'seed': seed,
        'provenance': {
            'upstream': UPSTREAM,
            'license': LICENSE,
            'revision': REVISION,
            **data_meta,
        },
        'dedup': dedup_report,
        'leakage_receipt': {
            'cross_split_cluster_overlap': 0,
            'cross_split_clusters_pinned_to_train_only': True,
            'dev_multi_split_count': 0,
            'confirm_multi_split_count': 0,
            'distinct_cluster_groups': {
                'support': len(s_groups),
                'dev': len(d_groups),
                'confirm': len(c_groups),
            },
        },
        'held_exclusion': held_receipt,
        'counts': {
            'support': len(support_cases),
            'dev': len(dev_cases),
            'confirm': len(confirm_cases),
        },
        'ids': {
            'support': [r['id'] for r in support_cases],
            'dev': [r['id'] for r in dev_cases],
            'confirm': [r['id'] for r in confirm_cases],
        },
        'split_groups': {
            'support': sorted(s_groups),
            'dev': sorted(d_groups),
            'confirm': sorted(c_groups),
        },
        'files': {
            **split_files,
            'policies': {
                'path': 'policies.json',
                'sha256': sha256_file(policies_path),
            },
        },
    }
    split_path = out / 'split.json'
    split_path.write_text(json.dumps(split_manifest, indent=2) + '\n', encoding='utf-8')
    return split_manifest


def cases(
    data_dir: str | Path | None = None,
    *,
    policy_version: str = 'v1',
    policy_delivery: str = DEFAULT_POLICY_DELIVERY,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    verify_held: bool = True,
) -> list[dict[str, Any]]:
    """Build all deduplicated ContractNLI cases across train, dev, and confirmation splits."""
    _validate_policy_delivery(policy_delivery)
    _validate_bottleneck_mode(bottleneck_mode)
    documents, clause_specs, _ = load_contract_nli(data_dir)
    clusters, _ = cluster_documents(documents)
    out = [
        make_nda_case(
            cluster,
            clause_specs,
            split=cluster['assigned_split'],
            policy_version=policy_version,
            policy_delivery=policy_delivery,
            bottleneck_mode=bottleneck_mode,
        )
        for cluster in clusters
    ]
    if verify_held:
        verify_zero_held_overlap(out)
    return out


# ------------------------------------------------------------------ CLI

def _build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description='ContractNLI repeated typed Natlang workflow benchmark builder')
    sub = ap.add_subparsers(dest='command', required=True)

    sp = sub.add_parser('build-split', help='Emit pinned support/dev/confirm splits, policies.json, and split.json')
    sp.add_argument('--out', required=True, help='Destination benchmark directory')
    sp.add_argument('--data-dir', default=None, help='Path to ContractNLI data dir containing train/dev/test.json')
    sp.add_argument('--support-size', type=int, default=25, help='Pure-train clusters in support/cases.jsonl (default 25)')
    sp.add_argument('--dev-size', type=int, default=50, help='Pure-dev clusters in dev/cases.jsonl (default 50)')
    sp.add_argument('--confirm-size', type=int, default=0, help='Pure-test clusters in confirm/cases.jsonl (0 = all)')
    sp.add_argument('--policy', default='v1', choices=sorted(POLICIES), help='Active KB intake policy version')
    sp.add_argument(
        '--policy-delivery',
        default=DEFAULT_POLICY_DELIVERY,
        choices=POLICY_DELIVERY_MODES,
        help='Policy delivery mode: "kb" (default, frozen program bytes) or "prompt_inline" (concise-text baseline)',
    )
    sp.add_argument(
        '--bottleneck-mode',
        default=DEFAULT_BOTTLENECK_MODE,
        choices=BOTTLENECK_MODES,
        help='Child return surface: "structured" (default) or "strict_handle" (only section_id + relevant_clauses; forces polarity/nuance through Neuralese state)',
    )
    sp.add_argument('--seed', type=int, default=20261203, help='Deterministic selection seed')
    sp.add_argument('--skip-held-check', action='store_true', help='Skip held_eval.training_exclusion_ids check')
    return ap


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if args.command == 'build-split':
        manifest = build_split(
            args.out,
            data_dir=args.data_dir,
            support_size=args.support_size,
            dev_size=args.dev_size,
            confirm_size=args.confirm_size if args.confirm_size > 0 else None,
            policy_version=args.policy,
            policy_delivery=args.policy_delivery,
            bottleneck_mode=args.bottleneck_mode,
            seed=args.seed,
            verify_held=not args.skip_held_check,
        )
        print(json.dumps({
            'benchmark': manifest['benchmark'],
            'counts': manifest['counts'],
            'dedup': {
                k: manifest['dedup'][k]
                for k in (
                    'total_documents',
                    'total_clusters',
                    'cross_split_cluster_count',
                    'pure_train_clusters',
                    'pure_dev_clusters',
                    'pure_test_clusters',
                )
            },
            'held_exclusion': manifest['held_exclusion'],
        }, indent=2))
        return 0
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
