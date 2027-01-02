#!/usr/bin/env python3
"""Continuous Neuralese Soft-Prompt & Soft-Skill RL for Living NatLang Domains.

Smooths out the coarse discrete jumpiness of text-only `SKILL.md` / `.nl` edits by optimizing
continuous native Neuralese KV/hybrid states (`nzs1_*`) primed directly from each package's
`SKILL.md` playbook (`kind="skill"`) and `.nl` procedure instructions (`kind="instructions"`).

Built directly on top of the existing production Neuralese soft-state & RL stack:
  - In-context state initialization: `natlang_neuralese.tune.soft.initialize_soft_states`
    (`engine.native_init_body` — primes the exact `SKILL.md` and `.nl` text at its rendered call site)
  - Whole-graph RL & RFT gradient optimization: `natlang_neuralese.tune.rl.RLEpisodes` (GRPO / JOLT+ / RFT)
    and `natlang_neuralese.tune.trainer.JointTrainer` (`native_graph_gradient` + `optimize_state`)
  - Smooth local trust-region regularization: proximal L2 pull `prox_lambda` toward `init_soft_states`
    so continuous local updates refine behavior smoothly without drifting off-manifold
  - Prefix-robust training: `soft_prefix_share` (default 0.5) so soft skills generalize across contexts
  - Mandatory paired held-out evaluation (`text` vs `primed` vs `trained`) before publishing accepted
    `states/<id>.nzs` into `domains/<domain>/packages/<pkg>/.natlang/weights/`

Subcommands:
  inspect  --domain domains/<d> [--json]
  prepare  --domain domains/<d> --package <pkg> --run-dir DIR [...] --out WORKDIR
  plan     --work WORKDIR --checkpoint CKPT.pt [--lora-rank 0] [--prox-lambda 0.05] [--rl-mode grpo|rft]
  evaluate --build BUILD_DIR --eval-turns EVAL_TURNS.jsonl --checkpoint CKPT.pt [--out REPORT.json]
  publish  --domain domains/<d> --package <pkg> --build BUILD_DIR [--eval-report REPORT.json]
  run      --domain domains/<d> --package <pkg> --run-dir DIR [...] --checkpoint CKPT.pt --work WORKDIR
"""
from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / 'training' / 'neuralese'),
    str(REPO_ROOT / 'scripts' / 'neuralese_data'),
    str(REPO_ROOT / 'scripts'),
    str(REPO_ROOT),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from sleep_compiler import merge_soft_states_into_weights_dir  # noqa: E402

TURN_SCHEMA = 'natlang.tune-turn/v1'
ROLLOUT_SCHEMA = 'natlang.tune-rollout/v1'
ACTION_POLICY = 'natlang.tune-action-outcome/2'
SOFT_SKILL_PLAN_SCHEMA = 'natlang.soft-skill-rl-plan/1'


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _iter_jsonl(path: Path):
    if not path.is_file():
        return
    opener = gzip.open if path.suffix == '.gz' else open
    with opener(path, 'rt', encoding='utf-8') as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                yield json.loads(line)
            except json.JSONDecodeError:
                continue


def _discover_domain_packages(domain_root: Path) -> list[dict[str, Any]]:
    """Inventory packages, SKILL.md texts, .nl procedures, and existing soft states in a domain."""
    packages_dir = domain_root / 'packages'
    out: list[dict[str, Any]] = []
    if not packages_dir.is_dir():
        return out
    for pkg_dir in sorted(p for p in packages_dir.iterdir() if p.is_dir()):
        manifest_path = pkg_dir / 'natlang.json'
        if not manifest_path.is_file():
            continue
        skill_path = pkg_dir / 'SKILL.md'
        skill_text = skill_path.read_text(encoding='utf-8').strip() if skill_path.is_file() else ''
        nl_files = sorted(
            str(p.relative_to(pkg_dir)).replace('\\', '/')
            for p in pkg_dir.rglob('*.nl')
            if '.natlang' not in p.parts
        )
        weights_dir = pkg_dir / '.natlang' / 'weights'
        existing_soft: list[dict[str, Any]] = []
        existing_lora = 0
        for cand in (weights_dir / 'result.json', weights_dir / 'manifest.json'):
            if cand.is_file():
                try:
                    data = json.loads(cand.read_text(encoding='utf-8'))
                    existing_soft = list(data.get('softStates') or [])
                    existing_lora = len(data.get('artifacts') or [])
                    break
                except Exception:
                    pass
        out.append({
            'package': pkg_dir.name,
            'hasSkill': bool(skill_text),
            'skillChars': len(skill_text),
            'skillSha256': _sha256_text(skill_text) if skill_text else None,
            'nlProcedures': nl_files,
            'existingSoftStates': len(existing_soft),
            'existingLoraArtifacts': existing_lora,
            'weightsDir': str(weights_dir),
        })
    return out


def _read_package_texts(domain_root: Path, package_id: str) -> tuple[str, dict[str, str]]:
    """Read ALL domain root, kernel `.nl`, and package `SKILL.md` / `.nl` prompt texts for soft-state priming."""
    pkg_dir = domain_root / 'packages' / package_id
    if not pkg_dir.is_dir():
        raise FileNotFoundError(f'Package directory not found: {pkg_dir}')
    root_skill_path = domain_root / 'SKILL.md'
    root_skill_text = root_skill_path.read_text(encoding='utf-8').strip() if root_skill_path.is_file() else ''
    skill_path = pkg_dir / 'SKILL.md'
    skill_text = skill_path.read_text(encoding='utf-8').strip() if skill_path.is_file() else ''
    kernel_dir = domain_root / 'kernel'
    kernel_solve = kernel_dir / 'solveTask.nl'
    instructions_parts: list[str] = []
    if kernel_solve.is_file():
        instructions_parts.append(kernel_solve.read_text(encoding='utf-8').strip())
    kernel_nl_map: dict[str, str] = {}
    if kernel_dir.is_dir():
        for nl_path in sorted(kernel_dir.rglob('*.nl')):
            if '.natlang' in nl_path.parts or nl_path == kernel_solve:
                continue
            rel = str(nl_path.relative_to(domain_root)).replace('\\', '/')
            kernel_nl_map[rel] = nl_path.read_text(encoding='utf-8').strip()
    nl_map: dict[str, str] = {}
    for nl_path in sorted(pkg_dir.rglob('*.nl')):
        if '.natlang' in nl_path.parts:
            continue
        rel = str(nl_path.relative_to(pkg_dir)).replace('\\', '/')
        nl_map[rel] = nl_path.read_text(encoding='utf-8').strip()
    if not instructions_parts and nl_map:
        first_key = next(iter(nl_map))
        instructions_parts.append(nl_map[first_key])
    primary_instructions = instructions_parts[0] if instructions_parts else f'Execute tasks for package {package_id}.'
    skills_map: dict[str, str] = {}
    if root_skill_text:
        skills_map['SKILL.md'] = root_skill_text
    for rel, txt in kernel_nl_map.items():
        skills_map[rel] = txt
    if skill_text:
        skills_map[f'packages/{package_id}/SKILL.md'] = skill_text
    for rel, txt in nl_map.items():
        skills_map[f'packages/{package_id}/{rel}'] = txt
    # Also include bootstrapped verified few-shot exemplars if present so continuous soft-skill RL
    # compresses DSPy-style demonstrations directly into 0-context-token Neuralese soft states!
    exemplars_path = pkg_dir / '.natlang' / 'exemplars.jsonl'
    if exemplars_path.is_file():
        ex_blocks: list[str] = []
        for idx, rec in enumerate(_iter_jsonl(exemplars_path)):
            if idx >= 4:
                break
            tsum = str(rec.get('taskSummary') or '').strip()
            sdig = str(rec.get('strategyDigest') or '').strip()
            vout = str(rec.get('verifiedOutcome') or '').strip()
            if tsum and sdig:
                ex_blocks.append(f'Example {idx + 1}: {tsum}\nStrategy: {sdig}\nOutcome: {vout}')
        if ex_blocks:
            skills_map[f'packages/{package_id}/.natlang/exemplars.jsonl'] = '\n\n'.join(ex_blocks)
    return primary_instructions, skills_map


