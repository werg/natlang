#!/usr/bin/env python3
"""Automated 4-way split hygiene, 5-gate admission, and latency-tier classifier for AI-as-Function workflows.

Implements ``plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md`` §3.1–3.2 and
``plans/AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md`` §1–2:
  1. Verifies strict source-group disjointness across ``dev_pool``, ``student_train``,
     ``ctrl_val_pool``, and ``confirm`` (including max 20% source-group share per split).
  2. Verifies fuzzy text dedup (``< 0.8`` character-trigram Jaccard across splits) and zero
     collision against ``held_eval`` exclusion IDs.
  3. Enforces the 5 automated admission gates (oracle determinism + dummy failure, heuristic
     ceiling <= 50%, minimal local student <= 65%, policy-guided frontier >= 80%, zero leakage).
  4. Classifies workflow latency tier (``fast`` <= 10s, ``standard`` <= 30s, ``heavy`` > 30s) as
     RL scheduling metadata rather than an admission rejection.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import math
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence


SPLIT_PROFILES: dict[str, dict[str, int]] = {
    'train_fast': {'dev_pool': 20, 'student_train': 300, 'ctrl_val_pool': 100, 'confirm': 80},
    'train_heavy': {'dev_pool': 16, 'student_train': 150, 'ctrl_val_pool': 60, 'confirm': 40},
    'standing_eval': {'dev_pool': 16, 'student_train': 0, 'ctrl_val_pool': 0, 'confirm': 80},
    'fresh_confirm': {'dev_pool': 16, 'student_train': 0, 'ctrl_val_pool': 0, 'confirm': 80},
}
TRAIN_MINIMUMS = SPLIT_PROFILES['train_fast']


def split_minimums_for_profile(profile: str = 'train_fast') -> dict[str, int]:
    if profile not in SPLIT_PROFILES:
        raise ValueError(f'Unknown split_profile {profile!r}; expected one of {sorted(SPLIT_PROFILES)}')
    return dict(SPLIT_PROFILES[profile])


def _identity(row):
    return (str(row.get('id') or row.get('case_id') or '').strip(),
            str(row.get('source_group') or row.get('group') or '').strip())


def _registered_exclusions(splits):
    """Project workflow rows into the shared held-set and source-reservation checker."""
    from natlang_neuralese.rl import held_eval

    if not any(role == 'held-eval' for role, _ in held_eval.held_manifests()):
        raise ValueError('Missing held-eval registry entry. Configure the registry before admission.')
    cases = []
    for rows in splits.values():
        for row in rows:
            cid, group = _identity(row)
            cases.append({**row, 'id': cid, 'curriculum': {'split_group': group},
                          'source_groups': [group, *(row.get('source_groups') or ())]})
    return held_eval.training_exclusion_ids(cases)


def char_trigrams(text: str) -> set[str]:
    norm = ' '.join(str(text or '').lower().split())
    if len(norm) < 3:
        return {norm} if norm else set()
    return {norm[i:i + 3] for i in range(len(norm) - 2)}


def trigram_jaccard(a: str, b: str) -> float:
    ta, tb = char_trigrams(a), char_trigrams(b)
    if not ta and not tb:
        return 0.0
    union = len(ta | tb)
    return (len(ta & tb) / union) if union > 0 else 0.0


def classify_latency_tier(val_batch_seconds: float) -> str:
    """Latency tier metadata for Stage 3 RL batch sizing (never an admission rejection)."""
    s = float(val_batch_seconds)
    if not math.isfinite(s) or s < 0:
        raise ValueError('Validation latency must be finite and nonnegative.')
    if s <= 10.0:
        return 'fast'
    if s <= 30.0:
        return 'standard'
    return 'heavy'


def check_split_hygiene(
    splits: Mapping[str, Sequence[Mapping[str, Any]]],
    *,
    held_exclusion_ids: Sequence[str] = (),
    max_group_share: float = 0.20,
    max_trigram_overlap: float = 0.80,
    check_text_overlap: bool = True,
    split_profile: str = 'train_fast',
) -> dict[str, Any]:
    """Check 4-way source-group disjointness, group concentration, fuzzy text dedup, and held exclusions."""
    minimums = split_minimums_for_profile(split_profile)
    errors: list[str] = []
    for name, floor in minimums.items():
        rows = splits.get(name) or ()
        if floor > 0 and not rows:
            errors.append(f'missing or empty workflow split {name} (profile={split_profile})')
        elif floor == 0 and rows:
            errors.append(f'split {name} must be empty for profile={split_profile}, got {len(rows)} cases')
    for name in sorted(set(splits) - minimums.keys()):
        errors.append(f'unexpected split {name}')
    held_set = {str(x) for x in held_exclusion_ids}
    split_groups: dict[str, set[str]] = {}
    split_ids: dict[str, set[str]] = {}
    group_shares: dict[str, float] = {}

    for split_name, rows in splits.items():
        ids: set[str] = set()
        groups: Counter[str] = Counter()
        for row in rows:
            cid, grp = _identity(row)
            if not cid:
                errors.append(f'split {split_name} contains a case without id')
                continue
            if cid in ids:
                errors.append(f'duplicate case id {cid!r} inside split {split_name}')
            ids.add(cid)
            if cid in held_set:
                errors.append(f'case id {cid!r} in split {split_name} collides with held_eval exclusions')
            if not grp:
                errors.append(f'case {cid!r} in split {split_name} is missing source_group')
            else:
                groups[grp] += 1
                if grp in held_set:
                    errors.append(f'source_group {grp!r} in split {split_name} collides with held_eval exclusions')
        split_ids[split_name] = ids
        split_groups[split_name] = set(groups)
        for row in rows:
            for sibling in row.get('source_groups') or ():
                group = str(sibling).strip()
                split_groups[split_name].add(group)
                if group in held_set:
                    errors.append(f'source_group {group!r} in split {split_name} collides with held_eval exclusions')
        if rows:
            top_share = max(groups.values()) / len(rows) if groups else 1.0
            group_shares[split_name] = float(top_share)
            if top_share > float(max_group_share) + 1e-9:
                errors.append(
                    f'split {split_name} largest source group share {top_share:.3f} exceeds max {max_group_share:.2f}'
                )
        else:
            group_shares[split_name] = 0.0

    names = sorted(splits.keys())
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            a, b = names[i], names[j]
            id_overlap = split_ids[a] & split_ids[b]
            if id_overlap:
                errors.append(f'case id overlap between {a} and {b}: {sorted(id_overlap)[:5]}')
            grp_overlap = split_groups[a] & split_groups[b]
            if grp_overlap:
                errors.append(f'source_group overlap between {a} and {b}: {sorted(grp_overlap)[:5]}')

    max_observed_overlap = 0.0
    if check_text_overlap:
        # Tokenize each case once. Bound diagnostics to one example per split pair,
        # but still compute the true maximum rather than stopping at the first hit.
        texts = {}
        for name, rows in splits.items():
            texts[name] = []
            for row in rows:
                cid, _ = _identity(row)
                text = row.get('text') or row.get('input_text')
                if not isinstance(text, str) or not text.strip():
                    errors.append(f'{name}:{cid} needs text or input_text for the overlap audit')
                    continue
                texts[name].append((cid, char_trigrams(text)))
        for i, a in enumerate(names):
            for b in names[i+1:]:
                worst, pair = 0.0, None
                for aid, left in texts[a]:
                    for bid, right in texts[b]:
                        if min(len(left), len(right)) <= worst * max(len(left), len(right)):
                            continue
                        common = len(left & right)
                        overlap = common / (len(left) + len(right) - common)
                        if overlap > worst:
                            worst, pair = overlap, (aid, bid)
                max_observed_overlap = max(max_observed_overlap, worst)
                if pair and worst >= max_trigram_overlap:
                    errors.append(f'fuzzy text overlap {worst:.3f} >= {max_trigram_overlap} '
                                  f'between {a}:{pair[0]} and {b}:{pair[1]}')

    return {
        'ok': len(errors) == 0,
        'errors': errors,
        'largestGroupShare': group_shares,
        'maxTrigramOverlap': float(max_observed_overlap),
    }


# Complexity tiers classifying whether a workflow genuinely demands a rich multi-file NatLang codebase.
COMPLEXITY_TIERS: tuple[str, ...] = (
    'simple_function',
    'multi_stage_pipeline',
    'tool_using_agent_app',
    'stateful_service_app',
)


def evaluate_workflow_admission(
    *,
    workflow_id: str,
    splits: Mapping[str, Sequence[Mapping[str, Any]]],
    oracle_deterministic: bool,
    dummy_score: float,
    heuristic_score: float,
    minimal_local_score: float,
    frontier_val_score: float,
    val_batch_seconds: float,
    rubric_calibration_passed: bool = False,
    held_exclusion_ids: Sequence[str] = (),
    max_group_share: float = 0.20,
    max_trigram_overlap: float = 0.80,
    split_profile: str = 'train_fast',
    complexity_tier: str = 'simple_function',
    single_prompt_wrapper_score: float | None = None,
    requires_external_tools_or_state: bool = False,
    min_architecture_lift: float = 0.15,
) -> dict[str, Any]:
    """Run all automated admission gates (including Gate 6 anti-wrapper architectural necessity)."""
    if not isinstance(workflow_id, str) or not workflow_id.strip():
        raise ValueError('Provide a nonempty workflow_id.')
    if complexity_tier not in COMPLEXITY_TIERS:
        raise ValueError(f'Unknown complexity_tier {complexity_tier!r}; expected one of {COMPLEXITY_TIERS}')
    minimums = split_minimums_for_profile(split_profile)
    if not 0 < max_group_share <= 0.20 or not 0 < max_trigram_overlap <= 0.80:
        raise ValueError('Admission thresholds cannot relax the source group and text overlap limits.')
    scores = (dummy_score, heuristic_score, minimal_local_score, frontier_val_score)
    if any(type(x) not in (int, float) or not 0 <= x <= 1 for x in scores):
        raise ValueError('All baseline scores must be numbers in [0, 1].')
    if single_prompt_wrapper_score is not None and (
        type(single_prompt_wrapper_score) not in (int, float) or not 0 <= single_prompt_wrapper_score <= 1
    ):
        raise ValueError('single_prompt_wrapper_score must be a number in [0, 1] when provided.')
    hygiene = check_split_hygiene(
        splits,
        held_exclusion_ids=held_exclusion_ids,
        max_group_share=max_group_share,
        max_trigram_overlap=max_trigram_overlap,
        split_profile=split_profile,
    )
    counts = {name: len(splits.get(name, ())) for name in minimums}
    for name, minimum in minimums.items():
        if counts[name] < minimum:
            hygiene['errors'].append(f'{name} has {counts[name]} cases, requires at least {minimum}')
    if not hygiene['errors']:
        collisions = _registered_exclusions(splits)
        if collisions:
            hygiene['errors'].append(f'held registry collisions: {sorted(collisions)[:5]}')
    hygiene['ok'] = not hygiene['errors']

    if complexity_tier == 'simple_function':
        architecture_necessity = True
    else:
        has_lift = (
            single_prompt_wrapper_score is not None
            and (float(frontier_val_score) - float(single_prompt_wrapper_score)) >= float(min_architecture_lift)
        )
        architecture_necessity = bool(requires_external_tools_or_state) or has_lift

    gates = {
        'oracle_determinism_and_dummy': oracle_deterministic is True and float(dummy_score) <= 0.25,
        'heuristic_ceiling_le_50': float(heuristic_score) <= 0.50,
        'minimal_local_le_65': float(minimal_local_score) <= 0.65,
        'frontier_ceiling_ge_80': float(frontier_val_score) >= 0.80,
        'zero_leakage_and_hygiene': bool(hygiene['ok']),
        'rubric_rank_calibration': rubric_calibration_passed is True,
        'architecture_necessity': architecture_necessity,
    }
    admitted = all(gates.values())
    tier = classify_latency_tier(val_batch_seconds)
    recommended_stage3_batch = 20 if tier == 'fast' else (12 if tier == 'standard' else 8)
    return {
        'workflowId': workflow_id,
        'splitProfile': split_profile,
        'complexityTier': complexity_tier,
        'singlePromptWrapperScore': (
            None if single_prompt_wrapper_score is None else float(single_prompt_wrapper_score)
        ),
        'requiresExternalToolsOrState': bool(requires_external_tools_or_state),
        'counts': counts,
        'admitted': admitted,
        'gates': gates,
        'latencyTier': tier,
        'valBatchSeconds': float(val_batch_seconds),
        'recommendedStage3BatchSize': recommended_stage3_batch,
        'hygiene': hygiene,
    }


def _read_app_source_map(app_dir: Path) -> dict[str, str]:
    files: dict[str, str] = {}
    for p in sorted(app_dir.rglob('*')):
        if not p.is_file():
            continue
        rel = p.relative_to(app_dir)
        if any(part in ('node_modules', 'dist', '.natlang', '.git') for part in rel.parts):
            continue
        if p.suffix in ('.ts', '.mts', '.js', '.mjs', '.nl', '.md') or p.name == 'natlang.json':
            files[rel.as_posix()] = p.read_text(encoding='utf-8', errors='ignore')
    return files


def audit_implementations(
    impl_dirs: Sequence[Path],
    *,
    complexity_tier: str = 'simple_function',
    max_clone_similarity: float = 0.80,
) -> dict[str, Any]:
    """Audit authored NatLang implementations for structural richness and anti-clone diversity."""
    if complexity_tier not in COMPLEXITY_TIERS:
        raise ValueError(f'Unknown complexity_tier {complexity_tier!r}; expected one of {COMPLEXITY_TIERS}')
    from natlang_neuralese.rl.workflow_rubric import extract_idiomatic_app_signals

    apps: list[dict[str, Any]] = []
    corpora: list[tuple[str, str]] = []
    errors: list[str] = []

    for d in impl_dirs:
        p = Path(d)
        if not p.is_dir():
            errors.append(f'implementation directory missing: {p}')
            continue
        files = _read_app_source_map(p)
        sig = extract_idiomatic_app_signals(files)
        code_text = '\n'.join(
            src
            for name, src in sorted(files.items())
            if not name.endswith('.d.nl.ts') and not name.endswith('.d.ts')
        )
        loc = sum(len(src.splitlines()) for name, src in files.items() if not name.endswith('.d.nl.ts') and not name.endswith('.d.ts'))
        corpora.append((p.name, code_text))
        app_errors: list[str] = list(sig.anti_patterns)
        if complexity_tier != 'simple_function':
            if sig.nl_function_count < 2 and sig.nl_tool_sites < 1:
                app_errors.append(
                    f'{p.name}: collapsed to single-.nl wrapper ({sig.nl_function_count} .nl, {sig.nl_tool_sites} tool sites) for {complexity_tier}'
                )
            if complexity_tier == 'tool_using_agent_app' and sig.nl_tool_sites < 1:
                app_errors.append(
                    f'{p.name}: tool_using_agent_app must include at least 1 multi-turn/service-using .nl function (`uses:`, `budget:`, or bound runtime service)'
                )
            if complexity_tier == 'stateful_service_app' and not (sig.uses_folder_memory or sig.ts_module_count >= 3):
                app_errors.append(
                    f'{p.name}: stateful_service_app should decompose into typed service modules (>=3 TS files) or Folder memory'
                )
        apps.append(
            {
                'name': p.name,
                'path': str(p),
                'loc': loc,
                'idiomScore': sig.score,
                'architectureRichness': sig.architecture_richness,
                'nlFunctions': sig.nl_function_count,
                'tsModules': sig.ts_module_count,
                'nlToolSites': sig.nl_tool_sites,
                'nlCompositionEdges': sig.nl_composition_edges,
                'usesFolderMemory': sig.uses_folder_memory,
                'usesSkills': sig.uses_skills,
                'usesVerifierRepairLoop': sig.uses_verifier_repair_loop,
                'errors': app_errors,
            }
        )
        errors.extend(app_errors)

    max_pair_sim = 0.0
    clone_pairs: list[dict[str, Any]] = []
    for i in range(len(corpora)):
        for j in range(i + 1, len(corpora)):
            sim = trigram_jaccard(corpora[i][1], corpora[j][1])
            max_pair_sim = max(max_pair_sim, sim)
            if sim >= max_clone_similarity:
                clone_pairs.append({'left': corpora[i][0], 'right': corpora[j][0], 'similarity': round(sim, 4)})
                errors.append(
                    f'near-clone implementations {corpora[i][0]} and {corpora[j][0]} (trigram Jaccard={sim:.3f} >= {max_clone_similarity})'
                )

    return {
        'ok': len(errors) == 0 and len(apps) > 0,
        'complexityTier': complexity_tier,
        'implementationCount': len(apps),
        'maxPairwiseSimilarity': round(max_pair_sim, 4),
        'clonePairs': clone_pairs,
        'apps': apps,
        'errors': errors,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Verify AI-as-Function workflow splits, admission gates, and implementation richness.')
    parser.add_argument('--spec', type=Path, default=None, help='JSON workflow admission summary file')
    parser.add_argument('--audit-impls', type=Path, nargs='+', default=None, help='Audit authored NatLang app directories for richness & diversity')
    parser.add_argument('--complexity-tier', default='simple_function', choices=COMPLEXITY_TIERS)
    args = parser.parse_args(argv)
    if args.audit_impls:
        audit = audit_implementations(args.audit_impls, complexity_tier=args.complexity_tier)
        print(json.dumps(audit, indent=2, sort_keys=True, allow_nan=False))
        return 0 if audit['ok'] else 1
    if args.spec is None:
        parser.error('Provide --spec or --audit-impls')
    payload = json.loads(args.spec.read_text(encoding='utf-8'))
    from natlang_neuralese.rl.workflow_rubric import check_rubric_rank_agreement

    # A caller's boolean cannot stand in for the actual independent ranking.
    calibration = check_rubric_rank_agreement(**payload['rank_evidence'])
    report = evaluate_workflow_admission(
        workflow_id=payload['workflow_id'],
        splits=payload['splits'],
        oracle_deterministic=payload['oracle_deterministic'],
        dummy_score=payload['dummy_score'],
        heuristic_score=payload['heuristic_score'],
        minimal_local_score=payload['minimal_local_score'],
        frontier_val_score=payload['frontier_val_score'],
        val_batch_seconds=payload['val_batch_seconds'],
        rubric_calibration_passed=calibration['passed'],
        held_exclusion_ids=payload.get('held_exclusion_ids') or (),
        split_profile=str(payload.get('split_profile') or 'train_fast'),
        complexity_tier=str(payload.get('complexity_tier') or 'simple_function'),
        single_prompt_wrapper_score=payload.get('single_prompt_wrapper_score'),
        requires_external_tools_or_state=bool(payload.get('requires_external_tools_or_state', False)),
    )
    report['calibration'] = calibration
    print(json.dumps(report, indent=2, sort_keys=True, allow_nan=False))
    return 0 if report['admitted'] else 1


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'training' / 'neuralese'))
    try:
        raise SystemExit(main())
    except (ValueError, KeyError, TypeError, OSError) as exc:
        raise SystemExit(f'Admission failed: {exc}') from exc
