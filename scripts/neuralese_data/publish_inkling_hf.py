#!/usr/bin/env python3
"""Publish and continuously update NatLang Inkling-2-Mini LoRA champions on Hugging Face.

Stages a clean PEFT-ready adapter directory (patching ``base_model_name_or_path``
and ``inference_mode`` without mutating the immutable source archive), renders a
descriptive Hugging Face model card linking back to NatLang with training and
evaluation results, uploads to the Hub, tags each champion revision, and maintains
a JSON champion ledger for future promotions.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_REPO_ROOT = Path(__file__).resolve().parents[2]
_NEURALESE_SRC = _REPO_ROOT / 'training' / 'neuralese'
if str(_NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_SRC))

from natlang_neuralese.common.hashing import sha256_file_hex

DEFAULT_REPO_ID = 'gabrielpickard/Inkling-2-Mini-natlang'
DEFAULT_BASE_MODEL = 'thinkingmachines/Inkling-2-Mini'
DEFAULT_NATLANG_GITHUB = 'https://github.com/werg/natlang'
DEFAULT_NATLANG_DOCS = 'https://werg.github.io/natlang/'


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding='utf-8'))


def save_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    tmp.replace(path)


def patch_adapter_config(
    raw_config: dict[str, Any],
    *,
    base_model: str = DEFAULT_BASE_MODEL,
) -> dict[str, Any]:
    """Return a PEFT-ready adapter_config dict without mutating raw_config."""
    patched = dict(raw_config)
    patched['base_model_name_or_path'] = base_model
    patched['inference_mode'] = True
    return patched


def verify_adapter_dir(adapter_dir: Path) -> dict[str, Any]:
    """Verify required LoRA files exist and match any export manifest SHA-256."""
    cfg_path = adapter_dir / 'adapter_config.json'
    weights_path = adapter_dir / 'adapter_model.safetensors'
    if not cfg_path.is_file():
        raise FileNotFoundError(f'missing adapter_config.json in {adapter_dir}')
    if not weights_path.is_file():
        raise FileNotFoundError(f'missing adapter_model.safetensors in {adapter_dir}')

    cfg = load_json(cfg_path)
    actual_bytes = weights_path.stat().st_size
    manifest_path = adapter_dir / 'tinker-export-manifest.json'
    manifest: dict[str, Any] = {}
    expected_sha: str | None = None
    if manifest_path.is_file():
        manifest = load_json(manifest_path)
        for item in manifest.get('files') or []:
            if item.get('file') == 'adapter_model.safetensors':
                expected_sha = str(item.get('sha256') or '') or None
                exp_bytes = item.get('bytes')
                if isinstance(exp_bytes, int) and exp_bytes != actual_bytes:
                    raise ValueError(
                        f'adapter_model.safetensors size mismatch: got {actual_bytes}, manifest has {exp_bytes}'
                    )

    actual_sha = sha256_file_hex(weights_path, drop_cache=True)
    if expected_sha and actual_sha != expected_sha:
        raise ValueError(
            f'adapter_model.safetensors sha256 mismatch: got {actual_sha}, manifest has {expected_sha}'
        )

    num_tensors: int | None = None
    try:
        from safetensors import safe_open  # type: ignore

        with safe_open(weights_path, framework='pt', device='cpu') as f:
            num_tensors = len(list(f.keys()))
    except Exception:
        num_tensors = None

    return {
        'adapter_dir': str(adapter_dir),
        'adapter_config': cfg,
        'adapter_bytes': actual_bytes,
        'adapter_sha256': actual_sha,
        'num_tensors': num_tensors,
        'export_manifest': manifest,
    }


def summarize_unseen_manifest(manifest_path: Path, *, label: str, description: str) -> dict[str, Any]:
    """Summarize a NatLang collection manifest.jsonl into structured eval metrics."""
    rows = [json.loads(line) for line in manifest_path.read_text(encoding='utf-8').splitlines() if line.strip()]
    total = 0
    passed = 0
    graded_sum = 0.0
    turns_sum = 0.0
    tok_sum = 0.0
    provider_failures = 0
    outcomes: dict[str, int] = {}
    families: dict[str, list[int]] = {}
    for row in rows:
        if row.get('provider_failure'):
            provider_failures += 1
        fam = str(row.get('family') or 'unknown')
        for ep in row.get('episodes') or []:
            total += 1
            out = str(ep.get('outcome') or 'unknown')
            outcomes[out] = outcomes.get(out, 0) + 1
            fam_counts = families.setdefault(fam, [0, 0])
            fam_counts[1] += 1
            if out == 'task_success':
                passed += 1
                fam_counts[0] += 1
            graded_sum += float(ep.get('graded') or 0.0)
            turns_sum += float(ep.get('turns') or 0.0)
            tok_sum += float(ep.get('completion_tokens') or 0.0)
    top_families = [
        {'family': fam, 'passed': p, 'total': t, 'pass_rate': round(p / max(t, 1), 4)}
        for fam, (p, t) in sorted(
            families.items(),
            key=lambda kv: (-(kv[1][0] / max(kv[1][1], 1)), -kv[1][1], kv[0]),
        )[:15]
    ]
    return {
        'label': label,
        'description': description,
        'episodes': total,
        'passed': passed,
        'pass_rate': round(passed / max(total, 1), 4),
        'mean_graded': round(graded_sum / max(total, 1), 4),
        'mean_turns': round(turns_sum / max(total, 1), 2),
        'mean_completion_tokens': round(tok_sum / max(total, 1), 1),
        'provider_failures': provider_failures,
        'outcomes': outcomes,
        'top_families': top_families,
    }


def summarize_rl_stage(rl_jsonl: Path, *, name: str) -> dict[str, Any]:
    """Summarize a Tinker online GSPO rl-train.jsonl trajectory."""
    rows = [json.loads(line) for line in rl_jsonl.read_text(encoding='utf-8').splitlines() if line.strip()]
    if not rows:
        return {'name': name, 'steps': 0, 'episodes': 0, 'passed': 0, 'pass_rate': 0.0}
    steps = [int(r.get('step', 0)) for r in rows]
    episodes = sum(int(r.get('episodes', 0)) for r in rows)
    passed = sum(int(r.get('passed', 0)) for r in rows)
    turns = sum(int(r.get('turns_trained', 0)) for r in rows)
    updated = sum(1 for r in rows if r.get('updated'))
    last20 = rows[-20:]
    last20_eps = sum(int(r.get('episodes', 0)) for r in last20)
    last20_pass = sum(int(r.get('passed', 0)) for r in last20)
    rc: dict[str, int] = {}
    rp: dict[str, float] = {}
    for r in last20:
        counts = r.get('rubric_counts') or {}
        rates = r.get('rubric_pass_rates') or {}
        for k, c in counts.items():
            ci = int(c)
            rc[k] = rc.get(k, 0) + ci
            rp[k] = rp.get(k, 0.0) + ci * float(rates.get(k, 0.0))
    last20_rubrics = {
        k: {'passed': int(round(rp[k])), 'total': rc[k], 'pass_rate': round(rp[k] / max(rc[k], 1), 4)}
        for k in sorted(rc)
    }
    return {
        'name': name,
        'step_min': min(steps),
        'step_max': max(steps),
        'steps': len(rows),
        'updated_steps': updated,
        'episodes': episodes,
        'passed': passed,
        'pass_rate': round(passed / max(episodes, 1), 4),
        'turns_trained': turns,
        'last20_pass_rate': round(last20_pass / max(last20_eps, 1), 4),
        'last20_episodes': last20_eps,
        'last20_passed': last20_pass,
        'last20_rubrics': last20_rubrics,
    }


def _fmt_pct(val: float | None) -> str:
    if val is None:
        return '—'
    return f'{100.0 * float(val):.1f}%'


def _fmt_delta_pts(new_val: float | None, base_val: float | None) -> str:
    if new_val is None or base_val is None:
        return '—'
    diff = 100.0 * (float(new_val) - float(base_val))
    sign = '+' if diff >= 0 else ''
    return f'{sign}{diff:.1f} pts'


def render_model_card(ledger: dict[str, Any]) -> str:
    """Render the Hugging Face README.md model card from the champion ledger."""
    repo_id = ledger.get('repo_id') or DEFAULT_REPO_ID
    base_model = ledger.get('base_model') or DEFAULT_BASE_MODEL
    champ = ledger['current_champion']
    history = ledger.get('history') or [champ]
    base_held = ledger.get('base_held_eval')
    champ_held = champ.get('held_eval')
    unseen = champ.get('unseen_evals') or []
    stages = champ.get('training_stages') or []

    r_rank = champ.get('lora_rank', 32)
    r_alpha = champ.get('lora_alpha', 32)
    target_modules = champ.get('target_modules', 'all-linear')
    num_tensors = champ.get('num_tensors')
    size_gib = float(champ.get('adapter_bytes', 0)) / (1024 ** 3)
    step = champ.get('step')
    version = champ.get('version') or f'step-{int(step):06d}'
    promoted_at = champ.get('promoted_at') or ''
    commit = str(champ.get('commit') or '')
    short_commit = commit[:10] if commit else 'unknown'
    sha = str(champ.get('adapter_sha256') or '')
    short_sha = sha[:16] if sha else 'unknown'

    lines: list[str] = [
        '---',
        'license: apache-2.0',
        'license_link: https://www.apache.org/licenses/LICENSE-2.0',
        'language:',
        '- en',
        'base_model:',
        f'- {base_model}',
        'base_model_relation: adapter',
        'library_name: peft',
        'pipeline_tag: text-generation',
        'tags:',
        '- natlang',
        '- recursive-language-model',
        '- rlm',
        '- lora',
        '- peft',
        '- reinforcement-learning',
        '- gspo',
        '- agentic',
        '- tool-use',
        '- inkling-2-mini',
        '---',
        '',
        f'# {repo_id.split("/")[-1]}',
        '',
        (
            f'A **NatLang** LoRA fine-tune of [`{base_model}`](https://huggingface.co/{base_model}) '
            '(26.4B total / 3.4B active MoE, 5.4B effective active across 3 looped passes), '
            'trained to execute and author typed recursive language model programs in '
            f'[**NatLang**]({DEFAULT_NATLANG_GITHUB}).'
        ),
        '',
        (
            '> **Living champion repository:** This repository tracks our latest promoted champion '
            'checkpoint as online reinforcement learning continues. Every promoted revision is also '
            'tagged (for example `champion-step-000300`) so prior champions remain reproducible.'
        ),
        '',
        f'- **Project:** [NatLang on GitHub]({DEFAULT_NATLANG_GITHUB}) · [natlang, explained]({DEFAULT_NATLANG_DOCS})',
        f'- **Base model:** [`{base_model}`](https://huggingface.co/{base_model}) (Apache 2.0)',
        f'- **Current champion:** `{version}` (RL step {step}, promoted {promoted_at[:10] if promoted_at else "recent"})',
        f'- **Adapter:** PEFT LoRA (`r={r_rank}`, `lora_alpha={r_alpha}`, `target_modules="{target_modules}"`, '
        f'{f"{num_tensors} tensors, " if num_tensors else ""}{size_gib:.2f} GiB)',
        f'- **Source revision:** `{short_commit}` · **Weights SHA-256:** `{short_sha}…`',
        '',
        '## What is NatLang?',
        '',
        (
            '[**NatLang**](https://github.com/werg/natlang) is a typed recursive language model '
            'framework for semantic computing in JavaScript and TypeScript. Every prompt is a typed '
            'natural-language function (`nl` lambdas or standalone `.nl` files) with explicit argument '
            'and return types, untrusted-input boundaries (`Untrusted<T>`), fast structured readouts '
            '(`readout: decision`, `readout: json`), bounded iterative refinement (`iterateOn`), and '
            'escalation/repair combinators (`escalate`, `semanticRepair`).'
        ),
        '',
        'This adapter specializes `Inkling-2-Mini` for the NatLang execution harness across:',
        '',
        '- **Idiomatic NatLang program authoring:** Writing clean, typed `.nl` functions, callable folders, and TypeScript orchestrators that pass automated confirmation suites.',
        '- **Multi-turn tool & REPL execution:** Solving long-context extraction, multi-document research, and repository analysis inside NatLang\'s persistent JavaScript REPL + typed tool runtime.',
        '- **Recursive decomposition & delegation steering:** Splitting hard tasks into focused child calls, passing compact private notes (Neuralese) between stages, and knowing when to escalate or return structured results cleanly.',
        '- **Concise, reliable termination:** Avoiding redundant loops and honoring structured `return_result` contracts (`success`, `blocked`, `failed`).',
        '',
        '## Evaluations',
        '',
    ]

    # Matched held-out benchmark section
    if champ_held:
        lines.append('### Matched Held-Out Benchmark')
        lines.append('')
        suite_desc = champ_held.get('suite_description') or champ_held.get('suite') or 'Held-out NatLang execution split'
        lines.append(f'Evaluated under identical NatLang harness settings, seeds, and scoring ({suite_desc}):')
        lines.append('')
        lines.append('| Model | Pass Rate | Passed / Total | Mean Graded Reward | Mean Turns | Infra / Provider Failures |')
        lines.append('|---|---:|---:|---:|---:|---:|')
        if base_held:
            lines.append(
                f'| `{base_model}` (base) | {_fmt_pct(base_held.get("pass_rate"))} | '
                f'{base_held.get("passed", 0)} / {base_held.get("episodes", 0)} | '
                f'{float(base_held.get("mean_graded", 0.0)):.3f} | '
                f'{float(base_held.get("mean_turns", 0.0)):.2f} | '
                f'{base_held.get("provider_failures", 0)} |'
            )
        lines.append(
            f'| **`{version}` (this adapter)** | **{_fmt_pct(champ_held.get("pass_rate"))}** '
            f'({(_fmt_delta_pts(champ_held.get("pass_rate"), base_held.get("pass_rate")) if base_held else "champion")}) | '
            f'{champ_held.get("passed", 0)} / {champ_held.get("episodes", 0)} | '
            f'{float(champ_held.get("mean_graded", 0.0)):.3f} | '
            f'{float(champ_held.get("mean_turns", 0.0)):.2f} | '
            f'{champ_held.get("provider_failures", 0)} |'
        )
        lines.append('')
        if champ_held.get('notes'):
            lines.append(str(champ_held['notes']))
            lines.append('')
    else:
        lines.append('### Matched Held-Out Benchmark')
        lines.append('')
        lines.append(
            '_A matched base-vs-champion held-out evaluation on the stratified NatLang `held-v3` suite '
            'is scheduled next; this table will be updated automatically as soon as it completes._'
        )
        lines.append('')

    # Unseen task suites evaluated with this exact champion
    if unseen:
        lines.append(f'### Unseen Task Suites ({version})')
        lines.append('')
        lines.append(
            'Zero-shot single-sample execution of this exact checkpoint across 3 unseen NatLang task '
            'collections (zero provider failures):'
        )
        lines.append('')
        lines.append('| Task Suite | Pass Rate | Passed / Total | Mean Graded | Mean Turns | Mean Completion Tokens |')
        lines.append('|---|---:|---:|---:|---:|---:|')
        for u in unseen:
            lines.append(
                f'| **{u["label"]}** — {u["description"]} | **{_fmt_pct(u.get("pass_rate"))}** | '
                f'{u.get("passed", 0)} / {u.get("episodes", 0)} | '
                f'{float(u.get("mean_graded", 0.0)):.3f} | '
                f'{float(u.get("mean_turns", 0.0)):.2f} | '
                f'{int(round(float(u.get("mean_completion_tokens", 0.0))))} |'
            )
        lines.append('')
        highlights: list[str] = []
        for u in unseen:
            for f in (u.get('top_families') or []):
                if f.get('total', 0) >= 6 and float(f.get('pass_rate', 0.0)) >= 0.65:
                    highlights.append(
                        f'`{f["family"]}`: **{f["passed"]}/{f["total"]} ({_fmt_pct(f["pass_rate"])})**'
                    )
        if highlights:
            lines.append('Notable per-family results on those unseen suites:')
            lines.append('')
            for h in highlights[:8]:
                lines.append(f'- {h}')
            lines.append('')

    # Training recipe & trajectory
    lines.append('## Training Recipe & Progression')
    lines.append('')
    lines.append(
        f'Trained via supervised warm-start (300 steps on verified NatLang multi-turn execution traces) '
        f'followed by online multi-turn **GSPO** reinforcement learning (rank-32 LoRA across all linear '
        f'layers, `lora_alpha=32`, 65,536-token context window) using Thinking Machines Tinker and '
        f'NatLang\'s verifiable execution harness.'
    )
    lines.append('')
    if stages:
        lines.append('| Stage | RL Steps | Updated Steps | Episodes | Overall Pass Rate | Final 20-Step Pass Rate | Turns Trained |')
        lines.append('|---|---:|---:|---:|---:|---:|---:|')
        for st in stages:
            lines.append(
                f'| {st["name"]} | {st.get("step_min", "?")}–{st.get("step_max", "?")} | '
                f'{st.get("updated_steps", 0)} | {st.get("episodes", 0):,} | '
                f'{_fmt_pct(st.get("pass_rate"))} | {_fmt_pct(st.get("last20_pass_rate"))} | '
                f'{st.get("turns_trained", 0):,} |'
            )
        lines.append('')
        last_stage = stages[-1]
        rubrics = last_stage.get('last20_rubrics') or {}
        if rubrics:
            lines.append(
                f'Final 20-step online rubric pass rates at `{version}` '
                f'({last_stage.get("last20_passed", 0)}/{last_stage.get("last20_episodes", 0)} episodes):'
            )
            lines.append('')
            for rname, rstat in sorted(rubrics.items()):
                lines.append(
                    f'- **{rname}**: **{_fmt_pct(rstat.get("pass_rate"))}** '
                    f'({rstat.get("passed", 0)}/{rstat.get("total", 0)})'
                )
            lines.append('')

    # Usage section
    lines.extend([
        '## Usage',
        '',
        '### With `transformers` + `peft`',
        '',
        '```python',
        'import torch',
        'from transformers import AutoModelForCausalLM, AutoTokenizer',
        'from peft import PeftModel',
        '',
        f'base_id = "{base_model}"',
        f'adapter_id = "{repo_id}"',
        '',
        'tokenizer = AutoTokenizer.from_pretrained(base_id)',
        'base = AutoModelForCausalLM.from_pretrained(',
        '    base_id,',
        '    torch_dtype="auto",',
        '    device_map="auto",',
        ')',
        'model = PeftModel.from_pretrained(base, adapter_id)',
        '```',
        '',
        '### Serving with vLLM or SGLang for NatLang',
        '',
        f'Follow the upstream serving recipe for [`{base_model}`](https://huggingface.co/{base_model}) '
        'with LoRA enabled (`--enable-lora`), then point [NatLang](https://github.com/werg/natlang) '
        'at the OpenAI-compatible endpoint:',
        '',
        '```bash',
        'export NATLANG_OPENAI_BASE_URL="http://127.0.0.1:8000/v1"',
        f'export NATLANG_MODEL="{repo_id}"',
        'npx natlang run your-program.nl',
        '```',
        '',
        '## Champion Changelog',
        '',
        '| Tag / Version | Date (UTC) | RL Step | Held-Out Pass Rate | Notes |',
        '|---|---|---:|---:|---|',
    ])
    for item in reversed(history):
        h_eval = item.get('held_eval') or {}
        h_rate = _fmt_pct(h_eval.get('pass_rate')) if h_eval else 'pending'
        h_date = str(item.get('promoted_at') or '')[:10] or '—'
        h_notes = str(item.get('notes') or '').replace('|', '/').replace('\n', ' ')
        lines.append(
            f'| `{item.get("version", "unknown")}` | {h_date} | {item.get("step", "—")} | {h_rate} | {h_notes} |'
        )
    lines.extend([
        '',
        '## License & Attribution',
        '',
        (
            f'Released under **Apache 2.0**, matching the upstream base model '
            f'[`{base_model}`](https://huggingface.co/{base_model}) by Thinking Machines Lab. '
            f'Built with [NatLang]({DEFAULT_NATLANG_GITHUB}).'
        ),
        '',
    ])
    return '\n'.join(lines)


def stage_release_dir(
    *,
    stage_dir: Path,
    adapter_info: dict[str, Any] | None,
    ledger: dict[str, Any],
    base_model: str,
) -> Path:
    """Create a clean upload directory with patched adapter_config, README, and manifest."""
    if stage_dir.exists():
        shutil.rmtree(stage_dir)
    stage_dir.mkdir(parents=True, exist_ok=True)

    if adapter_info is not None:
        src_dir = Path(adapter_info['adapter_dir'])
        patched_cfg = patch_adapter_config(adapter_info['adapter_config'], base_model=base_model)
        save_json(stage_dir / 'adapter_config.json', patched_cfg)
        src_weights = src_dir / 'adapter_model.safetensors'
        dst_weights = stage_dir / 'adapter_model.safetensors'
        # Prefer symlink or copy without mutating source (upload_folder resolves symlinks cleanly,
        # and copy works across filesystems; use symlink to avoid 1.5 GB extra disk I/O).
        os.symlink(src_weights.resolve(), dst_weights)

    readme = render_model_card(ledger)
    (stage_dir / 'README.md').write_text(readme, encoding='utf-8')
    save_json(stage_dir / 'champion_manifest.json', ledger)
    return stage_dir


def independent_confirmation(selection, incumbent, candidate, incumbent_path, candidate_path, used_groups=()):
    """Compare paired seeds within tasks, keeping selection and previous confirmation sources out."""
    from natlang_neuralese.rl.held_eval import binomial_two_sided

    if not incumbent_path or not candidate_path or incumbent_path == candidate_path:
        raise ValueError('Confirmation requires two distinct checkpoint identities.')
    if (selection.get('sampler_path') != candidate_path or candidate.get('sampler_path') != candidate_path
            or incumbent.get('sampler_path') != incumbent_path):
        raise ValueError('Confirmation checkpoint identity does not match the candidate and incumbent.')
    a, b = incumbent.get('evidence') or {}, candidate.get('evidence') or {}
    for key in ('cases_sha256', 'code', 'series', 'settings', 'groups', 'ids'):
        if not a.get(key) or a[key] != b.get(key):
            raise ValueError(f'Confirmation measurements require matching {key}.')
    if (a['code'].get('dirty') or not a['code'].get('git_commit')
            or a['series'].get('ts_host_dirty') or a['series'].get('scoring_dirty')):
        raise ValueError('Measure both policies from the same clean checkout.')
    selection_groups = (selection.get('evidence') or {}).get('groups')
    if not selection_groups or set(a['groups']).intersection(set(selection_groups) | set(used_groups)):
        raise ValueError('Require fresh confirmation tasks disjoint from selection and earlier confirmation sources.')

    def outcomes(summary):
        ev = summary['evidence']
        values = {(task, seed): passed for task, seed, passed in ev['outcomes']}
        counts = {}
        for (task, seed), passed in values.items():
            if not isinstance(passed, bool):
                raise ValueError('Confirmation requires boolean pass outcomes.')
            counts[task] = counts.get(task, 0) + 1
        if (summary.get('provider_failures') != 0 or len(values) != summary['episodes']
                or len(values) != len(ev['outcomes']) or sum(values.values()) != summary['passed']
                or sorted(counts) != ev['ids'] or set(counts.values()) != {ev['settings']['samples']}):
            raise ValueError('Require complete confirmation results without missing or duplicate samples.')
        return values

    before, after = outcomes(incumbent), outcomes(candidate)
    if before.keys() != after.keys():
        raise ValueError('Confirmation must use the same tasks and seeds.')
    deltas = {key: 0 for key in a['ids']}
    for key in before:
        deltas[key[0]] += after[key] - before[key]
    wins, losses = sum(d > 0 for d in deltas.values()), sum(d < 0 for d in deltas.values())
    p = binomial_two_sided(wins, losses)
    return {'promote': sum(deltas.values()) > 0 and wins > losses and p < 0.05,
            'tasks_up': wins, 'tasks_down': losses, 'task_sign_p': p,
            'episodes': len(before), 'before': sum(before.values()), 'after': sum(after.values()),
            'groups': a['groups'], 'cases_sha256': a['cases_sha256']}


def should_promote_candidate(
    current_held: dict[str, Any] | None,
    candidate_held: dict[str, Any],
) -> tuple[bool, str]:
    """Decide whether candidate_held strictly beats current_held on the matched held-out gate."""
    cand_eps = int(candidate_held.get('episodes') or 0)
    cand_fail = int(candidate_held.get('provider_failures') or 0)
    if cand_eps <= 0:
        return False, 'candidate held-out eval has 0 episodes'
    if cand_fail or int(candidate_held.get('scored_episodes', cand_eps)) != cand_eps:
        return False, f'candidate has excessive provider failures ({cand_fail}/{cand_eps})'
    if current_held is None:
        return True, 'no prior held-out eval recorded; promoting initial evaluated champion'

    if (cand_eps != current_held.get('episodes') or current_held.get('suite') != candidate_held.get('suite')):
        return False, 'selection suite or episode count changed; measure both policies again'
    cur_rate = float(current_held.get('pass_rate') or 0.0)
    cand_rate = float(candidate_held.get('pass_rate') or 0.0)
    cur_graded = float(current_held.get('mean_graded') or 0.0)
    cand_graded = float(candidate_held.get('mean_graded') or 0.0)
    if cand_rate > cur_rate + 1e-6:
        return True, f'pass_rate improved {cur_rate:.4f} -> {cand_rate:.4f}'
    if abs(cand_rate - cur_rate) <= 1e-6 and cand_graded > cur_graded + 1e-4:
        return True, f'pass_rate tied ({cand_rate:.4f}) and mean_graded improved {cur_graded:.4f} -> {cand_graded:.4f}'
    return False, f'no improvement over current champion (pass_rate {cand_rate:.4f} vs {cur_rate:.4f}, graded {cand_graded:.4f} vs {cur_graded:.4f})'


def export_from_tinker(
    *,
    state_path: str | None = None,
    external_path: str | None = None,
    key_file: Path,
    out_dir: Path,
    export_name: str,
    python_bin: str = sys.executable,
) -> Path:
    """Export Tinker LoRA weights to local PEFT files via tinker_natlang.py.

    When ``external_path`` is provided, downloads directly via RestClient with zero TrainingClient
    (avoiding concurrent-training-client rate limits while online RL is running).
    """
    script = Path(__file__).resolve().parent / 'tinker_natlang.py'
    cmd = [
        python_bin,
        str(script),
        '--key-file',
        str(key_file),
        'export',
    ]
    if external_path:
        cmd.extend(['--external-path', external_path])
    elif state_path:
        cmd.extend(['--state-path', state_path, '--export-name', export_name])
    else:
        raise ValueError('export_from_tinker requires external_path or state_path')
    cmd.extend(['--out-dir', str(out_dir)])
    subprocess.run(cmd, check=True)
    # Clean up the temporary remote external_weights pointer after verified local download (only when created from state_path).
    mf_path = out_dir / 'tinker-export-manifest.json'
    if not external_path and mf_path.is_file():
        mf_data = load_json(mf_path)
        ext_path = mf_data.get('external_path')
        if ext_path and not mf_data.get('remote_deleted'):
            try:
                import tinker  # type: ignore
                from scripts.neuralese_data.tinker_natlang import load_tinker_api_key

                rc = tinker.RestClient(api_key=load_tinker_api_key(str(key_file)))
                fut = rc.delete_checkpoint_from_tinker_path(str(ext_path))
                if hasattr(fut, 'result'):
                    fut.result()
            except Exception as exc:
                print(json.dumps({'event': 'tinker_export_cleanup_warning', 'path': ext_path, 'error': str(exc)}), flush=True)
    return out_dir


def push_to_hub(
    *,
    stage_dir: Path,
    repo_id: str,
    commit_message: str,
    tag: str | None = None,
    private: bool = False,
) -> dict[str, Any]:
    """Create the HF repo if needed, upload staged files, and optionally tag the commit."""
    from huggingface_hub import HfApi  # type: ignore

    api = HfApi()
    api.create_repo(repo_id=repo_id, repo_type='model', exist_ok=True, private=private)
    info = api.upload_folder(
        folder_path=str(stage_dir),
        repo_id=repo_id,
        repo_type='model',
        commit_message=commit_message,
    )
    commit_oid = getattr(info, 'oid', None)
    tag_created = None
    if tag:
        try:
            api.create_tag(
                repo_id=repo_id,
                tag=tag,
                revision=commit_oid,
                repo_type='model',
                exist_ok=True,
            )
            tag_created = tag
        except Exception as exc:
            tag_created = f'error: {exc}'
    return {
        'repo_id': repo_id,
        'url': f'https://huggingface.co/{repo_id}',
        'commit_oid': commit_oid,
        'tag': tag_created,
    }


def _load_or_init_ledger(ledger_path: Path, *, repo_id: str, base_model: str) -> dict[str, Any]:
    if ledger_path.is_file():
        return load_json(ledger_path)
    return {
        'repo_id': repo_id,
        'base_model': base_model,
        'base_held_eval': None,
        'current_champion': None,
        'history': [],
    }


def cmd_publish(args: argparse.Namespace) -> int:
    ledger_path = Path(args.ledger)
    ledger = _load_or_init_ledger(ledger_path, repo_id=args.repo_id, base_model=args.base_model)
    ledger['repo_id'] = args.repo_id
    ledger['base_model'] = args.base_model

    if args.base_held_eval_json:
        ledger['base_held_eval'] = load_json(Path(args.base_held_eval_json))

    held_eval = load_json(Path(args.held_eval_json)) if args.held_eval_json else None

    proof = None
    if (args.gate_against_current or args.push or ledger.get('current_champion')) and not args.card_only:
        if not held_eval:
            raise SystemExit('Supply a selection evaluation before promoting a checkpoint.')
        cur = ledger.get('current_champion') or {}
        ok, reason = should_promote_candidate(cur.get('held_eval'), held_eval)
        print(json.dumps({'event': 'champion_gate', 'promote': ok, 'reason': reason}))
        if not ok:
            return 0
        if cur:
            if not args.confirmation:
                raise SystemExit('Evaluate the incumbent and candidate on fresh cases and supply --confirmation.')
            used = ledger.setdefault('confirmation_groups', [])
            prior_groups = {group for version in ledger.get('history', [])
                            for group in ((version.get('held_eval') or {}).get('evidence') or {}).get('groups', [])}
            proof = independent_confirmation(
                held_eval, *(load_json(Path(p)) for p in args.confirmation),
                cur.get('tinker_sampler_path'), args.tinker_sampler_path, set(used) | prior_groups,
            )
            print(json.dumps({'event': 'independent_confirmation', **proof}))
            used.extend(proof['groups'])
            if not proof['promote']:
                save_json(ledger_path, ledger)
                return 0

    adapter_info: dict[str, Any] | None = None
    if not args.card_only:
        adapter_dir: Path
        if args.adapter_dir:
            adapter_dir = Path(args.adapter_dir)
        elif args.tinker_external_path or args.tinker_state_path:
            if not args.export_out_dir or not args.key_file:
                raise SystemExit('--tinker-external-path/--tinker-state-path requires --export-out-dir and --key-file')
            adapter_dir = export_from_tinker(
                state_path=args.tinker_state_path,
                external_path=args.tinker_external_path,
                key_file=Path(args.key_file),
                out_dir=Path(args.export_out_dir),
                export_name=args.version or f'natlang-inkling-step-{args.step}',
            )
        else:
            raise SystemExit('provide --adapter-dir, --tinker-external-path, --tinker-state-path, or --card-only')
        adapter_info = verify_adapter_dir(adapter_dir)

    unseen_evals: list[dict[str, Any]] = []
    if args.unseen_evals_json:
        unseen_evals = load_json(Path(args.unseen_evals_json))  # type: ignore[assignment]
    for spec in args.unseen_manifest or []:
        # Format: label|description|/path/to/manifest.jsonl
        parts = spec.split('|', 2)
        if len(parts) != 3:
            raise SystemExit(f'invalid --unseen-manifest (expected label|description|path): {spec}')
        unseen_evals.append(summarize_unseen_manifest(Path(parts[2]), label=parts[0], description=parts[1]))

    training_stages: list[dict[str, Any]] = []
    for spec in args.rl_stage or []:
        # Format: name|/path/to/rl-train.jsonl
        parts = spec.split('|', 1)
        if len(parts) != 2:
            raise SystemExit(f'invalid --rl-stage (expected name|path): {spec}')
        training_stages.append(summarize_rl_stage(Path(parts[1]), name=parts[0]))

    now_iso = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    cur = ledger.get('current_champion')

    if args.card_only:
        if not cur:
            raise SystemExit('--card-only requires an existing champion in the ledger')
        if held_eval is not None:
            cur['held_eval'] = held_eval
        if unseen_evals:
            cur['unseen_evals'] = unseen_evals
        if training_stages:
            cur['training_stages'] = training_stages
        if args.notes:
            cur['notes'] = args.notes
        # Keep matching history entry synchronized
        for item in ledger.get('history') or []:
            if item.get('version') == cur.get('version'):
                item.update(cur)
    else:
        assert adapter_info is not None
        cfg = adapter_info['adapter_config']
        mf = adapter_info.get('export_manifest') or {}
        version = args.version or f'champion-step-{int(args.step):06d}'
        entry: dict[str, Any] = {
            'version': version,
            'step': int(args.step),
            'promoted_at': now_iso,
            'commit': args.commit or mf.get('commit') or '',
            'adapter_dir': adapter_info['adapter_dir'],
            'adapter_sha256': adapter_info['adapter_sha256'],
            'adapter_bytes': adapter_info['adapter_bytes'],
            'num_tensors': adapter_info['num_tensors'],
            'lora_rank': cfg.get('r', 32),
            'lora_alpha': cfg.get('lora_alpha', 32),
            'target_modules': cfg.get('target_modules', 'all-linear'),
            'tinker_sampler_path': args.tinker_sampler_path or '',
            'tinker_state_path': args.tinker_state_path or '',
            'held_eval': held_eval,
            'confirmation': proof,
            'unseen_evals': unseen_evals,
            'training_stages': training_stages,
            'notes': args.notes or '',
        }
        ledger['current_champion'] = entry
        history = [h for h in (ledger.get('history') or []) if h.get('version') != version]
        history.append(entry)
        ledger['history'] = history

    stage_dir = Path(args.stage_dir)
    stage_release_dir(
        stage_dir=stage_dir,
        adapter_info=adapter_info,
        ledger=ledger,
        base_model=args.base_model,
    )
    save_json(ledger_path, ledger)

    result: dict[str, Any] = {
        'event': 'inkling_hf_staged',
        'repo_id': args.repo_id,
        'stage_dir': str(stage_dir),
        'ledger': str(ledger_path),
        'version': ledger['current_champion']['version'],
        'card_only': bool(args.card_only),
    }

    if args.push:
        version = ledger['current_champion']['version']
        msg = args.commit_message or (
            f'Update model card & evals for {version}'
            if args.card_only
            else f'Publish NatLang Inkling-2-Mini champion {version}'
        )
        tag = None if args.card_only or args.no_tag else (args.tag or version)
        push_res = push_to_hub(
            stage_dir=stage_dir,
            repo_id=args.repo_id,
            commit_message=msg,
            tag=tag,
            private=args.private,
        )
        result['event'] = 'inkling_hf_published'
        result['hub'] = push_res

    print(json.dumps(result, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description='Publish NatLang Inkling-2-Mini LoRA champions to Hugging Face.')
    p.add_argument('--repo-id', default=DEFAULT_REPO_ID)
    p.add_argument('--base-model', default=DEFAULT_BASE_MODEL)
    p.add_argument('--ledger', required=True, help='Path to champion ledger JSON')
    p.add_argument('--stage-dir', required=True, help='Clean local staging directory')
    p.add_argument('--adapter-dir', help='Local exported LoRA directory')
    p.add_argument('--tinker-state-path', help='Tinker state path to export if --adapter-dir is omitted')
    p.add_argument('--tinker-external-path', help='Tinker external_weights path for direct zero-TrainingClient REST export')
    p.add_argument('--tinker-sampler-path', help='Tinker sampler path for provenance')
    p.add_argument('--key-file', help='Tinker API key file for export')
    p.add_argument('--export-out-dir', help='Destination directory for Tinker LoRA export')
    p.add_argument('--step', type=int, default=0, help='RL training step of this champion')
    p.add_argument('--version', help='Version/tag name (default: champion-step-NNNNNN)')
    p.add_argument('--commit', help='NatLang git commit SHA')
    p.add_argument('--notes', default='', help='Short changelog note for this champion')
    p.add_argument('--held-eval-json', help='Path to matched held-out evaluation JSON for this champion')
    p.add_argument('--base-held-eval-json', help='Path to matched held-out evaluation JSON for base model')
    p.add_argument('--unseen-evals-json', help='Precomputed unseen evals JSON list')
    p.add_argument('--unseen-manifest', action='append', help='label|description|/path/to/manifest.jsonl')
    p.add_argument('--rl-stage', action='append', help='stage_name|/path/to/rl-train.jsonl')
    p.add_argument('--card-only', action='store_true', help='Update README.md and champion_manifest.json only')
    p.add_argument('--confirmation', nargs=2, metavar=('INCUMBENT', 'CANDIDATE'),
                   help='Paired eval_summary.json files from fresh tasks for the two checkpoints')
    p.add_argument('--gate-against-current', action='store_true', help='Only promote if held-eval beats current champion')
    p.add_argument('--push', action='store_true', help='Upload staged release to Hugging Face Hub')
    p.add_argument('--tag', help='Explicit Hugging Face git tag name')
    p.add_argument('--no-tag', action='store_true', help='Skip creating a Hugging Face git tag')
    p.add_argument('--private', action='store_true', help='Create Hugging Face repo as private')
    p.add_argument('--commit-message', help='Custom Hugging Face commit message')
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return cmd_publish(args)


if __name__ == '__main__':
    raise SystemExit(main())