def _extract_messages_and_reply(rec: Mapping[str, Any]) -> tuple[list[dict[str, Any]], str, list[dict[str, Any]]] | None:
    """Extract clean (messages, assistant_reply, tools) from an evolve trajectory or rollout record."""
    traj = rec.get('trajectory') or rec.get('messages')
    tools = rec.get('tools') if isinstance(rec.get('tools'), list) else []
    if isinstance(traj, list) and traj:
        cleaned: list[dict[str, Any]] = []
        for msg in traj:
            if not isinstance(msg, Mapping):
                continue
            role = str(msg.get('role') or '').strip()
            content = msg.get('content')
            if not role:
                continue
            if content is None:
                content = ''
            if not isinstance(content, str):
                content = json.dumps(content, ensure_ascii=False)
            cleaned.append({'role': role, 'content': content})
        # Find the last substantive assistant message as target reply.
        last_asst = -1
        for idx in range(len(cleaned) - 1, -1, -1):
            if cleaned[idx]['role'] == 'assistant' and cleaned[idx]['content'].strip():
                last_asst = idx
                break
        if last_asst > 0:
            return cleaned[:last_asst], cleaned[last_asst]['content'], tools

    # Fallback: build a canonical 2-turn conversation from prompt + output/actions when trajectory is compact.
    prompt = str(rec.get('prompt') or '').strip()
    output = rec.get('output')
    if isinstance(output, Mapping):
        reply = json.dumps(output, ensure_ascii=False)
    elif isinstance(output, str):
        reply = output.strip()
    else:
        reply = ''
    if prompt and reply:
        return [{'role': 'user', 'content': prompt}], reply, tools
    return None


def _build_soft_skill_turn(
    *,
    domain: str,
    package_id: str,
    record: Mapping[str, Any],
    primary_instructions: str,
    skills_map: Mapping[str, str],
    partition: str,
    turn_index: int,
) -> dict[str, Any] | None:
    """Convert one verified evolve record into a `natlang.tune-turn/v1` row bound to package soft skills."""
    extracted = _extract_messages_and_reply(record)
    if extracted is None:
        return None
    raw_messages, reply_text, tools = extracted
    binding_id = f'pkg:{domain}/{package_id}'
    task_id = str(record.get('taskId') or record.get('task_id') or f'task-{turn_index}')
    source_group = str(record.get('sourceGroup') or record.get('source_group') or task_id)
    attempt_id = str(record.get('attemptId') or record.get('attempt_id') or f'{task_id}:a{turn_index}')

    # Ensure primary_instructions appears cleanly once in the system message so `tune.soft.place_states`
    # can prime and replace it at its exact rendered call position, and disclose `SKILL.md` as a tool message
    # so `tune.soft.place_states` primes `kind="skill"` at its exact disclosure site.
    messages: list[dict[str, Any]] = []
    has_system = False
    for m in raw_messages:
        if m['role'] == 'system' and not has_system:
            has_system = True
            content = m['content']
            if primary_instructions not in content:
                content = primary_instructions + '\n\n' + content
            messages.append({'role': 'system', 'content': content})
        else:
            messages.append(dict(m))
    if not has_system:
        messages.insert(0, {'role': 'system', 'content': primary_instructions})

    active_skills: dict[str, str] = {}
    insert_pos = 1
    for skill_key in ('SKILL.md', f'packages/{package_id}/SKILL.md'):
        skill_text = skills_map.get(skill_key, '')
        if not skill_text:
            continue
        already_disclosed = any(m.get('role') == 'tool' and m.get('content') == skill_text for m in messages)
        if not already_disclosed:
            messages.insert(insert_pos, {'role': 'tool', 'name': 'load_skill', 'content': skill_text})
            insert_pos += 1
        active_skills[skill_key] = skill_text

    passed = bool(record.get('passed'))
    reward_val = float(record.get('reward', 1.0 if passed else 0.0))
    return {
        'schema': TURN_SCHEMA,
        'root': task_id,
        'source_group': source_group,
        'component': f'package:{package_id}',
        'partition': partition,
        'binding': binding_id,
        'call': attempt_id,
        'turn': 1,
        'tools': tools,
        'teacher': str(record.get('modelId') or record.get('model_id') or 'evolve'),
        'source': 'evolve-soft-skill',
        'messages': messages,
        'texts': {
            'instructions': primary_instructions,
            'skills': active_skills,
        },
        'reply': {'text': reply_text},
        'evidence': {
            'rootOracle': passed,
            'enclosingSuccess': passed or reward_val >= 0.5,
            'callOutcome': 'done' if passed else 'failed',
            'actionPolicy': ACTION_POLICY,
            'actionDisposition': 'admissible',
            'failedHistory': not passed,
            'actionEvents': [],
            'reward': reward_val,
        },
    }


def _try_build_native_rl_rollout(
    *,
    domain: str,
    package_id: str,
    record: Mapping[str, Any],
    sample_index: int,
) -> dict[str, Any] | None:
    """Build a `natlang.tune-rollout/v1` RL record when the evolve record carries native sampling captures."""
    native_ep = record.get('nativeEpisode') or record.get('native_episode') or record.get('episode')
    if not isinstance(native_ep, Mapping):
        return None
    turns = native_ep.get('turns')
    if not isinstance(turns, list) or not turns:
        return None
    # Verify native sampling captures exist (required for exact JOLT+/GRPO off-policy RL).
    if not any(isinstance(t, Mapping) and (t.get('sampling') or t.get('sampling_logprobs')) for t in turns):
        return None
    binding_id = f'pkg:{domain}/{package_id}'
    task_id = str(record.get('taskId') or record.get('task_id') or native_ep.get('task_id') or f'task-{sample_index}')
    group_id = str(record.get('shadowGroupId') or record.get('group') or native_ep.get('group') or task_id)
    passed = bool(record.get('passed'))
    raw_reward = record.get('reward')
    if isinstance(raw_reward, (int, float)) and math.isfinite(float(raw_reward)):
        quality = max(0.0, min(1.0, float(raw_reward)))
    else:
        quality = 1.0 if passed else 0.0
    bindings: dict[str, str] = {}
    for t in turns:
        if isinstance(t, Mapping) and t.get('invocation_id'):
            bindings[str(t['invocation_id'])] = binding_id
    if not bindings:
        return None
    ep_copy = dict(native_ep)
    ep_copy['task_id'] = task_id
    ep_copy['split'] = 'train'
    ep_copy['group'] = group_id
    ep_copy['sample'] = sample_index
    ep_copy['reward'] = {'quality': quality}
    return {
        'schema': ROLLOUT_SCHEMA,
        'root': task_id,
        'component': f'package:{package_id}',
        'partition': 'train',
        'group': group_id,
        'sample': sample_index,
        'reward': {'quality': quality, 'source': 'root-verifier'},
        'behavior': {
            'release': None,
            'node_artifacts': {},
            'gates': {},
            'soft_states': {},
            'temperature': float(record.get('temperature', 0.7)),
            'seed': record.get('seed'),
        },
        'bindings': bindings,
        'episode': ep_copy,
    }


def _collect_run_files(run_dirs: Sequence[Path]) -> list[Path]:
    """Find evolve trajectory / rollout JSONL files under the supplied run directories."""
    found: list[Path] = []
    seen: set[Path] = set()
    patterns = (
        'executor_trajectories.jsonl',
        'executor_trajectories.jsonl.gz',
        'executor_rollouts.jsonl',
        'executor_rollouts.jsonl.gz',
        'opsd_twins.jsonl',
        'opsd_twins.jsonl.gz',
    )
    for root in run_dirs:
        rp = root.resolve()
        if rp.is_file():
            if rp not in seen:
                seen.add(rp)
                found.append(rp)
            continue
        if not rp.is_dir():
            continue
        for pat in patterns:
            for match in sorted(rp.rglob(pat)):
                rm = match.resolve()
                if rm not in seen:
                    seen.add(rm)
                    found.append(rm)
    return found


def split_groups_train_eval(
    items: Sequence[Mapping[str, Any]],
    *,
    eval_fraction: float = 0.2,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deterministic source-group-aware train / held-out-eval split (zero group leakage)."""
    if len(items) < 2:
        return [dict(x) for x in items], []
    by_group: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for idx, item in enumerate(items):
        grp = str(item.get('source_group') or item.get('root') or f'item-{idx}')
        by_group[grp].append(dict(item))
    ordered_groups = sorted(by_group.keys(), key=lambda g: _sha256_text(g))
    if len(ordered_groups) == 1:
        n_eval = max(1, min(len(items) - 1, round(len(items) * eval_fraction)))
        rows = by_group[ordered_groups[0]]
        return rows[:-n_eval], rows[-n_eval:]
    n_eval_groups = max(1, min(len(ordered_groups) - 1, round(len(ordered_groups) * eval_fraction)))
    eval_set = set(ordered_groups[:n_eval_groups])
    train_rows = [r for g in ordered_groups if g not in eval_set for r in by_group[g]]
    eval_rows = [r for g in ordered_groups if g in eval_set for r in by_group[g]]
    return train_rows, eval_rows


def cmd_inspect(args: argparse.Namespace) -> dict[str, Any]:
    domain_root = Path(args.domain).resolve()
    packages = _discover_domain_packages(domain_root)
    report = {
        'domain': domain_root.name,
        'domainRoot': str(domain_root),
        'packageCount': len(packages),
        'packagesWithSoftStates': sum(1 for p in packages if p['existingSoftStates'] > 0),
        'packagesWithLora': sum(1 for p in packages if p['existingLoraArtifacts'] > 0),
        'packages': packages,
    }
    print(json.dumps(report, indent=2))
    return report


def cmd_prepare(args: argparse.Namespace) -> dict[str, Any]:
    domain_root = Path(args.domain).resolve()
    domain_name = domain_root.name
    package_id = str(args.package).strip()
    primary_instructions, skills_map = _read_package_texts(domain_root, package_id)

    held_excluded, _ = load_held_exclusions()
    dom_excl_path = domain_root / '.natlang' / 'exclusions.json'
    if dom_excl_path.is_file():
        try:
            raw_excl = json.loads(dom_excl_path.read_text(encoding='utf-8'))
            if isinstance(raw_excl, list):
                held_excluded.update(str(x) for x in raw_excl if x)
            elif isinstance(raw_excl, dict):
                for vals in raw_excl.values():
                    if isinstance(vals, list):
                        held_excluded.update(str(x) for x in vals if x)
        except Exception:
            pass
    files = _collect_run_files([Path(p) for p in args.run_dir])

    counts = collections.Counter()
    positive_turns: list[dict[str, Any]] = []
    rl_rollouts: list[tuple[dict[str, Any], str]] = []
    seen_turn_keys: set[str] = set()

    for path in files:
        for rec in _iter_jsonl(path):
            counts['records_scanned'] += 1
            split = str(rec.get('split') or 'train').strip().lower()
            if split != 'train':
                counts['dropped_non_train'] += 1
                continue
            task_id = str(rec.get('taskId') or rec.get('task_id') or '').strip()
            source_group = str(rec.get('sourceGroup') or rec.get('source_group') or '').strip()
            if (task_id and task_id in held_excluded) or (source_group and source_group in held_excluded):
                counts['dropped_held_collision'] += 1
                continue
            mounted = [str(p).strip() for p in (rec.get('mountedPackages') or rec.get('mounted_packages') or [])]
            if mounted and package_id not in mounted and f'pkg-{package_id}' not in mounted:
                counts['dropped_other_package'] += 1
                continue
            if not mounted and args.strict_package_match:
                counts['dropped_unmounted'] += 1
                continue

            # Collect native RL rollout if sampling captures exist (admits BOTH passes and failures for GRPO/JOLT+!).
            rl_rec = _try_build_native_rl_rollout(
                domain=domain_name,
                package_id=package_id,
                record=rec,
                sample_index=len(rl_rollouts),
            )
            if rl_rec is not None:
                rl_rollouts.append((rl_rec, source_group or task_id))
                counts['rl_rollouts_collected'] += 1

            # Collect verified passing / high-reward turns for soft-state priming & RFT/SFT turns.
            passed = bool(rec.get('passed'))
            reward = float(rec.get('reward', 1.0 if passed else 0.0))
            if not passed and reward < args.min_turn_reward:
                counts['dropped_unverified_turn'] += 1
                continue
            turn = _build_soft_skill_turn(
                domain=domain_name,
                package_id=package_id,
                record=rec,
                primary_instructions=primary_instructions,
                skills_map=skills_map,
                partition='train',
                turn_index=len(positive_turns),
            )
            if turn is None:
                counts['dropped_malformed_turn'] += 1
                continue
            turn_chars = sum(len(str(m.get('content') or '')) for m in turn['messages']) + len(turn['reply']['text'])
            if args.max_chars and turn_chars > args.max_chars:
                counts['dropped_over_max_chars'] += 1
                continue
            dedup_key = _sha256_text(f"{turn['root']}::{turn['reply']['text'][:512]}")
            if dedup_key in seen_turn_keys:
                counts['dropped_duplicate_turn'] += 1
                continue
            seen_turn_keys.add(dedup_key)
            positive_turns.append(turn)
            counts['positive_turns_collected'] += 1

    train_turns, eval_turns = split_groups_train_eval(positive_turns, eval_fraction=args.eval_fraction)
    eval_blocked_keys: set[str] = set()
    for row in eval_turns:
        row['partition'] = 'eval'
        for k in (row.get('root'), row.get('source_group'), row.get('task_id')):
            if k:
                eval_blocked_keys.add(str(k).strip())

    # Fail-closed anti-leakage: strip any RL rollout belonging to a held-out eval_turns group/task
    # so GRPO/RFT never trains on the exact tasks used for held-out paired NLL acceptance.
    filtered_rl_rollouts: list[dict[str, Any]] = []
    for rl_rec, rl_source_group in rl_rollouts:
        rl_keys = {
            str(k).strip()
            for k in (rl_rec.get('root'), rl_rec.get('group'), rl_source_group)
            if k
        }
        if rl_keys & eval_blocked_keys:
            counts['dropped_eval_leakage_rollouts'] += 1
            continue
        filtered_rl_rollouts.append(rl_rec)
    rl_rollouts_out = filtered_rl_rollouts

    work = Path(args.out).resolve()
    work.mkdir(parents=True, exist_ok=True)
    train_turns_path = work / 'train_turns.jsonl'
    eval_turns_path = work / 'eval_turns.jsonl'
    rl_rollouts_path = work / 'rl_rollouts.jsonl'

    train_turns_path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in train_turns), encoding='utf-8')
    eval_turns_path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in eval_turns), encoding='utf-8')
    if rl_rollouts_out:
        rl_rollouts_path.write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rl_rollouts_out), encoding='utf-8')

    summary = {
        'domain': domain_name,
        'package': package_id,
        'binding': f'pkg:{domain_name}/{package_id}',
        'workDir': str(work),
        'trainTurnsPath': str(train_turns_path),
        'evalTurnsPath': str(eval_turns_path),
        'rlRolloutsPath': str(rl_rollouts_path) if rl_rollouts_out else None,
        'trainTurns': len(train_turns),
        'evalTurns': len(eval_turns),
        'rlRollouts': len(rl_rollouts_out),
        'skillTargets': sorted(skills_map.keys()),
        'counts': dict(counts),
    }
    (work / 'prepare_summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))
    return summary


def sample_rl_soft_variants(
    engine: Any,
    states: Mapping[str, str],
    *,
    num_variants: int,
    std: float = 0.02,
    seed: int = 0,
    keep_anchor: bool = True,
) -> list[dict[str, str]]:
    """Sample continuous on-manifold Neuralese soft-prompt variants for RL rollout group exploration."""
    from natlang_neuralese.tune.soft import sample_soft_state_variants

    return sample_soft_state_variants(
        engine,
        dict(states),
        num_variants=int(num_variants),
        std=float(std),
        seed=int(seed),
        keep_anchor=bool(keep_anchor),
    )


def build_soft_skill_plan_dict(
    *,
    domain: str,
    package_id: str,
    train_turns_path: Path,
    checkpoint: str,
    base: str | None = None,
    rl_rollouts_path: Path | None = None,
    lora_rank: int = 0,
    steps: int = 40,
    batch_rows: int = 4,
    lr: float = 1e-3,
    prox_lambda: float = 0.05,
    soft_prefix_share: float = 0.5,
    soft_explore_std: float = 0.02,
    rl_mode: str = 'grpo',
    device: str = 'cuda',
    dtype: str = 'bfloat16',
    store_scratch: str | None = None,
) -> dict[str, Any]:
    """Construct a valid `natlang_neuralese.tune.build` plan JSON for continuous soft-skill RL / RFT."""
    domain_name = Path(str(domain).rstrip('/\\')).name or str(domain)
    binding_id = f'pkg:{domain_name}/{package_id}'
    raw_bytes = train_turns_path.read_bytes() if train_turns_path.is_file() else b''
    program_hash = hashlib.sha256(raw_bytes or binding_id.encode('utf-8')).hexdigest()

    manifest = {
        'schema': 'natlang.adapters/v1',
        'program': {'id': binding_id, 'buildHash': program_hash},
        'base': {},
        'tree': [{'id': 'tree:', 'level': 'tree', 'path': '', 'parent': None}],
        'bindings': [{
            'id': binding_id,
            'component': f'{binding_id}::skill',
            'definitionId': 'tree:',
            'contextId': None,
            'origin': 'named',
            'ancestry': ['tree:'],
            'semanticHash': program_hash,
        }],
        'artifacts': [],
        'families': [],
        'memberships': [],
        'scales': {},
        'validatedReductions': [],
        'fallback': 'base',
        'receipts': {},
    }

    recipe: dict[str, Any] = {
        'ranks': {'tree': int(lora_rank), 'folder': 0, 'lambda': 0},
        'steps': int(steps),
        'batch_rows': int(batch_rows),
        'prompt_weight': 0.0,
        'prox_lambda': float(prox_lambda),
        'grad_clip_norm': 1.0,
        'soft_prefix_share': float(soft_prefix_share),
        'state_optimizer': {'name': 'adam', 'learning_rate': float(lr)},
    }
    if rl_rollouts_path is not None and rl_rollouts_path.is_file() and rl_rollouts_path.stat().st_size > 0:
        recipe['rl_mode'] = str(rl_mode)
        recipe['rl_share'] = 1.0 if not raw_bytes else 0.75

    engine_cfg: dict[str, Any] = {'device': device, 'dtype': dtype}
    if base:
        engine_cfg['base'] = str(base)
    if store_scratch:
        engine_cfg['store_scratch'] = store_scratch

    plan: dict[str, Any] = {
        'schema': SOFT_SKILL_PLAN_SCHEMA,
        'manifest': manifest,
        'softStates': True,
        'exploration': {
            'soft_state_std': float(soft_explore_std),
            'keep_anchor': True,
        },
        'recipe': recipe,
        'label': f'soft-skill-rl:{domain}/{package_id}',
        'student': {
            'name': 'lfm3',
            'checkpoint': str(checkpoint),
            'engine': engine_cfg,
        },
    }
    if raw_bytes:
        plan['rows'] = str(train_turns_path.resolve())
    if rl_rollouts_path is not None and rl_rollouts_path.is_file() and rl_rollouts_path.stat().st_size > 0:
        plan['rollouts'] = str(rl_rollouts_path.resolve())
    return plan


def cmd_plan(args: argparse.Namespace) -> dict[str, Any]:
    work = Path(args.work).resolve()
    prep_path = work / 'prepare_summary.json'
    if prep_path.is_file():
        prep = json.loads(prep_path.read_text(encoding='utf-8'))
        domain = args.domain or prep['domain']
        package_id = args.package or prep['package']
        train_turns_path = Path(prep['trainTurnsPath'])
        rl_rollouts_path = Path(prep['rlRolloutsPath']) if prep.get('rlRolloutsPath') else None
    else:
        if not args.domain or not args.package:
            raise SystemExit('--domain and --package are required when prepare_summary.json is absent')
        domain = Path(args.domain).name
        package_id = args.package
        train_turns_path = work / 'train_turns.jsonl'
        cand_rl = work / 'rl_rollouts.jsonl'
        rl_rollouts_path = cand_rl if cand_rl.is_file() else None

    if not train_turns_path.is_file() or train_turns_path.stat().st_size == 0:
        if rl_rollouts_path is None or not rl_rollouts_path.is_file() or rl_rollouts_path.stat().st_size == 0:
            raise SystemExit(f'No training turns or RL rollouts found in {work}')

    plan = build_soft_skill_plan_dict(
        domain=domain,
        package_id=package_id,
        train_turns_path=train_turns_path,
        rl_rollouts_path=rl_rollouts_path,
        checkpoint=args.checkpoint,
        base=getattr(args, 'base', None),
        lora_rank=args.lora_rank,
        steps=args.steps,
        batch_rows=args.batch_rows,
        lr=args.lr,
        prox_lambda=args.prox_lambda,
        soft_prefix_share=args.soft_prefix_share,
        soft_explore_std=getattr(args, 'soft_explore_std', 0.02),
        rl_mode=args.rl_mode,
        device=args.device,
        dtype=args.dtype,
        store_scratch=args.store_scratch or str(work / 'store_scratch'),
    )
    out_path = Path(args.out).resolve() if args.out else (work / 'soft_skill_plan.json')
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(plan, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    report = {
        'planPath': str(out_path),
        'domain': domain,
        'package': package_id,
        'loraRank': args.lora_rank,
        'proxLambda': args.prox_lambda,
        'softPrefixShare': args.soft_prefix_share,
        'hasRlRollouts': bool(plan.get('rollouts')),
        'buildCommand': [
            sys.executable,
            '-m',
            'natlang_neuralese.tune.build',
            '--plan',
            str(out_path),
            '--out',
            str(work / 'build'),
        ],
    }
    print(json.dumps(report, indent=2))
    return report


def paired_nll_report(
    losses: Mapping[str, Sequence[float]],
    *,
    min_gain: float = 1e-3,
) -> dict[str, Any]:
    """Compute paired NLL comparisons (text -> primed -> trained) and strict acceptance verdict."""
    n = len(losses.get('text') or ())
    if n == 0:
        return {'rows': 0, 'accepted': False, 'reason': 'no_eval_rows'}

    def _paired(a: str, b: str) -> dict[str, Any]:
        diffs = [float(losses[b][i]) - float(losses[a][i]) for i in range(n)]
        mean = sum(diffs) / n
        sd = math.sqrt(sum((d - mean) ** 2 for d in diffs) / max(n - 1, 1))
        return {
            'mean_change': mean,
            'se': sd / math.sqrt(n),
            'lower_rows': sum(d < 0 for d in diffs),
            'rows': n,
        }

    p_vs_t = _paired('text', 'primed')
    tr_vs_p = _paired('primed', 'trained')
    tr_vs_t = _paired('text', 'trained')
    accepted = (tr_vs_t['mean_change'] <= -float(min_gain)) and (tr_vs_p['mean_change'] <= -float(min_gain))
    return {
        'rows': n,
        'mean_nll': {arm: sum(losses[arm]) / n for arm in ('text', 'primed', 'trained')},
        'primed_vs_text': p_vs_t,
        'trained_vs_primed': tr_vs_p,
        'trained_vs_text': tr_vs_t,
        'min_gain': float(min_gain),
        'accepted': accepted,
    }


def cmd_evaluate(args: argparse.Namespace) -> dict[str, Any]:
    """Paired held-out evaluation (text vs primed vs trained soft states) on frozen backbone."""
    import torch
    from natlang_neuralese.common.cuda_context import prepare_gpu
    from natlang_neuralese.data.native_graph import graph_loss
    from natlang_neuralese.data.native_graph_schema import parse_graph
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.tune.build import fit_store_context, import_archive
    from natlang_neuralese.tune.rows import turn_graph

    build = Path(args.build).resolve()
    state = json.loads((build / 'state.json').read_text(encoding='utf-8'))
    init = json.loads((build / 'soft-init.json').read_text(encoding='utf-8'))
    turns = list(_iter_jsonl(Path(args.eval_turns).resolve()))
    if args.max_rows and len(turns) > args.max_rows:
        turns = turns[: args.max_rows]
    if not turns:
        report = {'build': str(build), 'rows': 0, 'accepted': False, 'reason': 'empty_eval_turns'}
        print(json.dumps(report, indent=2))
        return report

    prepare_gpu(args.device)
    eval_scratch = getattr(args, 'store_scratch', None) or str(build.parent / 'eval_store_scratch')
    Path(eval_scratch).mkdir(parents=True, exist_ok=True)
    with fit_store_context({'device': args.device, 'store_scratch': eval_scratch}) as store:
        engine = load_native_engine(
            args.checkpoint,
            base=getattr(args, 'base', None),
            device=args.device,
            dtype=getattr(torch, args.dtype),
            store=store,
            training_state=False,
        )
        import dataclasses
        from natlang_neuralese.serve.store import decode_native_state

        raw_arms: dict[str, dict[str, str] | None] = {
            'text': None,
            'primed': {k: rec['state'] for k, rec in init.items()},
            'trained': dict(state.get('soft_states') or {}),
        }
        id_remap: dict[str, str] = {}
        try:
            import_archive(engine, [build / 'artifacts'], [build / 'states'])
        except ValueError as exc:
            if 'missing native dependency' not in str(exc):
                raise
            # Historical optimizer lineage artifacts were pruned; decode the exact eval `.nzs` tensors directly.
            needed_ids = {
                sid
                for arm_map in raw_arms.values()
                if isinstance(arm_map, dict)
                for sid in arm_map.values()
            }
            for sid in sorted(needed_ids):
                nzs_path = build / 'states' / f'{sid}.nzs'
                if not nzs_path.is_file():
                    raise FileNotFoundError(f'Missing soft state archive for evaluation: {nzs_path}') from exc
                block, _ = decode_native_state(nzs_path.read_bytes())
                eval_block = dataclasses.replace(block, derivation=None)
                rec = engine.store.put_native_state(eval_block)
                id_remap[sid] = rec.id
        expected = {
            k: engine.native_identity[k]
            for k in ('checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture')
        }
        arms = {
            arm: (None if arm_map is None else {k: id_remap.get(sid, sid) for k, sid in arm_map.items()})
            for arm, arm_map in raw_arms.items()
        }
        losses: dict[str, list[float]] = {arm: [] for arm in arms}
        engine.shared_model.eval()
        for turn in turns:
            t_eval = {**turn, 'partition': 'train'}
            for arm, soft in arms.items():
                row = turn_graph(engine, t_eval, prompt_weight=0.0, soft=soft)
                example = parse_graph(row['graph'], tokenizer_fingerprint=engine.model_config['tokenizer_fingerprint'])
                blocks = {
                    name: engine.store.get_native_state(spec['id']).block
                    for name, spec in (row['graph'].get('external_states') or {}).items()
                }
                identity = {name: dict(expected) for name in blocks}
                with torch.no_grad():
                    loss, _ = graph_loss(
                        engine.shared_model,
                        example,
                        checkpoint_layers=False,
                        **({'external_blocks': blocks, 'external_identity': identity} if blocks else {}),
                    )
                losses[arm].append(float(loss))

    report = {
        'build': str(build),
        'evalTurns': str(Path(args.eval_turns).resolve()),
        'step': state.get('step'),
        **paired_nll_report(losses, min_gain=args.min_gain),
    }
    if args.out:
        Path(args.out).resolve().write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))
    return report


def cmd_publish(args: argparse.Namespace) -> dict[str, Any]:
    """Publish accepted continuous soft-skill states into `domains/<d>/packages/<pkg>/.natlang/weights/`."""
    domain_root = Path(args.domain).resolve()
    package_id = str(args.package).strip()
    build = Path(args.build).resolve()

    eval_report: dict[str, Any] | None = None
    if args.eval_report:
        eval_report = json.loads(Path(args.eval_report).read_text(encoding='utf-8'))
        if not eval_report.get('accepted') and not args.force:
            out = {
                'published': False,
                'reason': 'heldout_eval_not_accepted',
                'evalReport': eval_report,
            }
            print(json.dumps(out, indent=2))
            return out

    result_path = build / 'result.json'
    if not result_path.is_file():
        raise FileNotFoundError(f'Missing tune.build result.json at {result_path}')
    build_result = json.loads(result_path.read_text(encoding='utf-8'))
    soft_states = list(build_result.get('softStates') or [])
    if not soft_states:
        raise ValueError(f'{result_path} contains no softStates to publish')

    identity = (
        (build_result.get('receipt') or {}).get('base_native_identity')
        or build_result.get('base')
        or {}
    )
    weights_dir = domain_root / 'packages' / package_id / '.natlang' / 'weights'
    merged = merge_soft_states_into_weights_dir(
        weights_dir,
        package_id=package_id,
        soft_states=soft_states,
        source_states_dir=build / 'states',
        source_artifacts_dir=build / 'artifacts',
        base_native_identity=identity,
        domain=domain_root.name,
        receipt_extra={
            'soft_skill_rl_build': str(build),
            **({'soft_skill_rl_eval': eval_report} if eval_report else {}),
        },
    )
    out = {'published': True, **merged}
    print(json.dumps(out, indent=2))
    return out


def _prune_build_scratch_and_intermediates(work: Path, *, keep_primed: bool = False) -> dict[str, int]:
    """Reclaim multi-GB store_scratch & unreferenced intermediate `.nnt`/`.nzs` files.

    Preserves `build/result.json`, `eval_report.json`, and every final `.nzs` / `.nnt`
    referenced by `build/result.json` so accepted states remain inspectable and publishable.
    When `keep_primed=True` (pre-evaluation prune), also preserves the initial primed `.nzs`
    states referenced by `build/soft-init.json` so `cmd_evaluate` can score the `primed` arm.
    """
    removed_files = 0
    reclaimed_bytes = 0
    for scratch_name in ('store_scratch', 'eval_store_scratch'):
        scratch_dir = work / scratch_name
        if scratch_dir.is_dir():
            for fp in scratch_dir.rglob('*'):
                if fp.is_file():
                    reclaimed_bytes += fp.stat().st_size
                    removed_files += 1
            shutil.rmtree(scratch_dir, ignore_errors=True)

    build = work / 'build'
    result_path = build / 'result.json'
    keep_names: set[str] = set()
    if result_path.is_file():
        try:
            res = json.loads(result_path.read_text(encoding='utf-8'))
            for s in res.get('softStates') or []:
                sid = str(s.get('state') or '').strip()
                if sid:
                    keep_names.add(f'{sid}.nzs')
            for a in res.get('artifacts') or []:
                aid = str(a.get('artifact') or '').strip()
                if aid:
                    keep_names.add(f'{aid}.nnt')
        except Exception:
            pass
    if keep_primed:
        init_path = build / 'soft-init.json'
        if init_path.is_file():
            try:
                init_raw = json.loads(init_path.read_text(encoding='utf-8'))
                if isinstance(init_raw, dict):
                    for entry in init_raw.values():
                        if isinstance(entry, dict):
                            sid = str(entry.get('state') or '').strip()
                            if sid:
                                keep_names.add(f'{sid}.nzs')
            except Exception:
                pass

    for sub_name, suffix in (('states', '.nzs'), ('artifacts', '.nnt')):
        sub_dir = build / sub_name
        if not sub_dir.is_dir():
            continue
        for fp in sub_dir.iterdir():
            if not fp.is_file() or fp.suffix != suffix:
                continue
            if fp.name in keep_names:
                continue
            try:
                reclaimed_bytes += fp.stat().st_size
                fp.unlink()
                removed_files += 1
            except OSError:
                pass
    return {'removedFiles': removed_files, 'reclaimedBytes': reclaimed_bytes}


def cmd_run(args: argparse.Namespace) -> dict[str, Any]:
    """One-shot pipeline: prepare -> plan -> tune.build -> evaluate -> conditional publish."""
    work = Path(args.work).resolve()
    prep = cmd_prepare(argparse.Namespace(
        domain=args.domain,
        package=args.package,
        run_dir=args.run_dir,
        out=str(work),
        eval_fraction=args.eval_fraction,
        min_turn_reward=args.min_turn_reward,
        max_chars=args.max_chars,
        strict_package_match=args.strict_package_match,
    ))
    plan_rep = cmd_plan(argparse.Namespace(
        work=str(work),
        domain=args.domain,
        package=args.package,
        checkpoint=args.checkpoint,
        base=getattr(args, 'base', None),
        out=str(work / 'soft_skill_plan.json'),
        lora_rank=args.lora_rank,
        steps=args.steps,
        batch_rows=args.batch_rows,
        lr=args.lr,
        prox_lambda=args.prox_lambda,
        soft_prefix_share=args.soft_prefix_share,
        soft_explore_std=getattr(args, 'soft_explore_std', 0.02),
        rl_mode=args.rl_mode,
        device=args.device,
        dtype=args.dtype,
        store_scratch=args.store_scratch or str(work / 'store_scratch'),
    ))
    if args.dry_run:
        return {'dryRun': True, 'prepare': prep, 'plan': plan_rep}

    subprocess.run(plan_rep['buildCommand'], check=True)
    eval_path = work / 'eval_report.json'
    eval_rep = cmd_evaluate(argparse.Namespace(
        build=str(work / 'build'),
        eval_turns=prep['evalTurnsPath'],
        checkpoint=args.checkpoint,
        base=getattr(args, 'base', None),
        device=args.device,
        dtype=args.dtype,
        max_rows=args.max_eval_rows,
        min_gain=args.min_gain,
        out=str(eval_path),
    ))
    pub_rep = cmd_publish(argparse.Namespace(
        domain=args.domain,
        package=args.package,
        build=str(work / 'build'),
        eval_report=str(eval_path),
        force=args.force_publish,
    ))
    pruned = (
        _prune_build_scratch_and_intermediates(work)
        if not getattr(args, 'keep_intermediates', False)
        else {'removedFiles': 0, 'reclaimedBytes': 0}
    )
    return {'prepare': prep, 'plan': plan_rep, 'evaluate': eval_rep, 'publish': pub_rep, 'pruned': pruned}


def cmd_run_domain(args: argparse.Namespace) -> dict[str, Any]:
    """Scale continuous Neuralese soft-skill RL across ALL eligible packages in a domain."""
    domain_root = Path(args.domain).resolve()
    work_root = Path(args.work).resolve()
    work_root.mkdir(parents=True, exist_ok=True)
    packages = _discover_domain_packages(domain_root)
    min_train_turns = int(getattr(args, 'min_train_turns', 4))
    min_eval_turns = int(getattr(args, 'min_eval_turns', 1))
    skip_existing = bool(getattr(args, 'skip_existing', False))

    results: list[dict[str, Any]] = []
    published_pkgs: list[str] = []
    skipped_pkgs: list[dict[str, Any]] = []

    for pkg_info in packages:
        pkg_id = str(pkg_info['package'])
        if skip_existing and int(pkg_info.get('existingSoftStates') or 0) > 0:
            skipped_pkgs.append({'package': pkg_id, 'reason': 'already_has_soft_states'})
            continue
        pkg_work = work_root / pkg_id
        prep = cmd_prepare(argparse.Namespace(
            domain=str(domain_root),
            package=pkg_id,
            run_dir=args.run_dir,
            out=str(pkg_work),
            eval_fraction=args.eval_fraction,
            min_turn_reward=args.min_turn_reward,
            max_chars=args.max_chars,
            strict_package_match=args.strict_package_match,
        ))
        if int(prep['trainTurns']) < min_train_turns or int(prep['evalTurns']) < min_eval_turns:
            skipped_pkgs.append({
                'package': pkg_id,
                'reason': 'insufficient_turns',
                'trainTurns': prep['trainTurns'],
                'evalTurns': prep['evalTurns'],
            })
            continue
        plan_rep = cmd_plan(argparse.Namespace(
            work=str(pkg_work),
            domain=str(domain_root),
            package=pkg_id,
            checkpoint=args.checkpoint,
            base=getattr(args, 'base', None),
            out=str(pkg_work / 'soft_skill_plan.json'),
            lora_rank=args.lora_rank,
            steps=args.steps,
            batch_rows=args.batch_rows,
            lr=args.lr,
            prox_lambda=args.prox_lambda,
            soft_prefix_share=args.soft_prefix_share,
            soft_explore_std=getattr(args, 'soft_explore_std', 0.02),
            rl_mode=args.rl_mode,
            device=args.device,
            dtype=args.dtype,
            store_scratch=args.store_scratch or str(pkg_work / 'store_scratch'),
        ))
        if args.dry_run:
            results.append({'package': pkg_id, 'dryRun': True, 'prepare': prep, 'plan': plan_rep})
            continue
        # If a prior run already finished `tune.build` and pruned intermediate `.nnt`/`.nzs`
        # lineage files before failing in evaluate/publish, wipe the stale `build/` directory
        # so `tune.build` doesn't try to resume from a pruned `state.json`.
        build_dir = pkg_work / 'build'
        if (build_dir / 'result.json').is_file():
            shutil.rmtree(build_dir, ignore_errors=True)
        subprocess.run(plan_rep['buildCommand'], check=True)
        # Reclaim build store_scratch and unreferenced intermediate step .nzs/.nnt files BEFORE
        # launching cmd_evaluate so eval_store_scratch never stacks on top of intermediate states.
        pre_pruned = (
            _prune_build_scratch_and_intermediates(pkg_work, keep_primed=True)
            if not getattr(args, 'keep_intermediates', False)
            else {'removedFiles': 0, 'reclaimedBytes': 0}
        )
        eval_path = pkg_work / 'eval_report.json'
        eval_rep = cmd_evaluate(argparse.Namespace(
            build=str(pkg_work / 'build'),
            eval_turns=prep['evalTurnsPath'],
            checkpoint=args.checkpoint,
            base=getattr(args, 'base', None),
            device=args.device,
            dtype=args.dtype,
            max_rows=args.max_eval_rows,
            min_gain=args.min_gain,
            out=str(eval_path),
        ))
        pub_rep = cmd_publish(argparse.Namespace(
            domain=str(domain_root),
            package=pkg_id,
            build=str(pkg_work / 'build'),
            eval_report=str(eval_path),
            force=args.force_publish,
        ))
        post_pruned = (
            _prune_build_scratch_and_intermediates(pkg_work)
            if not getattr(args, 'keep_intermediates', False)
            else {'removedFiles': 0, 'reclaimedBytes': 0}
        )
        pruned = {
            'removedFiles': pre_pruned['removedFiles'] + post_pruned['removedFiles'],
            'reclaimedBytes': pre_pruned['reclaimedBytes'] + post_pruned['reclaimedBytes'],
        }
        if pub_rep.get('published'):
            published_pkgs.append(pkg_id)
        results.append({
            'package': pkg_id,
            'prepare': prep,
            'evaluate': eval_rep,
            'publish': pub_rep,
            'pruned': pruned,
        })

    summary = {
        'domain': domain_root.name,
        'domainRoot': str(domain_root),
        'totalPackages': len(packages),
        'processedPackages': len(results),
        'publishedPackages': published_pkgs,
        'skippedPackages': skipped_pkgs,
        'dryRun': bool(args.dry_run),
        'results': results,
    }
    (work_root / 'domain_soft_skill_summary.json').write_text(
        json.dumps(summary, indent=2) + '\n', encoding='utf-8'
    )
    print(json.dumps({k: v for k, v in summary.items() if k != 'results'}, indent=2))
    return summary


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='command', required=True)

    pi = sub.add_parser('inspect', help='Inspect packages, SKILL.md, .nl procedures, and existing soft states')
    pi.add_argument('--domain', required=True)

    pp = sub.add_parser('prepare', help='Extract fail-closed train/eval soft-skill turns & RL rollouts from evolve runs')
    pp.add_argument('--domain', required=True)
    pp.add_argument('--package', required=True)
    pp.add_argument('--run-dir', action='append', required=True)
    pp.add_argument('--out', required=True)
    pp.add_argument('--eval-fraction', type=float, default=0.2)
    pp.add_argument('--min-turn-reward', type=float, default=0.8)
    pp.add_argument('--max-chars', type=int, default=24000)
    pp.add_argument('--strict-package-match', action='store_true')

    pl = sub.add_parser('plan', help='Write a natlang_neuralese.tune.build soft-skill RL plan JSON')
    pl.add_argument('--work', required=True)
    pl.add_argument('--domain')
    pl.add_argument('--package')
    pl.add_argument('--checkpoint', required=True)
    pl.add_argument('--base', default=None, help='Optional local Hugging Face base/tokenizer snapshot directory')
    pl.add_argument('--out')
    pl.add_argument('--lora-rank', type=int, default=0, help='0 = pure continuous soft-skill RL (frozen backbone)')
    pl.add_argument('--steps', type=int, default=40)
    pl.add_argument('--batch-rows', type=int, default=4)
    pl.add_argument('--lr', type=float, default=1e-3)
    pl.add_argument('--prox-lambda', type=float, default=0.05)
    pl.add_argument('--soft-prefix-share', type=float, default=0.5)
    pl.add_argument('--soft-explore-std', type=float, default=0.02, help='RMS-scaled on-manifold soft-state perturbation std for RL rollout variation')
    pl.add_argument('--rl-mode', choices=('grpo', 'rft'), default='grpo')
    pl.add_argument('--device', default='cuda')
    pl.add_argument('--dtype', default='bfloat16')
    pl.add_argument('--store-scratch')

    pe = sub.add_parser('evaluate', help='Paired held-out evaluation: text vs primed vs trained soft states')
    pe.add_argument('--build', required=True)
    pe.add_argument('--eval-turns', required=True)
    pe.add_argument('--checkpoint', required=True)
    pe.add_argument('--base', default=None, help='Optional local Hugging Face base/tokenizer snapshot dir')
    pe.add_argument('--device', default='cuda')
    pe.add_argument('--dtype', default='bfloat16')
    pe.add_argument('--max-rows', type=int, default=64)
    pe.add_argument('--min-gain', type=float, default=1e-3)
    pe.add_argument('--out')

    pb = sub.add_parser('publish', help='Atomically merge accepted soft-skill states into package .natlang/weights/')
    pb.add_argument('--domain', required=True)
    pb.add_argument('--package', required=True)
    pb.add_argument('--build', required=True)
    pb.add_argument('--eval-report')
    pb.add_argument('--force', action='store_true')

    pr = sub.add_parser('run', help='End-to-end soft-skill RL pipeline (prepare -> plan -> build -> evaluate -> publish)')
    pr.add_argument('--domain', required=True)
    pr.add_argument('--package', required=True)
    pr.add_argument('--run-dir', action='append', required=True)
    pr.add_argument('--checkpoint', required=True)
    pr.add_argument('--base', default=None, help='Optional local Hugging Face base/tokenizer snapshot dir')
    pr.add_argument('--work', required=True)
    pr.add_argument('--eval-fraction', type=float, default=0.2)
    pr.add_argument('--min-turn-reward', type=float, default=0.8)
    pr.add_argument('--max-chars', type=int, default=24000)
    pr.add_argument('--strict-package-match', action='store_true')
    pr.add_argument('--lora-rank', type=int, default=0)
    pr.add_argument('--steps', type=int, default=40)
    pr.add_argument('--batch-rows', type=int, default=4)
    pr.add_argument('--lr', type=float, default=1e-3)
    pr.add_argument('--prox-lambda', type=float, default=0.05)
    pr.add_argument('--soft-prefix-share', type=float, default=0.5)
    pr.add_argument('--soft-explore-std', type=float, default=0.02)
    pr.add_argument('--rl-mode', choices=('grpo', 'rft'), default='grpo')
    pr.add_argument('--device', default='cuda')
    pr.add_argument('--dtype', default='bfloat16')
    pr.add_argument('--store-scratch')
    pr.add_argument('--max-eval-rows', type=int, default=64)
    pr.add_argument('--min-gain', type=float, default=1e-3)
    pr.add_argument('--force-publish', action='store_true')
    pr.add_argument('--keep-intermediates', action='store_true', help='Keep store_scratch and unreferenced intermediate .nnt/.nzs files after publish')
    pr.add_argument('--dry-run', action='store_true')

    prd = sub.add_parser('run-domain', help='Auto-scale continuous soft-skill RL across all eligible packages in a domain')
    prd.add_argument('--domain', required=True)
    prd.add_argument('--run-dir', action='append', required=True)
    prd.add_argument('--checkpoint', required=True)
    prd.add_argument('--base', default=None, help='Optional local Hugging Face base/tokenizer snapshot dir')
    prd.add_argument('--work', required=True)
    prd.add_argument('--eval-fraction', type=float, default=0.2)
    prd.add_argument('--min-turn-reward', type=float, default=0.8)
    prd.add_argument('--min-train-turns', type=int, default=4)
    prd.add_argument('--min-eval-turns', type=int, default=1)
    prd.add_argument('--max-chars', type=int, default=24000)
    prd.add_argument('--strict-package-match', action='store_true')
    prd.add_argument('--skip-existing', action='store_true', help='Skip packages that already carry published soft states')
    prd.add_argument('--lora-rank', type=int, default=0)
    prd.add_argument('--steps', type=int, default=12)
    prd.add_argument('--batch-rows', type=int, default=4)
    prd.add_argument('--lr', type=float, default=1e-3)
    prd.add_argument('--prox-lambda', type=float, default=0.05)
    prd.add_argument('--soft-prefix-share', type=float, default=0.5)
    prd.add_argument('--soft-explore-std', type=float, default=0.02)
    prd.add_argument('--rl-mode', choices=('grpo', 'rft'), default='grpo')
    prd.add_argument('--device', default='cuda')
    prd.add_argument('--dtype', default='bfloat16')
    prd.add_argument('--store-scratch')
    prd.add_argument('--max-eval-rows', type=int, default=64)
    prd.add_argument('--min-gain', type=float, default=1e-3)
    prd.add_argument('--force-publish', action='store_true')
    prd.add_argument('--keep-intermediates', action='store_true')
    prd.add_argument('--dry-run', action='store_true')
    return p


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    dispatch = {
        'inspect': cmd_inspect,
        'prepare': cmd_prepare,
        'plan': cmd_plan,
        'evaluate': cmd_evaluate,
        'publish': cmd_publish,
        'run': cmd_run,
        'run-domain': cmd_run_domain,
    }
    dispatch[args.command](args)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
